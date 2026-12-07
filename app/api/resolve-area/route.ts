import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import Anthropic from "@anthropic-ai/sdk";
// 2026-09-29 API 費用の調査: 地域の解釈の Haiku（7日で751回・$2.3・キャッシュ最低長未満で命中0）が名前なしだった → 名札だけ付ける
import { sumoraLlmMarks } from "@/app/lib/llm-usage-recorder";
import OpenAI from "openai";
// 2026-10-02 ⑯ 「なんば・梅田に出やすい」は LLM の前に静的な路線図で決める（電車15分・乗換なし／タクシーの目安 直線5km＝竹内さんの決定）
import { readRelativeArea, readRideAsks, extLines, type AreaPlan } from "@/app/lib/osaka-area-profile";
import { customerAreaPlan } from "@/app/lib/area-want";
import { validTiersPlan } from "@/app/lib/tiers-area-plan";
import { normStation } from "@/app/lib/osaka-geo";
import { splitKnownStations, lookupNames, tokensForLlm, isPureList } from "@/app/lib/resolve-area-known";
import { stagedOn } from "@/app/lib/switch-stage";
/** 2026-12-05 作業員D: 名簿に当たる駅は LLM の前に決まった計算で（既定 all・off で今まで通り全文を LLM に） */
const resolveKnownFirstOn = () => stagedOn("RESOLVE_AREA_KNOWN_FIRST", process.env, { kind: "all" });
import { desiredKeys, loadSearchKnowledge } from "@/app/lib/property-search-knowledge-server";
import { cityAllWards, isCityNameNotStation } from "@/app/lib/city-all-wards";
import { callDeepSeek } from "@/app/lib/vision-alt-provider";

const _openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

async function getEmbedding(text: string): Promise<number[] | null> {
  try {
    const res = await _openai.embeddings.create({
      model: "text-embedding-3-small",
      input: text,
    });
    return res.data[0].embedding;
  } catch (e) {
    console.warn("[resolve-area] embedding error:", e instanceof Error ? e.message : e);
    return null;
  }
}

export const maxDuration = 30;

// ── 路線マスタ（line_meta テーブルからDB取得・1時間キャッシュ）────────────
interface LineMaps {
  routeMap: Record<string, string>;     // internal_name → realpro_route_id
  aliasMap: Record<string, string>;     // alias → internal_name
  itandiMap: Record<string, string[]>;  // internal_name → itandi_names[]
  reinsMap: Record<string, string>;     // internal_name → reins_name
}
// Promise coalescing: キャッシュ失効直後の並行リクエストが全て同一Promiseを共有する（スタンピード防止）
let _lineMapsPromise: Promise<LineMaps> | null = null;
let _lineMapsExpiry = 0;

// ── line_stations キャッシュ（1時間）────────────────────────────────────────
// byLine: line_name → 順序付き駅名配列（order_idx 昇順）
// byStation: station_name → [{line, idx}] （逆引き用・隣接駅展開に使用）
interface LineStationsCache {
  byLine: Record<string, string[]>;
  byStation: Record<string, Array<{ line: string; idx: number }>>;
}
// Promise coalescing: キャッシュ失効直後の並行リクエストが全て同一Promiseを共有する（スタンピード防止）
let _lineStationsPromise: Promise<LineStationsCache> | null = null;
let _lineStationsExpiry = 0;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function getLineStations(db: any): Promise<LineStationsCache> {
  const now = Date.now();
  if (_lineStationsPromise && now < _lineStationsExpiry) return _lineStationsPromise;
  _lineStationsExpiry = now + 60 * 60 * 1000;
  _lineStationsPromise = (async () => {
    const { data: rows } = await db
      .from("line_stations")
      .select("line_name, station_name, order_idx")
      .order("line_name")
      .order("order_idx");
    const byLine: Record<string, string[]> = {};
    const byStation: Record<string, Array<{ line: string; idx: number }>> = {};
    for (const row of (rows ?? [])) {
      if (!byLine[row.line_name]) byLine[row.line_name] = [];
      const idx = byLine[row.line_name].length;
      byLine[row.line_name].push(row.station_name);
      if (!byStation[row.station_name]) byStation[row.station_name] = [];
      byStation[row.station_name].push({ line: row.line_name, idx });
    }
    return { byLine, byStation };
  })().catch(e => {
    _lineStationsPromise = null; // エラー時はリセットして次回再試行を許可
    throw e;
  });
  return _lineStationsPromise;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function getLineMaps(db: any): Promise<LineMaps> {
  const now = Date.now();
  if (_lineMapsPromise && now < _lineMapsExpiry) return _lineMapsPromise;
  _lineMapsExpiry = now + 60 * 60 * 1000;
  _lineMapsPromise = (async () => {
    const { data: rows } = await db
      .from("line_meta")
      .select("internal_name, realpro_route_id, itandi_names, reins_name, aliases");
    const maps: LineMaps = { routeMap: {}, aliasMap: {}, itandiMap: {}, reinsMap: {} };
    for (const row of (rows ?? []) as Array<{
      internal_name: string; realpro_route_id: string | null;
      itandi_names: string[]; reins_name: string | null; aliases: string[];
    }>) {
      const name = row.internal_name;
      if (row.realpro_route_id) maps.routeMap[name] = row.realpro_route_id;
      if (row.itandi_names?.length) maps.itandiMap[name] = row.itandi_names;
      if (row.reins_name) maps.reinsMap[name] = row.reins_name;
      for (const alias of (row.aliases ?? [])) maps.aliasMap[alias] = name;
    }
    return maps;
  })().catch(e => {
    _lineMapsPromise = null; // エラー時はリセットして次回再試行を許可
    throw e;
  });
  return _lineMapsPromise;
}


const WARD_CODE_MAP: Record<string, string> = {
  "大阪市都島区":"27102","大阪市福島区":"27103","大阪市此花区":"27104",
  "大阪市西区":"27106","大阪市港区":"27107","大阪市大正区":"27108",
  "大阪市天王寺区":"27109","大阪市浪速区":"27111","大阪市西淀川区":"27113",
  "大阪市東淀川区":"27114","大阪市東成区":"27115","大阪市生野区":"27116",
  "大阪市旭区":"27117","大阪市城東区":"27118","大阪市阿倍野区":"27119",
  "大阪市住吉区":"27120","大阪市東住吉区":"27121","大阪市西成区":"27122",
  "大阪市淀川区":"27123","大阪市鶴見区":"27124","大阪市住之江区":"27125",
  "大阪市平野区":"27126","大阪市北区":"27127","大阪市中央区":"27128",
  "堺市堺区":"27141","堺市中区":"27142","堺市東区":"27143",
  "堺市西区":"27144","堺市南区":"27145","堺市北区":"27146","堺市美原区":"27147",
  "豊中市":"27203","池田市":"27204","吹田市":"27205","高槻市":"27207",
  "守口市":"27209","枚方市":"27210","茨木市":"27211","八尾市":"27212",
  "寝屋川市":"27215","東大阪市":"27227","門真市":"27223","摂津市":"27224",
  "岸和田市":"27202","泉大津市":"27206","貝塚市":"27208","泉佐野市":"27213",
  "富田林市":"27214","河内長野市":"27216","松原市":"27217","大東市":"27218",
  "和泉市":"27219","箕面市":"27220","柏原市":"27221","羽曳野市":"27222",
  "藤井寺市":"27226","大阪狭山市":"27231","泉南市":"27228",
  "四條畷市":"27229","交野市":"27230","阪南市":"27232",
};

// 物理的に同一の乗り換えエリアだが異なる駅名を持つ接続マップ
// BFS展開時に異名駅を自動接続するために使用（梅田/大阪 complex、なんば complex 等）
const TRANSFER_CONNECTIONS: Record<string, string[]> = {
  // 梅田エリア（御堂筋線/四つ橋線/谷町線/阪急・阪神/JR）
  "梅田":          ["大阪梅田", "大阪", "西梅田", "東梅田"],
  "大阪梅田":      ["梅田", "大阪", "西梅田", "東梅田"],
  "大阪":          ["梅田", "大阪梅田", "西梅田", "東梅田", "北新地"],
  "西梅田":        ["梅田", "大阪梅田", "大阪", "東梅田", "北新地"],
  "東梅田":        ["梅田", "大阪梅田", "大阪", "西梅田"],
  "北新地":        ["大阪", "西梅田"],
  // なんばエリア（御堂筋線/四つ橋線/千日前線/南海/近鉄/阪神なんば線/JR）
  "なんば":        ["難波", "大阪難波", "JR難波"],
  "難波":          ["なんば", "大阪難波", "JR難波"],
  "大阪難波":      ["なんば", "難波", "JR難波"],
  "JR難波":        ["なんば", "難波", "大阪難波"],
  // 天王寺エリア（JR/Metro ↔ 近鉄）
  "天王寺":        ["大阪阿部野橋"],
  "大阪阿部野橋":  ["天王寺"],
};

// ── 概念的広域地名 → 大阪府の市区名（resolve-search-conditions/route.ts と同期維持）──
const CONCEPT_AREA_MAP: Record<string, string[]> = {
  "北摂": ["豊中市","吹田市","茨木市","高槻市","池田市","箕面市","摂津市"],
  "河内": ["東大阪市","八尾市","大東市","四條畷市","柏原市","松原市","大阪狭山市","富田林市","河内長野市","羽曳野市","藤井寺市"],
  "南河内": ["富田林市","河内長野市","羽曳野市","藤井寺市","大阪狭山市","柏原市"],
  "泉州": ["堺市堺区","堺市北区","堺市西区","堺市中区","堺市東区","堺市南区","堺市美原区","岸和田市","泉大津市","貝塚市","泉佐野市","泉南市","阪南市","和泉市"],
  "なんば": ["大阪市中央区","大阪市浪速区","大阪市西区"],
  "難波":   ["大阪市中央区","大阪市浪速区","大阪市西区"],
  "ミナミ": ["大阪市中央区","大阪市浪速区","大阪市西区"],
  "梅田":   ["大阪市北区","大阪市福島区"],
  "キタ":   ["大阪市北区","大阪市福島区"],
  "心斎橋": ["大阪市中央区"],
  "本町":   ["大阪市中央区"],
  "天王寺": ["大阪市天王寺区","大阪市阿倍野区"],
  "新大阪": ["大阪市淀川区","大阪市東淀川区"],
  "大阪市内": [
    "大阪市都島区","大阪市福島区","大阪市此花区","大阪市西区","大阪市港区","大阪市大正区",
    "大阪市天王寺区","大阪市浪速区","大阪市西淀川区","大阪市東淀川区","大阪市東成区",
    "大阪市生野区","大阪市旭区","大阪市城東区","大阪市阿倍野区","大阪市住吉区",
    "大阪市東住吉区","大阪市西成区","大阪市淀川区","大阪市鶴見区","大阪市住之江区",
    "大阪市平野区","大阪市北区","大阪市中央区",
  ],
};

// 路線名を内部正式名に解決（line_meta.internal_name 形式に変換）
function resolveLineInternal(name: string, maps: LineMaps): string | null {
  if (maps.routeMap[name]) return name;
  if (maps.aliasMap[name]) return maps.aliasMap[name];
  const normalized = name
    .replace(/^大阪メトロ/, "大阪市高速軌道")
    .replace(/^地下鉄/, "大阪市高速軌道")
    .replace("大阪市高速電気軌道", "大阪市高速軌道");
  if (maps.routeMap[normalized]) return normalized;
  const hit = Object.keys(maps.routeMap).find(
    k => k.endsWith(name) || name.endsWith(k) || (name.length >= 4 && k.includes(name.slice(-3)))
  );
  return hit || null;
}

// エリア文字列を駅名・地名トークンに分解（parseAreaTokens の簡易版）
function parseTokens(area: string): string[] {
  let expanded = area;
  // 「枚方周辺（高槻、茨木、吹田...）」→「枚方,高槻,茨木,吹田,...」に展開（括弧除去より先に処理）
  expanded = expanded.replace(
    /([^\s,、・\/（(]{1,10})(?:周辺|近辺|付近|あたり|エリア)[（(]([^)）]{2,})[）)]/g,
    (_, center, subList) => {
      const items = subList.replace(/等$|など$|その他$/, "").split(/[,、・\/\s]+/).map((s: string) => s.trim()).filter(Boolean);
      return [center, ...items].join(",");
    }
  );
  return expanded
    .replace(/（[^）]*）/g, "")
    .replace(/\([^)]*\)/g, "")
    .replace(/第[一二三]希望[：:]/g, " ")
    .split(/[、・,\/\s　〜～]+|又は|もしくは/)
    .map(t =>
      t.replace(/^[^:]+:/, "")
        .replace(/駅|周辺|付近|近く|近辺|沿線|エリア|あたり/g, "")
        .replace(/以南$|以北$|以西$|以東$/, "")
        .trim()
    )
    .filter(t => t.length >= 2);
}

