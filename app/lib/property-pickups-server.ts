// app/lib/property-pickups-server.ts
// merge-pdfs の後段で、1回分のピックアップを property_pickups に残す（PDF の文字層・判定・🌟・物件ごとの PDF）。
// 判定は property-brain（純関数）。行の作り方は property-pickups.ts（純関数）。ここは材料を引いて書くだけ。失敗しても投げない。
//
// 2026-09-24 竹内「ピックアップしたのを一度アプリの売上サポに飛ばして、DeepSeek が送る物件とオススメを判断して共有。
//   スタッフは確認してお客さんに送るだけ」「これはブレインモードで拡張ツールを行った時の限定機能」
//   → 呼ぶのは merge-pdfs で拡張の brain_mode=true の時だけ（通常・スタッフモードでは記録しない）
import { supabase } from "@/app/lib/supabase-server";
import { extractPdfText } from "@/app/lib/pdf-text";
import { renderPdfPageToPng } from "@/app/lib/pdf-render";
import { buildPickupRows, parseAdFromPages, agentPagesText, CUSTOMER_PAGE, AGENT_PAGE, type PickupItemInput } from "@/app/lib/property-pickups";
import { listingNameStripEnabled, stripListingAnnotation } from "@/app/lib/listing-name-strip";
// 2026-09-27 竹内「株式会社アズ・スタットは AD 記載なくても基本的に 200% あるから 200% とみなす」（純関数）
import { assumedAdAgentOf, BUILDING_AD_NAME } from "@/app/lib/agent-ad-assume";
// 2026-10-06 竹内「だいじょうぶ」: 元付の決まりの次に、同じ建物の別の部屋の AD でみなす（純関数）
import { sameBuildingAdOf, buildingAdKey, agentLicenseOf, adMonthsOfFacts, buildingAdSourceOfPickupRow, BUILDING_AD_RULE, type BuildingAdSource } from "@/app/lib/building-ad-assume";
import { parseSummaryHead } from "@/app/lib/sent-property-filter";
import { rentMgmtExtraColumns } from "@/app/lib/rent-mgmt-flag";
import { judgeProperty, parsePropertyFacts, applyImageFacts, applyRoomJoToJudgment, fillFactsFromTerms, isSentRoom, ldkJoFromText, type CustomerLike, type CustomerProfile, type PropertyFacts, type SentRowLike, type PatternRowLike, type Judgment } from "@/app/lib/property-brain";
import { buildBatchEquipment } from "@/app/lib/pickup-equipment";
import { parseListingTerms, type ListingTerms } from "@/app/lib/listing-terms";
import { buildPickupTerms } from "@/app/lib/pickup-terms";
import { renovationOfText } from "@/app/lib/listing-renovation";
import { loadCustomerProfit } from "@/app/lib/estimate-profit-server";
import { readPropertyImageDetail, readPropertyImageDetailByTranscript, propertyImageDetailEnabled } from "@/app/lib/property-image-read";
// 2026-10-17 ②: 文字層の無い行の画像読みは書き写し（推論なし）に。旧の画像読み（property_image_detail）は PROPERTY_IMAGE_DETAIL=on の時だけ（14日で 22回中 19回が時間切れ）
const readSheetImage = (url: string, timeoutMs: number, conversationId: string | null) => (propertyImageDetailEnabled() ? readPropertyImageDetail(url, { timeoutMs }) : readPropertyImageDetailByTranscript(url, { timeoutMs, conversationId }));
// 2026-09-29 資料の中身は文字層があれば文字層から（画像の推論の出力が費用の 96%）・同じ物件は 7日以内の行から写す
import { detailSourceFor, readPropertyDetailFromText, reusableLinesByPdfUrl, planDetailSource, detailModelLabel, type TextDetailResult } from "@/app/lib/property-detail-source";
import type { ImageWantKey } from "@/app/lib/property-brain";
import { readFloorPlanFacts, counterKitchenImageReadOn } from "@/app/lib/property-brain-image";
import { dedupeSameBuilding, dedupeNoteJa } from "@/app/lib/pickup-dedupe";
import { recentDuplicateIndexes, RECENT_DUP_WINDOW_MS, type RecentPickupRow } from "@/app/lib/pickup-recent-dup";
import { parseAreaWant, parseCommuteWants, buildPropertyLocation, matchArea, matchCommute, locationReasonCodes, toPickupLocation, type AreaWant, type CommuteWant, type PickupLocation } from "@/app/lib/area-want";
import { parseListingText } from "@/app/lib/listing-text";
import { roomJoFromText } from "@/app/lib/room-jo";
import { buildProfileWithOverride } from "@/app/lib/search-override-judge";
import type { PickupSearchOverride } from "@/app/lib/search-override";

/**
 * 2026-09-25 自動の読み取り（pickup-auto-analyze）を始めてよい締め切り（recordPickupBatch の開始から）。merge-pdfs の maxDuration 300秒に収める。
 *   反証レビューで 150→110 秒: recordPickupBatch は merge-pdfs の結合・順位付け・LINE 送信の後（waitUntil）に始まり、その時間も 300秒に入る。
 *   1件の読み取りは最悪 取得15＋読み40＋読み直し90＋希望の照合30 秒なので、始める線を早めて途中で切られる読みを減らす
 *   （切られても property_pickups の行は先に入れてあるので記録は残る）
 */
const AUTO_ANALYZE_DEADLINE_MS = 110_000;

type LocationWants = { area: AreaWant; commute: CommuteWant[] };
/** 物件の場所（説明文・文字層）と希望のエリア・通勤を照らす（決定論・DeepSeek 0円） */
function locateItem(summary: string, pdfText: string | null, w: LocationWants | null): { codes: string[]; saved: PickupLocation | null } {
  const loc = buildPropertyLocation(summary, pdfText);
  if (!w) return { codes: [], saved: loc.stations.length || loc.ward ? toPickupLocation(loc, null, []) : null };
  const area = matchArea(w.area, loc);
  const commute = matchCommute(w.commute, loc);
  return { codes: locationReasonCodes(area, commute), saved: toPickupLocation(loc, area, commute) };
}

/** 画像を読む上限（1回分）。DeepSeek は1枚 約$0.002〜0.004・15〜25秒。10件を並列で読み、merge-pdfs の 90秒に収める */
const IMAGE_READ_MAX_PER_BATCH = 10;
// 2026-09-24 YUMA テスト: 元付の資料は1枚 27〜40秒（出力 5,600〜8,700 のほぼ推論）。25秒では3件中2件が時間切れで空だった → 70秒
const IMAGE_READ_TIMEOUT_MS = 70_000;

export type RecordPickupInput = {
  batchId: string;
  propertyCustomerId: string | null;
  conversationId: string | null;
  customerName: string | null;
  site: string | null;
  /** 🌟 付きの説明文（merge-pdfs の rankAndAnnotateSummaries の後） */
  summaries: string[];
  /** 説明文と同じ並びの印刷用 PDF の URL（無い時は null） */
  pdfUrls: Array<string | null>;
  /** 説明文と同じ並びの PDF（base64） */
  pdfBase64List: Array<string | null>;
  /**
   * 2026-09-27 案A: メモの上書き（その回だけの一時調整）で検索した回なら、その上書き（search-override-link が web_brain のコマンドから引いた物）。
   *   判定・設備の照合・エリアの照合をこの上書きを重ねた条件で行い、行（property_pickups.search_override）に残す。無ければ登録の条件
   */
  searchOverride?: PickupSearchOverride | null;
  /**
   * 2026-09-27 竹内「ピンポイント検索で検索した物件はピンポイントなので加点する」「ピンポイント検索で行ったか広げて検索を行ったかも分かるように」:
   *   この回を見つけた検索の種類（拡張 v2.5.28〜 が merge-pdfs に送る）。判定に渡し（pinpoint は SEARCH_PINPOINT +10）、行（property_pickups.search_mode）に残す。
   *   null＝分からない（古い拡張）→ 加点しない・画面にも印を出さない
   */
  searchMode?: "pinpoint" | "widen" | null;
  /**
   * 2026-10-06 v2.5.81（⑯・⑰ の測り直し: 送った60回のうち検索の記録が12時間以内にあったのは15回だけ）:
   *   この回の一覧を検索した時の条件（拡張の案内が「検索」を押した時にタブに印＝search-stamp.js・意図した条件 intended と画面に入っていた値 filled）。
   *   行（property_pickups.search_conditions）に残し、AIX の物件ピックアップの文が時刻の窓なしで回から読む
   */
  searchConditions?: Record<string, unknown> | null;
  /** 2026-11-10 この回を見つけた検索の1回（search_audits.run_id）と一括の指示（automation_commands.id）。分からない回は null（列を出さない） */
  searchRunId?: string | null;
  searchCommandId?: string | null;
  /**
   * 2026-09-29 竹内「売上番長のグループにアナウンスされるのは、AIX ツールで物件の解析が終わった時にする」:
   *   merge-pdfs がこの回の本文を★物件出し★グループに送らなかった（ブレイン）時は "deferred"。行（property_pickups.group_notice）に残し、
   *   解析の完了（finishCompleteGroup）が1回だけアナウンスする（pickup-group-announce.ts）
   */
  groupNotice?: "deferred" | null;
};

