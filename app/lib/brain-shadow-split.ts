// app/lib/brain-shadow-split.ts — 影の比べの「比べられない訳」と、採点を 進めすぎ／取りこぼし の2つに分ける（純関数・DB/LLM なし・記録だけ）
//
// 2026-12-25 作業員W1（台帳 #1592）。統括役の言葉（台帳の next_step・そのまま）:
//   12/24 20時「本番の見張りは1割と残りの比べで揺れ約±9点（#1591）＝小さな効きが見えない。同じ会話の同じ番で on と off の両方の答えを作り、
//     スタッフと竹内さんの実際の一手と比べる形を、段の上げ下げの主な物差しにする」
//   12/25 4時（点検 M4・LOOP-05）「影は近づいた0・遠のいた24（行の数・別々の番は15）で、全部『スタッフは返信・on は AIX』の進めすぎの型。
//     採点を進めすぎ率と取りこぼし率の2つに分け、昇格は『進めすぎ率が off 以下で取りこぼし率が下がる』で決める。
//     片寄り（closer:farther が 0:10 以上）を流れの点検で赤に・引きずられない番（本番の下書きを使わなかった番）だけで採点する案も」
//   完了の条件「比べられない訳（違った番に実際の一手が無い・印が無い 等）を数で分け、比べられる物だけ影に残し、残りは試験の効く問題に回す。影の費用のうち比べに使えた割合を出す」
//
// 本番 DB の読み（12/25 18時台・数だけ）で分かった根（私の要約）:
//   ① 採点の列（brain-shadow-score-server の .not("on_action","is",null)）が on＝返信 の行を採点に入れない（返信の判断は action が空）。
//      on＝返信・off＝AIX の違った行は 12/09 から 47行（直近7日 28行）が一度も採点されていない。数えに出られるのは on＝AIX の向きだけ＝片寄りの根。
//      直しは brain-shadow.ts の shadowOnProduced（on_reply_mode でも見る）＋SHADOW_SCORE_REPLY_ON（既定 off・前と後の数を見てから）
//   ② 今の当たり（hitOf）はスタッフが AIX を押して手打ちもした番で off の 返信 を当たりにする（staffActionsOf が「返信」を足す）＝AIX の取りこぼしが same に隠れる（14日 3行）
//   ③ 引きずられない番（本番の下書き・判断が出る前にスタッフが動いた番）は、比べられた違った行 27 のうち 0（下書きが先 18・時刻なし 9）＝その案だけでは採点の番が無い
//   ④ 遠のいた 17行のうち 5行（3番）は本番の Claude も on と同じ AIX を出したのにスタッフは押さずに返信（引きずられではない進めすぎ）・
//      12行（9番）のうち 4行は on の AIX を 72時間の内に後で押した（早すぎ）
//
// 決まり（ここが1か所・台本 scripts/audit-shadow-split.ts はこれを呼ぶだけ）:
//   ・一手の符号・当たり・採点1行は brain-shadow.ts（actionCodeOf・hitOf・shadowScoreOf）をそのまま使う（線を2つ作らない）
//   ・AIX の軸で分ける（スタッフが AIX を押した番＝陽性）。片側（off／on）ごとに1つだけ:
//       hit 当たり／over 進めすぎ（AIX を出したがスタッフは AIX を押していない）／early 早すぎ（over のうち同じ AIX を後で押した・72時間の内）／
//       drop 取りこぼし（スタッフは AIX を押したがこの側は AIX を出さない）／mix 取り違え（両方 AIX で種類が違う）／silent 黙り（この側は なし・スタッフは返信）
//   ・進めすぎ率＝(over＋early)／スタッフが AIX を押していない番・取りこぼし率＝drop／スタッフが AIX を押した番（分母は on と off で同じ行＝数の比べと同じ）
//   ・分けた判定（splitVerdictOf）: promote＝統括役の決まり（進めすぎ on ≤ off・取りこぼしが promoteDropGainMin 以上減る）に、取り違え on ≤ off を足した物。
//       over_down（進めすぎが減り取りこぼしは増えない）は統括役の決まりの外＝私の案・段上げにはしない（決めるのは統括役）。stop＝どれかが stopWorseMin 以上悪く・良い所が無い。
//       trade＝良い所と悪い所の両方（統括役が決める）。few＝それ以外
//   ・片寄り（shadowSkewOf）: 今の採点の近づいた:遠のいた で、多い方が skewMajorityMin 以上・少ない方が多い方の skewRatioMax 以下＝赤（0:10 も 1:24 も赤・逆向きも赤＝私の読み）
//   ・引きずり（anchorOf）: 本番の下書き・合図・判断の時刻のどれかがスタッフの最初の一手より前＝seen・全部が後でブレインが1回だけ＝before（引きずられない）・それ以外 unknown
import { actionCodeOf, hitOf, providerOfRow, shadowScoreOf, shadowOnProduced, shadowVerdictOf, SHADOW_LINES, SHADOW_NOT_TARGET_NAMES, type ShadowProvider, type ShadowVerdict, type ShadowOutcome } from "./brain-shadow";

