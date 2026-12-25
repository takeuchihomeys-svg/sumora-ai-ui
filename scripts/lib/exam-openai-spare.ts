// scripts/lib/exam-openai-spare.ts — 試験に回せる OpenAI の余りの関所（純関数・LLM なし・DB なし）。読みは exam-openai-spare-read.ts
//
// 2026-12-25 作業員W2（台帳 #1680・竹内さんの決め 12/24 KB 061d883d P1）:
//   竹内さん 12/24 23時台「だから試験のところとかも、もしあまりそうやったら全然オープン AI の方のやつ使えるんや使ってもいいし」。
//   余りの見込み＝枠×止める割合（0.95）−今の使用−区切りの終わりまでの本番と裏の比べの見込み・1晩の上限＝余りの見込み÷残りの晩。
//   この分は実の支払いが増えない＝1日 $5〜10 の試験の上限（Claude と DeepSeek）とは別に数え、報告では分ける（exam-conductor・exam-cost-daily）。
//   測る物: 12/23 の晩は審査の事情の網に当たる呼び出し 88回が試験の歯止めで止まり、その問題は比べに使えなかった（#1669 ③）。
//     網に当たる呼び出しは DeepSeek には出さない（竹内さんの決め）＝余りの内だけ OpenAI へ（app/lib/llm-alt-provider.ts の examSpareTarget）。
//   今の使用＝llm_usage_logs の gpt-%・text-embedding%（rpc llm_usage_tokens_by_model・影の止まりと同じ読み・全部の env）
//     ＋記録の無い影の見積もり（W1 #1677 ② scripts/lib/shadow-cost-estimate.ts・12/10〜24 の影 1,028回は費用の行が無い・既定は記録の1回あたり＝12/26 W2 #1680 ②・記録が少なければ幅の高い方）。
//     竹内さんに聞いた管理画面の額があれば（EXAM_OPENAI_SPARE_USED_USD とその時刻 EXAM_OPENAI_SPARE_USED_AT）、その額＋その時刻からの記録。
//   見込み＝前の7日の1日あたり（試験の OpenAI を除く・記録の無い影は見積もり）×区切りの終わりまでの日。
//   歯止め: 今の使用が試験の線に届いたら回さない。線の正本は W1 #1679 の app/lib/budget-over-line.ts の openaiStopAtUsdFor("exam")
//     （既定 枠×(止める割合−0.05)＝$450・EXAM_OPENAI_STOP_GAP で変える・影の線 $425 より下にはならない）。本番の道の歯止め（llm-alt-provider の
//     EXAM_OPENAI_STOP_LINE・1回ごと）と同じ線＝2か所で別の線を持たない（12/25 2時 W2: 前は影の線 $425 を自前で持っていた）。
//     食い違い（統括役の決め待ち）: KB 061d883d の題「順は本番→裏の比べ→試験」（試験の取り分が一番後＝試験が先に止まる）と、
//     12/24 夜の統括役「OpenAI が線に近づいた時に止める順は、裏の比べ→試験→本番（本番は最後まで残す）」（影が先に止まる）は影と試験の順が逆。
//     今の正本は後の方（W1 のコード）。前の方にするなら budget-over-line.ts の OPENAI_STOP_GAP_DEFAULT と min の向きを1か所で変える
import { openaiStopAtUsdFor } from "../../app/lib/budget-over-line";

