// app/lib/search-mode.ts — 検索の形（所在地／駅／段分け）の材料と、ブレインの決定の受け取り（純関数・DB/LLM なし・作業員L 2代目・2026-12-08）
//
// 竹内さん 12/08「所在地で検索するお客さんか・駅で検索するお客さんか・第一希望第二希望分けて検索するお客さんか、
//   ちゃんと条件や LINE から判断できるように…ブレイン筆頭に強化する」。
//   前提: 1人の1回の検索は所在地（区・町）か駅のどちらか一方（拡張はどちらか1つで検索する）。
//   決めるのはブレインの統括。ここの決定論の読みは「材料」だけ（手掛かりの言い回しを葉に細分化して並べる）。
//   確かでない時は要確認（竹内さんへ）にし、推測で埋めない。
//
// 線の引き方（search_audits 直近30日・2026-12-08 昼の軽い読み）:
//   客 約100人のうち 駅だけ 63・所在地だけ 29・両方 10。スタッフが1人の検索で形を切り替えたのは 9人。
//   その 9人の desired_area を下の規則に当てると、確かと出る 3人は全部スタッフと同じ（誤り 0）・残り 6人は要確認。
//   竹内さん 12/08 午後の決定（町の語・周辺は近くの駅・市は要確認）の後は 確か 2・要確認 7（町の語の1人はスタッフの所在地と違うが決定どおり駅）。
//   今の area_mode（line-webhook-text の推定）は 9人とも外れていた（例: 「寝屋川市・門真市・四條畷市」を駅・「鶴橋駅・玉造駅…」を所在地）。
//   → 混ざり（区と駅）・距離の言い方（「〇〇から車で30分」）・目印（「ミナミ」「商店街近く」）は決めずに要確認（スタッフも割れている）。
import { conditionLeafKey } from "./condition-map";
import { AREA_TOWN_WORDS, townWordWard } from "./area-town-words";

// 竹内さんの決定（12/08 午後・統括役から）: 町の語（堀江・ミナミ 等）と「〇〇周辺」は所在地ではなく近くの駅で探す（地域だと絞りすぎ）。
//   町→駅の表は作業員D が作る（その口から読む）。
// 竹内さんの決定（12/08 夕方・統括役から）: 市の名前（大阪市・八尾市 等）と「大阪市内」は所在地で探す（大阪市内＝大阪市の全区）。
//   会話の流れで駅が分かる時は駅（材料では駅の手掛かりと混ざる＝ブレインが会話で決める）。
/** 町の語の既定（作業員D の決め待ちの表＋ミナミ・キタ） */
export const DEFAULT_TOWN_WORDS: ReadonlySet<string> = new Set([...Object.keys(AREA_TOWN_WORDS), "ミナミ", "キタ"]);

export type SearchPlace = "location" | "station";
export type SearchModeValue = "location" | "station" | "tiered";

/** 手掛かりの言い回しの葉（細分化）。place は所在地か駅のどちらに寄せるか（null は寄せない＝要確認の元） */
export const SEARCH_MODE_CUES = {
  station_word: { ja: "〇〇駅", place: "station" },
  line_word: { ja: "〇〇線・沿線", place: "station" },
  // 2026-12-09 統括役の了承（B・12人を目で読んだ）: 駅近は「駅から歩ける部屋」の希望で、駅で探す人の印ではない＝票に入れない
  walk_from_station: { ja: "駅から徒歩・駅近（部屋の希望・検索の形の印ではない）", place: null },
  ward: { ja: "〇〇区", place: "location" },
  city: { ja: "〇〇市（所在地で探す・竹内さん 12/08）", place: "location" },
  city_wide: { ja: "〇〇市内（所在地＝その市の全区・竹内さん 12/08）", place: "location" },
  town: { ja: "町の語（堀江・新町・ミナミ など）＝近くの駅で探す", place: "station" },
  // 2026-12-26 作業員W2（竹内さんの決め 12/26・KB bd51a29b・問い d596a38e）: 柏里・野里・花川は所在地（西淀川区）で探す（area-town-words AREA_TOWN_WARDS の語だけ・決まりには広げない）
  town_ward: { ja: "所在地と決まった町の語（柏里・野里・花川＝西淀川区）", place: "location" },
  around: { ja: "〇〇周辺・付近・あたり＝近くの駅で探す", place: "station" },
  wide_area: { ja: "府内・どこでも・全域（範囲が決まらない）", place: null },
  distance_from: { ja: "〇〇から車で／徒歩で〇分", place: null },
  landmark: { ja: "ミナミ・キタ・商店街近く などの目印", place: null },
  commute: { ja: "職場・通勤", place: null },
  tier_word: { ja: "第一希望・第二希望・できれば・無理なら", place: null },
} as const satisfies Record<string, { ja: string; place: SearchPlace | null }>;
export type SearchModeCueKind = keyof typeof SEARCH_MODE_CUES;

/** 葉の鍵（地図の葉の下に cue を1段足す・covers の祖先の判定がそのまま効く） */
export function searchModeCueLeafKey(kind: SearchModeCueKind): string {
  return `${conditionLeafKey("search_mode", "words")}/cue=${kind}`;
}

