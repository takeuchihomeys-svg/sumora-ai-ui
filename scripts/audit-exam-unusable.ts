// scripts/audit-exam-unusable.ts — 前の晩の試験の回を「判断に使えなかった訳」ごとに数え、直しの候補と翌晩の積み直しの案を出す（作業員D・2026-12-09・LLM なし）
//   竹内さん 12/09「試験もやり方悪ければ改善されていく土台つける」「１つ見つかればそこの改善に徹底する（後回しにしない）」00a691b7。決め方は scripts/lib/exam-unusable.ts（純関数）。
//   読む物（ファイルだけ）: 係の結果 <exam-queue>/results/<label>.json（verdict・usd・replan.cmd）・依頼 <exam-queue>/done/*-<label>.json（switch・env・only・cwd）・
//     積む前の関所の断り <exam-cache>/exam-refusals.jsonl・on の側の答え <cwd>/scripts/brain-exam/results/<label>.jsonl（対象のスイッチの印）。
//   書く物: <exam-cache>/exam-unusable.json（晩ごと14晩・朝の self-improve が1行にする）。
//   EXAM_UNUSABLE_LOOP（段の表で読む・既定 off）が on の時だけ DB に書く（記録だけ）:
//     節約の台帳 exam_savings（key unusable:<訳>・kind other・open）／同じ訳が2晩続いたら仕事の台帳 work_items に1行（同じ題が開いていれば作らない）
// 実行: npx tsx --env-file=.env.local scripts/audit-exam-unusable.ts [--night=YYYY-MM-DD] [--json]
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { examCacheRoot } from "./lib/llm-cassette";
import { nightKeyOf } from "./lib/exam-night-jobs";
import { summarizeNight, repeatedReasons, morningLine, savingHitsOf, parseUsd, UNUSABLE_JA, UNUSABLE_FIX, type RunLite, type RefusalLite, type NightUnusable } from "./lib/exam-unusable";
import { cmdFactsOf, realmissOnOf } from "./lib/exam-cmd-result";
import { SWITCH_TARGET_MARK, rowMarksOf } from "./lib/exam-snapshot-need";
import { stagedOn, STAGE_OFF } from "../app/lib/switch-stage";
import { upsertSavingHits } from "../app/lib/exam-savings-server";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=").slice(1).join("=");
export const UNUSABLE_FILE = () => join(examCacheRoot(), "exam-unusable.json");
type FileShape = { nights: Record<string, NightUnusable>; line?: string; at?: string };

function defaultNight(nowMs: number): string {
  const h = new Date(nowMs + 9 * 3_600_000).getUTCHours();
  return h >= 12 ? nightKeyOf(nowMs - 24 * 3_600_000) : nightKeyOf(nowMs); // 晩の初め（22時）に流す時は前の晩・朝は今明けた晩
}

/**
 * 係の結果（<exam-queue>/results/<label>.json）から試験の回を集める（runExamUnusable と朝の1枚の「判断に使えた回」で同じ分け方）。
 *   tsc・cmd（依頼の runner か、結果に書いた runner が brain-exam でない回）は試験の判断ではないので数えない。
 *   pick＝結果の時刻（at）で選ぶ（晩の鍵・窓）。months＝依頼の置き場（done/）を絞る年月（ファイル名の頭＝依頼を作った時刻）
 *   2026-12-24 作業員W2（#1625）: runExamUnusable の中の読みを外に出した（中身は同じ。結果に書いた runner でも外すのだけ足した＝12/01 からの結果で、
 *   依頼の置き場（done/）に無い tsc-remote 1本・det-audit 1本が試験の回に混ざっていた）
 */
