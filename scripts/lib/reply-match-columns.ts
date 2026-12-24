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
