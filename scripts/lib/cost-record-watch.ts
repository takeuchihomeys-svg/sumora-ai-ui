// scripts/lib/cost-record-watch.ts — 費用の記録の見張り（台帳 #2037 を閉じる手・純関数だけ・LLM 0・DB 0）
//
// 2026-12-29 作業員W2（統括役 12/29 17時台「案（毎朝の『残高の減り ÷ 記録の額』・0.9〜1.1 の外を赤）は OK です。#2037 の閉じる時の見張りの1行として…作ってください
//   （LLM 0・試験の要らない昼の仕事）」・台帳 11:47「閉じる時の見張りの1行（道具の額÷記録の額 0.95〜1.05 の外は赤／止める線の null の続き）を #2037 の中で」・
//   #2037 の済みの線「直近の回で道具の数え÷記録が 0.95〜1.05 に入る・上限で止まった回は記録の額も上限の 9割以上」）:
//   12/29 10:07〜16:52 の DeepSeek の残高の控え（5分ごと）では、10:07〜15:02 は 残高の減り $0.77 ÷ 記録（記録の時刻で混雑2倍・20分ずらし）$0.82＝0.94 で合い
//   （2倍なしなら 1.45＝今の値段の表が正しい）、15:32〜16:27 は 減り $1.24 に対して記録 $0.14（記録に無い減り 約 $1.1・出所は分からない）。
//   上限の関所も試験の道具の数えも llm_usage_logs の記録だけを見るので、記録に残らない使い方は誰も見ていなかった＝この見張りで次の朝に出す（直すのではなく見つける）。
//   ① 残高の窓: 前の控え → 今の控え の残高の減り ÷ その窓の DeepSeek の記録の額（記録の時刻で混雑2倍）。0.9〜1.1 の外は赤。
//      記録の窓は残高の反映の遅れの分（BALANCE_LAG_MIN）だけ前にずらす。
//      試験の判定（out.log の「判定（DeepSeek 直・…）」）は 11/29 から llm_usage_logs にその回の route（action exam_judge）で1行ずつ入る＝記録の中
//      （12/29 まで字は「記録の外」・同じ日に字を「記録の中＝route の exam_judge の行・新しく呼んだ の内数」に直した・古い out.log には古い字が残る＝どちらの字の行も足さない）。
//      12/29 の nmk1890-off で確かめた: 判定 37回 $0.075 は route の exam_judge 37行と同じ・route の計 $1.649 は道具の数え $1.6490 と同じ（判定を足すと2回数える＝足さない）
//      分かれ道（どれも1行に出すが赤にしない）: 初めて（前の控えが無い）・読めない（残高の口の失敗）・入金（残高が増えた）・少ない（減りも記録も BALANCE_MIN_DROP_USD 未満）
//   ② 試験の回: 回ごとの道具の数え（out.log の「新しく呼んだ N回 $X」の和・録音の層を通る判定も入る）÷ 記録（route＝script:brain-exam-<名札> と sel・jc・jcal の頭）。0.95〜1.05 の外は赤
//      （道具も記録も RUN_MIN_USD 未満は数えない・「新しく呼んだ」の行が無い回は数えの行が無い回として数だけ）
//   ③ 上限で止まった回: 「⏹ 費用の上限 $C に届いた」の C の和の9割より記録が少ない＝早く止まった（赤）。
//      「上限を見ない」（昼の名指しの OpenAI の回＝関所が今夜の残りで数えていない回）の数も出す
//   ④ 試験の OpenAI の止める線（統括役 12/29 11時台「止める線が null を続けたら1行）は良いです」）: 試験が読むのと同じ毎時の控えの1行（examBudgetNow）と線
//      （openaiStopAtUsdFor("exam")）。決まらない（控えが無い・3時間より古い＝試験の OpenAI が線で止まらない）が STOP_LINE_NULL_RED_RUNS 回続いたら赤
//   ⑤ 関所の数え（統括役 12/29 12時台「provider-auto の countUsd・capUsd を回ごとに記録の額と並べ、名指しの回で残りの内なのに止めた行を赤にする」）:
//      回の頭の1行（<exam-cache>/openai-spare/provider-auto.jsonl）の数えた額（見込みと回の上限の小さい方）・回の上限・今夜の残りを記録の額と並べる。
//      止めた行のうち、数えた額が残りの内の行は赤（関所の止め・関所が回さない・同じ label の続きの送り先・使い方の表の版で止めた行は別の訳＝赤にしない）
//   ⑥ 残高の線（2027-01-01 作業員W2・台帳 #2199・統括役 01/01 7時台「残高の線（既定 $10）の🔴は、cost-record-watch と流れの点検に出す」「🔴 が出た日に、
//      竹内さんへの確認事項（owner_questions）に「DeepSeek の入金」の1行を作る。1日1行まで・残高と1日の減りを付ける」）: 控えは 12/30 15:06Z $18.56 → 21:39Z $9.52 →
//      12/31 15:28Z $4.02 → 21:43Z $0。12/31 00:28 JST の🔴は窓の比（8.93）だけで残高そのものの線が無く、誰の手にもつながらなかった。
//      今の読み（残高の口は scripts/lib/ds-balance-read の1つだけ・10分に1回まで）が線（COST_WATCH_BALANCE_LOW_USD・既定 $10）より下＝🔴・その日に確認事項へ1行
//      （型は scripts/lib/red-owner-ask・watch＝ds-topup）。1日の減りは12時間以上前の読めた控えから日割り（入金の窓は出さない）
//   読む・呼ぶのは scripts/cost-record-watch.ts。この中は文字と数だけ（会話・本文・名前は扱わない）
import { redOwnerAskRowOf, type RedOwnerAskRow } from "./red-owner-ask";

