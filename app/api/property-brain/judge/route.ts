// app/api/property-brain/judge/route.ts
// 物件検索ブレイン: 拡張（ブレインモード）から物件の配列＋顧客IDを受け、条件・過去の物件出しの傾向・利益で判定して返す。
//
// 2026-09-23 竹内「Deepsheekで物件検索のブレインをつくる…物件検索の拡張ツールでもブレインモードつくる」
//
// ■ 流れ
//   1. お客様の条件（property_customers）・過去にスタッフが送った物件（sent_properties・180日）・
//      選定パターン（property_selection_patterns・selected）・見積書の割引額（aix_usage_logs estimate_sheet の本文）を引く
//   2. 純関数（app/lib/property-brain.ts）で1件ずつ pass / hold / drop
//   3. お客様の希望に画像でしか分からない語（バストイレ別・独立洗面・収納・南向き・2階以上）があり、
//      物件に image_url が付いている時だけ DeepSeek で有無を読む（5枚まで・失敗は判定を変えない）
//   4. 判定を property_brain_judgments に残す（後で「外す候補をスタッフが実際に送ったか」＝誤削除を数える材料）
//
// ■ 落とすかどうか（apply_drop）
//   既定は**影の運用**（PROPERTY_BRAIN_DROP 未設定）: 判定と印だけ返し、拡張は全件送る。
//   PROPERTY_BRAIN_DROP=on で drop を実際に外す（影の運用で誤削除0の線が取れてから）。
//   staff_mode=true の時は必ず apply_drop=false（人が選んだ物は減らさない）。
//
// ■ fail-open
//   ここが落ちても拡張は今までどおり全件送る（拡張側で 30秒タイムアウト・エラーは全件送付）。

import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/app/lib/supabase-server";
import {
  buildCustomerProfile, parsePropertyFacts, judgeProperty, applyImageFacts, parseDiscountYen,
  formatBrainNoteLine, countVerdicts,
  type Judgment, type PropertyDataLike, type CustomerLike, type SentRowLike, type PatternRowLike,
} from "@/app/lib/property-brain";
import { readFloorPlanFacts, PROPERTY_BRAIN_IMAGE_MAX_PER_BATCH } from "@/app/lib/property-brain-image";
import { parseEquipmentWants } from "@/app/lib/listing-equipment";
import { matchFromSummary } from "@/app/lib/pickup-equipment";
// 2026-09-24 竹内「AD − 見積書の割引金額が利益。連動する」: 見積書の記録（estimate_records）から割引・利益の中央値
import { loadCustomerProfit } from "@/app/lib/estimate-profit-server";
import { rentMgmtExtraColumns } from "@/app/lib/rent-mgmt-flag";
import { costBrandOf } from "@/app/lib/initial-cost-total";
import { enterSwitchStage, loadSwitchStageCtx, stagedOn } from "@/app/lib/switch-stage";
import { loadJudgeParallel, judgeCacheKey, judgeCacheGet, judgeCachePut, type JudgeLoaders, type JudgeLoaded } from "@/app/lib/judge-parallel-load";

export const maxDuration = 30;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