/**
 * お客様の会話（LINE の宛先）を物件顧客から引く。
 * 2026-10-20 竹内さん（P1 f9d261d4・アカウントの取り違え）: 旧は updated_at が一番新しい会話（同じ人がスモラ・イエヤスにいると話していない方に結ばれた）。
 *   → お客様が最後に話した会話（customer-conversation-server.primaryConversationForCustomer・戻す PICKUP_CONV_BY_CUSTOMER_MSG=off）
 */
async function resolveConversationId(propertyCustomerId: string | null, conversationId: string | null): Promise<string | null> {
  if (conversationId) return conversationId;
  if (!propertyCustomerId) return null;
  const { primaryConversationForCustomer } = await import("@/app/lib/customer-conversation-server");
  return (await primaryConversationForCustomer(supabase, propertyCustomerId)).id;
}

/** 判定のプロフィール（judge API と同じ材料）と、設備の希望を読む条件欄（customer） */
async function loadProfile(propertyCustomerId: string | null, searchOverride: PickupSearchOverride | null = null, o: { moveInSetAt?: boolean } = {}): Promise<{ profile: CustomerProfile; customer: CustomerLike; location: LocationWants | null; moveInSetAtIso: string | null } | null> {
  if (!propertyCustomerId) return null;
  const since = new Date(Date.now() - 180 * 86400_000).toISOString();
  const [custRes, sentRes, patRes, convsRes] = await Promise.all([
    // 2026-09-25: 広さ・条件フォームの原文（間取りの「も可」）・エリア・通勤も引く
    supabase.from("property_customers").select("rent_max, max_rent, rent_min, floor_plan, layout, walk_minutes, building_age, initial_cost_limit, preferences, ng_points, other_requests, additional_conditions, pet, move_in_time, created_at, floor_area_min, raw_format_text, desired_area, commute_station, commute_minutes, structure_types, requirement_strength, floor_min" + rentMgmtExtraColumns()).eq("id", propertyCustomerId).maybeSingle(),
    // room_no: 送付済みの照合を号室で見る（同じ建物の別の部屋は外す候補にしない・2026-09-25）
    supabase.from("sent_properties").select("property_name, rent, delivery, source, room_no").eq("property_customer_id", propertyCustomerId).gte("sent_at", since).limit(500),
    supabase.from("property_selection_patterns").select("selling_points, selection_label").eq("property_customer_id", propertyCustomerId).order("created_at", { ascending: false }).limit(60),
    supabase.from("conversations").select("id").eq("property_customer_id", propertyCustomerId).limit(10),
  ]);
  const registered = custRes.data as (CustomerLike & { desired_area?: string | null; commute_station?: string | null; commute_minutes?: number | null }) | null;
  if (!registered) return null;
  // 2026-12-11 作業員D（統括役 C(1)・MOVE_IN_SET_AT_HISTORY 既定 off）: 入居時期の年の基準を「条件を直した日」（property_condition_history の move_in_time の最後）に。無ければ作った日
  let moveInSetAtIso: string | null = null;
  if (o.moveInSetAt) {
    try {
      const { data: h } = await supabase.from("property_condition_history").select("created_at").eq("property_customer_id", propertyCustomerId).eq("changed_field", "move_in_time").order("created_at", { ascending: false }).limit(1).maybeSingle();
      moveInSetAtIso = (h as { created_at?: string } | null)?.created_at ?? null;
      if (moveInSetAtIso) (registered as CustomerLike).move_in_set_at = moveInSetAtIso;
    } catch { /* 作った日で読む（今まで通り） */ }
  }
  const convIds = ((convsRes.data ?? []) as Array<{ id: string }>).map((c) => c.id);
  const profit = await loadCustomerProfit({ propertyCustomerId, conversationIds: convIds });
  // 2026-09-27 案A: その回の上書きを条件欄に重ねる（上書きした項目だけ・書いていない項目は登録のまま）。
  //   判定（点・verdict）・設備の照合・エリアの照合が同じ重ねた条件を見る → それを読む 👑・画像で分析の対象・カードも同じ値になる
  const built = buildProfileWithOverride(registered, (sentRes.data ?? []) as SentRowLike[], (patRes.data ?? []) as PatternRowLike[], profit.discountMedianYen, searchOverride?.override ?? null);
  const customer = built.customer;
  // 2026-09-25 エリア（desired_area＋自由文の「以外・より北」）と通勤（列・自由文の「◯◯まで30分」）
  const area = parseAreaWant(customer.desired_area, [customer.preferences, customer.other_requests].filter(Boolean).join("\n"));
  const commute = parseCommuteWants(customer);
  return {
    profile: built.profile,
    customer,
    moveInSetAtIso,
    location: area.any || commute.length ? { area, commute } : null,
  };
}

/** そのお客様の直近の記録と照らして、回をまたいだ重複の番号を返す（読めない時は空＝外さない側） */
async function recentDupIndexes(propertyCustomerId: string | null | undefined, summaries: ReadonlyArray<string>, pdfUrls: ReadonlyArray<string | null | undefined>): Promise<Set<number>> {
  if (!propertyCustomerId || summaries.length === 0) return new Set();
  try {
    const sinceIso = new Date(Date.now() - RECENT_DUP_WINDOW_MS).toISOString();
    const { data, error } = await supabase.from("property_pickups").select("property_name, room_no, pdf_url, created_at")
      .eq("property_customer_id", propertyCustomerId).gte("created_at", sinceIso).limit(500);
    if (error) return new Set();
    return recentDuplicateIndexes(summaries, pdfUrls, (data ?? []) as RecentPickupRow[], Date.now());
  } catch { return new Set(); }
}

/**
 * 2026-10-06 竹内さん「だいじょうぶ」: 資料に AD が無い部屋を、同じ建物の別の部屋の AD でみなす（facts を書き換える・判定の前に呼ぶ）。
 *   元: この回の残した部屋・省略した部屋（同じ建物の間引きで落とした部屋＝文字層だけ取ってある）・30日以内の売上サポの行（同じ建物名）。
 *   決まりは building-ad-assume.sameBuildingAdOf（同じ元付・一番低い値・AD1未満は補わない・みなしの数珠つなぎをしない）。読めない時は何もしない
 */