/** 残高の窓の線（統括役 12/29 17時台「0.9〜1.1 の外を赤」） */
export const BALANCE_RATIO_LOW = 0.9;
export const BALANCE_RATIO_HIGH = 1.1;
/** 残高は2桁（$0.01）で、反映に遅れがある＝減りも記録もこれ未満の窓は決めない */
export const BALANCE_MIN_DROP_USD = 0.3;
/** 残高の反映の遅れ（12/29 の5分ごとの控えで一番合ったずらし）。記録の窓をこの分だけ前にずらす */
export const BALANCE_LAG_MIN = 20;
/** 試験の回の線（#2037 の済みの線） */
export const RUN_RATIO_LOW = 0.95;
export const RUN_RATIO_HIGH = 1.05;
/** 道具も記録もこれ未満の回は比べない（数円の回の比は揺れる） */
export const RUN_MIN_USD = 0.05;
/** 上限で止まった回は、記録の額も上限の9割以上（#2037 の済みの線） */
export const CAP_STOP_FLOOR = 0.9;
/** 朝の1行の元（summary.json）がこれより古ければ古いと出す（晩の初めと朝の回の2回で書く） */
export const COST_WATCH_STALE_HOURS = 30;
/** 置き場（<exam-cache>/cost-watch/）のファイルの名 */
export const COST_WATCH_DIR = "cost-watch";
export const COST_WATCH_BALANCE_FILE = "ds-balance.jsonl";
export const COST_WATCH_SUMMARY_FILE = "summary.json";

const r2 = (x: number) => Math.round(x * 100) / 100;
const r3 = (x: number) => Math.round(x * 1000) / 1000;
const num = (s: string) => Number(String(s).replace(/,/g, ""));

// ─── ① 残高の窓 ───

/** 残高の控えの1行（USD だけ）。読めない時は usd が null */
export type BalanceReading = { at: string; status: number; usd: number | null };

/** DeepSeek の GET /user/balance の答え → 控えの1行（balance_infos の USD の total_balance）。形が違う・USD が無い・200 以外は usd null */
export function balanceReadingOf(at: string, status: number, body: unknown): BalanceReading {
  const infos = (body as { balance_infos?: unknown } | null)?.balance_infos;
  if (status !== 200 || !Array.isArray(infos)) return { at, status, usd: null };
  const usd = infos.find((b) => (b as { currency?: unknown })?.currency === "USD") as { total_balance?: unknown } | undefined;
  const v = usd ? Number(usd.total_balance) : Number.NaN;
  return { at, status, usd: Number.isFinite(v) ? v : null };
}

