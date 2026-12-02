// app/lib/direct-reach.ts — 行き先（駅のまとまり）に「電車 N 分以内・乗り換え無し」で着く駅（作業員L 2代目・2026-12-02・統括役の頼み・純関数・LLM なし・DB なし）
//   10/02 の竹内さんの決定 ⑯（「X に出やすい・行きやすい」＝電車15分・乗り換え0・osaka-area-profile.RELATIVE_AREA_RULE）の計算と、
//   12/02 の stationsDirectTo（物件出しの「京橋行きやすい」）を1つの計算にする（同じ事をする2つの仕組みにしない）。
//   中身は 10/02 の reachMap の乗り換え0の時と同じ（今の路線の表の最短の乗り方・まとまりの駅は 0・徒歩の乗り換えは出発の駅だけ数えない）。
//   reachMap（乗り換え0の時）と stationsDirectTo はどちらもここを呼ぶ。答えは 12/02 の前と同じ（app/lib/__tests__/fixtures/reach-map-1202.json で守る）
import { stationsWithin, transit, type WithinStation } from "./transit-route";

/** 着く駅 → 分（四捨五入・まとまりの駅は 0）と、駅ごとの乗り方（stationsWithin の行） */
export function directReach(anchor: string, minutes: number): { map: Map<string, number>; rows: WithinStation[]; members: string[] } {
  const members = transit().groupOf(anchor)?.members ?? [anchor];
  const map = new Map<string, number>();
  for (const s of members) map.set(s, 0);
  const w = stationsWithin(anchor, minutes, { maxTransfers: 0 });
  const rows = w?.stations ?? [];
  for (const s of rows) if (!map.has(s.station) || (map.get(s.station) as number) > s.minutes) map.set(s.station, s.minutes);
  return { map, rows, members };
}
