// scripts/lib/map-red.ts — 地図の枝とステータス（駅＋細かい状態）の毎朝の物差し backdata:map:* の赤の線（台帳 #1966 ⓪-0・純関数・import は型だけ＝流れの点検が軽く読む）
//
// 2026-12-28 作業員W2（竹内さん 12/28 2時台「ゴール申込で細かく整えるように／見つかった穴改善していくし土台ちゃんと整えるように／仕組として強化していく」・
//   KB 11265fa3・87b038bd・統括役 12/28 2時台の頼み「⓪-0 物差しを先に作る（LLM 0）…赤の線を決める…赤なら check-improve-flow が台帳に自動で行を立てる」）:
//   数え方は scripts/lib/map-check.ts（毎朝の scripts/audit-backdata-daily.ts --write が quality_daily に書く）。ここは線を当てるだけ。
//   理解の書面 ① 形: 分かれ道（物差しの行ごとに線を当て、越えた行の訳を足す・1つでも越えたら赤）。順に行う手ではない（行どうしは独立）。
//   ② 前提: 入口は流れの点検が読む一番新しい日の backdata:* の行と、その前の7日の行（backdata-red と同じ BackdataFlowFact）。
//      例外: map の行が1行も無い日＝？（⓪-0 の版の点検がまだ回っていない。止まりの赤は backdata_turns の行が出す＝同じ止まりを2回赤にしない）・
//      分母 0 の行は線を当てない・前の日の行が無い朝は「前の日より増えた」を比べない（赤にしない）。
//   ③ 入れ物: 流れの点検の2行（state・why）。赤の結び先は2つ（統括役 12/28 3時台「結び先を2つに分けてください」）:
//      地図の作りの赤＝台帳 #1966（map_branches）・先読みの赤（1手先・2手先 対 素朴な基準）＝台帳 #1964 指標の作り手（map_foresight）。
//      どちらも improve-flow-bottlenecks の ledgerItem（開いている間は行を新しく作らない・閉じた後の赤は今まで通り「改善の流れの詰まり:」の行を作る）。
//   ④ 言い直し: 「地図の枝とステータスの穴（駅なし・細かい状態なし・置けない状態・状態の無い駅・正本に無い名前・分け過ぎ・ゴールの手前の抜け・
//      送信から離れた結び・記録に当たらない行の増え）は #1966、素朴な基準を上回らない次の駅は #1964 に、毎朝と3時間ごとの点検で赤にしてつなぐ」。
// 2026-12-29 作業員W2（#1966 ③⑤・統括役 12/29 12時台の決め「赤は「読む段が駅でなく、素朴を下回る時」だけ」「朝の行 backdata:map:thin・next1・next2 の value と赤を決めた段
//   （1手先 駅×場面・2手先 駅）に替え」「あなたの地図の案（読む段と赤の段の食い違いを赤にする 1行）は、この map-check と map-red の直しに一緒に入れてください」・KB 12f57af9）:
//   理解の書面 ① 形: 分かれ道（手先ごとに 読む段が駅だけ＝素朴な基準そのもの＝比べない／駅でない＝下回ったら赤／value の段が読む段と違う＝食い違いの赤）。
//   ② 前提: 入口は map-check@2 の行（value_level・read・naive_level）。例外: @1 の行（value_level が無い＝value は駅×札の段）は読む段で比べられない＝赤にせず ？
//      （流れの点検は「前の版の行」と出す・次の朝の行から比べる）。分母 50 未満・素朴な基準の無い行は今まで通り比べない。
//   ③ 入れ物: 読む段は行の read（書く時の SHAPE_READ_LEVEL）を読む＝ここは型だけの import のまま（流れの点検が軽く読む）。
//   ④ 言い直し（私の要約）: 「赤は実際に読む段の数で当てる。読む段が駅なら素朴な基準と同じ物なので比べない。読む段と赤を当てる段がずれたら、それを赤にする」。
// 2026-12-30 作業員W2（台帳 #2116）: 朝の行の印 same_as_prev が true の朝は、組ごとの1行（赤でも緑でも）の後に「表が前の朝と同じ＝動いていない」の注を出す
//   （mapSameNoteOf・印を付けるのは scripts/lib/map-same.ts・赤と緑は変えない・印の無い行は今の字のまま）。
// 2027-01-01 作業員W2（台帳 #2098 ⑧・map-check@3）: 次の駅の行の数は時刻そろえ（detail.cut＝time-cut@…）になった。線と比べ方は同じ（value 対 naive・読む段・食い違い）・
//   訳の字だけ行の cut で「時刻をそろえて数える／その会話を除いて数える」を出し分ける（型だけの import のまま＝字の頭で見分ける）。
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

