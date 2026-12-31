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
import { EXAM_BUDGET_KB, EXAM_OPENAI_DAILY_CAP_USD, OPENAI_NIGHT_CAP_ENV, examOpenaiNightCapUsd } from "./exam-budget-canon";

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
  /** 2026-12-28 統括役（#1953）: 係の列でまだ流れていない OpenAI の依頼の上限の合計（今夜の分・exam-cost-gate.openaiQueuedTonightUsd）。
   *  今夜の残りから先に取っておく（係の依頼と余りの道を合わせて1日の上限に収める）。読めない・無い＝0 */
  openaiQueuedUsd?: number | null;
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
  /** 今夜の上限＝baseCapUsd＋extraCapUsd（2026-12-26 から・足しが 0 なら余り÷残りの晩だけ） */
  nightCapUsd: number;
  nightLeftUsd: number;
  /** 晩の初めの余り（今の余り＋今夜すでに使った試験の分）÷残りの晩（1晩 EXAM_OPENAI_SPARE_NIGHT_MAX_USD まで）。12/26 より前は今の余りで割っていた（今夜の分を2度引く） */
  baseCapUsd: number;
  /** 竹内さんの足し（KB 07d4d82a・EXAM_OPENAI_EXTRA_NIGHT_USD）の env の額と、試験の線で切った今夜の分・今夜すでに使った分・残り */
  extraEnvUsd: number;
  extraCapUsd: number;
  extraUsedUsd: number;
  extraLeftUsd: number;
  /** 足しの env が読めなかった訳（あれば足しは 0） */
  extraWhy: string | null;
  perCallUsd: number;
  perCallFrom: "exam_p75" | "default";
  maxCalls: number;
  /** 記録の無い影の数え方（rec＝記録の1回あたり・既定／high・low＝幅の高い方・低い方） */
  est: "rec" | "low" | "high";
  line: string;
};
/** 1晩の余りの分の上限（EXAM_OPENAI_SPARE_NIGHT_MAX_USD の既定）。2026-12-28 統括役（#1953）: $20 → 試験の OpenAI の1日の上限（正本 exam-budget-canon・竹内さんの決め d2c52b34 $10） */
export const SPARE_NIGHT_MAX_USD_DEFAULT = EXAM_OPENAI_DAILY_CAP_USD;
export const SPARE_PER_CALL_USD_DEFAULT = 0.08;
export const SPARE_PER_CALL_MIN_N = 20;
/** 網に当たる問題1回の答えで余りの道を通る呼び出しの見込み（12/23: 88回÷網に当たる問題 15×2組 ≒ 3・少し多めに） */
export const SPARE_CALLS_PER_PROBLEM = 4;
const DAY = 86_400_000;

// ─── 晩ごとの足し（2026-12-26 作業員W2・竹内さんの決め KB 07d4d82a「２０ドルまいばんつかってよい」・統括役 12/26 23時台の頼み）─────────────
//   理解の書面: ①形＝順に行う手の1つ（今夜の上限を数える手に「足し」を1つ足す）。分かれ道ではない（足しが 0 なら今まで通りの数）。
//   ②前提＝前: 余り（枠×止める割合−今の使用−区切りの終わりまでの本番と裏の比べの見込み）と余り÷残りの晩が先に決まる。後: 今夜の残り→回数→止める／通す。
//     今の使用には今夜すでに使った試験の分が入る（rpc は全部の env）＝余りの分も足しの切りも晩の初めの形（今夜の分を戻す）で数え、今夜の分は今夜の残りで1回だけ引く
//     （足しちょうどまで使える・足しを使った額が晩の途中で増えて見えない）。
//     例外＝env が無い（既定 $20）・0（足しを止める）・読めない値（足しは 0＝安全側・訳を出す）・試験の線が分からない（足しは 0）・余りが無い／線に届いた（今まで通り止める）。
//   ③入れ物＝今夜の上限（nightCapUsd）は1つの数のまま、内訳（余りの分 baseCapUsd・足し extraCapUsd・使った足し extraUsedUsd）を決めと関所の行に持たせる
//     （報告と費用の行で「竹内さんの足し 07d4d82a」と分けて出せる）。
//   ④統括役の言葉「1晩の上限は「余り÷残りの晩」＋足し」「足しは月の枠の歯止め（$450）を越えない内側（月の線が先に効く）」＝
//     足しは、試験の線（openaiStopAtUsdFor("exam")・正本はそのまま）−今の使用−本番と裏の比べの見込み−余りの分、で切る（本番の分を残す）。
//   2026-12-28 統括役（#1953）: 竹内さんの決め d2c52b34（12/27 23時台「試験のopenai１日１０ドルまで」）が 07d4d82a を置き換えた＝足しの既定は $0。
//     env で足しを書いても、今夜の上限は試験の OpenAI の1日の上限（exam-budget-canon.examOpenaiNightCapUsd・既定 $10）を越えない（decideExamSpare で切る）
export const SPARE_EXTRA_NIGHT_USD_DEFAULT = 0;
export const SPARE_EXTRA_ENV = "EXAM_OPENAI_EXTRA_NIGHT_USD";
export const SPARE_EXTRA_KB = "07d4d82a";
/** 足しの env を読む（無い・空＝既定 $0〈d2c52b34〉・0＝止める・数でない／負＝読めない＝0 で訳を返す） */
export function extraNightUsdOf(env: Env): { usd: number; why: string | null } {
  const raw = (env[SPARE_EXTRA_ENV] ?? "").trim();
  if (!raw) return { usd: SPARE_EXTRA_NIGHT_USD_DEFAULT, why: null };
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return { usd: 0, why: `${SPARE_EXTRA_ENV} が読めない（${raw.slice(0, 20)}）＝足しは 0` };
  return { usd: n, why: null };
}
/**
 * 足しの今夜の分（純）。試験の線までの残り（lineRoomUsd＝線−今の使用−本番と裏の比べの見込み＋今夜すでに使った試験の分）から余りの分を引いた額で切る＝月の線が先に効く。
 *   線が分からない（null）・足しが 0 以下は 0
 */
