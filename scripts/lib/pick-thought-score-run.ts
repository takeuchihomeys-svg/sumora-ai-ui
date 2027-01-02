// scripts/lib/pick-thought-score-run.ts — #2235 B の晩の手: 試験のブレインの予想の控え（exam-brain/pick-<晩>.json）と 1本ずつの組の控え（one-only/*.json）を読み、
//   根拠の第2の竹内の考えを採点して、控え（exam-brain/thought-score.json）と表 takeuchi_thoughts の hit_n・miss_n・last_scored_at へ書く（LLM 0）
//
// 2027-01-02 作業員W1（統括役の頼み B「st2-loop の晩の回が hit_n・miss_n・last_scored_at を書く」）。採点の決まりと理解の書面は scripts/lib/pick-thought-score.ts。
//   書くのは write の時だけ（呼ぶ側 st2-loop: --write・夜だけ・SECOND_TAKEUCHI_PREDICT と ST2_THOUGHT_WRITE が off でない時）。
//   表の値は「この控えの合計＋考えの試験の控え（thought-exam/scores.json）の合計」＝同じ列を使う2つの採点のどちらの数も消さない。
//   表に書けた時だけ控えに晩を足す（書けなければ次の晩にもう一度数える＝表の値は合計で書くので2度足しにならない）。
//   仕事の場面の考え（scenes に work）は予想（pick-st2）にも考えの試験（thought-problems-exam）にも出ない＝表の側で外して読む
//   （表を読む台本の見張り second-takeuchi-thoughts.test と同じ絞り・その id が採点に来たら「知らない考え」に数える）。
import type { SupabaseClient } from "@supabase/supabase-js";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { PICK_DIR, type PickFile } from "./exam-pick";
import { readOneResults } from "./one-only-files";
import { totalScoresOf, type ScoreLedger } from "./thought-exam";
import { ST2_NOT_WORK_CS } from "./second-takeuchi-thoughts";
import { nightScoreOf, nightsToScore, pickScoreLineOf, pickTotalsOf, thoughtColumnsOf, withNightScore, PICK_SCORE_FILE, PICK_SCORE_WINDOW_DAYS, type NightScore, type PickScoreLedger, type ThoughtAdd } from "./pick-thought-score";

export const THOUGHT_EXAM_SCORES = join("thought-exam", "scores.json");
const jstDay = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);
/** 晩の鍵（正午より前は前の日＝realmiss-table-run の nightDay と同じ） */
export const pickNightOf = (nowMs: number) => jstDay(nowMs - 12 * 3_600_000);

function readJsonOr<T>(f: string): T | null {
  if (!existsSync(f)) return null;
  return JSON.parse(readFileSync(f, "utf8")) as T;
}
/** 予想の控え（pick-<晩>.json・v1 の形の物だけ・書きかけは数えて外す） */
export function readPickFiles(cacheRoot: string): { files: PickFile[]; bad: number } {
  const dir = join(cacheRoot, PICK_DIR);
  if (!existsSync(dir)) return { files: [], bad: 0 };
  const files: PickFile[] = [];
  let bad = 0;
  for (const f of readdirSync(dir).filter((x) => /^pick-\d{4}-\d{2}-\d{2}\.json$/.test(x))) {
    try {
      const p = JSON.parse(readFileSync(join(dir, f), "utf8")) as PickFile;
      if (p?.v === 1 && typeof p.night === "string" && Array.isArray(p.misses)) files.push(p); else bad++;
    } catch { bad++; }
  }
  return { files: files.sort((a, b) => a.night.localeCompare(b.night)), bad };
}

/** 予想の採点の控え（exam-brain/thought-score.json） */
export const pickScoreLedgerFileOf = (cacheRoot: string): string => join(cacheRoot, PICK_DIR, PICK_SCORE_FILE);
/**
 * 予想の採点の控えの合計（考えごと）。考えの試験の書き手（scripts/thought-exam.ts --score --write）が同じ列に足すために読む（統括役の決め ア）。
 *   控えが無ければ空。形が壊れていれば投げる（和を崩さない＝読む側は書かずに止まる）
 */
export function readPickScoreTotals(cacheRoot: string): Map<string, ThoughtAdd> {
  const led = readJsonOr<PickScoreLedger>(pickScoreLedgerFileOf(cacheRoot));
  if (led && (led.v !== 1 || !led.nights || typeof led.nights !== "object")) throw new Error(`予想の採点の控えの形が違う（${pickScoreLedgerFileOf(cacheRoot)}）`);
  return pickTotalsOf(led);
}

export type PickScoreRun = { scored: NightScore[]; skipped: number; files: number; bad: number; written: number; unknown: string[]; dry: boolean; error: string | null; line: string; ledgerFile: string };

export async function scorePickThoughts(sb: SupabaseClient, o: { cacheRoot: string; nowMs: number; write: boolean }): Promise<PickScoreRun> {
  const ledgerFile = pickScoreLedgerFileOf(o.cacheRoot);
  const base = { scored: [] as NightScore[], skipped: 0, files: 0, bad: 0, written: 0, unknown: [] as string[], dry: !o.write, ledgerFile };
  try {
    const { files, bad } = readPickFiles(o.cacheRoot);
    const ledger = readJsonOr<PickScoreLedger>(ledgerFile);
    const todo = nightsToScore(files.map((f) => f.night), ledger, pickNightOf(o.nowMs));
    const results = todo.length ? readOneResults(o.cacheRoot, o.nowMs, PICK_SCORE_WINDOW_DAYS + 2) : [];
    const scored = todo.map((n) => nightScoreOf(files.find((f) => f.night === n) as PickFile, results));
    const at = new Date(o.nowMs).toISOString();
    let next: PickScoreLedger | null = ledger;
    for (const s of scored) next = withNightScore(next, s, at);
    const exam = readJsonOr<ScoreLedger>(join(o.cacheRoot, THOUGHT_EXAM_SCORES));
    const examTotals = exam ? totalScoresOf(exam).map((x) => ({ id: x.id, hit: x.hit, miss: x.miss })) : null;
    const { data: cur, error } = await sb.from("takeuchi_thoughts").select("id, hit_n, miss_n").not("scenes", "cs", ST2_NOT_WORK_CS);
    if (error) throw new Error(`takeuchi_thoughts が読めない: ${error.message}`);
    const cols = thoughtColumnsOf(pickTotalsOf(next), examTotals, (cur ?? []) as Array<{ id: string; hit_n: number | null; miss_n: number | null }>);
    let written = 0;
    if (o.write) {
      for (const r of cols.rows) {
        const { error: e } = await sb.from("takeuchi_thoughts").update({ hit_n: r.hit_n, miss_n: r.miss_n, last_scored_at: at }).eq("id", r.id);
        if (e) throw new Error(`takeuchi_thoughts に書けない（${r.id}）: ${e.message}`);
        written++;
      }
      if (scored.length && next) { mkdirSync(dirname(ledgerFile), { recursive: true }); writeFileSync(ledgerFile, JSON.stringify(next, null, 1)); }
    }
    const skipped = files.filter((f) => ledger?.nights?.[f.night]).length;
    const run = { ...base, scored, skipped, files: files.length, bad, written: o.write ? written : cols.rows.length, unknown: cols.unknown, error: null };
    return { ...run, line: pickScoreLineOf({ scored, skipped, files: files.length, written: run.written, unknown: cols.unknown.length, dry: !o.write }) };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { ...base, error: msg, line: pickScoreLineOf({ scored: [], skipped: 0, files: 0, written: 0, unknown: 0, dry: !o.write, error: msg }) };
  }
}
