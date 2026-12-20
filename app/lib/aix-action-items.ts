// app/lib/aix-action-items.ts
// 売上番長グループの「AIX要対応」（2026-09-12 竹内方針）
//   「AIXの要対応がスタッフが特に行う部分。売上番長のグループに送られるのはAIX要対応の指示だけ。
//    お客さん名と【AIX】ボタンの種類の指示がLINEで届く。物件出しのように一覧をつくって完了したら✅」
//
// 1会話につき未完了（pending）は1件。判断者はブレインだけ（[[feedback-brain-owns-aix]]）:
//   登録・1件通知  … brain-core runBrainAndNotify（ブレインが今回の顧客発言を見て AIX 必要と判断した時。発言が48時間より古ければしない）
//   不要になった   … 同じく runBrainAndNotify（ブレインが AIX なしと判断し直した時 → dismissed。通知しない）
//                    2026-09-27: お客様が止まった・断ったとブレインが読んだ時も（brainPausedCustomer → dismissed_reason=brain_customer_paused）
//   完了（✅）     … log-aix-usage（その会話でスタッフが AIX を送った時・done_by=aix）
//                    2026-09-27: 通常の返信の本文で AIX の仕事を済ませた時（send-line-message → completeAixActionItemByStaffText・done_by=staff_text）
//   ※ 片付けの判定は app/lib/aix-item-cleanup.ts（純関数）・監査 scripts/audit-aix-item-cleanup.ts
//   定時一覧       … cron/announce-aix-actions（10:30〜20:30 の2時間ごと）
import { supabase } from "@/app/lib/supabase-server";
import { fillSentPropertiesCustomer } from "@/app/lib/sent-properties-link";
import { buildAixActionNotice, isFreshAixTurn } from "@/app/lib/aix-action-text";
import { AIX_BUTTON_LABELS } from "@/app/lib/aix-taxonomy";
import { isSimulatedCustomerTurn } from "@/app/lib/customer-sim-guard";
import type { SearchOverride } from "@/app/lib/search-override";
import { mergeSearchOverride } from "@/app/lib/search-override";
import { loadPreviousSearchOverride } from "@/app/lib/search-override-history";
import { staffTextFulfillsAixItem, brainPausedCustomer } from "@/app/lib/aix-item-cleanup";
import { keepViewingGreetingItem, MAIN_AIX_ITEM_OR, MORNING_GREETING_NOTE_PREFIX } from "@/app/lib/viewing-day-greeting";
import { keepPromiseQueueItem } from "@/app/lib/promise-queue";
import { aixItemKeepSameTurnOn, keepSameTurnItem } from "@/app/lib/action-item-same-turn-keep";
import { aixItemKeepPendingCheckOn, keepPendingCheckItem, twoStageKindOfSource } from "@/app/lib/action-item-pending-check-keep";
import { isNoLineTestConversation } from "@/app/lib/test-conversations";
import { mayEnqueueAutomation } from "@/app/lib/automation-pause-gate";
import { aixInstantNoticeEnabled } from "@/app/lib/staff-todo-list";
import { todoFarMoveInEnabled } from "@/app/lib/far-move-in-todo";
import { firstContactPairOn, firstContactFollowupLogOn, keepFirstContactItem, firstContactFollowupMark, FIRST_CONTACT_PAIR_NOTE_PREFIX } from "@/app/lib/first-contact-followup";
export { aixButtonText, buildAixActionNotice, buildAixActionList, isFreshAixTurn, AIX_NOTICE_FRESH_MS, type AixActionItemRow } from "@/app/lib/aix-action-text";

/** 売上番長グループへ push（宛先・トークンの決め方は notify-group と同じ: env → hanbancyo_settings.group_id） */
export async function pushToHanbancyoGroup(text: string): Promise<boolean> {
  return (await pushToHanbancyoGroupWithId(text)).ok;
}
/** push して、送った文の LINE のメッセージ ID も返す（グループで引用して返された時にどの文への返信か分かるように・【やることリスト】） */
export async function pushToHanbancyoGroupWithId(text: string): Promise<{ ok: boolean; messageId: string | null }> {
  let targetId = process.env.LINE_STAFF_GROUP_ID || null;
  if (!targetId) {
    const { data } = await supabase.from("hanbancyo_settings").select("value").eq("key", "group_id").maybeSingle();
    targetId = (data?.value as string | undefined) ?? null;
  }
  const token = process.env.LINE_HANBANCYO_CHANNEL_ACCESS_TOKEN ?? process.env.LINE_SUMORA_CHANNEL_ACCESS_TOKEN;
  if (!targetId || !token) return { ok: false, messageId: null };
  const res = await fetch("https://api.line.me/v2/bot/message/push", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ to: targetId, messages: [{ type: "text", text }] }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    console.warn("[aix-action-items] push failed:", res.status, await res.text().catch(() => ""));
    return { ok: false, messageId: null };
  }
  const body = (await res.json().catch(() => null)) as { sentMessages?: Array<{ id?: string }> } | null;
  return { ok: true, messageId: body?.sentMessages?.[0]?.id ?? null };
}