/** 控えの jsonl の1行（自分の形と、12/29 の手元の控えの形 infos[].total の両方を読む）→ 控え。読めない行は null */
export function balanceReadingOfLine(line: string): BalanceReading | null {
  let j: Record<string, unknown>;
  try { j = JSON.parse(line) as Record<string, unknown>; } catch { return null; }
  if (!j || typeof j !== "object" || Array.isArray(j)) return null;
  const at = typeof j.at === "string" ? j.at : null;
  if (!at || !Number.isFinite(Date.parse(at))) return null;
  const status = Number(j.status ?? 0) || 0;
  if (typeof j.usd === "number" || j.usd === null) return { at, status, usd: typeof j.usd === "number" && Number.isFinite(j.usd) ? j.usd : null };
  const infos = Array.isArray(j.infos) ? (j.infos as Array<{ currency?: unknown; total?: unknown }>) : null;
  const u = infos?.find((b) => b?.currency === "USD");
  const v = u ? Number(u.total) : Number.NaN;
  return { at, status, usd: status === 200 && Number.isFinite(v) ? v : null };
}

/** 今の控えの前の、読めた控え（usd がある・時刻が今より前）の一番新しい物 */
export function prevReadingOf(readings: ReadonlyArray<BalanceReading>, nowAt: string): BalanceReading | null {
  const t = Date.parse(nowAt);
  let best: BalanceReading | null = null;
  for (const r of readings) {
    if (r.usd == null) continue;
    const x = Date.parse(r.at);
    if (!Number.isFinite(x) || x >= t) continue;
    if (!best || x > Date.parse(best.at)) best = r;
  }
  return best;
}

/** 記録を足す窓（残高の窓を反映の遅れの分だけ前にずらす） */
export function recordWindowOf(fromAt: string, toAt: string, lagMin: number = BALANCE_LAG_MIN): { from: string; to: string } {
  const lag = lagMin * 60_000;
  return { from: new Date(Date.parse(fromAt) - lag).toISOString(), to: new Date(Date.parse(toAt) - lag).toISOString() };
}

export type BalanceState = "first" | "unreadable" | "topup" | "small" | "ok" | "red";
export type BalanceWindow = { from: string | null; to: string; drop: number | null; recordUsd: number; ratio: number | null; state: BalanceState };

/** 残高の窓の判定。ratio＝減り ÷ 記録（2桁に丸めて比べる）。線の上と下ちょうどは内（0.9 と 1.1 は ok） */
export function balanceWindowOf(prev: BalanceReading | null, now: BalanceReading, recordUsd: number): BalanceWindow {
  const base = { from: prev?.at ?? null, to: now.at, recordUsd: r3(recordUsd) };
  if (now.usd == null) return { ...base, drop: null, ratio: null, state: "unreadable" };
  if (!prev || prev.usd == null) return { ...base, drop: null, ratio: null, state: "first" };
  const drop = r2(prev.usd - now.usd);
  if (drop < -0.005) return { ...base, drop, ratio: null, state: "topup" };
  if (drop < BALANCE_MIN_DROP_USD && recordUsd < BALANCE_MIN_DROP_USD) return { ...base, drop, ratio: null, state: "small" };
  const ratio = recordUsd > 0 ? r2(drop / recordUsd) : null;
  const red = ratio == null || ratio < BALANCE_RATIO_LOW || ratio > BALANCE_RATIO_HIGH;
  return { ...base, drop, ratio, state: red ? "red" : "ok" };
}

// ─── ② ③ 試験の回 ───

export type CapStop = { capUsd: number; usedUsd: number };
export type ExamLogCost = { toolUsd: number; toolCalls: number; sessions: number; capStops: CapStop[]; noCapCheck: boolean };

/** 試験の out.log の字 → 道具の数え（「新しく呼んだ N回 $X」の和・判定の呼び出しもこの中＝「判定（DeepSeek 直・…）」の行は古い字「記録の外」も新しい字「記録の中」も別に足さない）・
 *  上限で止めた所（「⏹ 費用の上限 $C に届いた（使った額 約 $U）」）・上限を見ない回（昼の名指しの OpenAI の回＝関所が今夜の残りで数えていない）か */
export function examLogCostOf(text: string): ExamLogCost {
  const out: ExamLogCost = { toolUsd: 0, toolCalls: 0, sessions: 0, capStops: [], noCapCheck: false };
  for (const m of text.matchAll(/新しく呼んだ\s+([\d,]+)回\s*\$([\d,.]+)/g)) { out.sessions++; out.toolCalls += num(m[1]); out.toolUsd += num(m[2]); }
  for (const m of text.matchAll(/⏹ 費用の上限 \$([\d,.]+) に届いた（使った額 約 \$([\d,.]+)）/g)) out.capStops.push({ capUsd: num(m[1]), usedUsd: num(m[2]) });
  out.noCapCheck = /上限を見ない/.test(text);
  out.toolUsd = r3(out.toolUsd);
  return out;
}

