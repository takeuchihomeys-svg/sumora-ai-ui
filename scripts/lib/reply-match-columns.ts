// scripts/lib/reply-match-columns.ts — 返信の一致の物差しのスイッチを並べて数える（純関数・DB/LLM なし）
//
// 2026-12-23 作業員W1（統括役の頼み）: 物差しのスイッチは記録だけ（ブレインの判断・文は変えない）。明朝 竹内さんに古い数字と新しい数字を並べて見せ、
//   試験なしでまとめて on にするかを決める。その判断に使う並べ:
//   列＝古い数え方／BURST_ROUTE だけ／BURST_ROUTE＋AIX_BY_TEXT／3本全部（＋重なりを見るための LATER_AIX だけ）
//   それぞれ 全体・竹内さんの番 の判断の一致と返信の一致、外れの元・粗い型ごとの数、人が付けた型の字（型E・型F・型M 等）ごとに判断の一致に移った数。
///   BURST_ROUTE と LATER_AIX の重なり（古い数え方で判断の外れの番を、どちらが直すか）と、BURST_ROUTE＋AIX_BY_TEXT の上で LATER_AIX が変える番の数。
// 2026-12-24 W1（統括役 12/24「KINDS も入れた時の列を並べる・数え方は変えない」）: 4本目 REPLY_MATCH_AIX_BY_TEXT_KINDS（AI の AIX と同じ種類の中身をスタッフが手打ち＝一致・dff1013f9）を
//   名簿に足し、列「4本全部（＋AIX_BY_TEXT_KINDS）」を3本全部の隣に並べる。前の列は KINDS を off に決めて回す（env に =on があっても前の列の数は動かない）。
//   3本全部の上で KINDS が答えを変える番の数も出す（overlapOf の kindsOnTopOfAll3）
// 2026-12-24 W1（統括役 12/24「一致の物差しの穴2つ」・KB 246945a7）: 5本目 REPLY_MATCH_AIX_SAME_TEXT（AI の AIX・手打ちが下書きと同じ文）と6本目 REPLY_MATCH_AIX_ESTIMATE_BY_TEXT
//   （AI の見積書の AIX・まとまりで見積書を手で送った）を名簿に足し、列「5本（＋同じ文）」「6本全部（＋見積の手送り）」を 4本全部の隣に並べる。前の列は2本を off に決めて回す。
//   4本全部の上で同じ文が変える番・5本の上で見積の手送りが変える番も出す（overlapOf の sameTextOnTopOfAll4・estimateOnTopOfAll5）
import { classifyTurn, type WatchTurn, type TurnClass } from "./reply-match-daily";
import { replyCompletionOf, replyCompletionFrom, type ReplyCompletion } from "./owner-model-metrics"; // 2026-12-25 W1（c932 の数え・朝の 90% の数と同じ式）

export const SWITCHES = ["REPLY_MATCH_BURST_ROUTE", "REPLY_MATCH_AIX_BY_TEXT", "REPLY_MATCH_LATER_AIX", "REPLY_MATCH_AIX_BY_TEXT_KINDS", "REPLY_MATCH_AIX_SAME_TEXT", "REPLY_MATCH_AIX_ESTIMATE_BY_TEXT"] as const;
export type SwitchName = (typeof SWITCHES)[number];
export type ColumnKey = "old" | "burst" | "burst_text" | "all3" | "all4" | "all5" | "all6" | "later_only";
export type Column = { key: ColumnKey; label: string; on: ReadonlyArray<SwitchName> };
export const COLUMNS: ReadonlyArray<Column> = [
  { key: "old", label: "古い数え方", on: [] },
  { key: "burst", label: "BURST_ROUTE だけ", on: ["REPLY_MATCH_BURST_ROUTE"] },
  { key: "burst_text", label: "BURST_ROUTE＋AIX_BY_TEXT", on: ["REPLY_MATCH_BURST_ROUTE", "REPLY_MATCH_AIX_BY_TEXT"] },
  { key: "all3", label: "3本全部", on: ["REPLY_MATCH_BURST_ROUTE", "REPLY_MATCH_AIX_BY_TEXT", "REPLY_MATCH_LATER_AIX"] },
  { key: "all4", label: "4本全部（＋AIX_BY_TEXT_KINDS）", on: ["REPLY_MATCH_BURST_ROUTE", "REPLY_MATCH_AIX_BY_TEXT", "REPLY_MATCH_LATER_AIX", "REPLY_MATCH_AIX_BY_TEXT_KINDS"] },
  { key: "all5", label: "5本（＋AIX_SAME_TEXT）", on: ["REPLY_MATCH_BURST_ROUTE", "REPLY_MATCH_AIX_BY_TEXT", "REPLY_MATCH_LATER_AIX", "REPLY_MATCH_AIX_BY_TEXT_KINDS", "REPLY_MATCH_AIX_SAME_TEXT"] },
  { key: "all6", label: "6本全部（＋AIX_ESTIMATE_BY_TEXT）", on: ["REPLY_MATCH_BURST_ROUTE", "REPLY_MATCH_AIX_BY_TEXT", "REPLY_MATCH_LATER_AIX", "REPLY_MATCH_AIX_BY_TEXT_KINDS", "REPLY_MATCH_AIX_SAME_TEXT", "REPLY_MATCH_AIX_ESTIMATE_BY_TEXT"] },
  { key: "later_only", label: "LATER_AIX だけ（重なりを見る用）", on: ["REPLY_MATCH_LATER_AIX"] },
];
export const MAIN_COLUMNS: ReadonlyArray<ColumnKey> = ["old", "burst", "burst_text", "all3", "all4", "all5", "all6"];

