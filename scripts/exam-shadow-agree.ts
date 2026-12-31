// scripts/exam-shadow-agree.ts — #2184 試験の判定と本番の影の向きが合う率の朝の数え（LLM 0・本文なし・数とスイッチの名と verdict だけ）
//
// 2027-01-01 作業員W2（台帳 #2184・柱3 #1778 の子・KB ef2faeff・統括役 01/01 0時台「物差し『試験の判定と本番の影の向きが合う率』…③ 毎朝 quality_daily に1行
//   （名前の案 exam_shadow_agree・detail に食い違うスイッチの名簿）。どこで毎朝回すかは今の朝の鎖を読んで決める。④ 線の数は、出た数を見てから統括役と決める」）。
//   数え方は scripts/lib/exam-shadow-agree.ts（純関数・試験 scripts/lib/__tests__/exam-shadow-agree.test.ts）。
// 使い方（npx tsx --env-file=.env.local の後ろ）:
//   scripts/exam-shadow-agree.ts [--write] [--out=<置き場>]
//     既定は数えて <exam-cache>/exam-shadow-agree/summary.json と <JST の日>.json に書くだけ（DB には書かない）。--out は控えの置き場を変える時だけ。
//     --write の時だけ quality_daily に exam_shadow_agree（scope all の1行）を書く（day・metric・scope で上書き・消さない）。
//     書く前に scope の CHECK（quality_daily_scope_chk と同じ名簿 scripts/lib/quality-daily-scope.ts）と照らし、合わない時は投げる。
//   夜だけ（JST 22〜9時・朝の鎖 exam-night-jobs の nightResultsMorningSteps で回す＝前の晩の結果の読みの朝の回の後・その朝の表と判定の控えを読む）。
//   読むのは（本文の欄は読まない）:
//     ① shadow_brain_runs（窓 30日・error なし・scored_at あり）の switch_name・conversation_id・analyzed_msg_ts・created_at・off_hit・on_hit・provider だけ
//     ② line_watch_turns（①の会話・窓の1日前から）の conversation_id・customer_turn_at・brain_analyzed_msg_ts・verdict だけ
//     ③ 手元の晩の結果の表（<exam-cache>/conductor-marks の route-progress-60d-<晩>-night-results(-morning).json の groups）と
//        全部 on の組の判定の控え（<exam-cache>/switch-effect-verdict.json の rows の sw と verdict）
import { createClient } from "@supabase/supabase-js";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { fetchAllRows } from "./lib/fetch-all-rows";
import { writeHourOk } from "./lib/auto-forecast";
import { qualityDailyRowProblems } from "./lib/quality-daily-scope";
import { SWITCH_EFFECT_VERDICT_FILE } from "./lib/switch-effect-files";
import { TEST_ONLY_CONVERSATION_IDS } from "../app/lib/test-conversations";
import {
  EXAM_SHADOW_AGREE_WINDOW_DAYS, examShadowAgreeLineOf, examShadowAgreeOf, examShadowAgreeRowOf, nightResultFilesOf,
  type AllOnRowLite, type ExamGroupLite, type ShadowRowLite, type WatchTurnLite,
} from "./lib/exam-shadow-agree";

const WRITE = process.argv.includes("--write");
const OUT = (() => { const a = process.argv.find((x) => x.startsWith("--out=")); return a ? resolve(a.slice("--out=".length)) : null; })();
const readJson = (f: string): unknown => { try { return JSON.parse(readFileSync(f, "utf8")); } catch { return null; } };
const jstDayOf = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);

/** 晩の結果の表の組（時の順に・読めない表は数だけ） */
function readGroups(marksDir: string): { groups: ExamGroupLite[]; files: number; unreadable: number } {
  let names: string[] = [];
  try { names = readdirSync(marksDir); } catch { return { groups: [], files: 0, unreadable: 0 }; }
  const files = nightResultFilesOf(names);
  const groups: ExamGroupLite[] = [];
  let unreadable = 0;
  for (const f of files) {
    const j = readJson(join(marksDir, f)) as { groups?: unknown } | null;
    if (!j || !Array.isArray(j.groups)) { unreadable++; continue; }
    for (const g of j.groups as ExamGroupLite[]) if (g && typeof g === "object") groups.push(g);
  }
  return { groups, files: files.length, unreadable };
}
/** 全部 on の組の判定の控え（sw と verdict だけ） */
function readAllOn(file: string): { rows: AllOnRowLite[]; at: string | null } {
  const j = readJson(file) as { at?: unknown; rows?: unknown } | null;
  if (!j || !Array.isArray(j.rows)) return { rows: [], at: null };
  const rows = (j.rows as Array<{ sw?: unknown; verdict?: unknown }>).filter((r) => r && typeof r.sw === "string" && typeof r.verdict === "string").map((r) => ({ sw: String(r.sw), verdict: String(r.verdict) }));
  return { rows, at: typeof j.at === "string" ? j.at : null };
}

