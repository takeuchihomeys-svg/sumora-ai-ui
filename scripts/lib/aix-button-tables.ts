// scripts/lib/aix-button-tables.ts — 台帳 #688 a: 竹内さんの全部の記録から、AIX のボタンごとの7つの表と「返信か AIX か」の道の境目の表を作り直し、
//   辞書・一覧に書いてある事（前提・場面・境目・ピッカー）が表と食い違ったら止める点検（純関数・LLM 0・DB 0・本文なし・会話は頭8字）
//
// 2026-12-25 作業員W1:
//   頼み（統括役 12/25 19:2x）「#688 a: 6つの表を毎晩作り直す台本と、辞書の前提が表と食い違ったら止まる試験を作ってよい（昼は LLM 0・DB 0）。辞書の3つのスイッチは off のまま」
//     （19:31）「返信か AIX かの境目の表: 駅×場面×分かれ道ごとに、竹内さんの道（返信／AIX）の割合と、返信の時の型の上位・AIX の時のボタンの上位」
//              「返す時刻（#1731 C の 30分未満／2時間未満／2時間以上）でも分ける」「ボタンごとの6つの表に7つ目として『どの場面でどのピッカーを選ぶか』…9/27 より前は『記録なし』と分ける」
//              「辞書の前提が表と食い違ったら止まる試験（前に OK した物）に、道の境目とピッカーの食い違いも入れる」
//   竹内さん 12/25 19時台「返信か AIX の判断のところってところもちゃんと分かっとかなあかんし。AIX やったらピッカーのところもちゃんと分からなあかん」
//   理解の書面:
//   ① 形＝数える（順に行う手ではない）＋点検は分かれ道（食い違いあり→止まる／無し→通る）。道の境目の表は木（駅:場面 → 駅:場面:分かれ道）を返す時刻の3つの箱で割る
//   ② 前提: 入口＝W2 の全部の記録（turns.jsonl・turn-outcomes.jsonl・範囲の中＝竹内さん本人の番）と #1736 の turn-pickers.jsonl（無ければ 7つ目は「つないでいない」）。
//      例外: 場面・分かれ道の無い番は「-」（場面の点検に使わない＝ブレインも場面なしなら全部のボタンを見る）／aix:unknown はボタンの表に入れない／
//      9/27 より前のピッカーの空は「記録なし」（外れにしない）／押した番が MIN_BUTTON_N より少ないボタンは表に出すが点検しない（1〜2番の揺れで止めない）
//   ③ 入れ物: 辞書の前提（AIX_DICTIONARY.premise）は文だけで、場面・境目を構造で持たない→点検は構造のある物と照らす:
//      一覧の場面（AIX_CATALOG.scenes＝ブレインの一覧の塊が場面でピッカーの細目を絞る）・書いてある隣（aix-dict-card の aixDictCard().neighbors＝線・境目の行・設計知見の境目・向こう側の線）・
//      前提の有無（aixDictCard().premise）・ブレインに実際に渡る一覧の塊（catalogBlockForBrain）。辞書・一覧の文はここで直さない（直しは数を添えて AI提案タブ）
//   ④ 言い直し: 竹内さんがどの状況で返信を選び、どの状況でどのボタン・ピッカーを選ぶかを全部の記録から毎晩数え直し、辞書・一覧に書いてある事がそれとずれたら止める
//      ＝手で書いた辞書が竹内さんの手から離れないよう仕組みで見張る。表は候補を絞る物で、決め打ちの規則は作らない（竹内さん 12/25 8時 99ffcdbf・629fc188）
//   線（しきい）はどれもこの頭の定数（理由つき）。返す時刻の箱は #1731 C と同じ物（work-aix-timing の delayBucketOf）を使う＝2か所で別の箱にしない
import { DELAY_BUCKETS, delayBucketOf, type NearAct } from "./work-aix-timing";
import { AIX_CATALOG, catalogBlockForBrain } from "../../app/lib/aix-catalog";
import { aixDictCard } from "../../app/lib/aix-dict-card";
import { REPLY_SCENE_JA, type ReplyScene } from "../../app/lib/reply-scene";

