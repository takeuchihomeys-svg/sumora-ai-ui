// app/lib/search-mode-brain.ts — 検索の形（所在地／駅／段分け）をブレインの統括が決める線（作業員L 2代目・2026-12-08）
//
// 竹内さん 12/08「ブレイン筆頭に強化する」: 決めるのはブレイン。search-mode.ts の決定論の読みは材料として渡すだけ。
//   ① 材料の1行: 顧客条件の行の後ろに足す（searchModeCondSuffix）
//   ② 出力の欄: search_mode（mode・place・basis・certainty）を JSON に足す（searchModeSchemaField）
//   ③ 受け取り: 根拠が無い・材料と食い違う「確か」は要確認に下げ、property_customers.condition_tiers.search_mode に保存（recordBrainSearchMode）
//      → GET ?id= の search_mode で拡張・スタッフの画面へ。要確認の時は推測で埋めない（竹内さんへの確認に回す元）。
// スイッチ SEARCH_MODE_BRAIN（段階で読む・既定 off）。off の間はプロンプトも出力も保存も今まで通り（どの関数も空を返す）。
// brain-core の大きな関数には分かれ道を足さない（制御の余白 TS2563）。分かれ道は全部ここに置き、brain-core からは式の中で呼ぶだけ。
import type { SupabaseClient } from "@supabase/supabase-js";
import { stagedOn, STAGE_OFF, STAGE_ALL } from "./switch-stage";
import { readSearchModeMaterial, searchModeMaterialLine, acceptBrainSearchMode, type SearchModeDecision } from "./search-mode";
import { readAreaWording, areaReadingLine, areaReadingMismatch } from "./search-mode-area-reading";

type Env = Record<string, string | undefined>;
// 2026-12-23 作業員W1（統括役の決め C・台帳 #1473 の続き）: コードの既定を all に（表は 12/09 から all・名簿 SEARCH_MODE_BRAIN と同じ）。戻す: env SEARCH_MODE_BRAIN=off
export const searchModeBrainOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("SEARCH_MODE_BRAIN", env, STAGE_ALL);
/** 2026-12-09 作業員L 2代目（竹内さん「駅の人か地域の人かをちゃんと把握・ブレインと連携」）: 希望エリアの言葉の読みの1行を材料に足す（既定 off） */
export const searchModeAreaReadingOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => searchModeBrainOn(env) && stagedOn("SEARCH_MODE_AREA_READING", env, STAGE_OFF);

type PcLike = { desired_area?: string | null; town_names?: string[] | null; condition_tiers?: unknown } | null | undefined;
type MsgLike = { sender: string; text: string | null; created_at: string };

function tiersCountOf(ct: unknown): number {
  const t = (ct as { tiers?: unknown } | null)?.tiers;
  return Array.isArray(t) ? t.length : 0;
}

/** 材料に要る列（off の時は空＝ブレインの読みは今と同じ列） */
export function searchModeExtraColumns(env?: Env): string {
  return searchModeBrainOn(env) ? ", town_names, condition_tiers" : "";
}

/** ① 顧客条件の行の後ろに足す材料（off・条件が無い時は空） */
export function searchModeCondSuffix(pc: PcLike, messages: ReadonlyArray<MsgLike> | null | undefined, env?: Env): string {
  if (!searchModeBrainOn(env) || !pc) return "";
  return searchModeMaterialText(pc, messages, searchModeAreaReadingOn(env));
}

/** 材料の文そのもの（スイッチを見ない・本番の searchModeCondSuffix と補充が同じ文を作る）。
 *  2026-12-09 作業員L2: 補充（入れ物の外）で stagedOn を読むと、表が読めた後は表の段（pct 等）が env の on より先に効き、材料が黙って空になった（12/09 1時の流し直しで発覚） */
/** 材料に使う顧客の発言。今まで（読みの行 off）は頭20件。読みの行が on の時は頭20件＋直近20件（重なりは1つ）。
 *  2026-12-09 統括役の決め: 条件は会話の途中で変わる（20461abf は頭20件の外で「難波付近で」と言い直していた＝材料が届いていない形） */
