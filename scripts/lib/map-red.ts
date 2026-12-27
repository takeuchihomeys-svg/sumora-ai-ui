// scripts/lib/map-red.ts — 地図の枝とステータス（駅＋細かい状態）の毎朝の物差し backdata:map:* の赤の線（台帳 #1966 ⓪-0・純関数・import は型だけ＝流れの点検が軽く読む）
//
// 2026-12-28 作業員W2（竹内さん 12/28 2時台「ゴール申込で細かく整えるように／見つかった穴改善していくし土台ちゃんと整えるように／仕組として強化していく」・
//   KB 11265fa3・87b038bd・統括役 12/28 2時台の頼み「⓪-0 物差しを先に作る（LLM 0）…赤の線を決める…赤なら check-improve-flow が台帳に自動で行を立てる」）:
//   数え方は scripts/lib/map-check.ts（毎朝の scripts/audit-backdata-daily.ts --write が quality_daily に書く）。ここは線を当てるだけ。
//   理解の書面 ① 形: 分かれ道（物差しの行ごとに線を当て、越えた行の訳を足す・1つでも越えたら赤）。順に行う手ではない（行どうしは独立）。
//   ② 前提: 入口は流れの点検が読む一番新しい日の backdata:* の行と、その前の7日の行（backdata-red と同じ BackdataFlowFact）。
//      例外: map の行が1行も無い日＝？（⓪-0 の版の点検がまだ回っていない。止まりの赤は backdata_turns の行が出す＝同じ止まりを2回赤にしない）・
//      分母 0 の行は線を当てない・前の日の行が無い朝は「前の日より増えた」を比べない（赤にしない）。
//   ③ 入れ物: 流れの点検の1行（state・why）。赤は台帳 #1966 に結ぶ（improve-flow-bottlenecks の ledgerItem・開いている間は行を新しく作らない）。
//   ④ 言い直し: 「地図の枝とステータスの穴（駅なし・細かい状態なし・置けない状態・状態の無い駅・正本に無い名前・分け過ぎ・ゴールの手前の抜け・
//      素朴な基準を上回らない次の駅・送信から離れた結び・記録に当たらない行の増え）が線を越えたら、毎朝と3時間ごとの点検で赤にして台帳の行につなぐ」。
import type { BackdataFlowFact, BackdataMetricRow } from "./backdata-red";

/** 物差しの名（quality_daily の metric）。数え方 map-check.mapMetricRows と赤の線（ここ）が同じ名を使う */
export const MAP_METRIC = {
  noNode: "backdata:map:no_node",
  noSub: "backdata:map:no_sub",
  subMismatch: "backdata:map:sub_mismatch",
  nodesNoSub: "backdata:map:nodes_no_sub",
  unknownNames: "backdata:map:unknown_names",
  thin: "backdata:map:thin",
  goalFront: "backdata:map:goal_front",
  next1: "backdata:map:next1",
  next2: "backdata:map:next2",
  reach: "backdata:map:reach",
  farMatch: "backdata:map:far_match",
  unmatched: "backdata:map:unmatched",
} as const;
export const MAP_METRIC_PREFIX = "backdata:map:";

/** 赤の線（12/28 03時の本番の数と訳は map-check.ts の頭の注）。割合は 0〜100 */
export const MAP_RED_LINE = {
  /** 対象（申込の前）の番のうち駅の無い番の割合がこれより多い＝表の行が記録の番に結べず駅が入っていない（写しが古い・遅い返事の番） */
  noNodePct: 2,
  /** 駅のある対象の番のうち細かい状態の無い番の割合がこれより多い */
  noSubPct: 20,
  /** 細かい状態のある番のうち、その駅にも分かれ道にも置けない状態の割合がこれより多い（形は ⓪-2 で決める・決まったら数え方を合わせる） */
  mismatchPct: 10,
  /** 細い枝（map-check.MAP_THIN_N 番未満）にいる番の割合がこれより多い＝分け過ぎて枝ごとの指標の数が足りない */
  thinRowsPct: 20,
  /** 次の駅の当たりは分母がこれ以上の日だけ素朴な基準と比べる */
  nextMinN: 50,
} as const;

export type MapRed = { red: boolean; reasons: string[]; rows: number };
const num = (x: unknown): number => (typeof x === "number" && Number.isFinite(x) ? x : 0);
const numOrNull = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? x : null);
const strs = (x: unknown): string[] => (Array.isArray(x) ? x.map(String) : []);
const recOf = (x: unknown): Record<string, unknown> | null => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : null);