export const TABLES_VERSION = 1;
/** 点検する最少の番（ボタンのその番で押した数）。少ない物は表に出すが点検しない＝1〜2番の揺れで止めない */
export const MIN_BUTTON_N = 10;
/** 場面・ピッカーの食い違い: そのボタン（ピッカー）の押した番のうち、その場面が SCENE_SHARE_MIN 以上かつ SCENE_CELL_MIN 番以上の時だけ（少しの押し間違いで止めない） */
export const SCENE_SHARE_MIN = 0.15;
export const SCENE_CELL_MIN = 5;
/** 道の境目の表に出す枠の最少の番 */
export const ROUTE_MIN_N = 10;
/** 道の境目: 駅:場面 の番が BOUNDARY_MIN_N 以上で、AIX の割合が BOUNDARY_LO〜BOUNDARY_HI（竹内さんがどちらの道も選ぶ所） */
export const BOUNDARY_MIN_N = 20;
export const BOUNDARY_LO = 0.3;
export const BOUNDARY_HI = 0.7;
/** 境目の相手: 枠の上位の返信の型・ボタン・隣のボタンが、それぞれ枠の PARTNER_SHARE_MIN 以上 */
export const PARTNER_SHARE_MIN = 0.2;
/** 返す時刻で道が変わる: 30分未満と2時間以上の AIX の割合の差が TIME_SPLIT_MIN 以上（どちらの箱も TIME_CELL_MIN 番以上） */
export const TIME_SPLIT_MIN = 0.3;
export const TIME_CELL_MIN = 8;
/** 一覧に無いピッカーの値: UNKNOWN_PICKER_MIN 番以上で止める */
export const UNKNOWN_PICKER_MIN = 5;
/** 辞書・境目の札で「返信」を表す隣の名（aix-dict-card の REPLY と同じ字） */
export const REPLY_NEIGHBOR = "返信";
/** 押した後を見る幅（時間） */
const WITHIN_H = 72;

export type FrTurn = {
  conv: string; n: number; at: string; scope?: string | null; act?: string | null;
  station?: string | null; scene?: string | null; signal?: readonly string[] | string | null; branch?: string | null; quietH?: number | null;
};
export type FrOut = {
  conv: string; n: number; reply24?: boolean | null; viewing14?: boolean | null; apply30?: boolean | null; stop7?: boolean | null;
  noise?: readonly string[] | null; near72?: { next?: NearAct[] | null; prev?: NearAct[] | null } | null;
};
/** #1736 turn-pickers.jsonl の1行（W2 scripts/lib/turn-pickers.ts の TurnPick と同じ欄） */
export type FrPick = { conv: string; n: number; at: string; act?: string | null; status: string; key: string | null };
export type Count = { k: string; n: number };
export type Rate = { yes: number; n: number };

const keyOf = (t: { conv: string; n: number }) => `${t.conv}#${t.n}`;
const dash = (s: string | null | undefined): string => (s !== null && s !== undefined && String(s).trim()) || "-";
export const signalOf = (s: FrTurn["signal"]): string => (Array.isArray(s) ? (s.length ? s.join("+") : "-") : dash(s as string | null | undefined));
export const cellOf = (t: FrTurn): string => `${dash(t.station)}:${dash(t.scene)}`;
export const cell3Of = (t: FrTurn): string | null => (t.branch ? `${cellOf(t)}:${t.branch}` : null);
const inc = (m: Map<string, number>, k: string, by = 1) => m.set(k, (m.get(k) ?? 0) + by);
export function topOf(m: ReadonlyMap<string, number>, k = 3): Count[] {
  return [...m.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).slice(0, k).map(([x, n]) => ({ k: x, n }));
}
const rateOf = (xs: readonly FrOut[], f: "reply24" | "viewing14" | "apply30" | "stop7"): Rate => {
  const ys = xs.filter((o) => o[f] !== null && o[f] !== undefined);
  return { yes: ys.filter((o) => o[f] === true).length, n: ys.length };
};
const isAix = (a: string) => a.startsWith("aix:") && a !== "aix:unknown";
/** 72時間の中の最初の AIX の種類（"unknown" もそのまま返す・無ければ null）。#1731 C の timingOf（work-aix-timing）と同じ読み＝返信が先→その AIX（later）の数えが揃う。
 *  返信の番の「2段の行き先」・押した後の次の AIX に使う */
export function firstAixAfter(o: FrOut | undefined, withinH = WITHIN_H): string | null {
  const n = (o?.near72?.next ?? []).filter((x) => !!x && typeof x.h === "number" && x.h > 0 && x.h <= withinH && String(x.act ?? "").startsWith("aix:")).sort((a, b) => (a.h as number) - (b.h as number))[0];
  return n ? String(n.act).slice(4) : null;
}
const prevAct = (o: FrOut | undefined, withinH = WITHIN_H): string => {
  const p = (o?.near72?.prev ?? []).filter((x) => !!x && typeof x.h === "number" && x.h > 0 && x.h <= withinH).sort((a, b) => (a.h as number) - (b.h as number))[0];
  return p ? String(p.act ?? "-") : "72時間の前の手なし";
};
const jst = (s: string) => { const ms = Date.parse(s); return Number.isFinite(ms) ? new Date(ms + 9 * 3_600_000).toISOString().slice(0, 16).replace("T", " ") : "-"; };