async function main() {
  const nowMs = Date.now();
  if (!writeHourOk(nowMs)) { console.log("夜だけ（JST 22〜9時・朝の鎖で回す）"); process.exit(1); }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY が要る（--env-file=.env.local）");
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const day = jstDayOf(nowMs);
  const since = new Date(nowMs - EXAM_SHADOW_AGREE_WINDOW_DAYS * 86_400_000).toISOString();
  const turnSince = new Date(Date.parse(since) - 86_400_000).toISOString();

  // ① 影の行（数える列だけ）
  const shadow = await fetchAllRows<ShadowRowLite>((a, b) =>
    sb.from("shadow_brain_runs").select("switch_name, conversation_id, analyzed_msg_ts, created_at, off_hit, on_hit, provider")
      .gte("created_at", since).is("error", null).not("scored_at", "is", null)
      .order("id", { ascending: true }).range(a, b), { label: "shadow_brain_runs" });
  // ② その会話の見張りの番（時刻と verdict だけ）
  const testConvs = new Set<string>(TEST_ONLY_CONVERSATION_IDS);
  const convs = [...new Set(shadow.map((r) => r.conversation_id).filter((c) => !!c && !testConvs.has(c)))];
  const turns: WatchTurnLite[] = [];
  for (let i = 0; i < convs.length; i += 50) {
    const part = await fetchAllRows<WatchTurnLite>((a, b) =>
      sb.from("line_watch_turns").select("conversation_id, customer_turn_at, brain_analyzed_msg_ts, verdict")
        .in("conversation_id", convs.slice(i, i + 50)).gte("customer_turn_at", turnSince)
        .order("customer_turn_at", { ascending: true }).range(a, b), { label: "line_watch_turns" });
    turns.push(...part);
  }
  // ③ 手元の試験の判定
  const root = examCacheRoot();
  const nr = readGroups(join(root, "conductor-marks"));
  const ao = readAllOn(join(root, SWITCH_EFFECT_VERDICT_FILE));

  const r = examShadowAgreeOf({ groups: nr.groups, allOn: ao.rows, shadow, turns, nowMs, testConvs });
  const line = examShadowAgreeLineOf(r);
  console.log(line);
  const inputs = { night_results_files: nr.files, night_results_unreadable: nr.unreadable, groups_read: nr.groups.length, all_on_rows: ao.rows.length, all_on_at: ao.at, shadow_read: shadow.length, turns_read: turns.length, conversations: convs.length };
  console.log(`読んだ: 晩の結果の表 ${nr.files}（読めない ${nr.unreadable}）・組 ${nr.groups.length}・全部 on の組の判定 ${ao.rows.length}（${ao.at ?? "控えなし"}）・影の行 ${shadow.length}・見張りの番 ${turns.length}（${convs.length}会話）`);

  const dir = OUT ?? join(root, "exam-shadow-agree");
  mkdirSync(dir, { recursive: true });
  const q = examShadowAgreeRowOf(day, r, { inputs });
  const out = { at: new Date(nowMs).toISOString(), day, line, inputs, row: q };
  writeFileSync(join(dir, `${day}.json`), JSON.stringify(out, null, 1));
  writeFileSync(join(dir, "summary.json"), JSON.stringify(out, null, 1));
  console.log(`書いた: ${join(dir, "summary.json")}`);

  if (!WRITE) { console.log("quality_daily には書いていない（--write で exam_shadow_agree を書く）"); return; }
  // 書く前の照らし（DB の CHECK quality_daily_scope_chk と同じ名簿・同じ鍵の行が2つ無い）
  const bad = qualityDailyRowProblems([q]);
  if (bad.badScope.length || bad.dupKeys.length) throw new Error(`quality_daily の行が CHECK に合わない: ${JSON.stringify(bad)}`);
  const { error } = await sb.from("quality_daily").upsert([q], { onConflict: "day,metric,scope" });
  if (error) throw new Error(`quality_daily: ${error.message}`);
  console.log(`quality_daily に書いた: 1行（${day}・exam_shadow_agree の all）`);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); });
