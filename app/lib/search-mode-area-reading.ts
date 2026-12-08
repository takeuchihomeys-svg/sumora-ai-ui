// app/lib/search-mode-area-reading.ts — 希望エリアの言葉の読み（駅の人か・所在地の人か）をブレインの材料1行にする（純関数・作業員L 2代目・2026-12-09）
//
// 竹内さん 12/09 0時すぎ「駅の人か地域（所在地）の人かは、ちゃんと区別できると思う。そこをちゃんと把握して」
//   →「ブレインと連携させて行う」: 判断の主はブレイン。ここは言葉の読み（サーバーの1か所）で、決めない。
//   12/09 の補充（DeepSeek）で「堺筋本町・松屋町」が要確認になった元: 材料の readSearchModeMaterial は駅の表を持たず（known_stations 空）、
//   「〇〇駅」と書かない駅名を読めず「手掛かりが無い」と渡していた。読みは静的な parseAreaWant（駅・区・路線・町・広い範囲）で行う。
// 読み:
//   all_station  全部駅（駅・路線だけ）
//   all_location 全部区・市（区・市・大阪市内だけ）
//   mixed        駅と区が混ざる
//   town         町の語を含む（竹内さん 12/08: 近くの駅で探す・ブレインが会話で確かめる）
//   unread       読めない語がある（距離・目印・通勤の言い方 等）
//   none         希望エリアが無い
// 会話の言い直し（「駅じゃなくて〇〇区で」）は読めた物を同じ行に添える。添えた時はブレインが会話で決める（食い違いに数えない）。
// スイッチ SEARCH_MODE_AREA_READING（既定 off・search-mode-brain.ts で読む）。
import { parseAreaWant } from "./area-want";

export type AreaReadingKind = "all_station" | "all_location" | "mixed" | "town" | "unread" | "none";
export type AreaReading = { kind: AreaReadingKind; stations: string[]; places: string[]; unread: string[]; restate: string | null; decided?: string };

/** 区の名前と駅の名前が同じ語を「区」も「駅」も付けずに書いた時の、竹内さんの決め（その語だけの時は所在地＝区で探す）。
 *  決めの無い語は今のまま（parseAreaWant の読み＝駅・要確認はブレインが決める）。増やす時は竹内さんの決めの日付を添える */
export const OWNER_WARD_WORDS: Readonly<Record<string, { ward: string; at: string }>> = {
  阿倍野: { ward: "大阪市阿倍野区", at: "12/09" }, // 竹内さん 12/09 1時すぎ「阿倍野だけなら所在地で検索」
};
/** 区・市の名前と駅の名前が同じ語（station_map × ward-codes・12/09 に並べた）。その語だけで書かれ、竹内さんの決めが無い時は
 *  「区と駅が同じ名前・竹内さんの決め待ち」＝言葉だけでは決まらない（推測で駅にも区にも寄せない）。決まったら OWNER_WARD_WORDS へ移す */
export const SAME_NAME_PENDING_WORDS: ReadonlySet<string> = new Set([
  "都島", "福島", "大正", "天王寺", "東淀川", "住吉", "淀川", "平野",
  "豊中", "池田", "吹田", "高槻", "守口", "茨木", "八尾", "摂津", "岸和田", "泉大津", "貝塚", "泉佐野", "河内長野", "箕面", "柏原", "藤井寺",
]);
export const SAME_NAME_PENDING_NOTE = "区と駅が同じ名前・竹内さんの決め待ち";

// 「大阪 中央区」「大阪府 北区」の頭の「大阪」は駅ではなく所在地の頭（大阪駅と読まない）
const OSAKA_HEAD_RE = /大阪府?[\s　]+(?=[^\s　、・,]{1,5}区)/g;
// 区・市の後ろの括弧は区の中の絞り込み。括弧は外して読み、中に町の語・駅の語がある時（「西区（阿波座・江戸堀）」「中央区(堀江、桜川、大国町)」）は
//   読みを「町の語」に寄せる（2026-12-09 統括役の決め・竹内さんの決め「町の語は近くの駅で探す」に合わせる）。中が区の言葉だけの時は所在地のまま
const WARD_PAREN_RE = /(区|市)[（(]([^）)駅]*)[）)]/g;
// 言い直し: 「駅じゃなくて〇〇区で」「区より駅で」「エリアではなく駅で」 等（駅↔区・市・エリア・地域・沿線の入れ替え）
const RESTATE_RE = /(駅|区|市|エリア|地域|沿線|路線)(?:じゃ|では|で)?(?:なく|無く)(?:て)?[、,\s]?[^。\n！!？?]{0,20}?(駅|区|市|エリア|地域|沿線|路線)/;
// 2026-12-09 統括役の了承（12人の食い違いを目で読んだ A）: 会話の中の「駅で探す頼み方」も言い直しとして拾う
//   「我孫子駅から天王寺駅までの間で」「JR難波徒歩10分以内で探して」「難波付近で」（区・市の付近は外す）。読みが「全部区」の時だけ効く
const STATION_ASK_RES: RegExp[] = [
  /[^\s、。,]{1,10}?駅?から[^\s、。,]{1,10}?駅?(?:まで)?の間/,
  /[^\s、。,]{1,10}?(?:駅)?(?:から)?徒歩\s*[0-9０-９]+\s*分(?:以内|圏内)?で?(?:探|お願い|さが)/,
  /[^\s、。,区市]{1,10}(?:駅)?(?:付近|周辺)で/,
];
// 所在地で探す頼み方（「中央区で探して」）。読みが「全部駅」の時だけ効く
const LOCATION_ASK_RE = /[^\s、。,]{1,6}[区市](?:内)?で(?:探|お願い|さが)/;
// 3: 距離・時間の言い方（「港区から車で30分」「梅田から20分以内」「自転車で15分以内」）は区が入っていても言葉だけでは決まらない
const DIST_TIME_RE = /(?:から|まで|で).{0,8}?[0-9０-９]+\s*(?:[~〜～\-－]\s*[0-9０-９]+\s*)?分|[0-9０-９]+\s*分(?:以内|圏内)/;