/** 赤の組と結び先（統括役 12/28 3時台）。build＝地図の作り（#1966）・foresight＝先読み（#1964 指標の作り手）。
 *  申込に届いた割合（reach）は先読みの組だが、今は数だけ（赤の線なし・当てはまりは #1964 の Brier で見る）。 */
export type MapRedGroup = "build" | "foresight";
export const MAP_RED_GROUP: Readonly<Record<keyof typeof MAP_METRIC, MapRedGroup>> = {
  noNode: "build", noSub: "build", subMismatch: "build", nodesNoSub: "build", unknownNames: "build", thin: "build", goalFront: "build", farMatch: "build", unmatched: "build",
  next1: "foresight", next2: "foresight", reach: "foresight",
};
export const MAP_RED_LEDGER: Readonly<Record<MapRedGroup, number>> = { build: 1966, foresight: 1964 };

export type MapRed = { red: boolean; reasons: string[]; rows: number; byGroup: Record<MapRedGroup, string[]> };
const num = (x: unknown): number => (typeof x === "number" && Number.isFinite(x) ? x : 0);
const numOrNull = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? x : null);
const strs = (x: unknown): string[] => (Array.isArray(x) ? x.map(String) : []);
const strOrNull = (x: unknown): string | null => (typeof x === "string" && x ? x : null);
/** 次の駅の行が読む段で比べられるか（map-check@2 の印 value_level がある・分母 nextMinN 以上・素朴な基準がある） */
const nextComparable = (x: BackdataMetricRow | undefined): x is BackdataMetricRow =>
  x !== undefined && x.n >= MAP_RED_LINE.nextMinN && numOrNull(x.detail?.naive) !== null && strOrNull(x.detail?.value_level) !== null;
/** 前の版の次の駅の行（分母と素朴な基準はあるが value の段の印が無い＝map-check@1 の value は駅×札の段） */
const nextOld = (x: BackdataMetricRow | undefined): boolean =>
  x !== undefined && x.n >= MAP_RED_LINE.nextMinN && numOrNull(x.detail?.naive) !== null && strOrNull(x.detail?.value_level) === null;
const recOf = (x: unknown): Record<string, unknown> | null => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : null);
const lastDayOf = (rows: ReadonlyArray<Pick<BackdataMetricRow, "day" | "metric">>): string | null => {
  const ds = rows.filter((r) => r.metric.startsWith(MAP_METRIC_PREFIX)).map((r) => r.day).sort();
  return ds.length ? ds[ds.length - 1] : null;
};