type Env = Record<string, string | undefined>;
/** recUsd＝記録のある回の1回あたり（名札ごと）で数えた額（shadow-cost-estimate の recUsd・記録が少なければ null） */
export type ShadowEst = { n: number; lowUsd: number; highUsd: number; recUsd?: number | null };
export type SpareFacts = {
  nowMs: number;
  periodStartMs: number;
  periodEndMs: number;
  allowanceUsd: number;
  stopShare: number;
  /** 管理画面の額（無ければ 0）とその時刻（無ければ区切りの初め） */
  baseUsd: number;
  baseAtMs: number;
  /** base の時刻からの記録（gpt-%・text-embedding%・全部の env）。読めなければ null */
  recordedUsd: number | null;
  /** base の時刻からの記録の無い影（provider_shadow_logs の usd 0）の見積もり。読めなければ null */
  shadowUnrecorded: ShadowEst | null;
  /** 前の7日の記録・記録の無い影の見積もり */
  recorded7dUsd: number | null;
  shadowUnrecorded7d: ShadowEst | null;
  /** 前の7日の試験の OpenAI（env local%・学び learn_* は外す）の1回ごとの $。読めなければ null */
  examCalls7d: ReadonlyArray<{ atMs: number; usd: number }> | null;
  /** 今夜（JST 12時から）の試験の OpenAI の合計。読めなければ null */
  examTonightUsd: number | null;
  /** 読まなかった訳（昼など）。あれば止める */
  skipped?: string | null;
};
export type SpareMode = "off" | "shadow" | "on";
export type SpareDecision = {
  mode: SpareMode;
  /** EXAM_OPENAI_SPARE_MAX_CALLS を maxCalls にしてよい（on かつ止めない）。shadow・止める時は 0 にする */
  apply: boolean;
  hold: boolean;
  why: string | null;
  usedUsd: number | null;
  burnPerDayUsd: number | null;
  forecastUsd: number | null;
  spareUsd: number | null;
  stopAtUsd: number | null;
  nightsLeft: number;
  nightCapUsd: number;
  nightLeftUsd: number;
  perCallUsd: number;
  perCallFrom: "exam_p75" | "default";
  maxCalls: number;
  /** 記録の無い影の数え方（rec＝記録の1回あたり・既定／high・low＝幅の高い方・低い方） */
  est: "rec" | "low" | "high";
  line: string;
};
export const SPARE_NIGHT_MAX_USD_DEFAULT = 20;
export const SPARE_PER_CALL_USD_DEFAULT = 0.08;
export const SPARE_PER_CALL_MIN_N = 20;
/** 網に当たる問題1回の答えで余りの道を通る呼び出しの見込み（12/23: 88回÷網に当たる問題 15×2組 ≒ 3・少し多めに） */
export const SPARE_CALLS_PER_PROBLEM = 4;
const DAY = 86_400_000;

const lower = (v: string | undefined) => (v ?? "").trim().toLowerCase();
const numEnv = (env: Env, k: string, d: number, ok: (n: number) => boolean = (n) => n > 0) => { const s = (env[k] ?? "").trim(); const n = Number(s); return s && Number.isFinite(n) && ok(n) ? n : d; };
/** 入り切り（EXAM_OPENAI_SPARE=on の時だけ余りの道がある） */
export const spareOn = (env: Env) => lower(env.EXAM_OPENAI_SPARE) === "on";
/** 関所の形: off＝関所を通さない（EXAM_OPENAI_SPARE_MAX_CALLS は人が書いた値のまま）・shadow＝数えて書くだけ（回数は 0）・on（既定）＝数えた回数まで */
export function spareModeOf(env: Env): SpareMode {
  const m = lower(env.EXAM_OPENAI_SPARE_GATE);
  return m === "off" ? "off" : m === "shadow" ? "shadow" : "on";
}
/** 今夜の始め（試験の晩＝JST の12時で切る・exam-cost-daily の晩と同じ） */
export function nightStartMsOf(nowMs: number): number {
  const J = 9 * 3_600_000, H12 = 12 * 3_600_000;
  const d = new Date(nowMs + J - H12);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - J + H12;
}
function p75(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil(0.75 * s.length) - 1)];
}
/**
 * 2026-12-25 作業員W2（#1680 ③・統括役 12/25 4時「審査の事情で止まる問題は問題ごとに決まった送り先（main と on で同じ）で OpenAI へ」）:
 *   名簿の問題は1回の答えの全部の呼び出しを OpenAI の余りで答える（app/lib/exam-spare-problem.ts）＝1回の答えの見込みはブレインの段と下書きの段で分ける。
 *   12/24 の rt-main-1224r-m: DeepSeek 264回／回 58＝ブレインの段 約 4.6回・下書きの段は書き手 1回＋最後の確かめ 約 4.3回を足す
 */
export const SPARE_CALLS_PER_REP_BRAIN = 5;
export const SPARE_CALLS_PER_REP_DRAFT = 11;
export type SpareAssign = { ids: string[]; skipped: string[]; netN: number; estCalls: number; maxCalls: number; groups: number; line: string };
/**
 * 名簿を決める（純）。網に当たる問題（netIds・呼ぶ側の順＝表の組み方の順 外れ→足した問題→守り）を前から、見込み（回×1回の答え×組の数）が関所の回数に収まる物だけ取る。
 *   収まらない問題は飛ばして次を見る（同じ入力なら同じ名簿＝main と全部 on で同じ）。groups＝この名簿で流す組の数（本物の外れの表は main と全部 on の 2）
 */