export const SPLIT_LINES = { promoteDropGainMin: 3, overDownMin: 3, stopWorseMin: 2, skewMajorityMin: 10, skewRatioMax: 0.1, keepMinComparable: 3, laterHours: 72 } as const;

/** shadow_brain_runs の1行（読む欄だけ・文は無い） */
export type SplitRun = {
  id?: number | null; switch_name: string; provider?: string | null; created_at: string;
  conversation_id?: string | null; analyzed_msg_ts?: string | null;
  marked?: boolean | null; error?: string | null; differs: boolean | null; outcome: string | null; scored_at?: string | null; usd?: number | string | null;
  off_action?: string | null; off_reply_mode?: string | null; off_check_pattern?: string | null;
  on_action?: string | null; on_reply_mode?: string | null; on_check_pattern?: string | null;
  staff_actions?: unknown;
};
/** 番の控え（line_watch_turns の時刻と本番の判断と実際の一手の符号だけ・文は持たない） */
export type SplitTurn = {
  evaluated: boolean; postApply: boolean; staff: ReadonlyArray<string>;
  staff_first_at?: string | null; draft_first_at?: string | null; draft_sentinel_at?: string | null; brain_at?: string | null; brain_versions?: number | null;
  prod_action?: string | null; prod_reply_mode?: string | null; prod_check_pattern?: string | null;
};

export type CompareReason =
  | "test_conv" | "skip_row" | "error" | "no_mark" | "no_on" | "off_split" | "same_action"
  | "unscored_reply" | "waiting"
  | "no_staff_post_apply" | "no_staff_no_turn" | "no_staff_open" | "no_staff_none" | "no_staff"
  | "comparable";
export const COMPARE_REASONS: ReadonlyArray<CompareReason> = ["test_conv", "skip_row", "error", "no_mark", "no_on", "off_split", "same_action", "unscored_reply", "waiting",
  "no_staff_post_apply", "no_staff_no_turn", "no_staff_open", "no_staff_none", "no_staff", "comparable"];
export const REASON_JA: Record<CompareReason, string> = {
  test_conv: "試しの会話", skip_row: "下見だけの行（印なし・伏せで止めた）", error: "失敗", no_mark: "印が無い（材料が変わらない）", no_on: "on が作られていない",
  off_split: "off の2回が割れた", same_action: "on と off が同じ一手", unscored_reply: "on が返信で採点の列に入らない（根①）", waiting: "採点待ち",
  no_staff_post_apply: "申込以降", no_staff_no_turn: "番の控えが無い", no_staff_open: "番の窓が閉じないまま3日", no_staff_none: "スタッフが何もしていない", no_staff: "実際の一手が無い（番を読んでいない）",
  comparable: "比べられた",
};

export const ERROR_KINDS = ["pii_stop", "ds_skip", "ds_error", "ds_not_routed", "ds_mask_stop", "preflight_not_reached"] as const;
/** 失敗の種類（頭の札だけ・中身の文は出さない） */
export function errorKindOf(e: string | null | undefined): string {
  const s = String(e ?? "").trim();
  if (!s) return "none";
  const head = s.split(":")[0].trim();
  if ((ERROR_KINDS as ReadonlyArray<string>).includes(head)) return head;
  if (/timeout|時間切れ|deadline|abort/i.test(s)) return "timeout";
  return "other";
}

export const isAixCode = (c: string): boolean => c.startsWith("AIX:");
export type SideJudge = "hit" | "over" | "early" | "drop" | "mix" | "silent";
export const SIDE_JUDGES: ReadonlyArray<SideJudge> = ["hit", "over", "early", "drop", "mix", "silent"];
/** 片側1つの当たりの型（実際の一手が無い時は null）。later＝この番の後に押した AIX の符号（早すぎの見分け） */
export function sideJudgeOf(code: string, staff: ReadonlyArray<string>, later: ReadonlyArray<string> = []): SideJudge | null {
  if (!staff.length) return null;
  const sa = staff.filter(isAixCode);
  if (isAixCode(code)) {
    if (sa.length) return hitOf(code, sa) ? "hit" : "mix";
    return later.length && hitOf(code, later) ? "early" : "over";
  }
  if (sa.length) return "drop";
  return staff.includes(code) ? "hit" : "silent";
}

