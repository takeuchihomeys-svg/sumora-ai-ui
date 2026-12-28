// app/lib/recommend-rooms-jo.ts — AIX【物件オススメ】の材料に、間取り図の読みで「広さの条件（段）に合うか」の判定だけを渡す（連携の地図 recommend.rooms_jo）
//
// 2026-12-02 夕 作業員A（竹内さん「ここの連携がちゃんとできれば…竹内の文とより近くなる。徹底的に強化する」・統括役の順番 4）:
//   竹内さん本人の物件オススメは広さを推す（帖数・㎡）。部屋ごとの帖数は画像の読み（IMAGE_READ_ROOMS）の先にあるが、物件オススメの材料に届いていなかった。
// ■ 竹内さんの答え（12/02 午後）: 間取り図の画像で読んだ帖数は AIX の文に書かない（今の決まりのまま＝property-image-read の「読んだ値は返信の本文の数字の材料にしない」）。
//   合う・合わないの判定にだけ使う。帖数が読めない物件は「帖数は確認」の札として渡す。
// ■ 決め
//   ・材料に出すのは判定の言葉だけ（「第二の段の広さの条件に合う／合わない／帖数は確認」）。読んだ帖数・㎡の数字は出さない（試験で数字が無い事を確かめる）
//     段の条件の字（お客様の言い方「洋室5帖以上」）も出さない＝数字の混ざりの道を作らない
//   ・照らすのは段に広さの条件（room_jo_min＝洋室の帖・floor_area_min＝㎡）がある時だけ。条件の無いお客様には何も足さない
//   ・読むのは AIX ツールが前に読んだ結果（property_pickups.image_facts.rooms・area_sqm・行1つ）だけ。ここで画像は読まない（読む時は D の場面C の部品）
import { noteWriterMark } from "./writer-mark"; // 2026-12-10 作業員C（#1074）: ログだけだった印を AIX の送った記録（conditions_snapshot.writer_marks）に残す
//   ・居室の数が間取りと合わない読み（読み違いの恐れ）・部屋が読めない時は「帖数は確認」
//   ・スイッチ AIX_RECOMMEND_ROOMS_JO（既定 off）。段の読みが要るので PROPERTY_CONDITION_TIERS も on の時だけ
import type { SupabaseClient } from "@supabase/supabase-js";
import { stagedOn, STAGE_OFF } from "./switch-stage";
import { roomsFactsOf } from "./image-read-rooms";
import { tierFitOf, TIER_FIT_JA, type ConditionTiers } from "./condition-tiers";

/** AIX_TIER_FIT_LINE（既定 off・pickup-tiers-reason と同じスイッチ）: この物件が第何の段に合うか（D の tierFitOf）を事実の1行で */
export const recommendTierFitOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("AIX_TIER_FIT_LINE", env, STAGE_OFF);
/** 物件1件の段の1行（段が2つ以上か広さの条件がある時だけ・数字は出さない） */
export function recommendTierFitLine(tiers: ConditionTiers | null | undefined, facts: { plan?: string | null; sqm?: number | null; rooms?: ReadonlyArray<{ name: string; jo: number | null }> | null }): string {
  if (!tiers || !Array.isArray(tiers.tiers) || !tiers.tiers.length) return "";
  const t12 = tiers.tiers.filter((t) => t.rank !== 3); // 2026-12-28 #2024 ③: 段3（第三希望）は第三希望の行で別に探す＝この行の材料の段に数えない（今まで通り）
  const meaningful = t12.length >= 2 || t12.some((t) => t.room_jo_min != null || t.floor_area_min != null);
  if (!meaningful || !facts.plan) return "";
  const fit = tierFitOf(tiers.tiers, facts);
  if (!fit.codes.length) return "";
  return `\n【この物件と条件の段（事実・数字は書かない）】${fit.codes.map((c) => TIER_FIT_JA[c]).join("・")}`;
}

type Env = Record<string, string | undefined>;
export const recommendRoomsJoOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("AIX_RECOMMEND_ROOMS_JO", env, STAGE_OFF);

export type SizeVerdict = "fit" | "unfit" | "check";
export type SizeJudge = { rank: 1 | 2; verdict: SizeVerdict };