export type SearchModeCue = { kind: SearchModeCueKind; text: string; from: "field" | "message"; ref: string };
export type SearchModeMaterial = {
  cues: SearchModeCue[];
  vote: { location: number; station: number };
  place: SearchPlace | null;
  tiered: boolean;
  candidate: SearchModeValue | null;
  certainty: "high" | "low";
  needs_check: boolean;
  why: string[];
  unknown_tokens: string[];
};

const SUFFIX_RE = /(周辺|付近|近辺|あたり|辺り|エリア|方面)$/;
const WIDE_RE = /(市内|府内|県内|区内|どこでも|全域)/;
const DIST_RE = /から.{0,6}?(車|徒歩|電車|自転車|バイク)?で?\s*[0-9０-９]+\s*分/;
const LANDMARK_RE = /商店街|スーパー|学校|病院|実家|公園/;
const TIER_RE = /(第[一1１二2２]希望|第[一1１二2２]志望|できれば.{0,20}(がいい|が良い|希望|で)|(無|な)ければ.{0,15}(でも|も可|でもいい|でも大丈夫|でもOK)|無理なら|厳しければ|妥協)/;
const WALK_RE = /駅(から|まで)?(徒歩|歩いて)|駅近|駅チカ/;
const COMMUTE_RE = /(職場|勤務先|会社|通勤|通学)/;

/** desired_area 等の言葉を区切る（括弧・中黒・読点・空白） */
export function splitAreaTokens(raw: string): string[] {
  return raw
    .split(/[,、・\/\s　（）()「」]+/)
    .map((t) => t.trim().replace(SUFFIX_RE, "").replace(/近く$/, ""))
    .filter((t) => t.length >= 2);
}

function classifyToken(t: string, knownTowns: ReadonlySet<string>, knownStations: ReadonlySet<string>): SearchModeCueKind | null {
  if (DIST_RE.test(t)) return "distance_from";
  if (/市内/.test(t)) return "city_wide";
  if (WIDE_RE.test(t)) return "wide_area";
  if (/^(JR|阪急|阪神|南海|近鉄|京阪|大阪メトロ|地下鉄)./.test(t)) return "station_word"; // 鉄道会社の頭（近鉄八尾 等）は駅
  if (LANDMARK_RE.test(t)) return "landmark";
  if (/駅$/.test(t)) return "station_word";
  if (/線$/.test(t)) return "line_word";
  if (/区$/.test(t)) return "ward";
  if (/市$/.test(t)) return "city";
  if (townWordWard(t)) return "town_ward"; // 竹内さんが所在地と決めた町の語（12/26）は近くの駅の町の語より先
  if (knownTowns.has(t)) return "town";
  if (knownStations.has(t)) return "station_word";
  return null;
}

/**
 * 材料を読む（決めない）。desired_area・town_names・その客の発言（id8 付き）・条件の段の数から、手掛かりの葉を並べて候補と確かさを出す。
 *   候補が確か（high）なのは、所在地か駅の片方だけに手掛かりがあり、距離・目印の言い方が無い時だけ。
 */
export function readSearchModeMaterial(input: {
  desired_area?: string | null;
  town_names?: ReadonlyArray<string> | null;
  messages?: ReadonlyArray<{ ref: string; text: string }>;
  tiers_count?: number | null;
  known_towns?: ReadonlySet<string>;
  known_stations?: ReadonlySet<string>;
}): SearchModeMaterial {
  const towns = input.known_towns ?? DEFAULT_TOWN_WORDS, stations = input.known_stations ?? new Set<string>();
  const cues: SearchModeCue[] = [], unknown: string[] = [];
  const area = (input.desired_area ?? "").trim();
  if (area) {
    // 距離の言い方は区切る前に全体で見る（「港区から車で30分」を区と読まない）
    const dist = area.match(DIST_RE);
    if (dist) cues.push({ kind: "distance_from", text: area, from: "field", ref: "desired_area" });
    // 2026-12-09 作業員L2: 区切りの書き損じ（/s ＝「s」と「/」で切っていた）を \s に直した（splitAreaTokens と同じ区切り）
    for (const raw of area.split(/[,、・\/\s　（）()「」]+/)) {
      const t = raw.trim().replace(SUFFIX_RE, "").replace(/近く$/, "");
      if (t.length < 2) continue;
      const around = t !== raw.trim() && !/近く$/.test(raw.trim()); // 「〇〇周辺」「〇〇あたり」（竹内さん 12/08: 近くの駅で探す）
      const k0 = classifyToken(t, towns, stations);
      const k: SearchModeCueKind | null = around && (k0 === null || k0 === "station_word") ? "around" : k0;
      if (k === "distance_from") continue; // 上で全体として1つ数えた
      if (dist && area.includes(`${t}から`)) continue; // 距離の起点は場所の手掛かりにしない
      if (k) cues.push({ kind: k, text: t, from: "field", ref: "desired_area" });
      else unknown.push(t);
    }
  }
  for (const t of input.town_names ?? []) if (t) cues.push({ kind: "town", text: t, from: "field", ref: "town_names" });
  for (const m of input.messages ?? []) {
    const s = m.text ?? "";
    const tier = s.match(TIER_RE);
    if (tier) cues.push({ kind: "tier_word", text: tier[0], from: "message", ref: m.ref });
    const walk = s.match(WALK_RE);
    if (walk) cues.push({ kind: "walk_from_station", text: walk[0], from: "message", ref: m.ref });
    const com = s.match(COMMUTE_RE);
    if (com) cues.push({ kind: "commute", text: com[0], from: "message", ref: m.ref });
  }
  const vote = { location: 0, station: 0 };
  for (const c of cues) {
    const p = SEARCH_MODE_CUES[c.kind].place;
    if (p) vote[p]++;
  }
  const why: string[] = [];
  const fuzzy = cues.some((c) => c.kind === "distance_from" || c.kind === "landmark");
  let place: SearchPlace | null = null;
  if (vote.location > 0 && vote.station > 0) why.push(`所在地と駅の手掛かりが混ざる（所在地 ${vote.location}・駅 ${vote.station}）`);
  else if (vote.location > 0) place = "location";
  else if (vote.station > 0) place = "station";
  else why.push("所在地か駅かの手掛かりが無い");
  if (fuzzy) why.push("距離か目印の言い方（範囲が決まらない）");
  const tiered = (input.tiers_count ?? 0) >= 2 || cues.some((c) => c.kind === "tier_word");
  if (tiered) why.push((input.tiers_count ?? 0) >= 2 ? `条件の段が ${input.tiers_count} つ` : "第一・第二の言い方");
  const certain = place !== null && !fuzzy;
  return {
    cues, vote, place, tiered,
    candidate: tiered ? "tiered" : place,
    certainty: certain ? "high" : "low",
    needs_check: !certain,
    why, unknown_tokens: unknown,
  };
}

