// app/lib/area-search-range.ts — エリアの文から検索の範囲（駅・区）を1つの形で出す（2026-12-05 作業員D・L2 の条件欄の書き込みと正解の束の照らしで同じ物を使う）
//
// 条件の段の area.stations／area.wards は「言い方から足した範囲」（plan と phrases）だけで、そのまま書いてある駅（「本町駅、阿波座駅」）と
//   区・市（「東大阪や寝屋川」）は入らない（parts にだけある）。条件欄に範囲を書く時はそれも要るので、ここで合わせる。
//   stations＝plan の駅＋言い方の駅＋書いてある駅／wards＝plan の足した区＋言い方の区＋書いてある区・市／
//   wardStations＝区・市の中の駅（区の表に無い駅も一番近い区・市の中心で引く＝stationsOfWardWide）。
// 純関数（readArea・parseAreaWant と同じ読み）。スイッチは readArea に渡す env と、読みの中のスイッチ（AREA_PLAN_MORE_FORMS 等）のまま。
import { readArea } from "./condition-tiers";
import { parseAreaWant } from "./area-want";
import { stationsOfWard, wardOfStation } from "./osaka-geo";
import { stationsOfWardWide } from "./area-phrases-more";

export type AreaSearchRange = { stations: string[]; wards: string[]; wardStations: string[] };

export function areaSearchRange(text: string | null | undefined, env?: Record<string, string | undefined>): AreaSearchRange {
  const t = String(text ?? "").trim();
  if (!t) return { stations: [], wards: [], wardStations: [] };
  const r = readArea(t, env);
  const want = parseAreaWant(t, "");
  const stations = [...new Set([...(r.plan?.stations ?? []).map((x) => x.station), ...r.phrases.flatMap((h) => h.stations), ...want.stations.map((x) => x.station)])];
  const wards = [...new Set([...(r.plan?.extra?.wards ?? []), ...r.phrases.flatMap((h) => h.wards), ...want.wards])];
  const wardStations = [...new Set(wards.flatMap((w) => stationsOfWardWide(w, stationsOfWard, wardOfStation)))];
  return { stations, wards, wardStations };
}
