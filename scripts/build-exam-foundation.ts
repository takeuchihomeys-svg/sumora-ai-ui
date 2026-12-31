// scripts/build-exam-foundation.ts — 試験の土台の表を作る（ファイルだけ読む・DB なし・LLM なし・作業員L・竹内さん 11/29）
//   読む物: <exam-cache>/exam-dictionary.json（試験の辞書）・SWITCH_REACH・係の済んだ依頼と結果（exam-queue/done と results・7日）・夜の基準（brain-exam-baseline/nightly-base-*.json・30時間）
//   書く物: <exam-cache>/exam-foundation.json（朝の1枚の self-improve が読む）
//   --auto-baseline: EXAM_AUTO_BASELINE=on（既定 off）の時だけ、基準の無い問題（効く問題・守り・最大30）の基準だけの依頼を係の列に積む（--runner=cmd・brain-exam --baseline-only）
//   2026-12-24 作業員W2（#1587）: 本番の印（<exam-cache>/problem-prod-marks.json・scripts/build-problem-prod-marks.ts が作る・8日より古い物は読まない）と
//     スイッチの一生（<exam-cache>/switch-life.json の state）も読む。守りは効く問題と同じ場面から選ぶ（EXAM_FOUNDATION_SCENE_GUARDS=off で前の依頼の欄だけ）・
//     効く問題を広げるのは EXAM_FOUNDATION_WIDE=on の時だけ（既定 off・数は出す）。晩の組は基準の無い問題の前の費用も足して選び（EXAM_AUTO_QUEUE_PAY_BASE=off で今まで通り基準ありだけ）、
//     守りの無い組・スイッチの一生で off でないスイッチは選ばない。--dry は書かない・積まない（数だけ出す）
// 実行: npx tsx scripts/build-exam-foundation.ts [--auto-baseline] [--days=7] [--dry]
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { examCacheRoot } from "./lib/llm-cassette";
import { SWITCH_REACH } from "./lib/exam-switch-reach";
import { switchEdgesOf, linkedOffPartners, switchLinkComboOn } from "./lib/switch-links";
import { LINKAGE_MAP } from "../app/lib/linkage-map";
import { LINKAGE_SWITCH_DEFAULTS } from "../app/lib/linkage-switch-defaults";
import { foundationRows, problemFlags, autoBaselineIds, autoBaselineOn, autoQueueOn, autoQueuePicks, foundationWideOn, foundationSceneGuardsOn, guardKindSummary, type JobLite } from "./lib/exam-foundation";
import type { ExamDictionary } from "./lib/exam-dictionary";
import type { ProdMarksFile } from "./lib/exam-prod-marks";
import { guardKindIndex, typedGuardsOn, GUARD_KINDS, GUARD_KIND_JA, type GuardProblemLite } from "./lib/exam-guard-kinds";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const readJson = <T>(f: string, d: T): T => { try { return JSON.parse(readFileSync(f, "utf8")) as T; } catch { return d; } };
const OFF = /^(?:off|0|false|)$/i;

