// @ts-nocheck
// GET /api/property-brain/search-params?customerId=xxx
//
// Chrome拡張が物件検索を実行するときに呼ぶ統合エンドポイント。
// ① RAGコンテキスト（顧客条件 + 送付履歴 + エリア知識）を組み立て
// ② resolve-area で station_names / city_codes / route_ids を解決
// ③ 送付履歴から excludePropertyKeys（重複送付防止リスト）を生成
// → Chrome拡張はこの1本を呼ぶだけで全検索パラメータが揃う

import { NextRequest, NextResponse } from "next/server";
import { buildPropertyBrainContext } from "@/app/lib/property-brain-rag";
import { supabase } from "@/app/lib/supabase-server";
import { loadConditionTiers, switchStageCtxForCustomer } from "@/app/lib/condition-tiers-server";
import { enterSwitchStage } from "@/app/lib/switch-stage";
import { ngPointsForSearch } from "@/app/lib/ng-points-grounding-server";
import { ngPointsGroundedOn } from "@/app/lib/ng-points-grounding";
import { tiersAreaPlanOn, tiersPlanBody } from "@/app/lib/tiers-area-plan";

export const maxDuration = 20;

export async function GET(req: NextRequest) {
  const customerId = req.nextUrl.searchParams.get("customerId");
  if (!customerId) {
    return NextResponse.json({ error: "customerId required" }, { status: 400 });
  }
  // 2026-12-03 作業員D: 段階の入れ物に入る（PROPERTY_CONDITION_TIERS の all／yuma を condition_tiers・area_plan に届ける・API_SWITCH_STAGE_ENTRY 既定 off）
  {
    const ctx = await switchStageCtxForCustomer(supabase as never, customerId);
    if (ctx) enterSwitchStage(ctx);
  }

  // ── Step 1: RAGコンテキスト組み立て ──────────────────────────────────────
  const ctx = await buildPropertyBrainContext(customerId);
  if (!ctx) {
    return NextResponse.json({ error: "customer not found" }, { status: 404 });
  }

  const { customer: c, sentHistory, areaKnowledge } = ctx;
  // 2026-12-05 作業員L 2代目（FORM_AREA_NOTE・統括役の決め）: 範囲を書いた後に desired_area が変わった行は area_mode を返さない（auto＝拡張の自動の補正）。
  //   列がまだ無い・読めない時は今まで通り（別の小さな読み・失敗は飛ばす）
  let areaModeOut: string = c.areaMode ?? "auto";
  try {
    const { data: nr, error: ne } = await supabase.from("property_customers").select("desired_area, area_mode, desired_area_note, desired_area_note_fp").eq("id", customerId).maybeSingle();
    if (!ne && nr && (await import("@/app/lib/area-note-fresh")).areaNoteStale(nr as never)) areaModeOut = "auto";
  } catch { /* 今まで通り */ }

  // ── Step 1b（旧 4b・12/05 resolve-area より前に移した＝段の area.plan を resolve-area に渡すため）: 2026-12-02 作業員D 物件出しの条件の段（第一・第二＋エリアの駅の一覧・PROPERTY_CONDITION_TIERS 既定 off）──
  //   お客様のヒアリングの答え（元の言葉）から作る。古い拡張はこの欄を読まないだけ（今のキーは変えない）
  let conditionTiers = null;
  let secondPrefOut = null;
  // 2026-12-28 作業員W1（#2024・第6版 ■5）: 一覧・?id= と同じ印（pref_rank・pref_label・display_name・third_pref_child_id 等）。SECOND_PREF_CHILD off は null＝欄を出さない
  let prefOut: Record<string, unknown> | null = null;
  // 2026-12-02 夜 作業員D: NG の欄は芯のある節だけ（NG_POINTS_GROUNDED・既定 off は元のまま）
  let ngOut: { ng_points: string | null; ng_points_raw?: string | null } = { ng_points: c.ngPoints ?? null };
  try {
    const { data: row } = await supabase.from("property_customers")
      .select("id, customer_name, status, parent_customer_id, profile_label, raw_format_text, desired_area, floor_plan, rent_max, rent_min, building_age, walk_minutes, initial_cost_limit, move_in_time, preferences, ng_points, floor_area_min, condition_tiers")
      .eq("id", customerId).maybeSingle();
    if (row) {
      // 2026-12-05 作業員L 2代目: エリアにサイトごとの駅・区の表記（CONDITION_TIERS_SITES・既定 off＝今と同じ）
      conditionTiers = await (await import("@/app/lib/condition-tiers-sites")).withTiersSites(supabase, await loadConditionTiers(supabase, row));
      // 2026-12-08 夜 作業員D（AREA_SECOND_TIER・既定 off）: 段ごとのエリア（tiers[].area・第二のエリア）
      conditionTiers = await (await import("@/app/lib/area-second-tier")).withAreaSecondTier(supabase, conditionTiers);
      // 2026-12-09 作業員D（PREF_MAP_TIERS・PREF_MAP_RELAX_ORDER・既定 off）: こだわりの地図で第二の段・ゆるめる順（地図なし・off は今のまま）
      conditionTiers = (await import("@/app/lib/pref-map-tiers")).withPrefMapTiers(conditionTiers, (row as { condition_tiers?: unknown }).condition_tiers ?? null);
      // 2026-12-09 作業員E ⑨（PREF_MAP_AREA_UNREAD・既定 off）: エリアの読めない語の「要確認」の行に地図の強さ（地図なし・off は今のまま）
      conditionTiers = (await import("@/app/lib/pref-map-area-unread")).withAreaUnreadPrefMap(conditionTiers, (row as { condition_tiers?: unknown }).condition_tiers ?? null);
      // 2026-12-27 統括役（SECOND_PREF_CHILD・SECOND_PREF_CUSTOMER_ONLY 既定 off・KB 05e032a2）: 第二希望の行がある人の第一希望は第二の段を外す・第二希望の行は第二の段なし（self）・
      //   第二希望の行は項目ごとの状態と根拠（second_pref・hold があれば拡張は探さず要確認）。off は今まで通り
      {
        const spSrv = await import("@/app/lib/second-pref-child-server");
        conditionTiers = await spSrv.secondPrefTiersForApi(supabase, row, conditionTiers);
        if (row.parent_customer_id && (await import("@/app/lib/second-pref-child")).secondPrefChildOn()) secondPrefOut = spSrv.secondPrefForApi((row as { condition_tiers?: unknown }).condition_tiers ?? null);
        prefOut = await spSrv.prefFieldsForApi(supabase, row as never);
      }
      if (ngPointsGroundedOn()) ngOut = await ngPointsForSearch(supabase, row);
    }
  } catch { conditionTiers = null; }

  // ── Step 2: resolve-area でフル解決（station_names / city_codes / route_ids）──
  let resolvedArea = null;
  // 2026-12-05 作業員D（竹内さん「行きやすい等は条件で読んで拡張に渡す」）: 列の言葉で area_plan が作れない時は段の plan を使う（TIERS_AREA_PLAN・既定 off）
  const tiersPlanExtra = tiersPlanBody(conditionTiers, tiersAreaPlanOn());
  const areaText = c.desiredArea || tiersPlanExtra.tiers_area_raw || "";
  if (areaText) {
    const baseUrl =
      process.env.NEXT_PUBLIC_SITE_URL ??
      (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "http://localhost:3000");

    try {
      const res = await fetch(`${baseUrl}/api/resolve-area`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // 2026-10-02 ⑯ 条件欄（「タクシーで帰宅してもそこまでかからない」）も渡す＝resolve-area が決定論の area_plan を作る
        body: JSON.stringify({ desired_area: areaText, area_mode: areaModeOut, free_text: [c.preferences, c.otherRequests].filter(Boolean).join("\n"), ...(tiersPlanExtra.tiers_plan ? { tiers_plan: tiersPlanExtra.tiers_plan } : {}) }),
        signal: AbortSignal.timeout(12_000),
      });
      if (res.ok) resolvedArea = await res.json();
    } catch (e) {
      console.warn("[property-brain/search-params] resolve-area timeout or error:", e.message);
    }
  }

  // ── Step 3: 送付履歴 → 除外リスト生成 ─────────────────────────────────────
  // 「募集中かつ顧客が興味あり」は再送可（除外しない）
  const excludePropertyKeys: string[] = sentHistory
    .filter(s => !(s.recruitmentStatus === "open" && s.customerReaction === "interested"))
    .map(s => `${s.propertyName}_${s.roomNo}`);

  // 過去の反応サマリー（UIヒント用）
  const sentSummary = {
    total: sentHistory.length,
    interested: sentHistory.filter(s => s.customerReaction === "interested").length,
    rejected: sentHistory.filter(s => s.customerReaction === "rejected").length,
    noResponse: sentHistory.filter(s => s.customerReaction === "no_response" || !s.customerReaction).length,
  };

  // ── Step 4: 検索推奨度（Chrome拡張の hold 警告用）───────────────────────────
  const daysSinceLastSent = c.lastPropertySentAt
    ? Math.floor((Date.now() - new Date(c.lastPropertySentAt).getTime()) / 86_400_000)
    : null;

  const recommendation: "search_now" | "hold" | "normal" =
    c.propertySendCount >= 2 && (daysSinceLastSent ?? 999) < 3
      ? "hold"
      : (daysSinceLastSent === null || daysSinceLastSent >= 7)
      ? "search_now"
      : "normal";


  // ── Step 5: レスポンス組み立て ───────────────────────────────────────────────
  return NextResponse.json({
    // 2026-12-02 作業員D: 条件の段（スイッチ off の間は null）
    condition_tiers: conditionTiers,
    // 2026-12-27 統括役（SECOND_PREF_CHILD・既定 off）: 第二希望の行だけ（hold・evidence・items＝項目ごとの state／quote／src）。off・第二希望の行でない時は欄を出さない
    ...(secondPrefOut ? { second_pref: secondPrefOut } : {}),
    // 2026-12-28 作業員W1（#2024・第6版 ■5）: 一覧・?id= と同じ印（SECOND_PREF_CHILD off は欄を出さない）
    ...(prefOut ?? {}),
    // エリアモード
    area_mode: areaModeOut,

    // リアプロ（resolve-area と同一 snake_case キー → popup.js の apiData.realpro.* がそのまま動く）
    realpro: {
      station_names: resolvedArea?.realpro?.station_names ?? areaKnowledge.resolvedStations,
      city_codes:    resolvedArea?.realpro?.city_codes    ?? [],
      route_ids:     resolvedArea?.realpro?.route_ids     ?? [],
    },

    // itandi（同上）
    itandi: {
      line_names:    resolvedArea?.itandi?.line_names    ?? [],
      station_names: resolvedArea?.itandi?.station_names ?? [],
      ward_names:    resolvedArea?.itandi?.ward_names    ?? [],
    },

    // レインズ（同上）
    reins: {
      station_pairs: resolvedArea?.reins?.station_pairs ?? [],
      ward_names:    resolvedArea?.reins?.ward_names    ?? [],
    },

    // 顧客条件フォールバック（調整フォームが空のとき popup.js が使う）
    conditions: {
      rent_min:        c.rentMin,
      rent_max:        c.rentMax,
      floor_plan:      c.floorPlan,
      floor_area_min:  c.floorAreaMin,
      walk_minutes:    c.walkMinutes,
      building_age:    c.buildingAge,
      pet:             c.pet,
      commute_station: c.commuteStation,
      commute_minutes: c.commuteMinutes,
      preferences:     c.preferences,
      ng_points:       ngOut.ng_points,
      ...(ngOut.ng_points_raw !== undefined ? { ng_points_raw: ngOut.ng_points_raw } : {}),
    },

    // 送付履歴 & 重複送付防止（これが brain 統合の主な付加価値）
    exclude_property_keys: excludePropertyKeys,
    sent_summary: sentSummary,

    // 検索推奨ステータス
    recommendation,          // "search_now" | "hold" | "normal"
    property_send_count:  c.propertySendCount,
    days_since_last_sent: daysSinceLastSent,

    // 周辺駅ヒント（広げて検索ボタン用）
    nearby_stations: areaKnowledge.nearbyStations,

    // resolve-area の学習データ（resolve-area と同じキー → popup.js の学習キャッシュ更新がそのまま動く）
    new_stations:    resolvedArea?.new_stations    ?? [],
    new_regions:     resolvedArea?.new_regions     ?? [],
    normalized_area: resolvedArea?.normalized_area ?? null,
    suggested_walk_minutes: resolvedArea?.suggested_walk_minutes ?? null,

    // 2026-10-02 ⑯ 「◯◯に出やすい」の決定論の範囲（拡張はこれがある時、手元の語の分解より先にこの駅で検索する）と家賃の相場の材料
    area_plan: resolvedArea?.area_plan ?? null,
    rent_market: ctx.rentMarket ?? null,
    // 2026-10-02 ⑯ 手順4b: 整理済みの物件検索の知識（希望→スタッフが届けた駅・区／言い直し・人数2人以上）
    learned_areas: resolvedArea?.learned_areas ?? [],
  });
}