export function readAreaWording(desiredArea: string | null | undefined, customerTexts: ReadonlyArray<string> = []): AreaReading {
  const raw = String(desiredArea ?? "").trim();
  let restate: string | null = null, stationAsk: string | null = null, locationAsk: string | null = null;
  for (const t of customerTexts) {
    const s = String(t ?? "");
    const m = s.match(RESTATE_RE);
    if (m && m[1] !== m[2] && !restate) restate = m[0].slice(0, 40);
    const sa = STATION_ASK_RES.map((re) => s.match(re)?.[0]).find(Boolean);
    if (sa && !stationAsk) stationAsk = sa.slice(0, 40);
    const la = s.match(LOCATION_ASK_RE)?.[0];
    if (la && !locationAsk) locationAsk = la.slice(0, 40);
  }
  if (!raw) return { kind: "none", stations: [], places: [], unread: [], restate };
  const owner = OWNER_WARD_WORDS[raw];
  if (owner) return { kind: "all_location", stations: [], places: [owner.ward], unread: [], restate, decided: `${raw}＝所在地（竹内さんの決め ${owner.at}）` };
  const rawParts = raw.split(/[・、,，/／s　]+/).map((x) => x.trim()).filter(Boolean);
  if (rawParts.length && rawParts.every((x) => SAME_NAME_PENDING_WORDS.has(x))) return { kind: "unread", stations: [], places: rawParts, unread: [SAME_NAME_PENDING_NOTE], restate };
  const parenWords: string[] = [];
  for (const pm of raw.matchAll(WARD_PAREN_RE)) {
    const pw = parseAreaWant(pm[2], null);
    parenWords.push(...pw.stations.map((x) => x.station), ...pw.places.map((x) => x.name));
  }
  const w = parseAreaWant(raw.replace(OSAKA_HEAD_RE, "大阪市").replace(WARD_PAREN_RE, "$1"), null);
  const stations = [...new Set([...w.stations.map((s) => s.station), ...w.lines.map((l) => l.word)])];
  const places = [...new Set([...w.wards, ...w.regions.filter((r) => r.kind === "osaka_city").map((r) => r.name)])];
  const towns = [...new Set(w.places.map((p) => p.name))];
  const otherRegions = w.regions.filter((r) => r.kind !== "osaka_city").map((r) => r.name);
  const unread = [...(DIST_TIME_RE.test(raw) ? ["距離・時間の言い方"] : []), ...w.unread, ...otherRegions, ...w.directions.map((d) => d.label ?? d.anchor), ...(w.anchors.length ? ["基準の駅の言い方"] : [])];
  // 「大阪市内」は parseAreaWant が regions に入れない形もある（市内の語だけで所在地）
  if (/大阪市内/.test(raw) && !places.includes("大阪市") && !places.includes("大阪市内")) places.push("大阪市内");
  let kind: AreaReadingKind;
  if (unread.length) kind = "unread";
  else if (towns.length || (parenWords.length && !stations.length)) kind = "town"; // 括弧の外に駅がある時は混ざり
  else if (stations.length && places.length) kind = "mixed";
  else if (stations.length) kind = "all_station";
  else if (places.length) kind = "all_location";
  else kind = "unread";
  // 言葉と逆の頼み方が会話にある時だけ言い直しとして添える（同じ向きの頼み方は添えない）
  if (!restate && kind === "all_location" && stationAsk) restate = stationAsk;
  if (!restate && kind === "all_station" && locationAsk) restate = locationAsk;
  return { kind, stations, places: [...new Set([...places, ...towns, ...parenWords])], unread, restate };
}

const KIND_JA: Record<AreaReadingKind, string> = {
  all_station: "全部駅", all_location: "全部区・市", mixed: "駅と区が混ざる", town: "町の語を含む（近くの駅で探す決まり）", unread: "言葉だけでは決まらない", none: "希望エリアなし",
};

/** ブレインへ渡す1行（例:「希望エリアの読み: 全部駅（堺筋本町・松屋町）」） */
export function areaReadingLine(r: AreaReading): string {
  if (r.kind === "none" && !r.restate) return "";
  const words = [...r.stations, ...r.places].slice(0, 8).join("・");
  const un = r.unread.length ? `・読めない語 ${r.unread.slice(0, 4).join("・")}` : "";
  return `希望エリアの読み: ${KIND_JA[r.kind]}${words ? `（${words}）` : ""}${un}${r.decided ? `・${r.decided}` : ""}${r.restate ? `・会話の言い直し「${r.restate}」（会話で決める）` : ""}`;
}

/** 読みが「全部駅」「全部区」で言い直しが無いのに、ブレインが要確認・逆の答えにした時の食い違い（記録だけ） */
export function areaReadingMismatch(r: AreaReading, d: { place: "location" | "station" | null; needs_check: boolean } | null): string | null {
  if (!d || r.restate || (r.kind !== "all_station" && r.kind !== "all_location")) return null;
  const want = r.kind === "all_station" ? "station" : "location";
  if (d.place && d.place !== want) return `読み ${want}・ブレイン ${d.place}`;
  if (d.needs_check) return `読み ${want}・ブレインは要確認`;
  return null;
}