export function assignSpareProblems(i: { netIds: readonly string[]; repsOf?: (id: string) => number; draftIds?: ReadonlySet<string>; maxCalls: number; groups: number }): SpareAssign {
  const groups = Math.max(1, Math.floor(Number(i.groups) || 1));
  const maxCalls = Math.max(0, Math.floor(Number(i.maxCalls) || 0));
  const net = [...new Set(i.netIds.map((x) => String(x).trim()).filter(Boolean))];
  const ids: string[] = [], skipped: string[] = [];
  let estCalls = 0;
  for (const id of net) {
    const reps = Math.max(1, Math.floor(Number(i.repsOf?.(id) ?? 1) || 1));
    const c = reps * (i.draftIds?.has(id) ? SPARE_CALLS_PER_REP_DRAFT : SPARE_CALLS_PER_REP_BRAIN) * groups;
    if (estCalls + c <= maxCalls) { ids.push(id); estCalls += c; } else skipped.push(id);
  }
  const head = `OpenAI の余り（問題ごとに決まった送り先・${groups > 1 ? "main と全部 on で同じ名簿" : "この回の名簿"}）`;
  const list = (xs: string[]) => `${xs.slice(0, 12).join(",")}${xs.length > 12 ? ` ほか ${xs.length - 12}` : ""}`;
  const line = !net.length ? `${head}: 網に当たる問題 0＝名簿なし`
    : `${head}: 網に当たる ${net.length}問のうち ${ids.length}問を OpenAI で${ids.length ? `（${list(ids)}）` : ""}・見込み ${estCalls}回／関所の回数 ${maxCalls}（1回の答え ブレイン ${SPARE_CALLS_PER_REP_BRAIN}・下書き ${SPARE_CALLS_PER_REP_DRAFT} 回×${groups}組）${skipped.length ? `・回数の外 ${skipped.length}（${list(skipped)}＝両方の組で網に当たれば止まる＝審査の事情で測れない）` : ""}`;
  return { ids, skipped, netN: net.length, estCalls, maxCalls, groups, line };
}
/** 網に当たる問題のうち、余りの回数で測れる見込みの問題の数 */
export function spareProblemsOf(maxCalls: number, reps: number): number {
  return Math.max(0, Math.floor(Math.max(0, maxCalls) / (SPARE_CALLS_PER_PROBLEM * Math.max(1, reps))));
}
/** 試験の線（今の使用がここに届いたら試験は回さない）。正本は budget-over-line.openaiStopAtUsdFor("exam")（本番の道の 1回ごとの歯止めと同じ線） */
export function examSpareStopAtUsd(allowanceUsd: number, stopShare: number, env: Env): number | null {
  return openaiStopAtUsdFor("exam", { allowanceUsd, stopShare }, env);
}