export type AnchorKind = "seen" | "before" | "unknown";
/** 引きずり: 本番の出した物（下書き・合図・判断）のどれかがスタッフの最初の一手より前なら seen。全部が後で、ブレインが1回だけ（brain_at が最初の時刻）なら before */
export function anchorOf(t: SplitTurn | null | undefined): AnchorKind {
  const s = t?.staff_first_at ? Date.parse(t.staff_first_at) : NaN;
  if (!Number.isFinite(s)) return "unknown";
  const times = [t?.draft_first_at, t?.draft_sentinel_at, t?.brain_at].map((x) => (x ? Date.parse(x) : NaN)).filter((x) => Number.isFinite(x));
  if (!times.length) return "unknown";
  if (times.some((x) => x <= s)) return "seen";
  return (t?.brain_versions ?? 0) <= 1 ? "before" : "unknown";
}
/** 本番（お客様に出た方）の一手の符号。判断の欄が無ければ null */
export function prodCodeOf(t: SplitTurn | null | undefined): string | null {
  if (!t || !(String(t.prod_reply_mode ?? "").trim() || String(t.prod_action ?? "").trim())) return null;
  return actionCodeOf({ action: t.prod_action, reply_mode: t.prod_reply_mode, check_pattern: t.prod_check_pattern });
}

const codesOf = (x: unknown): string[] => (Array.isArray(x) ? x.filter((s): s is string => typeof s === "string" && !!s.trim()) : []);
const usdOf = (x: unknown): number => { const n = Number(x); return Number.isFinite(n) ? n : 0; };
const offCodeOf = (r: SplitRun) => actionCodeOf({ action: r.off_action, reply_mode: r.off_reply_mode, check_pattern: r.off_check_pattern });
const onCodeOf = (r: SplitRun) => actionCodeOf({ action: r.on_action, reply_mode: r.on_reply_mode, check_pattern: r.on_check_pattern });

/** 行1つの採点の見え方: 採点済みはそのまま・未採点は replyScored の時だけ shadowScoreOf で作る（今の採点の列は on＝返信 を入れない） */
export type EffScore = { state: "scored"; outcome: ShadowOutcome; staff: string[] } | { state: "simulated"; outcome: ShadowOutcome; staff: string[] } | { state: "waiting" } | { state: "unscored_reply" };
export function effScoreOf(r: SplitRun, turn: SplitTurn | null | undefined, o: { replyScored: boolean; nowMs: number; haveTurns: boolean }): EffScore {
  if (r.scored_at) {
    const oc = String(r.outcome ?? "");
    return { state: "scored", outcome: (oc === "closer" || oc === "farther" || oc === "same" ? oc : "unknown") as ShadowOutcome, staff: codesOf(r.staff_actions) };
  }
  if (!o.replyScored) return String(r.on_action ?? "").trim() ? { state: "waiting" } : { state: "unscored_reply" };
  if (!o.haveTurns) return { state: "waiting" };
  const sc = shadowScoreOf(r, turn ? { evaluated: turn.evaluated, staff: turn.staff, postApply: turn.postApply } : null, o.nowMs);
  return sc ? { state: "simulated", outcome: sc.outcome, staff: sc.staff } : { state: "waiting" };
}

/** 比べられない訳（1行に1つ・上から順に当てる） */
export function compareReasonOf(r: SplitRun, s: EffScore, ctx: { isTest: boolean; haveTurns: boolean; turn: SplitTurn | null | undefined }): CompareReason {
  if (ctx.isTest) return "test_conv";
  if (SHADOW_NOT_TARGET_NAMES.has(r.switch_name)) return "skip_row";
  if (String(r.error ?? "").trim()) return "error";
  if (r.marked !== true) return "no_mark";
  if (!shadowOnProduced(r)) return "no_on";
  if (r.differs === null || r.differs === undefined) return "off_split";
  if (r.differs === false) return "same_action";
  if (s.state === "unscored_reply") return "unscored_reply";
  if (s.state === "waiting") return "waiting";
  if (s.outcome !== "unknown") return "comparable";
  if (s.staff.length) return "no_staff_post_apply";
  if (!ctx.haveTurns) return "no_staff";
  if (!ctx.turn) return "no_staff_no_turn";
  if (!ctx.turn.evaluated) return "no_staff_open";
  return "no_staff_none";
}

