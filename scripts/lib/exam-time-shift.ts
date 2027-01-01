// scripts/lib/exam-time-shift.ts — 試験の正解の時点のずれの正本（純関数・DB/LLM なし・本文は読まない＝送り手・時刻・書き手だけ）
//
// 2027-01-02 作業員W2（台帳 #2254・統括役 01/02 00時台「試験の正解の時点のずれを全部の組で数える・同じ定義で数えるため no_burst の判定を純関数で共有する」・KB f1083025）:
//   ずれ＝問題はお客様の通で切れているのに、正解は切れの直後の一手でない物。01/01 晩の全部の記録の解き直し（OpenAI）は 219問中 54問がこの形だった（#2247 の no_burst）。
//
// 理解の書面（CLAUDE.md 8）:
//   ①形＝分かれ道（切れ → 正解の最初の送信 の間に何があるか で5つに分ける）。順に行う手ではない。
//   ②前提＝前: 問題の切れ（cutAt）はお客様の通（今の問題集 630問は全部、場面の最後がお客様の通）。後: 正解の最初の送信の時刻（goldAt）は台本ごとに決め方が違う
//     （試験の問題集＝切れの後の最初のこちらの通／全部の記録の解き直し・取っておいた組＝竹内さんの番の最初の送信）。例外: 正解の送信が無い（no_gold）・読んだ通の中に届かない（too_far）。
//   ③入れ物＝種類の字1つ＋数（お客様の通・こちらの通の数）。分かれ道を全部表せる。
//   ④統括役の言葉の言い直し: 「送信の直前がお客様の通でない番＝no_burst（追客 followup／他の人の後 after_other）」に、
//     #2253 で数えた「切れの後にお客様の通があり、正解はその後の送信」（cust_after）を足した3つがずれ。no_burst は #2247 の solveBurstFirstOf(prev)===null と同じ。
//
// 種類:
//   aligned     ずれ無し＝切れと正解の最初の送信の間に通が無い
//   cust_after  正解の直前がお客様の通（切れの後にお客様が続けて送り、正解はそれへの一手）＝問題に入っていないお客様の通がある
//   after_other 正解の直前がこちらの通（他の人・AIX の自動の通が先に送った後の一手）・間が24時間より短い
//   followup    正解の直前がこちらの通で、こちらの並びの中に24時間以上の空きがある（追客の番・turn-segments の joined=followup と同じ切り方）
//   no_gold     正解の送信が無い（時刻が無い・読んだ通にこちらの通が無い）
//   too_far     読んだ通の中に正解の送信まで届かない（間の通が読んだ数より多い＝分からない）
import { FOLLOWUP_GAP_MS } from "./turn-segments";
import { APPLY_DOCS_PREV } from "../../app/lib/conductor-turn-vectors";

export const EXAM_TIME_SHIFT_VERSION = 1;

export type ShiftMsg = { sender: string | null; created_at: string; staff_writer?: string | null };
export type TimeShiftKind = "aligned" | "cust_after" | "after_other" | "followup" | "no_gold" | "too_far";
export const TIME_SHIFT_KINDS: ReadonlyArray<TimeShiftKind> = ["aligned", "cust_after", "after_other", "followup", "no_gold", "too_far"];
export const TIME_SHIFT_JA: Record<TimeShiftKind, string> = {
  aligned: "ずれ無し",
  cust_after: "お客様の後の通（切れの後のお客様の通への一手）",
  after_other: "他の人の後（こちらの別の通の後の一手）",
  followup: "追客（24時間以上空いた後の一手）",
  no_gold: "正解の送信が無い",
  too_far: "読んだ通で届かない",
};
/** ずれ＝正解が切れの直後の一手でない（数える・弾く側） */
export const SHIFTED_KINDS: ReadonlySet<TimeShiftKind> = new Set<TimeShiftKind>(["cust_after", "after_other", "followup"]);
/** no_burst＝送信の直前がお客様の通でない（#2247 の solveBurstFirstOf が null の番・切れがお客様の通の時） */
export const NO_BURST_KINDS: ReadonlySet<TimeShiftKind> = new Set<TimeShiftKind>(["after_other", "followup"]);

export type TimeShift = {
  kind: TimeShiftKind;
  /** 切れと正解の間のお客様の通・こちらの通の数 */
  custBetween: number; staffBetween: number;
  /** 正解の最初の送信の時刻（無ければ null） */
  goldAt: string | null;
};

const t = (s: string) => Date.parse(s);

/**
 * 番の束の最初の通（#2247 の full-record-solve-both.solveBurstFirstOf と同じ意味・同じ字）。
 *   prev＝送信より前の通（新しい順・max 通まで）。先頭がお客様でない・空は null＝no_burst。
 *   合流の後は full-record-solve-both がここを使う（同じ定義を2か所に持たない）
 */