export function extraNightCapOf(i: { extraUsd: number; baseCapUsd: number; lineRoomUsd: number | null }): number {
  if (!(i.extraUsd > 0) || i.lineRoomUsd == null || !Number.isFinite(i.lineRoomUsd)) return 0;
  return Math.max(0, Math.min(i.extraUsd, i.lineRoomUsd - Math.max(0, i.baseCapUsd)));
}
/** 今夜の試験の OpenAI のうち足しの分（余りの分を越えた分・足しの今夜の分まで） */
export const extraUsedOf = (i: { examTonightUsd: number; baseCapUsd: number; extraCapUsd: number }): number =>
  Math.max(0, Math.min(i.extraCapUsd, i.examTonightUsd - i.baseCapUsd));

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
  const ex = extraNightUsdOf(env);
  const out: SpareDecision = { mode, apply: false, hold: true, why: null, usedUsd: null, burnPerDayUsd: null, forecastUsd: null, spareUsd: null, stopAtUsd, nightsLeft, nightCapUsd: 0, nightLeftUsd: 0,
    baseCapUsd: 0, extraEnvUsd: ex.usd, extraCapUsd: 0, extraUsedUsd: 0, extraLeftUsd: 0, extraWhy: ex.why, perCallUsd, perCallFrom, maxCalls: 0, est, line: "" };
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
  // 2026-12-26 作業員W2（足しを入れる時に見つけた前からの数えの重なり）: 今の使用（rpc は全部の env）には今夜すでに使った試験の OpenAI が入っている。
  //   今までは余り（今夜の分を引いた後）÷残りの晩を上限にして、さらに今夜の残り＝上限−今夜の分でもう一度引いていた＝今夜の分を（1＋1/残りの晩）倍に数え、
  //   上限の手前で止まり、足しを使った額も多く出る（今夜の分が増えるほど余りの分が縮む）。今夜の上限は晩の初めの余り（余り＋今夜の分）÷残りの晩で数え、
  //   今夜の分は今夜の残りで1回だけ引く。止める訳（余りの見込みが無い・試験の線に届いた）は今の余り・今の使用のまま
  const spareNightStartUsd = spareUsd + Math.max(0, f.examTonightUsd);
  // 2026-12-28 統括役（#1953・竹内さんの決め d2c52b34）: 今夜の上限は試験の OpenAI の1日の上限（正本・既定 $10・off で無し）を越えない（余りの分も足しも）
  const hard = examOpenaiNightCapUsd(env);
  const baseCapUsd = Math.min(nightMax, hard ?? Infinity, Math.max(0, spareNightStartUsd) / nightsLeft);
  // 竹内さんの足し（KB 07d4d82a）: 試験の線までの晩の初めの残り（今夜の分を戻す・本番と裏の比べの見込みは引く＝本番の分を残す）から余りの分を引いた額で切る
  const lineRoomUsd = stopAtUsd == null ? null : stopAtUsd - (usedUsd - Math.max(0, f.examTonightUsd)) - forecastUsd;
  const extraLineCapUsd = extraNightCapOf({ extraUsd: ex.usd, baseCapUsd, lineRoomUsd });
  const extraCapUsd = Math.min(extraLineCapUsd, hard == null ? Infinity : Math.max(0, hard - baseCapUsd));
  const nightCapUsd = baseCapUsd + extraCapUsd;
  const queuedUsd = Math.max(0, Number(f.openaiQueuedUsd ?? 0) || 0);
  const nightLeftUsd = Math.max(0, nightCapUsd - f.examTonightUsd - queuedUsd);
  const extraUsedUsd = extraUsedOf({ examTonightUsd: f.examTonightUsd, baseCapUsd, extraCapUsd });
  const extraLeftUsd = Math.max(0, extraCapUsd - extraUsedUsd);
  const maxCalls = Math.max(0, Math.floor(nightLeftUsd / perCallUsd + 1e-9));
  const n0 = { usedUsd, burnPerDayUsd, forecastUsd, spareUsd, nightCapUsd, nightLeftUsd, baseCapUsd, extraCapUsd, extraUsedUsd, extraLeftUsd, maxCalls };
  const usedTxt = `今の使用 ${$(usedUsd)}（${f.baseUsd > 0 ? `管理画面の額 ${$(f.baseUsd)}＋その後の記録` : "記録"} ${$(f.recordedUsd)}＋記録の無い影 ${f.shadowUnrecorded!.n}回の見積もり ${$(sh)}〈${est === "rec" ? "記録の1回あたり" : est === "high" ? `幅の高い方${recFellBack ? "・記録の1回あたりは記録が少なく使えない" : ""}` : "幅の低い方"}〉）`;
  const body = `${usedTxt}・区切りの終わり（${md(f.periodEndMs)}）までの本番と裏の比べの見込み ${$(forecastUsd)}（1日 ${$(burnPerDayUsd)}×${daysLeft.toFixed(1)}日・試験の分は除く）＝余り ${$(spareUsd)}（枠 ${$(f.allowanceUsd)}×${f.stopShare}）`;
  if (stopAtUsd != null && usedUsd >= stopAtUsd) return { ...stop(`今の使用 ${$(usedUsd)} が試験の線 ${$(stopAtUsd)} に届いた（止める順 裏の比べ→試験→本番・本番を最後まで残す）`), ...n0, maxCalls: 0, line: `${head}: ${body}→ 回さない（今の使用が試験の線 ${$(stopAtUsd)} に届いた）` };
  if (!(spareUsd > 0)) return { ...stop("余りの見込みが無い"), ...n0, maxCalls: 0, line: `${head}: ${body}→ 回さない（余りの見込みが無い）` };
  const extraTxt = ex.why ? `〈${ex.why}〉` : !(ex.usd > 0) ? `〈${SPARE_EXTRA_ENV}=0＝足しを止めた〉`
    : extraCapUsd < extraLineCapUsd ? `〈${SPARE_EXTRA_ENV} ${$(ex.usd)}・試験の OpenAI の1日の上限 ${$(hard ?? 0)} の内で切った〉`
    : extraCapUsd < ex.usd ? `〈${SPARE_EXTRA_ENV} ${$(ex.usd)}・試験の線 ${stopAtUsd == null ? "不明" : $(stopAtUsd)} の内で切った〉` : "";
  // 足しの env が無い（既定 $0・d2c52b34）時は足しの欄を出さない（07d4d82a は退役）
  const extraShown = !!(env[SPARE_EXTRA_ENV] ?? "").trim() || ex.usd > 0;
  const hardTxt = hard == null ? `〈試験の OpenAI の1日の上限なし（${OPENAI_NIGHT_CAP_ENV}=off）〉` : `〈試験の OpenAI は1日 ${$(hard)} まで・${EXAM_BUDGET_KB}〉`;
  const tonight = `今夜の上限 ${$(nightCapUsd)}${hardTxt}（晩の初めの余り ${$(spareNightStartUsd)}÷残り ${nightsLeft}晩 ${$(baseCapUsd)}〈1晩 ${$(nightMax)} まで〉${extraShown ? `＋竹内さんの足し ${SPARE_EXTRA_KB} ${$(extraCapUsd)}${extraTxt}` : ""}）・今夜の試験の OpenAI ${$(f.examTonightUsd)}${extraShown ? `（うち足し ${$(extraUsedUsd)}）` : ""}${queuedUsd > 0 ? `・係の列でまだ流れていない OpenAI の依頼の上限 ${$(queuedUsd)} を取っておく` : ""}・1回 ${$(perCallUsd)}（${perCallFrom === "exam_p75" ? `前の7日の試験 ${calls.length}回の上から25%` : "既定"}）`;
  if (maxCalls <= 0) return { ...stop("今夜の上限を使い切った"), ...n0, maxCalls: 0, line: `${head}: ${body}→ ${tonight}→ 回さない（今夜の上限を使い切った）` };
  const apply = mode === "on";
  return { ...out, ...n0, hold: false, apply, why: null, line: `${head}: ${body}→ ${tonight}→ 回数 ${maxCalls}${apply ? "" : "（数えるだけ・回数は 0 のまま）"}` };
}