/**
 * 48時間より前のお客様発言への AIX 要対応を一覧に載せる前に片付ける（announce-aix-actions から移した・【やることリスト】の cron も同じ物を呼ぶ）。
 *   2026-09-12 竹内（まさゆき事例）: 48時間より前のお客様発言への指示は今の要対応ではない
 *   2026-09-23 竹内（あっぴ事例）: 「募集出次第お送りします」と宣言してまだ送っていない会話（pending_pickup）の物件の要対応は残す
 */
export async function dismissStaleAixActionItems(freshMs: number): Promise<{ kept: number; dismissed: number }> {
  const staleCutoff = new Date(Date.now() - freshMs).toISOString();
  const { data: staleRows } = await supabase.from("aix_action_items")
    .select("id, conversation_id, action")
    .eq("status", "pending").lt("brain_analyzed_msg_ts", staleCutoff).limit(200);
  const stale = (staleRows ?? []) as Array<{ id: string; conversation_id: string; action: string | null }>;
  if (stale.length === 0) return { kept: 0, dismissed: 0 };
  const convIds = [...new Set(stale.map((r) => r.conversation_id))];
  const { data: convs } = await supabase.from("conversations").select("id, suggested_aix_meta").in("id", convIds);
  const pendingPickup = new Set(((convs ?? []) as Array<{ id: string; suggested_aix_meta: { pending_pickup?: boolean } | null }>)
    .filter((c) => c.suggested_aix_meta?.pending_pickup === true).map((c) => c.id));
  const keep = stale.filter((r) => pendingPickup.has(r.conversation_id) && (r.action === "property_send" || r.action === "property_recommendation"));
  const dismiss = stale.filter((r) => !keep.some((k) => k.id === r.id)).map((r) => r.id);
  if (keep.length) console.log(JSON.stringify({ tag: "announce-aix:keep-pending-pickup", kept: keep.length }));
  if (dismiss.length) {
    await supabase.from("aix_action_items")
      .update({ status: "dismissed", dismissed_reason: "stale_customer_turn", updated_at: new Date().toISOString() })
      .in("id", dismiss);
  }
  return { kept: keep.length, dismissed: dismiss.length };
}

/**
 * ブレインの最新判断（今回の顧客発言を見た判断のみ）を AIX要対応に反映する。
 *   AIX あり → 未完了が無ければ登録して1件通知／違う AIX に変わったら更新して1件通知／同じなら何もしない
 *   AIX なし → 未完了があれば dismissed（ブレインが不要と判断し直した。通知しない）
 */