// 路線→itandi路線名リストに変換
function toItandiNames(internal: string, maps: LineMaps): string[] {
  return maps.itandiMap[internal] ?? [];
}

// ── DeepSeek返却駅名の表記ゆれ正規化（ヶ/ケ混在・スペース等） ──────────────
// 日本の駅名で頻出する表記ゆれをDBの表記に統一する
function normalizeStationName(name: string): string {
  return name
    .replace(/ヶ/g, "ケ")       // 三国ヶ丘 → 三国ケ丘
    .replace(/ガ(?=丘|原|台)/g, "ケ") // ヶ由来のガ表記
    .replace(/\s+/g, "")        // スペース除去
    .replace(/　/g, "")         // 全角スペース除去
    .trim();
}

// DeepSeekが返した駅名をDB既知駅名リストとファジーマッチ
// 完全一致 → そのまま / 表記ゆれ一致 → DB表記に補正 / 不一致 → null（除外）
function fuzzyResolveStation(name: string, knownStations: Set<string>, normalizedMap: Map<string, string>): string | null {
  if (knownStations.has(name)) return name;
  const normalized = normalizeStationName(name);
  return normalizedMap.get(normalized) ?? null;
}

// knownStations配列から正規化マップを構築（一度だけ生成してキャッシュ用途にも使える）
function buildNormalizedMap(knownStations: string[]): { set: Set<string>; map: Map<string, string> } {
  const set = new Set(knownStations);
  const map = new Map<string, string>();
  for (const s of knownStations) {
    const n = normalizeStationName(s);
    if (!map.has(n)) map.set(n, s); // 正規化後の表記 → DB正式表記
  }
  return { set, map };
}

// DB の line_stations + order_idx を使って基準駅からN分圏内の駅をBFSで展開
// 乗り換え対応: 複数路線の接続駅・TRANSFER_CONNECTIONS の異名駅を経由してさらに展開
// 乗り換え時間ペナルティ: 5分（梅田 complex 等の構内移動時間を考慮）
// DB にない かつ TRANSFER_CONNECTIONS にもない駅 → [] を返し呼び出し元で DeepSeek フォールバック
function resolveNearbyFromDB(
  baseStation: string,
  minutes: number,
  lsc: LineStationsCache,
): string[] {
  const TRANSFER_PENALTY = 5;
  const MIN_PER_STATION = 2.5; // 大阪の電車: 1駅あたり平均 2〜3分

  if (!(baseStation in lsc.byStation) && !(baseStation in TRANSFER_CONNECTIONS)) return [];

  const nearby = new Set<string>();
  const queued = new Set<string>([baseStation]);
  const queue: Array<[string, number]> = [[baseStation, minutes]];

  // 出発駅自体の異名接続先（梅田→大阪梅田・大阪 等）も初期キューに追加
  for (const alias of TRANSFER_CONNECTIONS[baseStation] ?? []) {
    nearby.add(alias);
    if (!queued.has(alias)) {
      queued.add(alias);
      queue.push([alias, minutes - TRANSFER_PENALTY]);
    }
  }

  while (queue.length > 0) {
    const [station, budget] = queue.shift()!;
    if (budget <= 0) continue;

    const stationLines = lsc.byStation[station] ?? [];
    const hopCount = Math.floor(budget / MIN_PER_STATION);

    for (const { line, idx } of stationLines) {
      const stationsOnLine = lsc.byLine[line] ?? [];
      const from = Math.max(0, idx - hopCount);
      const to   = Math.min(stationsOnLine.length - 1, idx + hopCount);

      for (let i = from; i <= to; i++) {
        const s = stationsOnLine[i];
        if (s !== baseStation) nearby.add(s);

        const distMinutes = Math.abs(i - idx) * MIN_PER_STATION;
        const afterTransfer = budget - distMinutes - TRANSFER_PENALTY;

        // 乗り換え可能駅（複数路線 or 異名接続あり）をBFSキューへ
        if (afterTransfer > 0 && !queued.has(s)) {
          const sLineCount = (lsc.byStation[s] ?? []).length;
          const hasAliases = (TRANSFER_CONNECTIONS[s] ?? []).length > 0;
          if (sLineCount > 1 || hasAliases) {
            queued.add(s);
            queue.push([s, afterTransfer]);
          }
        }

        // 異名乗り換え先もnearbyに追加 + 残り予算でキューへ
        for (const alias of TRANSFER_CONNECTIONS[s] ?? []) {
          nearby.add(alias);
          if (afterTransfer > 0 && !queued.has(alias)) {
            queued.add(alias);
            queue.push([alias, afterTransfer]);
          }
        }
      }
    }
  }

  return [...nearby];
}