/** 赤の線を当てる（純関数）。latest は一番新しい日の backdata:* の行・prev は前の7日の行。訳は組ごとにも分ける（byGroup） */
export function mapRedOf(latest: ReadonlyArray<BackdataMetricRow>, prev: ReadonlyArray<Pick<BackdataMetricRow, "day" | "metric" | "value">>): MapRed {
  const mine = latest.filter((r) => r.metric.startsWith(MAP_METRIC_PREFIX));
  const reasons: string[] = [];
  const byGroup: Record<MapRedGroup, string[]> = { build: [], foresight: [] };
  const add = (k: keyof typeof MAP_METRIC, s: string) => { reasons.push(s); byGroup[MAP_RED_GROUP[k]].push(s); };
  const get = (k: string) => mine.find((r) => r.metric === k);
  const L = MAP_RED_LINE;
  const nn = get(MAP_METRIC.noNode);
  if (nn && nn.n > 0 && nn.value > L.noNodePct) add("noNode", `対象の番のうち駅の無い番 ${nn.value}%（${num(nn.detail?.no_node)}/${nn.n}・線 ${L.noNodePct}%・記録には駅がある番 ${num(nn.detail?.record_has_station)}）`);
  const ns = get(MAP_METRIC.noSub);
  if (ns && ns.n > 0 && ns.value > L.noSubPct) add("noSub", `駅のある対象の番のうち細かい状態の無い番 ${ns.value}%（${num(ns.detail?.no_sub)}/${ns.n}・線 ${L.noSubPct}%）`);
  const mm = get(MAP_METRIC.subMismatch);
  if (mm && mm.n > 0 && mm.value > L.mismatchPct) add("subMismatch", `細かい状態のある番のうちその駅にも分かれ道にも置けない状態 ${mm.value}%（${num(mm.detail?.mismatch)}/${mm.n}・線 ${L.mismatchPct}%）`);
  const nd = get(MAP_METRIC.nodesNoSub);
  if (nd && nd.value >= 1) add("nodesNoSub", `細かい状態の無い駅 ${nd.value}（${strs(nd.detail?.todo).join("・") || "-"}・無しでよい訳も無い＝作る）`);
  const un = get(MAP_METRIC.unknownNames);
  if (un && un.value >= 1) add("unknownNames", `地図の正本に無い名前の行 ${un.value}（駅・分かれ道・細かい状態・後の駅のどれか）`);
  const th = get(MAP_METRIC.thin);
  const thinRowsPct = numOrNull(th?.detail?.thin_rows_pct), thinLv = strOrNull(th?.detail?.value_level);
  if (th && num(th.detail?.rows) > 0 && thinRowsPct !== null && thinRowsPct > L.thinRowsPct) add("thin", `細い枝（${thinLv ? `${thinLv}・` : ""}${num(th.detail?.thin_n)}番未満）にいる番 ${thinRowsPct}%（${num(th.detail?.thin_rows)}/${num(th.detail?.rows)}・線 ${L.thinRowsPct}%＝分け過ぎて枝ごとの数が足りない）`);
  const gf = get(MAP_METRIC.goalFront);
  const gfRec = recOf(gf?.detail?.record);
  // #1966 ⓪-4: 赤は作れるのに表に無い番（build_miss）だけ。伏せの線の番（流れの線で申込の前と分かったが申込の書類の門で表に入れない）と決まりで外す番は数だけ見せる。
  //   build_miss の無い古い行は今まで通り missing で当てる
  if (gf && gfRec) {
    if (gfRec.build_miss === undefined) { if (num(gfRec.missing) >= 1) add("goalFront", `ゴールの手前（内覧後・申込準備）の竹内さんの番 ${num(gfRec.total)} のうち表に無い番 ${num(gfRec.missing)}`); }
    else if (num(gfRec.build_miss) >= 1) add("goalFront", `ゴールの手前（内覧後・申込準備）の竹内さんの番 ${num(gfRec.total)} のうち作れるのに表に無い番 ${num(gfRec.build_miss)}（決まりで外す ${num(gfRec.rule_out)}・伏せの線 ${num(gfRec.privacy)}・流れの線の番 ${num(gfRec.between)}）`);
  }
  // #1966 ⑤（12/29 の決め）: 読む段（行の read）で当てる。@1 の行（value_level なし）は比べない（流れの点検は ？）
  for (const [k, step] of [["next1", 1], ["next2", 2]] as const) {
    const nx = get(MAP_METRIC[k]);
    if (!nextComparable(nx)) continue;
    const naive = numOrNull(nx.detail?.naive)!, lv = strOrNull(nx.detail?.value_level)!, rd = strOrNull(nx.detail?.read), base = strOrNull(nx.detail?.naive_level);
    if (rd === null || lv !== rd) { add(k, `${step}手先の次の駅の当たり: 赤を当てる value の段 ${lv} が読む段 ${rd ?? "-"} と食い違う（読む段で数えていない＝赤が読む物を見ていない・${nx.n}番）`); continue; }
    // #2098 ⑧（map-check@3）: 行の数え方の印 cut（time-cut@…＝時刻そろえ）を訳の字に出す（印の無い @2 の行はその会話を除く数え）
    const how = /^time-cut@/.test(strOrNull(nx.detail?.cut) ?? "") ? "時刻をそろえて数える" : "その会話を除いて数える";
    if (rd !== base && nx.value < naive) add(k, `${step}手先の次の駅の当たり: 読む段 ${rd} ${nx.value}% が素朴な基準（${base ?? "駅だけ"}）${naive}% を下回る（${nx.n}番・${how}）`);
  }
  const far = get(MAP_METRIC.farMatch);
  if (far && far.value >= 1) add("farMatch", `送信から2分より離れた記録の番に結んだ行 ${far.value}（${far.n}行のうち・別の番の駅と結末を読む恐れ）`);
  const um = get(MAP_METRIC.unmatched);
  const day = lastDayOf(mine);
  const prevUm = um && day ? prev.filter((r) => r.metric === MAP_METRIC.unmatched && r.day < day).sort((a, b) => b.day.localeCompare(a.day))[0] : undefined;
  if (um && prevUm && um.value > prevUm.value) add("unmatched", `記録の番に当たらない行 ${um.value}（前の日 ${prevUm.day} の ${prevUm.value} より増えた）`);
  return { red: reasons.length > 0, reasons, rows: mine.length, byGroup };
}

