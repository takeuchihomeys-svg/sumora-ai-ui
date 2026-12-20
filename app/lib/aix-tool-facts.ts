// app/lib/aix-tool-facts.ts — AIX ツール（物件ピックアップの画面）が物件ごとに持つ事実を、物件オススメの文を作る側（1通目・2通目・シンプル）へ渡す口（純関数・既定 off）
//
// 2026-12-16 作業員W4（竹内さん「これすぐおこなう ちゃんとAIXツールとも連携させて質あげるように」・KB 1a4792c2／2b64e02e）
//   AIX ツールのカードの【物件オススメ】（sendViaAix の only）→ LINE 画面の AIX【物件オススメ】→ aix-template-generate。
//   文を作る側は売上サポの行（property_pickups）の terms・location・equipment だけを読み、AIX ツールが画面に出している
//   資料と画像の読み（image_lines の間取りの帖・構造・設備の行）・条件との段（verdict）・合わない点（equipment.match の ng）を読んでいなかった。
//   ここは事実だけを拾う（字のまま・推測を書かない）。拾えない欄は空。スイッチ AIX_TOOL_FACTS_TO_REC（既定 off＝route は null のまま＝1字も変わらない）。
//   W2 のシンプル（simple-rec-form.ts の facts）と同じ型を使う（12/16 W2 と合わせた）。
// テスト: app/lib/__tests__/aix-tool-facts.test.ts
import { stagedOnGlobal } from "./staged-global";

export type AixPropertyFacts = {
  /** 建物名 号室（売上サポの行の字） */
  label: string;
  /** 設備（資料・画像の読みの字のまま） */
  equipment: string[];
  /** 条件に合う所（資料で確かめた物・事実の短い語） */
  matched: string[];
  /** 希望とのずれ（事実・字のまま） */
  gaps: Array<{ field: "rent" | "area" | "station" | "floor_plan" | "age" | "other"; text: string }>;
  /** 条件との合い（AIX ツールの段: pass＝第一・hold＝第二） */
  tier: "first" | "second" | null;
  /** 唯一の事実（資料・1通目の字のまま） */
  onlyOne: string | null;
  /** 新着（分からなければ null） */
  newArrival: boolean | null;
  /** 広さ（リビング8帖・LDK14.5帖・32.38㎡ 等・資料の数のまま） */
  sizeWords: string[];
};
export type AixToolFacts = { property: AixPropertyFacts | null; aiSummary: string | null; nextTodo: string | null };

export function aixToolFactsOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return stagedOnGlobal("AIX_TOOL_FACTS_TO_REC", env);
}

/** 売上サポの行のうち読む欄（route の select と同じ名前） */
export type PickupFactsRow = {
  property_name?: string | null; room_no?: string | null; verdict?: string | null;
  image_lines?: unknown; image_facts?: unknown;
  equipment?: { match?: Array<{ label?: string | null; result?: string | null }> | null; facts?: Record<string, { s?: string | null; ev?: string | null } | null> | null } | null;
  location?: { area?: { why?: string | null; code?: string | null } | null } | null;
  created_at?: string | null;
};

const ROOM_ABBR: Record<string, string> = { 洋: "洋室", 和: "和室", LDK: "LDK", DK: "DK", K: "K", L: "リビング" };
/** 「間取り: 2LDK[洋6.5 x 洋6 x LDK14.5]」→ ["洋室6.5帖","洋室6帖","LDK14.5帖"]（数は資料のまま） */
export function sizeWordsOfLayoutLine(line: string): string[] {
  const m = String(line ?? "").match(/\[([^\]]+)\]/);
  if (!m) return [];
  const out: string[] = [];
  for (const part of m[1].split(/\s*[x×＊*,，、]\s*/)) {
    const p = part.trim().match(/^(洋|和|LDK|DK|K|L)\s*([0-9]+(?:\.[0-9]+)?)(?:帖|畳|J)?$/);
    if (p) out.push(`${ROOM_ABBR[p[1]]}${p[2]}帖`);
  }
  return out;
}

const ONLY_RE = /[^\n。！!・]{0,20}(?:(?:1|１|一)部屋のみ|残り(?:1|１|一)部屋|最後の(?:1|１|一)部屋|(?:1|１|一)室のみ)[^\n。！!・]{0,12}/;