export async function syncAixActionItem(input: {
  conversationId: string;
  customerName: string;
  meta: {
    action?: string | null; check_pattern?: string | null; reply_mode?: string | null; source?: string | null; analyzed_msg_ts?: string | null;
    condition_change_type?: string | null; first_contact_pickup?: string | null;
    /** 2026-09-23 竹内（あっぴ事例）: 台帳に未履行の物件ピックアップ宣言が残っている（brain-core が pending-pickup で判定して渡す） */
    pending_pickup?: boolean | null;
    /** 2026-09-27 取り下げの判定（brainPausedCustomer）が読む: 判断の出どころ・保留の型・意図 */
    decision_source?: string | null; hesitancy_pattern?: string | null; customer_intent?: string | null;
    /** 2026-12-18 作業員W1（AIX_ITEM_KEEP_PENDING_CHECK）: 確認の仕事が続いているかの材料（行動台帳の確認の約束・2段の種類・ブレインの目的） */
    pending_check?: boolean | null; two_stage?: string | null;
    judge_basis?: { purpose?: string | null } | null; judge_basis_rec?: { purpose?: string | null } | null;
  } | null;
  /** 2026-09-27 ブレインが「今回だけ」と決めた条件の言い直し（condition-scope-server.ts）→ AIX の検索にその回だけ重ねる。無ければ登録の条件で検索 */
  searchOverride?: SearchOverride | null;
}): Promise<void> {
  const { conversationId, customerName, meta } = input;
  const searchOverride = input.searchOverride ?? null;
  // cached は今回の顧客発言を見ていない判断なので使わない
  if (!meta || meta.source === "cached") return;
  // 2026-10-09: LINE につながっていないテスト専用の会話（YUMA2〜）は要対応の登録・売上番長グループへの通知・自動の物件検索をしない（判断は suggested_aix_meta に残る）
  if (isNoLineTestConversation(conversationId)) return;
  // 2026-09-27 お客様役（テスト・YUMA）の番: 要対応の登録・売上番長グループへの通知・物件の自動検索をしない
  //   （判断は suggested_aix_meta に残るので、お客様役の実行は そこを読む）。本物の発言（竹内さんの手動テスト）は今まで通り
  if (await isSimulatedCustomerTurn(conversationId)) {
    console.log(JSON.stringify({ tag: "aix-action-items:customer-sim-skip", conversationId, action: meta.action ?? null }));
    return;
  }
  // 初回（スタッフ未返信）でお客様が条件を送ってきた: action は出さない（挨拶下書き優先）が、ブレインが残した「物件ピックアップが必要」を使う
  const action = meta.action || meta.first_contact_pickup || null;
  // 実在の AIX ボタンだけ。reply_mode=aix（ブレインが AIX 必要と判断）か、初回の条件受領（first_contact_pickup）
  const wantsAix = !!action && !!AIX_BUTTON_LABELS[action] && (meta.reply_mode === "aix" || !!meta.first_contact_pickup);
  // 2026-09-27 竹内「お客様が止まった・断った時はブレインが取り下げる」: ブレインの分析自身は AIX を選ばず（決定論の補い signal:* が入れた AIX）、
  //   ブレインがお客様を保留（検討します・また連絡します・少し待って）／否定と読んだ判断は「AIX なし」と同じ扱い（前の要対応を取り下げ・新しく登録しない）。
  //   本番 9/13〜: この型の番 8 で次の発言までに同じ AIX を押した 0（scripts/audit-aix-item-cleanup.ts ②）。
  //   画面の判断（suggested_aix_meta）はそのまま＝カード・帯はブレインの判断どおり出る。変えるのは売上番長グループの要対応だけ
  const pause = wantsAix ? brainPausedCustomer(meta) : { paused: false as const };
  const needsAix = wantsAix && !pause.paused;
  const checkPattern = meta.check_pattern ?? null;

  // 2026-10-08 竹内さん（内覧当日の朝の挨拶は別の行として並べる）: ブレインの依頼の行（1会話1件）だけを読む。朝の挨拶の行（resolution_note が rule:viewing_morning_greeting…）は触らない
  const { data: open } = await supabase
    .from("aix_action_items")
    .select("id, action, check_pattern, created_at, resolution_note, brain_analyzed_msg_ts")
    .eq("conversation_id", conversationId)
    .eq("status", "pending")
    .or(MAIN_AIX_ITEM_OR)
    .maybeSingle();
  const now = new Date().toISOString();

  if (!needsAix) {
    // 2026-10-08 竹内さん（内覧当日の朝の挨拶）: 当日の内覧挨拶（内覧前）の要対応はお客様の発言の番に結び付かない（忘れないためのリマインド）。
    //   その日のうちはブレインの「今回の発言に AIX は要らない」で取り下げない（済みは挨拶を送った時・日が変われば cron が取り下げる）。戻す VIEWING_MORNING_GREETING=off
    if (open && keepViewingGreetingItem(open as { action: string; check_pattern: string | null; created_at?: string | null })) {
      console.log("[aix-action-items] keep pending (当日の内覧挨拶):", conversationId);
      return;
    }
    // 2026-09-23 竹内（あっぴ事例）「こんな同じようなことなんかいもいれない成約率のためにも」:
    //   「今回の発言に AIX は要らない」と「残っている仕事が無くなった」を同じ扱いにしない。
    //   台帳に未履行の物件ピックアップ宣言が残っている間は、物件を送る要対応を取り下げずに pending のまま残す。
    //   実測（brain_no_aix で取り下げた property_send 11件・YUMAテスト6件除く）:
    //     14日以内にスタッフが実際に物件を送った 6/11（55%）＝取り下げが過半数で間違い。
    //     送らなかった5件はいずれも取り下げ直後に会話が停止＝失注そのもの。逆方向の誤り（取り下げないと困る例）は0件。
    //   再通知はしない（下の「同じ指示は再通知しない」早期 return と同じく、ここでは push しない）ので売上番長グループは荒れない。
    // 2026-10-09 竹内さん「約束した事を記録して、それを AIX で送っていけば」: 約束の続き（promise-queue が AIX を1本送った後に立てた次の約束）は、
    //   今回の発言に AIX が要らないだけ（お礼・了承）なら取り下げない（約束はまだ果たしていない）。お客様が止まった・断った時（pause）は下で取り下げる。72時間を過ぎたら今まで通り
    if (open && !pause.paused && keepPromiseQueueItem(open as { resolution_note?: string | null; created_at?: string | null })) {
      console.log("[aix-action-items] keep pending (約束の続き):", conversationId, open.action);
      return;
    }
    // 2026-10-28（響夢さん・竹内さん「今物件を探すわけではない」）: お客様の入居の時期が先（連絡の日が7日以上先）なら、
    //   物件を送る要対応は残さず【必ず】【連絡日】の約束に置き換える（未履行のピックアップ宣言があっても）。TODO_FAR_MOVE_IN=on の時だけ
    if (open && !pause.paused && (open.action === "property_send" || open.action === "property_recommendation") && todoFarMoveInEnabled()) {
      const { replacePickupItemWithContactDate } = await import("@/app/lib/far-move-in-todo-server");
      if (await replacePickupItemWithContactDate({ conversationId, customerName, itemId: (open as { id: string | number }).id }).catch(() => false)) return;
    }
    // 2026-12-16 作業員W4（竹内さんの決め「初回は挨拶で返信→AIX【物件確認した】＋2枚目をセット」・FIRST_CONTACT_PAIR 既定 off／記録 FIRST_CONTACT_FOLLOWUP_LOG）:
    //   返信を送った直後のブレインの判断（約束待ち・AIX なし）で、初回の【物件確認した】が 4分で取り下げられていた（14日 2件）。
    //   この会話で AIX をまだ1本も送っていない間の【物件確認した】と、2枚目の印の行（72時間まで）は残す。お客様が止まった・断った時は今まで通り取り下げる
    if (open && (open.action === "property_check_result" || String((open as { resolution_note?: string | null }).resolution_note ?? "").startsWith(FIRST_CONTACT_PAIR_NOTE_PREFIX))
      && (firstContactPairOn() || firstContactFollowupLogOn())) {
      const { count: aixSentCount } = await supabase.from("aix_usage_logs").select("id", { count: "exact", head: true }).eq("conversation_id", conversationId);
      const k = keepFirstContactItem({ openAction: open.action as string, openNote: (open as { resolution_note?: string | null }).resolution_note ?? null, openCreatedAt: (open as { created_at?: string | null }).created_at ?? null, aixSentCount: aixSentCount ?? 0, paused: pause.paused });
      if (firstContactFollowupLogOn() && ((aixSentCount ?? 0) === 0 || k.keep)) {
        console.log(JSON.stringify(firstContactFollowupMark({ at: "brain_no_aix", conversationId, open: (open.action as string) ?? null, aixSentCount: aixSentCount ?? 0, result: k.keep ? "kept" : "dismissed", why: k.why })));
      }
      if (k.keep) return;
    }
    if (open && meta.pending_pickup === true && (open.action === "property_send" || open.action === "property_recommendation")) {
      console.log("[aix-action-items] keep pending (未履行のピックアップ宣言あり):", conversationId, open.action);
      return;
    }
    // 2026-12-17 作業員W1（AIX_ITEM_KEEP_SAME_TURN 既定 off）: お客様の新しい発言が無いまま同じ番を読み直して「AIX なし」に揺れた時は取り下げない
    //   （30日 brain_no_aix 物件確認 34件のうち同じ番 8・うち後で押した 4）。初回は W4 の FIRST_CONTACT_PAIR が上で先に残す（分け方は action-item-same-turn-keep.ts）
    if (open && aixItemKeepSameTurnOn()) {
      const o = open as { action: string; created_at?: string | null; brain_analyzed_msg_ts?: string | null };
      const k = keepSameTurnItem({ openAction: o.action, openAnalyzedTs: o.brain_analyzed_msg_ts ?? null, openCreatedAt: o.created_at ?? null, analyzedMsgTs: meta.analyzed_msg_ts ?? null, paused: pause.paused });
      if (k.keep) {
        console.log(JSON.stringify({ tag: "aix-action-items:keep-same-turn", conversationId, open: o.action, brain_action: action, reply_mode: meta.reply_mode ?? null, analyzed_msg_ts: meta.analyzed_msg_ts ?? null }));
        return;
      }
    }
    // 2026-12-18 作業員W1（AIX_ITEM_KEEP_PENDING_CHECK 既定 off）: 新しい発言（物件の URL・画像の追加）に「まず確認の約束で返信」した番は、確認の仕事が続いているので【物件確認した】を閉じない
    //   （32日 brain_no_aix【物件確認した】40件: 残す 14・うち後で押した 12。材料と分け方は action-item-pending-check-keep.ts）
    if (open && aixItemKeepPendingCheckOn()) {
      const o = open as { action: string; created_at?: string | null };
      const k = keepPendingCheckItem({
        openAction: o.action, openCreatedAt: o.created_at ?? null,
        twoStage: meta.two_stage ?? twoStageKindOfSource(meta.decision_source),
        pendingCheck: meta.pending_check ?? null,
        brainPurpose: meta.judge_basis?.purpose ?? meta.judge_basis_rec?.purpose ?? null,
        paused: pause.paused,
      });
      if (k.keep) {
        console.log(JSON.stringify({ tag: "aix-action-items:keep-pending-check", conversationId, open: o.action, why: k.why, reply_mode: meta.reply_mode ?? null, src: meta.decision_source ?? null }));
        return;
      }
    }
    if (open) {
      await supabase.from("aix_action_items")
        .update(pause.paused
          ? { status: "dismissed", dismissed_reason: "brain_customer_paused", resolution_note: `${pause.reason}（判断 ${action}）`.slice(0, 200), updated_at: now }
          : { status: "dismissed", dismissed_reason: "brain_no_aix", updated_at: now })
        .eq("id", open.id).eq("status", "pending");
    }
    if (pause.paused) console.log(JSON.stringify({ tag: "aix-action-items:customer-paused", conversationId, action, reason: pause.reason, dismissed: open?.action ?? null }));
    return;
  }

  // 古いお客様の発言（48時間超）を見た判断は、今の要対応として登録・通知しない（isFreshAixTurn の根拠参照）
  if (!isFreshAixTurn(meta.analyzed_msg_ts)) {
    console.log("[aix-action-items] stale customer turn — not registering:", conversationId, meta.analyzed_msg_ts);
    return;
  }

  // 2026-09-27 竹内「返信の本文で AIX の仕事を済ませた時は自動で済み」: スタッフが判断より先に通常の返信で済ませていた番
  //   （判断の保存まで中央27秒・スタッフが先に返した番 41.5%）は登録・通知しない。前の要対応があれば、ブレインの今の依頼は済んだので済み（返信で済み）にする
  const earlyDone = await findStaffTextFulfillment(conversationId, { action: action!, check_pattern: checkPattern }, meta.analyzed_msg_ts ?? null);
  if (earlyDone) {
    if (open) {
      await supabase.from("aix_action_items")
        .update({ status: "done", done_at: now, done_aix_type: null, done_matched: null, done_by: "staff_text", resolution_note: `${action}: ${earlyDone}`.slice(0, 200), updated_at: now })
        .eq("id", open.id).eq("status", "pending");
    }
    console.log(JSON.stringify({ tag: "aix-action-items:fulfilled-before-register", conversationId, action, evidence: earlyDone }));
    return;
  }

  if (open) {
    if (open.action === action && (open.check_pattern ?? null) === checkPattern) {
      // 同じ指示は再通知しない。ただし物件ピックアップ待ちのままお客様が条件を変えた時は、新しい条件で検索し直す
      if (AIX_AUTO_SEARCH_ACTIONS.has(action!) && meta.condition_change_type) {
        await enqueueAixPropertySearch(conversationId, action!, searchOverride).catch((e) =>
          console.warn("[aix-action-items] re-enqueue on condition change failed:", conversationId, e instanceof Error ? e.message : e));
      }
      return;
    }
    await supabase.from("aix_action_items")
      .update({ action, check_pattern: checkPattern, customer_name: customerName || null, brain_analyzed_msg_ts: meta.analyzed_msg_ts ?? null, notified_at: now, updated_at: now })
      .eq("id", open.id).eq("status", "pending");
  } else {
    const { error } = await supabase.from("aix_action_items").insert({
      conversation_id: conversationId, customer_name: customerName || null, action, check_pattern: checkPattern,
      status: "pending", brain_analyzed_msg_ts: meta.analyzed_msg_ts ?? null, notified_at: now,
    });
    // 同時実行で一意制約（1会話1件の pending）に当たった＝もう一方が登録・通知済み
    if (error) { if (!/duplicate|unique/i.test(error.message)) console.warn("[aix-action-items] insert failed:", error.message); return; }
  }
  // 2026-10-21: 【やることリスト】が on の間は1件ずつの通知を送らない（一覧に入る・STAFF_TODO_INSTANT_NOTICE=on で戻す）
  if (aixInstantNoticeEnabled()) await pushToHanbancyoGroup(buildAixActionNotice(customerName, action!, checkPattern));
  if (AIX_AUTO_SEARCH_ACTIONS.has(action!)) {
    await enqueueAixPropertySearch(conversationId, action!, searchOverride).catch((e) =>
      console.warn("[aix-action-items] enqueue auto search failed:", conversationId, e instanceof Error ? e.message : e));
  }
}