async function fillBuildingAd(
  items: ReadonlyArray<{ summary: string; pdfText: string | null }>,
  keepIdx: ReadonlyArray<number>,
  factsOf: Map<number, PropertyFacts>,
  dropped: ReadonlyArray<{ index: number; summary: string; text: string | null; pages: string[] | null }>,
  batchId: string,
): Promise<void> {
  const need = keepIdx.map((i, k) => ({ i, k })).filter(({ i }) => { const f = factsOf.get(i); return !!f && f.adMonths == null && f.adYen == null && !f.adAssumedBy; });
  if (!need.length) return;
  const nowIso = new Date().toISOString();
  const nameOf = (summary: string, f?: PropertyFacts | null) => parseSummaryHead(summary)?.propertyName || f?.name || null;
  const roomOf = (summary: string, f?: PropertyFacts | null) => parseSummaryHead(summary)?.roomNo || f?.roomNo || null;
  const sources: BuildingAdSource[] = [];
  // この回の残した部屋（資料の値・アズ・スタットのみなしは元にしない）
  keepIdx.forEach((i, k) => {
    const f = factsOf.get(i);
    if (!f || f.adAssumedBy) return;
    sources.push({ name: nameOf(items[k].summary, f), room: roomOf(items[k].summary, f), adMonths: adMonthsOfFacts(f), agent: agentLicenseOf(items[k].pdfText), at: nowIso });
  });
  // 省略した部屋（同じ建物の間引きで落とした部屋）
  for (const d of dropped) {
    const f = parsePropertyFacts(d.summary);
    if (f.adMonths == null && f.adYen == null && d.text) { const ad = parseAdFromPages(d.pages, d.text); f.adMonths = ad.adMonths; f.adYen = ad.adYen; }
    sources.push({ name: nameOf(d.summary, f), room: roomOf(d.summary, f), adMonths: adMonthsOfFacts(f), agent: agentLicenseOf(d.text), at: nowIso });
  }
  // 30日以内の売上サポの行（同じ建物名＝記録の名前の作り方が同じなので名前で引く）
  const names = [...new Set(need.map(({ i, k }) => nameOf(items[k].summary, factsOf.get(i))).filter((n): n is string => !!n && !!buildingAdKey(n)))];
  if (names.length) {
    const { data, error } = await supabase.from("property_pickups").select("property_name, room_no, reason_codes, ad_yen, summary_text, pdf_text, created_at")
      .in("property_name", names).gte("created_at", new Date(Date.now() - BUILDING_AD_RULE.maxDays * 86400_000).toISOString()).order("created_at", { ascending: false }).limit(300);
    if (!error) for (const r of (data ?? []) as Array<Parameters<typeof buildingAdSourceOfPickupRow>[0]>) sources.push(buildingAdSourceOfPickupRow(r));
  }
  const filled: Array<{ rank: number; name: string | null; ad: number; from: string }> = [];
  for (const { i, k } of need) {
    const f = factsOf.get(i)!;
    const a = sameBuildingAdOf({ name: nameOf(items[k].summary, f), room: roomOf(items[k].summary, f), agent: agentLicenseOf(items[k].pdfText), at: nowIso }, sources);
    if (!a) continue;
    f.adMonths = a.adMonths;
    f.adAssumedBy = BUILDING_AD_NAME;
    filled.push({ rank: i + 1, name: f.name ?? null, ad: a.adMonths, from: a.from.map((x) => `${x.room ?? "?"}:${x.adMonths}`).join("・") });
  }
  if (filled.length) console.log(JSON.stringify({ tag: "property-pickups:building-ad", batch: batchId.slice(0, 40), need: need.length, filled }));
}