export type SplitCounts = Record<SideJudge, number>;
const zeroCounts = (): SplitCounts => ({ hit: 0, over: 0, early: 0, drop: 0, mix: 0, silent: 0 });
export type SplitVerdictKind = "promote" | "over_down" | "stop" | "trade" | "few";
export const SPLIT_VERDICT_JA: Record<SplitVerdictKind, string> = { promote: "段上げの候補", over_down: "進めすぎが減る（統括役の決まりの外・決めるのは統括役）", stop: "止める候補", trade: "割れ（良い所と悪い所・統括役が決める）", few: "少ない" };

/** 分けた判定（統括役 12/25 4時の決まり＋取り違えの守り・数は同じ行の on と off） */
export function splitVerdictOf(off: SplitCounts, on: SplitCounts): { verdict: SplitVerdictKind; why: string } {
  const oo = off.over + off.early, no = on.over + on.early;
  const dOver = no - oo, dDrop = on.drop - off.drop, dMix = on.mix - off.mix;
  const tail = `進めすぎ off ${oo}→on ${no}・取りこぼし off ${off.drop}→on ${on.drop}・取り違え off ${off.mix}→on ${on.mix}`;
  if (dOver <= 0 && dMix <= 0 && -dDrop >= SPLIT_LINES.promoteDropGainMin) return { verdict: "promote", why: `${tail}（${SPLIT_VERDICT_JA.promote}）` };
  if (-dOver >= SPLIT_LINES.overDownMin && dDrop <= 0 && dMix <= 0) return { verdict: "over_down", why: `${tail}（${SPLIT_VERDICT_JA.over_down}）` };
  const ds = [dOver, dDrop, dMix];
  const better = ds.some((d) => d < 0), worse = ds.some((d) => d > 0);
  if (!better && ds.some((d) => d >= SPLIT_LINES.stopWorseMin)) return { verdict: "stop", why: `${tail}（${SPLIT_VERDICT_JA.stop}）` };
  if (better && worse) return { verdict: "trade", why: `${tail}（${SPLIT_VERDICT_JA.trade}）` };
  return { verdict: "few", why: `${tail}（${SPLIT_VERDICT_JA.few}）` };
}

/** 片寄り（今の採点の近づいた:遠のいた） */
export function shadowSkewOf(closer: number, farther: number): { red: boolean; dir: "farther" | "closer" | null; why: string } {
  const maj = Math.max(closer, farther), min = Math.min(closer, farther);
  const red = maj >= SPLIT_LINES.skewMajorityMin && min <= maj * SPLIT_LINES.skewRatioMax;
  const dir = red ? (farther >= closer ? "farther" : "closer") : null;
  return { red, dir, why: `近づいた ${closer}・遠のいた ${farther}${red ? `（片寄り＝${dir === "farther" ? "遠のいた" : "近づいた"}の向きだけ・採点の偏りを先に疑う）` : ""}` };
}

export type KeepKind = "keep" | "exam_no_staff" | "exam_no_mark" | "exam_same" | "watch_more";
export const KEEP_JA: Record<KeepKind, string> = { keep: "影に残す", exam_no_staff: "試験に回す候補（違った番に実際の一手が無い）", exam_no_mark: "試験に回す候補（印が出ない＝材料が変わらない）", exam_same: "試験に回す候補（一手を変えない＝影では差が出ない・文の試験へ）", watch_more: "もう少し見る" };

export type SplitGroup = {
  switch_name: string; provider: ShadowProvider | "all";
  rows: number; turns: number; usd: number;
  reasons: Record<CompareReason, number>; usdBy: Record<CompareReason, number>; errorKinds: Record<string, number>;
  comparable: number; comparableTurns: number;
  /** 比べられた行のうち、スタッフが AIX を押した／押していない（率の分母） */
  staffAix: number; staffNoAix: number;
  off: SplitCounts; on: SplitCounts;
  overRate: { off: number | null; on: number | null }; dropRate: { off: number | null; on: number | null };
  /** 今の採点（closer/farther/same）を比べられた行で */
  closer: number; farther: number; same: number;
  verdict: SplitVerdictKind; why: string;
  anchor: { seen: number; before: number; unknown: number; prodKnown: number; prodEqOn: number; prodEqOff: number; staffFollowProd: number };
  /** 影の off と本番（お客様に出た方）の一手の同じ（ブレインまで回った行で番の判断の欄がある物）。DeepSeek の影は off も作り直す＝本番の Claude と違う番はモデルの違いが混ざる */
  fidelity: { known: number; same: number; offAixProdReply: number; offReplyProdAix: number; kindDiff: number };
  /** 引きずられない番（anchor=before）だけの分けた判定（行が無ければ null） */
  beforeOnly: { rows: number; verdict: SplitVerdictKind; why: string } | null;
  keep: KeepKind; keepWhy: string;
};

