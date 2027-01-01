// scripts/lib/exam-writer-match.ts — 試験の下書きと竹内さんの実送信を、見張り（line-watch-judge.judgeTurn）と同じ読みで並べる（純関数・LLM なし・記録だけ）
// 2026-11-29 作業員L（統括役の決め・竹内さん 11/29「作業すすめていって」）: 書き手の物差し。名前は自動返信の地図（作業員A）とそろえる:
//   as_is（そのまま送れた＝見張りの same）・same_meaning（意味が同じ）・miss（partial／different）・na（比べられない）
// 2027-01-01 作業員W1（台帳 #2221 ②「試験の比べが事実の種類を捨てる」）: 返す物に事実の違い（facts＝種類の名前だけ・fact_diff）と、
//   根の材料（roots）を渡した時だけ事実の違いの根（app/lib/fact-root.factRootsOf）を足した。今までの3つ（match・verdict・reason）は同じ＝呼ぶ側は変えなくてよい。
//   ground（判定の窓の会話＝judgeTurn の staffFactGround）は渡した時だけ判定に入れる（判定が変わり得るので既定は渡さない＝今までと同じ判定）。
import { judgeTurn, type FactDiff, type Verdict } from "../../app/lib/line-watch-judge";
import { factRootsOf, type FactRootInput, type FactRootItem } from "../../app/lib/fact-root";

export type WriterMatch = "as_is" | "same_meaning" | "miss" | "na";
export const writerMatchOf = (v: Verdict | null): WriterMatch => (v === "same" ? "as_is" : v === "same_meaning" ? "same_meaning" : v === "partial" || v === "different" ? "miss" : "na");

/** 根の材料（下書き・スタッフの文・事実の違いは matchDraft が入れる） */
export type MatchRootsInput = Omit<FactRootInput, "draft" | "staff" | "facts">;
export type MatchDraftOpts = {
  brainAction?: string | null; brainReplyMode?: string | null; customerText?: string | null;
  /** 判定の窓の会話（judgeTurn の staffFactGround）。渡した時だけ判定に入れる */
  ground?: string | null;
  /** 事実の違いの根の材料。渡した時だけ factRoots を返す（事実の違いが無い番は空） */
  roots?: MatchRootsInput | null;
};
export type MatchDraftResult = {
  match: WriterMatch; verdict: Verdict | null; reason: string | null;
  /** 事実の違い（種類の名前だけ・値は持たない）。文を比べなかった時は null */
  facts: FactDiff | null;
  /** 金額・日時・物件の食い違い（判定の fact_diff と同じ） */
  factDiff: boolean;
  /** 事実の違いの根（roots を渡した時だけ） */
  factRoots?: FactRootItem[];
};
const hasFacts = (f: FactDiff | null): f is FactDiff => !!f && (f.conflict.length + f.draftOnly.length + f.staffOnly.length) > 0;

/** 1つの下書きを実送信（スタッフの文・複数通は配列）と並べる */
export function matchDraft(draft: string | null | undefined, staffTexts: ReadonlyArray<string>, o: MatchDraftOpts = {}): MatchDraftResult {
  if (!draft || !staffTexts.length) return { match: "na", verdict: null, reason: !draft ? "no_draft" : "no_staff", facts: null, factDiff: false, ...(o.roots ? { factRoots: [] } : {}) };
  const at = "2026-01-01T00:00:00.000Z";
  const j = judgeTurn({
    draft, brainAction: o.brainAction ?? null, brainReplyMode: o.brainReplyMode ?? "reply", hasBrain: true, customerText: o.customerText ?? null,
    window: { closed: true, texts: staffTexts.map((t) => ({ at, text: t, burst: true })), presses: [], aixMessages: 0, aixMessagesBurst: 0, aixTexts: [] },
    ...(o.ground !== undefined ? { staffFactGround: o.ground } : {}),
  });
  const d = (j.detail ?? {}) as { reason?: string; facts?: FactDiff; fact_diff?: boolean };
  const facts = d.facts ? { conflict: [...d.facts.conflict], draftOnly: [...d.facts.draftOnly], staffOnly: [...d.facts.staffOnly] } : null;
  const out: MatchDraftResult = { match: writerMatchOf(j.verdict), verdict: j.verdict, reason: d.reason ?? null, facts, factDiff: !!d.fact_diff };
  if (o.roots) out.factRoots = hasFacts(facts) ? factRootsOf({ ...o.roots, draft, staff: staffTexts.join("\n"), facts }) : [];
  return out;
}

/** 場面ごとの数（as_is・same_meaning・miss・na） */
export function writerMatchTable(rows: ReadonlyArray<{ scene: string; match: WriterMatch }>): Array<{ scene: string; n: number; as_is: number; same_meaning: number; miss: number; na: number }> {
  const by = new Map<string, { scene: string; n: number; as_is: number; same_meaning: number; miss: number; na: number }>();
  for (const r of rows) { const c = by.get(r.scene) ?? { scene: r.scene, n: 0, as_is: 0, same_meaning: 0, miss: 0, na: 0 }; c.n++; c[r.match]++; by.set(r.scene, c); }
  return [...by.values()].sort((a, b) => b.n - a.n || a.scene.localeCompare(b.scene));
}