/** 束を遡る通の数（表の作り手 conductor-turn-vectors と同じ APPLY_DOCS_PREV・#2247 の SOLVE_BURST_PREV と同じ） */
export const BURST_PREV_MAX = APPLY_DOCS_PREV;
export function burstFirstOf(prev: ReadonlyArray<{ sender: string | null; created_at: string }>, max = BURST_PREV_MAX): string | null {
  if (!prev.length || prev[0].sender !== "customer") return null;
  let first: string | null = null;
  for (const m of prev.slice(0, max)) { if (m.sender !== "customer") break; first = m.created_at; }
  return first;
}

/** 切れの後の最初のこちらの通（試験の問題集の正解の決め方＝brain-exam-add.buildProblem の staffAfter[0] の手前の形・お客様の通は飛ばす）。writer を渡すとその書き手の最初の通 */
export function firstStaffAfterOf(after: ReadonlyArray<ShiftMsg>, o: { writer?: string | null } = {}): ShiftMsg | null {
  const sorted = [...after].sort((a, b) => t(a.created_at) - t(b.created_at));
  for (const m of sorted) {
    if (m.sender === "customer") continue;
    if (o.writer && m.staff_writer !== o.writer) continue;
    return m;
  }
  return null;
}

/**
 * 切れ（cutAt）と正解の最初の送信（goldAt）の間の通から、ずれの種類を決める。
 *   msgs は会話の通（順は問わない・切れより前や正解より後が混ざってよい＝間の物だけ見る）。
 *   truncated＝読んだ通に上限があり、正解の送信まで読めたか分からない時 true（間の通が上限に達し正解が読んだ中に無ければ too_far）
 */
export function timeShiftOf(o: { cutAt: string; goldAt: string | null; msgs: ReadonlyArray<ShiftMsg>; truncated?: boolean; gapMs?: number }): TimeShift {
  const gapMs = o.gapMs ?? FOLLOWUP_GAP_MS;
  const cut = t(o.cutAt);
  if (!o.goldAt || !Number.isFinite(t(o.goldAt)) || !Number.isFinite(cut)) return { kind: "no_gold", custBetween: 0, staffBetween: 0, goldAt: o.goldAt && Number.isFinite(t(o.goldAt)) ? o.goldAt : null };
  const gold = t(o.goldAt);
  if (gold < cut) return { kind: "no_gold", custBetween: 0, staffBetween: 0, goldAt: o.goldAt };
  const between = o.msgs.filter((m) => { const x = t(m.created_at); return x > cut && x < gold; }).sort((a, b) => t(a.created_at) - t(b.created_at));
  const custBetween = between.filter((m) => m.sender === "customer").length, staffBetween = between.length - custBetween;
  const reachedGold = o.msgs.some((m) => t(m.created_at) >= gold);
  if (o.truncated && !reachedGold) return { kind: "too_far", custBetween, staffBetween, goldAt: o.goldAt };
  if (!between.length) return { kind: "aligned", custBetween, staffBetween, goldAt: o.goldAt };
  const prev = between[between.length - 1];
  if (prev.sender === "customer") return { kind: "cust_after", custBetween, staffBetween, goldAt: o.goldAt };
  // こちらの並び（最後のお客様の通の後のこちらの通＋正解）の中に gapMs 以上の空きがあれば追客（turn-segments: 前のこちらの通から gapMs 以上＝次の切れ）
  let i = between.length - 1; while (i > 0 && between[i - 1].sender !== "customer") i--;
  const run = [...between.slice(i).map((m) => t(m.created_at)), gold];
  for (let q = 1; q < run.length; q++) if (run[q] - run[q - 1] >= gapMs) return { kind: "followup", custBetween, staffBetween, goldAt: o.goldAt };
  return { kind: "after_other", custBetween, staffBetween, goldAt: o.goldAt };
}

/** 試験の問題集の形（正解＝切れの後の最初のこちらの通）で数える。after＝切れより後の通（古い順・上限 limit で読んだ物） */
export function problemTimeShiftOf(cutAt: string, after: ReadonlyArray<ShiftMsg>, o: { limit?: number; writer?: string | null } = {}): TimeShift {
  const g = firstStaffAfterOf(after, { writer: o.writer ?? null });
  const truncated = o.limit != null && after.length >= o.limit;
  if (!g) return truncated ? { kind: "too_far", custBetween: after.filter((m) => m.sender === "customer").length, staffBetween: after.filter((m) => m.sender !== "customer").length, goldAt: null } : { kind: "no_gold", custBetween: 0, staffBetween: 0, goldAt: null };
  return timeShiftOf({ cutAt, goldAt: g.created_at, msgs: after, truncated: false });
}

/**
 * 切り直しの案（下見の物・書かない）。外す代わりに、正解が切れの直後の一手になる所で切り直す。
 *   お客様の後 → 切れを正解の直前のお客様の通へ（束の最後の通＝問題に入っていなかったお客様の通を場面に入れる）
 *   no_burst（他の人の後・追客）→ 切れを正解の直前のこちらの通へ・afterOurs（「こちらの通の後」の番＝間のこちらの通と時の空きを場面に残す・brain-exam-add の sceneSliceOf）
 *   ずれ無し・正解なし・届かない は null
 */