export type PickerTable = {
  /** つないだ番（会話＋番＋時刻が同じ）・つながらない番 */
  joined: number; unjoined: number;
  /** 状態の数（recorded／no_picker／none_before＝記録なし（9/27 より前）／empty／unknown_value ほか） */
  status: Count[];
  /** 記録なし（9/27 より前）の番 */
  noRecord: number;
  /** ボタン＋ピッカーの鍵の上位（分かった番だけ） */
  keys: Count[];
  /** 場面ごとのピッカーの上位（分かった番だけ） */
  byScene: Array<{ scene: string; n: number; top: Count[] }>;
  /** 鍵 → 場面 → 番（点検用・全部） */
  keyScene: Record<string, Record<string, number>>;
};
export type ButtonTable = {
  button: string;
  /** その番で押した番 */
  n: number;
  /** ① 使う時（駅・場面・合図・分かれ道の上位）。sceneAll は場面の全部（点検用） */
  use: { station: Count[]; scene: Count[]; signal: Count[]; branch: Count[]; sceneAll: Count[] };
  /** ② 前提（記録）: 72時間の前の直前の手・その番で押した／返信が先→72時間で押した（返す時刻の3つの箱ごと・返信が先は返信の番の時刻） */
  premise: { prev72: Count[]; inTurn: number; replyFirst: number; replyFirstTop: Count[]; byTime: Array<{ bucket: string; inTurn: number; replyFirst: number }> };
  /** ③ 隣との境目: 押した番の多い枠（駅:場面）2つの、ほかの手の上位と一番多いほかのボタン */
  neighbors: Array<{ cell: string; total: number; others: Count[]; topAix: Count | null }>;
  /** ④ 押した後（72時間の次の AIX・24時間で返事・14日で内覧・30日で申込・7日止まる） */
  after: { nextAix: Count[]; noNext: number; reply24: Rate; viewing14: Rate; apply30: Rate; stop7: Rate };
  /** ⑤ 手本（一番多い枠の新しい2番・会話の頭8字＋番＋JST） */
  examples: string[];
  /** ⑥ 竹内さんならどれ（多い枠2つでのこのボタンの割合） */
  pick: Array<{ cell: string; v: number; total: number }>;
  /** ⑦ ピッカー（#1736 をつないだ時だけ・無ければ null） */
  pickers: PickerTable | null;
};
export type RouteCell = {
  cell: string; level: 2 | 3; n: number;
  /** AIX の道の番・そのうち返信と AIX の組（noise pair＝同じ番に返信も送った） */
  aix: number; pair: number;
  replyTop: Count[]; aixTop: Count[];
  /** 返信の番の後72時間の最初の AIX（2段の行き先）・返信の番の数 */
  afterReplyAix: Count[];
  byTime: Array<{ bucket: string; n: number; aix: number }>;
  /** 竹内さんがどちらの道も選ぶ枠（BOUNDARY_MIN_N 以上・AIX の割合が BOUNDARY_LO〜HI） */
  boundary: boolean;
  /** 30分未満の AIX の割合 − 2時間以上の AIX の割合（どちらかの箱が TIME_CELL_MIN 未満なら null） */
  timeSplit: number | null;
};

export type Built = { turns: number; aixTurns: number; replyTurns: number; buttons: ButtonTable[]; route: RouteCell[]; picks: { file: boolean; joined: number; unjoined: number } };

/**
 * 表を作る（純関数）。turns は範囲の中の番だけ使う（scope が "in" の番）。picks は #1736 の行（無ければ null＝7つ目は作らない）
 */