/** 1つの番の答えの種類: 数えない／一致／判断の外れ／中身の外れ（判断は一致） */
export type Cat = { kind: "skip"; reason: string } | { kind: "match" } | { kind: "judge_miss"; cause: string } | { kind: "content_miss"; cause: string };
export function catOf(c: TurnClass): Cat {
  if (c.skip) return { kind: "skip", reason: c.skip };
  if (!c.cause) return { kind: "match" };
  return c.judgeMatch === false ? { kind: "judge_miss", cause: c.cause } : { kind: "content_miss", cause: c.cause };
}
export const catKey = (x: Cat): string => (x.kind === "skip" ? `skip:${x.reason}` : x.kind === "match" ? "match" : `${x.kind}:${x.cause}`);

/** スイッチを決めて classifyTurn を回す（env は呼ぶ間だけ書き換えて戻す） */
export function classifyWith(rows: ReadonlyArray<WatchTurn>, on: ReadonlyArray<SwitchName>, isTest?: (cid: string) => boolean, env: Record<string, string | undefined> = process.env): TurnClass[] {
  const old = SWITCHES.map((k) => [k, env[k]] as const);
  try {
    for (const k of SWITCHES) env[k] = on.includes(k) ? "on" : "off";
    return rows.map((r) => classifyTurn(r, isTest));
  } finally {
    for (const [k, v] of old) { if (v === undefined) delete env[k]; else env[k] = v; }
  }
}

export type ColTally = {
  turns: number; skipped: Record<string, number>; scope: number;
  judgeMatch: number; judgeRate: number | null; aixAsReply: number; aixWhenReply: number;
  replyTurns: number; replyMatch: number; replyRate: number | null;
  causes: Record<string, number>; contentMiss: number;
  pairKinds: Array<{ kind: string; n: number }>;
};
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);
/** 列の数（テストの会話は数えない） */
export function tallyCol(cls: ReadonlyArray<TurnClass>): ColTally {
  const xs = cls.filter((c) => c.skip !== "test");
  const skipped: Record<string, number> = {};
  for (const c of xs) if (c.skip) skipped[c.skip] = (skipped[c.skip] ?? 0) + 1;
  const sc = xs.filter((c) => !c.skip);
  const causes: Record<string, number> = {};
  const pk = new Map<string, number>();
  for (const c of sc) if (c.cause) { causes[c.cause] = (causes[c.cause] ?? 0) + 1; if (c.pairKind) pk.set(c.pairKind, (pk.get(c.pairKind) ?? 0) + 1); }
  const jm = sc.filter((c) => c.judgeMatch).length;
  const reply = sc.filter((c) => c.staffRoute === "reply");
  const rm = reply.filter((c) => c.judgeMatch && c.content === "match").length;
  return {
    turns: xs.length, skipped, scope: sc.length, judgeMatch: jm, judgeRate: pct(jm, sc.length),
    aixAsReply: sc.filter((c) => c.judgeMatch === false && c.staffRoute === "aix" && c.aiRoute === "reply").length,
    aixWhenReply: sc.filter((c) => c.judgeMatch === false && c.staffRoute === "reply" && c.aiRoute === "aix").length,
    replyTurns: reply.length, replyMatch: rm, replyRate: pct(rm, reply.length),
    causes, contentMiss: sc.filter((c) => c.judgeMatch && c.cause).length,
    pairKinds: [...pk.entries()].map(([kind, n]) => ({ kind, n })).sort((a, b) => b.n - a.n || a.kind.localeCompare(b.kind)),
  };
}