/** 段ごとの広さの判定（広さの条件のある段だけ）。数字は返さない */
export function sizeJudgeOf(tiers: ConditionTiers | null | undefined, imageFacts: unknown): SizeJudge[] {
  if (!tiers || !Array.isArray(tiers.tiers)) return [];
  const f = (imageFacts && typeof imageFacts === "object" ? imageFacts : {}) as { rooms?: unknown; floor_plan?: unknown; area_sqm?: unknown };
  const rooms = Array.isArray(f.rooms) ? (f.rooms as Array<{ name?: string | null; jo?: number | null }>) : null;
  const rf = roomsFactsOf(rooms, typeof f.floor_plan === "string" ? f.floor_plan : null);
  const roomOk = !!rf && !rf.count_mismatch && rf.bedroom_max_jo != null;
  const sqm = typeof f.area_sqm === "number" && f.area_sqm > 0 ? f.area_sqm : null;
  const out: SizeJudge[] = [];
  for (const t of tiers.tiers) {
    const rk = t.rank;
    if (rk === 3) continue; // 2026-12-28 #2024 ③: 段3（第三希望）は第三希望の行の材料（この行の照らしには入れない・今まで通り）
    const needJo = t.room_jo_min ?? null;
    const needSqm = t.floor_area_min ?? null;
    if (needJo == null && needSqm == null) continue;
    let verdict: SizeVerdict = "fit";
    if (needJo != null) verdict = !roomOk ? "check" : (rf!.bedroom_max_jo as number) >= needJo ? verdict : "unfit";
    if (needSqm != null && verdict !== "unfit") verdict = sqm == null ? "check" : sqm >= needSqm ? verdict : "unfit";
    out.push({ rank: rk, verdict });
  }
  return out;
}

const VERDICT_JA: Record<SizeVerdict, string> = { fit: "合う", unfit: "合わない", check: "帖数は確認（間取り図から言い切れない）" };

/** 材料の1行（判定の言葉だけ・数字なし）。照らす段が無ければ "" */
export function sizeJudgeLine(js: ReadonlyArray<SizeJudge>): string {
  if (!js.length) return "";
  const bits = js.map((j) => `${j.rank === 1 ? "第一" : "第二"}の段の広さの条件に${VERDICT_JA[j.verdict]}`);
  return `\n【広さの条件との照らし（間取り図の読みで判定した事実・数字は書かない）】${bits.join("／")}`;
}

/** 行と段を読んで材料の1行を返す（スイッチ off・お客様が無い・段が無い・失敗は ""） */
export async function recommendRoomsJoNote(
  db: SupabaseClient,
  row: { id?: string | null; image_facts?: unknown; floor_plan?: string | null } | null | undefined,
  customerId?: string | null,
  deps?: { loadTiers?: (sb: SupabaseClient, id: string) => Promise<ConditionTiers | null> },
): Promise<string> {
  const sizeOn = recommendRoomsJoOn(), fitOn = recommendTierFitOn();
  if ((!sizeOn && !fitOn) || !row || !customerId) return "";
  try {
    const loadTiers = deps?.loadTiers ?? (await import("./pickup-tiers-reason")).loadTiersForCustomer;
    const tiers = await loadTiers(db, String(customerId));
    if (!tiers) return "";
    let facts = row.image_facts;
    if (facts === undefined && row.id) {
      const { data } = await db.from("property_pickups").select("image_facts").eq("id", row.id).maybeSingle();
      facts = (data as { image_facts?: unknown } | null)?.image_facts ?? null;
    }
    const js = sizeOn ? sizeJudgeOf(tiers, facts) : [];
    const sizeLine = sizeJudgeLine(js);
    const f = (facts && typeof facts === "object" ? facts : {}) as { floor_plan?: unknown; area_sqm?: unknown; rooms?: unknown };
    const plan = row.floor_plan ?? (typeof f.floor_plan === "string" ? f.floor_plan : null);
    const fitLine = fitOn ? recommendTierFitLine(tiers, { plan, sqm: typeof f.area_sqm === "number" ? f.area_sqm : null, rooms: Array.isArray(f.rooms) ? (f.rooms as Array<{ name: string; jo: number | null }>) : null }) : "";
    if (sizeLine || fitLine) console.log(JSON.stringify({ tag: "aix:recommend-size-judge", pickupId: row.id ?? null, judges: js, fit: !!fitLine }));
    if (sizeLine || fitLine) noteWriterMark("size_judge"); // #1074
    return `${sizeLine}${fitLine}`;
  } catch (e) {
    console.warn("[recommend-rooms-jo] 広さの照らしができなかった（無しで続ける）:", e instanceof Error ? e.message : String(e));
    return "";
  }
}