const emptyReasons = (): Record<CompareReason, number> => Object.fromEntries(COMPARE_REASONS.map((k) => [k, 0])) as Record<CompareReason, number>;
type Acc = { g: SplitGroup; turnSet: Set<string>; cmpTurnSet: Set<string>; bOff: SplitCounts; bOn: SplitCounts; bRows: number };
const newAcc = (sw: string, prov: ShadowProvider | "all"): Acc => ({
  g: { switch_name: sw, provider: prov, rows: 0, turns: 0, usd: 0, reasons: emptyReasons(), usdBy: emptyReasons(), errorKinds: {}, comparable: 0, comparableTurns: 0,
    staffAix: 0, staffNoAix: 0, off: zeroCounts(), on: zeroCounts(), overRate: { off: null, on: null }, dropRate: { off: null, on: null },
    closer: 0, farther: 0, same: 0, verdict: "few", why: "", anchor: { seen: 0, before: 0, unknown: 0, prodKnown: 0, prodEqOn: 0, prodEqOff: 0, staffFollowProd: 0 },
    fidelity: { known: 0, same: 0, offAixProdReply: 0, offReplyProdAix: 0, kindDiff: 0 }, beforeOnly: null, keep: "watch_more", keepWhy: "" },
  turnSet: new Set(), cmpTurnSet: new Set(), bOff: zeroCounts(), bOn: zeroCounts(), bRows: 0,
});
const rate = (n: number, d: number): number | null => (d > 0 ? Math.round((n / d) * 1000) / 1000 : null);

/** 影に残すか（分けた後の見え方で・決めるのは統括役） */
export function keepOf(g: Pick<SplitGroup, "rows" | "reasons" | "comparable">): { keep: KeepKind; why: string } {
  const r = g.reasons;
  const noStaff = r.no_staff_post_apply + r.no_staff_no_turn + r.no_staff_open + r.no_staff_none + r.no_staff;
  const ran = g.rows - r.test_conv - r.skip_row - r.error - r.no_mark;
  if (g.comparable >= SPLIT_LINES.keepMinComparable) return { keep: "keep", why: `比べられた ${g.comparable}行（${KEEP_JA.keep}）` };
  if (ran <= 0) return { keep: "exam_no_mark", why: `印が出て回った行 0・印なし ${r.no_mark}（${KEEP_JA.exam_no_mark}）` };
  const differing = g.comparable + noStaff + r.unscored_reply + r.waiting;
  if (differing === 0 && r.same_action > 0) return { keep: "exam_same", why: `違った行 0・同じ一手 ${r.same_action}（${KEEP_JA.exam_same}）` };
  if (noStaff > g.comparable) return { keep: "exam_no_staff", why: `違った行のうち実際の一手なし ${noStaff}・比べられた ${g.comparable}（${KEEP_JA.exam_no_staff}）` };
  return { keep: "watch_more", why: `比べられた ${g.comparable}行・違った行 ${differing}（${KEEP_JA.watch_more}）` };
}

export type SplitInput = {
  rows: ReadonlyArray<SplitRun>; nowMs: number; windowDays?: number;
  /** true＝on＝返信 の行も採点した後の見え方（SHADOW_SCORE_REPLY_ON の後）・false＝今の採点のまま */
  replyScored: boolean;
  /** 番の控え（渡さない＝番を読んでいない: 未採点は待ち・実際の一手なしの訳は分けない） */
  turnOf?: (r: SplitRun) => SplitTurn | null;
  /** その番の後（スタッフの最初の一手から laterHours の内）に押した AIX の符号 */
  laterOf?: (r: SplitRun) => ReadonlyArray<string>;
  isTest?: (conversationId: string | null | undefined) => boolean;
};
export type SplitView = {
  windowDays: number; replyScored: boolean; nowMs: number;
  total: SplitGroup; groups: SplitGroup[];
  /** 今の物差し（shadowVerdictOf）を同じ見え方の行で（本番の読みと同じ絞り: marked・error なし・試しの会話も入れる） */
  oldVerdicts: ShadowVerdict[];
  skew: { red: boolean; dir: "farther" | "closer" | null; why: string };
  errors: string[];
};