/** 古い数え方で判断の外れだった番が、その列でどうなったか（直った＝一致・中身の外れ・数えない） */
export function judgeFixed(oldCat: Cat, cat: Cat): "not_miss_before" | "still_judge_miss" | "to_match" | "to_content_miss" | "to_skip" {
  if (oldCat.kind !== "judge_miss") return "not_miss_before";
  return cat.kind === "judge_miss" ? "still_judge_miss" : cat.kind === "match" ? "to_match" : cat.kind === "content_miss" ? "to_content_miss" : "to_skip";
}

export type Overlap = { oldJudgeMiss: number; burstFixes: number; laterFixes: number; both: number; burstOnly: number; laterOnly: number; laterOnlyIds: number[]; laterOnTopOfBurstText: number; laterOnTopIds: number[]; textOnTopOfBurst: number; textOnTopIds: number[]; kindsOnTopOfAll3: number; kindsOnTopIds: number[]; sameTextOnTopOfAll4: number; sameTextOnTopIds: number[]; estimateOnTopOfAll5: number; estimateOnTopIds: number[] };
/** BURST_ROUTE と LATER_AIX の重なり・3本の上で LATER_AIX が変える番（ids は行の id） */
export function overlapOf(ids: ReadonlyArray<number>, cats: Record<ColumnKey, ReadonlyArray<Cat>>): Overlap {
  const fixed = (k: ColumnKey, i: number) => { const f = judgeFixed(cats.old[i], cats[k][i]); return f !== "not_miss_before" && f !== "still_judge_miss"; };
  let oldJudgeMiss = 0, burstFixes = 0, laterFixes = 0, both = 0;
  const laterOnlyIds: number[] = [], laterOnTopIds: number[] = [], textOnTopIds: number[] = [], kindsOnTopIds: number[] = [], sameTextOnTopIds: number[] = [], estimateOnTopIds: number[] = [];
  for (let i = 0; i < ids.length; i++) {
    if (cats.old[i].kind === "judge_miss") {
      oldJudgeMiss++;
      const b = fixed("burst", i), l = fixed("later_only", i);
      if (b) burstFixes++;
      if (l) laterFixes++;
      if (b && l) both++;
      if (l && !b) laterOnlyIds.push(ids[i]);
    }
    if (catKey(cats.all3[i]) !== catKey(cats.burst_text[i])) laterOnTopIds.push(ids[i]);
    if (catKey(cats.burst_text[i]) !== catKey(cats.burst[i])) textOnTopIds.push(ids[i]);
    if (catKey(cats.all4[i]) !== catKey(cats.all3[i])) kindsOnTopIds.push(ids[i]); // 2026-12-24 W1: 3本全部の上で KINDS が変える番
    if (cats.all5 && catKey(cats.all5[i]) !== catKey(cats.all4[i])) sameTextOnTopIds.push(ids[i]); // 2026-12-24 W1: 4本全部の上で同じ文が変える番
    if (cats.all6 && cats.all5 && catKey(cats.all6[i]) !== catKey(cats.all5[i])) estimateOnTopIds.push(ids[i]); // 2026-12-24 W1: 5本の上で見積の手送りが変える番
  }
  return { oldJudgeMiss, burstFixes, laterFixes, both, burstOnly: burstFixes - both, laterOnly: laterOnlyIds.length, laterOnlyIds, laterOnTopOfBurstText: laterOnTopIds.length, laterOnTopIds, textOnTopOfBurst: textOnTopIds.length, textOnTopIds, kindsOnTopOfAll3: kindsOnTopIds.length, kindsOnTopIds, sameTextOnTopOfAll4: sameTextOnTopIds.length, sameTextOnTopIds, estimateOnTopOfAll5: estimateOnTopIds.length, estimateOnTopIds };
}

/** 人が付けた型の字ごと（古い数え方の外れの番に付いた字）: 列ごとに 判断の一致に移った・数えない・判断の外れのまま */
export type TypeRow = { type: string; n: number; byCol: Record<string, { judgeOk: number; skip: number; judgeMiss: number }> };
export function byHumanType(ids: ReadonlyArray<number>, types: Readonly<Record<string, string>>, cats: Record<ColumnKey, ReadonlyArray<Cat>>, cols: ReadonlyArray<ColumnKey> = MAIN_COLUMNS): TypeRow[] {
  const m = new Map<string, TypeRow>();
  for (let i = 0; i < ids.length; i++) {
    const ty = types[String(ids[i])];
    if (!ty) continue;
    const row = m.get(ty) ?? { type: ty, n: 0, byCol: Object.fromEntries(cols.map((k) => [k, { judgeOk: 0, skip: 0, judgeMiss: 0 }])) };
    row.n++;
    for (const k of cols) { const c = cats[k][i]; const b = row.byCol[k]; if (c.kind === "skip") b.skip++; else if (c.kind === "judge_miss") b.judgeMiss++; else b.judgeOk++; }
    m.set(ty, row);
  }
  return [...m.values()].sort((a, b) => b.n - a.n || a.type.localeCompare(b.type));
}

