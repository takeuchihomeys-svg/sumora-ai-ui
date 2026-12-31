// scripts/lib/flex-daily.ts — 土台「臨機応変」の本番の毎日の数（純関数・作業員N2・2026-11-22・台帳 #512・#158）
//
// scripts/audit-off-pattern.ts --days=30 --out=<json> の groups（竹内さん本人の番「竹内:」）から:
//   growth:flex:off_rate  … 型外の番（場面の網に当たらない・場面が空・その他・語とブレインの場面の食い違い）÷ 竹内さん本人の番（%）
//   growth:flex:off_match … 型外の番の下書きとスタッフの一致（%）。普段の番の一致（growth:flex:normal_match）と比べて低いほど、決まりに無理に当てている
// 台本は DB を読む（30日・見張りの番＋その時刻の送信）ので、毎朝の1枚の夜の回（JST 22〜9時）だけ流す
import { STAGE_NODES_OF } from "../../app/lib/apply-route-map";
import type { CustomerStage } from "../../app/lib/customer-state";
import { sameStation } from "../../app/lib/route-record";
import { nodeOfStage } from "./guide-measure";

export type OffGroup = { n: number; match: number };
export type OffPatternJson = { days: number; n: number; groups: Record<string, OffGroup> };

const OFF_KEYS = ["scene_empty", "scene_other", "brain_other", "word_brain_mismatch"] as const;

export function flexMetricsOf(j: OffPatternJson, pre = "竹内:"): { turns: number; off: number; offRate: number | null; offMatch: number | null; normalMatch: number | null } {
  const g = (k: string): OffGroup => j.groups?.[pre + k] ?? { n: 0, match: 0 };
  const normal = g("normal");
  const off = OFF_KEYS.reduce((a, k) => ({ n: a.n + g(k).n, match: a.match + g(k).match }), { n: 0, match: 0 });
  const turns = normal.n + off.n;
  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);
  return { turns, off: off.n, offRate: pct(off.n, turns), offMatch: pct(off.match, off.n), normalMatch: pct(normal.match, normal.n) };
}

/**
 * 土台「信頼」の本番の毎日の数（台帳 #514・#55 の B1・2026-11-22 作業員N2）: scripts/audit-promise-kept.ts --days=30 --out=<json> の rows から
 *   growth:trust:promise_kept … 判定のある約束（期限内・遅れ・期限切れ）のうち期限内に果たした割合（%）。竹内さん本人の約束だけの割合も（scope=takeuchi）
 */
export type PromiseKeptRow = { state: string; writer?: string | null };
export function trustMetricsOf(rows: ReadonlyArray<PromiseKeptRow>): { judged: number; inTime: number; rate: number | null; tkJudged: number; tkRate: number | null; overdue: number } {
  const judgedOf = (rs: ReadonlyArray<PromiseKeptRow>) => rs.filter((r) => r.state === "in_time" || r.state === "late" || r.state === "overdue");
  const all = judgedOf(rows), tk = judgedOf(rows.filter((r) => r.writer === "takeuchi"));
  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);
  const inTime = all.filter((r) => r.state === "in_time").length;
  return { judged: all.length, inTime, rate: pct(inTime, all.length), tkJudged: tk.length, tkRate: pct(tk.filter((r) => r.state === "in_time").length, tk.length), overdue: all.filter((r) => r.state === "overdue").length };
}

/**
 * 申込までの地図の駅ごとの一致（作業員R の scripts/audit-route-progress-takeuchi.ts --json の行・作業員P の地図 route:sg_match・2026-11-23 作業員N2）
 *   地図の駅（作り直し・node）と判断の記録の段（digest.sg・digestNode）が同じ番の割合（%）。sg の時代（11/03 05:42Z 以降）の番だけ
 *   （それより前は cp の5段しか無く、駅のままだと数え方で外れる＝R・M の #620）。同じの決め方は台本の sameSt と同じ（記録が pickup の時は hearing・pickup・proposing を同じに数える）
 *   route:sg_match（全体）・route:sg_match:<駅の id>（駅ごと・n は番の数）。scope は takeuchi（竹内さん本人の番）
 */