/**
 * 2026-12-05 作業員A（竹内さん 12/05 未明「AIX ツールの部分もちゃんと連携・ちゃんと把握できるように」・統括役・AIX_REC_TIERS_FROM_LEDGER 既定 off）:
 *   物件オススメの段の1行（recommendTierFitLine）は、売上サポの行がある時（recommendRoomsJoNote）しか出なかった。
 *   一方で直近の物件オススメの多くは売上サポの行が無い（AIX の画面で画像を付けた）＝条件の段（第一・第二）との照らしが届いていなかった。
 *   行が無い時は、この押下で読んだ資料の台帳（image-read-ledger・読み終わっている時だけ）の間取りと専有㎡で同じ tierFitOf に当てる。
 *   読みの関数は condition-tiers（L2 の画面の第一・第二と同じ）・数字は書かない（12/02・12/03 の決め）・言い回しの指示は書かない
 */
export const recTiersFromLedgerOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("AIX_REC_TIERS_FROM_LEDGER", env, STAGE_OFF);
/** 台帳の物件の間取り・専有㎡（物件が1件の時だけ・無ければ null） */
export function ledgerFitFacts(ledger: { items?: unknown; facts?: unknown } | null | undefined): { plan: string | null; sqm: number | null } | null {
  if (!ledger) return null;
  const items = Array.isArray(ledger.items) ? (ledger.items as Array<{ floorPlan?: unknown; areaSqm?: unknown }>) : [];
  if (items.length !== 1) return null;
  const f = (ledger.facts && typeof ledger.facts === "object" ? ledger.facts : {}) as { areaSqm?: unknown };
  const plan = typeof items[0].floorPlan === "string" && items[0].floorPlan.trim() ? items[0].floorPlan.trim() : null;
  const sqmRaw = typeof items[0].areaSqm === "number" ? items[0].areaSqm : typeof f.areaSqm === "number" ? f.areaSqm : null;
  return plan ? { plan, sqm: sqmRaw != null && sqmRaw > 0 ? sqmRaw : null } : null;
}
/** 売上サポの行が無い物件オススメの段の1行（スイッチ off・行がある・台帳がまだ・段が無い・失敗は ""） */
export async function recTiersFromLedgerNote(
  db: SupabaseClient, customerId: string | null | undefined, ledger: { items?: unknown; facts?: unknown } | null | undefined, hasPickupRow: boolean,
  deps?: { loadTiers?: (sb: SupabaseClient, id: string) => Promise<ConditionTiers | null>; env?: Env },
): Promise<string> {
  if (!recTiersFromLedgerOn(deps?.env) || hasPickupRow || !customerId) return "";
  const facts = ledgerFitFacts(ledger);
  if (!facts) return "";
  try {
    const loadTiers = deps?.loadTiers ?? (await import("./pickup-tiers-reason")).loadTiersForCustomer;
    const line = recommendTierFitLine(await loadTiers(db, String(customerId)), facts);
    if (line) console.log(JSON.stringify({ tag: "aix:rec-tiers-ledger", fit: line.length }));
    if (line) noteWriterMark("rec_tiers_ledger"); // #1074
    return line;
  } catch (e) {
    console.warn("[recommend-rooms-jo] 台帳の段の照らしができなかった（無しで続ける）:", e instanceof Error ? e.message : String(e));
    return "";
  }
}

/**
 * 2026-12-05 作業員A（竹内さん 12/05 未明「AIX ツールもちゃんと連携」・統括役・AIX_CHECK_TIERS 既定 off）:
 *   物件確認した（お客様の持ち込み物件）の文には、その物件がお客様の条件の第何の段に合うかが届いていなかった。
 *   お客様が送った物件の画像の読み（sent_image_properties.facts・source=vision 等・14日で間取り 183/189 行）から、同じ会話・同じ物件名の間取りと㎡を引き、
 *   同じ tierFitOf に当てる（新しい読みは呼ばない・数字は書かない）。物件は2件まで
 */
