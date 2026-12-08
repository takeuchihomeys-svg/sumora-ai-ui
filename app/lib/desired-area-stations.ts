// app/lib/desired-area-stations.ts — 条件整理で desired_area を書く時、エリアを物件検索の駅の表（station_map）の token の列挙に直す（純関数・2026-12-08 作業員D）
//
// 竹内さんの依頼（12/08・物件検索の条件整理・最優先）: 客の desired_area が生の「大阪駅、御堂筋線（梅田乗り換えなし）の駅（15分前後まで）」のままで、
//   拡張が言い方を読み直してずれていた。「駅名をちゃんと入れれば防げる・物件検索のデータベースと連携・最善の形で」。
// 決まり:
//   - 読みの正本は area-want（customerAreaPlan＝通勤・乗り換えなし・分圏／parseAreaWant＝具体の駅・区）。新しく読みを作らない
//   - 書く駅名は必ず station_map の token と完全一致（拡張は完全一致で押す）。寄せ方は station-token-index.ts の1か所（osaka-geo の正式名に寄せて、
//     同じ駅の行が2つある時は確かな行＝confidence の高い行・hardcoded を採る。例 なんば(80)／難波(100) → 難波）
//   - 通勤型: plan の駅（分の短い順・AREA_PLAN_MAX_STATIONS まで）＋「〜も」で足した駅・区
//   - 具体の駅の列挙（「弁天町駅、森ノ宮駅」）: 駅と区だけの書き方の時だけ token にそろえる（路線・地名・広い範囲・方角・以外・読めない語が混ざる物は今は触らない）
//   - 駅と区（所在地）が混ざる結果は書かない（12/08 竹内さん訂正: 検索は所在地か駅のどちらか一方。町の語＝堀江・新町・〇〇周辺も決め待ちで触らない）
//   - 表に無い・確かでない駅は desired_area に入れず、other_requests に「読めなかった駅: 〇〇」（拡張に推測の名前を渡さない）。駅が1つも残らなければ書き換えない
//   - 竹内さんの決め（12/08）: 元の言い方は other_requests の先頭に「エリアの元の言い方: <元の文>」を1行（同じ行が既にあれば足さない）。
//     履歴（property_condition_history）は書く口の recordConditionHistory が old→new を残す（直した後の updates を渡す）。新しい列は作らない
//   - 二度処理しない: 結果をもう一度通して同じ物になる形だけ書く（token の列挙は読み直しても同じ列挙）
//   - 駅の表（idx）が無い時（読めない・空）は書き換えない
// スイッチ DESIRED_AREA_STATIONS_STORE（既定 off・段階で読む・統括役が yuma→all で上げる）
import { customerAreaPlan, parseAreaWant } from "./area-want";
import { AREA_PLAN_MAX_STATIONS } from "./osaka-area-profile";
import { stagedOnGlobal } from "./staged-global";
import { stationTokenOf, type StationTokenIndex } from "./station-token-index";

type Env = Record<string, string | undefined>;
export const DESIRED_AREA_STATIONS_SWITCH = "DESIRED_AREA_STATIONS_STORE";
export const AREA_ORIGINAL_NOTE_HEAD = "エリアの元の言い方: ";
export const AREA_UNREAD_NOTE_HEAD = "読めなかった駅: ";
export const desiredAreaStationsOn = (env?: Env) => stagedOnGlobal("DESIRED_AREA_STATIONS_STORE", env);

export type AreaStations = { area: string; kind: "plan" | "concrete"; stations: string[]; wards: string[]; unread: string[] };
const wardName = (w: string) => w.replace(/^大阪市/, "");
const uniqPush = (xs: string[], v: string) => { const t = v.trim(); if (t && !xs.includes(t)) xs.push(t); };

function fromNames(kind: AreaStations["kind"], names: string[], wards: string[], idx: StationTokenIndex): AreaStations | null {
  const stations: string[] = [], unread: string[] = [], ws: string[] = [];
  for (const n of names) { const t = stationTokenOf(n, idx); if (t) uniqPush(stations, t); else uniqPush(unread, n); }
  for (const w of wards) uniqPush(ws, wardName(w));
  if (!stations.length && !ws.length) return null;
  return { area: [...stations, ...ws].join("・"), kind, stations, wards: ws, unread };
}