export function searchModeCustomerMsgs<T extends { sender: string; text: string | null }>(messages: ReadonlyArray<T> | null | undefined, headAndTail: boolean): T[] {
  const cust = (messages ?? []).filter((m) => m.sender === "customer" && m.text);
  if (!headAndTail || cust.length <= 40) return headAndTail ? cust : cust.slice(0, 20);
  return [...cust.slice(0, 20), ...cust.slice(-20)];
}

export function searchModeMaterialText(pc: NonNullable<PcLike>, messages: ReadonlyArray<MsgLike> | null | undefined, withReading: boolean): string {
  const msgs = searchModeCustomerMsgs(messages, withReading)
    .map((m) => ({ ref: (m.created_at ?? "").slice(5, 16).replace("T", " "), text: m.text as string }));
  const m = readSearchModeMaterial({ desired_area: pc.desired_area, town_names: pc.town_names, messages: msgs, tiers_count: tiersCountOf(pc.condition_tiers) });
  const reading = withReading ? areaReadingLine(readAreaWording(pc.desired_area, msgs.map((x) => x.text))) : "";
  if (m.cues.length === 0 && !pc.desired_area && !reading) return "";
  return ` / ${searchModeMaterialLine(m)}${reading ? ` / ${reading}` : ""}`;
}

export const SEARCH_MODE_FIELD = `"search_mode": "検索の形（竹内さん 12/08）。お客様が所在地（区・町）で探す人か・駅で探す人か・第一希望→第二希望と分けて探す人かを、会話と条件から決める。1回の検索は所在地か駅のどちらか一方。顧客条件の行の『検索の形の材料』は手掛かりの読みで、決めるのはあなた。形: {\\"mode\\": \\"location|station|tiered\\", \\"place\\": \\"location|station|null（tiered の時に第一希望を所在地と駅のどちらで探すか）\\", \\"basis\\": [{\\"kind\\": \\"quote|field\\", \\"text\\": \\"お客様の言葉そのまま、または欄の値（40字以内）\\", \\"ref\\": \\"発言の日時（MM-DD HH:mm）か欄の名前\\"}], \\"certainty\\": \\"high|low\\"}。根拠を1つ以上書く。竹内さんの決定（12/08）: 町の語（堀江・新町・ミナミ 等）と『〇〇周辺』は所在地ではなく近くの駅で探す（station）。市の名前（大阪市・八尾市 等）と『大阪市内』は所在地で探す（大阪市内＝大阪市の全区・竹内さん 12/08 夕方）。ただし会話の流れで駅が分かる時は駅（station）。区と駅が混ざる・『〇〇から車で30分』のような距離の言い方・目印だけの時も certainty を low にする（推測で埋めない）。希望エリアの話が会話にも条件にも無ければ null"`;

/** ② 出力の欄（off の時は空＝プロンプトは今と同じ） */
export function searchModeSchemaField(env?: Env): string {
  return searchModeBrainOn(env) ? `, ${SEARCH_MODE_FIELD}` : "";
}

/** ②' 呼び出しごとの出力の欄（2026-12-08 作業員C・統括役の決め）: STATIC_BRAIN_SYSTEM はモジュールを読み込む時に1回だけ作る定数＝入れ物の外で読む＝
 *   表の yuma・pct が効かず欄が足されない（効くのは all と env だけ）。読み込み時に欄が無く、今の番（入れ物の中）で on の時だけ、会話ごとの材料
 *   （顧客条件の行の後ろ＝system の固定部分とキャッシュの区切りの外）に同じ欄を足す。読み込み時に欄がある時（all）・off の時は空＝プロンプトは1文字も変わらない */
export function searchModeCallField(staticHasField: boolean, env?: Env): string {
  if (staticHasField || !searchModeBrainOn(env)) return "";
  return `\n【出力に足す欄（検索の形）】JSON の最上位に次の欄も足す: ${SEARCH_MODE_FIELD}`;
}

/** ブレインの JSON から欄を取り出す（off・無い時は undefined＝meta に何も足さない） */
export function searchModeRawOf(parsed: unknown, env?: Env): unknown {
  if (!searchModeBrainOn(env)) return undefined;
  const v = (parsed as { search_mode?: unknown } | null)?.search_mode;
  return v && typeof v === "object" ? v : undefined;
}