/** ブレインへ渡す1行（材料だけ・決めるのはブレイン） */
export function searchModeMaterialLine(m: SearchModeMaterial, maxCues = 6): string {
  const ja = { location: "所在地", station: "駅", tiered: "段分け" } as const;
  const cues = m.cues.slice(0, maxCues).map((c) => `${SEARCH_MODE_CUES[c.kind].ja}「${c.text}」(${c.ref})`).join("・");
  const cand = m.candidate ? ja[m.candidate] + (m.tiered && m.place ? `（${ja[m.place]}）` : "") : "未定";
  return `検索の形の材料: 候補 ${cand}・確かさ ${m.certainty === "high" ? "高" : "低"}${m.needs_check ? "（要確認）" : ""}${m.why.length ? `・${m.why.join("・")}` : ""}${cues ? `・手掛かり ${cues}` : ""}`;
}

export type SearchModeDecision = {
  mode: SearchModeValue;
  place: SearchPlace | null;
  basis: Array<{ kind: "quote" | "field"; text: string; ref: string }>;
  certainty: "high" | "low";
  needs_check: boolean;
  decided_by: "brain";
};

/**
 * ブレインの出力を受け取る（形の確かめだけ）。根拠の無い決定・材料と食い違う「確か」は要確認に下げる（推測で埋めない）。
 *   raw: { mode, place?, basis:[{kind,text,ref}], certainty }
 */
export function acceptBrainSearchMode(raw: unknown, material: SearchModeMaterial | null): SearchModeDecision | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const mode = r.mode;
  if (mode !== "location" && mode !== "station" && mode !== "tiered") return null;
  const place = r.place === "location" || r.place === "station" ? r.place : mode === "tiered" ? null : mode;
  const basis = Array.isArray(r.basis)
    ? (r.basis as unknown[]).flatMap((b) => {
        const o = b as Record<string, unknown> | null;
        if (!o || (o.kind !== "quote" && o.kind !== "field") || typeof o.text !== "string" || !o.text.trim() || typeof o.ref !== "string") return [];
        return [{ kind: o.kind as "quote" | "field", text: o.text.trim().slice(0, 120), ref: o.ref.slice(0, 40) }];
      })
    : [];
  let certainty: "high" | "low" = r.certainty === "high" ? "high" : "low";
  if (basis.length === 0) certainty = "low";
  // 材料が「所在地／駅」と確かに言っているのにブレインが逆の場所を確かと言う時は、要確認に下げる（片方の読み違い）
  if (material && material.certainty === "high" && material.place && place && material.place !== place) certainty = "low";
  return { mode, place, basis, certainty, needs_check: certainty !== "high", decided_by: "brain" };
}

/** 決定とスタッフが実際に検索した形（search_audits.area_mode）の一致（毎朝の物差し）。要確認・形が無い時は数えない（null） */
export function searchModeMatchesStaff(d: Pick<SearchModeDecision, "place" | "needs_check"> | null, staffAreaMode: string | null | undefined): boolean | null {
  if (!d || d.needs_check || !d.place) return null;
  const staff = staffAreaMode === "ward" ? "location" : staffAreaMode === "station" ? "station" : null;
  if (!staff) return null;
  return d.place === staff;
}