/** 言い方・駅の列挙 → token の列挙（当たらない・表が無い時は null） */
export function desiredAreaStationsOf(desiredArea: string | null | undefined, idx: StationTokenIndex | null | undefined, env?: Env): AreaStations | null {
  const raw = String(desiredArea ?? "").trim();
  if (!raw || !idx || !idx.size) return null;
  let out: AreaStations | null = null;
  const plan = customerAreaPlan(raw, null, env);
  if (plan) {
    const names = plan.stations.map((s) => s.station).slice(0, AREA_PLAN_MAX_STATIONS);
    for (const s of plan.extra?.stations ?? []) names.push(s);
    out = fromNames("plan", names, plan.extra?.wards ?? [], idx);
  } else {
    const w = parseAreaWant(raw, null);
    const pure = w.stations.length > 0 && !w.lines.length && !w.places.length && !w.regions.length && !w.directions.length
      && !w.unread.length && !w.exclude.stations.length && !w.exclude.wards.length && !w.anchors.length && !(w.rideLines ?? []).length && w.taxiKm == null;
    // お客様が書いた語が表の token と完全一致ならその語のまま（大阪梅田＝阪急の駅を梅田に寄せない）・違えば正式名から寄せる
    if (pure) out = fromNames("concrete", w.stations.map((s) => { const wd = String(s.word ?? "").trim().replace(/駅$/, ""); return idx.exact.has(wd) ? wd : s.station; }), w.wards, idx);
  }
  if (!out || !out.stations.length) return null;
  // 竹内さん（12/08 訂正）: 物件検索は所在地か駅のどちらか一方でしか探せない。拡張は駅と区が混ざると区で探し駅を落とす（popup.js の defaultMode）。
  //   駅と区が混ざる結果は書かない（どちらで探すかは人が決める・統括役が竹内さんに確かめる）
  if (out.wards.length) return null;
  // 二度処理しない形だけ書く（もう一度通しても同じ列挙・読めない駅が出ない）
  if (customerAreaPlan(out.area, null, env)) return null;
  const again = parseAreaWant(out.area, null);
  if (again.unread.length || again.lines.length || again.places.length || again.regions.length) return null;
  return out;
}

/** other_requests の先頭に1行（同じ行が既にあれば足さない） */
function withHeadLine(otherRequests: string | null | undefined, line: string): string {
  const cur = String(otherRequests ?? "");
  if (cur.split(/\r?\n/).some((l) => l.trim() === line)) return cur;
  return cur.trim() ? `${line}\n${cur}` : line;
}
export const withAreaOriginalNote = (otherRequests: string | null | undefined, original: string) => withHeadLine(otherRequests, `${AREA_ORIGINAL_NOTE_HEAD}${original.trim()}`);

export type AreaStoreResult<T extends Record<string, unknown>> = { updates: T; changed: boolean; from: string | null; to: string | null; unread: string[]; kind: AreaStations["kind"] | null };
/**
 * 書く直前の updates（property_customers の列）に当てる。desired_area を token の列挙にし、other_requests に元の言い方（と読めなかった駅）を足す。
 * current は今の行（other_requests を引き継ぐため・updates に other_requests があればそちらが先）。スイッチ off・当たらない・同じ物の時は同じ物を返す
 */
export function storeDesiredAreaStations<T extends Record<string, unknown>>(updates: T, current: { other_requests?: unknown } | null | undefined, idx: StationTokenIndex | null | undefined, env?: Env): AreaStoreResult<T> {
  const same: AreaStoreResult<T> = { updates, changed: false, from: null, to: null, unread: [], kind: null };
  if (!updates || typeof updates.desired_area !== "string" || !desiredAreaStationsOn(env)) return same;
  const from = updates.desired_area.trim();
  const r = desiredAreaStationsOf(from, idx, env);
  if (!r || r.area === from) return same;
  const baseOther = "other_requests" in updates ? (updates.other_requests as string | null | undefined) : (current?.other_requests as string | null | undefined);
  let other = withAreaOriginalNote(baseOther, from);
  if (r.unread.length) {
    // 読めなかった駅は元の言い方の次の行（先頭は元の言い方のまま）
    const lines = other.split("\n"), line = `${AREA_UNREAD_NOTE_HEAD}${r.unread.join("・")}`;
    if (!lines.some((l) => l.trim() === line)) other = [lines[0], line, ...lines.slice(1)].join("\n");
  }
  // 駅だけの列挙は駅で探す印（area_mode＝station・古い ward のままだと駅の列に区の検索の印が付く・area-note-fresh の注意）。区が混ざる時は触らない
  const mode = r.wards.length ? {} : { area_mode: "station" };
  return { updates: { ...updates, desired_area: r.area, other_requests: other, ...mode }, changed: true, from, to: r.area, unread: r.unread, kind: r.kind };
}

/** ログの1行（書く口ごと・会話や客の名前は入れない） */
export function areaStoreLog(writer: string, r: AreaStoreResult<Record<string, unknown>>): string {
  return JSON.stringify({ tag: "condition:desired-area-stations", writer, kind: r.kind, n: r.to ? r.to.split("・").length : 0, unread: r.unread.length, fromLen: r.from?.length ?? 0 });
}