const root = examCacheRoot();
const dict = readJson<ExamDictionary | null>(join(root, "exam-dictionary.json"), null);
if (!dict) { console.error("試験の辞書（exam-dictionary.json）が無い＝先に build-exam-dictionary"); process.exit(1); }
const days = Number(arg("days", "7")) || 7;
const Q = join(root, "exam-queue");
const cut = new Date(Date.now() - days * 86_400_000).toISOString().replace(/:/g, "-").slice(0, 19);
const jobs: JobLite[] = [];
for (const f of existsSync(join(Q, "done")) ? readdirSync(join(Q, "done")) : []) {
  if (!f.endsWith(".json") || f.slice(0, 19) < cut) continue;
  const j = readJson<{ label?: string; runner?: string; env?: Record<string, string>; only?: string; guards?: string[]; createdAt?: string } | null>(join(Q, "done", f), null);
  if (!j?.label || j.runner !== "brain-exam") continue;
  const r = readJson<{ verdict?: string } | null>(join(Q, "results", `${j.label}.json`), null);
  // 2026-12-24 #1587: env の LLM_TEST_*・EXAM_*（試験の回し方）はスイッチに数えない（w1-declpr-claude1 の LLM_TEST_FINAL_CLAUDE 等）
  jobs.push({ label: j.label, at: j.createdAt ?? f.slice(0, 19), switches: Object.entries(j.env ?? {}).filter(([k, v]) => !/^(?:LLM_TEST_|EXAM_)/.test(k) && !OFF.test(String(v ?? "").trim())).map(([k]) => k), only: String(j.only ?? "").split(",").filter(Boolean), guards: j.guards ?? [], verdict: r?.verdict ?? null });
}
const B = join(root, "brain-exam-baseline");
const nightlyBase = new Set<string>();
for (const f of existsSync(B) ? readdirSync(B) : []) {
  if (!/^nightly-base-.*\.json$/.test(f)) continue;
  const n = readJson<{ at?: string; problems?: string[] } | null>(join(B, f), null);
  if (n?.at && Date.now() - Date.parse(n.at) <= 30 * 3_600_000) for (const id of n.problems ?? []) nightlyBase.add(id);
}
const lessonBack = readJson<{ back?: Record<string, { misses: number; drafted: number }> } | null>(join(root, "exam-lessons-shadow.json"), null)?.back;
// 2026-12-24 #1587: 本番の印（8日より古い置き場は使わない）・スイッチの一生の状態
const prodFile = readJson<ProdMarksFile | null>(join(root, "problem-prod-marks.json"), null);
const prod = prodFile?.v === 1 && Date.now() - Date.parse(prodFile.at) <= 8 * 86_400_000 ? prodFile : null;
const lifeRows = readJson<{ rows?: Array<{ sw: string; state?: string | null }> } | null>(join(root, "switch-life.json"), null)?.rows ?? null;
const life = lifeRows ? Object.fromEntries(lifeRows.map((x) => [x.sw, String(x.state ?? "")])) : null;
const flags = problemFlags(dict);
const wide = foundationWideOn(), sceneGuards = foundationSceneGuardsOn();
// 2026-12-24 作業員W2（#1587 の足し・統括役 12/24 20時「守りの問題（間違った AIX・個人情報・約束の取りこぼし）を試験の土台に付け」）: 問題の札から守りの種類（本文は読まない）。
//   読めない時は種類の守りを入れない（今まで通り）。止める: EXAM_FOUNDATION_TYPED_GUARDS=off
const guardIx = (() => { try { return guardKindIndex(JSON.parse(readFileSync(join("scripts", "brain-exam", "problems.json"), "utf8")) as GuardProblemLite[]); } catch { return null; } })();
const typedGuards = typedGuardsOn() && !!guardIx;
const rows = foundationRows({ dict, reach: SWITCH_REACH as never, jobs, nightlyBase, lessonBack, prod: prod?.problems ?? null, life, wide, sceneGuards, alwaysFail: new Set(flags.filter((f) => f.kind === "いつも落ちる").map((f) => f.id)),
  ...(guardIx ? { kindsOf: (id: string) => guardIx!.byId[id] ?? [], typedGuards } : {}) });
const auto = autoBaselineIds(rows, flags);
const at = new Date().toISOString();
// 2026-11-29 作業員L: SWITCH_LINK_COMBO=on の時、作る側と読む側で off の相手を同じ組に入れる（作る側だけ on にして読む側が off のままにしない・scripts/lib/switch-links.ts）
const linkEdges = switchLinkComboOn() ? switchEdgesOf(LINKAGE_MAP) : [];
const linkVal = (n: string) => (LINKAGE_SWITCH_DEFAULTS as Record<string, string>)[n] ?? "?";
// 2026-12-24 #1587: 基準の無い問題は前の費用も足して選ぶ・守りの無い組は選ばない・スイッチの一生で off のスイッチだけ（表が無い時は絞らない）
const payBase = (process.env.EXAM_AUTO_QUEUE_PAY_BASE ?? "").trim().toLowerCase() !== "off";
const picks = autoQueuePicks(rows, (id) => dict.problems[id]?.unitUsd ?? 0.01, Date.now(), { capUsd: Number(arg("cap-usd", "8")) || 8, ...(linkEdges.length ? { partnersOf: (sw: string) => linkedOffPartners(sw, linkEdges, linkVal) } : {}), payBase, minGuard: 1, ...(life ? { skip: (r) => (r.state === "off" ? null : `状態 ${r.state || "一生に無い"}`) } : {}) });
// 2026-12-24 #1587: 新しい問題の候補（本番の直近の番で部品の手の印が立ち、まだ問題になっていない番の数・場面ごと）＝広げても効く問題が2問未満の off のスイッチだけ。何問・どの場面から作るかは統括役が決める
const newProblemCandidates = prod ? rows.filter((r) => !r.notExam && r.state !== "退役" && (r.wide?.n ?? r.effN) < 2 && (r.handMarks ?? []).some((m) => prod.candidates[m]?.total))
  .map((r) => { const m = (r.handMarks ?? []).filter((k) => prod.candidates[k]?.total).sort((a, b) => prod.candidates[b].total - prod.candidates[a].total)[0]; const c = prod.candidates[m]; return { sw: r.sw, state: r.state ?? null, mark: m, total: c.total, byScene: Object.entries(c.byScene).sort((a, b) => b[1] - a[1]).slice(0, 4) }; })
  .sort((a, b) => (a.state === "off" ? 0 : 1) - (b.state === "off" ? 0 : 1) || b.total - a.total) : [];