// ─── 試験のブレインと書き手の送り先を関所で決める（2026-12-26 作業員W2・台帳 #1680 ③・竹内さんの決め KB a92080dd・統括役 12/26 02時） ───────────
//   竹内さん 12/26 1時台「試験も OpenAI の API 使っていく形が一番いい…余裕があるんやったらね」＝余りがある夜は試験のブレインと書き手を OpenAI で先に
//   （EXAM_BRAIN_PROVIDER／EXAM_WRITER_PROVIDER=openai・off と on を同じ送り先）・余りが無い夜だけ DeepSeek。今は EXAM_BRAIN_PROVIDER=openai の回に上限が掛からない。
//   理解の書面: ① 形＝分かれ道（回の頭で1回: 名指しの OpenAI の回／前が OpenAI の回／前の無い回／前が DeepSeek・main・分からない回）。
//   ② 前提＝入口は回の頭（前（main）を作る前）・関所の今夜の残り（夜だけ数える）と1回の $（前の7日の試験の上から25%）。出口＝そのまま／OpenAI に替える／止める。
//     例外＝最後の確かめ・前（main）を作る子（送り先を外す＝defaultEnvOf）・昼（関所が数えない）。
//   ③ 入れ物＝env の EXAM_BRAIN_PROVIDER／EXAM_WRITER_PROVIDER（回の頭で入れれば、録音の鍵・使い方の表の版・結果の meta.providerProfiles が全部その回の送り先になる）。
//     前の送り先は前の結果の meta.providerProfiles（11/24 から）で読める。前（main）の取り置きは送り先を鍵に持たない＝main と比べる回は替えない。
//     替える係は前の組と同じ係だけ（前がブレインだけ OpenAI ならブレインだけ）・使い方の表（provider-profile）の版が今決まる係だけ
//     （11/24 の決め・exam-conductor の積む前の確かめと同じ＝決まらなければ替えない／前と同じでないと壊れる回は止める）。EXAM_ はスイッチの指紋の外＝同じ label の続き（結果がある）は
//     その label の meta の送り先のまま（10/21 の「同じ label の続きを違うスイッチで回さない」をここで送り先にも当てる）。
//   ④ 言い直し: 余りがある夜は、比べが壊れない回だけ試験のブレインと書き手を OpenAI に替える。前の無い回は on の組の分も取っておける時だけ替える。
//     名指しの OpenAI の回と前が OpenAI の回は、今夜の残りに収まらなければ止める（DeepSeek で流すと比べが壊れる）。
//   段: EXAM_PROVIDER_AUTO=off／shadow（既定・数えて書くだけ）／on（替える・止める）
export type ProviderAutoMode = "off" | "shadow" | "on";
export function providerAutoModeOf(env: Env): ProviderAutoMode {
  const m = lower(env.EXAM_PROVIDER_AUTO);
  return m === "on" ? "on" : m === "off" ? "off" : "shadow";
}
/** 名指しの OpenAI の係（EXAM_BRAIN_PROVIDER／EXAM_WRITER_PROVIDER=openai） */
export function examOpenaiRolesOf(env: Env): { brain: boolean; writer: boolean } {
  return { brain: lower(env.EXAM_BRAIN_PROVIDER) === "openai", writer: lower(env.EXAM_WRITER_PROVIDER) === "openai" };
}
/** 1回の答えで OpenAI の係に行く呼び出しの見込み（多めに）: ブレインの係は1回の答えの全部（SPARE_CALLS_PER_REP_BRAIN）・書き手の係は下書きの問題で2回 */
export const PROVIDER_CALLS_PER_REP_WRITER = 2;
/** 前の組の送り先: none＝前の無い回（off の組）・main＝前（main）と比べる回・openai／deepseek＝前の結果の meta.providerProfiles・unknown＝読めない */
export type ProviderPartner = "none" | "main" | "openai" | "deepseek" | "unknown";
export type ProviderRoles = { brain: boolean; writer: boolean };
/** 結果の meta から OpenAI だった係を読む（純）。providerProfiles が無い（11/24 より前の形）・版の分からない係がある（unknown）・読めない時は null */
export function providerRolesOfMeta(meta: unknown): ProviderRoles | null {
  const pp = (meta && typeof meta === "object" ? (meta as { providerProfiles?: { brain?: unknown; writer?: unknown; unknown?: unknown } }).providerProfiles : null) ?? null;
  if (!pp || typeof pp !== "object") return null;
  if (Array.isArray(pp.unknown) && pp.unknown.length) return null; // OpenAI だったが係の版が分からない＝どの係か読めない
  return { brain: !!pp.brain, writer: !!pp.writer };
}
/** 前の結果の meta から送り先を読む（純）。読めない時は unknown */
export function providerPartnerOfMeta(meta: unknown): ProviderPartner {
  const r = providerRolesOfMeta(meta);
  if (!r) return "unknown";
  return r.brain || r.writer ? "openai" : "deepseek";
}
const rolesText = (r: ProviderRoles) => (r.brain && r.writer ? "ブレイン＋書き手" : r.brain ? "ブレイン" : r.writer ? "書き手" : "DeepSeek");
export type ProviderPlanIn = {
  mode: ProviderAutoMode;
  manual: { brain: boolean; writer: boolean };
  /** 関所の決め（今夜の残り・1回の $・止める訳）。skipped＝昼など数えなかった */
  /** extraLeftUsd＝今夜の残りのうち竹内さんの足し（KB 07d4d82a）の分（無い＝0・行で分けて出すだけ・決めは nightLeftUsd で数える） */
  gate: { hold: boolean; why: string | null; nightLeftUsd: number; perCallUsd: number; skipped: boolean; extraLeftUsd?: number };
  /** この回の答えの数（問題×回数）・そのうち下書きの段の数 */
  reps: number;
  draftReps: number;
  partner: ProviderPartner;
  /** 前の組で OpenAI だった係（partner が openai の時・前の結果の meta から）。無い時は両方とみる */
  partnerRoles?: ProviderRoles | null;
  /** 同じ label の続き（結果がある）: その label の meta の送り先・読めない＝unknown・続きでない＝null */
  resume?: ProviderRoles | "unknown" | null;
  /** 係ごとに今の使い方の表（app/lib/provider-profile.ts）の版が決まるか（11/24 の決め「GPT は性質に合わせた使い方の表を必ず通す」・exam-conductor の積む前の確かめと同じ）。無い時は決まるとみる */
  profileOk?: ProviderRoles | null;
  /** 替えない訳（最後の確かめ・前（main）を作る子） */
  skip: string | null;
  /** 2026-12-29 作業員W2（#1680・統括役 12/29 11時台の決め A）: この回の上限（EXAM_MAX_USD＝係が依頼の --cap-usd から渡す・capUsdOf）。無い時は null＝今まで通り見込みで数える */
  capUsd?: number | null;
};
/** estUsd＝見込み（呼び出しの数×1回）・countUsd＝今夜の残りと比べた額（見込みと回の上限の小さい方）・capUsd＝回の上限（無い＝null） */
export type ProviderPlan = { action: "keep" | "to_openai" | "hold"; apply: boolean; estUsd: number; countUsd: number; capUsd: number | null; why: string; line: string; /** 替える（数えた）係 */ roles: ProviderRoles };
/** 決め（純）。apply＝on の段で実際に替える・止める（shadow は書くだけ） */
export function planExamProvider(i: ProviderPlanIn): ProviderPlan {
  const reps = Math.max(0, Math.floor(Number(i.reps) || 0)), draftReps = Math.max(0, Math.min(reps, Math.floor(Number(i.draftReps) || 0)));
  const per = Number.isFinite(i.gate.perCallUsd) && i.gate.perCallUsd > 0 ? i.gate.perCallUsd : SPARE_PER_CALL_USD_DEFAULT;
  const callsOf = (r: ProviderRoles) => (r.brain ? reps * SPARE_CALLS_PER_REP_BRAIN : 0) + (r.writer ? draftReps * PROVIDER_CALLS_PER_REP_WRITER : 0);
  const both = { brain: true, writer: true };
  const manualAny = i.manual.brain || i.manual.writer;
  const resume = i.resume ?? null;
  const resumeRoles = resume && resume !== "unknown" ? resume : null;
  const pRoles = i.partnerRoles && (i.partnerRoles.brain || i.partnerRoles.writer) ? i.partnerRoles : both;
  // 数える係: 名指し＞同じ label の続きの前の送り先＞前の組の係＞両方
  const roles: ProviderRoles = manualAny ? { ...i.manual } : resumeRoles && (resumeRoles.brain || resumeRoles.writer) ? { ...resumeRoles } : i.partner === "openai" ? { ...pRoles } : both;
  const estUsd = Math.round(callsOf(roles) * per * 10000) / 10000;
  // 2026-12-29 作業員W2（#1680・統括役 12/29 11時台の決め A「上限は回の中の本当の止めなので、回の頭も見込みと回の上限の小さい方で数えるのが正しい」）:
  //   見込みは記録の 2.0〜7.8倍（12/26〜12/28 の名指しの OpenAI の回 42・中央 4.4倍・1回の答えを5回と数える／記録は約1〜2.4回）。
  //   見込みのまま今夜の残りと比べると、回の上限で収まる回を回の頭で止める（12/28 の night-oa: 見込み $6.39＞今夜の残り $3.44 で止めたつもり・回の上限 $3.00 は内・
  //   数えるだけの段なので流れた。frs-oa の対は on の段＝見込み約 $3.3 のままだと残りが足りない晩に止まる）。12/27 の対の止めは関所の止め（今夜の上限を使い切った）＝この直しでも止まる。
  //   今夜の残りと比べる額＝見込みと回の上限（EXAM_MAX_USD）の小さい方。上限の無い回は今まで通り見込み。上限は次の問題の前で止める＝1問ぶん越え得る（行に出す）
  const capUsd = typeof i.capUsd === "number" && Number.isFinite(i.capUsd) && i.capUsd > 0 ? i.capUsd : null;
  const countUsd = capUsd != null ? Math.min(estUsd, capUsd) : estUsd;
  const left = Math.max(0, Number(i.gate.nightLeftUsd) || 0);
  const head = `試験の送り先（OpenAI の余り・KB a92080dd・${i.mode === "on" ? "替える" : i.mode === "shadow" ? "数えるだけ" : "関所なし"}）`;
  const done = (action: ProviderPlan["action"], why: string): ProviderPlan => {
    const apply = i.mode === "on" && action !== "keep";
    const tail = action === "keep" ? "そのまま" : action === "to_openai" ? (apply ? `OpenAI に替える（${rolesText(roles)}）` : `OpenAI に替えたつもり（${rolesText(roles)}・数えるだけ）`) : (apply ? "回さない" : "止めたつもり（数えるだけ）");
    return { action, apply, estUsd, countUsd, capUsd, why, line: `${head}: ${why}→ ${tail}`, roles };
  };
  if (i.mode === "off") return done("keep", "EXAM_PROVIDER_AUTO=off");
  if (i.skip) return done("keep", i.skip);
  const est = `見込み $${estUsd.toFixed(2)}（答え ${reps}・うち下書き ${draftReps}・1回 $${per.toFixed(3)}）${capUsd != null && capUsd < estUsd ? `→ 回の上限 $${capUsd.toFixed(2)} で数える（上限は次の問題の前で止める＝1問ぶん越え得る）` : ""}`;
  // 竹内さんの足し（KB 07d4d82a）: 今夜の残りのうち足しの分を行で分けて出す（数える額が余りの分を越えて足しに入る時は「足しを使う」と書く）
  const extraLeft = Math.max(0, Math.min(left, Number(i.gate.extraLeftUsd) || 0));
  const room = `今夜の残り $${left.toFixed(2)}${extraLeft > 0 ? `（うち竹内さんの足し ${SPARE_EXTRA_KB} $${extraLeft.toFixed(2)}${countUsd > left - extraLeft + 1e-9 && countUsd <= left ? "・足しを使う" : ""}）` : ""}`;
  // 替える前に、替える係の使い方の表の版が今決まるか（決まらない係は OpenAI で流さない）。mustSame＝前と同じ送り先でないと比べが壊れる回（止める）
  const pOk = i.profileOk ?? { brain: true, writer: true };
  const profileMiss = (roles.brain && !pOk.brain) || (roles.writer && !pOk.writer);
  const toOpenai = (why: string, mustSame: boolean): ProviderPlan =>
    !profileMiss ? done("to_openai", why)
      : mustSame ? done("hold", `${why}・使い方の表の版が決まらない係がある（11/24 の決め・provider-profile）＝OpenAI で流せない・DeepSeek で流すと比べが壊れる`)
        : done("keep", `${why}・使い方の表の版が決まらない係がある（11/24 の決め・provider-profile）＝DeepSeek のまま`);
  // 同じ label の続き: 前に回した送り先のまま（EXAM_ は指紋の外＝結果の meta の送り先で見る）
  if (resume === "unknown") return done("keep", "同じ label の続き・前の送り先が読めない（替えない）");
  if (resumeRoles) {
    const same = (a: ProviderRoles, b: ProviderRoles) => a.brain === b.brain && a.writer === b.writer;
    if (manualAny && !same(resumeRoles, i.manual)) return done("hold", `同じ label の続きを別の送り先で回さない（前 ${rolesText(resumeRoles)}・今 ${rolesText(i.manual)}）`);
    if (!manualAny) {
      if (!resumeRoles.brain && !resumeRoles.writer) return done("keep", "同じ label の続き・前は DeepSeek（同じ送り先のまま）");
      if (i.gate.skipped || i.gate.hold) return done("hold", `同じ label の続き・前は OpenAI（${rolesText(resumeRoles)}）・関所が回さない（${i.gate.why ?? "?"}）＝DeepSeek で続けると混ざる`);
      return countUsd <= left ? toOpenai(`同じ label の続き・前は OpenAI・${est} は ${room} の内（同じ送り先に）`, true) : done("hold", `同じ label の続き・前は OpenAI・${est} が ${room} を越える（DeepSeek で続けると混ざる）`);
    }
  }
  if (manualAny) {
    // 名指しの OpenAI の回: 昼は関所が数えない＝止めない（昼の OpenAI の係の依頼は今まで通り）
    if (i.gate.skipped) return done("keep", `名指しの OpenAI の回・関所が数えていない（${i.gate.why ?? "?"}）＝上限を見ない`);
    if (!i.gate.hold && countUsd <= left) return done("keep", `名指しの OpenAI の回・${est} は ${room} の内`);
    return done("hold", `名指しの OpenAI の回・${est} が ${i.gate.hold ? `関所の止め（${i.gate.why ?? "?"}）` : `${room} を越える`}（DeepSeek に替えると前との比べが壊れる）`);
  }
  if (i.partner === "main") return done("keep", "前（main）と比べる回（前は送り先を外して作る＝今だけ OpenAI にすると比べが壊れる）");
  if (i.partner === "deepseek") return done("keep", "前の組が DeepSeek（同じ送り先のまま）");
  if (i.partner === "unknown") return done("keep", "前の組の送り先が読めない（替えない）");
  if (i.gate.skipped || i.gate.hold) return done(i.partner === "openai" ? "hold" : "keep", `関所が回さない（${i.gate.why ?? "?"}）${i.partner === "openai" ? "・前の組が OpenAI＝DeepSeek で流すと比べが壊れる" : "＝DeepSeek のまま"}`);
  if (i.partner === "openai") return countUsd <= left ? toOpenai(`前の組が OpenAI・${est} は ${room} の内（同じ送り先に）`, true) : done("hold", `前の組が OpenAI・${est} が ${room} を越える（DeepSeek で流すと比べが壊れる）`);
  // 前の無い回（off の組）: 後で on の組も同じ送り先で流せるよう、2組の分が今夜の残りに収まる時だけ替える
  return countUsd * 2 <= left ? toOpenai(`前の無い回・${est}×2組（on の組の分も取っておく）は ${room} の内`, false) : done("keep", `前の無い回・${est}×2組が ${room} を越える＝DeepSeek のまま`);
}
/** 回の頭の記録（exam-cache/openai-spare/provider-auto.jsonl へ1行） */
export type ProviderPlanLine = { at: string; label: string | null; mode: ProviderAutoMode; action: ProviderPlan["action"]; apply: boolean; estUsd: number; nightLeftUsd: number; partner: ProviderPartner; manual: boolean; roles: ProviderRoles; resume: ProviderRoles | "unknown" | null; why: string;
  /** 2026-12-26 作業員W2: 今夜の残りのうち竹内さんの足し（KB 07d4d82a）の分・今夜の上限の内訳（余りの分・足し）。無い行は前の形（足しなし） */ extraLeftUsd?: number; baseCapUsd?: number; extraCapUsd?: number;
  /** 2026-12-29 作業員W2（#1680 決め A）: 回の上限（無い＝null）・今夜の残りと比べた額（見込みと回の上限の小さい方）。無い行は前の形（見込みで数えた） */ capUsd?: number | null; countUsd?: number };

