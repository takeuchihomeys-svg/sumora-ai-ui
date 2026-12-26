// scripts/lib/phrase-hand-edit.ts — 句の型を「竹内さんが下書きを手で直した番の数」で並べる（純関数・DB/LLM なし・数だけ）
//
// 2026-12-26 作業員W1（台帳 #1833・統括役の頼み 23時台「次の型を選ぶ前に、句の型を『竹内さんが下書きを手で直した番の数』で並べ直してください。
//   全部の番と、11〜12月の2つで並べます。一番多い型から直します。開口の食い違い（82番）も、この並べ直しで手の直しが多い時だけ二番目にします」）:
//   ① 形: 番ごとに「句の有無が下書きと送った文で違うか」を見て、句ごと・食い違いの鍵ごとに足すだけ（束ね）。順に行う手でも分かれ道でもない。
//   ② 前提: 下書き＝スタッフに見せた最後の下書き（ai_draft）・送った文＝竹内さんの文。句の有無と直しの大きさ（same／light／heavy／rewrite）は
//      phrase-source の同じ物差し（TurnPhraseReport.has・edit）。手で直した＝light か heavy（下書きを元に直した）。rewrite（Dice 0.4 未満）は書き直しとして別に数える。
//      食い違いの鍵（instruction-conflict の hits）は、その番で下書きの側と竹内さんの側が違う時だけ手の直しに数える（同じ側なら直していない）。
//      直近＝番の月（UTC の YYYY-MM）が recentFrom 以上。例外: 報告が ok でない番・同じ（same）の番は数えない。
//   ③ 入れ物: 句の鍵（PHRASE_IDS と opener）・食い違いの鍵（ASCII）ごとの数だけ。本文は持たない。quality_daily の phrase_hand:*（列は足さない）。
//   ④ 言い直し: 「竹内さんが下書きに手を入れて、その句を足したか外した番を、句ごとに全部と11〜12月で数え、多い順に並べる」。
// テスト: scripts/lib/__tests__/phrase-hand-edit.test.ts
import { PHRASE_IDS, type TurnPhraseReport } from "./phrase-source";
import type { ConflictHit } from "./instruction-conflict";

export type HandTurnIn = { report: TurnPhraseReport; hits?: ReadonlyArray<Pick<ConflictHit, "key" | "draft" | "tk">> | null; at?: unknown };
export type HandStat = {
  /** 手で直した（light・heavy）番 */ hand: number; added: number; removed: number;
  /** 書き直し（rewrite）で句が違った番 */ rewrite: number;
  /** 直近の手で直した番 */ recentHand: number; recentAdded: number; recentRemoved: number; recentRewrite: number;
};
const z = (): HandStat => ({ hand: 0, added: 0, removed: 0, rewrite: 0, recentHand: 0, recentAdded: 0, recentRemoved: 0, recentRewrite: 0 });
/** 食い違いの鍵: 向きは「下書きの側>竹内さんの側」（a・b＝鍵の左右の指示・none＝どちらでもない）で数える（足す・外すの句ではないため） */
export type ConflictHandStat = { n: number; recentN: number; hand: number; recentHand: number; rewrite: number; recentRewrite: number; moves: Record<string, number> };
export type HandAggregate = {
  turns: number; recentTurns: number;
  /** 下書きに手を入れた番（light・heavy）／書き直した番（rewrite）・直近も */
  edited: number; rewritten: number; recentEdited: number; recentRewritten: number;
  phrases: Record<string, HandStat>;
  /** 食い違いの鍵ごと（その番で下書きと竹内さんの側が違う＝手で直した）と、鍵が出た番の数 */
  conflicts: Record<string, ConflictHandStat>;
  problems: Record<string, number>;
};
export const HAND_PHRASE_KEYS: readonly string[] = [...PHRASE_IDS, "opener"];
const KEY_OK = (k: string) => /^[\x21-\x7e]{1,100}$/.test(k);

/** 番の報告を束ねる（数だけ） */
export function aggregateHandEdits(turns: ReadonlyArray<HandTurnIn>, o: { recentFrom: string }): HandAggregate {
  const a: HandAggregate = { turns: 0, recentTurns: 0, edited: 0, rewritten: 0, recentEdited: 0, recentRewritten: 0, phrases: {}, conflicts: {}, problems: {} };
  for (const k of HAND_PHRASE_KEYS) a.phrases[k] = z();
  const prob = (p: string) => { a.problems[p] = (a.problems[p] ?? 0) + 1; };
  if (!/^\d{4}-\d{2}$/.test(o.recentFrom)) prob("recent_from_bad");
  for (const t of turns) {
    const r = t?.report;
    if (!r || !r.ok) { prob("report_not_ok"); continue; }
    a.turns++;
    const at = typeof t.at === "string" ? t.at : "";
    if (!/^\d{4}-\d{2}/.test(at)) prob("at_bad");
    const recent = /^\d{4}-\d{2}$/.test(o.recentFrom) && /^\d{4}-\d{2}/.test(at) && at.slice(0, 7) >= o.recentFrom;
    if (recent) a.recentTurns++;
    const editedAny = r.edit !== "same";
    const hand = r.edit === "light" || r.edit === "heavy";
    const seen = new Set<string>();
    for (const h of t.hits ?? []) {
      if (!h || typeof h.key !== "string" || !KEY_OK(h.key)) { prob("hit_key_bad"); continue; }
      if (seen.has(h.key)) continue; // 同じ番で同じ鍵は1回
      seen.add(h.key);
      const s = a.conflicts[h.key] ?? (a.conflicts[h.key] = { n: 0, recentN: 0, hand: 0, recentHand: 0, rewrite: 0, recentRewrite: 0, moves: {} });
      s.n++;
      if (recent) s.recentN++;
      if (!editedAny || h.draft === h.tk) continue; // 直していない番（same）は鍵が出た数だけ
      if (hand) { s.hand++; if (recent) s.recentHand++; const mv = `${h.draft}>${h.tk}`; s.moves[mv] = (s.moves[mv] ?? 0) + 1; }
      else { s.rewrite++; if (recent) s.recentRewrite++; }
    }
    if (r.edit === "same") continue;
    if (hand) { a.edited++; if (recent) a.recentEdited++; } else { a.rewritten++; if (recent) a.recentRewritten++; }
    const bump = (s: HandStat, dir: "added" | "removed") => {
      if (hand) { s.hand++; s[dir]++; if (recent) { s.recentHand++; if (dir === "added") s.recentAdded++; else s.recentRemoved++; } }
      else { s.rewrite++; if (recent) s.recentRewrite++; }
    };
    for (const k of PHRASE_IDS) {
      const h = r.has?.[k];
      if (!h || typeof h.ai !== "boolean" || typeof h.tk !== "boolean") { prob("has_bad"); continue; }
      if (h.ai !== h.tk) bump(a.phrases[k], h.tk ? "added" : "removed");
    }
    // 開口語の鍵（まとめ）: 竹内さんが外した＝removed・付けた／別の語に替えた＝added（語ごとの足す・外すは op_* で数える）
    if (r.opener && r.opener.ai !== r.opener.tk) bump(a.phrases.opener, r.opener.tk === "none" ? "removed" : "added");
  }
  return a;
}

