// scripts/build-exam-foundation.ts — 試験の土台の表を作る（ファイルだけ読む・DB なし・LLM なし・作業員L・竹内さん 11/29）
//   読む物: <exam-cache>/exam-dictionary.json（試験の辞書）・SWITCH_REACH・係の済んだ依頼と結果（exam-queue/done と results・7日）・夜の基準（brain-exam-baseline/nightly-base-*.json・30時間）
//   書く物: <exam-cache>/exam-foundation.json（朝の1枚の self-improve が読む）
//   --auto-baseline: EXAM_AUTO_BASELINE=on（既定 off）の時だけ、基準の無い問題（効く問題・守り・最大30）の基準だけの依頼を係の列に積む（--runner=cmd・brain-exam --baseline-only）
// 実行: npx tsx scripts/build-exam-foundation.ts [--auto-baseline] [--days=7]
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { examCacheRoot } from "./lib/llm-cassette";
import { SWITCH_REACH } from "./lib/exam-switch-reach";
import { switchEdgesOf, linkedOffPartners, switchLinkComboOn } from "./lib/switch-links";
import { LINKAGE_MAP } from "../app/lib/linkage-map";
import { LINKAGE_SWITCH_DEFAULTS } from "../app/lib/linkage-switch-defaults";
import { foundationRows, problemFlags, autoBaselineIds, autoBaselineOn, autoQueueOn, autoQueuePicks, type JobLite } from "./lib/exam-foundation";
import type { ExamDictionary } from "./lib/exam-dictionary";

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
  jobs.push({ label: j.label, at: j.createdAt ?? f.slice(0, 19), switches: Object.entries(j.env ?? {}).filter(([, v]) => !OFF.test(String(v ?? "").trim())).map(([k]) => k), only: String(j.only ?? "").split(",").filter(Boolean), guards: j.guards ?? [], verdict: r?.verdict ?? null });
}
const B = join(root, "brain-exam-baseline");
const nightlyBase = new Set<string>();
for (const f of existsSync(B) ? readdirSync(B) : []) {
  if (!/^nightly-base-.*\.json$/.test(f)) continue;
  const n = readJson<{ at?: string; problems?: string[] } | null>(join(B, f), null);
  if (n?.at && Date.now() - Date.parse(n.at) <= 30 * 3_600_000) for (const id of n.problems ?? []) nightlyBase.add(id);
}
const lessonBack = readJson<{ back?: Record<string, { misses: number; drafted: number }> } | null>(join(root, "exam-lessons-shadow.json"), null)?.back;
const rows = foundationRows({ dict, reach: SWITCH_REACH as never, jobs, nightlyBase, lessonBack });
const flags = problemFlags(dict);
const auto = autoBaselineIds(rows, flags);
const at = new Date().toISOString();
// 2026-11-29 作業員L: SWITCH_LINK_COMBO=on の時、作る側と読む側で off の相手を同じ組に入れる（作る側だけ on にして読む側が off のままにしない・scripts/lib/switch-links.ts）
const linkEdges = switchLinkComboOn() ? switchEdgesOf(LINKAGE_MAP) : [];
const linkVal = (n: string) => (LINKAGE_SWITCH_DEFAULTS as Record<string, string>)[n] ?? "?";
const picks = autoQueuePicks(rows, (id) => dict.problems[id]?.unitUsd ?? 0.01, Date.now(), { capUsd: Number(arg("cap-usd", "8")) || 8, ...(linkEdges.length ? { partnersOf: (sw: string) => linkedOffPartners(sw, linkEdges, linkVal) } : {}) });
writeFileSync(join(root, "exam-foundation.json"), JSON.stringify({ at, dictBuiltAt: dict.builtAt, jobs: jobs.length, nightlyBase: nightlyBase.size, rows, flags, autoBaseline: auto, autoQueue: { on: autoQueueOn(), picks } }, null, 1));
const ex = rows.filter((r) => !r.notExam);
console.log(`試験の土台: スイッチ ${ex.length}・効く問題が2問未満 ${ex.filter((r) => r.effN < 2).length}・基準なし ${ex.filter((r) => r.effN >= 2 && r.noBase.length).length}・守りなし ${ex.filter((r) => r.effN >= 2 && !r.guardN).length}｜夜の基準 ${nightlyBase.size}問・依頼 ${jobs.length}｜いつも落ちる ${flags.filter((f) => f.kind === "いつも落ちる").length}・いつも割れる ${flags.filter((f) => f.kind === "いつも割れる").length}｜基準を積む候補 ${auto.length}問`);
if (argv.includes("--auto-baseline")) {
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
if (argv.includes("--auto-queue")) {
  if (!autoQueueOn()) console.log(`  晩の組は積まない（EXAM_AUTO_QUEUE は既定 off）・選んだ候補 ${picks.length}組（${picks.map((p) => p.sw).join("・")}）`);
  else for (const p of picks) {
    const label = `auto-${p.sw.toLowerCase().replace(/_/g, "-").slice(0, 30)}-${at.slice(5, 10).replace("-", "")}`;
    const r = spawnSync("npx", ["tsx", "--env-file=.env.local", "scripts/exam-conductor.ts", "--add", `--label=${label}`, "--owner=作業員L", `--switch=${p.sw}`, `--env=${[p.sw, ...(p.partners ?? [])].map((x) => `${x}=on`).join(",")}`, `--only=${[...p.ids, ...p.guards].join(",")}`, "--stage=brain", "--repeat=2", "--priority=5"], { encoding: "utf8", shell: true, timeout: 180_000, env: { ...process.env, EXAM_ROOM_GATE: "on" } });
    console.log(`  晩の組を積んだ: ${label}（${p.sw}・${p.ids.length}+${p.guards.length}問・見込み $${p.usd}・終わりの番号 ${r.status}）`);
  }
}