export async function recordPickupBatch(input: RecordPickupInput): Promise<{ rows: number; withText: number; withBlob: number; withImage: number; imageRead: number; detailFromText: number; detailReused: number; deduped: number; noTextDraw: number; autoAnalyzed: number; autoLevel: string | null; summaryCalled: boolean; groupNotice: "deferred" | null; error: string | null }> {
  // 2026-09-29: detailFromText＝資料の中身を文字層から読んだ件数・detailReused＝7日以内の同じ物件の行から写した件数（画像を読んだ回数は imageRead − この2つ）
  const out = { rows: 0, withText: 0, withBlob: 0, withImage: 0, imageRead: 0, detailFromText: 0, detailReused: 0, deduped: 0, noTextDraw: 0, autoAnalyzed: 0, autoLevel: null as string | null, summaryCalled: false, groupNotice: null as "deferred" | null, error: null as string | null };
  const startedAt = Date.now();
  try {
    if (input.summaries.length === 0) return out;
    // 2026-09-24 竹内「同じ建物だと平米数2㎡以内だと家賃がひくい部屋をここにいれて、他の部屋は売上サポに飛ばさなくて大丈夫。
    //   同じマンションの部屋何個もお客さんに送らないので」→ 売上サポの記録だけ絞る（LINE グループ・結合 PDF・sent_properties は merge-pdfs のまま）。
    //   先に絞るので、落とした部屋の画像の描画・Blob・DeepSeek の読み取りの費用もかからない。順位（【N】）は元の番号のまま＝LINE グループと一致
    // 2026-09-25 送付済みの部屋は「残す部屋」に選ばない（同じ建物のまだ送っていない部屋を残す）→ 判定の材料（送付の記録）を先に読む
    const conversationId = await resolveConversationId(input.propertyCustomerId, input.conversationId);
    // 2026-12-08 作業員C（統括役: 段 yuma→pct→all で上げる）: 入居時期の「いつまで」で読めない希望の札。会話の入れ物の中で段を読み judgeProperty に渡す（property-brain は画面からも読まれるので段の表を import しない）
    const moveInKinds = await (async () => { try { const ss = await import("@/app/lib/switch-stage"); return ss.runWithSwitchStage(await ss.loadSwitchStageCtx(conversationId), () => ss.stagedOn("MOVE_IN_WANT_KINDS_SCORE", process.env, ss.STAGE_OFF)); } catch { return false; } })();
    const searchOverride = input.propertyCustomerId ? (input.searchOverride ?? null) : null;
    const searchMode = input.searchMode === "pinpoint" || input.searchMode === "widen" ? input.searchMode : null;
    // 2026-12-11 作業員D（統括役 B・C・竹内さん 12/11「広さ以外は AIX ツールで分析した方が正確」）: 3本とも既定 off・会話の入れ物の中で段を読む（moveInKinds と同じ形）
    const [scoreTextLoose, moveInSetAt, moveInRentEarly] = await (async () => { try { const ss = await import("@/app/lib/switch-stage"); return ss.runWithSwitchStage(await ss.loadSwitchStageCtx(conversationId), () => [ss.stagedOn("EQUIP_SCORE_TEXT_LOOSE", process.env, ss.STAGE_OFF), ss.stagedOn("MOVE_IN_SET_AT_HISTORY", process.env, ss.STAGE_OFF), ss.stagedOn("MOVE_IN_RENT_EARLY_NOTE", process.env, ss.STAGE_OFF)] as const); } catch { return [false, false, false] as const; } })();
    const loaded = await loadProfile(input.propertyCustomerId, searchOverride, { moveInSetAt });
    // 2026-12-11 作業員F（竹内さんの答え Q10・KB e7e50939・INITIAL_COST_TOTAL 既定 off）: 初期費用の合計（資料の文字層の保証料・鍵交換・火災保険＋ブランドの仲介手数料）。会話の入れ物の中で段を読み、on の時だけブランドを読む
    const initialCostBase = await (async () => { try { const ss = await import("@/app/lib/switch-stage"); const on = await ss.runWithSwitchStage(await ss.loadSwitchStageCtx(conversationId), () => ss.stagedOn("INITIAL_COST_TOTAL", process.env, ss.STAGE_OFF)); if (!on) return { on: false as const }; const acc = conversationId ? ((await supabase.from("conversations").select("account").eq("id", conversationId).maybeSingle()).data as { account?: string | null } | null)?.account ?? null : null; return { on: true as const, brand: (await import("@/app/lib/initial-cost-total")).costBrandOf(acc) }; } catch { return { on: false as const }; } })();
    // C(2): お客様の入居の始まり（move-in-range の from）。資料の入居できる日がこれより30日以上早い物件に「家賃が先に発生」の印（0点）
    const moveInRangeFrom = moveInRentEarly && loaded ? await (async () => { try { const { moveInRangeOf } = await import("@/app/lib/move-in-range"); const c = loaded.customer as CustomerLike; return moveInRangeOf(c.move_in_time ?? null, { nowIso: new Date().toISOString(), setAtIso: loaded.moveInSetAtIso ?? c.created_at ?? null }).from; } catch { return null; } })() : null;
    // B: 資料の言い換え（listing-equipment-loose の LOOSE_FILL・独立洗面台は洗面台とトイレが分かれているの両方が読める時だけ）を採点の設備にも。ok に上げるだけ・ng と設置可は触らない
    const fillFacts = scoreTextLoose ? await (async () => { try { const lo = await import("@/app/lib/listing-equipment-loose"); return (f: import("@/app/lib/listing-equipment").ListingEquipment, t: string | null) => ({ ...f, items: lo.fillLooseEquipment(f.items, t).items }); } catch { return null; } })() : null;
    const profile = loaded?.profile ?? null;
    // 2026-12-09 作業員E ⑧（竹内さんの決定 12/09 f77f229c・PREF_MAP_MOVE_IN 既定 off＝DB も読まない）: 入居時期の決定論の読みが by・asap で無い時だけ、
    //   こだわりの地図の move_in の月の幅の終わりを「いつまで」にする（pref-map-move-in.ts）。決定論と地図の幅の違いはログ pref-map:move-in
    await (async () => {
      try {
        const ss = await import("@/app/lib/switch-stage");
        const on = ss.runWithSwitchStage(await ss.loadSwitchStageCtx(conversationId), () => ss.stagedOn("PREF_MAP_MOVE_IN", process.env, ss.STAGE_OFF));
        if (!on || !profile) return;
        const map = await (await import("@/app/lib/pref-map-use-server")).loadPrefMap(supabase, input.propertyCustomerId ?? null);
        const r = (await import("@/app/lib/pref-map-move-in")).moveInWantWithPrefMap(profile.moveInWant, map);
        if (r.disagree) console.log(JSON.stringify({ tag: "pref-map:move-in", propertyCustomerId: input.propertyCustomerId ?? null, used: r.used, ...r.disagree }));
        if (r.used) profile.moveInWant = r.want;
      } catch { /* 地図の読みの失敗で物件の記録を止めない */ }
    })();
    // 2026-09-29 お客様ごとのこだわりの倍率（scoring_pref_weights の active・customer-pref-learning-server）。表が空なら null＝今まで通りの点。
    //   判定（judgeProperty）と、判定の後で点を付け直す関数（applyRoomJoToJudgment・applyImageFacts）に **同じ物** を渡す（渡さないと倍率なしの点に静かに戻る）
    const { prefWeightForCustomer } = await import("@/app/lib/customer-pref-learning-server");
    const prefW = await prefWeightForCustomer(supabase, input.propertyCustomerId);
    // 2026-10-06 刺さった新着1件から学んだ特徴の加点（週の学びで関門を通った表だけ・HOOK_LEAN_MODE=off で止める・hook-lean-server）
    const { hookLeanForJudge } = await import("@/app/lib/hook-lean-server");
    const hookLean = await hookLeanForJudge(supabase, (loaded?.customer ?? null) as never);
    // 2026-10-07 決め手の条件（会話の「あと一つ」から作る次の物件の像・closing-target）。資料の文字層で設備も見る（加点だけ・CLOSING_TARGET_MODE=off で止める）
    const { loadClosingTargetState } = await import("@/app/lib/closing-target-server");
    const closing = await loadClosingTargetState(supabase, { propertyCustomerId: input.propertyCustomerId, conversationId });
    // 2026-10-13 竹内「お客さんに広げて提案できるところの範囲」: このお客様に広げて提案してよい範囲（ブレインの判断・要望の強さ・決め手の条件から・PROPOSAL_RANGE=off で止める）
    const { loadProposalRange } = await import("@/app/lib/proposal-range-server");
    const proposalRange = (await loadProposalRange(supabase, { propertyCustomerId: input.propertyCustomerId, conversationId }, { closing })).range;
    // 2026-10-06 重みの版（scoring_weights の active）を判定に入れる（版が無い間は定数のまま・SCORING_WEIGHTS_MODE=off で止める・scoring-learning-server）
    const { applyScoringWeightsForJudge } = await import("@/app/lib/scoring-learning-server");
    await applyScoringWeightsForJudge(supabase);
    // 2026-10-20 竹内（P1 1a57c6db）送った物件へのお客様の反応・メモ（上過ぎる・狭い・駅から遠い・高い・古い）を弱い減点で判定へ（AIX_REACTIONS_LINK=on の時だけ・既定 off＝null）
    const { loadReactionState } = await import("@/app/lib/reaction-negatives-server");
    const reactionNegatives = (await loadReactionState(supabase, input.propertyCustomerId))?.negatives ?? null;
    // 2026-11-15 作業員K: 送ってきた・刺さった物件の像（STAR_SENT_LIKE=on の時だけ読む・既定 off は null）
    const sentLike = await (await import("@/app/lib/sent-like-server")).loadSentLikeProfile(supabase, input.propertyCustomerId ?? null);
    // 2026-12-09 作業員L2（pref_map ⑤⑦）: こだわりの地図（PREF_MAP_JUDGE・PREF_MAP_EQUIP のどちらも off なら読まない＝null）
    const prefMaps = await (await import("@/app/lib/pref-map-use-server")).prefMapForJudge(supabase, input.propertyCustomerId ?? null);
    const sentIdx = new Set<number>();
    if (profile && profile.history.sentCount > 0) input.summaries.forEach((s, i) => { try { if (isSentRoom(parsePropertyFacts(s), profile)) sentIdx.add(i); } catch { /* 読めない物は送付済みにしない */ } });
    const dd = dedupeSameBuilding(input.summaries, { isSent: (i) => sentIdx.has(i) });
    out.deduped = dd.dropped.length;
    if (dd.dropped.length > 0) {
      console.log(JSON.stringify({ tag: "property-pickups:dedupe", batch: input.batchId.slice(0, 40), kept: dd.keep.length, dropped: dd.dropped.map((d) => ({ rank: d.rank, name: d.name, area: d.areaSqm, rent: d.rentYen, keptRank: d.keptRank })) }));
    }
    // 2026-10-01 竹内「同じ物件が2つ入ってしまう…2回送ってしまったのが原因…分析した時に省かれるように」:
    //   回をまたいだ重複（同じお客様・同じ部屋を6時間以内にもう記録している）は AIX ツールに入れない（pickup-recent-dup.ts・線は実測）。
    //   送る側（merge-pdfs・LINE グループ・sent_properties）は変えない＝スタッフモードの「人が選んだ物は減らさない」はそのまま。
    //   ここ（画像・Blob・DeepSeek の前）で外して費用もかけない。数秒差で2回が並んで動いた時のために、行を入れる直前にもう一度見る
    const recentDup = await recentDupIndexes(input.propertyCustomerId, input.summaries, input.pdfUrls);
    const keepIdx = recentDup.size ? dd.keep.filter((i) => !recentDup.has(i)) : dd.keep;
    if (recentDup.size) {
      console.log(JSON.stringify({ tag: "property-pickups:recent-dup", batch: input.batchId.slice(0, 40), stage: "start", dropped: [...recentDup].map((i) => i + 1), kept: keepIdx.length }));
    }
    if (keepIdx.length === 0) return out;
    /** 判定の材料（説明文＋AD の補い）。判定は設備の照合（回の全部の行が要る）の後で行う */
    const factsOf = new Map<number, PropertyFacts>();
    // 2026-09-25 竹内「敷金礼金と入居時期、組み込みたい」: 資料の表（文字層）の募集の条件（listing-terms.ts・決定論・DeepSeek 0円）。
    //   敷礼・築年は説明文に無い所だけ埋め（INITIAL_COST_UNKNOWN が 36行中33行だった）、入居時期・定期借家・入居の条件は判定の札に
    const termsOf = new Map<number, { t: ListingTerms; filled: string[] }>();
    // 2026-09-25 竹内「エリアの部分、把握できれば理想」「通勤の部分も沿線の知識」: 物件の場所と希望のエリア・通勤の照合（決定論）
    const locOf = new Map<number, { codes: string[]; saved: PickupLocation | null }>();
    const { put } = await import("@vercel/blob");
    const stamp = Date.now();
    const base = `pickups/${input.batchId.replace(/\.pdf$/i, "")}`;
    const items: PickupItemInput[] = await Promise.all(keepIdx.map(async (i) => {
      const summary = input.summaries[i];
      const b64 = input.pdfBase64List[i] ?? null;
      let pdfText: string | null = null;
      let pdfPageTexts: string[] | null = null;
      let pdfBlobUrl: string | null = null;
      let pageImageUrl: string | null = null;
      let agentImageUrl: string | null = null;
      if (b64) {
        // 2026-09-24 竹内「1ページ目は弊社に帯替えされた資料、2ページ目が元付業者の資料でそこに AD が載る。偶数ページを判断すれば正確」
        //   文字層（両ページ）・1ページ目（弊社＝お客様に送る画像）・2ページ目（元付＝AD・条件を読む画像）を並列で作る
        const [t, pngCustomer, pngAgent] = await Promise.all([
          extractPdfText(b64, { maxPages: 2, maxChars: 8000 }),
          renderPdfPageToPng(b64, { page: CUSTOMER_PAGE, scale: 1.5 }),
          renderPdfPageToPng(b64, { page: AGENT_PAGE, scale: 1.5 }),
        ]);
        pdfText = t.text || null;
        pdfPageTexts = t.pageTexts ?? null;
        // 2026-09-24 竹内「文字が反映されていないバグ」: 文字層がある資料なのに描いた文字が 0 ＝ 文字抜けの画像（cMap が渡っていない等）。
        //   落ちずに「白い表」になるだけで誰も気付けなかったので、数えて警告とログに出す
        if (t.hasText && pngCustomer && pngCustomer.textDraws === 0) {
          out.noTextDraw++;
          console.warn("[property-pickups] 文字層がある資料なのに画像に文字が1つも描かれていない（文字抜け）:", `${base}_${i + 1}`);
        }
        const puts = await Promise.allSettled([
          put(`${base}_${i + 1}_${stamp}.pdf`, Buffer.from(b64, "base64"), { access: "public", contentType: "application/pdf" }),
          pngCustomer ? put(`${base}_${i + 1}_${stamp}_p1.png`, pngCustomer.png, { access: "public", contentType: "image/png" }) : Promise.reject(new Error("no png p1")),
          // 1ページしか無い PDF は pngAgent が null（pdf-render は無いページを丸めない）
          pngAgent ? put(`${base}_${i + 1}_${stamp}_p2.png`, pngAgent.png, { access: "public", contentType: "image/png" }) : Promise.reject(new Error("no png p2")),
        ]);
        const [pdfPut, p1Put, p2Put] = puts;
        if (pdfPut.status === "fulfilled") pdfBlobUrl = pdfPut.value.url; else console.warn("[property-pickups] 物件ごとの PDF を置けない:", String(pdfPut.reason?.message ?? pdfPut.reason));
        if (p1Put.status === "fulfilled") pageImageUrl = p1Put.value.url; else if (pngCustomer) console.warn("[property-pickups] 画像(p1)を置けない:", String(p1Put.reason?.message ?? p1Put.reason));
        if (p2Put.status === "fulfilled") agentImageUrl = p2Put.value.url;
      }
      // 判定の材料: 表の文字（説明文）が正。AD だけは元付の資料（PDF の文字層）にしか無い事が多いので、無ければそこから補う
      const facts = parsePropertyFacts(summary);
      if (facts.adMonths == null && facts.adYen == null && pdfText) {
        // 2026-09-27: AD は元付業者のページ（偶数）から（奇数＝弊社帯の文字で当てない）
        const ad = parseAdFromPages(pdfPageTexts, pdfText);
        if (ad.adMonths != null) facts.adMonths = ad.adMonths;
        else if (ad.adYen != null) facts.adYen = ad.adYen;
        else {
          // 資料に AD の値が無い: 元付業者の決まり（アズ・スタット＝200%）でみなす（元付業者のページ・無ければ全文）
          const ag = assumedAdAgentOf(Array.isArray(pdfPageTexts) && pdfPageTexts.length >= 2 ? agentPagesText(pdfPageTexts) : pdfText);
          if (ag) { facts.adMonths = ag.adMonths; facts.adAssumedBy = ag.name; }
        }
      }
      if (pdfText) {
        const t = parseListingTerms(pdfText);
        termsOf.set(i, { t, filled: fillFactsFromTerms(facts, t) });
        // 2026-09-25 広さ（説明文に無い時は資料の文字層の専有面積）
        if (facts.areaSqm == null) { const a = parseListingText(pdfText).areaSqm; if (a != null) facts.areaSqm = a; }
        // 2026-09-27 居室の帖数（説明文に無い時は資料の文字層の「間取タイプ 1K[洋:6.5畳]」）。読めない時は売上サポの間取り図の読み取りで付け直す
        if (facts.roomJo == null) { const jo = roomJoFromText(pdfText, facts.floorPlan); if (jo != null) { facts.roomJo = jo; facts.roomJoFrom = "資料"; } }
        // 2026-09-29 リビングの帖数（「リビング8帖以上」の希望・資料の文字層だけ）
        if (facts.ldkJo == null) { const lj = ldkJoFromText(pdfText); if (lj != null) facts.ldkJo = lj; }
      }
      factsOf.set(i, facts);
      locOf.set(i, locateItem(summary, pdfText, loaded?.location ?? null));
      const nDropped = dd.droppedCount.get(i) ?? 0;
      return {
        summary, pdfUrl: input.pdfUrls[i] ?? null, pdfBlobUrl, pdfText, judgment: null, pageImageUrl, agentImageUrl, imageLines: null, imageFacts: null,
        recommendedOverride: dd.inheritMark.get(i) ?? null,
        extraReasonsJa: nDropped > 0 ? [dedupeNoteJa(nDropped)] : null,
        fallbackRank: i + 1,
      };
    }));

    // 落とした部屋も LINE グループには送られ sent_properties に記録されている（merge-pdfs）→ AD の補いは落とした部屋にも行う
    //   （売上サポに載せないだけ。見積書の割引と結び付ける材料を失わない）。文字層だけ取る（画像・Blob・DeepSeek は使わない）
    //   2026-09-24: 落とした部屋の文字層は設備の補い（同じ建物の別の部屋に「宅配BOX」と書いてある）にも使う → 文字層は PDF がある部屋は全部取る
    const droppedText = new Map<number, string | null>();
    const droppedPages = new Map<number, string[] | null>();
    await Promise.allSettled(dd.dropped.map(async (d) => {
      const b64 = input.pdfBase64List[d.index] ?? null;
      if (!b64) return;
      const t = await extractPdfText(b64, { maxPages: 2, maxChars: 8000 });
      droppedText.set(d.index, t.text || null);
      droppedPages.set(d.index, t.pageTexts ?? null);
    }));

    // 2026-10-06 竹内さん「だいじょうぶ」: 資料に AD が無い部屋（元付の決まりでもみなせない）は、同じ建物の別の部屋の AD でみなす
    //   （building-ad-assume.ts・この回の部屋／省略した部屋／30日以内の売上サポの行・同じ元付・一番低い値・AD1未満は補わない）。
    //   判定の札 AD_ASSUMED_BUILDING（0点の印）で分かる。送付記録（sent_properties.ad_months）には資料の値でないので書かない（下）
    try { await fillBuildingAd(items, keepIdx, factsOf, dd.dropped.map((d) => ({ index: d.index, summary: input.summaries[d.index], text: droppedText.get(d.index) ?? null, pages: droppedPages.get(d.index) ?? null })), input.batchId); }
    catch (e) { console.warn("[property-pickups] 同じ建物の AD の補いをスキップ:", e instanceof Error ? e.message : String(e)); }

    // 2026-09-24 竹内「宅配BOX付きなども条件なのに入れていない」「設備欄を見る」「202号室なら2階」:
    //   資料の文字層の設備欄を決定論で読み（DeepSeek 0円）、同じ建物の別の部屋（落とした部屋も）で建物単位の設備を補い、
    //   お客様の条件欄の希望と照らす。結果は property_pickups.equipment と判定（EQUIP_*）に入れる
    const eqBatch = buildBatchEquipment([
      // label は補いの根拠に出す名前（LINE の【n】と同じ番号。落とした部屋は「（省略）」付き）
      ...items.map((it, k) => ({ key: `k${k}`, pdfText: it.pdfText, label: `【${keepIdx[k] + 1}】` })),
      ...dd.dropped.map((d) => ({ key: `d${d.index}`, pdfText: droppedText.get(d.index) ?? null, label: `【${d.index + 1}】（省略した部屋）` })),
    ], loaded?.customer ?? null, prefMaps.equip, fillFacts);
    const eqOf = new Map(eqBatch.rows.map((r) => [r.key, r]));
    items.forEach((it, k) => {
      const e = eqOf.get(`k${k}`);
      it.equipment = e?.saved ?? null;
      const i = keepIdx[k];
      const facts = factsOf.get(i);
      const tm = termsOf.get(i);
      const lc = locOf.get(i);
      it.location = lc?.saved ?? null;
      if (profile && facts) {
        try { it.judgment = judgeProperty(facts, profile, i, { equipment: e?.match ?? null, terms: tm?.t ?? null, initialCost: { ...initialCostBase, text: it.pdfText ?? null }, moveInKinds, moveInRangeFrom, locationCodes: lc?.codes ?? null, searchMode, prefWeight: prefW, hookLean, closingTarget: closing ? { target: closing.target, equipmentText: it.pdfText ?? null } : null, proposalRange, reactionNegatives, sentLike, prefMap: prefMaps.judge }); } catch { it.judgment = null; }
      }
      if (tm && tm.t.hasText) {
        try { it.terms = buildPickupTerms(tm.t, profile, { equipment: e?.match ?? null, filled: tm.filled }); } catch { it.terms = null; }
        // 2026-10-06d 竹内「ほかにもリノベーション物件を押している場合もある」: 資料の文字でリノベ済みを読んで残す（🌟の並べ方・star-rank-pickup.renovatedOfPickup）
        if (it.terms) { try { it.terms.renovated = renovationOfText(it.pdfText ?? null); } catch { /* 読めなければ残さない */ } }
      }
    });
    console.log(JSON.stringify({ tag: "property-pickups:terms", batch: input.batchId.slice(0, 40),
      rows: items.map((it) => it.terms ? { l: it.terms.line, f: it.terms.filled, mi: it.terms.want.moveIn?.result ?? null, c: it.terms.want.conditions.map((c) => `${c.key}:${c.status}`) } : null) }));
    if (eqBatch.wants.wants.length > 0) {
      console.log(JSON.stringify({ tag: "property-pickups:equipment", batch: input.batchId.slice(0, 40), wants: eqBatch.wants.wants.length, uncovered: eqBatch.wants.uncovered.length,
        rows: items.map((it) => it.equipment ? { ok: it.equipment.ok, ng: it.equipment.ng, un: it.equipment.unlisted, f: it.equipment.floor } : null) }));
    }

    const droppedAd: Array<{ pdfUrl: string; judgment: Judgment | null }> = [];
    if (profile) {
      for (const d of dd.dropped) {
        const pdfUrl = input.pdfUrls[d.index] ?? null;
        if (!pdfUrl) continue;
        const facts = parsePropertyFacts(input.summaries[d.index]);
        const text = droppedText.get(d.index) ?? null;
        if (facts.adMonths == null && facts.adYen == null && text) {
          const ad = parseAdFromPages(droppedPages.get(d.index) ?? null, text);
          if (ad.adMonths != null) facts.adMonths = ad.adMonths;
          else if (ad.adYen != null) facts.adYen = ad.adYen;
          else { const pg = droppedPages.get(d.index) ?? null; const ag = assumedAdAgentOf(pg && pg.length >= 2 ? agentPagesText(pg) : text); if (ag) { facts.adMonths = ag.adMonths; facts.adAssumedBy = ag.name; } }
        }
        const dt = text ? parseListingTerms(text) : null;
        if (dt) fillFactsFromTerms(facts, dt);
        if (facts.areaSqm == null && text) { const a = parseListingText(text).areaSqm; if (a != null) facts.areaSqm = a; }
        const dl = locateItem(input.summaries[d.index], text, loaded?.location ?? null);
        let judgment: Judgment | null = null;
        try { judgment = judgeProperty(facts, profile, d.index, { equipment: eqOf.get(`d${d.index}`)?.match ?? null, terms: dt, initialCost: { ...initialCostBase, text: text ?? null }, moveInKinds, moveInRangeFrom, locationCodes: dl.codes, searchMode, prefWeight: prefW, hookLean, closingTarget: closing ? { target: closing.target, equipmentText: text } : null, proposalRange, reactionNegatives, sentLike, prefMap: prefMaps.judge }); } catch { judgment = null; }
        droppedAd.push({ pdfUrl, judgment });
      }
    }

    // AD が PDF の文字層から取れたら、送付記録（sent_properties・同じ印刷用 URL の行）にも入れる（見積書の割引と結び付ける材料）
    await Promise.allSettled([...items, ...droppedAd].map(async (it) => {
      const j = it.judgment;
      if (!it.pdfUrl || !j || (j.facts.adMonths == null && j.facts.adYen == null)) return;
      // 2026-10-06 同じ建物の別の部屋でみなした AD は資料の値ではないので送付記録に書かない（見積書の割引と結ぶ材料は資料の値だけ）
      if (j.facts.adAssumedBy === BUILDING_AD_NAME) return;
      await supabase.from("sent_properties")
        .update({ ad_months: j.facts.adMonths ?? null, ad_yen: j.adYen ?? j.facts.adYen ?? null })
        .eq("property_url", it.pdfUrl).is("ad_months", null);
    }));

    // 2026-09-24 竹内「PDF の文字だけではよくない。資料を読み取れる形にしたい」:
    //   画像になった資料を DeepSeek が読む。①資料に書いてある条件（駐車場・ペット・保証会社・設備… 有無・可否だけ）
    //   ②お客様の希望に画像でしか分からない語（バストイレ別・独立洗面・収納・南向き・2階以上）があれば、その有無で判定を更新
    //   失敗は判定を変えない（設計知見: 推論モデルは答え0文字で失敗する・失敗は記録に残さない）
    //   読むのは**元付業者の資料（2ページ目）**。無ければ1ページ目（竹内「偶数ページを画像として判断すればより正確」）
    // 2026-09-29 竹内「昨日かなり DeepSeek で API 費用を使った。更に節約できないか」（property-detail-source.ts に経緯）:
    //   ①文字層がある資料は画像を送らず、文字層を DeepSeek（推論なし・温度0・$0.001・1.6秒）で読む（9/28 は 973/973 行が文字層あり）
    //   ②文字層が無い／薄い（白い表）資料は、同じ印刷用 URL（pdf_url）の行が 7日以内に image_lines を持っていれば写す（同じ物件を二度読まない）
    //   ③それも無ければ今までどおり画像（推論 low）。文字層の読み取りが失敗した時も画像に倒す
    //   （写しを文字層の行に使わない理由は property-detail-source.ts の頭・検証の反証: 写しは画像読みの揺れと古さを持ち込むだけで節約は週 $0.1）
    //   希望の照合（readFloorPlanFacts・間取り図の有無）は画像でしか分からないので今までどおり画像
    const reusable = await (async () => {
      // 写すのは文字層が無い行だけなので、その行の pdf_url だけ引く（全行が文字層ありなら DB を読まない）
      const urls = [...new Set(items.filter((it) => detailSourceFor(it.pdfText, !!(it.agentImageUrl || it.pageImageUrl)) !== "text").map((it) => it.pdfUrl).filter((u): u is string => !!u))];
      if (urls.length === 0) return new Map<string, string[]>();
      try {
        const { data, error } = await supabase.from("property_pickups").select("pdf_url, image_lines, created_at")
          .in("pdf_url", urls).not("image_lines", "is", null).gte("created_at", new Date(Date.now() - 7 * 86_400_000).toISOString())
          .order("created_at", { ascending: false }).limit(200);
        if (error) { console.warn("[property-pickups] 前の回の image_lines を引けない:", error.message); return new Map<string, string[]>(); }
        return reusableLinesByPdfUrl((data ?? []) as Array<{ pdf_url: string | null; image_lines: unknown; created_at: string | null }>, Date.now());
      } catch (e) { console.warn("[property-pickups] 前の回の image_lines を引けない:", e instanceof Error ? e.message : e); return new Map<string, string[]>(); }
    })();
    const targets = items.map((it, i) => ({ it, i }))
      .filter((x) => x.it.agentImageUrl || x.it.pageImageUrl || detailSourceFor(x.it.pdfText, false) === "text")
      .slice(0, IMAGE_READ_MAX_PER_BATCH);
    out.withImage = items.filter((it) => it.pageImageUrl || it.agentImageUrl).length;
    // 行ごとの出所（image_details.model に残す・items と rows は同じ並び）
    const detailSourceOf = new Map<number, string>();
    await Promise.allSettled(targets.map(async ({ it, i }) => {
      const url = (it.agentImageUrl ?? it.pageImageUrl) ?? null;
      // 設備欄で ○/× が決まった希望（バストイレ別・独立洗面・南向き・2階以上）は画像で読み直さない（judgeProperty の imageChecks）
      const wants0 = it.judgment ? it.judgment.imageChecks : (profile?.imageWants ?? []);
      // 2026-11-21 作業員G（台帳 #477・竹内さん「カウンターキッチンを画像から読み取るようにして判定する」）:
      //   お客様がカウンターキッチンを希望していて、資料の文字では分からない（equipment.match が unlisted）行だけ、同じ1回の読みに counter_kitchen を足す。
      //   60日で希望154行のうち127行が文字では分からない（文字層にカウンター・対面の語は 0/127）。結果は image_facts.counter_kitchen に入るだけで、
      //   判定（applyImageFacts は imageChecks しか見ない）には入らない＝目の監査で誤り0を確かめてから K2 が EQUIP_WISH_IMAGE で使う。
      //   既定 off（COUNTER_KITCHEN_IMAGE_READ=on・off の時は問いも1文字も変わらない）。出すのは物件の資料の画像だけ
      const wantCounter = counterKitchenImageReadOn()
        && (it.equipment?.match ?? []).some((m) => m.key === "counter_kitchen" && m.result === "unlisted")
        && !wants0.includes("counter_kitchen");
      const wants: ImageWantKey[] = wantCounter ? [...wants0, "counter_kitchen"] : wants0;
      // 2026-09-29 検証の反証: 写しは**文字層が無い行だけ**（planDetailSource・文字層がある行は毎回文字層で読む＝$0.001 で正確・新しい）
      const plan = planDetailSource(it.pdfText, !!url, it.pdfUrl ? reusable.get(it.pdfUrl) ?? null : null);
      let source: string = plan.source;
      const [detail0, facts] = await Promise.all([
        plan.source === "reuse" ? Promise.resolve({ kind: "property" as const, lines: plan.lines, raw: "" })
          : plan.source === "text" ? readPropertyDetailFromText(it.pdfText as string, { conversationId })
          : plan.source === "image" && url ? readSheetImage(url, IMAGE_READ_TIMEOUT_MS, conversationId ?? null)
          : Promise.resolve({ kind: "other" as const, lines: [] as string[], raw: "" }),
        wants.length > 0 && url ? readFloorPlanFacts(url, wants, { timeoutMs: Math.min(IMAGE_READ_TIMEOUT_MS, 60_000) }) : Promise.resolve(null),
      ]);
      let detail: { kind: string; lines: string[]; raw: string } = detail0;
      // 文字層の読み取りが失敗（DeepSeek の一時障害・空返事2回）したら旧どおり画像に倒す（費用は失敗した回だけ）
      if (plan.source === "text" && (detail0 as TextDetailResult).failed && url) {
        detail = await readSheetImage(url, IMAGE_READ_TIMEOUT_MS, conversationId ?? null);
        source = "image";
        console.warn(JSON.stringify({ tag: "property-pickups:text-detail-fallback", batch: input.batchId.slice(0, 40), i }));
      }
      if (source === "reuse") out.detailReused++; else if (source === "text") out.detailFromText++;
      if (detail.kind === "property" && detail.lines.length > 0) {
        detailSourceOf.set(i, source);
        it.imageLines = detail.lines; out.imageRead++;
        // 2026-09-27 資料の画像の行（「間取り: 1K【洋6帖】」）に帖数があれば、洋室の帖数の要確認を付け直す
        if (it.judgment && profile?.roomJoWant) it.judgment = applyRoomJoToJudgment(it.judgment, profile.roomJoWant, roomJoFromText(detail.lines.join("\n"), it.judgment.facts.floorPlan), "資料", prefW);
      }
      if (facts?.facts) {
        it.imageFacts = facts.facts;
        if (it.judgment) it.judgment = applyImageFacts(it.judgment, facts.facts, prefW);
        if (!it.imageLines) out.imageRead++;
      }
      void i;
    }));
    await (await import("@/app/lib/tier-fit-judge-server")).applyTierFitToItems(supabase, input.propertyCustomerId, items, prefW); // 2026-12-02 作業員C: 条件の段の札（PROPERTY_CONDITION_TIERS・既定 off）
    // 2026-09-25 一番オススメ: 行の recommended（🌟★=2・🌟=1）は merge-pdfs で判定の**前**に DeepSeek が付けた印のまま残す（書き換えない）。
    //   売上サポの「一番オススメ」は判定の後の点の1位（👑・pickup-best の pickCustomerBest／roundBestId）で画面と「完了」のまとめが決め、
    //   recommended は「点が並んだ時の順番」（pickCustomerBest の tail・compareForReview）の材料にだけ使う。
    //   ここで付け直さない理由: 画像で分析が要るお客様の 👑 はこの後の自動の読み取り（pickup-auto-analyze）の点で決まり、回をまたいで変わる
    //   （ここで判定の点で付け直すと、画面の 👑 と食い違う印が DB に残る）。DeepSeek が何を選んだかの記録も消えない
    let rows = buildPickupRows({
      batchId: input.batchId, propertyCustomerId: input.propertyCustomerId, conversationId,
      customerName: input.customerName, site: input.site,
    }, items).map((r) => (searchOverride && loaded ? { ...r, search_override: searchOverride } : r))
      // 2026-09-27 ピンポイントか広げてか（分からない回は列を出さない＝列を足す前の DB にも書ける）
      .map((r) => (searchMode ? { ...r, search_mode: searchMode } : r))
      // 2026-10-06 v2.5.81 この回の一覧を検索した時の条件（分からない回は列を出さない）
      .map((r) => (input.searchConditions ? { ...r, search_conditions: input.searchConditions } : r))
      // 2026-11-10 検索の回・一括の指示（分からない回は列を出さない）
      .map((r) => (input.searchRunId ? { ...r, search_run_id: input.searchRunId } : r))
      .map((r) => (input.searchCommandId ? { ...r, search_command_id: input.searchCommandId } : r))
      // 2026-09-29 ブレインの回（★物件出し★グループへは解析の完了で1回知らせる）
      .map((r) => (input.groupNotice === "deferred" ? { ...r, group_notice: "deferred" } : r))
      // 2026-10-28 LISTING_NAME_STRIP=on: 物件名のサイト名・「最新」の付記（ITANDI の「ACT正雀(イタンジ最新)」）を外して記録する（listing-name-strip）
      .map((r) => (listingNameStripEnabled() && r.property_name ? { ...r, property_name: stripListingAnnotation(r.property_name) } : r));
    // 入れる直前にもう一度（同じ部屋の別の回が先に入った時）
    const lateDup = await recentDupIndexes(input.propertyCustomerId, rows.map((r) => r.summary_text), rows.map((r) => r.pdf_url ?? null));
    if (lateDup.size) {
      console.log(JSON.stringify({ tag: "property-pickups:recent-dup", batch: input.batchId.slice(0, 40), stage: "insert", dropped: lateDup.size }));
      rows = rows.filter((_, k) => !lateDup.has(k));
      if (rows.length === 0) return out;
    }
    let ins = await supabase.from("property_pickups").insert(rows).select("id");
    // 2026-09-29: group_notice 列を本番に足す前に動いても記録は残す（印が落ちる＝groupNotice null を返し、merge-pdfs が今まで通りグループに送る）
    let noticeStored = input.groupNotice === "deferred";
    if (ins.error && /group_notice/.test(ins.error.message)) {
      console.warn("[property-pickups] group_notice 列が無いので外して記録:", ins.error.message);
      noticeStored = false;
      ins = await supabase.from("property_pickups").insert(rows.map((r) => { const { group_notice: _g, ...rest } = r as typeof r & { group_notice?: unknown }; void _g; return rest; })).select("id");
    }
    // 2026-10-06: search_conditions 列を本番に足す前に動いても記録は残す
    if (ins.error && /search_conditions/.test(ins.error.message)) {
      console.warn("[property-pickups] search_conditions 列が無いので外して記録:", ins.error.message);
      ins = await supabase.from("property_pickups").insert(rows.map((r) => { const { search_conditions: _c, ...rest } = r as typeof r & { search_conditions?: unknown }; void _c; return rest; })).select("id");
    }
    // 2026-09-27: search_mode 列を本番に足す前に動いても記録は残す（加点は判定で済んでいる・印だけ落ちる）
    if (ins.error && /search_mode/.test(ins.error.message)) {
      console.warn("[property-pickups] search_mode 列が無いので外して記録:", ins.error.message);
      ins = await supabase.from("property_pickups").insert(rows.map((r) => { const { search_mode: _m, ...rest } = r as typeof r & { search_mode?: unknown }; void _m; return rest; })).select("id");
    }
    // 2026-09-27: search_override 列を本番に足す前に動いても記録は残す（判定は上書きで済んでいる・印だけ落ちる）
    if (ins.error && /search_override/.test(ins.error.message)) {
      console.warn("[property-pickups] search_override 列が無いので外して記録:", ins.error.message);
      ins = await supabase.from("property_pickups").insert(rows.map((r) => { const { search_override: _s, ...rest } = r as typeof r & { search_override?: unknown }; void _s; return rest; })).select("id");
    }
    // 2026-09-25: location 列を本番に足す前に動いても記録は残す（列が無い時は location を外して入れ直す）
    if (ins.error && /location/.test(ins.error.message)) {
      console.warn("[property-pickups] location 列が無いので外して記録:", ins.error.message);
      ins = await supabase.from("property_pickups").insert(rows.map(({ location: _l, ...r }) => r)).select("id");
    }
    const { error } = ins;
    if (error) { out.error = error.message; return out; }
    out.rows = rows.length;
    out.groupNotice = noticeStored ? "deferred" : null;
    const insertedIds = ((ins.data ?? []) as Array<{ id: number }>).map((r) => r.id);
    out.withText = rows.filter((r) => r.pdf_has_text).length;
    out.withBlob = rows.filter((r) => r.pdf_blob_url).length;
    // 画像から読んだ条件は、引用返信・ブレインが同じ表（image_details）から引けるように残す（既存の仕組みと同じ鍵＝画像の URL）
    //   model 列に出所（text:／reuse／image:）を付ける（2026-09-29・detailModelLabel。列は text なので列追加なし）
    const detailModel = (process.env.PROPERTY_IMAGE_MODEL ?? "deepseek-flash").trim();
    const detailRows = rows.map((r, i) => ({ r, i })).filter(({ r }) => (r.agent_image_url || r.page_image_url) && r.image_lines && r.image_lines.length > 0)
      .map(({ r, i }) => ({ image_url: (r.agent_image_url ?? r.page_image_url) as string, conversation_id: conversationId, kind: "property", lines: r.image_lines, model: detailModelLabel(detailSourceOf.get(i) ?? "image", detailModel), read_at: new Date().toISOString() }));
    if (detailRows.length > 0) {
      const { error: dErr } = await supabase.from("image_details").upsert(detailRows, { onConflict: "image_url" });
      if (dErr) console.warn("[property-pickups] image_details に残せない:", dErr.message);
    }
    // 2026-09-25 竹内「売上サポに送られたら、条件指定あれば間取り図とか設備も自動的に読み取る」「文章の部分も要約できるように」:
    //   ①画像でしか分からない希望があるお客様だけ、この回の物件を「🔍 画像で分析」と同じ形で自動で読む（pickup-auto-analyze）
    //   ②条件の自由文のうち決定論で読めない節だけ DeepSeek で要約して保存（文が変わっていなければ呼ばない）
    //   どちらも同じ waitUntil の中（応答は待たせない）・失敗しても記録は残す
    // 2026-09-26 竹内「物件検索全部完了してから分析するようにする。分けるごとに物件分析されている」:
    //   ①の画像で分析は届くたびには読まない。お客様の分かる回は、まとめ（拡張の「完了」／最後の物件から3分の自動まとめ）の
    //   finishCompleteGroup が、まとめた全件から点の高い順に最大20件を1回で読む（pickAutoTargets）。
    //   旧は回ごとに「その回の順位の上から20件」を読んでいた＝リアプロの一括が 2件ずつ7回に分かれると、点の低い物件まで回ごとに読んでいた。
    //   お客様の分からない回（property_customer_id なし）は自動まとめに乗らないので、今まで通りここで読む
    //   ②条件の要約は文が変わっていなければ DeepSeek を呼ばない（2回目以降の回は保存の読み出しだけ）ので、ここのまま（merge-pdfs の🌟が次の回で使う）
    const [auto, summary] = await Promise.allSettled([
      input.propertyCustomerId
        ? Promise.resolve(null)
        : import("@/app/lib/pickup-auto-analyze").then(({ autoAnalyzeBatch }) => autoAnalyzeBatch({
          ids: insertedIds, propertyCustomerId: input.propertyCustomerId, conversationId, deadlineAt: startedAt + AUTO_ANALYZE_DEADLINE_MS,
        })),
      input.propertyCustomerId
        ? import("@/app/lib/condition-summary-server").then(({ loadConditionSummary }) => loadConditionSummary(input.propertyCustomerId, { allowLlm: true, conversationId }))
        : Promise.resolve(null),
    ]);
    if (auto.status === "fulfilled" && auto.value) { out.autoAnalyzed = auto.value.analyzed; out.autoLevel = auto.value.level; }
    if (summary.status === "fulfilled" && summary.value) out.summaryCalled = summary.value.called;
    return out;
  } catch (e) {
    out.error = e instanceof Error ? e.message : String(e);
    return out;
  } finally {
    console.log(JSON.stringify({ tag: "property-pickups:record", batch: input.batchId.slice(0, 40), customer: input.propertyCustomerId?.slice(0, 8) ?? null, override: input.searchOverride ? (input.searchOverride.command_id?.slice(0, 8) ?? "yes") : null, search_mode: input.searchMode ?? null, group_notice_in: input.groupNotice ?? null, ...out }));
  }
}