const DRY = argv.includes("--dry");
if (!DRY) writeFileSync(join(root, "exam-foundation.json"), JSON.stringify({ at, dictBuiltAt: dict.builtAt, jobs: jobs.length, nightlyBase: nightlyBase.size, prodMarksAt: prod?.at ?? null, wide, sceneGuards, typedGuards, guardKindCounts: guardIx?.counts ?? null, rows, flags, autoBaseline: auto, autoQueue: { on: autoQueueOn(), payBase, picks }, newProblemCandidates }, null, 1));
const ex = rows.filter((r) => !r.notExam);
console.log(`試験の土台: スイッチ ${ex.length}・効く問題が2問未満 ${ex.filter((r) => r.effN < 2).length}・基準なし ${ex.filter((r) => r.effN >= 2 && r.noBase.length).length}・守りなし ${ex.filter((r) => r.effN >= 2 && !r.guardN).length}｜夜の基準 ${nightlyBase.size}問・依頼 ${jobs.length}｜いつも落ちる ${flags.filter((f) => f.kind === "いつも落ちる").length}・いつも割れる ${flags.filter((f) => f.kind === "いつも割れる").length}｜基準を積む候補 ${auto.length}問`);
{
  const offs = ex.filter((r) => r.state === "off");
  const wl = (xs: typeof ex) => xs.filter((r) => (r.wide?.n ?? r.effN) < 2).length;
  console.log(`  広げた数え（EXAM_FOUNDATION_WIDE=${wide ? "on＝eff に使う" : "off＝数だけ"}・本番の印 ${prod ? `${prod.at.slice(0, 16)}` : "なし"}）: 効く問題が2問未満 ${wl(ex)}｜スイッチの一生で off ${offs.length}: 2問未満 今 ${offs.filter((r) => r.effN < 2).length}・広げると ${wl(offs)}・守りなし ${offs.filter((r) => r.effN >= 2 && !r.guardN).length}｜守りの元 前の依頼 ${ex.reduce((a, r) => a + (r.guardSrc?.job ?? 0), 0)}・同じ場面 ${ex.reduce((a, r) => a + (r.guardSrc?.scene ?? 0), 0)}・種類 ${ex.reduce((a, r) => a + (r.guardSrc?.typed ?? 0), 0)}`);
  console.log(`  晩の組の候補（EXAM_AUTO_QUEUE=${autoQueueOn() ? "on" : "off＝選ぶだけ"}・基準の費用を足す ${payBase ? "on" : "off"}）: ${picks.length}組 $${picks.reduce((a, p) => a + p.usd, 0).toFixed(2)}（うち前 $${picks.reduce((a, p) => a + (p.baseUsd ?? 0), 0).toFixed(2)}）${picks.length ? `＝${picks.map((p) => `${p.sw}（${p.ids.length}+${p.guards.length}問・$${p.usd}）`).join("・")}` : ""}`);
  if (newProblemCandidates.length) console.log(`  新しい問題の候補（本番の直近の番・問題になっていない番・決めるのは統括役）: ${newProblemCandidates.slice(0, 12).map((c) => `${c.sw}[${c.state ?? "-"}]（${c.mark} ${c.total}番: ${c.byScene.map(([k, n]) => `${k} ${n}`).join("・")}）`).join("／")}`);
  // 2026-12-24 #1587 の足し: 種類ごとの守りの数え（問題の数・効く問題が2問以上のスイッチで選べなかった種類）
  { const tk = ex.filter((r) => r.effN >= 2 && r.guardKinds), gs = guardKindSummary(tk);
    console.log(guardIx
      ? `  守りの種類（EXAM_FOUNDATION_TYPED_GUARDS=${typedGuards ? "on" : "off"}）: 問題 ${GUARD_KINDS.map((k) => `${GUARD_KIND_JA[k]} ${guardIx!.counts[k]}`).join("・")}／${guardIx.total}｜効く2問以上のスイッチ ${tk.length}: 選べる種類がそろった ${gs.complete}${gs.noneAnywhere.length ? `・どこでも選べない ${gs.noneAnywhere.map((k) => GUARD_KIND_JA[k]).join("・")}（問題が無い＝作る）` : ""}${gs.partial.map(([k, n]) => `・${GUARD_KIND_JA[k]} が選べない ${n}`).join("")}｜種類の守りに使った問題 ${new Set(tk.flatMap((r) => Object.values(r.guardKinds ?? {}))).size}`
      : "  守りの種類: 問題の札（scripts/brain-exam/problems.json）が読めない＝種類の守りは入れていない"); }
  if (DRY) console.log("  --dry: exam-foundation.json は書いていない・積んでいない");
}
if (argv.includes("--auto-baseline") && !DRY) {
  if (!autoBaselineOn()) console.log("  基準の依頼は積まない（EXAM_AUTO_BASELINE は既定 off）");
  else if (!auto.length) console.log("  基準の無い問題は無い");
  else {
    const label = `base-auto-${at.slice(0, 10)}`;
    const cmd = `scripts/brain-exam.ts --label=${label} --conv=auto --baseline=main --baseline-only --repeat=4 --stage=brain --only=${auto.join(",")}`;
    // 2026-12-24 W2: 係は上限の無い cmd を積まない（exam-cost-gate.cmdCapMissing）＝問題×4回×$0.03 を上限に付ける（晩の上限にもこの額で数える）
    const capUsd = Math.max(0.5, Math.ceil(auto.length * 4 * 0.03 * 100) / 100);
    const r = spawnSync("npx", ["tsx", "--env-file=.env.local", "scripts/exam-conductor.ts", "--add", "--runner=cmd", `--label=${label}`, "--owner=作業員L", "--priority=-5", `--cap-usd=${capUsd}`, `"--cmd=${cmd}"`], { encoding: "utf8", shell: true, timeout: 120_000 });
    console.log(`  基準の依頼を積んだ: ${label}（${auto.length}問・終わりの番号 ${r.status}）${String(r.stdout ?? "").trim().split(/\r?\n/).pop() ?? ""}`);
  }
}