/**
 * 「表が前の朝と同じ」の注（台帳 #2116・2026-12-30 作業員W2）: 朝の点検が書く前に足す印（scripts/lib/map-same.ts の same_as_prev・prev）を読む。
 *   印が true の朝だけ字を出す（false＝動いた・null＝比べられない・印の無い前の版の行は ""＝今の字のまま）。値が変わった行は表が同じなので数え方か記録の違い（名だけ・3つまで）。
 *   ここは字を出すだけ（赤と緑は変えない・import は型だけのまま）
 */
export function mapSameNoteOf(latest: ReadonlyArray<BackdataMetricRow>): string {
  const mine = latest.filter((r) => r.metric.startsWith(MAP_METRIC_PREFIX));
  const marked = mine.find((r) => typeof r.detail?.same_as_prev === "boolean");
  if (!marked || marked.detail?.same_as_prev !== true) return "";
  const p = recOf(marked.detail?.prev), by = strOrNull(p?.by);
  const changed = mine.filter((r) => { const v = numOrNull(recOf(r.detail?.prev)?.value); return v !== null && v !== r.value; }).map((r) => r.metric.slice(MAP_METRIC_PREFIX.length));
  const how = by === "fp" ? "地図の列の指紋" : by === "count" ? "表の行の数と駅なし・細かい状態なしの番の数と値" : "-";
  return `（表が前の朝 ${strOrNull(p?.day) ?? "-"} と同じ＝動いていない・${how}で比べた${changed.length ? `・値が変わった行 ${changed.slice(0, 3).join("・")}${changed.length > 3 ? ` ほか${changed.length - 3}` : ""}（数え方か記録の違い）` : ""}）`;
}