export const checkTiersOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("AIX_CHECK_TIERS", env, STAGE_OFF);
type SipFacts = { property_name: string | null; facts: unknown };
/** 物件名で送った画像の読みの事実を選ぶ（名前の頭5字が同じ・間取りのある一番新しい行・純関数） */
export function pickSentFacts(rows: ReadonlyArray<SipFacts>, name: string): { plan: string; sqm: number | null } | null {
  const key = String(name ?? "").normalize("NFKC").replace(/\s+/g, "").slice(0, 5);
  if (key.length < 2) return null;
  for (const r of rows) {
    const n = String(r.property_name ?? "").normalize("NFKC").replace(/\s+/g, "");
    if (!n.startsWith(key)) continue;
    const f = (r.facts && typeof r.facts === "object" ? r.facts : {}) as { floor_plan?: unknown; area_sqm?: unknown };
    if (typeof f.floor_plan === "string" && f.floor_plan.trim()) return { plan: f.floor_plan.trim(), sqm: typeof f.area_sqm === "number" && f.area_sqm > 0 ? f.area_sqm : null };
  }
  return null;
}
/** 物件確認した の持ち込み物件の段の1行（スイッチ off・お客様・会話・物件名が無い・段が無い・失敗は ""） */
export async function checkTiersNote(
  db: SupabaseClient, conversationId: string | null | undefined, customerId: string | null | undefined, propertyNames: unknown,
  deps?: { loadTiers?: (sb: SupabaseClient, id: string) => Promise<ConditionTiers | null>; loadSent?: (conv: string) => Promise<SipFacts[]>; env?: Env },
): Promise<string> {
  const names = Array.isArray(propertyNames) ? (propertyNames as unknown[]).map((x) => String(x ?? "").trim()).filter(Boolean).slice(0, 2) : [];
  if (!checkTiersOn(deps?.env) || !conversationId || !customerId || !names.length) return "";
  try {
    const loadTiers = deps?.loadTiers ?? (await import("./pickup-tiers-reason")).loadTiersForCustomer;
    const tiers = await loadTiers(db, String(customerId));
    if (!tiers) return "";
    const rows = deps?.loadSent ? await deps.loadSent(String(conversationId))
      : (((await db.from("sent_image_properties").select("property_name, facts").eq("conversation_id", String(conversationId)).order("created_at", { ascending: false }).limit(60)).data ?? []) as SipFacts[]);
    const parts: string[] = [];
    for (const n of names) {
      const f = pickSentFacts(rows, n);
      const l = f ? recommendTierFitLine(tiers, f).replace(/^\n【[^】]*】/, "") : "";
      if (l) parts.push(`${n}: ${l}`);
    }
    if (parts.length) console.log(JSON.stringify({ tag: "aix:check-tiers", n: parts.length }));
    if (parts.length) noteWriterMark("check_tiers", parts.length); // #1074
    return parts.length ? `\n\n【持ち込みの物件と条件の段（事実・数字は書かない・言い回しは変えない）】${parts.join("／")}` : "";
  } catch (e) {
    console.warn("[recommend-rooms-jo] 持ち込み物件の段の照らしができなかった（無しで続ける）:", e instanceof Error ? e.message : String(e));
    return "";
  }
}

/**
 * 2026-12-05 作業員A（写しの届きの組で段の1行が出なかった）: 試験（テスト専用の会話＋手元のテスト）の時は、問題の写しの元のお客様の段（conditionTiers）と
 *   送った画像の読み（sentImages）を DB の代わりに渡す（C の pickupTiersReasonFor と同じ入れ方・本番は examTestSnapshot が null＝今まで通り DB）
 */
export async function examTiersDeps(body: unknown, conversationId: unknown): Promise<{ loadTiers?: (sb: SupabaseClient, id: string) => Promise<ConditionTiers | null>; loadSent?: (conv: string) => Promise<Array<{ property_name: string | null; facts: unknown }>> } | undefined> {
  try {
    const snap = (await import("./exam-test-snapshot")).examTestSnapshot(body, conversationId) as { conditionTiers?: unknown; sentImages?: Array<Record<string, unknown>> } | null;
    if (!snap) return undefined;
    const ct = snap.conditionTiers && typeof snap.conditionTiers === "object" ? (snap.conditionTiers as unknown as ConditionTiers) : null;
    const sent = Array.isArray(snap.sentImages) ? snap.sentImages.map((r) => ({ property_name: (r.property_name as string | null) ?? null, facts: r.facts })) : null;
    return { ...(ct ? { loadTiers: async () => ct } : {}), ...(sent ? { loadSent: async () => sent } : {}) };
  } catch { return undefined; }
}