export const ROUTE_SG_FROM = "2026-11-03T05:42";
export type RouteProgressRow = { at: string; node: string | null; digestNode: string | null };
/**
 * 2026-11-25 作業員A（#687・竹内さん 18時台「地図の部分かなり重要・細分化して強化」・一番弱い駅 hearing 35.7%）: 同じに数える決め。
 *   hearing の外れは、お客様の初めての通に条件まで書いてある番（こちらはまだ1通も送っていない）＝判断の記録の段は first（問い合わせ）・地図は hearing（条件の返し）。
 *   60日の照らし 5番とも初回（スタッフの通 0）で、竹内さんの一手は探すの約束の返信＝どちらの駅でも次の一手は同じ＝数え方。
 * 2026-12-31 作業員W2（台帳 #2136・統括役 12/31 00:55 の行・#2095 の「同じ型」）: 上の2つの写し（pickup の3つ・inquiry≈hearing）を無くし、
 *   駅の照らしの正本 route-record.sameStation（地図の決まり resolveRouteNode の隣の表 apply-route-map.STAGE_NODES_OF を読む）で照らす。
 *   digestNode は guide-measure の nodeOfStage（段の語→駅1つ・searching は pickup）で作った駅＝段の語に戻してから渡す（DIGEST_NODE_STAGE）。
 *   表の searching（hearing・pickup・proposing）と first（inquiry・hearing）が今までの2つと同じ意味＝12/30 の60日の照らしの json（sg の時代 164番）で
 *   直す前と後の数は同じ（98.2%）。ROUTE_SG_FIRST_HEARING（env だけ・既定 on・.env.local に名前なし・段の表に行なし）は表の first と同じ意味なので読まない。
 *   段の語に戻せない駅（古い checkpoint の hearing など）は今まで通り同じ駅だけ。
 */
/** 判断の記録の段の駅 → 段の語（nodeOfStage の逆・鍵は STAGE_NODES_OF の段の語だけ・駅のない段は入れない・1つの駅に段は1つ＝試験で見る） */
export const DIGEST_NODE_STAGE: ReadonlyMap<string, CustomerStage> = new Map(
  (Object.keys(STAGE_NODES_OF) as CustomerStage[]).flatMap((s): Array<[string, CustomerStage]> => { const n = nodeOfStage(s); return n ? [[n, s]] : []; }),
);
export function sameRouteStation(node: string | null | undefined, digestNode: string | null | undefined): boolean {
  if (node === digestNode) return true;
  const st = digestNode ? DIGEST_NODE_STAGE.get(digestNode) : undefined;
  return !!st && sameStation(node, st) === true;
}
export function routeSgMatchRowsOf(rows: ReadonlyArray<RouteProgressRow>): Array<{ metric: string; value: number | null; n: number }> {
  const same = (x: RouteProgressRow) => sameRouteStation(x.node, x.digestNode);
  const sg = rows.filter((x) => x.node && x.digestNode && x.at >= ROUTE_SG_FROM);
  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);
  const out = [{ metric: "route:sg_match", value: pct(sg.filter(same).length, sg.length), n: sg.length }];
  const by = new Map<string, RouteProgressRow[]>();
  for (const x of sg) by.set(x.node!, [...(by.get(x.node!) ?? []), x]);
  for (const [k, xs] of [...by].sort((a, b) => b[1].length - a[1].length)) out.push({ metric: `route:sg_match:${k}`, value: pct(xs.filter(same).length, xs.length), n: xs.length });
  return out;
}

/**
 * 土台「つなぎ」の本番の数（作業員H の scripts/tsunagi-census.ts --json の by.全体.全体・2026-11-23 作業員N2）: 竹内さん本人の送信の
 *   foundation:link:tsunagi_rate … つなぎ（申込・内覧・見積・物件を送ってもらう・質問・次の連絡・続ける）の入った通の割合（%）
 *   foundation:link:kind:<型> … 型ごとの割合（%・none を含む）。n は通の数。scope は takeuchi
 */
export type TsunagiCensusJson = { days?: number; n?: number; by?: Record<string, Record<string, Record<string, number>>> };
export function tsunagiRowsOf(j: TsunagiCensusJson): Array<{ metric: string; value: number | null; n: number }> {
  const c = j.by?.["全体"]?.["全体"];
  if (!c || !c.n) return [];
  const pct = (a: number) => Math.round((a / c.n) * 1000) / 10;
  const kinds = Object.keys(c).filter((k) => k !== "n");
  return [{ metric: "foundation:link:tsunagi_rate", value: pct(c.n - (c.none ?? 0)), n: c.n }, ...kinds.map((k) => ({ metric: `foundation:link:kind:${k}`, value: pct(c[k] ?? 0), n: c.n }))];
}