export function shadowSplitOf(i: SplitInput): SplitView {
  const windowDays = i.windowDays ?? SHADOW_LINES.windowDays;
  const since = i.nowMs - windowDays * 86_400_000;
  const haveTurns = typeof i.turnOf === "function";
  const total = newAcc("全部", "all");
  const by = new Map<string, Acc>();
  const forOld: Array<{ switch_name: string; differs: boolean | null; outcome: string | null; created_at: string; provider?: string | null }> = [];
  for (const r of i.rows) {
    const at = Date.parse(r.created_at);
    if (!Number.isFinite(at) || at < since || at > i.nowMs) continue;
    const prov = providerOfRow(r.provider);
    const key = `${r.switch_name}|${prov}`;
    const acc = by.get(key) ?? newAcc(r.switch_name, prov);
    by.set(key, acc);
    const turn = haveTurns ? (i.turnOf as (x: SplitRun) => SplitTurn | null)(r) : undefined;
    const s = effScoreOf(r, turn, { replyScored: i.replyScored, nowMs: i.nowMs, haveTurns });
    const isTest = !!i.isTest?.(r.conversation_id ?? null);
    const reason = compareReasonOf(r, s, { isTest, haveTurns, turn });
    if (r.marked === true && !String(r.error ?? "").trim()) forOld.push({ switch_name: r.switch_name, differs: r.differs, outcome: s.state === "scored" || s.state === "simulated" ? s.outcome : null, created_at: r.created_at, provider: r.provider ?? null });
    const tk = `${r.conversation_id ?? ""}|${r.analyzed_msg_ts ?? r.created_at}`;
    const usd = usdOf(r.usd);
    for (const a of [acc, total]) {
      a.g.rows++; a.g.usd += usd; a.g.reasons[reason]++; a.g.usdBy[reason] += usd; a.turnSet.add(tk);
      if (reason === "error") { const k = errorKindOf(r.error); a.g.errorKinds[k] = (a.g.errorKinds[k] ?? 0) + 1; }
    }
    // 影の off と本番の一手（ブレインまで回った行だけ・試しの会話は外す）
    const ranBrain = reason !== "test_conv" && reason !== "skip_row" && reason !== "error" && reason !== "no_mark" && reason !== "no_on";
    const prodAll = ranBrain ? prodCodeOf(turn ?? null) : null;
    if (prodAll) {
      const off = offCodeOf(r);
      const k: keyof SplitGroup["fidelity"] = off === prodAll ? "same" : isAixCode(off) && !isAixCode(prodAll) ? "offAixProdReply" : !isAixCode(off) && isAixCode(prodAll) ? "offReplyProdAix" : "kindDiff";
      for (const a of [acc, total]) { a.g.fidelity.known++; a.g.fidelity[k]++; }
    }
    if (reason !== "comparable" || (s.state !== "scored" && s.state !== "simulated")) continue;
    const staff = s.staff;
    const later = i.laterOf?.(r) ?? [];
    const jOff = sideJudgeOf(offCodeOf(r), staff, later), jOn = sideJudgeOf(onCodeOf(r), staff, later);
    const anchor = anchorOf(turn ?? null);
    const prod = prodCodeOf(turn ?? null);
    for (const a of [acc, total]) {
      a.g.comparable++; a.cmpTurnSet.add(tk);
      if (staff.some(isAixCode)) a.g.staffAix++; else a.g.staffNoAix++;
      if (jOff) a.g.off[jOff]++;
      if (jOn) a.g.on[jOn]++;
      if (s.outcome === "closer") a.g.closer++; else if (s.outcome === "farther") a.g.farther++; else if (s.outcome === "same") a.g.same++;
      a.g.anchor[anchor]++;
      if (prod) {
        a.g.anchor.prodKnown++;
        if (prod === onCodeOf(r)) a.g.anchor.prodEqOn++;
        if (prod === offCodeOf(r)) a.g.anchor.prodEqOff++;
        if (hitOf(prod, staff)) a.g.anchor.staffFollowProd++;
      }
      if (anchor === "before") { a.bRows++; if (jOff) a.bOff[jOff]++; if (jOn) a.bOn[jOn]++; }
    }
  }
  const finish = (a: Acc): SplitGroup => {
    const g = a.g;
    g.turns = a.turnSet.size; g.comparableTurns = a.cmpTurnSet.size;
    g.usd = Math.round(g.usd * 1e5) / 1e5;
    for (const k of COMPARE_REASONS) g.usdBy[k] = Math.round(g.usdBy[k] * 1e5) / 1e5;
    g.overRate = { off: rate(g.off.over + g.off.early, g.staffNoAix), on: rate(g.on.over + g.on.early, g.staffNoAix) };
    g.dropRate = { off: rate(g.off.drop, g.staffAix), on: rate(g.on.drop, g.staffAix) };
    const v = splitVerdictOf(g.off, g.on);
    g.verdict = v.verdict; g.why = v.why;
    if (a.bRows > 0) { const b = splitVerdictOf(a.bOff, a.bOn); g.beforeOnly = { rows: a.bRows, verdict: b.verdict, why: b.why }; }
    const k = keepOf(g);
    g.keep = k.keep; g.keepWhy = k.why;
    return g;
  };
  const groups = [...by.values()].map(finish).sort((a, b) => b.rows - a.rows || (a.switch_name < b.switch_name ? -1 : a.switch_name > b.switch_name ? 1 : 0) || (a.provider < b.provider ? -1 : a.provider > b.provider ? 1 : 0));
  const tot = finish(total);
  const oldVerdicts = shadowVerdictOf(forOld, i.nowMs, windowDays);
  const oc = oldVerdicts.reduce((x, v) => x + v.closer, 0), of = oldVerdicts.reduce((x, v) => x + v.farther, 0);
  const view: SplitView = { windowDays, replyScored: i.replyScored, nowMs: i.nowMs, total: tot, groups, oldVerdicts, skew: shadowSkewOf(oc, of), errors: [] };
  view.errors = checkShadowSplit(view);
  return view;
}