/**
 * 2026-10-08 竹内さん（内覧当日の朝の挨拶「作る」）: お客様の発言の無い朝に、決まり（rule）で AIX要対応を1件立てて通知する。
 *   1会話1件の pending（一意の索引）はそのまま: 既に未完了があれば立てない（呼ぶ側が morningViewingGreetingPlan で先に見る・同時実行は一意制約で弾く）。
 *   済み: AIX を送った（completeAixActionItem）／通常の送信で当日の挨拶を送った（completeAixActionItemByStaffText → aix-item-cleanup の greeting_viewing）
 * @returns 立てて通知したか
 */
export async function registerRuleAixActionItem(input: { conversationId: string; customerName: string; action: string; checkPattern: string | null; noticeExtra?: string | null; note?: string | null }): Promise<boolean> {
  if (isNoLineTestConversation(input.conversationId)) return false; // 2026-10-09: テスト専用の会話（YUMA2〜）は立てない・通知しない
  const now = new Date().toISOString();
  const { error } = await supabase.from("aix_action_items").insert({
    conversation_id: input.conversationId, customer_name: input.customerName || null, action: input.action, check_pattern: input.checkPattern,
    status: "pending", brain_analyzed_msg_ts: null, notified_at: now, resolution_note: input.note ? input.note.slice(0, 200) : null,
  });
  if (error) { if (!/duplicate|unique/i.test(error.message)) console.warn("[aix-action-items] rule insert failed:", error.message); return false; }
  const notice = buildAixActionNotice(input.customerName, input.action, input.checkPattern);
  // 2026-10-21: 【やることリスト】が on の間は1件ずつの通知を送らない（一覧に「本日の内覧の前にご挨拶」で入る・STAFF_TODO_INSTANT_NOTICE=on で戻す）
  if (aixInstantNoticeEnabled()) await pushToHanbancyoGroup(input.noticeExtra ? `${notice}\n${input.noticeExtra}` : notice);
  return true;
}