// DeepSeek に「〜まで〜分で行ける駅」を問い合わせ（DB展開の補完フォールバック用）
// knownStations を渡すと「このリスト内のみ返すこと」としてハルシネーションを抑制する
// lineContext を渡すと路線順序の構造知識も与えられる（DB に駅があれば部分的に構築可能）
async function resolveNearbyWithDeepSeek(
  station: string,
  minutes: number,
  knownStations: string[] = [],
  lineContext: string = "",
): Promise<string[]> {
  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey) return [];
  try {
    const whitelist = knownStations.length > 0
      ? `\n必ず以下のリスト内の駅名のみ返してください（このリストにない駅名は返さないこと）:\n[${knownStations.slice(0, 200).join(", ")}]`
      : "\n大阪府内の駅のみ対象。架空の駅名は絶対に含めないこと。";
    const contextNote = lineContext ? `\n\n参考（路線・駅の順序情報）:\n${lineContext}` : "";
    // タイムアウト: Chrome拡張の15秒枠内に収めるため9秒に制限
    // (Claude NL抽出~3秒 + DeepSeek~9秒 + バッファ3秒 = 15秒以内)
    // 2026-11-23 作業員G（台帳 #599）: 直の fetch をやめて callDeepSeek を通す（費用の記録が残る）。中身・時間・温度は今と同じ（推論の指定は送らない＝effort ""）
    const ds = await callDeepSeek(null,
      `大阪府で「${station}駅」から電車で${minutes}分以内（乗り換え含む）に行ける主要な駅を列挙してください。${whitelist}${contextNote}\nJSONの配列形式のみで返してください: ["駅名1", "駅名2", ...]\n駅名には「駅」を付けないでください。10〜20駅程度。`,
      { apiKey, model: "deepseek-chat", maxTokens: 300, timeoutMs: 9_000, effort: "", temperature: 0 });
    if (!ds) return [];
    const raw = ds.text;
    const match = raw.replace(/```json?\s*/gi, "").replace(/```\s*/g, "").trim().match(/\[[\s\S]*\]/);
    if (!match) return [];
    const parsed = JSON.parse(match[0]) as unknown[];
    const rawNames = parsed.filter((s): s is string => typeof s === "string" && s.length > 0);
    // ファジーマッチ: 表記ゆれ(ヶ→ケ等)をDB表記に補正し、不一致駅を除外
    if (knownStations.length > 0) {
      const { set, map } = buildNormalizedMap(knownStations);
      const resolved = rawNames.map(n => fuzzyResolveStation(n, set, map)).filter((s): s is string => s !== null);
      if (resolved.length < rawNames.length) {
        console.log(`[resolve-area] DeepSeek駅名補正: ${rawNames.length}件→${resolved.length}件 (${rawNames.filter(n => !resolved.includes(n)).join(",")} を除外)`);
      }
      return resolved;
    }
    return rawNames;
  } catch (e) {
    console.warn("[resolve-area] DeepSeek nearby error:", e instanceof Error ? e.message : e);
    return [];
  }
}

// 自転車N分圏内の駅・区名をDeepSeekで取得（電車路線に依存しない距離ベース展開）
// lsc を受け取り、既知駅名ホワイトリストを渡すことでハルシネーションを抑制
async function resolveNearbyByBicycle(
  baseStation: string,
  minutes: number,
  lsc: LineStationsCache,
): Promise<{ stations: string[]; wards: string[] }> {
  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey) return { stations: [], wards: [] };
  try {
    const knownStations = Object.keys(lsc.byStation);
    const stationWhitelist = knownStations.length > 0
      ? `\n駅名は必ず以下のリスト内のみ使用してください:\n[${knownStations.slice(0, 300).join(", ")}]`
      : "";
    // 2026-11-23 作業員G（#599）: callDeepSeek を通す（中身・時間は今と同じ・温度の指定なしも同じ）
    const ds = await callDeepSeek(null,
      `大阪府で「${baseStation}駅」から自転車で${minutes}分以内に行ける大阪府内の駅・エリアを列挙してください。\n自転車移動のため路線ではなく距離・時間で判断してください。${stationWhitelist}\nJSONのみ: {"stations":["駅名（駅なし）"],"wards":["大阪市〇〇区"]}\n駅名5〜15件・区名3〜8件程度。架空の駅・区は含めないこと。`,
      { apiKey, model: "deepseek-chat", maxTokens: 300, timeoutMs: 9_000, effort: "" });
    if (!ds) return { stations: [], wards: [] };
    const text = ds.text;
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) return { stations: [], wards: [] };
    const parsed = JSON.parse(match[0]) as { stations?: unknown[]; wards?: unknown[] };
    const rawStations = (parsed.stations ?? []).filter((s): s is string => typeof s === "string" && s.length > 0);
    // ファジーマッチ: 表記ゆれ補正 + DB存在確認
    const { set, map } = buildNormalizedMap(knownStations);
    const resolvedStations = rawStations.map(n => fuzzyResolveStation(n, set, map)).filter((s): s is string => s !== null);
    return {
      stations: resolvedStations,
      wards:    (parsed.wards ?? []).filter((w): w is string => typeof w === "string" && w in WARD_CODE_MAP),
    };
  } catch (e) {
    console.warn("[resolve-area] DeepSeek bicycle error:", e instanceof Error ? e.message : e);
    return { stations: [], wards: [] };
  }
}

// 乗り換え制約 → DB（byStation + byLine）で到達可能路線をBFSで展開（ハルシネーション完全排除）
// maxTransfers=0: base_station の直通路線のみ
// maxTransfers=1: 1回乗り換えで到達できる全路線
// maxTransfers=2: 2回乗り換えで到達できる全路線（大阪全域カバー）
// TRANSFER_CONNECTIONS の異名駅（梅田↔大阪梅田 等）も展開対象に含める
function resolveTransferLinesFromDB(
  baseStation: string,
  maxTransfers: number,
  lsc: LineStationsCache,
): string[] {
  const reachableLines = new Set<string>();

  // 出発駅 + 異名接続駅の直通路線を起点として収集
  const seedStations = [baseStation, ...(TRANSFER_CONNECTIONS[baseStation] ?? [])];
  for (const s of seedStations) {
    for (const { line } of (lsc.byStation[s] ?? [])) reachableLines.add(line);
  }

  if (maxTransfers === 0) return [...reachableLines];

  // N回乗り換え分だけ展開（各ラウンドで既存路線の全駅→接続路線を追加）
  for (let t = 0; t < maxTransfers; t++) {
    for (const line of [...reachableLines]) {
      for (const station of (lsc.byLine[line] ?? [])) {
        for (const { line: l2 } of (lsc.byStation[station] ?? [])) reachableLines.add(l2);
        for (const alias of TRANSFER_CONNECTIONS[station] ?? []) {
          for (const { line: l2 } of (lsc.byStation[alias] ?? [])) reachableLines.add(l2);
        }
      }
    }
  }

  return [...reachableLines];
}

// 乗り換え制約 → DeepSeek で路線名リストを取得し resolveLineInternal フィルタ適用
// ※ DB（resolveTransferLinesFromDB）で結果が得られた場合は呼ばれない
// ※ 既知路線名リストを渡すことで架空路線名のハルシネーションを抑制
async function resolveTransferLinesWithDeepSeek(baseStation: string, maxTransfers: number, maps: LineMaps): Promise<string[]> {
  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey) return [];
  try {
    const condition = maxTransfers === 0 ? "乗り換えなし（直通のみ）" : `乗り換え${maxTransfers}回以内`;
    const knownLines = Object.keys(maps.routeMap);
    const lineWhitelist = knownLines.length > 0
      ? `\n必ず以下のリスト内の路線名のみ返してください:\n[${knownLines.join(", ")}]`
      : "\n大阪府内の路線のみ対象。";
    // 2026-11-23 作業員G（#599）: callDeepSeek を通す（中身・時間・温度は今と同じ）
    const ds = await callDeepSeek(null,
      `大阪府で「${baseStation}駅」から${condition}で行ける路線名を列挙してください。${lineWhitelist}\nJSONの配列形式のみで返してください: ["路線名1", "路線名2", ...]\n10路線程度。`,
      { apiKey, model: "deepseek-chat", maxTokens: 200, timeoutMs: 8_000, effort: "", temperature: 0 });
    if (!ds) return [];
    const raw = ds.text;
    const match = raw.replace(/```json?\s*/gi, "").replace(/```\s*/g, "").trim().match(/\[[\s\S]*\]/);
    if (!match) return [];
    const parsed = JSON.parse(match[0]) as unknown[];
    const lineNames = parsed.filter((s): s is string => typeof s === "string" && s.length > 0);
    // resolveLineInternal でフィルタリング（ハルシネーション耐性）
    return lineNames.map(n => resolveLineInternal(n, maps)).filter((n): n is string => n !== null);
  } catch (e) {
    if (process.env.NODE_ENV !== "production") console.warn("[resolve-area] DeepSeek transfer error:", e instanceof Error ? e.message : e);
    return [];
  }
}

