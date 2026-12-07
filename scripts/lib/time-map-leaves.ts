// scripts/lib/time-map-leaves.ts — 時間の地図の葉と数え方（作業員L 2代目・2026-12-02・統括役の頼み・純関数・LLM なし・DB なし）
//   時間の地図（app/lib/time-map.ts の予定表・#808）を地図の型（土台→細分化→物差し→自動で弱い所→統括につなぐ）にそろえる②細分化と④自動で弱い所。
//   番（お客様の今の通の時点）ごとに、予定表の材料を葉に分ける:
//     入居: 登録の条件で分かる／会話で分かる／分からない
//     入居までの残り: 14日以内（申込の目安を過ぎた）・15〜30日（申込の目安の中）・31〜110日（今から探す）・111日より先（時期を約束）※線は time-map の APPLY_LEAD_DAYS・MOVE_IN_SEARCH_NOW_DAYS
//     約束した連絡: 期限を過ぎた約束がある／期限前の約束がある／無い（数え方は promise-drop-watch の openPromisesWithDue）
//     内覧: この先に内覧の日がある／無い
//     管理会社: 今日は休み（土日祝・年末年始）／営業日
//   弱い所（穴の候補）: 期限を過ぎた約束がある番・申込の目安を過ぎた番・入居が分からない番。
//   どれも「時間の地図が材料として届いていない」番（予定表の1行 TIME_MAP_LINE はまだ配線していない）＝外れの見方の1つ目（材料が届いていない）として数える。
import { APPLY_LEAD_DAYS, MOVE_IN_SEARCH_NOW_DAYS, isBusinessDay, type MoveInInput, type PromiseDue, type ViewingInput } from "../../app/lib/time-map";
import { gapKeyOf, type Gap } from "./gap-types";