/** AIX モード（拡張の AIX ボタン ON の PC）で自動の物件検索→売上番長グループ送信を行う AIX 指示 */
const AIX_AUTO_SEARCH_ACTIONS = new Set(["property_send", "property_recommendation", "property_search"]);
/**
 * AIX 連動の自動検索で使う検索サイト（Web画面の「リアプロで検索」と同じキー）。
 * 2026-10-01 竹内（チンシャン・初回）「なんで ITANDI で検索できていないのか」: 9/12 からリアプロだけだった（9:02 の AIX の検索・9:08 の自動の広げても
 *   リアプロだけ → 通す1件で止まった）。決まり（memory feedback_search_per_customer_both_sites）どおりお客様1人ずつリアプロ → ITANDI の両方。
 *   拡張は1つの指示に2サイトあればお客様ごとに両方を終えてから次へ（background.js v2.5.42・広げての続きはサイトごとに search-widen-chain が決める）
 */
const AIX_AUTO_SEARCH_SITES = ["realnetpro", "itandi"];

/**
 * AIX で物件ピックアップ・物件オススメの指示が出たお客さんの自動検索コマンドを積む（2026-09-12 竹内方針「AIXモード」）。
 * payload.source="aix" のコマンドは AIX モードの PC だけが claim する（/api/automation/pending ?aix=1）。
 * 物件出し顧客（property_customers）に紐付いていない会話は条件が無いので積まない。同じ顧客の未実行・実行中があれば積まない。
 */
