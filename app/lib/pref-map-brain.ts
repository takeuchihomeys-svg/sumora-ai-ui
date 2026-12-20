// app/lib/pref-map-brain.ts — こだわりの地図（pref-map.ts）をブレインが作る線（作業員C・2026-12-09）
//
// 竹内さんの決定 12/09（KB f77f229c）「全部ブレインと連携してより精度が上がるように。AIX のブレインとも連動」:
//   決めるのはブレイン。決定論の読み（condition-tiers の強さの言葉の表）は材料の1行として渡すだけ（search-mode-brain.ts と同じ型）。
//   ① 材料の1行: 顧客条件の行の後ろに「保存済みの地図」と「決め打ちの読み」を足す（prefMapCondSuffix）
//   ② 出力の欄: pref_map（項目ごとの強さ・強く言った・ゆるめる順・お客様の字）を JSON に足す。頼むのは条件の話がある番と、地図がまだ無い番だけ（費用）
//      欄は会話ごとの材料（system の固定部分・キャッシュの区切りの外）に足す＝表の yuma・pct が効く・off の会話はプロンプトが1文字も変わらない
//   ③ 受け取り: acceptBrainPrefMap（根拠の無い・決め打ちの必須/NG をゆるめた物は要確認に下げて記録）→ mergePrefMap → condition_tiers.pref_map に保存
// スイッチ PREF_MAP_BRAIN（段階で読む・既定 off）。off の間はどの関数も空・undefined を返す（プロンプトも出力も保存も今まで通り）。
// brain-core の大きな関数には分かれ道を足さない（制御の余白 TS2563）。分かれ道は全部ここに置き、brain-core からは式の中で呼ぶだけ。
import type { SupabaseClient } from "@supabase/supabase-js";
import { stagedOn, STAGE_OFF } from "./switch-stage";
import { buildConditionTiers, strengthOf } from "./condition-tiers";
import { searchModeBrainOn } from "./search-mode-brain";
import { readPrefMap, prefMapLine, prefRuleLine, prefMapRuleItems, acceptBrainPrefMap, mergePrefMap, samePrefMap, PREF_KEYS, type RuleItem } from "./pref-map";

type Env = Record<string, string | undefined>;
export const prefMapBrainOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("PREF_MAP_BRAIN", env, STAGE_OFF);

type PcLike = Record<string, unknown> | null | undefined;
type MsgLike = { sender: string; text: string | null; created_at?: string | null };

/** 材料に要る列（off・検索の形が同じ列をもう読んでいる時は空） */
export function prefMapExtraColumns(env?: Env): string {
  return prefMapBrainOn(env) && !searchModeBrainOn(env) ? ", condition_tiers" : "";
}

/** 条件の話の手がかり（この番で地図を頼むかの線・広めに取る＝取りこぼすと地図が古いまま） */
export const PREF_CUE_RE = /[1-5]\s*(?:S?LDK|DK|K|R)|ワンルーム|間取り|家賃|賃料|[0-9０-９.]+\s*万|予算|管理費|帖|畳|㎡|平米|広さ|エリア|駅|沿線|線沿い|区|周辺|近く|通勤|通学|築|新しい|古|徒歩|歩いて|階|オートロック|バス|トイレ|洗面|キッチン|コンロ|洗濯|収納|ロフト|和室|設備|ペット|猫|犬|入居|引っ越し|引越|初期費用|敷金|礼金|フリーレント|絶対|必須|譲れない|できれば|妥協|最悪|でも可|でもいい|こだわり|条件/;

function customerTexts(messages: ReadonlyArray<MsgLike> | null | undefined): string[] {
  return (messages ?? []).filter((m) => m.sender === "customer" && m.text).map((m) => m.text as string);
}
function latestCustomer(messages: ReadonlyArray<MsgLike> | null | undefined): string {
  let best: MsgLike | null = null;
  for (const m of messages ?? []) if (m.sender === "customer" && m.text && (!best || String(m.created_at ?? "") >= String(best.created_at ?? ""))) best = m;
  return best?.text ?? "";
}