export function buildTables(turnsAll: ReadonlyArray<FrTurn>, outsAll: ReadonlyArray<FrOut>, picksAll: ReadonlyArray<FrPick> | null): Built {
  const turns = turnsAll.filter((t) => t.scope === "in" && typeof t.act === "string" && t.act);
  const outs = new Map(outsAll.map((o) => [keyOf(o), o] as const));
  const picks = picksAll ? new Map(picksAll.map((p) => [keyOf(p), p] as const)) : null;
  const act = (t: FrTurn) => String(t.act);
  // 枠（駅:場面）ごとの手の数（③⑥）
  const cells = new Map<string, Map<string, number>>();
  for (const t of turns) { const c = cellOf(t); if (!cells.has(c)) cells.set(c, new Map()); inc(cells.get(c)!, act(t)); }
  const total = (m: ReadonlyMap<string, number>) => [...m.values()].reduce((s, v) => s + v, 0);
  // 返信が先→72時間で押した（②）: 返信の番ごとに最初の AIX
  const replyFirstBy = new Map<string, FrTurn[]>();
  for (const t of turns) {
    if (!act(t).startsWith("reply:")) continue;
    const o = outs.get(keyOf(t));
    const k = firstAixAfter(o);
    if (!k) continue; // "unknown" はボタンの表に入らない（keys は isAix で外す）＝ここで数えても使われない
    if (!replyFirstBy.has(k)) replyFirstBy.set(k, []);
    replyFirstBy.get(k)!.push(t);
  }
  const keys = [...new Set(turns.filter((t) => isAix(act(t))).map((t) => act(t).slice(4)))];
  const countBy = new Map(keys.map((k) => [k, turns.filter((t) => act(t) === `aix:${k}`).length] as const));
  keys.sort((a, b) => (countBy.get(b)! - countBy.get(a)!) || (a < b ? -1 : 1));
  let joinedAll = 0, unjoinedAll = 0;
  const buttons: ButtonTable[] = keys.map((k) => {
    const A = turns.filter((t) => act(t) === `aix:${k}`);
    const B = replyFirstBy.get(k) ?? [];
    const st = new Map<string, number>(), sc = new Map<string, number>(), sg = new Map<string, number>(), br = new Map<string, number>(), prev = new Map<string, number>(), nx = new Map<string, number>(), cl = new Map<string, number>(), bRep = new Map<string, number>();
    let none = 0;
    const tIn = new Map<string, number>(), tRf = new Map<string, number>();
    for (const t of A) {
      inc(st, dash(t.station)); inc(sc, dash(t.scene)); inc(sg, signalOf(t.signal)); if (t.branch) inc(br, t.branch); inc(cl, cellOf(t));
      const o = outs.get(keyOf(t));
      inc(prev, prevAct(o));
      const n = firstAixAfter(o); if (n) inc(nx, n); else none++;
      inc(tIn, delayBucketOf(t.quietH));
    }
    for (const t of B) { inc(bRep, act(t)); inc(tRf, delayBucketOf(t.quietH)); }
    const ao = A.map((t) => outs.get(keyOf(t))).filter((o): o is FrOut => !!o);
    const cellTop = topOf(cl, 2);
    const neighbors = cellTop.map(({ k: c }) => {
      const m = cells.get(c)!;
      const others = new Map([...m.entries()].filter(([a]) => a !== `aix:${k}`));
      const aixOthers = new Map([...others.entries()].filter(([a]) => isAix(a)));
      const ta = topOf(aixOthers, 1)[0] ?? null;
      return { cell: c, total: total(m), others: topOf(others, 3), topAix: ta ? { k: ta.k.slice(4), n: ta.n } : null };
    });
    const examples = cellTop.length ? A.filter((t) => cellOf(t) === cellTop[0].k).sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).slice(-2).map((t) => `${String(t.conv).slice(0, 8)}#${t.n}（${jst(t.at)}）`) : [];
    const pick = cellTop.map(({ k: c, n: v }) => ({ cell: c, v, total: total(cells.get(c)!) }));
    let pickers: PickerTable | null = null;
    if (picks) {
      const stM = new Map<string, number>(), keyM = new Map<string, number>(), sceneKey = new Map<string, Map<string, number>>(), keyScene: Record<string, Record<string, number>> = {};
      let joined = 0, unjoined = 0, noRecord = 0;
      for (const t of A) {
        const p = picks.get(keyOf(t));
        if (!p || p.at !== t.at || String(p.act ?? "") !== act(t)) { unjoined++; continue; }
        joined++;
        inc(stM, p.status);
        if (p.status === "none_before") noRecord++;
        if (!p.key) continue;
        inc(keyM, p.key);
        const s = dash(t.scene);
        if (!sceneKey.has(s)) sceneKey.set(s, new Map());
        inc(sceneKey.get(s)!, p.key);
        (keyScene[p.key] ??= {})[s] = (keyScene[p.key][s] ?? 0) + 1;
      }
      joinedAll += joined; unjoinedAll += unjoined;
      const byScene = [...sceneKey.entries()].map(([scene, m]) => ({ scene, n: total(m), top: topOf(m, 3) })).sort((a, b) => b.n - a.n || (a.scene < b.scene ? -1 : 1));
      pickers = { joined, unjoined, status: topOf(stM, 20), noRecord, keys: topOf(keyM, 6), byScene, keyScene };
    }
    return {
      button: k, n: A.length,
      use: { station: topOf(st), scene: topOf(sc), signal: topOf(sg), branch: topOf(br), sceneAll: topOf(sc, 99) },
      premise: { prev72: topOf(prev), inTurn: A.length, replyFirst: B.length, replyFirstTop: topOf(bRep, 2), byTime: DELAY_BUCKETS.map((b) => ({ bucket: b, inTurn: tIn.get(b) ?? 0, replyFirst: tRf.get(b) ?? 0 })) },
      neighbors,
      after: { nextAix: topOf(nx), noNext: none, reply24: rateOf(ao, "reply24"), viewing14: rateOf(ao, "viewing14"), apply30: rateOf(ao, "apply30"), stop7: rateOf(ao, "stop7") },
      examples, pick, pickers,
    };
  });
  return {
    turns: turns.length,
    aixTurns: turns.filter((t) => act(t).startsWith("aix:")).length,
    replyTurns: turns.filter((t) => act(t).startsWith("reply:")).length,
    buttons, route: buildRoute(turns, outs),
    picks: { file: !!picks, joined: joinedAll, unjoined: unjoinedAll },
  };
}