export type TimeLeafKind = "move_in" | "remain" | "promise" | "viewing" | "mgmt";
export const TIME_LEAF_JA: Record<string, string> = {
  "move_in.registered": "入居＝登録の条件で分かる", "move_in.conversation": "入居＝会話で分かる", "move_in.unknown": "入居＝分からない",
  "remain.past_apply": `入居まで${APPLY_LEAD_DAYS.to}日以内（申込の目安を過ぎた）`, "remain.apply_window": `入居まで${APPLY_LEAD_DAYS.to + 1}〜${APPLY_LEAD_DAYS.from}日（申込の目安の中）`,
  "remain.search_now": `入居まで${APPLY_LEAD_DAYS.from + 1}〜${MOVE_IN_SEARCH_NOW_DAYS}日（今から探す）`, "remain.later": `入居まで${MOVE_IN_SEARCH_NOW_DAYS + 1}日より先（時期を約束）`, "remain.none": "入居までの残りが出せない",
  "promise.overdue": "期限を過ぎた約束がある", "promise.upcoming": "期限前の約束がある", "promise.none": "約束が無い",
  "viewing.upcoming": "この先に内覧の日がある", "viewing.none": "この先の内覧が無い",
  "mgmt.closed": "今日は管理会社が休み", "mgmt.open": "今日は管理会社の営業日",
};
/** 1番の葉（kind ごとに1つ） */
export function timeLeavesOf(i: { todayYmd: string; moveIn: MoveInInput; promises: readonly Pick<PromiseDue, "overdue">[]; viewings: readonly ViewingInput[] }): Record<TimeLeafKind, string> {
  const mi = i.moveIn;
  const known = mi.kind !== "unknown" && !!mi.startYmd;
  const days = known ? Math.round((Date.parse(`${mi.startYmd}T00:00:00Z`) - Date.parse(`${i.todayYmd}T00:00:00Z`)) / 864e5) : null;
  const remain = days == null ? "none" : days <= APPLY_LEAD_DAYS.to ? "past_apply" : days <= APPLY_LEAD_DAYS.from ? "apply_window" : days <= MOVE_IN_SEARCH_NOW_DAYS ? "search_now" : "later";
  return {
    move_in: `move_in.${known ? (mi.source === "conversation" ? "conversation" : "registered") : "unknown"}`,
    remain: `remain.${remain}`,
    promise: `promise.${i.promises.some((p) => p.overdue) ? "overdue" : i.promises.length ? "upcoming" : "none"}`,
    viewing: `viewing.${i.viewings.some((v) => v.ymd >= i.todayYmd) ? "upcoming" : "none"}`,
    mgmt: `mgmt.${isBusinessDay(i.todayYmd) ? "open" : "closed"}`,
  };
}
export type TimeTurn = { id: string; conv: string; leaves: Record<TimeLeafKind, string> };
export type TimeTally = { turns: number; convs: number; byLeaf: Record<string, number>; weak: Record<TimeWeak, { n: number; ids: string[]; convs: string[] }> };
/** 弱い所（穴の候補）: 期限を過ぎた約束・申込の目安を過ぎた・入居が分からない */
export const TIME_WEAK = { overdue_promise: "期限を過ぎた約束がある番", past_apply: "申込の目安を過ぎた番", move_in_unknown: "入居が分からない番" } as const;
export type TimeWeak = keyof typeof TIME_WEAK;
const weakOf = (l: Record<TimeLeafKind, string>): TimeWeak[] => [
  ...(l.promise === "promise.overdue" ? ["overdue_promise" as const] : []),
  ...(l.remain === "remain.past_apply" ? ["past_apply" as const] : []),
  ...(l.move_in === "move_in.unknown" ? ["move_in_unknown" as const] : []),
];
export function timeTallyOf(turns: readonly TimeTurn[]): TimeTally {
  const byLeaf: Record<string, number> = {};
  const weak = Object.fromEntries(Object.keys(TIME_WEAK).map((k) => [k, { n: 0, ids: [] as string[], convs: [] as string[] }])) as TimeTally["weak"];
  for (const t of turns) {
    for (const v of Object.values(t.leaves)) byLeaf[v] = (byLeaf[v] ?? 0) + 1;
    for (const w of weakOf(t.leaves)) { const x = weak[w]; x.n++; if (x.ids.length < 10) x.ids.push(t.id); const c = t.conv.slice(0, 8); if (x.convs.length < 5 && !x.convs.includes(c)) x.convs.push(c); }
  }
  return { turns: turns.length, convs: new Set(turns.map((t) => t.conv)).size, byLeaf, weak };
}
/** 弱い所を穴に（gap-intake へ・土台 n.chrono・原因＝材料が届いていない）。min 番より少ない物は出さない */
export function timeGapsOf(t: TimeTally, day: string, o: { min?: number } = {}): Gap[] {
  const min = o.min ?? 3;
  return (Object.keys(TIME_WEAK) as TimeWeak[]).filter((w) => t.weak[w].n >= min).map((w) => {
    const g = { source: "found_gap" as const, foundation: "n.chrono", scene: null, station: null, cause: "material" as const, what: `時間の地図: ${TIME_WEAK[w]}`.slice(0, 30), count: t.weak[w].n, convs: t.weak[w].convs, examIds: t.weak[w].ids, firstSeen: day, lastSeen: day };
    return { ...g, key: gapKeyOf(g) };
  });
}
export function timeMorningLine(t: TimeTally): string {
  const pct = (n: number) => (t.turns ? `${Math.round((n / t.turns) * 100)}%` : "-");
  const w = (Object.keys(TIME_WEAK) as TimeWeak[]).map((k) => `${TIME_WEAK[k].replace(/番$/, "")} ${t.weak[k].n}（${pct(t.weak[k].n)}）`);
  return `- 時間の地図（試験の写し ${t.turns}番・${t.convs}会話・予定表の1行は未配線）: ${w.join("・")}`;
}
/** 2026-12-02 統括役の決め（物差しの値だけ quality_daily に書いてよい・relation-link と同じ型）: 弱い所3つの番の数と割合。scope=all・source で試験の写しと分かる */
export function timeQualityRows(t: TimeTally, day: string, source = "audit-time-map:exam") {
  const pct = (n: number) => (t.turns ? Math.round((n / t.turns) * 1000) / 10 : 0);
  return (Object.keys(TIME_WEAK) as TimeWeak[]).flatMap((w) => [
    { day, metric: `time_map:${w}`, scope: "all", value: t.weak[w].n, n: t.turns, detail: { convs: t.convs }, source },
    { day, metric: `time_map:${w}_rate`, scope: "all", value: pct(t.weak[w].n), n: t.turns, source },
  ]);
}