// 2026-11-29: 次の晩の組を積む（EXAM_AUTO_QUEUE=on の時だけ・積んだ組は exam-foundation.json の autoQueue と朝の1枚に出る）
if (argv.includes("--auto-queue") && !DRY) {
  if (!autoQueueOn()) console.log(`  晩の組は積まない（EXAM_AUTO_QUEUE は既定 off）・選んだ候補 ${picks.length}組（${picks.map((p) => p.sw).join("・")}）`);
  else for (const p of picks) {
    const label = `auto-${p.sw.toLowerCase().replace(/_/g, "-").slice(0, 30)}-${at.slice(5, 10).replace("-", "")}`;
    const r = spawnSync("npx", ["tsx", "--env-file=.env.local", "scripts/exam-conductor.ts", "--add", `--label=${label}`, "--owner=作業員L", `--switch=${p.sw}`, `--env=${[p.sw, ...(p.partners ?? [])].map((x) => `${x}=on`).join(",")}`, `--only=${[...p.ids, ...p.guards].join(",")}`, /* 2026-12-24 #1587: 効く問題を値打ちの関所と比べた問題の線に渡す（無いと守りも効く問題に数える） */ `--eff=${p.ids.join(",")}`, "--stage=brain", "--repeat=2", "--priority=5"], { encoding: "utf8", shell: true, timeout: 180_000, env: { ...process.env, EXAM_ROOM_GATE: "on" } });
    console.log(`  晩の組を積んだ: ${label}（${p.sw}・${p.ids.length}+${p.guards.length}問・見込み $${p.usd}・終わりの番号 ${r.status}）`);
  }
}