// ひらがな・略称・口語表現 → 正式駅名/市区名に正規化（スペース/「・」区切りで返す）
// 例: "なんば" → "難波", "天六" → "天神橋筋六丁目", "北摂あたり" → "豊中市・吹田市・茨木市"
async function normalizeAreaWithDeepSeek(desired_area: string): Promise<string | null> {
  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey) return null;
  try {
    // 2026-11-23 作業員G（#599）: callDeepSeek を通す（中身・時間・温度は今と同じ）
    const ds = await callDeepSeek(null,
      `大阪府の不動産検索用エリア入力を正規化してください。\n` +
      `ひらがな・略称・口語表現を正式な駅名または行政地名に変換し、スペースまたは「・」区切りで出力してください。\n` +
      `変換できない部分（通勤時間等）はそのまま保持してください。\n` +
      `変換例: "なんば"→"難波", "天六"→"天神橋筋六丁目", "うめだ"→"梅田", "てんのうじ"→"天王寺"\n` +
      `テキストのみ出力（説明不要）。\n\nエリア: "${desired_area}"`,
      { apiKey, model: "deepseek-chat", maxTokens: 100, timeoutMs: 8_000, effort: "", temperature: 0 });
    return ds?.text || null;
  } catch (e) {
    console.warn("[resolve-area] DeepSeek normalize error:", e instanceof Error ? e.message : e);
    return null;
  }
}

// 駅名リスト → station_map / line_stations 一括照合（最大2往復固定）
// → result に route_ids / itandi.line_names+station_names / reins.station_pairs を全反映
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function resolveStationsFromList(
  stations: string[],
  result: ResolveAreaResponse,
  db: any,
  maps: LineMaps
): Promise<void> {
  const unresolved = stations.filter(s => !result.realpro.station_names.includes(s));
  if (unresolved.length === 0) return;

  // 1往復目: station_map 一括取得
  const { data: smRows } = await db
    .from("station_map")
    .select("token, ward, realpro_lines, itandi_lines, reins_line")
    .in("token", unresolved)
    .neq("source", "unknown");

  const resolved = new Set<string>();
  for (const row of (smRows || [])) {
    if ((row.realpro_lines?.length ?? 0) === 0) continue;
    result.realpro.station_names.push(row.token);
    resolved.add(row.token);

    // realpro: route_ids
    for (const line of (row.realpro_lines ?? [])) {
      const rid = maps.routeMap[line];
      if (rid && !result.realpro.route_ids.includes(rid)) result.realpro.route_ids.push(rid);
    }

    // itandi: itandi_linesカラムが空の場合は realpro_lines → maps.itandiMap でリアルタイム変換
    if (!result.itandi.station_names.includes(row.token)) result.itandi.station_names.push(row.token);
    const itandiLines: string[] = (row.itandi_lines?.length ?? 0) > 0
      ? row.itandi_lines
      : (row.realpro_lines ?? []).flatMap((l: string) => maps.itandiMap[l] ?? []);
    for (const line of itandiLines) {
      if (!result.itandi.line_names.includes(line)) result.itandi.line_names.push(line);
    }

    // reins: reins_lineカラムが空の場合は realpro_lines → maps.reinsMap でリアルタイム変換
    const reinsLine: string | null = row.reins_line
      ?? (row.realpro_lines ?? []).map((l: string) => maps.reinsMap[l]).find(Boolean)
      ?? null;
    if (reinsLine && !result.reins.station_pairs.some((p: { station: string | null }) => p.station === row.token)) {
      const nullIdx = result.reins.station_pairs.findIndex(
        (p: { line: string; station: string | null }) => p.line === reinsLine && p.station === null
      );
      if (nullIdx >= 0) {
        result.reins.station_pairs[nullIdx] = { line: reinsLine, station: row.token };
      } else {
        result.reins.station_pairs.push({ line: reinsLine, station: row.token });
      }
    }
  }

  // 2往復目: line_stations フォールバック（station_map 未登録）
  const stillUnresolved = unresolved.filter(s => !resolved.has(s));
  if (stillUnresolved.length === 0) return;

  const { data: lsFallback } = await db
    .from("line_stations")
    .select("line_name, station_name")
    .in("station_name", stillUnresolved)
    .limit(stillUnresolved.length * 5);

  const byStation: Record<string, string[]> = {};
  for (const row of (lsFallback || [])) {
    if (!byStation[row.station_name]) byStation[row.station_name] = [];
    byStation[row.station_name].push(row.line_name);
  }

  const toUpsert: Array<{
    token: string; ward: string; realpro_lines: string[];
    itandi_lines: string[]; reins_line: string | null; confidence: number; source: string;
  }> = [];
  for (const [stName, lines] of Object.entries(byStation)) {
    const uniqueLines = [...new Set(lines)];
    result.realpro.station_names.push(stName);
    if (!result.itandi.station_names.includes(stName)) result.itandi.station_names.push(stName);
    for (const line of uniqueLines) {
      const rid = maps.routeMap[line];
      if (rid && !result.realpro.route_ids.includes(rid)) result.realpro.route_ids.push(rid);
    }
    const iLines = uniqueLines.flatMap(l => toItandiNames(l, maps));
    iLines.forEach(n => { if (!result.itandi.line_names.includes(n)) result.itandi.line_names.push(n); });
    const rLine = maps.reinsMap[uniqueLines[0]] ?? null;
    if (rLine && !result.reins.station_pairs.some(p => p.station === stName)) {
      result.reins.station_pairs.push({ line: rLine, station: stName });
    }
    const newSt = { token: stName, ward: "", realpro_lines: uniqueLines, itandi_lines: iLines, reins_line: rLine };
    result.new_stations.push(newSt);
    toUpsert.push({ ...newSt, confidence: 80, source: "resolve-area-nl" });
  }
  if (toUpsert.length > 0) {
    await db.from("station_map").upsert(toUpsert, { onConflict: "token" });
  }
}

// ベクトル類似度検索: station_map / region_map から最近傍を返す
// embedding が null の行はスキップされる（バッチ済み行のみヒット）
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function vectorSearchStation(query: string, db: any, maps: LineMaps, result: ResolveAreaResponse): Promise<void> {
  const vec = await getEmbedding(query);
  if (!vec) return;

  const vecStr = JSON.stringify(vec);

  // station_map ベクトル検索（コサイン類似度 >= 0.82）
  const { data: smHits } = await db.rpc("match_station_map", {
    query_embedding: vecStr,
    match_threshold: 0.82,
    match_count: 5,
  });

  for (const row of (smHits ?? []) as Array<{
    token: string; ward: string | null;
    realpro_lines: string[]; itandi_lines: string[]; reins_line: string | null;
    similarity: number;
  }>) {
    if (result.realpro.station_names.includes(row.token)) continue;
    if ((row.realpro_lines?.length ?? 0) === 0) continue;
    result.realpro.station_names.push(row.token);
    if (!result.itandi.station_names.includes(row.token)) result.itandi.station_names.push(row.token);
    for (const line of (row.realpro_lines ?? [])) {
      const rid = maps.routeMap[line];
      if (rid && !result.realpro.route_ids.includes(rid)) result.realpro.route_ids.push(rid);
    }
    // itandi: itandi_linesカラムが空の場合は realpro_lines → maps.itandiMap でリアルタイム変換
    const vsItandiLines: string[] = (row.itandi_lines?.length ?? 0) > 0
      ? row.itandi_lines
      : (row.realpro_lines ?? []).flatMap((l: string) => maps.itandiMap[l] ?? []);
    for (const line of vsItandiLines) {
      if (!result.itandi.line_names.includes(line)) result.itandi.line_names.push(line);
    }
    // reins: reins_lineカラムが空の場合は realpro_lines → maps.reinsMap でリアルタイム変換
    const vsReinsLine: string | null = row.reins_line
      ?? (row.realpro_lines ?? []).map((l: string) => maps.reinsMap[l]).find(Boolean)
      ?? null;
    if (vsReinsLine && !result.reins.station_pairs.some((p: { station: string | null }) => p.station === row.token)) {
      result.reins.station_pairs.push({ line: vsReinsLine, station: row.token });
    }
  }

  // region_map ベクトル検索（コサイン類似度 >= 0.82）
  const { data: rmHits } = await db.rpc("match_region_map", {
    query_embedding: vecStr,
    match_threshold: 0.82,
    match_count: 3,
  });

  for (const row of (rmHits ?? []) as Array<{ token: string; ward: string; similarity: number }>) {
    if (!row.ward) continue;
    const code = WARD_CODE_MAP[row.ward];
    if (code && !result.realpro.city_codes.includes(code)) result.realpro.city_codes.push(code);
    if (!result.itandi.ward_names.includes(row.ward)) result.itandi.ward_names.push(row.ward);
    if (!result.reins.ward_names.includes(row.ward))  result.reins.ward_names.push(row.ward);
    // 拡張ツール側の LEARNED_WARD_MAP に学習させる（次回以降 API 呼び出し不要）
    if (!result.new_regions.some(r => r.token === query)) {
      result.new_regions.push({ token: query, ward: row.ward });
    }
  }
}