/** その回の記録の route（scripts/lib/llm-test-harness の script:<名前>・名前は brain-exam.ts の setupLlmTest の名を 60字で切った物） */
export function examRoutesOf(label: string): string[] {
  return ["brain-exam-", "brain-exam-sel-", "brain-exam-jc-", "brain-exam-jcal-"].map((p) => `script:${`${p}${label}`.slice(0, 60)}`);
}

/** 2027-01-01 作業員W2（台帳 #2202・統括役 01/01「fin-aims-after-aix-too-1231 が 7.14 に見えたのは、examRoutesOf(名札) が前を作る子の route
 *  （script:brain-exam-main-<版>-<構成>-<札>）を数えていないためでした」）: out.log に出た「組」の route。
 *  組＝llm-test-harness の終わりの「新しく呼んだ N回 $X」（道具の数え・examLogCostOf が全部足す）と、その後の「=== llm_usage_logs（route=<route>・この回）」の行。
 *  前を作る子（main-…-p…／-r…）・台本の子（rt-…-m／-a・-prep-…）も、自分の終わりに同じ2行を親の out.log に出す＝道具の数えに入る子は、記録も同じ route で数える（同じ物どうし）。
 *  12/30〜12/31 の本物: night-base-2026-12-30（子 5本だけ・名札の記録 $0）・rt-on-1230／rt-main-1231／rt-on-1231（-m／-a の子）・fin-aims-after-aix-too-1231（前の子）が、
 *  組の route を足すと 1.000・1.000・1.000・1.000・1.617（残りはバッチの半額の差＝録音の側の直し）。
 *  足さない物: 後ろに route の行が無い「新しく呼んだ」（記録の側を探せない＝赤のまま）／前に「新しく呼んだ」が無い route の行（録音の層が無い・切られた子＝道具の側にも無い） */
export function examLogRoutesOf(text: string): string[] {
  const out: string[] = [];
  let pend = false;
  for (const l of String(text ?? "").split(/\r?\n/)) {
    if (/新しく呼んだ\s+[\d,]+回\s*\$[\d,.]+/.test(l)) { pend = true; continue; }
    const m = /=== llm_usage_logs（route=(script:.+?)・この回）/.exec(l);
    if (!m) continue;
    if (pend && !out.includes(m[1])) out.push(m[1]);
    pend = false;
  }
  return out;
}

/** 回の記録の route（名札の route が先・out.log の組の route を重ねずに後ろへ） */
export function examRunRoutesOf(label: string, log: string): string[] {
  const own = examRoutesOf(label);
  return [...own, ...examLogRoutesOf(log).filter((r) => !own.includes(r))];
}

/** 記録を1回に読む route の数（多い晩の基準の回は子が何十本にもなる＝読みの URL を長くしない） */
export const RUN_ROUTES_PER_READ = 40;

export type RunState = "ok" | "red" | "small" | "no_tool";
export type RunVerdict = {
  label: string; at: string | null; toolUsd: number; recordUsd: number; ratio: number | null; state: RunState; earlyStop: boolean; capUsd: number | null; noCapCheck: boolean;
  /** #2202: 記録に足した組の子の route の数と、その記録の額（recordUsd の内数・子が無い回は出さない） */
  kidRoutes?: number; kidRecordUsd?: number;
};

/** 回ごとの判定。ratio＝道具 ÷ 記録（線の上と下ちょうどは内）。早く止まった＝上限で止めた所があり、記録が上限の和の9割より少ない */
export function runVerdictOf(label: string, at: string | null, cost: ExamLogCost, recordUsd: number, kids: { routes: number; recordUsd: number } | null = null): RunVerdict {
  const capUsd = cost.capStops.length ? r3(cost.capStops.reduce((a, c) => a + c.capUsd, 0)) : null;
  const earlyStop = capUsd != null && recordUsd < CAP_STOP_FLOOR * capUsd;
  const base = { label, at, toolUsd: cost.toolUsd, recordUsd: r3(recordUsd), capUsd, earlyStop, noCapCheck: cost.noCapCheck,
    ...(kids && kids.routes > 0 ? { kidRoutes: kids.routes, kidRecordUsd: r3(kids.recordUsd) } : {}) };
  if (cost.sessions === 0) return { ...base, ratio: null, state: "no_tool" };
  if (cost.toolUsd < RUN_MIN_USD && recordUsd < RUN_MIN_USD) return { ...base, ratio: null, state: "small" };
  const ratio = recordUsd > 0 ? r3(cost.toolUsd / recordUsd) : null;
  const red = ratio == null || ratio < RUN_RATIO_LOW || ratio > RUN_RATIO_HIGH;
  return { ...base, ratio, state: red ? "red" : "ok" };
}