// ── 2026-12-25 W1（統括役 12/25 19:36・竹内さんの決め c932b191「AIX の一致は今のまま全部外れ」＝スタッフがブレインと同じ一手をボタンを押さずに文で書いた番（H7）を一致に数えない）:
//   返信の一致の物差しで同じ型を一致に数えている所を、古い数と新しい数で並べる（読むだけ・数え方もスイッチも段の表も変えない）。2つの物差しがある:
//   (A) classifyTurn（quality_daily reply_turn:*・毎朝の1行「返信の一致（竹内さんの返信の番・30日）」）: KINDS・SAME_TEXT を読む。列＝全部 off／今の本番／KINDS だけ off／SAME_TEXT だけ off。
//       2本が変えるのは判断の一致だけ（AI は AIX・スタッフは返信の番の judgeMatch）。返信の一致（AI も返信で中身が一致）の分子には AI が AIX の番が入らない＝動かない。
//   (B) 朝の 90% の数（reply_match_28d・self-improve measureDay と quality-daily-server.replyMatchOf）: 見張りの判定 same／same_meaning の割合＝スイッチを読まない。
//       ただし見張りの判定（line-watch-judge v7・v8）が、AI は AIX の番で押さずに手打ち（aix_by_text_staff_fact・文の判定 exact／acts_equal_close／acts_equal_employee_wording・
//       aix_ack_by_text・aix_estimate_by_text_v2・手打ちの same_via_mapping）と、押したのが同じ系統の別の AIX・窓の中で後から押した（aix_same_family_v2・aix_in_window・押し間違いの same_via_mapping）を
//       same／same_meaning にしている。揃え1＝押さずに手打ちの一致を外れに・揃え2＝揃え1＋押した側も外れに（ブレインと同じ AIX を押した aix_same だけを一致に残す・W1 の決めた線）
export const C932_SWITCHES: ReadonlyArray<SwitchName> = ["REPLY_MATCH_AIX_BY_TEXT_KINDS", "REPLY_MATCH_AIX_SAME_TEXT"];
export type C932Key = "off" | "prod" | "no_kinds" | "no_same" | "no_both";
export type C932Column = { key: C932Key; label: string; on: SwitchName[] };
/** 頼みの4列（no_both は答えを変える番の出所を分ける用・並べない） */
export const C932_MAIN: ReadonlyArray<C932Key> = ["off", "prod", "no_kinds", "no_same"];
const shortSw = (k: string) => k.replace(/^REPLY_MATCH_/, "");
/** 今の本番の on（replyMatchMeasuresOn の名前）から列を作る */
export function c932Columns(prodOn: ReadonlyArray<string>): C932Column[] {
  const prod = SWITCHES.filter((k) => prodOn.includes(k));
  const minus = (...xs: SwitchName[]) => prod.filter((k) => !xs.includes(k));
  return [
    { key: "off", label: "全部 off（古い数え方）", on: [] },
    { key: "prod", label: `今の本番（on: ${prod.map(shortSw).join("・") || "なし"}）`, on: [...prod] },
    { key: "no_kinds", label: "KINDS だけ off", on: minus("REPLY_MATCH_AIX_BY_TEXT_KINDS") },
    { key: "no_same", label: "SAME_TEXT だけ off", on: minus("REPLY_MATCH_AIX_SAME_TEXT") },
    { key: "no_both", label: "KINDS と SAME_TEXT を off（本番の残りの on）", on: minus("REPLY_MATCH_AIX_BY_TEXT_KINDS", "REPLY_MATCH_AIX_SAME_TEXT") },
  ];
}
/** JST の日（YYYY-MM-DD） */
export const jstDayOf = (iso: string): string => new Date(Date.parse(iso) + 9 * 3_600_000).toISOString().slice(0, 10);
/** 窓の中か（JST の日で fromDay〜toDay・両端を含む＝replyCompletionOf と同じ線） */
export const inDayWindow = (iso: string, fromDay: string, toDay: string): boolean => { const d = jstDayOf(iso); return Number.isFinite(Date.parse(iso)) && d >= fromDay && d <= toDay; };
export type C932By = "KINDS" | "SAME_TEXT" | "KINDS・SAME_TEXT" | "両方（1本ずつでは変わらない）";
export type C932Flip = { id: number; conv: string; scene: string; tk: boolean; by: C932By; prod: string; without: string };
/** (A) KINDS と SAME_TEXT が答えを変える番（今の本番 → 1本ずつ off・2本とも off）。行の id・会話の頭8字・場面だけ（お客様の文・名前は持たない） */
export function c932Flips(rows: ReadonlyArray<{ id: number; conversation_id: string; scene_key?: string | null }>, cats: Record<C932Key, ReadonlyArray<Cat>>, tk: ReadonlyArray<boolean>, pick: (i: number) => boolean = () => true): C932Flip[] {
  const out: C932Flip[] = [];
  for (let i = 0; i < rows.length; i++) {
    if (!pick(i)) continue;
    const p = catKey(cats.prod[i]), nb = catKey(cats.no_both[i]);
    const k = catKey(cats.no_kinds[i]) !== p, s = catKey(cats.no_same[i]) !== p;
    if (!k && !s && nb === p) continue;
    const by: C932By = k && s ? "KINDS・SAME_TEXT" : k ? "KINDS" : s ? "SAME_TEXT" : "両方（1本ずつでは変わらない）";
    out.push({ id: rows[i].id, conv: String(rows[i].conversation_id).slice(0, 8), scene: String(rows[i].scene_key || "場面なし"), tk: !!tk[i], by, prod: p, without: nb });
  }
  return out;
}