export type RecutPlan = { at: string; afterOurs: boolean; from: "cust_after" | "no_burst" };
export function recutPlanOf(o: { cutAt: string; goldAt: string | null; msgs: ReadonlyArray<ShiftMsg>; kind: TimeShiftKind }): RecutPlan | null {
  if (!o.goldAt || !SHIFTED_KINDS.has(o.kind)) return null;
  const cut = t(o.cutAt), gold = t(o.goldAt);
  const between = o.msgs.filter((m) => { const x = t(m.created_at); return x > cut && x < gold; }).sort((a, b) => t(a.created_at) - t(b.created_at));
  const prev = between[between.length - 1];
  if (!prev) return null;
  if (o.kind === "cust_after") return prev.sender === "customer" ? { at: prev.created_at, afterOurs: false, from: "cust_after" } : null;
  return prev.sender !== "customer" ? { at: prev.created_at, afterOurs: true, from: "no_burst" } : null;
}

/** 種類ごとの数（全部の種類を 0 から） */
export function tallyTimeShift(kinds: ReadonlyArray<TimeShiftKind>): Record<TimeShiftKind, number> & { shifted: number; noBurst: number; n: number } {
  const c = Object.fromEntries(TIME_SHIFT_KINDS.map((k) => [k, 0])) as Record<TimeShiftKind, number>;
  for (const k of kinds) c[k]++;
  return { ...c, shifted: kinds.filter((k) => SHIFTED_KINDS.has(k)).length, noBurst: kinds.filter((k) => NO_BURST_KINDS.has(k)).length, n: kinds.length };
}

/** 数えた1行（種類の字と数だけ・本文なし） */
export function timeShiftLine(label: string, c: ReturnType<typeof tallyTimeShift>): string {
  const parts = TIME_SHIFT_KINDS.filter((k) => k !== "aligned" && c[k] > 0).map((k) => `${TIME_SHIFT_JA[k]} ${c[k]}`);
  return `${label}: ${c.n}問のうち ずれ ${c.shifted}（no_burst ${c.noBurst}）${parts.length ? `｜${parts.join("・")}` : ""}`;
}

/**
 * 弾く切り替え（既定 off＝数えるだけ）。EXAM_TIME_SHIFT_DROP=on の時だけ、作る所（brain-exam-add.buildProblem）でずれた問題を作らない。
 *   弾くのは SHIFTED_KINDS だけ（no_gold・too_far は分からない＝弾かない）。訳は作る台本の「作れなかった訳」の数えにそのまま入る字
 */
export function timeShiftDropOn(env: Record<string, string | undefined> = process.env): boolean {
  return String(env.EXAM_TIME_SHIFT_DROP ?? "").trim().toLowerCase() === "on";
}
export const TIME_SHIFT_DROP_PREFIX = "正解の時点のずれ";
export function timeShiftDropWhy(s: Pick<TimeShift, "kind">, env: Record<string, string | undefined> = process.env): string | null {
  if (!timeShiftDropOn(env) || !SHIFTED_KINDS.has(s.kind)) return null;
  return `${TIME_SHIFT_DROP_PREFIX}: ${TIME_SHIFT_JA[s.kind]}`;
}

/**
 * 作る所（brain-exam-add.buildProblem）の関所の1つ（既定 off＝何も計算せずに null）。
 *   after＝切れより後の通（buildProblem が読んだ古い順 limit 通）。goldAt があれば正解の時点はそれ、無ければ切れの後の最初のこちらの通。
 *   goldAt まで届かない（too_far）時だけ readBetween で切れ〜送信の間を読み直す（on の時だけ DB を読む）
 */
export const TIME_SHIFT_BETWEEN_MAX = 200;
export async function timeShiftBuildWhy(o: {
  cutAt: string; goldAt?: string | null; after: ReadonlyArray<ShiftMsg>; limit: number;
  readBetween: (fromIso: string, toIso: string, max: number) => Promise<ReadonlyArray<ShiftMsg>>; env?: Record<string, string | undefined>;
}): Promise<string | null> {
  const env = o.env ?? process.env;
  if (!timeShiftDropOn(env)) return null;
  let sh = o.goldAt ? timeShiftOf({ cutAt: o.cutAt, goldAt: o.goldAt, msgs: o.after, truncated: o.after.length >= o.limit }) : problemTimeShiftOf(o.cutAt, o.after, { limit: o.limit });
  if (sh.kind === "too_far" && o.goldAt) {
    const bw = await o.readBetween(o.cutAt, o.goldAt, TIME_SHIFT_BETWEEN_MAX);
    sh = timeShiftOf({ cutAt: o.cutAt, goldAt: o.goldAt, msgs: bw, truncated: bw.length >= TIME_SHIFT_BETWEEN_MAX });
  }
  return timeShiftDropWhy(sh, env);
}