/** 道の境目の表（駅:場面 と 駅:場面:分かれ道・ROUTE_MIN_N 以上・番の多い順） */
export function buildRoute(turns: ReadonlyArray<FrTurn>, outs: ReadonlyMap<string, FrOut>): RouteCell[] {
  type Acc = { level: 2 | 3; ts: FrTurn[] };
  const acc = new Map<string, Acc>();
  for (const t of turns) {
    const a = String(t.act ?? "");
    if (!a.startsWith("aix:") && !a.startsWith("reply:")) continue;
    for (const [c, level] of [[cellOf(t), 2], [cell3Of(t), 3]] as const) {
      if (!c) continue;
      if (!acc.has(c)) acc.set(c, { level, ts: [] });
      acc.get(c)!.ts.push(t);
    }
  }
  const out: RouteCell[] = [];
  for (const [cell, { level, ts }] of acc) {
    if (ts.length < ROUTE_MIN_N) continue;
    const rep = new Map<string, number>(), ax = new Map<string, number>(), after = new Map<string, number>(), tn = new Map<string, number>(), ta = new Map<string, number>();
    let aix = 0, pair = 0;
    for (const t of ts) {
      const a = String(t.act);
      const b = delayBucketOf(t.quietH);
      inc(tn, b);
      if (a.startsWith("aix:")) {
        aix++; inc(ax, a.slice(4)); inc(ta, b);
        if ((outs.get(keyOf(t))?.noise ?? []).includes("pair")) pair++;
      } else {
        inc(rep, a.slice(6));
        const k = firstAixAfter(outs.get(keyOf(t)));
        if (k) inc(after, k);
      }
    }
    const byTime = DELAY_BUCKETS.map((b) => ({ bucket: b, n: tn.get(b) ?? 0, aix: ta.get(b) ?? 0 }));
    const share = aix / ts.length;
    const q = byTime[0], s = byTime[byTime.length - 1];
    const timeSplit = q.n >= TIME_CELL_MIN && s.n >= TIME_CELL_MIN ? Math.round((q.aix / q.n - s.aix / s.n) * 100) / 100 : null;
    out.push({
      cell, level, n: ts.length, aix, pair,
      replyTop: topOf(rep, 3), aixTop: topOf(ax, 3), afterReplyAix: topOf(after, 2), byTime,
      boundary: ts.length >= BOUNDARY_MIN_N && share >= BOUNDARY_LO && share <= BOUNDARY_HI,
      timeSplit,
    });
  }
  return out.sort((a, b) => b.n - a.n || a.level - b.level || (a.cell < b.cell ? -1 : 1));
}

// ─── 点検（辞書・一覧に書いてある事と表の食い違い） ─────────────────────────────

export type ConflictKind =
  | "premise_missing" | "scene_missing" | "reply_boundary_missing" | "neighbor_missing" | "picker_scene_missing" | "picker_unknown"
  | "line_not_shown" | "picker_not_selectable" | "time_split";
/** 止まる物（stop）と知らせるだけの物。知らせるだけ＝書いてあるのに届かない（スイッチは統括役）・返す時刻の差（#1731 C の記録） */
export const CONFLICT_NOTE: Readonly<Record<ConflictKind, { stop: boolean; label: string }>> = {
  premise_missing: { stop: true, label: "押した番の多いボタンの前提が辞書に無い" },
  scene_missing: { stop: true, label: "竹内さんが押す場面が一覧の場面に無い（ブレインには場面の外の1行だけ・ピッカーの細目が出ない）" },
  reply_boundary_missing: { stop: true, label: "道の境目（返信⇄このボタン）が辞書・一覧に書いていない" },
  neighbor_missing: { stop: true, label: "隣のボタンとの境目が辞書・一覧に書いていない" },
  picker_scene_missing: { stop: true, label: "竹内さんがそのピッカーを選ぶ場面が一覧の場面に無い" },
  picker_unknown: { stop: true, label: "竹内さんが選んだピッカーの値が一覧に無い" },
  line_not_shown: { stop: false, label: "書いてある線がブレインの一覧の塊に出ない（知らせるだけ・スイッチと塊の形は統括役）" },
  picker_not_selectable: { stop: false, label: "ブレインが選べないピッカーを竹内さんが押す（知らせるだけ）" },
  time_split: { stop: false, label: "返す時刻で道が変わる枠（知らせるだけ・#1731 C）" },
};
export type Conflict = { kind: ConflictKind; stop: boolean; button: string; where: string; nums: string };
/** 書いてある物を引く口（本物は defaultConflictRefs・試験は作り物を渡す） */
export type ConflictRefs = {
  /** 書いてある札（aixDictCard）: 前提・隣（"返信" を含む）・線。一覧に無いボタンは null */
  cardOf: (button: string) => { premise: string; neighbors: readonly string[]; lines: string } | null;
  /** 一覧の行（鍵・ボタン・場面・ブレインが選べるか） */
  catalog: ReadonlyArray<{ key: string; aixType: string; scenes: readonly string[]; brainSelectable: boolean }>;
  /** ブレインに実際に渡る一覧の塊（場面ごと）。無ければ線の点検をしない */
  brainBlock?: (scene: string) => string;
  /** 塊を引く場面の全部（一覧の場面が空＝どの場面でも出るボタンの線を引く時） */
  allScenes?: readonly string[];
};
const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : "-");

