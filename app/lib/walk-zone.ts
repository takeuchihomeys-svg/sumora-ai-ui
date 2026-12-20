// app/lib/walk-zone.ts — 駅の距離の読みの続き（純関数・2026-12-11 作業員C・竹内さんの答え 12/11 16時台・統括役）
//   スイッチ AREA_MODE_DIST_MORE（段階で読む・既定 off・画面やテストでは env の =on だけ）。止めると今の読みと1字も同じ。
//   Q4（KB【決定】P1 7fa55f8e）: 分の数字が無い「徒歩圏内」は徒歩20分。駅近（徒歩10分以内）とは別。
//   Q3（KB c60a1370）: バイクの速さは車より少し遅いくらい → 1分 0.35km（車 0.4km の 9割に近い・数は作業員C が置いた・竹内さんの言葉は「少し遅いくらい」）。バスは答えが無いので今のまま。
//   Q3 混在（KB 490a34f7）: 「自転車か電車で20分」は両方の範囲を足す（area-phrases.readMixedModes）。
//   Q2（KB 00a8908c）: 「、」で並べた駅は機械的に全部を起点にしない（commute-reach-core.precedingTargets）。
import { stagedOnGlobal } from "./staged-global";

type Env = Record<string, string | undefined>;
export const areaModeDistMoreOn = (env?: Env): boolean => stagedOnGlobal("AREA_MODE_DIST_MORE", env);

/** 「徒歩圏内」は徒歩20分（竹内さん 12/11） */
export const WALK_ZONE_MINUTES = 20;
/** バイクは車（1分0.4km）より少し遅い */
export const MOTORBIKE_KM_PER_MIN = 0.35;
/** 分の数字が無い「徒歩圏（内）」（「徒歩圏内10分」のように数がある時は数の読みに任せる） */
export const WALK_ZONE_RE = /徒歩\s*圏(?!\s*内?\s*(?:で|の)?\s*\d)/;

/** 自由文の節が「徒歩圏内」だけ（数の無い）の時の徒歩の分（on の時だけ 20・それ以外 null） */
export function walkZoneMinutesOf(clause: string | null | undefined, env?: Env): number | null {
  const s = String(clause ?? "").normalize("NFKC");
  if (!areaModeDistMoreOn(env) || !WALK_ZONE_RE.test(s) || /徒歩\s*\d{1,2}\s*分/.test(s)) return null;
  // 駅からの徒歩（駅の徒歩の欄）は「駅（から）徒歩圏内」か、節の頭の「徒歩圏内」だけ。「ミナミ徒歩圏内」のように場所の名が前に付く時は
  //   その場所からの範囲（希望エリアの読み area-phrases.readWalkZone）で、駅徒歩の欄にはしない（本番 30be33e7 の目読み）
  if (!/(?:^|駅\s*(?:から|まで)?\s*)徒歩\s*圏/.test(s.trim())) return null;
  return WALK_ZONE_MINUTES;
}