/** 自己点検: 訳の和＝行・片側の型の和＝比べられた行・分母の和・型の置き場（drop/mix は AIX を押した番だけ）・判定が決まりどおり */
export function checkShadowSplit(v: Pick<SplitView, "total" | "groups">): string[] {
  const errs: string[] = [];
  for (const g of [v.total, ...v.groups]) {
    const name = `${g.switch_name}|${g.provider}`;
    const sumR = COMPARE_REASONS.reduce((x, k) => x + g.reasons[k], 0);
    if (sumR !== g.rows) errs.push(`${name}: 訳の和 ${sumR} ≠ 行 ${g.rows}`);
    if (g.reasons.comparable !== g.comparable) errs.push(`${name}: 比べられた ${g.comparable} ≠ 訳 ${g.reasons.comparable}`);
    if (g.staffAix + g.staffNoAix !== g.comparable) errs.push(`${name}: 分母の和 ${g.staffAix + g.staffNoAix} ≠ 比べられた ${g.comparable}`);
    for (const side of ["off", "on"] as const) {
      const c = g[side];
      const sum = SIDE_JUDGES.reduce((x, k) => x + c[k], 0);
      if (sum !== g.comparable) errs.push(`${name}: ${side} の型の和 ${sum} ≠ 比べられた ${g.comparable}`);
      if (c.drop + c.mix > g.staffAix) errs.push(`${name}: ${side} の取りこぼし＋取り違え ${c.drop + c.mix} ＞ AIX を押した番 ${g.staffAix}`);
      if (c.over + c.early + c.silent > g.staffNoAix) errs.push(`${name}: ${side} の進めすぎ＋早すぎ＋黙り ${c.over + c.early + c.silent} ＞ AIX を押していない番 ${g.staffNoAix}`);
    }
    if (g.closer + g.farther + g.same !== g.comparable) errs.push(`${name}: 今の採点の和 ${g.closer + g.farther + g.same} ≠ 比べられた ${g.comparable}`);
    if (g.anchor.seen + g.anchor.before + g.anchor.unknown !== g.comparable) errs.push(`${name}: 引きずりの和 ≠ 比べられた`);
    if (splitVerdictOf(g.off, g.on).verdict !== g.verdict) errs.push(`${name}: 判定が決まりと違う（${g.verdict}）`);
    const f = g.fidelity;
    if (f.same + f.offAixProdReply + f.offReplyProdAix + f.kindDiff !== f.known) errs.push(`${name}: 本番との同じの和 ≠ 分かる行`);
  }
  const sumRows = v.groups.reduce((x, g) => x + g.rows, 0);
  if (sumRows !== v.total.rows) errs.push(`全部の行 ${v.total.rows} ≠ 組の和 ${sumRows}`);
  return errs;
}