async function enqueueAixPropertySearch(conversationId: string, action: string, searchOverride: SearchOverride | null = null): Promise<void> {
  if (isNoLineTestConversation(conversationId)) return; // 2026-10-09: テスト専用の会話（YUMA2〜）は拡張の検索を積まない
  const { data: conv } = await supabase
    .from("conversations").select("property_customer_id, line_user_id").eq("id", conversationId).maybeSingle();
  let customerId = (conv?.property_customer_id as string | null | undefined) ?? null;
  // 紐付け漏れ（同じ LINE ID の物件顧客がいるのに conversations.property_customer_id が空）を補う。
  //   同じ LINE ID の物件顧客がちょうど1人の時だけ紐付ける（2人以上は誰か決められないので積まない）
  if (!customerId && conv?.line_user_id) {
    const { data: pcs } = await supabase
      .from("property_customers").select("id").eq("line_user_id", conv.line_user_id as string).or("status.is.null,status.neq.merged").limit(2); // 2026-12-09 作業員D（竹内さんの決め 12/09）: 写しの行（status merged・customer-merged.ts）は外す
    if (pcs && pcs.length === 1) {
      customerId = pcs[0].id as string;
      await supabase.from("conversations").update({ property_customer_id: customerId }).eq("id", conversationId).is("property_customer_id", null);
      // 2026-12-09 作業員D (A): 結ぶ前に送った物件の顧客の空きを埋める（SENT_PROPERTIES_LINK_FILL・既定 off）
      await fillSentPropertiesCustomer(supabase, conversationId, customerId);
    }
  }
  if (!customerId) return;
  // 2026-11-10 竹内さん「AIXツールも前の条件だと理解できればより使いやすい。最新が一番優先される」
  //   前の回の条件（30日以内・一番新しい物）に、今回の「今回だけ」の条件を重ねる。書いた欄は今回の値・書いていない欄は前の回のまま。
  //   prev が無ければ今まで通り（今回の条件だけ・条件が無ければ登録の条件のまま）。読めなくても積む（前の条件が使えないだけ）
  const prev = await loadPreviousSearchOverride(supabase, customerId).catch(() => null);
  const eff = mergeSearchOverride(prev?.override ?? null, searchOverride) ?? searchOverride;
  if (prev || eff) {
    console.log(JSON.stringify({ tag: "aix-action-items:search-override-merge", conversationId, customerId, prev: prev ? prev.at : null, from: prev?.from ?? null, now: !!searchOverride, merged: !!eff }));
  }
  // 2026-11-27 作業員A（#820 案B・PICKUP_SPEC_SHARED=on の時だけ・既定 off）: 探す条件の1枚（登録の行＋今回だけの上書き＋欄ごとの最後の書き手）を命令に残す。
  //   【物件ピックアップした】の文はこの1枚を読む（aix-template-generate）。読めなければ1枚なしで今まで通り積む
  // 2026-11-27 作業員A（統括役「悪化したら自動で1段戻すを、どの部品にも効くように」）: 探す命令の所にも番ごとの入れ物（会話 id と rollout_overrides）を入れる。
  //   PICKUP_SPEC_SHARED・SEARCH_CONDITION_VIEW の stagedOn が表の1段下を読む。表が読めない時（300ms・失敗）は env だけ（今と同じ）
  try { const ss = await import("@/app/lib/switch-stage"); if (ss.STAGED_SWITCHES.length) ss.enterSwitchStage(await ss.loadSwitchStageCtx(conversationId)); } catch { /* 入れ物なし＝env だけ */ }
  let pickupSpec: unknown = null;
  try {
    const ps = await import("@/app/lib/pickup-search-spec");
    if (ps.pickupSpecSharedOn()) {
      const [{ data: pcRow }, { data: hist }] = await Promise.all([
        supabase.from("property_customers").select("desired_area, area_mode, floor_plan, rent_max, rent_min, walk_minutes, building_age, floor_area_min, pet, move_in_time, preferences, ng_points, other_requests").eq("id", customerId).maybeSingle(),
        supabase.from("property_condition_history").select("changed_field, source_message_id, created_at").eq("property_customer_id", customerId).gte("created_at", new Date(Date.now() - 30 * 864e5).toISOString()).order("created_at", { ascending: true }).limit(200),
      ]);
      const spec = ps.buildPickupSearchSpec({ customerId, row: (pcRow ?? null) as never, override: eff ?? null, history: (hist ?? []) as never, nowIso: new Date().toISOString(), tiers: ps.pickupSpecTiersOn() ? await (await import("@/app/lib/pickup-tiers-reason")).loadTiersForCustomer(supabase, customerId).catch(() => null) : undefined }); // 2026-12-02 夜 作業員A（PICKUP_SPEC_TIERS 既定 off）: 段を1枚に載せる
      pickupSpec = spec;
      console.log(JSON.stringify({ tag: "aix-action-items:pickup-spec", conversationId, customerId, temp: spec.effective.temp, contested: spec.contested.map((c) => `${c.field}:${c.writers.join(">")}`) }));
    }
  } catch (e) { console.warn("[aix-action-items] pickup-spec skipped:", e instanceof Error ? e.message : String(e)); }
  // 2026-11-27 作業員A（#820 案A・記録だけ・SEARCH_CONDITION_VIEW=on の時だけ・既定 off）: 検索の見立て（家賃の上限が込みか・欄ごとの強さ）を命令に残す。
  //   検索・欄・文は変えない（検索に渡すのは試験の後）。お客様の通 14日分を読むだけ
  let searchView: unknown = null;
  try {
    const sv = await import("@/app/lib/search-condition-view");
    if (sv.searchConditionViewOn()) {
      const [{ data: msgs }, { data: rmRow }] = await Promise.all([
        supabase.from("messages").select("text").eq("conversation_id", conversationId).eq("sender", "customer").gte("created_at", new Date(Date.now() - 14 * 864e5).toISOString()).order("created_at", { ascending: true }).limit(60),
        supabase.from("property_customers").select("rent_max").eq("id", customerId).maybeSingle(),
      ]);
      const rentMaxYen = (eff?.rent_max ?? (rmRow as { rent_max?: number | null } | null)?.rent_max) ?? null;
      const view = sv.buildSearchConditionView({ customerTexts: ((msgs ?? []) as Array<{ text: string | null }>).map((m) => String(m.text ?? "")).filter(Boolean), rentMaxYen, nowIso: new Date().toISOString() });
      searchView = view;
      console.log(JSON.stringify({ tag: "aix-action-items:search-view", conversationId, customerId, rent: view.rent?.basis ?? null, gap: view.rentGapMan, risk: sv.inclusiveRentRisk(view), strengths: view.strengths.map((x) => `${x.field}:${x.strength}`) }));
    }
  } catch (e) { console.warn("[aix-action-items] search-view skipped:", e instanceof Error ? e.message : String(e)); }
  const { data: existing } = await supabase
    .from("automation_commands")
    .select("id, status, payload")
    .in("status", ["pending", "running"])
    .contains("customer_ids", [customerId])
    .limit(1);
  if (existing && existing.length > 0) {
    // 2026-09-27 まだ拾われていない AIX の検索があり、今回だけの上書きが決まった → その検索に載せる（拾われた後・他の出どころの検索は変えない）
    const ex = existing[0] as { id: string; status: string; payload: Record<string, unknown> | null };
    if (eff && ex.status === "pending" && ex.payload?.source === "aix") {
      await supabase.from("automation_commands").update({ payload: { ...ex.payload, search_override: eff, ...(pickupSpec ? { pickup_spec: pickupSpec } : {}), ...(searchView ? { search_view: searchView } : {}) } }).eq("id", ex.id).eq("status", "pending");
    }
    return;
  }
  // 2026-11-10 止めの印（automation_settings.paused）の間は積まない（記録だけ・今ある指示は変えない）
  if (!(await mayEnqueueAutomation(supabase, { by: "aix-action-items", customerId, sites: AIX_AUTO_SEARCH_SITES, source: "aix", note: action }))) return;
  const { error } = await supabase.from("automation_commands").insert({
    command_type: "batch_property_search",
    customer_ids: [customerId],
    sites: AIX_AUTO_SEARCH_SITES,
    payload: { source: "aix", aix_action: action, conversation_id: conversationId, is_wide: false, ...(eff ? { search_override: eff } : {}), ...(pickupSpec ? { pickup_spec: pickupSpec } : {}), ...(searchView ? { search_view: searchView } : {}) },
    status: "pending",
  });
  if (error) console.warn("[aix-action-items] automation insert failed:", error.message);
}