/** 赤の線を当てる（純関数）。latest は一番新しい日の backdata:* の行・prev は前の7日の行 */
export function mapRedOf(latest: ReadonlyArray<BackdataMetricRow>, prev: ReadonlyArray<Pick<BackdataMetricRow, "day" | "metric" | "value">>): MapRed {
  const mine = latest.filter((r) => r.metric.startsWith(MAP_METRIC_PREFIX));
  const reasons: string[] = [];
  const get = (k: string) => mine.find((r) => r.metric === k);
  const L = MAP_RED_LINE;
  const nn = get(MAP_METRIC.noNode);
  if (nn && nn.n > 0 && nn.value > L.noNodePct) reasons.push(`対象の番のうち駅の無い番 ${nn.value}%（${num(nn.detail?.no_node)}/${nn.n}・線 ${L.noNodePct}%・記録には駅がある番 ${num(nn.detail?.record_has_station)}）`);
  const ns = get(MAP_METRIC.noSub);
  if (ns && ns.n > 0 && ns.value > L.noSubPct) reasons.push(`駅のある対象の番のうち細かい状態の無い番 ${ns.value}%（${num(ns.detail?.no_sub)}/${ns.n}・線 ${L.noSubPct}%）`);
  const mm = get(MAP_METRIC.subMismatch);
  if (mm && mm.n > 0 && mm.value > L.mismatchPct) reasons.push(`細かい状態のある番のうちその駅にも分かれ道にも置けない状態 ${mm.value}%（${num(mm.detail?.mismatch)}/${mm.n}・線 ${L.mismatchPct}%）`);
  const nd = get(MAP_METRIC.nodesNoSub);
  if (nd && nd.value >= 1) reasons.push(`細かい状態の無い駅 ${nd.value}（${strs(nd.detail?.todo).join("・") || "-"}・無しでよい訳も無い＝作る）`);
  const un = get(MAP_METRIC.unknownNames);
  if (un && un.value >= 1) reasons.push(`地図の正本に無い名前の行 ${un.value}（駅・分かれ道・細かい状態・後の駅のどれか）`);
  const th = get(MAP_METRIC.thin);
  const thinRowsPct = numOrNull(th?.detail?.thin_rows_pct);
  if (th && num(th.detail?.rows) > 0 && thinRowsPct !== null && thinRowsPct > L.thinRowsPct) reasons.push(`細い枝（${num(th.detail?.thin_n)}番未満）にいる番 ${thinRowsPct}%（${num(th.detail?.thin_rows)}/${num(th.detail?.rows)}・線 ${L.thinRowsPct}%＝分け過ぎて枝ごとの数が足りない）`);
  const gf = get(MAP_METRIC.goalFront);
  const gfRec = recOf(gf?.detail?.record);
  if (gf && gfRec && num(gfRec.missing) >= 1) reasons.push(`ゴールの手前（内覧後・申込準備）の竹内さんの番 ${num(gfRec.total)} のうち表に無い番 ${num(gfRec.missing)}`);
  for (const [k, step] of [[MAP_METRIC.next1, 1], [MAP_METRIC.next2, 2]] as const) {
    const nx = get(k);
    const naive = numOrNull(nx?.detail?.naive);
    if (nx && nx.n >= L.nextMinN && naive !== null && nx.value <= naive) reasons.push(`${step}手先の次の駅の当たり: 細かい段 ${nx.value}% が素朴な基準（駅だけ）${naive}% を上回らない（${nx.n}番・その会話を除いて数える）`);
  }
  const far = get(MAP_METRIC.farMatch);
  if (far && far.value >= 1) reasons.push(`送信から2分より離れた記録の番に結んだ行 ${far.value}（${far.n}行のうち・別の番の駅と結末を読む恐れ）`);
  const um = get(MAP_METRIC.unmatched);
  const day = mine.length ? mine.map((r) => r.day).sort().slice(-1)[0] : null;
  const prevUm = um && day ? prev.filter((r) => r.metric === MAP_METRIC.unmatched && r.day < day).sort((a, b) => b.day.localeCompare(a.day))[0] : undefined;
  if (um && prevUm && um.value > prevUm.value) reasons.push(`記録の番に当たらない行 ${um.value}（前の日 ${prevUm.day} の ${prevUm.value} より増えた）`);
  return { red: reasons.length > 0, reasons, rows: mine.length };
}

/** 流れの点検の1行の判定（集めていない＝undefined・読めない＝null・map の行が無い日は「？」） */
export function mapFlowVerdict(f: BackdataFlowFact | null | undefined): { state: "ok" | "bad" | "unknown"; why: string } {
  if (f === undefined) return { state: "unknown", why: "集めていない" };
  if (f === null) return { state: "unknown", why: "quality_daily の backdata:* を読めない" };
  const r = mapRedOf(f.latest, f.prev);
  if (!r.rows) return { state: "unknown", why: "backdata:map:* が無い（#1966 ⓪-0 の版の毎朝の点検がまだ回っていない）" };
  if (r.red) return { state: "bad", why: r.reasons.join("／") };
  const g = (k: string) => f.latest.find((x) => x.metric === k);
  const nx1 = g(MAP_METRIC.next1), nx2 = g(MAP_METRIC.next2);
  const nx = (x: BackdataMetricRow | undefined, s: number) => (x ? `・${s}手先 ${x.value}%（素朴 ${numOrNull(x.detail?.naive) ?? "-"}%）` : "");
  return { state: "ok", why: `${f.latest.find((x) => x.metric.startsWith(MAP_METRIC_PREFIX))?.day ?? "-"}: 駅なし ${g(MAP_METRIC.noNode)?.value ?? "-"}%・細かい状態なし ${g(MAP_METRIC.noSub)?.value ?? "-"}%・置けない状態 ${g(MAP_METRIC.subMismatch)?.value ?? "-"}%${nx(nx1, 1)}${nx(nx2, 2)}` };
}