// ─── 最後の確かめのブレインを本番にそろえる（2026-12-26 作業員W2・台帳 #1680 ④・統括役 12/26 02時 (c)「本番のブレインが OpenAI の間は最後の確かめも OpenAI」） ───
//   理解の書面: ① 形＝分かれ道（最後の確かめの入口 setupLlmTest で1回）: 手の段 BRAIN_PROVIDER_OPENAI が off でない／自動の段 BRAIN_BUDGET_AUTO_OPENAI が off でなく
//     Claude の区切りの使用額が線以上・線の手前・読めない／どちらも off → ブレインは OpenAI／Claude／分からない。
//   ② 前提＝最後の確かめは本番と同じ包み（llm-alt-provider の「!cfg.testMode」の段）を通る＝手の段は表（rollout_overrides）のまま本番と同じに効く
//     （YUMA は段が off でなければ on）。ずれる所は3つ: (a) 自動の段は使用額の控え（budgetSumsNoWait）が冷えた始めの数回が Claude（本番の冷えた関数と同じ）
//     (b) 録音（一番外）は Claude の要求の形で鍵を作る＝OpenAI に回る番に前の Claude の答えを返し得る（final-claude は Claude の答えだけ返す）
//     (c) 結果の meta.providerProfiles・答案の profiles は EXAM_ だけを見る＝本番の道で OpenAI に回った最後の確かめを Claude の回として残す
//   ③ 入れ物＝入口の1か所。on の時だけ: (a) 使用額を待って温める (b)(c) EXAM_BRAIN_PROVIDER=openai を印として入れる
//     （final-claude では examBrain は効かない＝送り先は替わらず、録音の鍵（llm-cassette）と版の記録（examProfileVersions）だけがブレインの OpenAI を知る）
//   ④ 言い直し: 本番のブレインが OpenAI の間は、最後の確かめのブレインも始めの番から OpenAI で答え、そう記録する。
//   段: FINAL_CLAUDE_BRAIN_FOLLOW=off／shadow（既定・1行と記録だけ）／on（温める・印を入れる）
export function finalBrainFollowModeOf(env: Env): ProviderAutoMode {
  const m = lower(env.FINAL_CLAUDE_BRAIN_FOLLOW);
  return m === "on" ? "on" : m === "off" ? "off" : "shadow";
}
export type FinalBrainIn = { mode: ProviderAutoMode; manualStage: string; autoStage: string; claudeSpendUsd: number | null; lineUsd: number; spendFrom?: string | null };
/** prodOpenai＝この回の本番の道のブレインが OpenAI か（null＝分からない）・mark＝EXAM_BRAIN_PROVIDER=openai の印を入れる・warm＝使用額を待って温める（どちらも on の時だけ） */
export type FinalBrainPlan = { prodOpenai: boolean | null; path: "manual" | "auto" | "none"; mark: boolean; warm: boolean; line: string };
/** 決め（純） */
export function planFinalClaudeBrain(i: FinalBrainIn): FinalBrainPlan {
  const on = i.mode === "on";
  const head = `最後の確かめのブレイン（本番にそろえる・#1680 ④・${on ? "そろえる" : i.mode === "shadow" ? "数えるだけ" : "見ない"}）`;
  if (i.mode === "off") return { prodOpenai: null, path: "none", mark: false, warm: false, line: `${head}: FINAL_CLAUDE_BRAIN_FOLLOW=off` };
  const st = (s: string) => lower(s) || "off";
  const manual = st(i.manualStage), auto = st(i.autoStage);
  if (manual !== "off") {
    const note = manual.startsWith("pct:") ? `・本番はお客様の ${manual.slice(4)}% だけ OpenAI＝この回は OpenAI の道だけを見る` : manual === "yuma" ? "・本番は YUMA だけ OpenAI" : "";
    return { prodOpenai: true, path: "manual", mark: on, warm: false,
      line: `${head}: 手の段 BRAIN_PROVIDER_OPENAI=${manual}（YUMA は off でなければ on）＝ブレインは OpenAI${note}→ ${on ? "録音の鍵と版の記録に OpenAI の印（EXAM_BRAIN_PROVIDER=openai）" : "印を入れたつもり（数えるだけ・録音は前の Claude の答えを返し得る・結果は Claude の回として残る）"}` };
  }
  if (auto !== "off") {
    const from = i.spendFrom ? `・${i.spendFrom}` : "";
    if (i.claudeSpendUsd == null || !Number.isFinite(i.claudeSpendUsd)) {
      return { prodOpenai: null, path: "auto", mark: false, warm: on, line: `${head}: 自動の段 BRAIN_BUDGET_AUTO_OPENAI=${auto}・Claude の使用額が読めない（本番の包みも読めない番は Claude）→ ${on ? "使用額を待って温める" : "そのまま"}` };
    }
    const sp = `Claude の区切り $${i.claudeSpendUsd.toFixed(2)}／線 $${i.lineUsd}${from}`;
    if (i.claudeSpendUsd < i.lineUsd) return { prodOpenai: false, path: "auto", mark: false, warm: false, line: `${head}: 自動の段 ${auto}・${sp}（線の手前）＝ブレインは Claude→ そのまま` };
    return { prodOpenai: true, path: "auto", mark: on, warm: on,
      line: `${head}: 自動の段 ${auto}・${sp}（線を越えた）＝ブレインは OpenAI→ ${on ? "使用額を温め（始めの番から OpenAI）・録音の鍵と版の記録に OpenAI の印" : "温めて印を入れたつもり（数えるだけ・控えが冷えた始めの数回は Claude になり得る）"}` };
  }
  return { prodOpenai: false, path: "none", mark: false, warm: false, line: `${head}: 段 BRAIN_PROVIDER_OPENAI=off・BRAIN_BUDGET_AUTO_OPENAI=off＝ブレインは Claude→ そのまま` };
}

