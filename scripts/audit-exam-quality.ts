// scripts/audit-exam-quality.ts — 試験の質の物差し（1晩の7つの数・一番悪い物差しと直しの候補・2晩続けば台帳・直しの前後の比べ）（作業員D・2026-12-09・LLM なし）
//   竹内さん 12/09「試験の質も上げていくように仕組み化する」（統括役の頼み）。判断に使えなかった訳の輪（audit-exam-unusable・EXAM_UNUSABLE_LOOP）を広げた物。
//   決め方は scripts/lib/exam-quality.ts（純関数）。使えた／使えなかったは exam-unusable.ts の classifyRun と同じ物で決める（2つの数がずれない）。
//   読む物（ファイルだけ）: 係の結果 <exam-queue>/results/<label>.json（verdict・usd・better・reps）・依頼 <exam-queue>/done/*-<label>.json（switch・env・only・guards・cwd）・
//     係の記録 <exam-queue>/conductor.log（「流す:」の時刻＝1回の分・入力の比べの行 EXAM_SELECT_INPUT_DIFF）・
//     on の側の答え <cwd>/scripts/brain-exam/results/<label>.jsonl（1問の時間 timing・合否・対象のスイッチの印）。
//   書く物: <exam-cache>/exam-quality.json（晩ごと60晩・朝の self-improve が1行にする）。
//   EXAM_QUALITY_METRICS（段の表で読む・既定 off）が on の時だけ DB に書く（記録だけ）:
//     quality_daily に exam:<物差し>（scope all・day は晩の日）／同じ物差しが2晩続けて悪ければ仕事の台帳 work_items に1行（同じ題が開いていれば作らない）
// 実行: npx tsx --env-file=.env.local scripts/audit-exam-quality.ts [--night=YYYY-MM-DD] [--json] [--compare=YYYY-MM-DD（直しの入った日・前後の平均）]
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { examCacheRoot } from "./lib/llm-cassette";
import { nightKeyOf } from "./lib/exam-night-jobs";
import { classifyRun, parseUsd, type RunLite } from "./lib/exam-unusable";
import { cmdFactsOf, realmissOnOf } from "./lib/exam-cmd-result";
import { summarizeQuality, repeatedBad, qualityMorningLine, qualityDailyRows, compareAround, conductorLogFacts, QUALITY_JA, QUALITY_LIMITS, type QRun, type QRow, type NightQuality } from "./lib/exam-quality";
import { SWITCH_TARGET_MARK, rowMarksOf } from "./lib/exam-snapshot-need";
import { stagedOn, STAGE_OFF } from "../app/lib/switch-stage";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=").slice(1).join("=");
export const QUALITY_FILE = () => join(examCacheRoot(), "exam-quality.json");
type FileShape = { nights: Record<string, NightQuality>; line?: string; at?: string };

function defaultNight(nowMs: number): string {
  const h = new Date(nowMs + 9 * 3_600_000).getUTCHours();
  return h >= 12 ? nightKeyOf(nowMs - 24 * 3_600_000) : nightKeyOf(nowMs); // 晩の初め（22時）に流す時は前の晩・朝は今明けた晩
}
const envOn = (env: Record<string, string> | null | undefined, sw: string) => String(sw).split(",").map((x) => x.trim()).filter(Boolean).every((n) => { const v = String(env?.[n] ?? "").trim().toLowerCase(); return v === "on" || /^(all|pct:|yuma)/.test(v); });

