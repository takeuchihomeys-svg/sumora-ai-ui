// scripts/lib/exam-route-misread.ts — 試験の問題で「今どこ」（申込までの地図の駅）の読み違いを数える（台帳 #657・純関数・LLM なし・DB なし）
//
// 2026-11-30 作業員A（統括役の頼み）: 本番の番の数え（route-station-misread・route-misread-move・毎朝）とは別に、手元の写しで毎晩数える。
//   問題ごとに、ブレインの読んだ駅（結果の brain.conductor_brief.route の node・branch）を2つの物差しで照らす（本番と同じ純関数を使う＝決まりを2つ作らない）:
//   ① 送付の床（route-station-misread.stationMisreadsOf）: 問題の写しの AIX の記録（ledger.aix_usage_logs・問題の時刻より前30日）で
//      御見積書・内覧調整・待ち合わせ場所を送った後なのに、駅がそれより前
//   ② 正解の一手（route-misread-move.misreadMoveOf）: 問題の正解（accept の最初の AIX:<種類>）が、読んだ駅の次の一手か（合う／地図が手前／地図が先／別の道）
//   数えるのは 読んだ駅 × 型 の組（読み違いの多い組から直す）。返信だけが正解の問題は ② を数えない（unknown）。
import { stationMisreadsOf, type MisreadKind } from "../../app/lib/route-station-misread";
import { misreadMoveOf, type MoveKind, type MoveCause } from "../../app/lib/route-misread-move";

export type ExamRouteIn = {
  id: string; at: string;
  /** ブレインの読んだ駅（無ければ数えない） */
  node: string | null; branch: string | null;
  /** 問題の写しの AIX の記録（種類・時刻） */
  aix: ReadonlyArray<{ aix_type: string | null; created_at: string }>;
  /** 問題の正解（accept） */
  accept: readonly string[];
};
export type ExamRouteOut = { id: string; node: string; branch: string | null; floor: MisreadKind | null; goldAix: string | null; move: MoveKind; cause: MoveCause };

/** 正解の最初の AIX の種類（"AIX:estimate_sheet" → estimate_sheet・AIX:左右 等の形は除く） */
export function goldAixOf(accept: readonly string[]): string | null {
  for (const a of accept) { const m = String(a).match(/^AIX:([a-z_]+)$/); if (m) return m[1]; }
  return null;
}

export function examRouteMisreadOf(p: ExamRouteIn): ExamRouteOut | null {
  if (!p.node && !p.branch) return null;
  const at = Date.parse(p.at);
  const before = p.aix.filter((r) => r.aix_type && Date.parse(r.created_at) < at && at - Date.parse(r.created_at) <= 30 * 864e5);
  const sentBefore: Record<string, string> = {};
  for (const r of before) { const k = r.aix_type!; if (!sentBefore[k] || sentBefore[k] < r.created_at) sentBefore[k] = r.created_at; }
  const floor = stationMisreadsOf([{ conv: p.id, at: p.at, node: p.node, branch: p.branch, act: "", sentBefore }])[0]?.kind ?? null;
  const goldAix = goldAixOf(p.accept);
  const mv = goldAix ? misreadMoveOf({ node: p.node, branch: p.branch, moveAix: goldAix, hoursAfter: 0, sentBefore: Object.keys(sentBefore) }) : { kind: "unknown" as MoveKind, cause: null };
  return { id: p.id, node: p.node ?? `(分かれ道)${p.branch}`, branch: p.branch, floor, goldAix, move: mv.kind, cause: mv.cause };
}

/** 読み違いの組（読んだ駅 × 型）を多い順に。match・unknown は数えない（読み違いではない／決められない） */
export function examMisreadPairs(rows: readonly ExamRouteOut[]): Array<{ pair: string; n: number; ids: string[] }> {
  const c = new Map<string, string[]>();
  const add = (k: string, id: string) => c.set(k, [...(c.get(k) ?? []), id]);
  for (const r of rows) {
    if (r.floor) add(`${r.node}｜送付の床: ${r.floor}`, r.id);
    if (r.move !== "match" && r.move !== "unknown" && r.move !== "timed") add(`${r.node}｜正解 ${r.goldAix}: ${r.move}${r.cause ? `（${r.cause}）` : ""}`, r.id);
  }
  return [...c.entries()].map(([pair, ids]) => ({ pair, n: ids.length, ids: [...new Set(ids)].sort() })).sort((a, b) => b.n - a.n || a.pair.localeCompare(b.pair));
}

/** 全体の数（照らせた問題・正解の一手が合う割合・送付の床の読み違い） */
export function examMisreadSummary(rows: readonly ExamRouteOut[]): { n: number; moveJudged: number; moveMatch: number; floorMiss: number } {
  const judged = rows.filter((r) => r.move !== "unknown" && r.move !== "timed");
  return { n: rows.length, moveJudged: judged.length, moveMatch: judged.filter((r) => r.move === "match").length, floorMiss: rows.filter((r) => r.floor).length };
}