export function collectRuns(o: { pick: (atMs: number) => boolean; months: ReadonlyArray<string> }): RunLite[] {
  const q = join(examCacheRoot(), "exam-queue");
  const reqOf = new Map<string, Record<string, unknown>>();
  for (const f of existsSync(join(q, "done")) ? readdirSync(join(q, "done")) : []) {
    if (!f.endsWith(".json") || !o.months.some((m) => f.startsWith(m))) continue; // 月で絞る（数千本ある）
    try { const j = JSON.parse(readFileSync(join(q, "done", f), "utf8")) as Record<string, unknown>; if (typeof j.label === "string") reqOf.set(j.label, j); } catch { /* 壊れた依頼は飛ばす */ }
  }
  const runs: RunLite[] = [];
  // 2026-12-24 作業員W2（#1669 追記）: 先にその晩の結果を全部読む（本物の外れの表の main の組は、対の全部 on の組の比べで使えたかを決める）
  const resAll: Array<Record<string, unknown>> = [];
  for (const f of existsSync(join(q, "results")) ? readdirSync(join(q, "results")).filter((x) => x.endsWith(".json")) : []) {
    let j: Record<string, unknown>;
    try { j = JSON.parse(readFileSync(join(q, "results", f), "utf8")); } catch { continue; }
    const at = String(j.at ?? ""), label = String(j.label ?? "");
    if (!label || !at || !o.pick(Date.parse(at))) continue; // 2026-12-25 統括役（合流）: W2 #1625 の collectRuns（pick で選ぶ）に #1669 追記の読みを入れた
    resAll.push(j);
  }
  const onOf = realmissOnOf(resAll);
  for (const j of resAll) {
    const at = String(j.at ?? ""), label = String(j.label ?? "");
    const req = (reqOf.get(label) ?? null) as RunLite["req"];
    // 2026-12-24 作業員W2（#1669 追記・統括役「結果の付かない回の費用を無駄として数えて」）: 係の cmd の試験（rt-main/rt-on 等）も数える（12/23 は $6.79 が数えられず使えなかった額 $0）。tsc・読むだけの cmd は払わないので数えない
    const runner = String(req?.runner ?? j.runner ?? "");
    if (runner === "tsc" || runner === "tsc-remote") continue;
    const isCmd = runner === "cmd";
    if (runner && runner !== "brain-exam" && (!isCmd || req?.readOnly)) continue;
    const cf = isCmd ? cmdFactsOf(j, req?.cwd ?? null, onOf) : null;
    if (isCmd && !cf!.realmiss && !(parseUsd(j.usd) > 0)) continue; // 払っていない cmd（本物の外れの表でない）は使えた回の割合に入れない
    if (/^tsc /.test(String(j.verdict ?? ""))) continue;
    let reachMarked: number | null = null, reachRows: number | null = null;
    const mark = req?.switch ? SWITCH_TARGET_MARK[req.switch] : undefined;
    const jl = req?.cwd ? join(String(req.cwd), "scripts", "brain-exam", "results", `${label}.jsonl`) : null;
    if (mark && jl && existsSync(jl)) {
      const rows = readFileSync(jl, "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
      reachRows = rows.length;
      reachMarked = rows.filter((r) => Number((rowMarksOf(r) ?? {})[mark] ?? 0) > 0).length;
    }
    runs.push({ label, verdict: String(j.verdict ?? ""), usd: parseUsd(j.usd), at, req: req ?? (isCmd ? { runner: "cmd" } : null), replanCmd: (j.replan as { cmd?: string } | undefined)?.cmd ?? null, reachMarked, reachRows, cmd: cf });
  }
  return runs;
}
/** 窓 [fromMs, toMs) に結果が出た試験の回（朝の1枚の1日の費用・控えの差と同じ窓）。依頼の置き場は窓の7日前の月から読む */
export function collectRunsIn(fromMs: number, toMs: number): RunLite[] {
  const months = [...new Set([fromMs - 7 * 86_400_000, fromMs, toMs].map((ms) => new Date(ms).toISOString().slice(0, 7)))];
  return collectRuns({ pick: (ms) => ms >= fromMs && ms < toMs, months });
}

/** 数えて exam-unusable.json に書く（DB は EXAM_UNUSABLE_LOOP の時だけ）。朝の self-improve からも呼ぶ（明けた晩を数え直す） */
export async function runExamUnusable(o: { night?: string; print?: boolean; json?: boolean } = {}): Promise<{ line: string }> {
  const night = o.night ?? defaultNight(Date.now());
  const print = o.print ?? false;
  const runs = collectRuns({ pick: (ms) => nightKeyOf(ms) === night, months: [night.slice(0, 7)] });
  const refusals: RefusalLite[] = [];
  const rf = join(examCacheRoot(), "exam-refusals.jsonl");
  if (existsSync(rf)) for (const l of readFileSync(rf, "utf8").split("\n").filter(Boolean)) {
    try { const x = JSON.parse(l) as RefusalLite; if (x.at && nightKeyOf(Date.parse(x.at)) === night && !/-dry$/.test(x.label)) refusals.push(x); } catch { /* 飛ばす */ }
  }
  const sum = summarizeNight(night, runs, refusals);
  const file: FileShape = (() => { try { return JSON.parse(readFileSync(UNUSABLE_FILE(), "utf8")) as FileShape; } catch { return { nights: {} }; } })();
  const prevKey = Object.keys(file.nights).filter((k) => k < night).sort().pop();
  const rep = repeatedReasons(prevKey ? file.nights[prevKey] : null, sum);
  file.nights[night] = sum;
  file.nights = Object.fromEntries(Object.entries(file.nights).sort(([a], [b]) => a.localeCompare(b)).slice(-14));
  const line = morningLine(sum) + (rep.length ? `｜2晩続いた訳: ${rep.map((k) => UNUSABLE_JA[k]).join("・")}` : "");
  file.line = line; file.at = new Date().toISOString();
  writeFileSync(UNUSABLE_FILE(), JSON.stringify(file, null, 1));
  if (o.json) console.log(JSON.stringify({ ...sum, repeated: rep }, null, 1));
  else if (print) {
    console.log(line);
    for (const x of sum.byReason) console.log(`  ${x.ja}: 回 ${x.runs}・断り ${x.refused}・$${x.usd}（${x.labels.slice(0, 6).join(" ")}）`);
    for (const r of sum.requeue) console.log(`  積み直しの案 [${UNUSABLE_JA[r.reason]}] ${r.cmd}`);
  }
  if (!stagedOn("EXAM_UNUSABLE_LOOP", process.env, STAGE_OFF)) { if (print) console.log("（EXAM_UNUSABLE_LOOP が off: DB には書いていない・ファイルだけ）"); return { line }; }
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!) as SupabaseClient;
  const at = `${night}T15:00:00.000Z`; // 晩の真ん中（JST 翌0時）＝節約の台帳の日付はその晩
  const sv = await upsertSavingHits(sb, savingHitsOf(sum, at), { mode: "set", onceLabel: `night:${night}`, nowIso: new Date().toISOString() });
  if (print) console.log(`節約の台帳: ${sv.rows}行${sv.skipped ? `（${sv.skipped}）` : ""}`);
  for (const k of rep) {
    const title = `試験の判断に使えなかった訳が2晩続いた: ${UNUSABLE_JA[k]}`;
    const { data: open } = await sb.from("work_items").select("id, stage").eq("title", title).not("stage", "in", "(done,dropped)").limit(1);
    if ((open ?? []).length) { console.log(`台帳: もう開いている #${open![0].id}（${title}）`); continue; }
    const { data, error } = await sb.from("work_items").insert({ title, area: "試験", origin: "found_gap", stage: "todo", owner: null, priority: 1, requested_quote: "竹内さん 12/09「試験もやり方悪ければ改善されていく土台つける」", requested_at: new Date().toISOString(), next_step: `直しの候補: ${UNUSABLE_FIX[k]}（${prevKey}・${night} の晩）`, kb_ids: [] }).select("id").single();
    if (error) { console.warn(`台帳に足せず: ${error.message}`); continue; }
    await sb.from("work_item_events").insert({ item_id: data.id, from_stage: null, to_stage: "todo", actor: "audit-exam-unusable", note: "2晩続いた訳" });
    console.log(`台帳に足した #${data.id}（${title}）`);
  }
  return { line };
}

if (process.argv[1] && /audit-exam-unusable\.ts$/.test(process.argv[1].replace(/\\/g, "/"))) {
  runExamUnusable({ night: arg("night"), print: true, json: process.argv.includes("--json") }).catch((e) => { console.error(e); process.exit(1); });
}