// ─── ④ 試験の OpenAI の止める線 ───

/** 止める線が決まらない（null）がこの回数続いたら赤（晩の初めと朝の回の2回で数える＝2回続けて約半日） */
export const STOP_LINE_NULL_RED_RUNS = 2;
/** 試験が読む控えの材料（app/lib/llm-budget-route-server の examBudgetNow の答えの数の所） */
export type ExamBudgetNow = { openaiUsd: number; allowanceUsd: number; stopShare: number };
export type StopLineState = { state: "ok" | "null"; openaiUsd: number | null; stopAtUsd: number | null; stopping: boolean; nullRun: number };

/** 今の止める線。控えか線が決まらない時は null の続きの数（前の見張りの数＋1）・決まれば 0 に戻す。stopping＝今の使用が線以上（試験の OpenAI は今は送らない） */
export function stopLineStateOf(eb: ExamBudgetNow | null, stopAtUsd: number | null, prevNullRun: number): StopLineState {
  const prev = Number.isFinite(prevNullRun) && prevNullRun > 0 ? Math.floor(prevNullRun) : 0;
  const usd = eb && Number.isFinite(eb.openaiUsd) ? eb.openaiUsd : null;
  if (usd == null || stopAtUsd == null || !Number.isFinite(stopAtUsd)) return { state: "null", openaiUsd: usd == null ? null : r2(usd), stopAtUsd: null, stopping: false, nullRun: prev + 1 };
  return { state: "ok", openaiUsd: r2(usd), stopAtUsd: r2(stopAtUsd), stopping: usd >= stopAtUsd, nullRun: 0 };
}

// ─── ⑤ 関所の数え（provider-auto.jsonl の回の頭の1行）と記録 ───

/** mode＝shadow（数えるだけ・止めたつもり）／on（替える・止める）。apply は on の段で替えた・止めた時だけ true（keep は false） */
export type ProviderAutoRow = { at: string; label: string; mode: string; action: string; apply: boolean; manual: boolean; estUsd: number; leftUsd: number; capUsd: number | null; countUsd: number | null; why: string };

/** provider-auto.jsonl の1行（scripts/lib/exam-openai-spare の ProviderPlanLine）。形が違う・名札が無い行は null。countUsd が無い行は前の形（12/29 より前・見込みで数えた） */
export function providerAutoRowOfLine(line: string): ProviderAutoRow | null {
  let j: unknown;
  try { j = JSON.parse(line); } catch { return null; }
  if (!j || typeof j !== "object" || Array.isArray(j)) return null;
  const o = j as Record<string, unknown>;
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const est = n(o.estUsd), left = n(o.nightLeftUsd), cap = n(o.capUsd);
  if (typeof o.at !== "string" || !Number.isFinite(Date.parse(o.at)) || typeof o.label !== "string" || !o.label || typeof o.action !== "string" || est == null || left == null) return null;
  return { at: o.at, label: o.label, mode: typeof o.mode === "string" ? o.mode : "", action: o.action, apply: o.apply === true, manual: o.manual === true, estUsd: est, leftUsd: left, capUsd: cap != null && cap > 0 ? cap : null, countUsd: n(o.countUsd), why: typeof o.why === "string" ? o.why : "" };
}

/** 今夜の残りと別の訳の止めか（planExamProvider の止めのうち、関所の止め・関所が回さない・同じ label の続きを別の送り先で回さない・使い方の表の版が決まらない）。
 *  この訳の止めは残りの内でも赤にしない。ほかの止め（今の「… が 今夜の残り $x を越える」と、これから増える訳の分からない止め）は数えた額が残りの内なら赤 */
export function isOtherReasonHold(r: Pick<ProviderAutoRow, "action" | "why">): boolean {
  return r.action === "hold" && /関所の止め|関所が回さない|別の送り先で回さない|使い方の表の版/.test(r.why);
}

export type ProviderAutoVerdict = { label: string; at: string; mode: string; manual: boolean; action: string; apply: boolean; countUsd: number; capUsd: number | null; leftUsd: number; oldForm: boolean; recordUsd: number | null; heldInBudget: boolean };