/** 流れの点検の1行の判定（組ごと・集めていない＝undefined・読めない＝null・map の行が無い日は「？」）。
 *  build（map_branches・#1966）: 地図の作りの赤。foresight（map_foresight・#1964）: 読む段が駅でない手先の次の駅の当たりが素朴な基準を下回る赤と、value の段が読む段と
 *  食い違う赤（#1966 ⑤ 12/29 の決め・比べられる行が無い日・前の版の行だけの日は ？） */
export function mapFlowVerdict(f: BackdataFlowFact | null | undefined, group: MapRedGroup): { state: "ok" | "bad" | "unknown"; why: string } {
  if (f === undefined) return { state: "unknown", why: "集めていない" };
  if (f === null) return { state: "unknown", why: "quality_daily の backdata:* を読めない" };
  const r = mapRedOf(f.latest, f.prev);
  if (!r.rows) return { state: "unknown", why: "backdata:map:* が無い（#1966 ⓪-0 の版の毎朝の点検がまだ回っていない）" };
  const mine = r.byGroup[group];
  // #2116: 表が前の朝と同じ朝は、赤でも緑でも字の後に注（同じ写しを数えた＝直しはまだ数に入っていない）
  const same = mapSameNoteOf(f.latest);
  if (mine.length) return { state: "bad", why: mine.join("／") + same };
  const g = (k: string) => f.latest.find((x) => x.metric === k);
  const day = lastDayOf(f.latest) ?? "-";
  if (group === "build") {
    const v = (k: string, unit: string) => { const x = g(k); return x ? `${x.value}${unit}` : "-"; };
    // #1966 ③（12/29 の決め「朝の 1行に「駅へ束ねた N・記録で埋まる N」を足す」）: map-check@2 の thin の行（to_station がある）だけ足す
    const th = g(MAP_METRIC.thin), ts = recOf(th?.detail?.to_station), rf = recOf(th?.detail?.record_fill);
    const thin = th && ts ? `・細い枝にいる番 ${numOrNull(th.detail?.thin_rows_pct) ?? "-"}%（${strOrNull(th.detail?.value_level) ?? "-"}・駅へ束ねた ${num(ts.branches)}・記録で埋まる ${rf ? num(rf.branches) : "-"}）` : "";
    return { state: "ok", why: `${day}: 駅なし ${v(MAP_METRIC.noNode, "%")}・細かい状態なし ${v(MAP_METRIC.noSub, "%")}・置けない状態 ${v(MAP_METRIC.subMismatch, "%")}・状態の無い駅 ${v(MAP_METRIC.nodesNoSub, "")}${thin}・記録に当たらない行 ${v(MAP_METRIC.unmatched, "")}${same}` };
  }
  const nx1 = g(MAP_METRIC.next1), nx2 = g(MAP_METRIC.next2);
  const comparable = [nx1, nx2].filter(nextComparable);
  if (!comparable.length) {
    if ([nx1, nx2].some(nextOld)) return { state: "unknown", why: `${day}: 次の駅の行が前の版（value の段の印 value_level が無い＝value は駅×札の段・map-check@1）＝読む段で比べられない（次の朝の map-check@2 の行から比べる）` };
    return { state: "unknown", why: `次の駅の当たりを素朴な基準と比べられない（backdata:map:next1・next2 が無いか分母 ${MAP_RED_LINE.nextMinN} 未満）` };
  }
  const nx = (x: BackdataMetricRow | undefined, s: number) => (!x ? `${s}手先 -` : nextOld(x) ? `${s}手先 前の版の行（比べない）` : `${s}手先 ${x.value}%（${strOrNull(x.detail?.read) ?? "-"}・素朴 ${numOrNull(x.detail?.naive) ?? "-"}%・${x.n}番）`);
  const rc = g(MAP_METRIC.reach);
  return { state: "ok", why: `${day}: ${nx(nx1, 1)}・${nx(nx2, 2)}${rc ? `・申込に届いた ${rc.value}%（数だけ・赤の線なし）` : ""}${same}` };
}