// ─── 見張り（流れの点検の1行・improve-flow-bottlenecks の exam_openai_spare） ───────────────────────────────
/** 試験の1回の記録（llm-test-harness の終わりに exam-cache/openai-spare/runs.jsonl へ1行） */
export type SpareRunLine = { at: string; route: string; blockedScreening: number; openaiCalls: number; openaiUsd: number; spareOn: boolean; spareTaken: number | null; spareMax: number | null;
  /** 2026-12-25 W2（#1680 ③）: problem＝送り先を問題ごとに決めた名簿の回・call＝回数の数えの回（前の形）。無い＝前の形の記録 */ spareMode?: "problem" | "call" | null;
  /** 名簿の問題の数 */ spareAssigned?: number | null;
  /** 名簿の問題の回なのに網で止めた呼び出し（1回の答えの上限・道の抜け） */ blockedAssigned?: number | null;
  /** 1回の答えの上限で断った呼び出し */ spareCapped?: number | null };
/** 関所の1回の記録（exam-cache/openai-spare/gate.jsonl へ1行） */
export type SpareGateLine = { at: string; label: string | null; mode: SpareMode; hold: boolean; why: string | null; spareUsd: number | null; nightCapUsd: number; maxCalls: number;
  /** 2026-12-26 作業員W2（KB 07d4d82a）: 今夜の上限の内訳（余りの分・竹内さんの足し・今夜すでに使った足し）。無い行は前の形＝足しなし */
  baseCapUsd?: number; extraCapUsd?: number; extraUsedUsd?: number };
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