/** 回の頭の1行と記録を並べる。数えた額＝countUsd（前の形は見込み）。残りの内なのに止めた＝別の訳の無い止めで、数えた額が今夜の残り以下 */
export function providerAutoVerdictOf(r: ProviderAutoRow, recordUsd: number | null): ProviderAutoVerdict {
  const countUsd = r.countUsd ?? r.estUsd;
  return {
    label: r.label, at: r.at, mode: r.mode, manual: r.manual, action: r.action, apply: r.apply, countUsd: r3(countUsd), capUsd: r.capUsd, leftUsd: r2(r.leftUsd), oldForm: r.countUsd == null,
    recordUsd: recordUsd == null ? null : r3(recordUsd), heldInBudget: r.action === "hold" && !isOtherReasonHold(r) && countUsd <= r.leftUsd + 1e-9,
  };
}

// ─── ⑥ 残高の線（#2199） ───

/** 残高の線の既定（統括役 01/01「残高の線（既定 $10）」） */
export const BALANCE_LOW_USD_DEFAULT = 10;
/** 残高の線（env COST_WATCH_BALANCE_LOW_USD・数でない・0 以下は既定） */
export function balanceLowLineUsd(env: Record<string, string | undefined> = {}): number {
  const raw = String(env.COST_WATCH_BALANCE_LOW_USD ?? "").trim();
  const v = Number(raw);
  return raw !== "" && Number.isFinite(v) && v > 0 ? v : BALANCE_LOW_USD_DEFAULT;
}
/** 1日の減りに使う前の控えの古さの下限（晩の初めと朝の回の2つの窓＝12時間あれば日割りが揺れない） */
export const DAY_DROP_MIN_HOURS = 12;
export type DayDrop = { perDayUsd: number; from: { at: string; usd: number }; to: { at: string; usd: number } };
/** 1日の減り（今の読みと、DAY_DROP_MIN_HOURS 以上前の読めた控えのうち一番新しい物から日割り）。入金があった窓（増えた）・前が無い時は null */
export function dayDropOf(readings: ReadonlyArray<BalanceReading>, now: BalanceReading | null, minHours: number = DAY_DROP_MIN_HOURS): DayDrop | null {
  if (!now || now.usd == null) return null;
  const t = Date.parse(now.at);
  let best: BalanceReading | null = null;
  for (const r of readings) {
    if (r.usd == null) continue;
    const x = Date.parse(r.at);
    if (!Number.isFinite(x) || t - x < minHours * 3_600_000) continue;
    if (!best || x > Date.parse(best.at)) best = r;
  }
  if (!best || best.usd == null) return null;
  const drop = best.usd - now.usd;
  if (drop < 0) return null;
  return { perDayUsd: r2(drop / ((t - Date.parse(best.at)) / 86_400_000)), from: { at: best.at, usd: best.usd }, to: { at: now.at, usd: now.usd } };
}
export type BalanceLow = { lineUsd: number; usd: number | null; at: string | null; below: boolean; dayDrop: DayDrop | null; daysLeft: number | null };
/** 今の読み（読めた一番新しい控え）と線。below＝線より下（ちょうどは上） */
export function balanceLowOf(now: BalanceReading | null, lineUsd: number, readings: ReadonlyArray<BalanceReading> = []): BalanceLow {
  const usd = now && now.usd != null ? now.usd : null;
  const dd = dayDropOf(readings, now);
  const daysLeft = usd != null && dd && dd.perDayUsd > 0 ? Math.round((usd / dd.perDayUsd) * 10) / 10 : null;
  return { lineUsd, usd, at: usd != null && now ? now.at : null, below: usd != null && usd < lineUsd, dayDrop: dd, daysLeft };
}
/** 確認事項の見張りの名（red-owner-ask の dedupe_key の頭） */
export const DS_TOPUP_WATCH = "ds-topup";
/** 残高の線の下の日の竹内さんへの確認事項の1行（red-owner-ask の型・1日1行まで）。線の上・読めない時は null */
export function dsTopupAskOf(low: BalanceLow, nowMs: number): RedOwnerAskRow | null {
  if (!low.below || low.usd == null || !low.at) return null;
  const dd = low.dayDrop;
  const drop = dd ? `・1日の減り 約 $${dd.perDayUsd}（${jst(dd.from.at)} $${dd.from.usd} → ${jst(dd.to.at)} $${dd.to.usd}）${low.daysLeft != null ? `・このままだと約 ${low.daysLeft}日で尽きる` : ""}` : "・1日の減りは前の控えが無く出せない";
  return redOwnerAskRowOf({
    watch: DS_TOPUP_WATCH, nowMs, topic: "費用（DeepSeek の入金）",
    question: `DeepSeek の残高が線を下回りました（残高 $${low.usd}・${jst(low.at)} の読み・線 $${low.lineUsd}${drop}）。DeepSeek を使う試験の依頼は、残高が依頼ごとの線（max($1, 依頼の上限)）を下回ると係が流しません（OpenAI だけの依頼は流れます）。入金しますか。`,
    options: ["入金する（オススメ）: 入金の後の残高の口の初めの読みで、係が DeepSeek を使う依頼を流し直す（積み直しは要らない）", "今は入金しない: DeepSeek を使う試験は止まったまま（OpenAI だけの依頼は流れる）"],
    recommendedIndex: 0,
    why: `費用の記録の見張り（scripts/cost-record-watch.ts・台帳 #2199）の残高の線（COST_WATCH_BALANCE_LOW_USD・既定 $${BALANCE_LOW_USD_DEFAULT}）を下回った日の1行（1日1行まで・前の日の行が開いている間は足さない）`,
    predict: { index: 0, axis: "残高が線の下で DeepSeek を使う試験が止まる・入金で直る（仕組みと作業の問い＝オススメを付ける）" },
    ledger: 2199, priority: 1,
  });
}