type ItemIn = { summary?: string | null; data?: PropertyDataLike | null; url?: string | null; image_url?: string | null };
type Body = {
  property_customer_id?: string | null;
  conversation_id?: string | null;
  items?: ItemIn[];
  site?: string | null;
  staff_mode?: boolean | null;
  /** true なら記録も画像の読み取りもしない（監査・実機確認用） */
  dry_run?: boolean | null;
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

// 2026-12-20 作業員W2（JUDGE_PARALLEL_LOAD）: 下の材料の型（今の読み手の戻りの型そのまま）
type ProfitT = Awaited<ReturnType<typeof loadCustomerProfit>>;
type PrefWT = Awaited<ReturnType<typeof import("@/app/lib/customer-pref-learning-server").prefWeightForCustomer>>;
type HookLeanT = Awaited<ReturnType<typeof import("@/app/lib/hook-lean-server").hookLeanForJudge>>;
type ClosingT = Awaited<ReturnType<typeof import("@/app/lib/closing-target-server").loadClosingTargetState>>;
type ProposalRangeT = Awaited<ReturnType<typeof import("@/app/lib/proposal-range-server").loadProposalRange>>["range"];
type ReactionNegT = NonNullable<Awaited<ReturnType<typeof import("@/app/lib/reaction-negatives-server").loadReactionState>>>["negatives"] | null;
type SentLikeT = Awaited<ReturnType<typeof import("@/app/lib/sent-like-server").loadSentLikeProfile>>;
type PrefMapsT = Awaited<ReturnType<typeof import("@/app/lib/pref-map-use-server").prefMapForJudge>>;

/**
 * 2026-12-20 作業員W2（JUDGE_PARALLEL_LOAD・既定 off）: お客様ごとの材料を同時に読む（judge-parallel-load.ts の loadJudgeParallel）。
 *   読み手は off の道と同じ関数・同じ引数。同じお客様・同じ条件の行・同じ会話は60秒控えを使う（送った物件と条件の行は毎回読む）。
 */
// 2026-12-28 統括役（SECOND_PREF_CHILD・既定 off）: personId＝人の行（第二・第三希望の行なら第一希望の行・それ以外は判断する行＝今まで通り）。
//   人に付く材料（利益・こだわりの倍率・成約の狙い・提案の幅・反応・刺さった像）は personId で読む。条件・地図・段は判断する行のまま
async function preloadJudge(customerId: string, conversationId: string | null, customer: CustomerLike, convIds: string[], personId: string = customerId): Promise<JudgeLoaded<ClosingT, ProfitT>> {
  const key = judgeCacheKey(customerId, conversationId, customer, convIds);
  const hit = judgeCacheGet<JudgeLoaded<ClosingT, ProfitT>>(key);
  if (hit) return hit;
  const L: JudgeLoaders<ClosingT, ProfitT> = {
    profit: () => loadCustomerProfit({ propertyCustomerId: personId, conversationIds: convIds }),
    estimateText: async () => {
      if (convIds.length === 0) return null;
      const { data: est } = await supabase.from("aix_usage_logs").select("generated_text")
        .in("conversation_id", convIds).eq("aix_type", "estimate_sheet").order("created_at", { ascending: false }).limit(3);
      for (const r of (est ?? []) as Array<{ generated_text?: string | null }>) {
        const v = parseDiscountYen(r.generated_text);
        if (v != null) return v;
      }
      return null;
    },
    prefW: async () => (await import("@/app/lib/customer-pref-learning-server")).prefWeightForCustomer(supabase, personId),
    hookLean: async () => (await import("@/app/lib/hook-lean-server")).hookLeanForJudge(supabase, customer as never),
    scoringWeights: async () => (await import("@/app/lib/scoring-learning-server")).applyScoringWeightsForJudge(supabase),
    closing: async () => (await import("@/app/lib/closing-target-server")).loadClosingTargetState(supabase, { propertyCustomerId: personId, conversationId }),
    proposalRange: async (closing) => (await (await import("@/app/lib/proposal-range-server")).loadProposalRange(supabase, { propertyCustomerId: personId, conversationId }, { closing: closing as ClosingT })).range,
    reactions: async () => (await (await import("@/app/lib/reaction-negatives-server")).loadReactionState(supabase, personId))?.negatives ?? null,
    sentLike: async () => (await import("@/app/lib/sent-like-server")).loadSentLikeProfile(supabase, personId ?? null),
    ensureTiers: async () => (await import("@/app/lib/customer-created-tiers")).ensureTiersOnRead(supabase, customerId, "judge"),
    prefMaps: async () => (await import("@/app/lib/pref-map-use-server")).prefMapForJudge(supabase, customerId ?? null),
  };
  const t0 = Date.now();
  const got = await loadJudgeParallel(L);
  judgeCachePut(key, got);
  console.log(JSON.stringify({ tag: "property-brain:judge-preload", customer: customerId.slice(0, 8), ms: Date.now() - t0 }));
  return got;
}

/** 画像の読み取りは一度に全部やらず、上限枚数・全体の時間で切る */
const IMAGE_PHASE_BUDGET_MS = 12_000;

export async function POST(req: NextRequest) {
  const startedAt = Date.now();
  let body: Body;
  try { body = (await req.json()) as Body; } catch {
    return NextResponse.json({ ok: false, error: "invalid json" }, { status: 400, headers: CORS });
  }
  const items = Array.isArray(body.items) ? body.items.filter((it) => it && typeof it.summary === "string" && it.summary.trim()) : [];
  if (items.length === 0) {
    return NextResponse.json({ ok: false, error: "items required" }, { status: 400, headers: CORS });
  }
  if (items.length > 60) items.length = 60;

  try {
    // 2026-12-23 作業員W2（台帳 #1481・統括役「入れ物の外で読んでいる」・station-map bdeab349c と同じ型）: 入れ物の外の stagedOn は、その実体が5分以内に
    //   段の表を読めていた時だけ表の段が効く（冷えた実体・間の空いた実体は env だけ＝off）。表で all にした JUDGE_PARALLEL_LOAD と判定の中で読む名前
    //   （PROPERTY_CONDITION_TIERS・PREF_MAP_JUDGE ほか）が、どの実体でも暖かい実体と同じ答えになるよう、段の表をここで読み始め、下の材料の読み（4本）と並べて待ち、
    //   入れ物に入ってから段を読む（待ちは増やさない）。会話 id は渡さない（null）＝入れ物の外の表の読み（SWITCH_NO_CTX_TABLE・all）と同じ答え（pct・yuma は今と同じく効かない）。
    //   loadSwitchStageCtx は失敗・時間切れを空の表（＝env だけ・今と同じ）で返す（reject しない）。select の rentMgmtExtraColumns() は入れ物の前（表に行が無い名前・今と同じ）
    const switchCtxP = loadSwitchStageCtx(null);
    // ── 誰の判定か ──
    let customerId: string | null = body.property_customer_id ?? null;
    if (!customerId && body.conversation_id) {
      const { data: conv } = await supabase.from("conversations").select("property_customer_id").eq("id", body.conversation_id).maybeSingle();
      customerId = (conv as { property_customer_id?: string | null } | null)?.property_customer_id ?? null;
    }
    if (!customerId) {
      return NextResponse.json({ ok: false, error: "property_customer_id required" }, { status: 400, headers: CORS });
    }

    // ── 材料を並列で引く ──
    const since = new Date(Date.now() - 180 * 24 * 3600 * 1000).toISOString();
    const [custRes, sentRes, patRes, convsRes, switchCtx] = await Promise.all([
      supabase.from("property_customers")
        // structure_types: 条件の構造の欄（売上サポ recordPickupBatch と同じ読み・2026-09-25 反証レビュー）
        .select("rent_max, max_rent, rent_min, floor_plan, layout, walk_minutes, building_age, initial_cost_limit, preferences, ng_points, other_requests, additional_conditions, pet, structure_types, move_in_time, created_at, requirement_strength, floor_min" + rentMgmtExtraColumns())
        .eq("id", customerId).maybeSingle(),
      // room_no: 送付済みの照合を号室で見る（同じ建物の別の部屋は外す候補にしない・2026-09-25）
      supabase.from("sent_properties").select("property_name, rent, delivery, source, room_no").eq("property_customer_id", customerId).gte("sent_at", since).limit(500),
      supabase.from("property_selection_patterns").select("selling_points, selection_label").eq("property_customer_id", customerId).order("created_at", { ascending: false }).limit(60),
      supabase.from("conversations").select("id, account").eq("property_customer_id", customerId).limit(10),
      switchCtxP,
    ]);
    enterSwitchStage(switchCtx);
    const customer = custRes.data as CustomerLike | null;
    if (!customer) {
      return NextResponse.json({ ok: false, error: "customer not found" }, { status: 404, headers: CORS });
    }
    // 2026-12-28 統括役（SECOND_PREF_CHILD・既定 off・竹内さん 12/28 15時台「第二希望ある場合…AIXツールしたときもそのお客さんで分析されるようになっているのか」）:
    //   第二・第三希望の行は会話を持たない（会話と line_user_id は第一希望の行だけ・secondary-profile.ts）。子の行の id だけで引くと、会話が無く
    //   （見積の割引・利益・成約の狙い・提案の幅が空）、第一希望で学んだ選び方も第一希望で送った物件も判断の材料に入らない。
    //   → 人に付く材料は人の行（第一希望）と家族の行（第一・第二・第三）から引き直す。条件・地図・段（tier-fit）は判断する行のまま（第二希望の条件で判断する）。
    //   段は入れ物に入ってから読む（上の 12/23 の型）。off・子の無い人・物置の行は scope＝自分だけ＝引き直しは走らない（今まで通り・クエリも1字も変わらない）
    const scope = await (await import("@/app/lib/second-pref-judge-scope")).judgeScopeFor(supabase as never, customerId);
    const personId = scope.personId;
    let sentRows = sentRes.data, patRows = patRes.data, convRows = convsRes.data;
    if (scope.family) {
      const [s2, p2, c2] = await Promise.all([
        supabase.from("sent_properties").select("property_name, rent, delivery, source, room_no").in("property_customer_id", scope.sentIds).gte("sent_at", since).limit(500),
        supabase.from("property_selection_patterns").select("selling_points, selection_label").in("property_customer_id", scope.patternIds).order("created_at", { ascending: false }).limit(60),
        supabase.from("conversations").select("id, account").eq("property_customer_id", scope.personId).limit(10),
      ]);
      if (!s2.error) sentRows = s2.data as typeof sentRows;
      if (!p2.error) patRows = p2.data as typeof patRows;
      if (!c2.error) convRows = c2.data as typeof convRows;
    }

    // 見積書の割引額。2026-09-24 竹内「AD − 見積書の割引金額が利益…連動する」:
    //   ① estimate_records（見積書を物件ごとに残した記録・AD と結び付き済み）の中央値を最優先
    //   ② 無ければ AIX【見積書送る】本文・最新3通の最初に読めた物（旧）
    let discountYen: number | null = null;
    let discountSource = "default";
    const convIds = ((convRows ?? []) as Array<{ id: string }>).map((c) => c.id);
    // 2026-12-20 作業員W2（JUDGE_PARALLEL_LOAD・既定 off・judge-parallel-load.ts）: on の時は下の材料を同時に読み（依存のある物だけ順に）、
    //   同じお客様・同じ条件の行・同じ会話なら60秒は控えを使う。off は今まで通り1本ずつ（下の行がそのまま走る）
    const pre = stagedOn("JUDGE_PARALLEL_LOAD") ? await preloadJudge(customerId, body.conversation_id ?? null, customer, convIds, personId) : null;
    const profit = pre ? pre.profit : await loadCustomerProfit({ propertyCustomerId: personId, conversationIds: convIds });
    if (pre) { discountYen = pre.discountYen; discountSource = pre.discountSource; }
    if (!pre && profit.discountMedianYen != null) { discountYen = profit.discountMedianYen; discountSource = "estimate_records"; }
    if (!pre && discountYen == null && convIds.length > 0) {
      const { data: est } = await supabase.from("aix_usage_logs").select("generated_text")
        .in("conversation_id", convIds).eq("aix_type", "estimate_sheet").order("created_at", { ascending: false }).limit(3);
      for (const r of (est ?? []) as Array<{ generated_text?: string | null }>) {
        const v = parseDiscountYen(r.generated_text);
        if (v != null) { discountYen = v; discountSource = "estimate_sheet_text"; break; }
      }
    }

    const profile = buildCustomerProfile(customer, (sentRows ?? []) as SentRowLike[], (patRows ?? []) as PatternRowLike[], discountYen);
    // 2026-12-11 作業員F（Q10・INITIAL_COST_TOTAL 既定 off）: 仲介手数料・スモ割の床はブランドで違う。会話の account から（拡張の判定は資料の文字層が無い＝保証料等は説明文から読めた分だけ）
    const icBrand = costBrandOf(((convRows ?? []) as Array<{ account?: string | null }>).map((c) => c.account).find(Boolean) ?? null);

    // ── 決定論の判定 ──
    // 2026-09-24 竹内「設備面も見るように」「202号室なら2階」: ここ（拡張の判定）は PDF が無いので、説明文から読めた分だけ
    //   （号室から推した階・説明文に書いてある設備）で売上サポと同じ EQUIP_* を付ける。記載なし（要確認）はここでは付けない
    const equipWants = parseEquipmentWants(customer);
    // 2026-09-29 お客様ごとのこだわりの倍率（scoring_pref_weights の active・表が空なら null＝今まで通り）。付け直す関数にも同じ物を渡す
    const { prefWeightForCustomer } = await import("@/app/lib/customer-pref-learning-server");
    const prefW = pre ? pre.prefW as PrefWT : await prefWeightForCustomer(supabase, personId);
    // 2026-10-06 刺さった新着1件から学んだ特徴の加点（週の学びで関門を通った表だけ・HOOK_LEAN_MODE=off で止める・hook-lean-server）
    const { hookLeanForJudge } = await import("@/app/lib/hook-lean-server");
    const hookLean = pre ? pre.hookLean as HookLeanT : await hookLeanForJudge(supabase, customer as never);
    // 2026-10-06 重みの版（scoring_weights の active・週の学習 scoring-learning が作る）を判定に入れる。版が無い間は定数のまま（今と同じ）・SCORING_WEIGHTS_MODE=off で止める
    const { applyScoringWeightsForJudge } = await import("@/app/lib/scoring-learning-server");
    if (!pre) await applyScoringWeightsForJudge(supabase);
    // 2026-10-07 決め手の条件（会話の「あと一つ」から作る次の物件の像・closing-target）。像に合う物件を上げる（加点だけ・CLOSING_TARGET_MODE=off で止める）
    const { loadClosingTargetState } = await import("@/app/lib/closing-target-server");
    const closing = pre ? pre.closing as ClosingT : await loadClosingTargetState(supabase, { propertyCustomerId: personId, conversationId: body.conversation_id ?? null });
    // 2026-10-13 このお客様に広げて提案してよい範囲（ブレインの判断から・売上サポと同じ値・PROPOSAL_RANGE=off で止める）
    const { loadProposalRange } = await import("@/app/lib/proposal-range-server");
    const proposalRange = pre ? pre.proposalRange as ProposalRangeT : (await loadProposalRange(supabase, { propertyCustomerId: personId, conversationId: body.conversation_id ?? null }, { closing })).range;
    // 2026-10-20 送った物件へのお客様の反応・メモ（売上サポと同じ値・AIX_REACTIONS_LINK=on の時だけ・既定 off＝null）
    const { loadReactionState } = await import("@/app/lib/reaction-negatives-server");
    const reactionNegatives = pre ? pre.reactions as ReactionNegT : (await loadReactionState(supabase, personId))?.negatives ?? null;
    // 2026-11-15 作業員K: 送ってきた・刺さった物件の像（STAR_SENT_LIKE=on の時だけ読む・既定 off は null）
    const sentLike = pre ? pre.sentLike as SentLikeT : await (await import("@/app/lib/sent-like-server")).loadSentLikeProfile(supabase, personId ?? null);
    // 2026-12-09 作業員L2（pref_map ⑤⑦・売上サポと同じ地図・PREF_MAP_JUDGE／PREF_MAP_EQUIP のどちらも off なら読まない）
    // 2026-12-15 作業員W3（CUSTOMER_TIERS_ON_READ・既定 off・案A）: 地図がまだ無く今の列から作れる客だけ、地図を読む前に書いた後の1か所を1回通す
    if (!pre) await (await import("@/app/lib/customer-created-tiers")).ensureTiersOnRead(supabase, customerId, "judge");
    const prefMaps = pre ? pre.prefMaps as PrefMapsT : await (await import("@/app/lib/pref-map-use-server")).prefMapForJudge(supabase, customerId ?? null);
    const equipWantsJ = prefMaps.equip ? { ...equipWants, wants: (await import("@/app/lib/pref-map-use")).prefMapEquipWants(equipWants.wants, prefMaps.equip, (await import("@/app/lib/listing-equipment")).wantLabel) } : equipWants;
    let judgments: Judgment[] = items.map((it, i) => judgeProperty(parsePropertyFacts(it.summary, it.data ?? null), profile, i, { equipment: matchFromSummary(it.summary, equipWantsJ), initialCost: { brand: icBrand }, prefWeight: prefW, hookLean, closingTarget: closing ? { target: closing.target } : null, proposalRange, reactionNegatives, sentLike, prefMap: prefMaps.judge }));

    // ── 画像でしか分からない有無（要る時だけ・5枚まで・時間で切る） ──
    let imageRead = 0, imageOk = 0, imageFailed = 0;
    if (!body.dry_run && profile.imageWants.length > 0 && (process.env.DEEPSEEK_API_KEY ?? "").trim()) {
      const targets = judgments
        .map((j, i) => ({ j, i, url: items[i].image_url ?? null }))
        .filter((t) => t.j.verdict !== "drop" && t.url && /^https?:\/\//.test(t.url))
        .slice(0, PROPERTY_BRAIN_IMAGE_MAX_PER_BATCH);
      if (targets.length > 0) {
        const left = Math.max(2_000, IMAGE_PHASE_BUDGET_MS - (Date.now() - startedAt));
        const results = await Promise.allSettled(targets.map((t) => readFloorPlanFacts(t.url as string, t.j.imageChecks, { timeoutMs: Math.min(left, 8_000) })));
        results.forEach((r, k) => {
          imageRead++;
          if (r.status === "fulfilled" && r.value.facts) {
            imageOk++;
            const t = targets[k];
            judgments[t.i] = applyImageFacts(t.j, r.value.facts, prefW);
          } else imageFailed++;   // 2026-09-25: DeepSeek が2回とも答えなかった＝「読み取れなかった」（判定は変えない・Claude では埋めない）
        });
      }
    }

    judgments = await (await import("@/app/lib/tier-fit-judge-server")).applyTierFitToJudgments(supabase, customerId, judgments, prefW); // 2026-12-02 作業員C: 条件の段の札（PROPERTY_CONDITION_TIERS・既定 off）
    const applyDrop = process.env.PROPERTY_BRAIN_DROP === "on" && body.staff_mode !== true;
    const counts = countVerdicts(judgments);
    const noteLine = formatBrainNoteLine(judgments, applyDrop);

    const out = judgments.map((j) => ({
      index: j.index, rank: j.rank, name: j.name, verdict: j.verdict, score: j.score,
      reason_codes: j.reasonCodes, reasons_ja: j.reasonsJa, confidence: j.confidence, missing: j.missing,
      ad_yen: j.adYen, profit_yen: j.profitYen,
    }));

    const profileSummary = {
      rent_max: profile.rentMax, notes: profile.notes, floor_plan_want: profile.floorPlanWant.raw,
      walk_max: profile.walkMax, building_age_max: profile.buildingAgeMax,
      wants_low_initial_cost: profile.wantsLowInitialCost, low_initial_cost_source: profile.lowInitialCostSource,
      image_wants: profile.imageWants, sent_count: profile.history.sentCount,
      rent_ratio_median: profile.history.rentRatioMedian, discount_yen: profile.discountYen, discount_source: discountSource,
      // 見積書の記録（このお客様）: 件数・AD と結び付いた件数・利益の中央値・利益が出ていない件数
      estimate_records: profit.n > 0 ? { n: profit.n, linked: profit.linked, ad_yen_median: profit.adYenMedian, profit_median_yen: profit.profitMedianYen, negative: profit.negative } : null,
      confidence: profile.confidence,
      // 2026-10-07 決め手の条件（あれば・画面と記録の材料）
      closing_target: closing ? { kind: closing.target.kind, status: closing.status, rationale: closing.target.rationale, v: closing.target.v } : null,
    };

    // ── 記録（影の運用の材料。失敗しても返す） ──
    console.log(JSON.stringify({
      tag: "property-brain:judge", customer: customerId.slice(0, 8), site: body.site ?? null, n: items.length,
      ...counts, apply_drop: applyDrop, image_read: imageRead, image_ok: imageOk, image_failed: imageFailed, ms: Date.now() - startedAt,
      items: out.map((o) => ({ r: o.rank, v: o.verdict, s: o.score, c: o.reason_codes.filter((c) => !/_OK$|_UNKNOWN$/.test(c)) })),
    }));
    if (!body.dry_run) {
      const batchKey = `${customerId.slice(0, 8)}:${new Date(startedAt).toISOString().slice(0, 16)}`;
      const rows = judgments.map((j, i) => ({
        property_customer_id: customerId, site: body.site ?? null, batch_key: batchKey, rank: j.rank,
        property_name: j.name, property_url: items[i].url ?? null, verdict: j.verdict, score: j.score,
        reason_codes: j.reasonCodes, facts: { ...j.facts, rawText: undefined }, summary_text: items[i].summary,
        profile_snapshot: profileSummary, ad_yen: j.adYen, profit_yen: j.profitYen,
        apply_drop: applyDrop, staff_mode: body.staff_mode === true, image_used: j.reasonCodes.some((c) => c.startsWith("IMAGE_")),
      }));
      supabase.from("property_brain_judgments").insert(rows).then(({ error }) => {
        if (error) console.warn("[property-brain] judgments insert failed:", error.message);
      });
    }

    return NextResponse.json({
      ok: true, apply_drop: applyDrop, counts, judgments: out, note_line: noteLine,
      profile_summary: profileSummary, image: { read: imageRead, ok: imageOk, failed: imageFailed, failed_label: imageFailed ? "読み取れなかった" : null }, ms: Date.now() - startedAt,
    }, { headers: CORS });
  } catch (e) {
    console.error(JSON.stringify({ tag: "property-brain:judge-failed", error: e instanceof Error ? e.message : String(e) }));
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500, headers: CORS });
  }
}