/** (B) 朝の 90% の数と同じ一致（判定 same／same_meaning） */
export const isVerdictMatch = (v: string | null | undefined): boolean => v === "same" || v === "same_meaning";
/** AI は AIX の番で判定が一致の物の分け: kept＝ブレインと同じ AIX を押した／text＝押さずに手打ち（揃え1 で外れ）／press＝同じ系統の別の AIX・窓の中で後から押した・押し間違い（揃え2 で外れ）／other＝理由が名簿に無い（一致のまま・数えて並べる） */
export type C932VerdictKind = "kept" | "text" | "press" | "other";
export const C932_KEPT_REASONS: ReadonlySet<string> = new Set(["aix_same"]);
export const C932_TEXT_REASONS: ReadonlySet<string> = new Set(["aix_by_text_staff_fact", "exact", "acts_equal_close", "acts_equal_employee_wording", "aix_ack_by_text", "aix_estimate_by_text_v2"]);
export const C932_PRESS_REASONS: ReadonlySet<string> = new Set(["aix_same_family_v2", "aix_in_window"]);
export function c932VerdictKind(t: WatchTurn): C932VerdictKind | null {
  if (!isVerdictMatch(t.verdict)) return null;
  const vd = (t.verdict_detail ?? {}) as Record<string, unknown>;
  if (!(t.brain_reply_mode === "aix" || vd.path === "AIX")) return null; // classifyTurn の aiRoute と同じ読み
  const reason = String(vd.reason ?? "");
  if (C932_KEPT_REASONS.has(reason)) return "kept";
  if (C932_TEXT_REASONS.has(reason)) return "text";
  if (C932_PRESS_REASONS.has(reason)) return "press";
  if (reason === "same_via_mapping") { // v8 の当てはめ: 手打ち（via hand）か押し間違い（via mis_press・元の理由 aix_other）
    const via = String((vd.should_be as { via?: unknown } | undefined)?.via ?? "");
    return via === "mis_press" || vd.raw_reason === "aix_other" ? "press" : "text";
  }
  return "other";
}
export type VerdictDay = { day: string; n: number; match: number; value: number | null };
/** 1日分の一致の %（quality-daily-server.replyMatchOf と同じ丸め） */
export const verdictDayValue = (match: number, n: number): number | null => (n ? Math.round((match / n) * 1000) / 10 : null);
export type C932Scope = "all" | "takeuchi";
export type C932ScopeBlock = { days: VerdictDay[]; align1: VerdictDay[]; align2: VerdictDay[]; kinds: Record<C932VerdictKind, number>; reasons: Record<string, number>; turns: number; tests: number };
export type C932VerdictFlip = { id: number; conv: string; scene: string; tk: boolean; test: boolean; kind: "text" | "press"; reason: string; day: string };
export type C932VerdictBlock = { from: string; to: string; scopes: Record<C932Scope, C932ScopeBlock>; flips: C932VerdictFlip[] };
/**
 * (B) 窓の日ごとの一致（今の数え方・揃え1・揃え2）。数える番＝判定が付いた番（na と未判定を除く）・テストの会話も入れる（measureDay・replyMatchOf と同じ＝数は tests に出す）。
 *   竹内さんの番＝verdict_detail.staff_writer が takeuchi。日の % から28日の重みづけは呼ぶ側が owner-model-metrics.replyCompletionOf で（self-improve と同じ式）
 */