/** 点検（純関数）。止まる物を先に、同じ種類の中は数の多い順 */
export function tableConflicts(b: Built, refs: ConflictRefs): Conflict[] {
  const out: Array<Conflict & { w: number }> = [];
  const add = (kind: ConflictKind, button: string, where: string, nums: string, w: number) => out.push({ kind, stop: CONFLICT_NOTE[kind].stop, button, where, nums, w });
  const entriesOf = (t: string) => refs.catalog.filter((e) => e.aixType === t);
  const sceneSetOf = (t: string): Set<string> | null => {
    const es = entriesOf(t);
    if (!es.length || es.some((e) => !e.scenes.length)) return null; // 一覧に無い／どの場面でも出る
    return new Set(es.flatMap((e) => [...e.scenes]));
  };
  const written = (a: string, bb: string) => {
    const ca = refs.cardOf(a), cb = bb === REPLY_NEIGHBOR ? null : refs.cardOf(bb);
    return !!ca?.neighbors.includes(bb) || !!cb?.neighbors.includes(a);
  };
  const pairSeen = new Set<string>(); // 隣の組は1回だけ（押した番の多いボタンの側で出す＝ボタンは多い順）
  for (const t of b.buttons) {
    if (t.n < MIN_BUTTON_N) continue;
    const card = refs.cardOf(t.button);
    if (!card || !card.premise.trim()) add("premise_missing", t.button, card ? "辞書" : "一覧に無いボタン", `その番で押した ${t.n}番`, t.n);
    const ss = sceneSetOf(t.button);
    if (ss) for (const { k: s, n } of t.use.sceneAll) {
      if (s === "-" || n < SCENE_CELL_MIN || n / t.n < SCENE_SHARE_MIN || ss.has(s)) continue;
      add("scene_missing", t.button, `場面 ${s}`, `${n}/${t.n}（${pct(n, t.n)}）・一覧の場面 ${[...ss].join(",")}`, n);
    }
    for (const nb of t.neighbors) {
      const y = nb.topAix;
      if (!y || y.n < SCENE_CELL_MIN || y.n / nb.total < PARTNER_SHARE_MIN || written(t.button, y.k)) continue;
      const pk = [t.button, y.k].sort().join("|");
      if (pairSeen.has(pk)) continue;
      pairSeen.add(pk);
      add("neighbor_missing", t.button, `${nb.cell}（${nb.total}番）⇄ ${y.k}`, `${t.button} ${t.pick.find((p) => p.cell === nb.cell)?.v ?? 0}・${y.k} ${y.n}（${pct(y.n, nb.total)}）`, y.n);
    }
    if (card?.lines.trim() && refs.brainBlock) {
      const frag = Array.from(card.lines.replace(/\s+/g, " ").trim()).slice(0, 18).join("");
      const scenes = ss ? [...ss] : [...(refs.allScenes ?? [])];
      if (scenes.length && !scenes.some((s) => refs.brainBlock!(s).includes(frag))) add("line_not_shown", t.button, `場面 ${scenes.join(",")}`, `線「${frag}…」`, t.n);
    }
    if (t.pickers) {
      const unk = t.pickers.status.find((s) => s.k === "unknown_value")?.n ?? 0;
      if (unk >= UNKNOWN_PICKER_MIN) add("picker_unknown", t.button, "ピッカー", `記録の値が一覧に無い ${unk}/${t.pickers.joined}番`, unk);
      for (const [key, by] of Object.entries(t.pickers.keyScene)) {
        const nK = Object.values(by).reduce((s, v) => s + v, 0);
        const e = refs.catalog.find((x) => x.key === key);
        if (!e) continue;
        if (!e.brainSelectable && nK >= SCENE_CELL_MIN) add("picker_not_selectable", t.button, key, `${nK}番`, nK);
        if (!e.scenes.length) continue;
        for (const [s, c] of Object.entries(by)) {
          if (s === "-" || c < SCENE_CELL_MIN || c / nK < SCENE_SHARE_MIN || e.scenes.includes(s)) continue;
          add("picker_scene_missing", t.button, `${key} の場面 ${s}`, `${c}/${nK}（${pct(c, nK)}）・一覧の場面 ${e.scenes.join(",")}`, c);
        }
      }
    }
  }
  // 道の境目（返信⇄ボタン）: 境目の枠の上位のボタンと上位の返信の型がどちらも枠の PARTNER_SHARE_MIN 以上・ボタンごとに一番大きい枠だけ
  const seen = new Set<string>();
  for (const c of b.route) {
    if (!c.boundary) continue;
    const x = c.aixTop[0], r = c.replyTop[0];
    if (!x || !r || x.n / c.n < PARTNER_SHARE_MIN || r.n / c.n < PARTNER_SHARE_MIN) continue;
    if (seen.has(x.k)) continue;
    const bt = b.buttons.find((t) => t.button === x.k);
    if (!bt || bt.n < MIN_BUTTON_N) continue;
    seen.add(x.k);
    if (written(x.k, REPLY_NEIGHBOR)) continue;
    add("reply_boundary_missing", x.k, `${c.cell}（${c.n}番）`, `AIX ${c.aix}（${pct(c.aix, c.n)}）・${x.k} ${x.n}・返信 ${r.k} ${r.n}`, c.n);
  }
  for (const c of b.route) {
    if (c.level !== 2 || c.timeSplit === null || Math.abs(c.timeSplit) < TIME_SPLIT_MIN) continue;
    const q = c.byTime[0], s = c.byTime[c.byTime.length - 1];
    add("time_split", c.aixTop[0]?.k ?? "-", `${c.cell}（${c.n}番）`, `AIX の割合 ${q.bucket} ${q.aix}/${q.n}（${pct(q.aix, q.n)}）・${s.bucket} ${s.aix}/${s.n}（${pct(s.aix, s.n)}）`, c.n);
  }
  const order = Object.keys(CONFLICT_NOTE) as ConflictKind[];
  return out.sort((a, b2) => Number(b2.stop) - Number(a.stop) || order.indexOf(a.kind) - order.indexOf(b2.kind) || b2.w - a.w || (a.where < b2.where ? -1 : 1)).map(({ w: _w, ...c }) => c);
}