/** 売上サポの行（AIX ツールの物件）から事実を拾う。行が無ければ null */
export function factsFromPickupRow(row: PickupFactsRow | null | undefined, o: { firstMessage?: string | null; nowMs?: number; newArrivalDays?: number } = {}): AixPropertyFacts | null {
  if (!row || !(row.property_name ?? "").trim()) return null;
  const lines = Array.isArray(row.image_lines) ? (row.image_lines as unknown[]).map((x) => String(x ?? "")) : [];
  const lineOf = (k: string) => lines.find((l) => l.startsWith(`${k}:`) || l.startsWith(`${k}：`))?.replace(/^[^:：]+[:：]\s*/, "").trim() ?? "";
  // 広さ: 画像の読みの間取りの行
  const sizeWords = sizeWordsOfLayoutLine(lines.find((l) => /^間取り[:：]/.test(l)) ?? "");
  // 設備: 画像の読みの「設備:」の行（・で並ぶ）＋資料の設備（equipment.facts の s）
  const eqLine = lineOf("設備");
  const eq = [
    ...eqLine.split(/[・、]/).map((s) => s.trim()).filter((s) => s && s.length <= 20 && !/…$/.test(s)),
    // 資料の設備: s が "ok" の物の根拠の字（ev）だけ（second-message-scene の EQUIP_KEYS と同じ読み）
    ...Object.values(row.equipment?.facts ?? {}).filter((f) => f?.s === "ok").map((f) => String(f?.ev ?? "").trim()).filter((s) => s && s.length <= 20),
  ];
  const equipment = [...new Set(eq)].slice(0, 12);
  // 条件との合い外れ（資料で確かめた物だけ）
  const match = row.equipment?.match ?? [];
  const matched = [...new Set(match.filter((m) => m?.result === "ok" && m.label).map((m) => String(m.label)))];
  const areaWhy = row.location?.area?.why ?? null;
  if (areaWhy && /MATCH/.test(String(row.location?.area?.code ?? ""))) matched.push(areaWhy);
  const gaps: AixPropertyFacts["gaps"] = match.filter((m) => m?.result === "ng" && m.label).map((m) => ({ field: "other" as const, text: String(m.label) }));
  const tier = row.verdict === "pass" ? "first" : row.verdict === "hold" ? "second" : null;
  // 唯一の事実: 画像の読みか1通目の字にある時だけ
  const only = lines.join("\n").match(ONLY_RE)?.[0]?.trim() ?? String(o.firstMessage ?? "").match(ONLY_RE)?.[0]?.trim() ?? null;
  // 新着: 1通目が新着と言っている時だけ true（行の作られた日からは決めない＝推測しない）
  const newArrival = /新着/.test(String(o.firstMessage ?? "")) ? true : null;
  return {
    label: `${String(row.property_name).trim()}${row.room_no ? ` ${String(row.room_no).trim()}` : ""}`,
    equipment, matched: [...new Set(matched)].slice(0, 8), gaps: gaps.slice(0, 4), tier, onlyOne: only, newArrival, sizeWords,
  };
}

/** 書き手への注記（事実だけ・拾えた物が無ければ空）。言い回しの例を入れない（指示の語は本文に出る） */
export function aixToolFactsNote(f: AixToolFacts | null | undefined): string {
  if (!f) return "";
  const p = f.property;
  const L: string[] = [];
  if (p) {
    if (p.sizeWords.length) L.push(`・広さ（資料の数のまま）: ${p.sizeWords.join("、")}`);
    if (p.matched.length) L.push(`・お客様の条件に合う所（資料で確かめた物）: ${p.matched.join("／")}`);
    if (p.gaps.length) L.push(`・お客様の条件に合わない所（資料で確かめた物・合うと書かない）: ${p.gaps.map((g) => g.text).join("／")}`);
    if (p.equipment.length) L.push(`・設備（資料・画像の読み）: ${p.equipment.join("・")}`);
    if (p.onlyOne) L.push(`・唯一の事実（字のまま）: ${p.onlyOne}`);
  }
  if (f.nextTodo) L.push(`・この会話の次にやること（AIX ツール）: ${f.nextTodo}`);
  if (!L.length) return "";
  return ["【AIX ツールの物件の事実（材料・事実だけ。ここに無い事は書かない）】", ...L].join("\n");
}