export function c932VerdictBlock(rows: ReadonlyArray<WatchTurn & { id: number }>, fromDay: string, toDay: string, isTest: (cid: string) => boolean = () => false): C932VerdictBlock {
  const empty = (): C932ScopeBlock => ({ days: [], align1: [], align2: [], kinds: { kept: 0, text: 0, press: 0, other: 0 }, reasons: {}, turns: 0, tests: 0 });
  const scopes: Record<C932Scope, C932ScopeBlock> = { all: empty(), takeuchi: empty() };
  const acc: Record<C932Scope, Map<string, { n: number; m0: number; m1: number; m2: number }>> = { all: new Map(), takeuchi: new Map() };
  const flips: C932VerdictFlip[] = [];
  for (const t of rows) {
    if (!t.verdict || t.verdict === "na" || !inDayWindow(t.customer_turn_at, fromDay, toDay)) continue;
    const day = jstDayOf(t.customer_turn_at);
    const vd = (t.verdict_detail ?? {}) as Record<string, unknown>;
    const tk = vd.staff_writer === "takeuchi";
    const kind = c932VerdictKind(t);
    const reason = String(vd.reason ?? "");
    const m0 = isVerdictMatch(t.verdict), m1 = m0 && kind !== "text", m2 = m1 && kind !== "press";
    for (const sc of tk ? (["all", "takeuchi"] as const) : (["all"] as const)) {
      const a = acc[sc].get(day) ?? { n: 0, m0: 0, m1: 0, m2: 0 };
      a.n++; if (m0) a.m0++; if (m1) a.m1++; if (m2) a.m2++;
      acc[sc].set(day, a);
      const b = scopes[sc];
      b.turns++; if (isTest(t.conversation_id)) b.tests++;
      if (kind) { b.kinds[kind]++; b.reasons[reason || "（理由なし）"] = (b.reasons[reason || "（理由なし）"] ?? 0) + 1; }
    }
    if (kind === "text" || kind === "press") flips.push({ id: t.id, conv: String(t.conversation_id).slice(0, 8), scene: String(t.scene_key || "場面なし"), tk, test: isTest(t.conversation_id), kind, reason, day });
  }
  for (const sc of ["all", "takeuchi"] as const) {
    const ds = [...acc[sc].entries()].sort((a, b) => a[0].localeCompare(b[0]));
    scopes[sc].days = ds.map(([day, a]) => ({ day, n: a.n, match: a.m0, value: verdictDayValue(a.m0, a.n) }));
    scopes[sc].align1 = ds.map(([day, a]) => ({ day, n: a.n, match: a.m1, value: verdictDayValue(a.m1, a.n) }));
    scopes[sc].align2 = ds.map(([day, a]) => ({ day, n: a.n, match: a.m2, value: verdictDayValue(a.m2, a.n) }));
  }
  return { from: fromDay, to: toDay, scopes, flips };
}

/** 保存されている数（quality_daily の reply_match_28d の主の日の1行・窓の日ごとの reply_match）。台本が読んで渡す（見本の時は無し） */
export type C932Stored = { r28: { value: number | null; n: number } | null; daily: ReadonlyArray<{ day: string; scope: string; n: number }> };
export type C932Out = { lines: string[]; json: Record<string, unknown> };
const SCOPE_JA: Record<C932Scope, string> = { takeuchi: "竹内さん", all: "全体" };
const KIND_JA: Record<"text" | "press", string> = { text: "押さずに手打ち", press: "押した側（同じ系統の別の AIX・窓の中で後から・押し間違い）" };
/**
 * 竹内さんの決め c932b191 との食い違いの数え（(A) 4列・(B) 90% の数の今と揃え1・揃え2・答えが変わる番の id）。窓は reply_match_28d と同じ（主の日を含む28日・JST の日）。
 *   行は全部の書き手を渡す（竹内さんの番は verdict_detail.staff_writer）。お客様の文・名前は出さない（行の id・会話の頭8字・場面・理由の名前だけ）
 */