/** 判断の番（analyzed_msg_ts）より後のスタッフの通常の返信で、その AIX の仕事を済ませた物があれば根拠（無ければ null） */
async function findStaffTextFulfillment(conversationId: string, item: { action: string; check_pattern: string | null }, afterTs: string | null): Promise<string | null> {
  if (!afterTs) return null;
  const { data } = await supabase
    .from("messages").select("text, is_aix_generated")
    .eq("conversation_id", conversationId).eq("sender", "staff").gt("created_at", afterTs)
    .order("created_at", { ascending: true }).limit(10);
  for (const m of (data ?? []) as Array<{ text: string | null; is_aix_generated: boolean | null }>) {
    if (m.is_aix_generated) continue;
    const r = staffTextFulfillsAixItem(item, m.text);
    if (r.done) return `${r.basis}「${r.evidence}」`;
  }
  return null;
}

/**
 * 2026-09-27 竹内「返信の本文で AIX の仕事を済ませた時は自動で済み」: スタッフが通常の返信（手打ち・AI 下書き）を送った直後に、
 * その本文が pending の AIX要対応の仕事を済ませていれば完了（✅・done_by=staff_text）にする。
 * 判定は staffTextFulfillsAixItem（AIX の種類ごとの線・押した番に当てて誤り 0）。判断の番より前の送信は見ない。
 * 画面のカード（aix-button-view の pendingItemMeta）とグループの一覧は同じ pending を読むので、両方から同時に消える（一覧は今日の ✅ に「返信で済み」で出る）
 */