/** この番で地図を頼むか: 地図がまだ無い（初めて作る）か、お客様の直近の発言に条件の話がある */
export function prefMapAskThisTurn(pc: PcLike, messages: ReadonlyArray<MsgLike> | null | undefined): { ask: boolean; full: boolean } {
  if (!pc) return { ask: false, full: false };
  const has = !!readPrefMap(pc as { condition_tiers?: unknown });
  if (!has) return { ask: customerTexts(messages).length > 0 || !!pc.desired_area || !!pc.floor_plan, full: true };
  const t = latestCustomer(messages);
  return { ask: !!t && (PREF_CUE_RE.test(t) || !!strengthOf(t)), full: false };
}

/** 決め打ちの読み（登録の列＋発言・フォームは使わない＝DB の読みを足さない）。失敗は空 */
export function prefRuleOf(pc: PcLike, texts: ReadonlyArray<string>, env?: Env): RuleItem[] {
  try {
    const t = buildConditionTiers({ columns: (pc ?? null) as never, texts, env: env ?? (typeof process !== "undefined" ? process.env : {}) });
    return prefMapRuleItems(t?.parts ?? []);
  } catch { return []; }
}

export const PREF_MAP_FIELD = `"pref_map": [{"item": "${PREF_KEYS.join("|")}", "strength": "must|first|second|ng|unsure", "emphasis": true, "relax_rank": 1, "quote": "お客様の字のまま30字まで", "value": "短い値（1LDK・8万まで 等）"}]（お客様のこだわりの地図・竹内さん 12/09。項目ごとに、お客様にとってどれだけ大事かを会話とヒアリングの答えから決める。must＝外せない（「絶対」「必須」・理由つきで強く言った）／first＝第一の希望／second＝妥協してよい・第二（「〜でも可」「できれば」「あれば嬉しい」）／ng＝避けたい／unsure＝決めつけられない。emphasis＝強く言った・何度も言った。relax_rank＝物件が少ない時にゆるめる順（1＝最初にゆるめてよい・must と ng は null）。quote は必ずお客様の発言・ヒアリングの答えの字をそのまま写す（言い換えない・無ければ書かない）。決め打ちの読みは手がかりで、答えではない（「築浅」が書いてあっても妥協してよいと言っていれば second）。条件の話が無い項目は書かない。地図がある時は、この番で変わった項目だけ書く。この欄は地図を書くだけで、reply_mode・action・返信の方向の決め方は変えない（地図があっても無くても同じ決め方をする）}`;

/** ① 顧客条件の行の後ろに足す材料と出力の欄（off・頼まない番は空） */
export function prefMapCondSuffix(pc: PcLike, messages: ReadonlyArray<MsgLike> | null | undefined, env?: Env): string {
  if (!prefMapBrainOn(env) || !pc) return "";
  const { ask, full } = prefMapAskThisTurn(pc, messages);
  if (!ask) return "";
  const map = readPrefMap(pc as { condition_tiers?: unknown });
  const rule = prefRuleOf(pc, customerTexts(messages).slice(-20), env);
  const lines = [prefMapLine(map) || "こだわりの地図: まだ無い（この番で全部の項目を作る）", prefRuleLine(rule)].filter(Boolean);
  return `${PREF_MAP_MATERIAL_HEAD}\n${lines.join("\n")}${PREF_MAP_OUTPUT_HEAD}${full ? "・全部の項目" : "・この番で変わった項目だけ"}）】JSON の最上位に次の欄も足す: ${PREF_MAP_FIELD}`;
}
/** 材料の見出し（印の数えと同じ字を使う）。2026-12-09 作業員C（統括役の頼み②）: 地図は「何を探す・何を送るか」の材料で、
 *  返信か AIX か・今送るかどうかの判断の材料ではない、と見出しで言い切る（判断が地図に引っぱられないように） */
export const PREF_MAP_MATERIAL_HEAD = "\n【こだわりの地図（物件検索・AIX の物件選びが読む・事実だけ。何を探す・何を送るかの材料で、返信か AIX か・今送るかどうかの判断には使わない）】";
export const PREF_MAP_OUTPUT_HEAD = "\n【出力に足す欄（こだわりの地図";

/** ブレインの JSON から欄を取り出す（off・無い時は undefined＝meta に何も足さない） */
export function prefMapRawOf(parsed: unknown, env?: Env): unknown {
  if (!prefMapBrainOn(env)) return undefined;
  const v = (parsed as { pref_map?: unknown } | null)?.pref_map;
  return Array.isArray(v) ? v : undefined;
}