/** 朝の1行（止まる数・種類ごと・知らせるだけの数） */
export function conflictLine(cs: readonly Conflict[]): string {
  const stop = cs.filter((c) => c.stop), note = cs.filter((c) => !c.stop);
  const by = (xs: readonly Conflict[]) => { const m = new Map<string, number>(); for (const c of xs) inc(m, c.kind); return [...m.entries()].map(([k, n]) => `${k} ${n}`).join("・"); };
  return `${stop.length ? "🔴" : "🟢"} 辞書・一覧と竹内さんの記録の食い違い: 止まる ${stop.length}${stop.length ? `（${by(stop)}）` : ""}・知らせるだけ ${note.length}${note.length ? `（${by(note)}）` : ""}`;
}

const cs = (xs: readonly Count[], tot?: number) => xs.map((x) => `${x.k} ${x.n}${tot ? `（${pct(x.n, tot)}）` : ""}`).join("・") || "-";
const rt = (r: Rate) => (r.n ? pct(r.yes, r.n) : "-");

/** 表の文（数・鍵・会話の頭8字と番の時刻だけ・本文なし）。labels はボタン名（画面の名）・premise は辞書の前提（こちらのコードの文） */
export function tablesLines(b: Built, cs0: readonly Conflict[], o: { labels?: Readonly<Record<string, string>>; premiseOf?: (k: string) => string | null; routeCap?: number } = {}): string[] {
  const L: string[] = [];
  L.push(`全部の記録（範囲の中）${b.turns}番（返信 ${b.replyTurns}・AIX ${b.aixTurns}）・ピッカー ${b.picks.file ? `つないだ ${b.picks.joined}番・つながらない ${b.picks.unjoined}番` : "つないでいない（#1736 の turn-pickers.jsonl が無い）"}`);
  L.push(conflictLine(cs0));
  for (const c of cs0) L.push(`  ${c.stop ? "🔴" : "⚠"} ${c.kind} ${c.button}: ${c.where}｜${c.nums}`);
  L.push("", `■ 道の境目（駅:場面[:分かれ道]・竹内さんの道・${ROUTE_MIN_N}番以上・〔境目〕＝AIX ${Math.round(BOUNDARY_LO * 100)}〜${Math.round(BOUNDARY_HI * 100)}%・〔時刻〕＝30分未満と2時間以上の差 ${Math.round(TIME_SPLIT_MIN * 100)}点以上）`);
  for (const c of b.route.slice(0, o.routeCap ?? 60)) {
    const tags = `${c.boundary ? "〔境目〕" : ""}${c.timeSplit !== null && Math.abs(c.timeSplit) >= TIME_SPLIT_MIN ? "〔時刻〕" : ""}`;
    L.push(`${c.level === 3 ? "  └" : ""}${c.cell} ${c.n}番 ⇒ AIX ${pct(c.aix, c.n)}（組 ${c.pair}）${tags}｜返信 ${cs(c.replyTop)}｜AIX ${cs(c.aixTop)}｜返信の後72時間の AIX ${cs(c.afterReplyAix)}｜${c.byTime.map((x) => `${x.bucket} ${x.n}番 AIX ${pct(x.aix, x.n)}`).join("・")}`);
  }
  L.push("", "■ ボタンごと（① 使う時 ② 前提 ③ 隣との境目 ④ 押した後 ⑤ 手本 ⑥ 竹内さんならどれ ⑦ ピッカー）");
  for (const t of b.buttons) {
    const lab = o.labels?.[t.button] ?? "?";
    L.push("", `■ ${t.button}（${lab}）その番で押した ${t.n}番${t.n < MIN_BUTTON_N ? `（${MIN_BUTTON_N}番より少ない＝点検しない）` : ""}`);
    L.push(` ① 使う時: 駅 ${cs(t.use.station, t.n)}／場面 ${cs(t.use.scene, t.n)}／合図 ${cs(t.use.signal, t.n)}／分かれ道 ${cs(t.use.branch)}`);
    const pr = o.premiseOf?.(t.button) ?? null;
    L.push(` ② 前提（辞書）: ${pr ?? "辞書に無い"}`);
    const p = t.premise;
    L.push(`    前提（記録）: 72時間の前の直前の手 ${cs(p.prev72, t.n)}／その番で押す ${p.inTurn}・返信が先→72時間で押す ${p.replyFirst}（その番で ${pct(p.inTurn, p.inTurn + p.replyFirst)}・先の返信 ${cs(p.replyFirstTop)}）`);
    L.push(`    返す時刻ごとのその番で: ${p.byTime.map((x) => `${x.bucket} ${pct(x.inTurn, x.inTurn + x.replyFirst)}（${x.inTurn}/${x.inTurn + x.replyFirst}）`).join("・")}`);
    L.push(` ③ 隣との境目: ${t.neighbors.map((nb) => `${nb.cell}（${nb.total}番）の外の手 ${cs(nb.others, nb.total)}`).join("／") || "-"}`);
    const a = t.after;
    L.push(` ④ 押した後: 72時間の次の AIX ${cs(a.nextAix)}・次の AIX なし ${a.noNext}／24時間で返事 ${rt(a.reply24)}・14日で内覧 ${rt(a.viewing14)}・30日で申込 ${rt(a.apply30)}・7日止まる ${rt(a.stop7)}`);
    L.push(` ⑤ 手本: ${t.examples.join("・") || "-"}`);
    L.push(` ⑥ 竹内さんならどれ: ${t.pick.map((x) => `${x.cell} で ${pct(x.v, x.total)}（${x.v}/${x.total}）`).join("／") || "-"}`);
    if (!t.pickers) L.push(" ⑦ ピッカー: つないでいない（#1736 の後）");
    else {
      const pk = t.pickers;
      L.push(` ⑦ ピッカー: つないだ ${pk.joined}番（記録なし＝9/27 より前 ${pk.noRecord}・つながらない ${pk.unjoined}）・状態 ${cs(pk.status)}｜上位 ${cs(pk.keys)}`);
      for (const s of pk.byScene.slice(0, 4)) L.push(`    場面 ${s.scene} ${s.n}番: ${cs(s.top, s.n)}`);
    }
  }
  return L;
}

/**
 * 本物の口（書いてある物＝aixDictCard・一覧＝AIX_CATALOG・ブレインの一覧の塊＝catalogBlockForBrain）。env は本番と同じ物を渡す（既定はこの手元の env）。
 *   塊は場面ごとに1回だけ作る（同じ場面を何度も作らない）
 */
export function defaultConflictRefs(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): ConflictRefs {
  const blocks = new Map<string, string>();
  const allScenes = Object.keys(REPLY_SCENE_JA);
  return {
    cardOf: (k) => { const c = aixDictCard(k); return c ? { premise: c.premise, neighbors: c.neighbors, lines: c.lines } : null; },
    catalog: AIX_CATALOG.map((e) => ({ key: e.key, aixType: e.aixType, scenes: e.scenes as readonly string[], brainSelectable: e.brainSelectable })),
    brainBlock: (s) => { if (!blocks.has(s)) blocks.set(s, catalogBlockForBrain(s as ReplyScene, { env })); return blocks.get(s)!; },
    allScenes,
  };
}