/** 受け取り（本番と補充で同じ）: ブレインの欄→保存する形。texts（顧客の発言）がある時は読みと食い違いも残す（記録だけ・答えは変えない） */
export function searchModeStored(raw: unknown, r: PcLike, texts: ReadonlyArray<string> | null, conversationId: string | null | undefined, at = new Date().toISOString()) {
  const material = r ? readSearchModeMaterial({ desired_area: r.desired_area, town_names: r.town_names, tiers_count: tiersCountOf(r.condition_tiers) }) : null;
  const d = acceptBrainSearchMode(raw, material);
  if (!d) return null;
  const reading = texts ? readAreaWording(r?.desired_area, texts) : null;
  const mismatch = reading ? areaReadingMismatch(reading, d) : null;
  return {
    ...d, at, conv: (conversationId ?? "").slice(0, 8), material: material ? { candidate: material.candidate, certainty: material.certainty } : null,
    ...(reading ? { area_reading: reading.kind, ...(reading.restate ? { area_restate: reading.restate } : {}), ...(mismatch ? { area_mismatch: mismatch } : {}) } : {}),
  };
}

/** ③ 受け取って保存（meta.search_mode_brain → condition_tiers.search_mode）。返り値は記録用 */
export async function recordBrainSearchMode(
  db: SupabaseClient, meta: Record<string, unknown>, propertyCustomerId: string | null | undefined, conversationId: string | null | undefined, env?: Env,
): Promise<{ saved: boolean; why: string; decision?: SearchModeDecision }> {
  if (!searchModeBrainOn(env)) return { saved: false, why: "off" };
  // 試験の印（材料に入った番＝物件出しの客がいる番・exam-snapshot-need の SWITCH_TARGET_MARK）
  if (propertyCustomerId) meta.material_marks = { ...((meta.material_marks as Record<string, number> | undefined) ?? {}), search_mode: 1 };
  const raw = meta.search_mode_brain;
  if (!raw || !propertyCustomerId) return { saved: false, why: raw ? "物件出しの客が無い" : "ブレインの出力なし" };
  const { data: row } = await db.from("property_customers").select("desired_area,town_names,condition_tiers").eq("id", propertyCustomerId).maybeSingle();
  const r = (row ?? null) as PcLike;
  // 言い直しは材料の1行と同じ発言（顧客の頭20件）で読む（読みの行が on の時だけ・食い違いの記録に使う）
  let texts: string[] | null = null;
  if (searchModeAreaReadingOn(env) && conversationId) {
    meta.material_marks = { ...((meta.material_marks as Record<string, number> | undefined) ?? {}), search_mode_area_reading: 1 };
    // 頭20件＋直近20件（材料の1行と同じ発言・重なりは id で1つに）
    const q = () => db.from("messages").select("id, text").eq("conversation_id", conversationId).eq("sender", "customer");
    const [{ data: head }, { data: tail }] = await Promise.all([q().order("created_at", { ascending: true }).limit(20), q().order("created_at", { ascending: false }).limit(20)]);
    const seen = new Set<string>();
    texts = [...((head ?? []) as Array<{ id: string; text: string | null }>), ...(((tail ?? []) as Array<{ id: string; text: string | null }>).reverse())]
      .filter((x) => !seen.has(x.id) && !!seen.add(x.id)).map((x) => x.text ?? "");
  }
  const stored = searchModeStored(raw, r, texts, conversationId);
  if (!stored) return { saved: false, why: "形が違う" };
  const d = stored as SearchModeDecision;
  const prev = (r?.condition_tiers && typeof r.condition_tiers === "object" ? r.condition_tiers : {}) as Record<string, unknown>;
  const prevSm = (prev.search_mode ?? {}) as Record<string, unknown>;
  const same = JSON.stringify({ ...prevSm, at: "" }) === JSON.stringify({ ...stored, at: "" });
  if (same) return { saved: false, why: "同じ", decision: d };
  const { error } = await db.from("property_customers").update({ condition_tiers: { ...prev, search_mode: stored } }).eq("id", propertyCustomerId);
  meta.search_mode = stored;
  return error ? { saved: false, why: error.message, decision: d } : { saved: true, why: "保存した", decision: d };
}