/**
 * 2026-12-05 作業員A（見回り・案2・AIX_REC_TIERS_MULTI 既定 off）: 物件オススメの資料が複数の物件（台帳の物件が2件以上）の時。
 *   文を作る前には、どの部屋をオススメ（見出し）にするかが決まっていない（見出しは文を作る側が資料から選ぶ）。
 *   なので1件を当てて選ぶ（誤当ての恐れ）のでなく、資料の物件ごとに「第一の段／第二の段／どの段にも合わない」を並べる（4件まで・数字は書かない）。
 *   見出しにする部屋がどの段かを文の側が知れる。物件名と号室は資料の字のまま（名前の伏せは要らない＝物件名）
 */
export const recTiersMultiOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("AIX_REC_TIERS_MULTI", env, STAGE_OFF);
export type LedgerItemFacts = { name: string; room: string; plan: string; sqm: number | null };
/** 台帳の物件ごとの間取り・㎡（間取りのある物・4件まで・名前の無い物は外す） */
export function ledgerItemsFitFacts(ledger: { items?: unknown } | null | undefined, max = 4): LedgerItemFacts[] {
  const items = Array.isArray(ledger?.items) ? (ledger!.items as Array<{ propertyName?: unknown; roomNumber?: unknown; floorPlan?: unknown; areaSqm?: unknown }>) : [];
  const out: LedgerItemFacts[] = [];
  for (const it of items) {
    const name = typeof it.propertyName === "string" ? it.propertyName.trim() : "";
    const plan = typeof it.floorPlan === "string" ? it.floorPlan.trim() : "";
    if (!name || !plan) continue;
    out.push({ name, room: typeof it.roomNumber === "string" ? it.roomNumber.trim() : "", plan, sqm: typeof it.areaSqm === "number" && it.areaSqm > 0 ? it.areaSqm : null });
    if (out.length >= max) break;
  }
  return out;
}
/** 物件ごとの段の1行（段が2つ以上か広さの条件がある時だけ・物件が2件以上の時だけ・数字は書かない） */
export function recTiersMultiLine(tiers: ConditionTiers | null | undefined, items: ReadonlyArray<LedgerItemFacts>): string {
  if (!tiers || !Array.isArray(tiers.tiers) || !tiers.tiers.length || items.length < 2) return "";
  const t12 = tiers.tiers.filter((t) => t.rank !== 3); // 2026-12-28 #2024 ③: 段3（第三希望）は第三希望の行で別に探す＝この行の材料の段に数えない（今まで通り）
  const meaningful = t12.length >= 2 || t12.some((t) => t.room_jo_min != null || t.floor_area_min != null);
  if (!meaningful) return "";
  const bits: string[] = [];
  for (const it of items) {
    const fit = tierFitOf(tiers.tiers, { plan: it.plan, sqm: it.sqm });
    if (fit.codes.length) bits.push(`${it.name}${it.room ? ` ${it.room}` : ""}: ${fit.codes.map((c) => TIER_FIT_JA[c]).join("・")}`);
  }
  return bits.length >= 2 ? `\n【資料の物件ごとの条件の段（事実・数字は書かない・見出しにする部屋の段を見る）】${bits.join("／")}` : "";
}
/** 複数件の台帳の段の1行（スイッチ off・行がある・お客様が無い・物件が1件以下・失敗は ""） */
export async function recTiersMultiNote(
  db: SupabaseClient, customerId: string | null | undefined, ledger: { items?: unknown } | null | undefined, hasPickupRow: boolean,
  deps?: { loadTiers?: (sb: SupabaseClient, id: string) => Promise<ConditionTiers | null>; env?: Env },
): Promise<string> {
  if (!recTiersMultiOn(deps?.env) || hasPickupRow || !customerId) return "";
  const items = ledgerItemsFitFacts(ledger);
  if (items.length < 2) return "";
  try {
    const loadTiers = deps?.loadTiers ?? (await import("./pickup-tiers-reason")).loadTiersForCustomer;
    const line = recTiersMultiLine(await loadTiers(db, String(customerId)), items);
    if (line) console.log(JSON.stringify({ tag: "aix:rec-tiers-multi", items: items.length }));
    if (line) noteWriterMark("rec_tiers_multi"); // 2026-12-10 作業員C（#1074）: 送った記録の conditions_snapshot.writer_marks に残す
    return line;
  } catch (e) {
    console.warn("[recommend-rooms-jo] 複数件の段の照らしができなかった（無しで続ける）:", e instanceof Error ? e.message : String(e));
    return "";
  }
}