/** その晩の回を集める（ファイルだけ） */
export function collectQualityRuns(night: string): { runs: QRun[]; refusedUsd: number } {
  const q = join(examCacheRoot(), "exam-queue");
  const reqOf = new Map<string, Record<string, unknown>>();
  for (const f of existsSync(join(q, "done")) ? readdirSync(join(q, "done")) : []) {
    if (!f.endsWith(".json") || !f.startsWith(night.slice(0, 7))) continue; // 月で絞る（数千本ある）
    try { const j = JSON.parse(readFileSync(join(q, "done", f), "utf8")) as Record<string, unknown>; if (typeof j.label === "string") reqOf.set(j.label, j); } catch { /* 壊れた依頼は飛ばす */ }
  }
  // 係の記録は晩の窓（UTC の晩の日と翌日）の行だけ読む
  const d0 = night, d1 = new Date(Date.parse(`${night}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const logFile = join(q, "conductor.log");
  const facts = existsSync(logFile) ? conductorLogFacts(readFileSync(logFile, "utf8").split("\n").filter((l) => l.startsWith(d0) || l.startsWith(d1))) : new Map();
  const runs: QRun[] = [];
  // 2026-12-24 作業員W2（#1669 追記）: 先にその晩の結果を全部読む（本物の外れの表の main の組は、対の全部 on の組の比べで使えたかを決める）
  const resAll: Array<Record<string, unknown>> = [];
  for (const f of existsSync(join(q, "results")) ? readdirSync(join(q, "results")).filter((x) => x.endsWith(".json")) : []) {
    let j: Record<string, unknown>;
    try { j = JSON.parse(readFileSync(join(q, "results", f), "utf8")); } catch { continue; }
    const at = String(j.at ?? ""), label = String(j.label ?? "");
    if (!label || !at || nightKeyOf(Date.parse(at)) !== night) continue;
    resAll.push(j);
  }
  const onOf = realmissOnOf(resAll);
  for (const j of resAll) {
    const at = String(j.at ?? ""), label = String(j.label ?? "");
    const req = (reqOf.get(label) ?? null) as (RunLite["req"] & { guards?: string[] | null }) | null;
    // 2026-12-24 作業員W2（#1669 追記・統括役「結果の付かない回の費用を無駄として数えて」）: 係の cmd の試験（rt-main/rt-on 等）も数える（12/23 は $6.79 が数えられず使えなかった額 $0）。tsc・読むだけの cmd は払わないので数えない
    const runner = String(req?.runner ?? j.runner ?? "");
    if (runner === "tsc" || runner === "tsc-remote") continue;
    const isCmd = runner === "cmd";
    if (runner && runner !== "brain-exam" && (!isCmd || req?.readOnly)) continue;
    const cf = isCmd ? cmdFactsOf(j, req?.cwd ?? null, onOf) : null;
    if (isCmd && !cf!.realmiss && !(parseUsd(j.usd) > 0)) continue; // 払っていない cmd（本物の外れの表でない）は使えた回の割合に入れない
    if (/^tsc /.test(String(j.verdict ?? ""))) continue;
    const mark = req?.switch ? SWITCH_TARGET_MARK[req.switch] : undefined;
    const jl = req?.cwd ? join(String(req.cwd), "scripts", "brain-exam", "results", `${label}.jsonl`) : null;
    let raw: Array<Record<string, unknown>> = [];
    if (jl && existsSync(jl)) raw = readFileSync(jl, "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l) as Record<string, unknown>; } catch { return null; } }).filter((x): x is Record<string, unknown> => !!x);
    const reachMarked = mark && raw.length ? raw.filter((r) => Number((rowMarksOf(r as never) ?? {})[mark] ?? 0) > 0).length : null;
    const rows: QRow[] = raw.map((r) => {
      const t = (r.timing ?? {}) as Record<string, unknown>;
      const ms = typeof t.cleanup === "number" ? Number(t.cleanup) : typeof t.judged === "number" ? Number(t.judged) : null; // 1問の始めからの積み上げ（setup→brain→judged→cleanup）＝cleanup が1問の全部
      const sc = (r.score ?? {}) as Record<string, unknown>;
      return { id: String(r.id ?? ""), pass: typeof sc.pass === "boolean" ? sc.pass : null, ms: ms != null && ms > 0 ? ms : null };
    }).filter((r) => r.id);
    const lite: RunLite = { label, verdict: String(j.verdict ?? ""), usd: parseUsd(j.usd), at, req: req ?? (isCmd ? { runner: "cmd" } : null), replanCmd: null, reachMarked, reachRows: raw.length || null, cmd: cf };
    const usable = classifyRun(lite) == null;
    const sw = req?.switch ?? null;
    const onRun = !!sw && (envOn(req?.env, sw) || (reachMarked ?? 0) > 0);
    const guards = new Set((req?.guards ?? []) as string[]);
    const ids = String(req?.only ?? "").split(",").map((x) => x.trim()).filter(Boolean);
    const effective = reachMarked != null ? new Set(raw.filter((r) => Number((rowMarksOf(r as never) ?? {})[mark as string] ?? 0) > 0).map((r) => String(r.id))).size : ids.length ? ids.filter((x) => !guards.has(x)).length : null;
    const fct = facts.get(label);
    runs.push({ label, usable, usd: lite.usd, at, startedAt: fct?.startedAt ?? null, rows, better: typeof j.better === "number" ? j.better : null, onRun, switch: sw, effective, probe: fct?.probe ?? null });
  }
  // 断り（exam-refusals.jsonl）の額は流す前の見込み＝払っていないので、使えなかった額に入れない（使えなかった訳の数は audit-exam-unusable）
  return { runs, refusedUsd: 0 };
}

/** 数えて exam-quality.json に書く（DB は EXAM_QUALITY_METRICS の時だけ）。朝の self-improve からも呼ぶ（明けた晩を数え直す） */
export async function runExamQuality(o: { night?: string; print?: boolean; json?: boolean; compare?: string } = {}): Promise<{ line: string }> {
  const night = o.night ?? defaultNight(Date.now());
  const { runs, refusedUsd } = collectQualityRuns(night);
  const cur = summarizeQuality(night, runs, refusedUsd);
  const file: FileShape = (() => { try { return JSON.parse(readFileSync(QUALITY_FILE(), "utf8")) as FileShape; } catch { return { nights: {} }; } })();
  const prevKey = Object.keys(file.nights).filter((k) => k < night).sort().pop();
  const rep = repeatedBad(prevKey ? file.nights[prevKey] : null, cur);
  file.nights[night] = cur;
  file.nights = Object.fromEntries(Object.entries(file.nights).sort(([a], [b]) => a.localeCompare(b)).slice(-60));
  const line = qualityMorningLine(cur, rep);
  file.line = line; file.at = new Date().toISOString();
  writeFileSync(QUALITY_FILE(), JSON.stringify(file, null, 1));
  if (o.json) console.log(JSON.stringify({ ...cur, repeated: rep }, null, 1));
  else if (o.print) {
    console.log(line);
    for (const b of cur.bad) console.log(`  悪い: ${b.ja} ${b.value}（線 ${b.limit}）→ ${b.fix}`);
    if (cur.flaky.n) console.log(`  揺れる問題: ${cur.flaky.ids.join(",")}`);
    if (cur.fewEff.n) console.log(`  効く問題2未満の直し: ${cur.fewEff.switches.join(",")}`);
  }
  if (o.compare) {
    console.log(`直しの入った日 ${o.compare} の前後（晩の平均）:`);
    for (const c of compareAround(file.nights, o.compare)) console.log(`  ${c.ja}: 前 ${c.before ?? "—"}（${c.nBefore}晩） → 後 ${c.after ?? "—"}（${c.nAfter}晩）`);
  }
  if (!stagedOn("EXAM_QUALITY_METRICS", process.env, STAGE_OFF)) { if (o.print) console.log("（EXAM_QUALITY_METRICS が off: DB には書いていない・ファイルだけ）"); return { line }; }
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!) as SupabaseClient;
  const rows = qualityDailyRows(cur);
  if (rows.length) {
    const { error } = await sb.from("quality_daily").upsert(rows, { onConflict: "day,metric,scope" });
    if (o.print) console.log(error ? `quality_daily に書けず: ${error.message}` : `quality_daily: ${rows.length}行（exam:*）`);
  }
  for (const k of rep) {
    const title = `試験の質の物差しが2晩続けて悪い: ${QUALITY_JA[k]}`;
    const { data: open } = await sb.from("work_items").select("id, stage").eq("title", title).not("stage", "in", "(done,dropped)").limit(1);
    if ((open ?? []).length) { if (o.print) console.log(`台帳: もう開いている #${open![0].id}（${title}）`); continue; }
    const b = cur.bad.find((x) => x.key === k);
    const { data, error } = await sb.from("work_items").insert({ title, area: "試験", origin: "found_gap", stage: "todo", owner: null, priority: 1, requested_quote: "竹内さん 12/09「試験の質も上げていくように仕組み化する」", requested_at: new Date().toISOString(), next_step: `直しの候補: ${QUALITY_LIMITS[k]?.fix ?? ""}（${prevKey}・${night} の晩・今 ${b?.value ?? "?"}・線 ${b?.limit ?? "?"}）`, kb_ids: [] }).select("id").single();
    if (error) { console.warn(`台帳に足せず: ${error.message}`); continue; }
    await sb.from("work_item_events").insert({ item_id: data.id, from_stage: null, to_stage: "todo", actor: "audit-exam-quality", note: "2晩続けて悪い物差し" });
    if (o.print) console.log(`台帳に足した #${data.id}（${title}）`);
  }
  return { line };
}

if (process.argv[1] && /audit-exam-quality\.ts$/.test(process.argv[1].replace(/\\/g, "/"))) {
  runExamQuality({ night: arg("night"), print: true, json: process.argv.includes("--json"), compare: arg("compare") }).catch((e) => { console.error(e); process.exit(1); });
}