export async function completeAixActionItemByStaffText(conversationId: string, text: string, sentAtIso: string): Promise<boolean> {
  // 未完了は2行まで（ブレインの依頼の行＋内覧当日の朝の挨拶の行・2026-10-08）。どちらも同じ線で済みにする
  const { data: opens } = await supabase
    .from("aix_action_items")
    .select("id, action, check_pattern, brain_analyzed_msg_ts")
    .eq("conversation_id", conversationId)
    .eq("status", "pending")
    .limit(5);
  let any = false;
  for (const open of (opens ?? []) as Array<{ id: string; action: string; check_pattern: string | null; brain_analyzed_msg_ts: string | null }>) {
    if (await completeOneByStaffText(conversationId, open, text, sentAtIso)) any = true;
  }
  return any;
}
async function completeOneByStaffText(conversationId: string, open: { id: string; action: string; check_pattern: string | null; brain_analyzed_msg_ts: string | null }, text: string, sentAtIso: string): Promise<boolean> {
  if (open.brain_analyzed_msg_ts && new Date(sentAtIso).getTime() <= new Date(open.brain_analyzed_msg_ts as string).getTime()) return false;
  const r = staffTextFulfillsAixItem({ action: open.action as string, check_pattern: (open.check_pattern as string | null) ?? null }, text);
  if (!r.done) return false;
  const now = new Date().toISOString();
  const { error } = await supabase.from("aix_action_items")
    .update({ status: "done", done_at: now, done_aix_type: null, done_matched: null, done_by: "staff_text", resolution_note: `${r.basis}「${r.evidence}」`.slice(0, 200), updated_at: now })
    .eq("id", open.id).eq("status", "pending");
  if (error) { console.warn("[aix-action-items] complete by staff text failed:", conversationId, error.message); return false; }
  console.log(JSON.stringify({ tag: "aix-action-items:done-by-staff-text", conversationId, action: open.action, basis: r.basis, evidence: r.evidence }));
  return true;
}

/** スタッフがその会話で AIX を送った → 未完了を完了（✅）にする。押した AIX がブレインの指示と同じかも残す */
export async function completeAixActionItem(conversationId: string, aixType: string, opts: { estimateSent?: boolean | null } = {}): Promise<void> {
  const norm = (x: string) => (x === "property_check" ? "property_check_result" : x);
  const now = new Date().toISOString();
  // 2026-10-08: 内覧当日の朝の挨拶の行（別の行）は内覧挨拶の AIX を送った時だけ済み
  if (aixType === "greeting_viewing") {
    await supabase.from("aix_action_items")
      .update({ status: "done", done_at: now, done_aix_type: aixType, done_matched: true, done_by: "aix", updated_at: now })
      .eq("conversation_id", conversationId).eq("status", "pending").like("resolution_note", `${MORNING_GREETING_NOTE_PREFIX}%`);
  }
  const { data: open } = await supabase
    .from("aix_action_items")
    .select("id, action")
    .eq("conversation_id", conversationId)
    .eq("status", "pending")
    .or(MAIN_AIX_ITEM_OR)
    .maybeSingle();
  if (!open) return;
  // 2026-11-15 作業員L（AIX_ITEM_CLOSE_STRICT・既定 off）: 勧めと違う AIX は、同じ要件を果たす組の時だけ閉じる。それ以外は待ちのまま「果たしたか確かめる」を書く
  const rule = await import("./aix-item-close-rule");
  if (rule.aixItemCloseStrictOn()) {
    const d = rule.aixItemCloseDecision(String(open.action ?? ""), aixType, opts);
    if (!d.close) {
      await supabase.from("aix_action_items").update({ resolution_note: d.why.slice(0, 200), updated_at: now }).eq("id", open.id).eq("status", "pending");
      console.log(JSON.stringify({ tag: "aix-item:kept-open", conversationId, action: open.action, sent: aixType }));
      return;
    }
  }
  await supabase.from("aix_action_items")
    .update({ status: "done", done_at: now, done_aix_type: aixType, done_matched: norm(open.action) === norm(aixType), done_by: "aix", updated_at: now })
    .eq("id", open.id).eq("status", "pending");
}
