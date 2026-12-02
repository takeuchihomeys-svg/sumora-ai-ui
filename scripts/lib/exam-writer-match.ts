// scripts/lib/exam-writer-match.ts — 試験の下書きと竹内さんの実送信を、見張り（line-watch-judge.judgeTurn）と同じ読みで並べる（純関数・LLM なし・記録だけ）
// 2026-11-29 作業員L（統括役の決め・竹内さん 11/29「作業すすめていって」）: 書き手の物差し。名前は自動返信の地図（作業員A）とそろえる:
//   as_is（そのまま送れた＝見張りの same）・same_meaning（意味が同じ）・miss（partial／different）・na（比べられない）
import { judgeTurn, type Verdict } from "../../app/lib/line-watch-judge";

export type WriterMatch = "as_is" | "same_meaning" | "miss" | "na";
export const writerMatchOf = (v: Verdict | null): WriterMatch => (v === "same" ? "as_is" : v === "same_meaning" ? "same_meaning" : v === "partial" || v === "different" ? "miss" : "na");

/** 1つの下書きを実送信（スタッフの文・複数通は配列）と並べる */
export function matchDraft(draft: string | null | undefined, staffTexts: ReadonlyArray<string>, o: { brainAction?: string | null; brainReplyMode?: string | null; customerText?: string | null } = {}): { match: WriterMatch; verdict: Verdict | null; reason: string | null } {
  if (!draft || !staffTexts.length) return { match: "na", verdict: null, reason: !draft ? "no_draft" : "no_staff" };
  const at = "2026-01-01T00:00:00.000Z";
  const j = judgeTurn({
    draft, brainAction: o.brainAction ?? null, brainReplyMode: o.brainReplyMode ?? "reply", hasBrain: true, customerText: o.customerText ?? null,
    window: { closed: true, texts: staffTexts.map((t) => ({ at, text: t, burst: true })), presses: [], aixMessages: 0, aixMessagesBurst: 0, aixTexts: [] },
  });
  return { match: writerMatchOf(j.verdict), verdict: j.verdict, reason: (j.detail as { reason?: string } | undefined)?.reason ?? null };
}

/** 場面ごとの数（as_is・same_meaning・miss・na） */
export function writerMatchTable(rows: ReadonlyArray<{ scene: string; match: WriterMatch }>): Array<{ scene: string; n: number; as_is: number; same_meaning: number; miss: number; na: number }> {
  const by = new Map<string, { scene: string; n: number; as_is: number; same_meaning: number; miss: number; na: number }>();
  for (const r of rows) { const c = by.get(r.scene) ?? { scene: r.scene, n: 0, as_is: 0, same_meaning: 0, miss: 0, na: 0 }; c.n++; c[r.match]++; by.set(r.scene, c); }
  return [...by.values()].sort((a, b) => b.n - a.n || a.scene.localeCompare(b.scene));
}