/** ③ 受け取って保存（meta.pref_map_brain → condition_tiers.pref_map）。返り値は記録用 */
export async function recordBrainPrefMap(
  db: SupabaseClient, meta: Record<string, unknown>, propertyCustomerId: string | null | undefined, conversationId: string | null | undefined, env?: Env,
): Promise<{ saved: boolean; why: string; items?: number; needsCheck?: number; disagree?: number }> {
  if (!prefMapBrainOn(env)) return { saved: false, why: "off" };
  const raw = meta.pref_map_brain;
  if (!raw || !propertyCustomerId) return { saved: false, why: raw ? "物件出しの客が無い" : "ブレインの出力なし" };
  meta.material_marks = { ...((meta.material_marks as Record<string, number> | undefined) ?? {}), pref_map: 1 };
  const { data: row } = await db.from("property_customers")
    .select("desired_area,floor_plan,rent_max,rent_min,building_age,walk_minutes,initial_cost_limit,move_in_time,preferences,ng_points,floor_area_min,other_requests,condition_tiers")
    .eq("id", propertyCustomerId).maybeSingle();
  if (!row) return { saved: false, why: "行が無い" };
  let texts: string[] = [];
  if (conversationId) {
    const { data } = await db.from("messages").select("text").eq("conversation_id", conversationId).eq("sender", "customer").order("created_at", { ascending: false }).limit(200);
    texts = ((data ?? []) as Array<{ text: string | null }>).map((x) => x.text ?? "").filter(Boolean).reverse();
  }
  // ヒアリングの答え・登録の列の字も根拠に数える（フォームは発言の中にある・列は LLM の要約なので最後）
  const colTexts = ["desired_area", "floor_plan", "preferences", "ng_points", "other_requests", "move_in_time"].map((k) => String((row as Record<string, unknown>)[k] ?? "")).filter(Boolean);
  const at = new Date().toISOString();
  const conv = (conversationId ?? "").slice(0, 8);
  const rule = prefRuleOf(row as Record<string, unknown>, texts.slice(-20), env);
  const acc = acceptBrainPrefMap(raw, { customerTexts: [...texts, ...colTexts], rule, at, conv });
  if (!acc || !acc.items.length) return { saved: false, why: "形が違う・項目なし" };
  const prevCt = ((row as { condition_tiers?: unknown }).condition_tiers && typeof (row as { condition_tiers?: unknown }).condition_tiers === "object" ? (row as { condition_tiers: Record<string, unknown> }).condition_tiers : {}) as Record<string, unknown>;
  const prev = readPrefMap({ condition_tiers: prevCt });
  const merged = mergePrefMap(prev, acc.items, { at, conv, full: !prev, disagree: acc.disagree });
  const stat = { items: merged.items.length, needsCheck: merged.items.filter((x) => x.needs_check).length, disagree: acc.disagree.length };
  meta.pref_map = { items: stat.items, needs_check: stat.needsCheck, disagree: stat.disagree, full: !prev };
  if (prev && samePrefMap(prev, merged)) return { saved: false, why: "同じ", ...stat };
  const { error } = await db.from("property_customers").update({ condition_tiers: { ...prevCt, pref_map: merged } }).eq("id", propertyCustomerId);
  return error ? { saved: false, why: error.message, ...stat } : { saved: true, why: "保存した", ...stat };
}

/** 2026-12-09 作業員C（統括役の頼み）: 材料を足した番の印（material_marks.pref_map_material＝足した字数）。試験の道（保存を通らない）でも数えるため、
 *  受け取りの印（pref_map）とは別に、材料を作った時点で立てる。brain-core は materialMarks と condText を渡すだけ（分かれ道はここ） */
export function prefMapMarkInto(marks: Record<string, number>, condText: string): void {
  const t = condText ?? "";
  const i = t.indexOf(PREF_MAP_MATERIAL_HEAD);
  if (i < 0) return;
  const j = t.indexOf(PREF_MAP_OUTPUT_HEAD, i);
  marks.pref_map_material = Math.max(1, (j < 0 ? t.length : j) - i);
}