const $ = (v: number) => `$${v.toFixed(2)}`;
const md = (ms: number) => { const d = new Date(ms + 9 * 3_600_000); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`; };

/** 決め（純）。止める訳があれば hold・回数 0 */
export function decideExamSpare(f: SpareFacts, env: Env = {}): SpareDecision {
  const mode = spareModeOf(env);
  // 2026-12-26 作業員W2（#1680 ②・統括役 12/26 02時「12/25 からの記録の1回あたりで・幅の高い方をやめる」）: 既定は記録の1回あたり（rec）。
  //   区切りと前の7日の両方で記録の1回あたりが出せる時だけ rec（記録の無い回が 0 なら 0）・出せなければ幅の高い方（今まで通り・推測で安く数えない）。
  //   EXAM_OPENAI_SPARE_SHADOW_EST=high／low で幅に戻せる
  const wantEst = lower(env.EXAM_OPENAI_SPARE_SHADOW_EST);
  const recOf = (s: ShadowEst | null): number | null => (!s ? null : s.n === 0 ? 0 : s.recUsd != null && Number.isFinite(s.recUsd) && s.recUsd >= 0 ? s.recUsd : null);
  const recReady = recOf(f.shadowUnrecorded) != null && recOf(f.shadowUnrecorded7d) != null;
  const est: "rec" | "low" | "high" = wantEst === "low" ? "low" : wantEst === "high" ? "high" : recReady ? "rec" : "high";
  const recFellBack = wantEst !== "low" && wantEst !== "high" && !recReady;
  const pick = (s: ShadowEst | null) => (s ? (est === "rec" ? recOf(s) : est === "low" ? s.lowUsd : s.highUsd) : null);
  const nightMax = numEnv(env, "EXAM_OPENAI_SPARE_NIGHT_MAX_USD", SPARE_NIGHT_MAX_USD_DEFAULT);
  const calls = f.examCalls7d ?? [];
  const pc = calls.length >= SPARE_PER_CALL_MIN_N ? p75(calls.map((c) => c.usd).filter((x) => x > 0)) : null;
  const perCallUsd = pc && pc > 0 ? pc : numEnv(env, "EXAM_OPENAI_SPARE_PER_CALL_USD", SPARE_PER_CALL_USD_DEFAULT);
  const perCallFrom: SpareDecision["perCallFrom"] = pc && pc > 0 ? "exam_p75" : "default";
  const daysLeft = Math.max(0, (f.periodEndMs - f.nowMs) / DAY);
  const nightsLeft = Math.max(1, Math.ceil(daysLeft));
  const stopAtUsd = examSpareStopAtUsd(f.allowanceUsd, f.stopShare, env);
  const out: SpareDecision = { mode, apply: false, hold: true, why: null, usedUsd: null, burnPerDayUsd: null, forecastUsd: null, spareUsd: null, stopAtUsd, nightsLeft, nightCapUsd: 0, nightLeftUsd: 0, perCallUsd, perCallFrom, maxCalls: 0, est, line: "" };
  const head = `OpenAI の余り（試験・KB 061d883d・${mode === "on" ? "数えた回数まで" : mode === "shadow" ? "数えるだけ" : "関所なし"}）`;
  const stop = (why: string): SpareDecision => ({ ...out, hold: true, apply: false, maxCalls: 0, why, line: `${head}: 回さない（${why}）` });
  if (f.skipped) return stop(f.skipped);
  if (!(f.allowanceUsd > 0)) return stop("OpenAI の枠が分からない（本番の env の控え prod-env.json を確かめる）");
  const sh = pick(f.shadowUnrecorded), sh7 = pick(f.shadowUnrecorded7d);
  const exam7 = f.examCalls7d ? f.examCalls7d.reduce((a, c) => a + Math.max(0, c.usd), 0) : null;
  if (f.recordedUsd == null || f.recorded7dUsd == null || exam7 == null || f.examTonightUsd == null) return stop("OpenAI の使用額を読めない");
  if (sh == null || sh7 == null) return stop("影の記録の無い回の見積もりを作れない（shadow-cost-estimate）");
  const usedUsd = f.baseUsd + f.recordedUsd + sh;
  const burnPerDayUsd = Math.max(0, f.recorded7dUsd - exam7 + sh7) / 7;
  const forecastUsd = burnPerDayUsd * daysLeft;
  const spareUsd = f.allowanceUsd * f.stopShare - usedUsd - forecastUsd;
  const nightCapUsd = Math.min(nightMax, Math.max(0, spareUsd) / nightsLeft);
  const nightLeftUsd = Math.max(0, nightCapUsd - f.examTonightUsd);
  const maxCalls = Math.max(0, Math.floor(nightLeftUsd / perCallUsd + 1e-9));
  const n0 = { usedUsd, burnPerDayUsd, forecastUsd, spareUsd, nightCapUsd, nightLeftUsd, maxCalls };
  const usedTxt = `今の使用 ${$(usedUsd)}（${f.baseUsd > 0 ? `管理画面の額 ${$(f.baseUsd)}＋その後の記録` : "記録"} ${$(f.recordedUsd)}＋記録の無い影 ${f.shadowUnrecorded!.n}回の見積もり ${$(sh)}〈${est === "rec" ? "記録の1回あたり" : est === "high" ? `幅の高い方${recFellBack ? "・記録の1回あたりは記録が少なく使えない" : ""}` : "幅の低い方"}〉）`;
  const body = `${usedTxt}・区切りの終わり（${md(f.periodEndMs)}）までの本番と裏の比べの見込み ${$(forecastUsd)}（1日 ${$(burnPerDayUsd)}×${daysLeft.toFixed(1)}日・試験の分は除く）＝余り ${$(spareUsd)}（枠 ${$(f.allowanceUsd)}×${f.stopShare}）`;
  if (stopAtUsd != null && usedUsd >= stopAtUsd) return { ...stop(`今の使用 ${$(usedUsd)} が試験の線 ${$(stopAtUsd)} に届いた（止める順 裏の比べ→試験→本番・本番を最後まで残す）`), ...n0, maxCalls: 0, line: `${head}: ${body}→ 回さない（今の使用が試験の線 ${$(stopAtUsd)} に届いた）` };
  if (!(spareUsd > 0)) return { ...stop("余りの見込みが無い"), ...n0, maxCalls: 0, line: `${head}: ${body}→ 回さない（余りの見込みが無い）` };
  const tonight = `今夜の上限 ${$(nightCapUsd)}（残り ${nightsLeft}晩・1晩 ${$(nightMax)} まで）・今夜の試験の OpenAI ${$(f.examTonightUsd)}・1回 ${$(perCallUsd)}（${perCallFrom === "exam_p75" ? `前の7日の試験 ${calls.length}回の上から25%` : "既定"}）`;
  if (maxCalls <= 0) return { ...stop("今夜の上限を使い切った"), ...n0, maxCalls: 0, line: `${head}: ${body}→ ${tonight}→ 回さない（今夜の上限を使い切った）` };
  const apply = mode === "on";
  return { ...out, ...n0, hold: false, apply, why: null, line: `${head}: ${body}→ ${tonight}→ 回数 ${maxCalls}${apply ? "" : "（数えるだけ・回数は 0 のまま）"}` };
}

// ─── 見張り（流れの点検の1行・improve-flow-bottlenecks の exam_openai_spare） ───────────────────────────────
/** 試験の1回の記録（llm-test-harness の終わりに exam-cache/openai-spare/runs.jsonl へ1行） */
export type SpareRunLine = { at: string; route: string; blockedScreening: number; openaiCalls: number; openaiUsd: number; spareOn: boolean; spareTaken: number | null; spareMax: number | null;
  /** 2026-12-25 W2（#1680 ③）: problem＝送り先を問題ごとに決めた名簿の回・call＝回数の数えの回（前の形）。無い＝前の形の記録 */ spareMode?: "problem" | "call" | null;
  /** 名簿の問題の数 */ spareAssigned?: number | null;
  /** 名簿の問題の回なのに網で止めた呼び出し（1回の答えの上限・道の抜け） */ blockedAssigned?: number | null;
  /** 1回の答えの上限で断った呼び出し */ spareCapped?: number | null };
/** 関所の1回の記録（exam-cache/openai-spare/gate.jsonl へ1行） */
export type SpareGateLine = { at: string; label: string | null; mode: SpareMode; hold: boolean; why: string | null; spareUsd: number | null; nightCapUsd: number; maxCalls: number };
export type ExamSpareFact = { runs: SpareRunLine[]; gates: SpareGateLine[] };
export const SPARE_WATCH_HOURS = 48;
/** 判定（純）: 48時間の試験で審査の事情の網に当たって止まった呼び出しが、余りの道で測れたか。赤＝道が off・上限の内なのに止まった（道の抜け） */
export function examSpareVerdict(f: ExamSpareFact | null | undefined, nowMs: number): { state: "ok" | "bad" | "unknown"; why: string } {
  if (f === undefined) return { state: "unknown", why: "読んでいない" };
  if (f === null) return { state: "unknown", why: "試験の記録（exam-cache/openai-spare/runs.jsonl）が無い＝この見張りの入った後の試験がまだ無い" };
  const since = nowMs - SPARE_WATCH_HOURS * 3_600_000;
  // 2026-12-25 W2（#1721 の点検で見つけた同じ型）: 行は runs.jsonl の生の JSON＝欄の欠けた行（古い版・途中で切れた行）は数が NaN になり「止まった 0」の緑と言っていた。
  //   数の欄が数でない行は数えない（読めない行の数は訳に出す）・読める行が無ければ ？（緑と言わない）
  const isNum = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
  const inWin = f.runs.filter((r) => r && Date.parse(String(r.at)) >= since);
  const runs = inWin.filter((r) => isNum(r.blockedScreening) && isNum(r.openaiCalls)).map((r) => ({ ...r, route: String(r.route ?? "?") }));
  const unreadable = inWin.length - runs.length;
  if (!runs.length) return { state: "unknown", why: unreadable ? `${SPARE_WATCH_HOURS}時間の試験の記録 ${unreadable}行が読めない（数の欄が無い・古い版の行）` : `${SPARE_WATCH_HOURS}時間の試験の記録が無い` };
  const blocked = runs.reduce((a, r) => a + Math.max(0, r.blockedScreening), 0);
  const oa = runs.reduce((a, r) => a + Math.max(0, r.openaiCalls), 0);
  const base = `${SPARE_WATCH_HOURS}時間の試験 ${runs.length}回: 審査の事情で止まった呼び出し ${blocked}・OpenAI ${oa}回${unreadable ? `（読めない行 ${unreadable}）` : ""}`;
  if (!blocked) return { state: "ok", why: base };
  // 2026-12-25 W2（#1680 ③）: 名簿の回は「名簿の問題なのに止まった」だけが抜け（名簿の外の問題が止まるのは main と on で同じ＝余りの回数の外）
  const leakAssigned = runs.filter((r) => r.spareOn && r.spareMode === "problem" && (r.blockedAssigned ?? 0) > 0);
  if (leakAssigned.length) return { state: "bad", why: `${base}＝名簿の問題（main と全部 on で同じ送り先）なのに網で止まった回 ${leakAssigned.length}（${leakAssigned.slice(0, 3).map((r) => `${r.route.replace(/^script:/, "")} ${r.blockedAssigned}回${r.spareCapped ? `・上限で断った ${r.spareCapped}` : ""}`).join("・")}）＝1回の答えの上限（EXAM_OPENAI_SPARE_PER_REP_MAX）・晩の途中で試験の線に届いた（examOpenaiStopWhy）・余りの道の抜け（app/lib/llm-alt-provider.ts）のどれか＝その問題は main と全部 on で送り先がそろわない` };
  const leak = runs.filter((r) => r.spareOn && r.spareMode !== "problem" && r.blockedScreening > 0 && r.spareMax != null && (r.spareTaken ?? 0) < r.spareMax);
  if (leak.length) return { state: "bad", why: `${base}＝余りの上限の内なのに止まった回 ${leak.length}（${leak.slice(0, 3).map((r) => r.route.replace(/^script:/, "")).join("・")}）＝余りの道の抜け（app/lib/llm-alt-provider.ts の examSpareTarget の前で Claude に回る道を探す）` };
  if (!runs.some((r) => r.spareOn)) return { state: "bad", why: `${base}＝余りの道が off（EXAM_OPENAI_SPARE=on で OpenAI の余りの内で測れる・竹内さんの決め KB 061d883d）` };
  const g = [...f.gates].filter((x) => Date.parse(x.at) >= since).sort((a, b) => b.at.localeCompare(a.at))[0];
  const prob = runs.filter((r) => r.spareOn && r.spareMode === "problem");
  const probTxt = prob.length ? `・問題ごとの名簿の回 ${prob.length}（名簿の外で止まった＝余りの回数の外 ${prob.reduce((a, r) => a + Math.max(0, r.blockedScreening), 0)}）` : "";
  return { state: "ok", why: `${base}・余りの道は on（上限まで使った／関所: ${g ? (g.hold ? `回さない＝${g.why ?? "?"}` : `${g.maxCalls}回`) : "記録なし"}${probTxt}）` };
}

/** 2026-12-25 作業員W2（#1680・竹内さんの決め 12/24 KB 061d883d）: 結果の費用（"$0.321" の形）から OpenAI の分を引いた実の支払い（Claude と DeepSeek）。読めなければ元のまま */
export function realPartUsd(usd: string | number | null | undefined, usdOpenai: string | number | null | undefined): string | number | null {
  if (usd == null || String(usd).trim() === "") return null;
  const n = (v: unknown) => { const t = String(v ?? "").replace(/[^0-9.]/g, ""); return t === "" ? NaN : Number(t); };
  const a = n(usd), o = usdOpenai == null || String(usdOpenai).trim() === "" ? 0 : n(usdOpenai);
  if (!Number.isFinite(a) || !Number.isFinite(o)) return usd;
  return Math.max(0, Math.round((a - o) * 10000) / 10000);
}