/** 束ねの数が揃っているか（揃わなければ書かない） */
export function selfCheckHandEdits(a: HandAggregate): string[] {
  const bad: string[] = [];
  if (a.edited + a.rewritten > a.turns || a.recentEdited + a.recentRewritten > a.recentTurns || a.recentTurns > a.turns) bad.push("turns");
  for (const [k, s] of Object.entries(a.phrases)) {
    if (!KEY_OK(k)) bad.push(`key:${k.slice(0, 20)}`);
    if (s.added + s.removed !== s.hand || s.recentAdded + s.recentRemoved !== s.recentHand) bad.push(`split:${k}`);
    if (s.hand > a.edited || s.rewrite > a.rewritten || s.recentHand > s.hand || s.recentRewrite > s.rewrite || s.recentHand > a.recentEdited) bad.push(`range:${k}`);
  }
  for (const [k, s] of Object.entries(a.conflicts)) {
    if (!KEY_OK(k)) bad.push(`key:${k.slice(0, 20)}`);
    if (s.hand + s.rewrite > s.n || s.recentN > s.n || s.recentHand + s.recentRewrite > s.recentN || s.recentHand > s.hand || s.recentRewrite > s.rewrite) bad.push(`conflict_n:${k}`);
    if (Object.values(s.moves).reduce((x, y) => x + y, 0) !== s.hand) bad.push(`conflict_moves:${k}`);
    for (const mv of Object.keys(s.moves)) if (!/^(?:a|b|none)>(?:a|b|none)$/.test(mv)) bad.push(`conflict_move_key:${k}`);
  }
  for (const k of HAND_PHRASE_KEYS) if (!a.phrases[k]) bad.push(`missing:${k}`);
  return bad;
}

export type HandRankRow = { key: string; hand: number; rewrite: number; recentHand: number; added?: number; removed?: number; recentAdded?: number; recentRemoved?: number; moves?: Record<string, number> };
/** 多い順（全部の手の直し → 直近 → 鍵の順）。conflicts は「conflict:<鍵>」の名で混ぜる */
export function handEditRank(a: HandAggregate, by: "all" | "recent" = "all", o: { withConflicts?: boolean; top?: number } = {}): HandRankRow[] {
  const rows: HandRankRow[] = [];
  for (const [k, s] of Object.entries(a.phrases)) rows.push({ key: k, hand: s.hand, rewrite: s.rewrite, recentHand: s.recentHand, added: s.added, removed: s.removed, recentAdded: s.recentAdded, recentRemoved: s.recentRemoved });
  if (o.withConflicts) for (const [k, s] of Object.entries(a.conflicts)) rows.push({ key: `conflict:${k}`, hand: s.hand, rewrite: s.rewrite, recentHand: s.recentHand, moves: { ...s.moves } });
  const v = (r: HandRankRow) => (by === "all" ? [r.hand, r.recentHand] : [r.recentHand, r.hand]);
  rows.sort((x, y) => v(y)[0] - v(x)[0] || v(y)[1] - v(x)[1] || (x.key < y.key ? -1 : 1));
  return o.top ? rows.slice(0, o.top) : rows;
}

export type HandMetricRow = { metric: string; value: number; n: number; detail: Record<string, unknown> };
/** quality_daily の phrase_hand:*（value＝手で直した番・n＝数えた番） */
export function handMetricRows(a: HandAggregate, o: { conflictTop?: number } = {}): HandMetricRow[] {
  const rows: HandMetricRow[] = [
    { metric: "phrase_hand:turns", value: a.edited, n: a.turns, detail: { rewritten: a.rewritten, recentTurns: a.recentTurns, recentEdited: a.recentEdited, recentRewritten: a.recentRewritten } },
  ];
  for (const [k, s] of Object.entries(a.phrases)) rows.push({ metric: `phrase_hand:${k}`, value: s.hand, n: a.turns, detail: { ...s } });
  const top = Object.entries(a.conflicts).sort((x, y) => y[1].hand - x[1].hand || (x[0] < y[0] ? -1 : 1)).slice(0, o.conflictTop ?? 10);
  for (const [k, s] of top) rows.push({ metric: `phrase_hand:conflict.${k}`.slice(0, 120), value: s.hand, n: s.n, detail: { ...s } });
  return rows;
}