// ─── 朝の1行 ───

const jst = (iso: string | null) => (iso && Number.isFinite(Date.parse(iso)) ? new Date(Date.parse(iso) + 9 * 3_600_000).toISOString().slice(5, 16).replace("-", "/").replace("T", " ") : "?");
const BALANCE_STATE_JA: Record<Exclude<BalanceState, "ok" | "red">, string> = {
  first: "初めての控え（次の控えから比べる）", unreadable: "残高を読めない", topup: "入金があった窓（比べない）", small: `少ない窓（減りも記録も $${BALANCE_MIN_DROP_USD} 未満）`,
};

/** stopLine・providerAuto は無い（undefined）時は出さない（④⑤ を読まない回）・null は読めなかった */
export type CostWatchSummary = { at: string; balance: BalanceWindow | null; prevBalance?: BalanceWindow | null; runs: RunVerdict[]; stopLine?: StopLineState | null; providerAuto?: ProviderAutoVerdict[];
  /** 2027-01-01 #2199: 残高の線（無い＝読まない回は字を出さない）・その日の確認事項の答え（足した・今日の分はある 等） */ low?: BalanceLow | null; ask?: string | null };

/** 朝の1行（自己改善の朝の頁に出す）。赤が1つでもあれば頭に 🔴 */
export function costWatchLineOf(s: CostWatchSummary): string {
  const b = s.balance;
  const bal = !b ? "DeepSeek の残高: 読んでいない"
    : b.state === "ok" || b.state === "red"
      ? `DeepSeek の残高の減り $${b.drop} ÷ 記録 $${b.recordUsd} = ${b.ratio ?? "-"}${b.state === "red" ? " 🔴" : ""}（${jst(b.from)}〜${jst(b.to)}・${BALANCE_RATIO_LOW}〜${BALANCE_RATIO_HIGH}）`
      : `DeepSeek の残高: ${BALANCE_STATE_JA[b.state]}（${jst(b.from)}〜${jst(b.to)}${b.drop != null ? `・減り $${b.drop}・記録 $${b.recordUsd}` : ""}）`;
  const pb = s.prevBalance && (s.prevBalance.state === "ok" || s.prevBalance.state === "red") ? `・前の窓 ${s.prevBalance.ratio}${s.prevBalance.state === "red" ? "🔴" : ""}` : "";
  const counted = s.runs.filter((r) => r.state !== "no_tool");
  const out = counted.filter((r) => r.state === "red"), early = s.runs.filter((r) => r.earlyStop), noCap = s.runs.filter((r) => r.noCapCheck).length, noTool = s.runs.length - counted.length;
  const names = (xs: RunVerdict[]) => (xs.length ? `（${xs.slice(0, 4).map((r) => `${r.label} ${r.ratio ?? "-"}`).join("・")}${xs.length > 4 ? " ほか" : ""}）` : "");
  const runs = `試験の回 ${counted.length}: 道具÷記録 ${RUN_RATIO_LOW}〜${RUN_RATIO_HIGH} の外 ${out.length}${names(out)}・早く止まった ${early.length}${early.length ? `（${early.slice(0, 4).map((r) => `${r.label} 記録 $${r.recordUsd}／上限 $${r.capUsd}`).join("・")}）` : ""}・上限を見ない ${noCap}${noTool ? `・数えの行が無い ${noTool}` : ""}`;
  // ④ 止める線
  const sl = s.stopLine;
  const slRed = !!sl && sl.state === "null" && sl.nullRun >= STOP_LINE_NULL_RED_RUNS;
  const stop = sl === undefined ? "" : !sl ? "｜試験の止める線: 読めない"
    : sl.state === "ok" ? `｜試験の止める線 $${sl.stopAtUsd}（OpenAI の使用 $${sl.openaiUsd}${sl.stopping ? "・線の上＝試験の OpenAI は送らない" : ""}）`
      : `｜試験の止める線が決まらない（毎時の控えが無い・3時間より古い＝試験の OpenAI が線で止まらない）${sl.nullRun}回続けて${slRed ? " 🔴" : ""}`;
  // ⑤ 関所の数え（名指しの回を先に3つまで並べる）
  const pa = s.providerAuto;
  const held = (pa ?? []).filter((v) => v.heldInBudget), oldForm = (pa ?? []).filter((v) => v.oldForm).length;
  const usd = (x: number | null) => (x == null ? "-" : `$${x}`);
  const shown = [...(pa ?? [])].sort((a, b) => Number(b.manual) - Number(a.manual)).slice(0, 3);
  const paTxt = pa === undefined ? "" : `｜関所の数え ${pa.length}: 数えた額／回の上限／記録${shown.length ? `（${shown.map((v) => `${v.label}${v.manual ? "〈名指し〉" : ""} ${usd(v.countUsd)}／${v.capUsd == null ? "なし" : `$${v.capUsd}`}／${usd(v.recordUsd)}`).join("・")}${pa.length > 3 ? " ほか" : ""}）` : ""}`
    + `・残りの内なのに止めた ${held.length}${held.length ? ` 🔴（${held.slice(0, 3).map((v) => `${v.label}${v.mode === "shadow" ? "（数えるだけ）" : ""} 数えた $${v.countUsd} ≤ 残り $${v.leftUsd}`).join("・")}）` : ""}${oldForm ? `・前の形（回の上限が行に無い）${oldForm}` : ""}`;
  // ⑥ 残高の線（#2199・読まない回〔undefined〕は字を出さない）
  const lw = s.low;
  const lowTxt = lw === undefined ? "" : !lw || lw.usd == null ? "｜残高の線: 読めた残高が無い"
    : lw.below ? `｜🔴 DeepSeek の残高 $${lw.usd} ＜ 線 $${lw.lineUsd}（${jst(lw.at)}・入金が要る${lw.dayDrop ? `・1日の減り 約 $${lw.dayDrop.perDayUsd}` : ""}${lw.daysLeft != null ? `・このままだと約 ${lw.daysLeft}日` : ""}${s.ask ? `・確認事項 ${s.ask}` : ""}）`
      : `｜残高 $${lw.usd} ≥ 線 $${lw.lineUsd}`;
  const red = b?.state === "red" || out.length > 0 || early.length > 0 || slRed || held.length > 0 || !!lw?.below;
  return `- ${red ? "🔴 " : ""}費用の記録（#2037）: ${bal}${pb}${lowTxt}｜${runs}${stop}${paTxt}`;
}

/** 朝の頁が読む1行（summary.json の中身から・古い・形が違う時はそう出す） */
export function costWatchSummaryLineOf(j: unknown, nowMs: number): string {
  const s = j as { at?: unknown; line?: unknown } | null;
  if (!s || typeof s.line !== "string" || typeof s.at !== "string" || !Number.isFinite(Date.parse(s.at))) return "- 費用の記録（#2037）: 形が違う（scripts/cost-record-watch.ts の summary.json）";
  const ageH = (nowMs - Date.parse(s.at)) / 3_600_000;
  return ageH > COST_WATCH_STALE_HOURS ? `${s.line}（🔴 古い: ${jst(s.at)} の数・${Math.floor(ageH)}時間前）` : `${s.line}（${jst(s.at)}）`;
}