interface ResolveAreaResponse {
  realpro: { route_ids: string[]; city_codes: string[]; station_names: string[] };
  itandi:  { line_names: string[]; station_names: string[]; ward_names: string[] };
  reins:   { station_pairs: Array<{ line: string; station: string | null }>; ward_names: string[] };
  new_stations: Array<{ token: string; ward: string; realpro_lines: string[]; itandi_lines: string[]; reins_line: string | null }>;
  new_regions:  Array<{ token: string; ward: string }>;
  suggested_walk_minutes?: number | null;  // walk/bicycle制約から抽出した徒歩分数
  normalized_area?: string | null;         // DeepSeekが正規化した表記（ひらがな・略称→正式名）
}

// 2026-10-17 ⑧: Haiku の抽出（stations/lines/areas/commute_constraints の JSON）を希望エリアの字で覚える（24時間・500件）
const RESOLVE_AREA_CACHE_TTL_MS = 24 * 3_600_000;
const resolveAreaCache = new Map<string, { at: number; text: string }>();
function resolveAreaCacheGet(key: string): string | null {
  const e = resolveAreaCache.get(key);
  if (!e) return null;
  if (Date.now() - e.at > RESOLVE_AREA_CACHE_TTL_MS) { resolveAreaCache.delete(key); return null; }
  return e.text;
}
function resolveAreaCachePut(key: string, text: string): void {
  resolveAreaCache.set(key, { at: Date.now(), text });
  if (resolveAreaCache.size > 500) resolveAreaCache.delete(resolveAreaCache.keys().next().value as string);
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const desired_area: string = body.desired_area || "";

    const empty: ResolveAreaResponse = {
      realpro:      { route_ids: [], city_codes: [], station_names: [] },
      itandi:       { line_names: [], station_names: [], ward_names: [] },
      reins:        { station_pairs: [], ward_names: [] },
      new_stations: [],
      new_regions:  [],
    };
    if (!desired_area.trim()) return NextResponse.json(empty);

    const db = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    );

    // line_stations をキャッシュ取得（1時間キャッシュ・DB負荷削減）
    const [lsc, maps] = await Promise.all([getLineStations(db), getLineMaps(db)]);
    const lineStations = lsc.byLine; // 既存コードとの互換エイリアス
    const tokens = parseTokens(desired_area);
    // 2026-12-05 作業員D: 路線・区で読めなかった語（駅の名簿で決まった計算に回す／LLM に回す）
    const restToks: string[] = [];
    const result: ResolveAreaResponse = {
      realpro:      { route_ids: [], city_codes: [], station_names: [] },
      itandi:       { line_names: [], station_names: [], ward_names: [] },
      reins:        { station_pairs: [], ward_names: [] },
      new_stations: [],
      new_regions:  [],
    };

    // ── 2026-10-02 ⑯ 決定論の area_plan（「A・Bに出やすい」）────────────────────────
    //   松浦さん「なんば・梅田に出やすいエリア」: 旧は語の分解で「すい所」「梅田に出」が駅・未知語になり、Haiku/DeepSeek の展開は毎回違った。
    //   地点が読めた時は station_map で各サイトの名前に直す。言い方がそれだけ（残りが「エリア」等）なら LLM を呼ばずに返す
    const freeText: string = typeof body.free_text === "string" ? body.free_text : "";
    const relSpans = [...readRelativeArea(desired_area, freeText).spans, ...readRideAsks(desired_area).spans];
    // 住む駅・区・路線が書いてある人（「弁天町駅、森ノ宮駅…（本町駅と京都に行きやすいところ）」）は作らない＝検索を広げない
    const ownPlan: AreaPlan | null = customerAreaPlan(desired_area, freeText);
    // 2026-12-05 作業員D（竹内さん「行きやすい等は条件で読んで拡張に渡す」・範囲の読みは条件の段の1つ）:
    //   列の言葉で作れない時は、search-params が渡した段の plan（TIERS_AREA_PLAN の時だけ渡る）を使う。段は列の要約で落ちた「なども」まで読んでいる。
    //   段の plan は範囲を全部読んだ物なので、残りの語の LLM には回さない（下の leftover を空として扱う）
    const tiersPlan: AreaPlan | null = ownPlan ? null : validTiersPlan(body.tiers_plan);
    const areaPlan: AreaPlan | null = ownPlan ?? tiersPlan;
    // ── 2026-10-02 ⑯ 手順4b: 整理済みの物件検索の知識を LLM より先に読む（希望の駅・区 → スタッフが実際に届けた駅・区／エリアの言い直し・人数2人以上）。
    //   今は応答に載せるだけ（learned_areas）＝検索の駅は増やさない（1人の癖で広げない・効くかは手順5 以降で測る）。読んだ記録は last_used_at・use_count
    let learnedAreas: Array<{ kind: string; key: string; customers: number; line: string }> = [];
    try {
      const kn = await loadSearchKnowledge(db, desiredKeys(desired_area, freeText).keys);
      learnedAreas = kn.map((k) => ({ kind: k.kind, key: k.key, customers: k.evidence_count, line: k.content }));
    } catch { /* 知識は付け足し */ }
    let planSites:{ realpro: { station_names: string[]; route_ids: string[] }; itandi: { line_names: string[]; station_names: string[] } } | null = null;
    if (areaPlan) {
      const nf = desired_area.normalize("NFKC");
      let rest = "";
      let at = 0;
      for (const [a, b] of [...relSpans].sort((x, y) => x[0] - y[0])) { if (a > at) rest += nf.slice(at, a); at = Math.max(at, b); }
      rest += nf.slice(at);
      // 「梅田まで乗換なしで20分以内」の分・「で行ける線」も area_plan が読んだ物（残りに数えない）
      const leftover = rest
        .replace(/(?:約|およそ)?[0-9]{1,3}\s*(?:分\s*)?(?:(?:[-〜~～]|から)\s*[0-9]{1,3}\s*)?分\s*(?:前後|以内|圏内|くらい|ぐらい|程度|ほど|位)?\s*(?:まで)?/g, "")
        .replace(/(?:で|に)?\s*(?:行ける|いける|通える|行けて)\s*(?:線|駅|沿線)?/g, "")
        .replace(/(?:い|く|くて|ければ)?(?:エリア|ところ|所|地域|場所|範囲|物件|周辺|全域|希望|が良い|がいい|だと良い|だと嬉しい|電車|以内|な|で|の|、|・|。|,|\s)/g, "");
      const realpro_before = result.realpro.station_names.length;
      // station_map の表記揺れ（四天王寺前夕陽ケ丘／ヶ丘）は両方で引く（引けない名前は入らない）
      const variants = (st: string) => (st.includes("ケ") ? [st, st.replace(/ケ/g, "ヶ")] : [st]);
      if (areaPlan.mode === "lines") {
        // 2026-10-02 ⑯ 竹内「乗り換えなしとかもその沿線全部で調べる」: 路線ごとに全駅（拡張は route_ids＋全駅選択・ITANDI は路線名＋全駅）。
        //   駅は目的の駅のまとまりだけ（拡張の電車1本と同じ形）。路線の名前は各サイトの表（line_maps）で直す＝3サイトの表記を混ぜない
        const hubs = areaPlan.anchors.length ? areaPlan.stations.filter((s) => s.reach.some((r) => r.minutes === 0)).map((s) => s.station) : [];
        await resolveStationsFromList(hubs.flatMap(variants), result, db, maps);
        for (const line of extLines(areaPlan.lines)) {
          const rid = maps.routeMap[line];
          if (rid && !result.realpro.route_ids.includes(rid)) result.realpro.route_ids.push(rid);
          for (const n of toItandiNames(line, maps)) if (!result.itandi.line_names.includes(n)) result.itandi.line_names.push(n);
          const rName = maps.reinsMap[line];
          if (rName && !result.reins.station_pairs.some((p) => p.line === rName)) result.reins.station_pairs.push({ line: rName, station: null });
        }
      } else {
        await resolveStationsFromList(areaPlan.stations.flatMap((s) => variants(s.station)), result, db, maps);
      }
      // area_plan の分だけの各サイトの名前（この後 LLM が駅を足しても、拡張はこれを使う＝分・乗り換えの線を崩さない）
      planSites = {
        realpro: { station_names: [...result.realpro.station_names], route_ids: [...result.realpro.route_ids] },
        itandi: { line_names: [...result.itandi.line_names], station_names: [...result.itandi.station_names] },
      };
      console.log(`[resolve-area] area_plan: ${areaPlan.summary}（駅 ${result.realpro.station_names.length - realpro_before} を各サイトの名前に）`);
      if (!leftover || tiersPlan) {
        if (tiersPlan) console.log(JSON.stringify({ tag: "resolve-area:tiers-plan", stations: areaPlan.stations.length, rp: planSites.realpro.station_names.length }));
        return NextResponse.json({ ...result, area_plan: { ...areaPlan, sites: planSites, ...(tiersPlan ? { source: "condition_tiers" } : {}) }, normalized_area: null, learned_areas: learnedAreas });
      }
    }

    for (const tok of tokens) {
      if (tok.length < 2) continue;

      // ── 路線名（「〜線」で終わるトークン）──────────────────────────────
      if (tok.endsWith("線")) {
        const internal = resolveLineInternal(tok, maps);
        if (internal) {
          const routeId = maps.routeMap[internal];
          if (routeId && !result.realpro.route_ids.includes(routeId))
            result.realpro.route_ids.push(routeId);

          const stations = lineStations[internal] || [];
          stations.forEach(s => {
            if (!result.realpro.station_names.includes(s)) result.realpro.station_names.push(s);
            if (!result.itandi.station_names.includes(s))  result.itandi.station_names.push(s);
          });

          toItandiNames(internal, maps).forEach(n => {
            if (!result.itandi.line_names.includes(n)) result.itandi.line_names.push(n);
          });

          const rName = maps.reinsMap[internal];
          if (rName && !result.reins.station_pairs.some(p => p.line === rName))
            result.reins.station_pairs.push({ line: rName, station: null });
        }
        // 未解決の路線名はClaudeのNL抽出（全文）で処理されるためスキップのみ
        if (!internal) restToks.push(tok);
        continue;
      }

      // ── 市の名前だけ（堺市・堺市内）→ 全区 ─────────────────────────────
      const _allWards = cityAllWards(tok, desired_area);
      if (_allWards) {
        for (const w of _allWards) {
          const code = WARD_CODE_MAP[w];
          if (!code) continue;
          if (!result.realpro.city_codes.includes(code)) result.realpro.city_codes.push(code);
          if (!result.itandi.ward_names.includes(w)) result.itandi.ward_names.push(w);
          if (!result.reins.ward_names.includes(w)) result.reins.ward_names.push(w);
        }
        continue;
      }

      // ── 市区名（WARD_CODE_MAP に完全一致 or 短縮区名補完） ─────────────────────────────
      // 「平野区」→「大阪市平野区」、「堺区」→「堺市堺区」のように短縮区名を補完して解決
      const wardKey = WARD_CODE_MAP[tok]
        ? tok
        : WARD_CODE_MAP[tok + "市"]
        ? tok + "市"
        : WARD_CODE_MAP["大阪市" + tok]
        ? "大阪市" + tok
        : WARD_CODE_MAP["堺市" + tok]
        ? "堺市" + tok
        : null;
      if (wardKey) {
        const code = WARD_CODE_MAP[wardKey];
        if (!result.realpro.city_codes.includes(code)) result.realpro.city_codes.push(code);
        if (!result.itandi.ward_names.includes(wardKey)) result.itandi.ward_names.push(wardKey);
        if (!result.reins.ward_names.includes(wardKey))  result.reins.ward_names.push(wardKey);
        // 2026-12-05 作業員D: 「豊中駅」のように駅と書いた市の名前は、駅としても名簿で読む（旧は全文の LLM が駅を足していた＝直近の列の比べで豊中が落ちた）
        if (desired_area.normalize("NFKC").includes(`${tok}駅`)) restToks.push(tok);
        continue;
      }

      // ── それ以外: 数字始まり・都道府県市区郡含みはスキップ ────────────────
      // 残りトークンは Claude NL抽出（全文渡し）で処理される
      if (/^[0-9０-９]/.test(tok) || /[都道府県市区郡]/.test(tok)) { restToks.push(tok); continue; }
      restToks.push(tok);
    }

    // エリア正規化（ひらがな・略称→正式名）: Haiku NL抽出と並行して実行
    const _normalizePromise = desired_area.trim()
      ? normalizeAreaWithDeepSeek(desired_area)
      : Promise.resolve(null);

    // ── Claude Haiku: 生テキストからNL entity extraction ────────────────────────
    // 旧: unknownForAI トークンを route/ward/station に分類
    // 新: desired_area 全文を渡して stations/lines/areas/commute_constraints を抽出
    // 理由: parseTokens が自然言語構造を破壊するため「阪急茨木市まで30分で通える沿線」の
    //       commute制約が失われていた。全文渡しで自然言語の意味を正確に取得する。
    // ── 2026-12-05 作業員D（L2 の YUMA の確かめ・統括役の頼み）: 駅を並べた列は LLM の前に名簿で駅に直す ─────────────
    //   本番で駅を58個以上並べた desired_area は realpro の駅が0個になった（駅は下の Haiku の抽出だけが出していて、出力の max_tokens 512 で JSON が切れ、
    //   読めずに何も足されなかった）。竹内さん「範囲は条件欄に駅で入れる・読みは決まった計算で」。
    //   → 名簿（osaka-geo の駅の索引）に完全に当たる語は決まった計算で駅に直す（station_map → line_stations）。市・区の付く語（茨木市・守口市）は駅か地域か
    //     文脈で決まるので今まで通り LLM。全部の語が駅（・路線・区）に直り、文が名前と区切りだけ（括弧・周辺・エリア・まで等の言い方が無い）の時だけ LLM を呼ばない（isPureList）。直らない語が1つでも残る文は今まで通り全文を LLM に（決まった計算の駅は足したまま＝JSON が切れても駅は残る）。
    //   RESOLVE_AREA_KNOWN_FIRST（既定 all・止める時は off＝今まで通り全文を LLM に）
    let llmText = desired_area;
    if (resolveKnownFirstOn()) {
      const { known } = splitKnownStations(restToks);
      if (known.length) {
        await resolveStationsFromList(lookupNames(known), result, db, maps);
        const got = new Set(result.realpro.station_names);
        const unknown = tokensForLlm(restToks, got);
        // 直らない語が残る時は今まで通り全文を LLM に（語だけ渡すと「難波駅・梅田駅まで30分」の起点・括弧の中の「梅田乗り換えなし」・堺/豊中の駅か市かの文脈が落ちた＝直近の列の比べ 12/05）
        llmText = unknown.length || !isPureList(desired_area, tokens) ? desired_area : "";
        console.log(JSON.stringify({ tag: "resolve-area:known-first", known: known.length, resolved: known.filter((t) => got.has(t) || got.has(normStation(t))).length, toLlm: unknown.length }));
      }
    }

    if (llmText.trim()) {
      const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, defaultHeaders: { "anthropic-beta": "prompt-caching-2024-07-31", ...sumoraLlmMarks("resolve_area") } });

      const systemPrompt = `あなたは大阪府の不動産検索システムの自然言語解析エンジンです。
エリア希望文字列から不動産検索に必要な情報を構造化して抽出してください。

【出力形式】JSONのみ（説明文不要）:
{"stations":[],"lines":[],"areas":[],"commute_constraints":[]}

【フィールド定義】
stations: 駅名の配列（「駅」を付けない。例: "茨木市","梅田","天王寺"）
  - 「〜まで〜分」の基準駅もここに含める
  - 実在が確実な駅名のみ（推測禁止）

lines: 以下のリストから選択のみ（自由記述禁止）:
  御堂筋線,谷町線,四つ橋線,中央線,千日前線,堺筋線,長堀鶴見緑地線,今里筋線,
  阪急京都線,阪急千里線,阪急神戸線,阪急宝塚線,阪急箕面線,
  阪神本線,阪神なんば線,南海本線,南海高野線,南海空港線,南海泉北線,
  京阪本線,京阪中之島線,京阪交野線,
  大阪環状線,JR東西線,片町線,阪和線,おおさか東線,関西本線,福知山線,桜島線,
  近鉄南大阪線,近鉄大阪線,近鉄奈良線,近鉄けいはんな線,近鉄長野線,近鉄道明寺線,
  北大阪急行,大阪モノレール本線,大阪モノレール彩都線,能勢電鉄,
  南海汐見橋線,南海多奈川線,南海高師浜線,阪堺阪堺線,阪堺上町線,水間鉄道,ニュートラム

areas: 駅名・路線名に還元できない純粋な行政地名・概念エリア名
  例: "北摂","大阪市内","梅北エリア"
  ※ 「〇〇から△分以内」などの通勤時間パターンを含む場合は必ず commute_constraints を使い、areas には入れないこと
  ※ サフィックスで判断する（同じ地名でも文脈で分類が変わる）:
    - 「〇〇エリア」「〇〇周辺」「〇〇あたり」「〇〇付近」「〇〇近辺」→ areas に "〇〇" を入れる（サフィックスは削除）
    - 「〇〇駅」「〇〇駅前」「〇〇駅近く」→ stations に "〇〇" を入れる（「駅」以降を削除）
    - サフィックスなし（"梅田" "難波" "天王寺" "心斎橋" "本町" "福島" "新大阪" 等）→ stations に入れる

commute_constraints: 通勤・通学・乗り換え制約
  形式: {"base_station":"駅名（駅なし）","max_minutes":数値または省略,"max_transfers":回数または省略,"transport_mode":"bicycle"/"walk"または省略}
  対象:
    「〜まで〜分」「〜駅から〜分圏内」→ max_minutes を設定
    「乗り換えなし」「直通」「乗り換え0回」→ max_transfers:0（max_minutesは省略）
    「乗り換え1回以内」→ max_transfers:1
    「自転車〜分」「徒歩〜分」→ transport_mode:"bicycle"/"walk"（max_minutesと併用可）
  ルール: base_stationは勤務地・通勤先の最寄り駅。transport_mode=walkはDeepSeek展開不要。transport_mode=bicycleかつbase_stationがある場合はDeepSeek展開で圏内エリアを取得。

【重要ルール】
・「路線名 + 駅名」の形式（例: "阪急電鉄京都線 摂津市"）は、駅名のみ stations に含める。路線名は lines に含めない。
  → 路線名は駅名を特定するための文脈情報であり、路線全体を検索する意図ではない。
・「阪急京都本線」「阪急電鉄京都線」「阪急京都線」はすべて同じ路線を指す別称。
・「XXX周辺（A、B、C等）」「XXXエリア（A、B、C）」のように括弧内に地名が列挙されている場合、
  括弧内の全地名（高槻・吹田・摂津・守口・門真等、駅名と市名が重複するものも含む）は areas に分類する。
  駅として明示（「〜駅」「〜まで〜分」等）されていない限り、市区名として解釈する。
  例: "枚方周辺（高槻、茨木、吹田、摂津、守口、門真、鶴見区等）"
  → areas:["枚方市","高槻市","茨木市","吹田市","摂津市","守口市","門真市","鶴見区"] ← stations は空
・括弧内に「〇〇区」が1つでも含まれていれば、他の地名も行政地名として解釈する（例: 鶴見区が含まれていれば高槻・吹田等も市区名）。

【例】
入力: "阪急電鉄京都線 摂津市"
出力: {"stations":["摂津市"],"lines":[],"areas":[],"commute_constraints":[]}

入力: "阪急京都本線 摂津市"
出力: {"stations":["摂津市"],"lines":[],"areas":[],"commute_constraints":[]}

入力: "おおさか東線 野江"
出力: {"stations":["野江"],"lines":[],"areas":[],"commute_constraints":[]}

入力: "JR東海道本線 茨木"
出力: {"stations":["茨木"],"lines":[],"areas":[],"commute_constraints":[]}

入力: "阪急茨木市駅まで30分で通える沿線"
出力: {"stations":["茨木市"],"lines":[],"areas":[],"commute_constraints":[{"base_station":"茨木市","max_minutes":30}]}

入力: "梅田か御堂筋線沿い"
出力: {"stations":[],"lines":["御堂筋線"],"areas":["梅田"],"commute_constraints":[]}

入力: "梅田エリア"
出力: {"stations":[],"lines":[],"areas":["梅田"],"commute_constraints":[]}

入力: "梅田周辺"
出力: {"stations":[],"lines":[],"areas":["梅田"],"commute_constraints":[]}

入力: "天王寺周辺"
出力: {"stations":[],"lines":[],"areas":["天王寺"],"commute_constraints":[]}

入力: "難波エリア"
出力: {"stations":[],"lines":[],"areas":["難波"],"commute_constraints":[]}

入力: "梅田・難波"
出力: {"stations":["梅田","難波"],"lines":[],"areas":[],"commute_constraints":[]}

入力: "難波・心斎橋"
出力: {"stations":["難波","心斎橋"],"lines":[],"areas":[],"commute_constraints":[]}

入力: "梅田から20分圏内"
出力: {"stations":["梅田"],"lines":[],"areas":[],"commute_constraints":[{"base_station":"梅田","max_minutes":20}]}

入力: "北摂エリアで阪急沿線"
出力: {"stations":[],"lines":["阪急京都線","阪急宝塚線","阪急神戸線","阪急千里線","阪急箕面線"],"areas":["北摂"],"commute_constraints":[]}

入力: "梅田まで乗り換えなし"
出力: {"stations":["梅田"],"lines":[],"areas":[],"commute_constraints":[{"base_station":"梅田","max_transfers":0}]}

入力: "梅田直通で行ける場所"
出力: {"stations":["梅田"],"lines":[],"areas":[],"commute_constraints":[{"base_station":"梅田","max_transfers":0}]}

入力: "駅から自転車10分圏内"
出力: {"stations":[],"lines":[],"areas":[],"commute_constraints":[{"base_station":"","max_minutes":10,"transport_mode":"bicycle"}]}

入力: "梅田まで30分・野田阪神まで乗り換え1回"
出力: {"stations":["梅田","野田阪神"],"lines":[],"areas":[],"commute_constraints":[{"base_station":"梅田","max_minutes":30},{"base_station":"野田阪神","max_transfers":1}]}

入力: "難波から自転車15分以内"
出力: {"stations":["難波"],"lines":[],"areas":[],"commute_constraints":[{"base_station":"難波","max_minutes":15,"transport_mode":"bicycle"}]}`;

      try {
        // 2026-10-17 ⑧: 同じ希望エリアの字の抽出は使い回す（温度0・入力は desired_area だけ＝同じ字なら同じ答えの物を毎回呼んでいた）。
        //   処理の中の覚え（24時間・500件）。戻す RESOLVE_AREA_CACHE=off
        const cacheKey = llmText.normalize("NFKC").trim();
        const useCache = (process.env.RESOLVE_AREA_CACHE ?? "on").trim().toLowerCase() !== "off";
        const cachedText = useCache ? resolveAreaCacheGet(cacheKey) : null;
        if (cachedText !== null) console.log(JSON.stringify({ tag: "resolve-area:cache-hit", len: cacheKey.length }));
        const msg = cachedText !== null ? { content: [{ type: "text" as const, text: cachedText }] } : await anthropic.messages.create({
          model: "claude-haiku-4-5-20251001",
          max_tokens: 1500, // 2026-12-05: 512 では駅の多い答えの JSON が切れた（58駅以上で0個）
          temperature: 0,
          // prompt cache: systemPrompt は完全に静的（駅名・路線リスト等）のためキャッシュする。
          // 動的なユーザー入力（desired_area）は messages 側のみに置く。
          system: [
            { type: "text", text: systemPrompt, cache_control: { type: "ephemeral", ttl: "1h" } },
          ],
          messages: [{ role: "user", content: `エリア: "${llmText}"` }],
        });

        const text = msg.content[0].type === "text" ? msg.content[0].text : "";
        if (useCache && cachedText === null && /\{[\s\S]*\}/.test(text)) resolveAreaCachePut(cacheKey, text);
        const jsonMatch = text.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          const ai = JSON.parse(jsonMatch[0]) as {
            stations?: string[];
            lines?: string[];
            areas?: string[];
            commute_constraints?: Array<{
              base_station: string;
              max_minutes?: number | null;
              max_transfers?: number;
              transport_mode?: string;
            }>;
          };

          // ── Step 1: lines → route_ids ──────────────────────────────────────
          for (const lineName of ai.lines ?? []) {
            const internal = resolveLineInternal(lineName, maps);
            if (!internal) continue;
            const routeId = maps.routeMap[internal];
            if (routeId && !result.realpro.route_ids.includes(routeId))
              result.realpro.route_ids.push(routeId);
            const stationsOnLine = lineStations[internal] ?? [];
            stationsOnLine.forEach(s => {
              if (!result.realpro.station_names.includes(s)) result.realpro.station_names.push(s);
              if (!result.itandi.station_names.includes(s))  result.itandi.station_names.push(s);
            });
            toItandiNames(internal, maps).forEach(n => {
              if (!result.itandi.line_names.includes(n)) result.itandi.line_names.push(n);
            });
            const rName = maps.reinsMap[internal];
            if (rName && !result.reins.station_pairs.some(p => p.line === rName))
              result.reins.station_pairs.push({ line: rName, station: null });
          }

          // ── Step 2: stations → station_map / line_stations 照合（バッチ化）──
          // 旧: 駅ごとにシリアルDB往復（15駅×0.5s=7.5s）
          // 新: 既解決駅のreins補完を1往復にまとめ、未解決駅はresolveStationsFromListに委譲（計2往復）
          // 市の名前（堺市）とその一部（堺）は駅にしない（全区は上のトークンで入れ済み）
          const allAiStations = (ai.stations ?? []).filter((s) => !isCityNameNotStation(s, desired_area));
          const needReinsCheck: string[] = [];
          const unresolvedStations: string[] = [];

          for (const stName of allAiStations) {
            if (result.realpro.station_names.includes(stName)) {
              // ローカル解決済みでも station_pairs に特定駅エントリがなければ補完候補に追加
              if (!result.reins.station_pairs.some(p => p.station === stName)) {
                needReinsCheck.push(stName);
              }
            } else {
              unresolvedStations.push(stName);
            }
          }

          // 既解決駅のreins補完: 一括取得（シリアルDB往復を1往復に圧縮）
          if (needReinsCheck.length > 0) {
            const { data: reinsRows } = await db
              .from("station_map")
              .select("token, reins_line")
              .in("token", needReinsCheck)
              .neq("source", "unknown");
            for (const row of (reinsRows || [])) {
              if (!row.reins_line) continue;
              const nullIdx = result.reins.station_pairs.findIndex(
                p => p.line === row.reins_line && p.station === null
              );
              if (nullIdx >= 0) {
                result.reins.station_pairs[nullIdx] = { line: row.reins_line, station: row.token };
              } else {
                result.reins.station_pairs.push({ line: row.reins_line, station: row.token });
              }
            }
          }

          // 未解決駅: resolveStationsFromList で一括解決（station_map + line_stations 2往復）
          await resolveStationsFromList(unresolvedStations, result, db, maps);

          // ── Step 2.5: ベクトル検索フォールバック ────────────────────────────
          // station_map / line_stations でも解決できなかった駅・エリア名をベクトル検索で補完
          // 表記ゆれ・未登録・口語表現に対応（embedding が null の行はスキップされる）
          const stillUnresolvedVec = unresolvedStations.filter(
            s => !result.realpro.station_names.includes(s)
          );
          await Promise.all(
            stillUnresolvedVec.map(s => vectorSearchStation(s, db, maps, result))
          );

          // ── Step 3: areas → CONCEPT_AREA_MAP / WARD_CODE_MAP / ベクトル検索 ─
          for (const area of ai.areas ?? []) {
            const stripped = area.replace(/エリア$/, "").trim();
            const wards = CONCEPT_AREA_MAP[area] ?? CONCEPT_AREA_MAP[stripped] ?? null;
            if (wards) {
              for (const w of wards) {
                const code = WARD_CODE_MAP[w];
                if (code && !result.realpro.city_codes.includes(code)) result.realpro.city_codes.push(code);
                // itandi/reins にも ward_names を反映（detectAndAnnounceAreaChange が参照するため必須）
                if (!result.itandi.ward_names.includes(w)) result.itandi.ward_names.push(w);
                if (!result.reins.ward_names.includes(w))  result.reins.ward_names.push(w);
              }
            } else {
              // 直接 WARD_CODE_MAP に存在する市区名（短縮区名も補完: 「平野区」→「大阪市平野区」）
              const fullArea = WARD_CODE_MAP["大阪市" + area] ? "大阪市" + area
                : WARD_CODE_MAP["堺市" + area] ? "堺市" + area
                : null;
              const resolvedAreaKey = fullArea ?? area;
              const code = WARD_CODE_MAP[resolvedAreaKey] ?? WARD_CODE_MAP[area + "市"] ?? null;
              if (code) {
                if (!result.realpro.city_codes.includes(code)) result.realpro.city_codes.push(code);
                const wardLabel = resolvedAreaKey;
                if (!result.itandi.ward_names.includes(wardLabel)) result.itandi.ward_names.push(wardLabel);
                if (!result.reins.ward_names.includes(wardLabel))  result.reins.ward_names.push(wardLabel);
              } else {
                // ハードコードで解決できない → ベクトル検索で region_map / station_map を検索
                await vectorSearchStation(area, db, maps, result);
              }
            }
          }

          // ── Step 4: commute_constraints → DeepSeek展開 + 全システム反映 ────────
          // max_transfers → resolveTransferLinesWithDeepSeek → route_ids/itandi/reins全展開
          // max_minutes   → resolveNearbyWithDeepSeek → resolveStationsFromList（全システム反映）
          // transport_mode=bicycle/walk → DeepSeek呼び出しスキップ
          if ((ai.commute_constraints ?? []).length > 0) {
            await Promise.all(
              (ai.commute_constraints ?? []).map(async (constraint) => {
                const { base_station, max_minutes, max_transfers, transport_mode } = constraint;
                // 徒歩はDeepSeek展開不要（walk_minutesとして記録するのみ）
                if (transport_mode === "walk") {
                  if (max_minutes && !result.suggested_walk_minutes) {
                    result.suggested_walk_minutes = max_minutes;
                  }
                  if (base_station && !result.realpro.station_names.includes(base_station)) {
                    result.realpro.station_names.push(base_station);
                  }
                  return;
                }
                // 自転車: base_station + max_minutes がある場合はDeepSeekで圏内駅・区名を展開
                if (transport_mode === "bicycle") {
                  if (base_station && max_minutes) {
                    const nearby = await resolveNearbyByBicycle(base_station, max_minutes, lsc);
                    await resolveStationsFromList(nearby.stations, result, db, maps);
                    for (const ward of nearby.wards) {
                      if (!result.itandi.ward_names.includes(ward)) result.itandi.ward_names.push(ward);
                    }
                    // base_station自体も追加
                    if (!result.realpro.station_names.includes(base_station)) {
                      result.realpro.station_names.push(base_station);
                    }
                  } else {
                    // base_station なし（「駅から自転車10分」のみ）→ suggested_walk_minutesに記録
                    if (max_minutes && !result.suggested_walk_minutes) {
                      result.suggested_walk_minutes = max_minutes;
                    }
                  }
                  return;
                }

                if (max_transfers !== undefined && max_transfers !== null) {
                  // 乗り換え制約: DBファースト展開（ハルシネーションなし）→ DB不足時のみDeepSeekフォールバック
                  const dbLineNames = resolveTransferLinesFromDB(base_station, max_transfers, lsc);
                  const lineNames = dbLineNames.length >= 1
                    ? dbLineNames.map(n => resolveLineInternal(n, maps)).filter((n): n is string => n !== null)
                    : await resolveTransferLinesWithDeepSeek(base_station, max_transfers, maps);
                  console.log(`[resolve-area] 乗り換え展開: ${base_station} ${max_transfers}回 → ${lineNames.length}路線 (${dbLineNames.length >= 1 ? "DB" : "DeepSeek"})`);
                  for (const internal of lineNames) {
                    const routeId = maps.routeMap[internal];
                    if (routeId && !result.realpro.route_ids.includes(routeId)) result.realpro.route_ids.push(routeId);
                    const stationsOnLine = lineStations[internal] ?? [];
                    stationsOnLine.forEach(s => {
                      if (!result.realpro.station_names.includes(s)) result.realpro.station_names.push(s);
                      if (!result.itandi.station_names.includes(s)) result.itandi.station_names.push(s);
                    });
                    toItandiNames(internal, maps).forEach(n => {
                      if (!result.itandi.line_names.includes(n)) result.itandi.line_names.push(n);
                    });
                    const rName = maps.reinsMap[internal];
                    if (rName && !result.reins.station_pairs.some(p => p.line === rName)) {
                      result.reins.station_pairs.push({ line: rName, station: null });
                    }
                  }
                } else if (max_minutes !== undefined && max_minutes !== null) {
                  // 時間制約: DB（order_idx）ファースト展開 → 不足時のみ DeepSeek フォールバック
                  const dbNearby = resolveNearbyFromDB(base_station, max_minutes, lsc);
                  let nearbyStations: string[];
                  if (dbNearby.length >= 5) {
                    // DB に十分なデータあり → DeepSeek 不要（ハルシネーションなし）
                    nearbyStations = dbNearby;
                    console.log(`[resolve-area] DB展開: ${base_station} ${max_minutes}分 → ${nearbyStations.length}駅`);
                  } else {
                    // DB にデータ不足 → DeepSeek（既知駅名ホワイトリスト + 部分的な路線構造コンテキスト付き）
                    const allKnown = Object.keys(lsc.byStation);
                    // base_stationが属する路線の駅順序をコンテキストとして構築（DBに一部でもあれば活用）
                    const stationLines = lsc.byStation[base_station] ?? [];
                    const lineContextLines = stationLines.slice(0, 3).map(({ line }) => {
                      const stations = lsc.byLine[line] ?? [];
                      return `${line}: [${stations.join("→")}]`;
                    });
                    const lineContext = lineContextLines.join("\n");
                    nearbyStations = await resolveNearbyWithDeepSeek(base_station, max_minutes, allKnown, lineContext);
                    console.log(`[resolve-area] DeepSeek展開: ${base_station} ${max_minutes}分 → ${nearbyStations.length}駅`);
                  }
                  await resolveStationsFromList([base_station, ...nearbyStations], result, db, maps);
                }
              })
            );
          }
        }
      } catch (aiErr) {
        console.warn("[resolve-area] Claude NL抽出失敗:", aiErr);
        // フォールバック: ローカルトークン解決（上の for ループ）の結果のみで継続
      }
    }

    const normalized_area = await _normalizePromise.catch(() => null);
    return NextResponse.json({ ...result, normalized_area, ...(areaPlan ? { area_plan: { ...areaPlan, sites: planSites } } : {}), learned_areas: learnedAreas });
  } catch (e) {
    console.error("[resolve-area] error:", e);
    return NextResponse.json({ error: "internal error" }, { status: 500 });
  }
}