const pct = (n: number, d: number) => (d > 0 ? `${Math.round((n / d) * 1000) / 10}%` : "-");
const frac = (n: number, d: number) => `${n}/${d}`;
/** 1枚の行（数だけ・顧客名も本文も無い） */
export function shadowSplitLines(v: SplitView, o: { top?: number } = {}): string[] {
  const t = v.total;
  const out: string[] = [];
  const used = t.usdBy.comparable, same = t.usdBy.same_action;
  out.push(`影の比べ（直近 ${v.windowDays}日・${v.replyScored ? "on＝返信 も採点した後" : "今の採点"}）: 行 ${t.rows}・別々の番 ${t.turns}・費用 $${t.usd.toFixed(3)}`);
  out.push(`  比べに使えた: 行 ${t.comparable}（${pct(t.comparable, t.rows)}・番 ${t.comparableTurns}）・費用 $${used.toFixed(3)}（${pct(used, t.usd)}）／同じ一手: 行 ${t.reasons.same_action}・費用 $${same.toFixed(3)}（${pct(same, t.usd)}）`);
  const rs = COMPARE_REASONS.filter((k) => k !== "comparable" && t.reasons[k] > 0).map((k) => `${REASON_JA[k]} ${t.reasons[k]}（$${t.usdBy[k].toFixed(3)}）`);
  out.push(`  使えなかった訳: ${rs.join("・") || "なし"}`);
  const ek = Object.entries(t.errorKinds).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`);
  if (ek.length) out.push(`  失敗の種類: ${ek.join("・")}`);
  out.push(`  片寄り（今の物差し）: ${v.skew.why}${v.skew.red ? " → 赤" : " → 緑"}`);
  out.push(`  分けた数（全部）: 進めすぎ off ${frac(t.off.over + t.off.early, t.staffNoAix)}→on ${frac(t.on.over + t.on.early, t.staffNoAix)}（うち後で押した off ${t.off.early}・on ${t.on.early}）・取りこぼし off ${frac(t.off.drop, t.staffAix)}→on ${frac(t.on.drop, t.staffAix)}・取り違え off ${t.off.mix}→on ${t.on.mix}・黙り off ${t.off.silent}→on ${t.on.silent}`);
  const fd = t.fidelity;
  out.push(`  影の off と本番の一手（ブレインまで回った行で本番の判断が分かる ${fd.known}）: 同じ ${fd.same}（${pct(fd.same, fd.known)}）・影の off が AIX で本番は返信 ${fd.offAixProdReply}・影の off が返信で本番は AIX ${fd.offReplyProdAix}・AIX の種類違い ${fd.kindDiff}`);
  out.push(`  引きずり（比べられた ${t.comparable}行）: 本番の出した物が先 ${t.anchor.seen}・引きずられない ${t.anchor.before}・分からない ${t.anchor.unknown}／本番の一手が分かる ${t.anchor.prodKnown}（on と同じ ${t.anchor.prodEqOn}・off と同じ ${t.anchor.prodEqOff}・スタッフが本番どおり ${t.anchor.staffFollowProd}）`);
  const oldOf = new Map(v.oldVerdicts.map((x) => [`${x.switch_name}|${x.provider}`, x]));
  for (const g of v.groups.slice(0, o.top ?? 40)) {
    const old = oldOf.get(`${g.switch_name}|${g.provider}`);
    const head = `  ${g.switch_name}（${g.provider}）: 行 ${g.rows}・比べた ${g.comparable}`;
    const body = g.comparable ? `・${g.why}` : "";
    const before = g.beforeOnly ? `・引きずられない番だけ ${g.beforeOnly.rows}行 ${g.beforeOnly.verdict}` : "";
    out.push(`${head}${body}${before}｜今の判定 ${old ? old.verdict : "-"}→分けた判定 ${g.comparable ? g.verdict : "-"}｜${g.keepWhy}`);
  }
  return out;
}

/** 流れの点検に置く1行の形（置くのは統括役の物・ここは文を作るだけ） */
export function shadowSkewLine(v: Pick<SplitView, "skew" | "windowDays">): { key: string; red: boolean; line: string } {
  return { key: "shadow_skew", red: v.skew.red, line: `影の比べの片寄り（直近 ${v.windowDays}日）: ${v.skew.why}` };
}