export function c932Report(o: { rows: ReadonlyArray<WatchTurn & { id: number }>; isTest: (cid: string) => boolean; prodOn: ReadonlyArray<string>; mainDay: string; stored?: C932Stored | null; cap?: number }): C932Out {
  const cap = o.cap ?? 40;
  const fromDay = replyCompletionFrom(o.mainDay);
  const cols = c932Columns(o.prodOn);
  const win = o.rows.map((r) => inDayWindow(r.customer_turn_at, fromDay, o.mainDay));
  const cls = Object.fromEntries(cols.map((c) => [c.key, classifyWith(o.rows, c.on, o.isTest)])) as Record<C932Key, TurnClass[]>;
  const cats = Object.fromEntries(cols.map((c) => [c.key, cls[c.key].map(catOf)])) as Record<C932Key, Cat[]>;
  const tkOf = cls.off.map((c) => c.writerTakeuchi);
  const tally = (k: C932Key, sc: C932Scope) => tallyCol(cls[k].filter((c, i) => win[i] && (sc === "all" || c.writerTakeuchi)));
  const A = Object.fromEntries((["takeuchi", "all"] as const).map((sc) => [sc, Object.fromEntries(C932_MAIN.map((k) => [k, tally(k, sc)]))])) as Record<C932Scope, Record<C932Key, ColTally>>;
  const flipsA = c932Flips(o.rows, cats, tkOf, (i) => win[i]);
  const vb = c932VerdictBlock(o.rows, fromDay, o.mainDay, o.isTest);
  const comp = (xs: ReadonlyArray<VerdictDay>): ReplyCompletion => replyCompletionOf(xs.map((d) => ({ day: d.day, value: d.value, n: d.n })), o.mainDay);
  const B = Object.fromEntries((["takeuchi", "all"] as const).map((sc) => [sc, { now: comp(vb.scopes[sc].days), align1: comp(vb.scopes[sc].align1), align2: comp(vb.scopes[sc].align2) }])) as Record<C932Scope, Record<"now" | "align1" | "align2", ReplyCompletion>>;
  const dayDiff = (sc: C932Scope): number | null => {
    if (!o.stored) return null;
    const st = new Map(o.stored.daily.filter((d) => d.scope === sc).map((d) => [d.day, Number(d.n)]));
    const now = new Map(vb.scopes[sc].days.map((d) => [d.day, d.n]));
    return [...new Set([...st.keys(), ...now.keys()])].filter((d) => (st.get(d) ?? 0) !== (now.get(d) ?? 0)).length;
  };
  const f = (r: number | null, a: number, b: number) => `${r ?? "—"}%（${a}/${b}）`;
  const fc = (c: ReplyCompletion) => `${c.rate ?? "—"}%（${c.hit}/${c.n}番）`;
  const byOf = (xs: ReadonlyArray<C932Flip>) => (["KINDS", "SAME_TEXT", "KINDS・SAME_TEXT", "両方（1本ずつでは変わらない）"] as const).map((b) => [b, xs.filter((x) => x.by === b).length] as const).filter(([, n]) => n).map(([b, n]) => `${b} ${n}`).join("・") || "なし";
  const reasonsOf = (sc: C932Scope) => Object.entries(vb.scopes[sc].reasons).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([r, n]) => `${r} ${n}`).join("・") || "なし";
  const L: string[] = [];
  L.push(`\n── 竹内さんの決め c932b191（AIX の一致は今のまま全部外れ）との食い違い（統括役 12/25 19:36 の頼み・読むだけ・数え方もスイッチも段の表も変えない）`);
  L.push(`  窓: ${fromDay}〜${o.mainDay}（reply_match_28d と同じ28日・JST の日）・今の本番の物差し: ${cols.find((c) => c.key === "prod")!.label.replace(/^今の本番（|）$/g, "")}`);
  L.push(`  【1・2】(A) 毎朝の1行の物差し（classifyTurn・quality_daily reply_turn:*）を同じ窓で`);
  L.push(`    列: ${C932_MAIN.map((k) => cols.find((c) => c.key === k)!.label).join(" ／ ")}`);
  for (const sc of ["takeuchi", "all"] as const) {
    L.push(`    ${SCOPE_JA[sc]} 判断の一致: ${C932_MAIN.map((k) => f(A[sc][k].judgeRate, A[sc][k].judgeMatch, A[sc][k].scope)).join(" ／ ")}`);
    L.push(`    ${SCOPE_JA[sc]} 返信の一致: ${C932_MAIN.map((k) => f(A[sc][k].replyRate, A[sc][k].replyMatch, A[sc][k].replyTurns)).join(" ／ ")}`);
  }
  L.push(`    ※ KINDS・SAME_TEXT が変えるのは判断の一致だけ（AI は AIX・スタッフは返信の番の判断）。返信の一致は AI も返信で中身が一致の番＝AI が AIX の番は分子に入らない`);
  L.push(`  【1・2】(B) 朝の 90% の数（reply_match_28d・見張りの判定 same／same_meaning の割合・スイッチを読まない・テストの会話も入る＝measureDay と同じ）`);
  for (const sc of ["takeuchi", "all"] as const) {
    const st = sc === "takeuchi" && o.stored?.r28 ? `保存の値 ${o.stored.r28.value ?? "—"}%（${o.stored.r28.n}番）／` : sc === "all" ? "（朝の1枚に全体の28日の行は無い・同じ式）" : o.stored ? "保存の値 無し／" : "";
    L.push(`    ${SCOPE_JA[sc]}: ${st}今の判定で数え直し ${fc(B[sc].now)}／揃え1（押さずに手打ちの一致を外れ）${fc(B[sc].align1)}／揃え2（＋押した側も外れ・aix_same だけ一致）${fc(B[sc].align2)}・テストの会話 ${vb.scopes[sc].tests}番`);
  }
  L.push(`    AI は AIX で一致の番（竹内さん／全体）: ブレインと同じ AIX を押した ${vb.scopes.takeuchi.kinds.kept}／${vb.scopes.all.kinds.kept}・押さずに手打ち ${vb.scopes.takeuchi.kinds.text}／${vb.scopes.all.kinds.text}・押した側 ${vb.scopes.takeuchi.kinds.press}／${vb.scopes.all.kinds.press}・名簿に無い理由（一致のまま）${vb.scopes.takeuchi.kinds.other}／${vb.scopes.all.kinds.other}`);
  L.push(`      理由（竹内さん）: ${reasonsOf("takeuchi")}`);
  L.push(`      理由（全体）: ${reasonsOf("all")}`);
  if (o.stored) L.push(`    保存の日ごとの reply_match と今の数え直しで番の数が違う日: 竹内さん ${dayDiff("takeuchi")}日・全体 ${dayDiff("all")}日（判定の付け直し・窓の閉じ）`);
  const listA = (sc: C932Scope) => { const xs = flipsA.filter((x) => sc === "all" || x.tk); L.push(`  【${sc === "takeuchi" ? "3" : "4"}】(A) KINDS と SAME_TEXT が答えを変える${SCOPE_JA[sc]}の番 ${xs.length}（${byOf(xs)}）`); for (const x of xs.slice(0, cap)) L.push(`    #${x.id} ${x.conv} ${x.scene} ${x.by} 本番=${x.prod} 2本 off=${x.without}`); if (xs.length > cap) L.push(`    …ほか ${xs.length - cap}（JSON に全部）`); };
  const listB = (sc: C932Scope) => { const xs = vb.flips.filter((x) => sc === "all" || x.tk); L.push(`  【${sc === "takeuchi" ? "3" : "4"}】(B) 揃え1・揃え2 で外れに変わる${SCOPE_JA[sc]}の番 ${xs.length}（${KIND_JA.text} ${xs.filter((x) => x.kind === "text").length}・押した側 ${xs.filter((x) => x.kind === "press").length}）`); for (const x of xs.slice(0, cap)) L.push(`    #${x.id} ${x.conv} ${x.scene} ${x.kind === "text" ? "揃え1" : "揃え2"} ${x.reason} ${x.day}${x.test ? " テストの会話" : ""}`); if (xs.length > cap) L.push(`    …ほか ${xs.length - cap}（JSON に全部）`); };
  listA("takeuchi"); listB("takeuchi"); listA("all"); listB("all");
  const slim = (t: ColTally) => ({ judgeMatch: t.judgeMatch, scope: t.scope, judgeRate: t.judgeRate, replyMatch: t.replyMatch, replyTurns: t.replyTurns, replyRate: t.replyRate });
  const json = {
    from: fromDay, to: o.mainDay, columns: cols.map((c) => ({ key: c.key, label: c.label, on: c.on })),
    A: Object.fromEntries((["takeuchi", "all"] as const).map((sc) => [sc, Object.fromEntries(C932_MAIN.map((k) => [k, slim(A[sc][k])]))])),
    flipsA, B, kinds: { takeuchi: vb.scopes.takeuchi.kinds, all: vb.scopes.all.kinds }, reasons: { takeuchi: vb.scopes.takeuchi.reasons, all: vb.scopes.all.reasons },
    tests: { takeuchi: vb.scopes.takeuchi.tests, all: vb.scopes.all.tests }, flipsB: vb.flips, stored: o.stored ?? null, dayDiff: o.stored ? { takeuchi: dayDiff("takeuchi"), all: dayDiff("all") } : null,
  };
  return { lines: L, json };
}

/** 古い数え方→その列の移り（多い順） */
export function transitions(oldCats: ReadonlyArray<Cat>, cats: ReadonlyArray<Cat>, ids: ReadonlyArray<number>, cap = 12): Array<{ from: string; to: string; n: number; ids: number[] }> {
  const m = new Map<string, { from: string; to: string; n: number; ids: number[] }>();
  for (let i = 0; i < cats.length; i++) {
    const from = catKey(oldCats[i]), to = catKey(cats[i]);
    if (from === to) continue;
    const k = `${from}→${to}`;
    const x = m.get(k) ?? { from, to, n: 0, ids: [] };
    x.n++; if (x.ids.length < cap) x.ids.push(ids[i]);
    m.set(k, x);
  }
  return [...m.values()].sort((a, b) => b.n - a.n || a.from.localeCompare(b.from));
}
