// app/lib/line-webhook-text.ts
import { serverSupabaseKey } from "@/app/lib/supabase-server-key";
import { runBrainWithFollowups } from "@/app/lib/brain-attention-server";
import { flagOn } from "@/app/lib/brain-attention";
// LINE webhook の「お客様の文字の発言を受けた時」の処理（保存・未読・引用・下書きの起動・ブレイン・条件の読み取り 等）。
// 2026-09-27 竹内「YUMA で自動的に YUMA から自動返信が来て、返信を繰り返せたら理想」:
//   お客様役（/api/test/customer-sim・テスト用の会話だけ）が webhook と**同じ関数**を通すため、app/api/line-webhook/route.ts から
//   そのまま移した（中身は変えていない・署名の確認と POST の振り分けは route.ts に残す）。route.ts は Next の決まりで
//   POST 等しか export できないので、共通の処理はここに置く。

import { applyConditionPolarity } from "@/app/lib/condition-polarity";
import { after } from "next/server";
import { withConversationStage } from "@/app/lib/staged-conv-server";
import { createClient } from "@supabase/supabase-js";
import Anthropic from "@anthropic-ai/sdk";
// 2026-09-29 API 費用の調査: webhook の分類（Haiku 120回/7日）・条件の読み取り（Sonnet 16回）・P4 が名前なしだった → 名札だけ付ける（動きは変えない）
import { sumoraLlmMarks } from "@/app/lib/llm-usage-recorder";
import { isApplicationFormMessage, hasApplyHintKeyword, PRE_APPLY_STATUSES } from "@/app/lib/application-form-detect";
import { resolveApplyingPromotion } from "@/app/lib/applying-promotion";
import { classifyByKeywords, classifyByAI, type ConditionIntent } from "@/app/lib/condition-intent";
import { mergeConditions, type ConditionFields } from "@/app/lib/condition-merge";
import { isPropertySiteUrl } from "@/app/api/parse-condition-url/route";
import { runBrainAndNotify } from "@/app/lib/brain-core";
// 2026-09-24 竹内「22時〜9時のお客さんは分析せずに9時から」: 夜の見送りの判定（純関数・入口で止める）
import { decideNightDeferNow } from "@/app/lib/brain-night-defer";
import { BG_ASYNC_SKIP_STATUSES } from "@/app/lib/conversation-status";
import { staleDraftGuardOn } from "@/app/lib/draft-supersede";
import { recordConditionHistory, conditionSourceTag } from "@/app/lib/condition-history";
// 2026-09-30 竹内（黒明様の事例）「お客さんの条件か、ただ物件 SUUMO 等のサイト送ってきているだけか」: 入口の見分け（純関数）。
//   条件の欄に書く全経路（正式フォーマットのカジュアル更新・P4・経路C）で、発言のうち条件として読んでよい部分だけを使う
import { classifyConditionTurn, gateExtractedConditions, decideAreaMode, isApplyPaperText, PORTAL_URL_RE, type ConditionTurn } from "@/app/lib/condition-source-gate";
// 2026-09-27 竹内（野口さん「もう少し家賃あげて」・未桜さん「7畳以上の部屋」）: 抽出した家賃・広さを決定論で直す（家賃を上げて＝上限を上げる・下限は言った時だけ・帖→㎡）
import { applyConditionGuards, detectRentRaiseRequest, roomJoMinInText, floorAreaMinFromJo, withRentOrder } from "@/app/lib/rent-raise";
import { preBrainMayWriteRegistered } from "@/app/lib/condition-change-scope";
import { areaMergeMode, areasBeforeNegation, describeAreaChange, detectConditionRevert } from "@/app/lib/condition-restore";
import { moveInStatementOf, secondaryNeedOf, viewingTimeAsMoveIn } from "@/app/lib/condition-reading";
import { hasStrengthSignal } from "@/app/lib/requirement-strength";
import { walkMinutesInText } from "@/app/lib/walk-minutes-text";
// 2026-09-18 竹内（💋chibi💋 事例）: うちのテンプレートが埋まって返ってきたかは決定論で確定させる（LLM に聞かない）
import { isFilledSumoraForm, CONDITION_FORMAT_TEMPLATE } from "@/app/lib/condition-format";
import { keepFormAreaRaw, keepFormAreaNote } from "@/app/lib/form-area-raw";
import { guardCommuteMode } from "@/app/lib/commute-mode-guard"; // 2026-12-11 作業員C（自転車・徒歩の分を通勤の欄に入れない）
import { analyzeSumoraForm as analyzeSumoraFormForArea } from "@/app/lib/condition-format";
import { areaRangeForWrite } from "@/app/lib/form-area-raw";
import { occupantsFromText } from "@/app/lib/co-resident";
// 2026-09-29 お客様の要望を 設備／NG／その他 の欄に節ごとに振り分ける（純関数）
import { routeConditionText, formOtherWants, initialCostLimitFromText } from "@/app/lib/customer-wants";
const strOrNull = (v: unknown): string | null => (typeof v === "string" ? v : Array.isArray(v) ? v.map(String).join("・") : v == null ? null : String(v));
// 2026-09-29 Jev の影の運用（分類）: Haiku の 4 択と同じ入力を仮名化して Jev に聞き、jev_shadow_logs に並べるだけ（本番の動きは変えない）
import { shadowConditionClassify } from "@/app/lib/condition-classify-shadow-server";
import { detectTaskTypeByKeywords, decideAutoTask } from "@/app/lib/property-check-task";
// 2026-09-27: お客様役（テスト）の番では売上番長グループ・鈴木さんへの通知を出さない
import { isSimulatedCustomerTurn } from "@/app/lib/customer-sim-guard";
// 2026-09-21 竹内「LINEのグループでも送れるように。個人とLINEのグループ分けて認識」: 宛先と発言者を分ける
import { lineTargetKind, groupConversationName } from "@/app/lib/line-target";
import { RESET_ON_CONDITION_CHANGE } from "@/app/lib/search-update-days";
import { storeDesiredAreaStationsFor } from "@/app/lib/desired-area-stations-server";
import { gatePrefMapPath } from "@/app/lib/pref-map-arbiter-paths";
import { engagementTextMaskOn, maskEngagementText } from "@/app/lib/engagement-text-mask";

// ── LINE アカウント設定（スモラ・イエヤス・ギガ賃貸） ──────────────────
export type AccountConfig = {
  name: string;
  key: string; // send-line-message/route.ts の getToken() と一致する英語キー
  secret: string | undefined;
  token: string | undefined;
};

export const ACCOUNTS: AccountConfig[] = [
  {
    name: "スモラ",
    key: "sumora",
    secret: process.env.LINE_SUMORA_CHANNEL_SECRET,
    token: process.env.LINE_SUMORA_CHANNEL_ACCESS_TOKEN,
  },
  {
    name: "イエヤス",
    key: "ieyasu",
    secret: process.env.LINE_IEYASU_CHANNEL_SECRET,
    token: process.env.LINE_IEYASU_CHANNEL_ACCESS_TOKEN,
  },
  {
    name: "ギガ賃貸",
    key: "giga",
    secret: process.env.LINE_GIGA_CHANNEL_SECRET,
    token: process.env.LINE_GIGA_CHANNEL_ACCESS_TOKEN,
  },
];

// ── P4: 顧客メッセージ自体に条件語彙が含まれるかの判定 ─────────────────────
// スタッフ側がヒアリング文脈でなくても（内覧調整中・物件フィードバック中など）、
// 顧客が自発的に条件を漏らした場合に P4 抽出を発火させるための語彙正規表現。
// 2026-09-29 要望の項目化の監査: 1語だけの「カウンターキッチン」「収納多めでお願いいたします」「駅近だと大変ありがたいです」が入口に来ていなかった → 設備・その他の要望の語を足した
//   （180日の発言 9,829通のうち新たに入口に来るのは約90通＝週3〜4通・大半は「収納多めで」「初期費用安いとこないですか」等の要望。質問・不具合の話は下の Haiku の分類が落とす。エアコンは入居後の不具合の話が多いので足していない）
const CUSTOMER_CONDITION_VOCAB_RE = /ペット|(?:バス|風呂|トイレ).*別|オートロック|洗面|駐車場|広さ|㎡|帖|畳|築\d|万円|エリア|駅.*徒歩|間取り|日当たり|洗濯機.*置|ベランダ|(?:[0-9０-９]+|[一二三四五六七八九十]+)階以上|階以外|最上階|高層階|角部屋|独立洗面|宅配ボックス|インターネット|Wi.Fi|2LDK|1LDK|1K|ガスコンロ|IHコンロ|コンロ\s*[2-3２３二三]口|カウンターキッチン|対面(?:式)?キッチン|システムキッチン|収納|クローゼット|追い?[焚炊]き|浴室乾燥|エレベーター|温水洗浄|ウォシュレット|築浅|新築|駅近|リビング\s*\d|初期費用.{0,10}(?:抑え|安く|安い)/;
// ── 同一ユーザーのレート制限（3秒以内の連続AI解析をスキップ）─────────────
// 注意: このMapはインスタンス内のみ有効（Vercelサーバーレスでは複数インスタンスが
// 並行動作するためベストエフォート）。クロスインスタンスの実質的な保護は
// DBベースの2層で担保している:
//   1. handleTextMessage の line_message_id 重複チェック（LINEリトライを遮断）
//   2. autoParseFormat 冒頭の raw_format_text 重複チェック（同一テキスト再解析を遮断）
const recentLineUsers = new Map<string, number>(); // userId → lastProcessedMs
const RATE_LIMIT_WINDOW_MS = 3000;

function isRateLimited(userId: string): boolean {
  const now = Date.now();
  const lastTime = recentLineUsers.get(userId);
  if (lastTime && now - lastTime < RATE_LIMIT_WINDOW_MS) {
    return true;
  }
  recentLineUsers.set(userId, now);

  // Map肥大化防止（最も古いエントリから削除）
  if (recentLineUsers.size > 1000) {
    const oldestKey = recentLineUsers.keys().next().value;
    if (oldestKey !== undefined) recentLineUsers.delete(oldestKey);
  }
  return false;
}

// ── LINE プロフィール取得 ─────────────────────────────────────────────
export async function fetchLineProfile(
  userId: string,
  token: string,
): Promise<{ displayName?: string; pictureUrl?: string } | null> {
  try {
    const res = await fetch(`https://api.line.me/v2/bot/profile/${userId}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok) return null;
    return (await res.json()) as { displayName?: string; pictureUrl?: string };
  } catch {
    return null;
  }
}

// ── Supabase クライアント ─────────────────────────────────────────────
export function getDb() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    serverSupabaseKey()!,
  );
}

/** 入れ直しの通で下書きを作る古さの上限（2時間・統括役 11/21） */
export const REPLAY_DRAFT_MAX_AGE_MS = 2 * 60 * 60 * 1000;

// ── conversation 取得 or 作成（共通）────────────────────────────────────
export async function ensureConversation(
  db: ReturnType<typeof getDb>,
  userId: string,
  account: AccountConfig,
  now: string,
): Promise<string | null> {
  const { data: convRows, error: selErr } = await db
    .from("conversations")
    .select("id, account")
    .eq("line_user_id", userId)
    .eq("account", account.key)
    .limit(1);

  if (convRows && convRows.length > 0) {
    return convRows[0].id as string;
  }
  // 2026-11-21 作業員M（竹内さん「返信が来ているのにツールに反映されない」）: 問い合わせの失敗（DB が止まっている・時間切れ）を「会話が無い」と取り違えて作りに行かない。
  //   旧: 失敗でも作りに行き、それも失敗して「conversation作成失敗: undefined」で本文を捨てていた（DB が戻った時に二重の会話を作る恐れもあった）。
  //   失敗は null を返す＝受け口が本文を Blob に貯めて 500（line-webhook-inbox.ts）
  if (selErr) {
    console.error(JSON.stringify({ tag: "line-webhook:conversation-lookup-failed", account: account.key, error: String(selErr.message ?? selErr).slice(0, 200) }));
    return null;
  }

  // 2026-09-21: userId は「宛先」。グループ（C…）・トークルーム（R…）なら、名前が取れる前から
  //   【グループ】と分かるように作る（旧: 発言者の個人 ID で「名称未設定」の個人の会話ができていた）
  const targetKind = lineTargetKind(userId) ?? "user";
  const { data: created, error: createErr } = await db
    .from("conversations")
    .insert({
      id: crypto.randomUUID(),
      line_user_id: userId,
      customer_name: targetKind === "user" ? "名称未設定" : groupConversationName(null, targetKind),
      account: account.key,
      status: "hearing",
      line_source_type: targetKind,
      updated_at: now,
    })
    .select("id")
    .maybeSingle();
  if (createErr || !created) {
    // 同時にsync-from-screeningが作成した場合がある → 再検索
    const { data: retry } = await db
      .from("conversations")
      .select("id")
      .eq("line_user_id", userId)
      .eq("account", account.key)
      .limit(1);
    if (retry && retry.length > 0) return retry[0].id as string;
    console.error("[line-webhook] conversation作成失敗:", createErr?.message ?? (createErr ? JSON.stringify(createErr).slice(0, 200) : "作った行が返らなかった"));
    return null;
  }
  return created.id as string;
}

// ── プロフィール非同期更新（共通）────────────────────────────────────────
export function updateProfileAsync(
  db: ReturnType<typeof getDb>,
  userId: string,
  convId: string,
  account: AccountConfig,
  lastMessage: string,
  now: string,
): void {
  void (async () => {
    try {
      if (!account.token) return;
      // グループ・トークルームの名前は updateGroupInfoAsync が取る（個人のプロフィール API では取れない）
      if (lineTargetKind(userId) !== "user") return;
      const profile = await fetchLineProfile(userId, account.token);
      if (!profile) return;

      await db.from("line_contacts").upsert(
        {
          line_user_id: userId,
          line_name: profile.displayName ?? "名称未設定",
          line_profile_image: profile.pictureUrl ?? "",
          account: account.name,
          last_message: lastMessage.slice(0, 500),
          last_message_at: now,
        },
        { onConflict: "line_user_id,account" },
      );

      const patch: Record<string, string> = {};
      if (profile.displayName) patch.customer_name = profile.displayName;
      if (profile.pictureUrl) patch.profile_image_url = profile.pictureUrl;
      if (Object.keys(patch).length > 0) {
        await db.from("conversations").update(patch).eq("id", convId);
      }
    } catch (e) {
      console.warn("[line-webhook] プロフィール取得エラー:", e);
    }
  })();
}

// ── 引用リプライ → 送付物件の解決（Writer 3）─────────────────────────────────
// 顧客がスタッフの物件カード/物件メッセージを引用して返信したとき、
// messages.referenced_property_id と sent_properties.customer_reaction を事実化する。
// 非ブロッキング: after() から呼ばれ、失敗しても warn のみ。
async function resolvePropertyReference(
  db: ReturnType<typeof getDb>,
  convId: string,
  msgId: string,
  quotedMessageId: string,
  replyText: string,
): Promise<void> {
  // 1. 引用先スタッフメッセージを解決（line_message_id で JOIN）
  const { data: quoted } = await db
    .from("messages")
    .select("id, sender, text, image_url")
    .eq("line_message_id", quotedMessageId)
    .maybeSingle();
  if (!quoted || quoted.sender === "customer") return;

  // 2. 引用先メッセージ → sent_properties マッチ（この会話の直近20件）
  // 2026-10-02 ⑯ の監査: sent_properties に created_at は無い（日時は sent_at）。旧は .order("created_at") で毎回エラー→props が空で、
  //   お客様が引用した返信 277通（60日）が1件も物件に結び付かず、customer_reaction（興味あり）が全行空だった
  const { data: props, error: propsErr } = await db
    .from("sent_properties")
    .select("id, property_name, room_no, image_url, property_url, pickup_id, rent")
    .eq("conversation_id", convId)
    .order("sent_at", { ascending: false })
    .limit(20);
  if (propsErr) console.warn("[resolvePropertyReference] sent_properties:", propsErr.message);
  const qText = (quoted.text as string | null) ?? "";
  const hit = (props ?? []).find((p) =>
    (p.image_url && p.image_url === quoted.image_url) ||                                        // 物件カード画像一致
    (p.property_url && qText.includes(p.property_url as string)) ||                             // URL一致
    (p.property_name && (p.property_name as string).length >= 3 && qText.includes(p.property_name as string)) // 物件名一致
  );
  if (!hit) return;

  // 3. messages.referenced_property_id
  const { error: refErr } = await db
    .from("messages")
    .update({ referenced_property_id: hit.id })
    .eq("id", msgId);
  if (refErr) console.warn("[resolvePropertyReference] referenced_property_id:", refErr.message);

  // 4. sent_properties.customer_reaction（キーワード分類。'no_response' は別途cron担当）
  const rejected = /見送|やめ|他で決|別の(物件|部屋)|なし|違う|微妙|イメージと/.test(replyText);
  const { error: reactErr } = await db
    .from("sent_properties")
    .update({ customer_reaction: rejected ? "rejected" : "interested" })
    .eq("id", hit.id);
  if (reactErr) console.warn("[resolvePropertyReference] customer_reaction:", reactErr.message);

  // 4b. 2026-11-26 作業員A（#793・quote-interest.ts・SENT_QUOTE_INTEREST 既定 on・記録だけ・ブレインには渡さない）: 引用の問いの関心（費用・内覧・審査・空き）を刺さりの候補として別の欄に。
  //   審査の関心は申込より前だけ（申込以降は会話の状態で外す）。別の update（列がまだ無い時も他の記録を壊さない）
  try {
    const qi = await import("@/app/lib/quote-interest");
    if (qi.quoteInterestOn()) {
      const { data: cst } = await db.from("conversations").select("status").eq("id", convId).maybeSingle();
      const { isPostApplyStatus } = await import("@/app/lib/llm-alt-provider");
      const interest = qi.quoteInterestOf(replyText, { postApply: isPostApplyStatus((cst as { status?: string | null } | null)?.status ?? null) });
      if (interest.length) {
        const { error: qiErr } = await db.from("sent_properties").update({ customer_interest_points: interest }).eq("id", hit.id);
        if (qiErr) console.warn("[resolvePropertyReference] customer_interest_points:", qiErr.message);
        else console.log(JSON.stringify({ tag: "webhook:quote-interest", convId, interest }));
      }
    }
  } catch (e) { console.warn("[resolvePropertyReference] quote-interest:", e instanceof Error ? e.message : e); }

  // 5. 2026-11-21 作業員K2（hook-points.ts・SENT_HOOK_POINTS 既定 on・=off で止まる）: どの点が刺さったか（家賃・広さ・間取り・駅・新しさ…）を残す。
  //   別の update にする（列がまだ無い時も customer_reaction の記録を壊さない）
  if (!rejected) {
    const hp = await import("@/app/lib/hook-points");
    if (hp.sentHookRecordOn()) {
      // 2026-11-26 作業員A（#793・SENT_HOOK_IMAGE_TEXT 既定 on・記録だけ）: 物件カードの画像の引用は、送った物件の資料の要約を引用先の文の代わりにする
      let hookQ = qText;
      if (hp.sentHookImageTextOn() && hp.isImageOnlyQuote(qText) && (hit as { pickup_id?: string | null }).pickup_id) {
        const { data: pkRow } = await db.from("property_pickups").select("property_name, room_no, summary_text").eq("id", (hit as { pickup_id: string }).pickup_id).maybeSingle();
        const alt = hp.quotedTextForHook(pkRow?.property_name ?? hit.property_name, pkRow?.room_no ?? hit.room_no, pkRow?.summary_text ?? null);
        if (alt) hookQ = alt;
      } else if (hp.isImageOnlyQuote(qText) && !(hit as { pickup_id?: string | null }).pickup_id && await (async () => { try { const ss = await import("@/app/lib/switch-stage"); return ss.runWithSwitchStage(await ss.loadSwitchStageCtx(convId), () => hp.sentHookImageNameRentOn()); } catch { return hp.sentHookImageNameRentOn(); } })()) {
        // 2026-11-29 作業員A（#870）: 段は会話 id で読む（pct の段で会話ごとに分かれる・off と all は今と同じ）
        // 2026-11-29 作業員A（#793 (b)・SENT_HOOK_IMAGE_NAME_RENT 既定 off）: 資料の無い行は、行の物件名・号室・家賃（読めた物だけ）を引用先の文の代わりに。名前と号室が無ければ作らない
        const alt = hp.quotedTextFromSentRow(hit.property_name, hit.room_no, (hit as { rent?: number | string | null }).rent ?? null);
        if (alt) { hookQ = alt; console.log(JSON.stringify({ tag: "webhook:hook-name-rent", convId })); }
      }
      const points = hp.hookPointsOf(hookQ, replyText);
      if (points.length) {
        const { error: hookErr } = await db.from("sent_properties").update({ customer_hook_points: points }).eq("id", hit.id);
        if (hookErr) console.warn("[resolvePropertyReference] customer_hook_points:", hookErr.message);
        console.log(JSON.stringify({ tag: "webhook:hook-points", convId, points }));
      }
    }
  }
}

// ── 流入元判定（conversations.acquisition_source）────────────────────────────
// 初回顧客メッセージのテキストから決定論的に判定する（brain信号TikTokの事実化）
function detectAcquisitionSource(t: string, accountKey: string): string {
  if (/tiktok|ティックトック|ティクトク|動画\s*(見|みて)|広告(を)?(見|みて)/i.test(t)) return "tiktok";
  if (/インスタ|instagram|ストーリー/i.test(t)) return "instagram";
  if (/紹介|知人|友人から|友達から/.test(t)) return "referral";
  if (accountKey === "ieyasu") return "tiktok"; // イエヤスLPはTikTok専用導線
  return "organic";
}

// ── テキストメッセージ保存 ────────────────────────────────────────────────
export async function handleTextMessage(
  userId: string,
  text: string,
  account: AccountConfig,
  lineMessageId?: string,
  quotedMessageId?: string,
  skipDraftTrigger?: boolean,
  /** 2026-11-21 作業員M: 貯めた本文の入れ直しの時は LINE の event.timestamp（line-webhook-inbox.replayAtOf）。普段は undefined＝今 */
  atIso?: string,
): Promise<boolean> {
  const db = getDb();
  const now = atIso ?? new Date().toISOString();

  const convId = await ensureConversation(db, userId, account, now);
  if (!convId) return false;
  // 2026-12-08 作業員A（統括役・C の点検の穴）: webhook は会話の入れ物（ALS）の外なので、after の中で読むスイッチ（FORM_AREA_NOTE・
  //   DESIRED_AREA_STATIONS_STORE・CONDITION_TIERS_STORE・SENT_PROPERTY_* 等）の段（yuma・pct・all の表）が効かず env だけになっていた。
  //   条件を書く after（A フォーマット解析・C エリア・R 戻す・E P4・二人目・世帯・案 C）はこの会話の入れ物の中で回す。
  //   表の読みは loadOverridesSafe（300ms で打ち切り・失敗は env だけ＝今と同じ）。after の中なので webhook の返事は遅れない
  const afterConv = (fn: () => Promise<unknown>) => after(() => withConversationStage(convId, fn));

  // line_message_id重複チェック（sync-from-screeningとの二重保存防止）
  if (lineMessageId) {
    const { data: existingMsg } = await db
      .from("messages")
      .select("id")
      .eq("line_message_id", lineMessageId)
      .maybeSingle();
    if (existingMsg) {
      return true; // 既に保存済み = 正常
    }
  }

  const { data: insertedMsg, error: msgErr } = await db.from("messages").insert({
    conversation_id: convId,
    sender: "customer",
    text,
    ...(lineMessageId ? { line_message_id: lineMessageId } : {}),
    // LINEリプライ（引用）: 引用元メッセージID（物件カードへの引用→物件興味判定に使う）
    quoted_message_id: quotedMessageId ?? null,
    created_at: now,
  }).select("id").maybeSingle();
  const insertedMsgId = insertedMsg?.id ? String(insertedMsg.id) : null;
  if (msgErr) {
    if (msgErr.code === "23505") {
      // UNIQUE制約違反 = sync-from-screeningが同時に保存済み。正常扱い（Writer 3はスキップ）
    } else {
      console.error("[line-webhook] message保存失敗:", msgErr.message);
      return false;
    }
  }

  // 引用リプライ → 物件カード解決（messages.referenced_property_id + sent_properties.customer_reaction）
  if (quotedMessageId && insertedMsgId) {
    after(async () => {
      await resolvePropertyReference(db, convId, insertedMsgId, quotedMessageId, text)
        .catch((e) => console.warn("[resolvePropertyReference]", e));
    });
  }

  // 入れ直し（atIso あり）は、会話がそれより新しく動いていたら一覧の最後の文を古い文で上書きしない
  {
    const q = db
      .from("conversations")
      .update({ last_message: text, last_sender: "customer", updated_at: now, is_flagged: true, suggested_aix_meta: null })
      .eq("id", convId);
    await (atIso ? q.lt("updated_at", atIso) : q);
  }

  // FIX: stale __SHOWN__ 残留対策 — 前サイクルでスタッフ閲覧済み（ai_draft='__SHOWN__'）のまま
  // 新着顧客メッセージが来ると、brain分析が失敗した場合に brain-sweep が「表示済み」と誤認して
  // 永久に補填しなくなる。__SHOWN__ センチネルのみを null に戻す（.eq ガードにより実ドラフトには
  // 触れないため、after() B の bg-async ロック保護とも競合しない）
  await db
    .from("conversations")
    .update({ ai_draft: null })
    .eq("id", convId)
    .eq("ai_draft", "__SHOWN__");

  // 顧客返信 → pending property_check タスクを自動キャンセル（brain呼び出し前に同期実行）
  // stale なタスクが残ると brain-core L699 等が「確認待ち」と誤判断して property_check_result を
  // 強制提案してしまう。顧客が返信した時点でタスクを消去し LLM が文脈から正しく判断できるようにする。
  await db
    .from("line_tasks")
    .update({ status: "cancelled" })
    .eq("conversation_id", convId)
    .eq("task_type", "property_check")
    .eq("status", "pending");

  // FIX(Fable5 #2 → brain直列化 2026-08): テキスト経路の脳分析は generate-draft-bg-async の
  // after() 入り口で直列実行される（brain完了 → 結果を brainMetaDirect で generate-reply に直接渡す）
  // ため、通常ステータスではここで起動しない（起動すると brain が二重実行され、書き込み競合が復活する）。
  // ただし bg-async は申込以降ステータスで draft 生成ごと早期スキップするため、その経路では
  // brain 再分析＋required通知が消滅してしまう。BG_ASYNC_SKIP_STATUSES に該当する会話のみ
  // 従来どおり webhook 側で brain を実行する（required通知も runBrainAndNotify 内で送信される）。
  // ※ brain-core 側の BRAIN_SKIP_STATUSES（contract/closed_won/closed_lost/lost/approved）は
  //   analyzeAndSaveBrainMeta 内で従来どおり適用されるため、実質 applying/application/screening のみ走る
  after(async () => {
    try {
      // 2026-09-24 竹内「22時〜9時のお客さんは分析せずに9時から」: お客様起点の直接ブレイン（申込以降ステータス）は夜は見送る（DB の select もしない）。
      //   朝は sweep（suggested_aix_meta null・last_sender=customer）が拾う。スタッフの操作（send-line-message / generate-reply）は別経路で夜も動く
      const nd = decideNightDeferNow("customer_message", undefined, undefined, convId);
      if (nd.defer) {
        console.log(JSON.stringify({ tag: "brain:night-defer", stage: "webhook-post-apply", conversationId: convId, until: new Date(nd.until!).toISOString() }));
        return;
      }
      const { data: convRow } = await db
        .from("conversations")
        .select("status")
        .eq("id", convId)
        .maybeSingle();
      const convStatus = (convRow?.status as string) || "hearing";
      if (!BG_ASYNC_SKIP_STATUSES.has(convStatus)) return; // bg-async側のbrain直列実行に任せる
      await runBrainWithFollowups(convId, undefined, { origin: "customer_message" });
    } catch (e) {
      console.warn("[line-webhook] brain-notify:", e);
    }
  });

  updateProfileAsync(db, userId, convId, account, text, now);

  // 返信きたお客さんを自動で毎日物件出し（hot）に格上げ
  // 2026-10-08 竹内さんの決定4「（hot＝物件を出すべき人は）ブレインの判断にする」: 受信のたびの機械的な昇格はやめ、
  //   ブレインの判断の後（brain-attention-server syncBrainFollowups → brainHotDecision）で上げる。戻す: HOT_BY_BRAIN=off
  if (!flagOn(process.env.HOT_BY_BRAIN)) {
    after(async () => {
      await autoUpgradeToHot(db, userId).catch((e) => console.warn("[line-webhook] autoUpgradeToHot:", e));
    });
  }

  // 顧客返信 → pending中のエンゲージメントシグナルを resolve（fire-and-forget）
  // 成約パターンキーワード検出で positive / それ以外は neutral（時間閾値なし）
  after(async () => {
    await resolveEngagementSignal(db, convId, text).catch((e) => console.warn("[resolveEngagementSignal]", e));
  });

  // 2026-11-15 竹内さんの決定（KB 1d2400c6・H-14 ②）: 画像の後の一言で好みの手本（こういう・こんな）と分かったら、画像の特徴を AIX ツールの要望の欄へ
  //   （image-taste-wants-server・既定 off: CUSTOMER_IMAGE_TASTE_WANTS=on かつ CUSTOMER_IMAGE_ROUTE_1115=on）
  if (process.env.CUSTOMER_IMAGE_TASTE_WANTS === "on") {
    after(async () => {
      const { applyImageTasteWants } = await import("@/app/lib/image-taste-wants-server");
      await applyImageTasteWants(db as unknown as Parameters<typeof applyImageTasteWants>[0], convId).catch((e) => console.warn("[image-taste-wants]", e));
    });
  }

  // 新規客（初メッセージ）検知 → @鈴木即時通知
  after(async () => {
    const { count: msgCount } = await db
      .from("messages")
      .select("id", { count: "exact", head: true })
      .eq("conversation_id", convId)
      .eq("sender", "customer");
    if ((msgCount ?? 0) === 1) {
      // 流入元を初回メッセージから判定して記録（冪等: NULLの時のみセット、二重webhook配信でも上書きしない）
      await db
        .from("conversations")
        .update({ acquisition_source: detectAcquisitionSource(text, account.key) })
        .eq("id", convId)
        .is("acquisition_source", null)
        .then(({ error }) => { if (error) console.warn("[acquisition_source]", error.message); });
      // 2026-09-12 竹内方針: 売上番長グループへの返信・AIX 系の通知は「AIX要対応」だけ。新着の @鈴木 メンション（notifyNewCustomer）は廃止
    }
  });

  // ── 申込フォーム自動検知 → ステータスを申込・審査中(applying)に自動昇格 ──
  // これまでUI上の手動バナーしか経路がなく、会話を開いていないと遷移漏れしていた。
  // isFormatMessage より先に判定する（記入済みフォームの①②番号で希望条件と誤解析されるのを防ぐ）。
  let applyFormDetected = false;
  try {
    const applyForm = isApplicationFormMessage(text);
    applyFormDetected = applyForm.detected;
    let detectSource: string = applyForm.formType ?? "";

    // 分割送信フォールバック: 単発では閾値未満でもヒント語があれば直近8件の顧客メッセージを結合して再判定
    if (!applyFormDetected && hasApplyHintKeyword(text)) {
      const { data: recentMsgs } = await db
        .from("messages")
        .select("text")
        .eq("conversation_id", convId)
        .eq("sender", "customer")
        .order("created_at", { ascending: false })
        .limit(8);
      const joined = (recentMsgs ?? []).map((m) => (m.text as string) ?? "").reverse().join("\n");
      const joinedResult = isApplicationFormMessage(joined);
      applyFormDetected = joinedResult.detected;
      if (joinedResult.detected) detectSource = `${joinedResult.formType}(joined)`;
    }

    if (applyFormDetected) {
      // applying_text_received=true をセット → もう1つの根拠（画像の旗 or 14日以内に先行する AIX【申込へ】）が揃えば
      //   tryPromoteToApplying で applying に昇格（判定は app/lib/applying-promotion.ts）。テキスト単体では applying にしない
      // .in(PRE_APPLY_STATUSES)ガードで冪等（既にapplying以降なら何もしない）
      const { data: updated, error: applyErr } = await db
        .from("conversations")
        .update({ applying_text_received: true, updated_at: now })
        .eq("id", convId)
        .in("status", PRE_APPLY_STATUSES)
        .select("id");
      if (applyErr) {
        console.error(`[line-webhook] applying_text_received更新失敗: conv=${convId}`, applyErr.message);
      } else if ((updated ?? []).length > 0) {
        console.log(`[line-webhook] 申込フォーム検知 → applying_text_received=true: conv=${convId} type=${detectSource}`);
        await tryPromoteToApplying(db, convId, now, `text:${detectSource}`);
      } else {
        console.log(`[line-webhook] 申込フォーム検知（ステータス変更なし・既にapplying以降）: conv=${convId}`);
      }
    }
  } catch (e) {
    console.error("[line-webhook] 申込フォーム検知エラー:", e);
  }

  // LINEフォーマット自動検知・解析 → ステータスを物件提案中に自動昇格
  // ※申込フォームと判定済みのメッセージは希望条件として誤解析しない
  if (!applyFormDetected && isFormatMessage(text)) {
    // hearing/first_reply 状態なら proposing に自動昇格
    // P2: 更新前に現ステータスを取得（conversation_stage_history 記録用）
    const { data: convPreProp } = await db.from("conversations").select("status").eq("id", convId).maybeSingle();
    const proposeFromStatus = convPreProp?.status as string | null;
    const { data: proposeUpdated } = await db
      .from("conversations")
      .update({ status: "proposing" })
      .eq("id", convId)
      .in("status", ["hearing", "first_reply"])
      .select("id");
    // P2: ステータス変遷を記録（実際に変わった場合のみ）
    if ((proposeUpdated ?? []).length > 0) {
      void (async () => {
        const { error: stageErr } = await db.from("conversation_stage_history").insert({
          conversation_id: convId,
          from_status: proposeFromStatus,
          to_status: "proposing",
          trigger: "customer_message",
        });
        if (stageErr) console.warn("[stage_history] proposing:", stageErr.message);
      })();
    }
  }

  // タスク自動検知（物件確認・物件出し）
  // 2026-10-08 竹内さんの決定1「タスクは、ブレインの判断（AIX要対応）から作る形に一本化する」: お客様の発言の語で line_tasks を作らない
  //   （外れの実例: 「友人が物件を探していて」「301号室の内覧お願い」）。やることはブレインの判断の後（brain-attention-server）で作る。
  //   戻す: BRAIN_TASKS_ONLY=off（決定3 の「物件出し依頼 自動検知」の通知は戻さない。戻すのは PICKUP_AUTODETECT_NOTICE=on）
  if (!flagOn(process.env.BRAIN_TASKS_ONLY)) {
    void autoDetectTask(db, convId, text).catch((e) => console.warn("[line-webhook] autoDetectTask:", e));
  }

  // 「確認しました」→ 物件確認済み自動マーク
  if (isPropertyViewedMessage(text)) {
    void autoMarkPropertyViewed(db, userId).catch((e) => console.warn("[line-webhook] autoMarkPropertyViewed:", e));
  }

  // 2026-10-06 ⑫ 竹内（ゆいと）「物置は別での物件…ゆいとさん物件 ゆいとさん物置 と2つに分ける」: 住まいとは別の種類の探し物（物置・店舗・事務所…）は
  //   子の行（secondary-profile-server）に書き、住まいの条件（フォーマットの読み取り・経路C・P4）には書かない＝住まいの家賃・地名を上書きしない
  const secondaryNeed = !applyFormDetected ? secondaryNeedOf(text) : null;
  if (secondaryNeed) {
    afterConv(async () => {
      const { routeSecondaryNeed } = await import("@/app/lib/secondary-profile-server");
      await routeSecondaryNeed(db, convId, text, secondaryNeed, insertedMsgId).catch((e) => console.warn("[routeSecondaryNeed]", e));
    });
  }

  // 2026-12-08 作業員A（案 B・WORKPLACE_AREA_CUE 既定 off）: 職場・〇〇寄り・〇〇線も視野 → 条件の変更の案（スタッフが確かめる）。今は記録だけ（登録の条件は書き換えない）
  if (!secondaryNeed && !applyFormDetected) {
    try {
      const wc = await import("@/app/lib/workplace-area-cue");
      // 段（yuma・pct）はこの会話の入れ物で読む（webhook は入れ物の外のことがある・2026-12-08 C の見つけた穴）
      if (wc.mayHaveWorkplaceCue(text) && await withConversationStage(convId, () => wc.workplaceAreaCueOn())) {
        // 駅は D の正本（station_map の確かな行・10分の手元の写し）に完全一致で寄る物だけ。読めない時は何も出さない
        const { loadStationTokenIndex } = await import("@/app/lib/desired-area-stations-server");
        const cue = wc.readWorkplaceAreaCue(text, await loadStationTokenIndex(db));
        if (cue) console.log(JSON.stringify({ tag: "condition:workplace-cue", conversationId: convId, messageId: insertedMsgId ?? null, kinds: cue.kinds, proposals: cue.proposals, townPending: cue.townPending, townStations: cue.townStations, line: wc.workplaceCueStaffLine(cue) }));
      }
    } catch { /* 記録の失敗で受け取りを止めない */ }
  }
  // 2026-12-08 作業員A（案 C・SENT_PROPERTY_AREA_CUE 既定 off）: お客様が物件（資料の画像・ポータルの URL）を送ってきた時、その駅が希望エリアに無ければ候補として記録だけ
  if (!applyFormDetected && /【物件の資料】|suumo\.jp|homes\.co\.jp|athome\.co\.jp/.test(text)) {
    afterConv(async () => {
      try {
        // 2026-12-08 作業員A（案1-b・PORTAL_READ_STORE 既定 off）: SUUMO の URL は先にページを読んで customer_portal_reads に残す（返事の後・失敗しても止めない）
        if (/suumo\.jp/.test(text)) { const prs = await import("@/app/lib/portal-read-store"); await prs.storePortalReads(db, convId, insertedMsgId ?? null, text); }
        const sc = await import("@/app/lib/sent-property-area-cue");
        if (!sc.sentPropertyAreaCueOn()) return; // 入れ物（afterConv）の中で読む
        const [{ loadCustomerSentPropertyBlock }, { loadStationTokenIndex }] = await Promise.all([import("@/app/lib/customer-sent-property-server"), import("@/app/lib/desired-area-stations-server")]);
        const [r, idx, { data: cv }] = await Promise.all([loadCustomerSentPropertyBlock(db, convId), loadStationTokenIndex(db), db.from("conversations").select("property_customer_id").eq("id", convId).maybeSingle()]);
        if (!r.items.length) return;
        const pcId = (cv as { property_customer_id?: string | null } | null)?.property_customer_id ?? null;
        const { data: pc } = pcId ? await db.from("property_customers").select("desired_area").eq("id", pcId).maybeSingle() : { data: null };
        const cs = sc.sentAreaCandidates(r.items, (pc as { desired_area?: string | null } | null)?.desired_area ?? null, idx);
        if (cs.length) console.log(JSON.stringify({ tag: "condition:sent-area-cue", conversationId: convId, messageId: insertedMsgId ?? null, candidates: cs.map((c) => ({ station: c.station, count: c.count })), line: sc.sentAreaStaffLine(cs) }));
      } catch { /* 記録の失敗で受け取りを止めない */ }
    });
  }

  // 2026-10-06 ⑫ 竹内「一人になった場合など連動して物件検索の条件も変更されるようにする」（あかり「別れることになって」「私一人になるかもです」）:
  //   世帯の変わり目・「小さくて大丈夫」は P4（LLM の抽出・自由文は足すだけ）では条件から外せないので、決定論で外す（household-change.ts）
  if (!secondaryNeed && !applyFormDetected && !isFormatMessage(text)) {
    const { hasHouseholdSignal } = await import("@/app/lib/household-change-server");
    if (hasHouseholdSignal(text)) {
      afterConv(async () => {
        const { applyHouseholdChange } = await import("@/app/lib/household-change-server");
        await applyHouseholdChange(db, convId, text, insertedMsgId).catch((e) => console.warn("[applyHouseholdChange]", e));
      });
    }
  }

  // 2026-10-06 ⑫ 竹内（ゆいと 10月後半入居）「10月入居っていう希望が今回の場合は絶対となるので、そこも読みとれるように」:
  //   要望の強さ（絶対／強い希望／できれば）を直近のお客様の発言から読み直して保存（物件検索ブレインの判定・送付文が読む）
  if (!applyFormDetected && hasStrengthSignal(text)) {
    after(async () => {
      const { refreshRequirementStrength } = await import("@/app/lib/requirement-strength-server");
      await refreshRequirementStrength(db, convId).catch((e) => console.warn("[refreshRequirementStrength]", e));
    });
  }

  // after() A: フォーマット解析（独立実行 — draft_pending_at更新と並列・30s Anthropicコールを含む）
  // ※申込フォームは希望条件AI解析の対象外
  if (!secondaryNeed && !applyFormDetected && isFormatMessage(text)) {
    afterConv(async () => {
      try {
        await autoParseFormat(db, userId, convId, text, account, insertedMsgId);
      } catch (e) { console.error("[autoParseFormat]", e); }
    });
  }

  // after() B: draft_pending_at設定 + bg-async直接トリガー
  // skipDraftTrigger=true のとき（スタンプ・同一会話の重複イベント等）は登録しない
  // 2026-11-21 作業員M（統括役の指摘②）: 貯めた本文の入れ直し（atIso あり）で、2時間より古いお客様の通には下書きを作らない
  //   （その後にスタッフが返している事が多い・古い通への下書きは今の会話に合わない）。新しい通は今まで通り作る
  const replayTooOld = !!atIso && Date.now() - Date.parse(atIso) > REPLAY_DRAFT_MAX_AGE_MS;
  if (replayTooOld) console.log(JSON.stringify({ tag: "line-webhook:replay-no-draft", conversationId: convId, at: atIso }));
  if (!skipDraftTrigger && !replayTooOld) {
    after(async () => {
      try {
        const { data: conv } = await db
          .from("conversations")
          .select("status")
          .eq("id", convId)
          .maybeSingle();
        const convStatus = (conv?.status as string) || "hearing";

        const baseUrl = process.env.NEXT_PUBLIC_SITE_URL
          ?? (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "http://localhost:3000");

        // 申込以降ステータスはai_summary・ai_draft生成不要（bg-async/cronと同じ共有定数）
        if (BG_ASYNC_SKIP_STATUSES.has(convStatus)) return;

        const pendingNow = new Date().toISOString();
        const fiveMinAgoStr = new Date(Date.now() - 5 * 60 * 1000).toISOString();

        // draft_pending_at は常に更新（cronフォールバックのシグナル）
        // draft_attempted_at は bg-async 側のみが管理する — webhook 側では絶対にリセットしない
        // （リセットするとbg-asyncのatomic claimロックが破壊され多重生成を引き起こす）
        await db.from("conversations")
          .update({ draft_pending_at: pendingNow })
          .eq("id", convId);

        // ai_draft は「bg-asyncが現在ロック中でない場合のみ」リセット
        // ロック中（draft_attempted_at が5分以内）は既存下書きを保護する
        // ただし [AIX誘導中] はセンチネル値なので顧客メッセージ到着時に必ずクリアする
        // （suggested_aix_meta が null にリセットされた後も [AIX誘導中] が固着するバグを防ぐ）
        // 2026-10-20 竹内さん（設計知見 P1 54ec8c71「返信を送る前にお客様から新しい LINE が来たら、その新しい発言に返信する」）:
        //   旧は「生成中（draft_attempted_at が5分以内）」の時に前の発言向けの下書きを残した。生成中の下書きは保存の直前と直後に
        //   新しい発言を見て保存しない（draft-supersede）ので、残っている下書きは必ず前の発言向け＝古い。新しい発言が来たら必ず空にする
        //   （画面の入力欄に出ている文は消さない＝送る前に画面が知らせる・stale-reply.ts）。戻す: STALE_DRAFT_GUARD=off
        if (staleDraftGuardOn()) {
          await db.from("conversations")
            .update({ ai_draft: null })
            .eq("id", convId)
            .not("ai_draft", "is", null);
        } else {
          await db.from("conversations")
            .update({ ai_draft: null })
            .eq("id", convId)
            .or(`draft_attempted_at.is.null,draft_attempted_at.lt.${fiveMinAgoStr},ai_draft.eq."[AIX誘導中]"`);
        }

        // 直接トリガー: 60s debounce待ちを排除して即座にbg-asyncを起動
        // - bg-asyncは即200を返す（実処理は自身のafter()で行う）→ 3秒でほぼ確実に完了
        // - awaitにすることでVercelがafter()コールバック終了前にプロセスを終了させるリスクを排除
        // - draft_pending_at は維持されるため、失敗してもcronが60-120s後にfallbackとして拾う
        await fetch(`${baseUrl}/api/generate-draft-bg-async`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ conversation_id: convId, source: "direct" }),
          signal: AbortSignal.timeout(3000),
        }).catch((e) => console.warn("[line-webhook] direct bg-async trigger failed:", e));
      } catch (e) {
        console.error("[line-webhook] after() draft_pending_at update failed:", e);
      }
    });
  }

  // after() C: エリア指定検知 → resolve-area抽出 → desired_area更新 + LINE通知
  // 2026-09-30: 申込の書類（applyFormDetected）の時は動かさない（黒明様: 転職先の書式の「勤務先所在地 西中島南方駅最寄り」を地域の指定と読んだ）。
  //   判定の中でも入口の見分け（condition-source-gate）で書類・物件の問い合わせを外し、条件の部分だけを resolve-area に渡す
  // after() R: 2026-10-06 ⑫ 竹内（R）「やっぱり元々の条件で等きたばあいは、もともとの条件に戻す」: 戻す依頼は履歴から戻し（condition-restore）、
  //   同じ発言で経路C・P4 は動かさない（「元々の条件で」から地名や値を読み直して上書きしない）
  const revertCue = !applyFormDetected && !isFormatMessage(text) ? detectConditionRevert(text) : null;
  if (revertCue) {
    afterConv(async () => {
      const { restoreConditionsFromLine } = await import("@/app/lib/condition-restore-server");
      await restoreConditionsFromLine(db, convId, revertCue, insertedMsgId, (a) => inferAreaMode(db, a))
        .catch((e) => console.warn("[restoreConditionsFromLine]", e));
    });
  }

  if (!secondaryNeed && !revertCue && !applyFormDetected && isAreaSpecificationMessage(text)) {
    afterConv(async () => {
      await detectAndAnnounceAreaChange(db, convId, text, insertedMsgId)
        .catch((e) => console.warn("[detectAndAnnounceAreaChange]", e));
    });
  }

  // after() E: P4 — カジュアル返信から条件を自動抽出（Haiku: 明示条件を高速・安価に取得）
  // 物件検索フェーズ（hearing / property_search / hot / proposing）のみ実行し無駄なAPI消費を防止
  if (!secondaryNeed && !revertCue && !applyFormDetected && !isFormatMessage(text) && text.length >= 5) {
    afterConv(async () => {
      try {
        const { data: cs } = await db.from("conversations").select("status").eq("id", convId).maybeSingle();
        const status = (cs?.status as string | null) ?? "";
        if (!["hearing", "property_search", "hot", "proposing"].includes(status)) return;
        await extractConditionsFromCasualReply(db, convId, text, insertedMsgId);
      } catch (e) {
        console.warn("[line-webhook] extractConditionsFromCasualReply:", e);
      }
    });
  }

  // after() F: runConditionBrain は brain-core.ts の runBrainAndNotify が
  // checkpoint_stage / condition_change_type を検出した場合に直接起動（brain信号制御に移設済み）

  // after() D: FIX #09 — suggest-next-action → notify-group（顧客別スタッフ指示を通知）
  // 返信受信後にAIが次アクションを提案し、スタッフグループLINEに送信する（fire-and-forget）

  return true;
}
async function autoUpgradeToHot(db: ReturnType<typeof getDb>, userId: string) {
  const { data } = await db
    .from("property_customers")
    .select("id, status, customer_name")
    .eq("line_user_id", userId)
    .in("status", ["new_inquiry", "property_search", "hot", "proposing"])
    .limit(1)
    .maybeSingle();
  if (data?.id) {
    const shouldUpgradePropStatus = data.status === "new_inquiry" || data.status === "property_search";
    // conversations.is_hot はbrainが担う（watermark競合解消）
    if (shouldUpgradePropStatus) {
      await db.from("property_customers")
        .update({ status: "hot", updated_at: new Date().toISOString() })
        .eq("id", data.id);
      // 2026-09-12 竹内方針: 「返信きた！！今が熱い！！」の @鈴木 メンション（notifyHanbancyoGroup）は廃止（AIX要対応に一本化）
    }
  }
}

// ── reply_engagement_signals: 顧客返信でシグナルを resolve ────────────────────
// スタッフ送信時（send-line-message）に作成された pending シグナルを、顧客の次の返信で確定する。
// 時間閾値なし（LINEは返信が遅いのが普通）— 返信あり=neutral、成約パターン語検出=positive。
const ENGAGEMENT_POSITIVE_PATTERNS = [
  /内覧|見に行|見学|行きた|見たい|行きます/,
  /申し込|申込|契約|決めた|決めます|お願いします/,
  /気に入|いいね|いい感じ|良さそう|良い感じ|いい物件/,
  /ぜひ|是非|よろしく|お願いし/,
  /いつ|日程|日時|何日|何時|空いて/,
];

async function resolveEngagementSignal(
  db: ReturnType<typeof getDb>,
  convId: string,
  customerText: string,
): Promise<void> {
  const { data: signal } = await db
    .from("reply_engagement_signals")
    .select("id, staff_sent_at")
    .eq("conversation_id", convId)
    .eq("signal_type", "pending")
    .order("staff_sent_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!signal) return;

  const minutes = Math.round((Date.now() - new Date(signal.staff_sent_at as string).getTime()) / 60000);
  // 成約パターン基準でポジティブ判定（時間制限なし）
  const isPositive = ENGAGEMENT_POSITIVE_PATTERNS.some((p) => p.test(customerText ?? ""));

  await db
    .from("reply_engagement_signals")
    .update({
      customer_replied_at: new Date().toISOString(),
      response_minutes: minutes,
      // 2026-11-15 作業員H（個人情報・竹内さんの OK）: 申込フォーム・個人の値の返信を記録に残さない（engagement-text-mask・既定 on・ENGAGEMENT_TEXT_MASK=off で前の形）
      customer_reply_text: engagementTextMaskOn() ? maskEngagementText((customerText ?? "").slice(0, 200)) : (customerText ?? "").slice(0, 200),
      signal_type: isPositive ? "positive" : "neutral",
      signal_reason: isPositive ? "成約パターンキーワード検出" : "返信あり",
    })
    .eq("id", signal.id as string);
}

/** 物件ポータルの共有文（物件名：／交通：／所在地：／価格：のうち2項目以上）。URL が無くても物件シェア */
const PROPERTY_LISTING_SHAPE_RE = /(?:物件名|交通|所在地|価格|物件種目)\s*[:：][\s\S]*(?:物件名|交通|所在地|価格|物件種目)\s*[:：]/;

function isFormatMessage(text: string): boolean {
  // 物件ポータルの共有文（物件名：／交通：／所在地：…）は条件フォーマットではない（物件の家賃・間取りで条件を上書きしない）
  if (PROPERTY_LISTING_SHAPE_RE.test(text)) return false;
  // 2026-09-30: 申込・審査の書類（書式の貼り返し「・勤務先名 ／・勤務先所在地 …」）は条件ではない（condition-source-gate）
  if (isApplyPaperText(text)) return false;
  // 物件サイトURLが含まれる場合、残りテキストに変更意図キーワードがなければ条件フォーマットとみなさない
  // （SUUMO等のURLカードに付くタイトル「十三 1LDK 9階」を条件更新と誤解析するバグ防止）
  // 2026-09-30: 5サイト（isPropertySiteUrl）の外のポータル（nifty・賃貸EX の share.google・homemate・smocca 等）も同じ扱い
  //   （180日で 114通がすり抜け、「【空室あり!】-パティオライブ・1K(布忍駅 / 松原市東新町)…|賃貸EX」が最初の条件として登録されていた）
  if (isPropertySiteUrl(text) || PORTAL_URL_RE.test(text)) {
    const textOnly = text.replace(/https?:\/\/[^\s]+/g, "").trim();
    if (textOnly.length < 15) return false;
    const hasChangeIntent = [
      "変えたい", "変更", "に変えて", "修正", "更新",
      "追加", "も見たい", "広げ", "せばめ",
    ].some((k) => textOnly.includes(k));
    if (!hasChangeIntent) return false;
    return isFormatMessage(textOnly);
  }

  // 丸数字が2つ以上 → フォーマット確定
  if ((text.match(/[①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮]/g) ?? []).length >= 2) return true;

  const conditionKeywords = [
    "入居時期", "希望家賃", "家賃", "希望地域", "希望エリア", "間取り", "徒歩",
    "初期費用", "築年数", "エリア", "LDK", "DK", "1K", "2K", "3K", "1R",
    "万以内", "万円以内", "万円まで", "万に", "万円に", "以下", "以内", "㎡", "平米",
    "ペット可", "ペット不可", "駐車場", "独立洗面", "バストイレ別",
    "オートロック", "駅近", "築浅", "築", "NG", "希望条件", "こだわり",
    "区", "市", "駅",
  ];

  // 変更意図を示すフレーズ（EXCLUDE系・ADD系も含む）
  const changeKeywords = [
    "変えたい", "変更", "に変えて", "に変更", "にしたい", "にしてほしい",
    "やっぱり", "修正", "更新", "に変わ", "に移", "広げ", "せばめ",
    "上げ", "下げ", "にしようかな",
    // EXCLUDE系: 除外・NG化の意図
    "は無し", "はなし", "除外", "やめ", "外して", "抜い",
    // ADD系: 条件追加の意図
    "追加", "も見たい", "も含め", "も良い", "もOK", "も可", "もあり",
  ];

  const condMatches = conditionKeywords.filter((k) => text.includes(k)).length;
  const hasChange = changeKeywords.some((k) => text.includes(k));

  // 変更フレーズ + 条件キーワード1個以上 → 条件更新メッセージと判定
  if (hasChange && condMatches >= 1) return true;
  // 条件キーワード2個以上 → フォーマット送信
  // ただし「区・市・駅」等の汎用キーワードだけの雑談（例:「渋谷区の駅から近いですか？」）で
  // 不要なAI解析（Anthropic呼び出し）が走らないよう、強いキーワードか数字の存在を必須にする
  if (condMatches >= 2) {
    const GENERIC_KEYWORDS = ["区", "市", "駅", "築", "NG", "以下", "以内"];
    const hasStrong = conditionKeywords.some(
      (k) => !GENERIC_KEYWORDS.includes(k) && text.includes(k),
    );
    const hasDigit = /[0-9０-９一二三四五六七八九十]/.test(text);
    return hasStrong || hasDigit;
  }
  return false;
}

// エリア指定メッセージ検知（autoParseFormatのisFormatMessageより先に通過したもの専用）
// 保守的条件: 市区町村サフィックス付きトークンが2個以上、またはトリガーワードと1個以上の組み合わせ
function isAreaSpecificationMessage(fullText: string): boolean {
  if (isFormatMessage(fullText)) return false; // autoParseFormat handles this
  // 2026-09-12 竹内（じゅにあ事例）: お客様が物件のリンク（athome 等）や物件情報（物件名／交通／所在地）を送ってきたのは
  //   「物件シェア＝物件確認（募集状況確認＋御見積書）」であって地域指定ではない。旧は物件情報の「交通：〇〇駅」「所在地」を
  //   地域指定と読み、希望エリアに沿線の駅を丸ごと追加して【地域指定】をグループに流していた（7件の物件で希望エリアが河内長野・藤井寺まで膨張）。
  //   判定は条件の自動抽出（extractConditionsFromCasualReply）と同じ isPropertySiteUrl ＋ 物件情報の形
  if (isPropertySiteUrl(fullText) || PROPERTY_LISTING_SHAPE_RE.test(fullText)) return false;
  // 2026-09-30 竹内（黒明様の事例）: 旧は文のどこかに「〇〇駅」があれば真（誰の・何のための場所かを見ていない）で、
  //   転職先の書式の「勤務先所在地 西中島南方駅最寄り」・物件の問い合わせ（「大国町駅付近にある、ララプレイス…の空き」）でも動いた
  //   （180日の当て直しで Path C が動く発言 108通のうち 20通が条件の発言ではない）。入口の見分けで条件の部分だけを見る
  const turn = classifyConditionTurn(fullText);
  if (!turn.conditionText) return false;
  // 「夕方あたり」「月末頃」（時間）は場所の指定ではない
  const text = turn.conditionText.replace(/(?:夕方|朝|昼|夜|午前|午後|月末|月初|週末|中旬|上旬|下旬|初旬|[0-9０-９]+時)(?:あたり|辺り|頃|ごろ)/g, " ");
  // 自転車 + 分数 → エリア指定として扱う（自転車圏内→駅リスト展開）
  if (/自転車|チャリ/.test(text) && /\d+分/.test(text)) return true;

  // 行政区画トークン（従来の検知）
  const adminMatches = text.match(/[^\s]{1,6}[都道府県市区町村]/g) ?? [];
  const hasTrigger = /辺り|あたり|周辺|エリア|で探|でも探|も探|希望|沿線/.test(text);

  // 駅・路線の明示パターン（新規追加）
  // ① 「〇〇駅」: 漢字/カタカナ/英数字 + 駅 → 明示的な駅指定
  const hasStationWord = /[一-鿿a-zA-Zａ-ｚＡ-Ｚァ-ヶ]{1,10}駅/.test(text);
  // ② 「〇〇線」: 漢字/カタカナ 2文字以上 + 線 → 路線名指定
  const hasLineName = /[一-鿿ァ-ヶ]{2,10}線/.test(text);
  // ③ 路線事業者プレフィックス + 続く語 → 「阪急梅田」「JR高槻」等
  const hasLinePrefix = /(?:阪急|阪神|JR|近鉄|京阪|南海|大阪メトロ|地下鉄|東急|小田急|京王|西武|東武|東京メトロ|都営)[\S]{1,8}/.test(text);
  // ④ 漢字・カタカナ語 + 場所サフィックス → 「梅田周辺」「難波あたり」「心斎橋エリア」
  //    ひらがなのみのトークン（「そのあたり」「ご希望」等）は除外
  const hasPlaceWithSuffix = /[一-鿿ァ-ヶ]{1,8}(?:あたり|周辺|エリア|沿線|辺り)/.test(text);

  // エリア追加パターン: 「〜区もお願い」「〜市もお願い」等
  const hasAreaAddRequest = /[一-鿿]{1,6}[区市](?:も|をお願い|もお願い)/.test(text);

  return adminMatches.length >= 2
    || (adminMatches.length >= 1 && (hasTrigger || hasAreaAddRequest))
    || hasStationWord
    || hasLineName
    || hasLinePrefix
    || hasPlaceWithSuffix;
}

// JST タイムスタンプ（新着要望のログに使用）
function getJSTTimestamp(): string {
  const now = new Date();
  const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  return `${jst.getUTCMonth() + 1}/${jst.getUTCDate()} ${String(jst.getUTCHours()).padStart(2, "0")}:${String(jst.getUTCMinutes()).padStart(2, "0")}`;
}

// JST 年月日（自動反映マーク用: 【YYYY/MM/DD 自動反映】）
function getJSTDate(): string {
  const now = new Date();
  const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  const y = jst.getUTCFullYear();
  const m = String(jst.getUTCMonth() + 1).padStart(2, "0");
  const d = String(jst.getUTCDate()).padStart(2, "0");
  return `${y}/${m}/${d}`;
}

/** 円 → 「万」の数（85000→"8.5"・80000→"8"・72500→"7.25"）。切り捨てない */
export function manYen(yen: number): string {
  return String(Math.round(yen / 100) / 100);
}

// 解析結果から人読みメモを生成（新着要望ログ用）
export function buildConditionNote(parsed: Record<string, unknown>): string {
  const parts: string[] = [];
  if (parsed.desired_area)   parts.push(`エリア: ${parsed.desired_area}`);
  if (parsed.floor_plan)     parts.push(`間取り: ${parsed.floor_plan}`);
  if (parsed.floor_area_min) parts.push(`広さ: ${parsed.floor_area_min}㎡以上`);
  if (parsed.rent_min || parsed.rent_max) {
    // 2026-10-02 ⑯ 松浦さん「8.5までの家賃」→ 登録は 85,000 なのに追加条件に「〜8万」（切り捨て）と書いていた。条件欄は LLM も読むので値どおりに
    const mn = parsed.rent_min ? `${manYen(parsed.rent_min as number)}万〜` : "〜";
    const mx = parsed.rent_max ? `${manYen(parsed.rent_max as number)}万` : "";
    parts.push(`家賃: ${mn}${mx}`);
  }
  if (parsed.walk_minutes)       parts.push(`徒歩: ${parsed.walk_minutes}分以内`);
  if (parsed.commute_station || parsed.commute_minutes) {
    const cs = parsed.commute_station ? `${parsed.commute_station}まで` : "";
    const cm = parsed.commute_minutes ? `電車${parsed.commute_minutes}分` : "";
    parts.push(`通勤: ${cs}${cm}`);
  }
  if (parsed.move_in_time)       parts.push(`入居: ${parsed.move_in_time}`);
  if (parsed.building_age)       parts.push(`築年: ${parsed.building_age}年以内`);
  if (parsed.initial_cost_limit) parts.push(`初期: ${manYen(parsed.initial_cost_limit as number)}万以内`);
  if (parsed.preferences)        parts.push(`希望: ${parsed.preferences}`);
  if (parsed.ng_points)          parts.push(`NG: ${parsed.ng_points}`);
  if (parsed.other_requests)     parts.push(`その他: ${parsed.other_requests}`);
  return parts.join(" / ");
}

// ── スモラが使う希望条件フォーマット定義（AI分類・抽出プロンプトに埋め込む）──
// 2026-09-18 竹内（💋chibi💋 事例）: ここに書いてあった「うちのフォーマット」が**実物と違う古い形**で、
//   埋まったフォームが Haiku 分類で not_condition に落ちていた（120日で126人中26人・21%）。
//   実物は app/lib/condition-format.ts が持つ（決定論の判定と同じ1か所＝四者同名）。

// ── Haiku 分類プロンプト（条件メッセージかどうかを文脈付きで判定）──
const CLASSIFY_CONDITION_SYSTEM_PROMPT = `あなたは日本の不動産業者のアシスタントです。
お客さんのLINEメッセージを以下の5種類に分類し、JSONのみ返してください。

${CONDITION_FORMAT_TEMPLATE}

【分類ルール】
- "formal_format": 上記フォーマットに沿った条件一覧。①〜番号付き条件項目が3つ以上含まれる。
- "condition_change": 特定条件を変更したい表現（「エリアを〜に変えたい」「やっぱり〜で」「〜にしてほしい」等）
- "condition_add": 条件を追加したい表現（「〜も追加で」「〜もOKです」「〜も良いです」等）
- "property_inquiry": 特定の1件の物件・お部屋の話（こちらが送った物件やお客さんが見つけた物件の空き状況・入居日・費用・階・号室・抑えて・内見の話）。探す条件ではない
- "not_condition": 上記以外（挨拶・感謝・質問・申込書類・内覧日程・物件感想・プロフィール送付等）

【"property_inquiry" と条件の見分け】
- 「4階のお部屋は11月初旬で入居出来るなら良かった」「11階の方を抑えつつ」「〇〇（建物名）の203は空いてますか」→ property_inquiry（その物件の話で、階・入居時期・建物名は条件ではない）
- 「11階以上がいい」「2階以上で探して」「西中島南方にも広げたい」→ condition_change / condition_add（探す条件そのもの）

【必ず "not_condition" にするもの】
- 「①申込書 ②本人確認書類」のような申込手続きに関する番号付きリスト
- 「この物件、良いですね！」のような物件への感想・反応
- 「内覧できますか？」「〇日に見たいです」のような内覧・日程調整
- 「ありがとうございます」「よろしくお願いします」などの挨拶・礼儀
- 会話の流れと無関係な番号付きリスト

返すJSON:
{"type":"formal_format"|"condition_change"|"condition_add"|"property_inquiry"|"not_condition","confidence":0.0〜1.0}

JSONのみ。説明不要。`;

// ── Haiku で条件メッセージを分類（フォーマット知識 + 会話文脈を利用）──
// 2026-09-30: 「物件の問い合わせ（property_inquiry）」を1つ足した（新しい呼び出しは増やさない・同じ1回の分類に選択肢を足すだけ）。
//   呼び出し側は not_condition と同じく条件を書かない。影（Jev）には not_condition として渡す（Jev の4択は変えない）
type ConditionMessageType = "formal_format" | "condition_change" | "condition_add" | "property_inquiry" | "not_condition";
const shadowType = (t: ConditionMessageType) => (t === "property_inquiry" ? "not_condition" : t);
async function classifyConditionMessage(
  anthropic: Anthropic,
  customerText: string,
  recentContext: Array<{ sender: string; text: string }>,
): Promise<{ type: ConditionMessageType; confidence: number }> {
  const contextLines = recentContext
    .map((m) => `[${m.sender === "staff" ? "スタッフ" : "お客さん"}] ${m.text.slice(0, 150)}`)
    .join("\n");
  const userContent = `【直近の会話履歴】\n${contextLines || "（なし）"}\n\n【今回のお客さんのメッセージ】\n${customerText.slice(0, 500)}`;
  try {
    const res = await anthropic.messages.create({
      model: "claude-haiku-4-5-20251001",
      max_tokens: 64,
      system: [{ type: "text", text: CLASSIFY_CONDITION_SYSTEM_PROMPT, cache_control: { type: "ephemeral", ttl: "1h" } }],
      messages: [{ role: "user", content: userContent }],
    // 2026-09-29: 分類は autoParseFormat と P4 の2つの client から呼ばれるので、呼び出しごとの headers で同じ名札にする（記録だけ・動きは変えない）
    }, { headers: sumoraLlmMarks("classify_condition") });
    const raw = (res.content?.find((b): b is typeof b & { text: string } => b.type === "text")?.text ?? "").trim();
    const m = raw.match(/\{[\s\S]*\}/);
    if (!m) return { type: "not_condition", confidence: 0 };
    const parsed = JSON.parse(m[0]) as { type?: string; confidence?: number };
    const validTypes = ["formal_format", "condition_change", "condition_add", "property_inquiry", "not_condition"] as const;
    const t = validTypes.find((v) => v === parsed.type) ?? "not_condition";
    return { type: t, confidence: typeof parsed.confidence === "number" ? parsed.confidence : 0.5 };
  } catch {
    return { type: "not_condition", confidence: 0 };
  }
}

// ── autoParseFormat 用の静的システムプロンプト（prompt cache 対象）──
// 動的テキスト（cleanText）は user メッセージ側に分離し、この静的部分のみキャッシュする
const PARSE_FORMAT_SYSTEM_PROMPT = `あなたは日本の不動産業者のアシスタントです。
ユーザーメッセージのテキストから物件検索条件を読み取ってJSONで返してください。

【金額の変換ルール（最重要）】
- 日本では 1万円 = 10,000円 です
- 「11万」「11万円」「11万以内」→ 110000
- 「7万5千」「7.5万」→ 75000
- 「8万〜10万」→ rent_min: 80000, rent_max: 100000
- 「60,000円」「6万円」→ 60000
- 金額はすべて円単位の整数で返す

【家賃 vs 初期費用の文脈判断ルール】
「〇万円以内でお願いします」のように何の費用か明示されていない場合:
- 「家賃」「賃料」「月々」という語句が近くにある → rent_max
- 「初期費用」「敷金」「礼金」「引越し費用」という語句が近くにある → initial_cost_limit
- どちらも不明な場合は金額で推測:
  ・〜19万円 → 家賃（rent_max）の可能性が高い
  ・20万円以上 → 初期費用（initial_cost_limit）の可能性が高い

【徒歩 vs 通勤の区別（重要）】
「最寄り駅まで徒歩○分」「駅から徒歩○分」など最寄り駅への歩行時間 → walk_minutes（整数）
「○○駅まで電車で○分」「○○駅まで○分以内」など通勤先駅への電車時間 → commute_station + commute_minutes
例: 「難波まで30分以内」→ commute_station: "難波駅", commute_minutes: 30
例: 「駅徒歩10分以内」→ walk_minutes: 10

【エリアと駅名の扱い】
「希望エリア」に地名（梅田周辺）と駅名（塚本駅・梅田駅）が混在する場合、両方まとめて desired_area に入れる。
例: 「梅田周辺、塚本駅・梅田駅沿線」→ desired_area: "梅田周辺・塚本駅・梅田駅"

【その他ルール】
- フォーマットが崩れていても最大限読み取る
- 「2ヶ月後くらい」のような曖昧な表現もそのまま文字列で入れる
- 「1DK・1LDK」のように複数ある場合はそのまま文字列で入れる
- 不明な項目は null にする（省略しない）

返すJSONの形式（これ以外の形式で返さない）:
{
  "move_in_time": "入居時期（文字列またはnull）",
  "rent_min": 最低賃料の数値か null,
  "rent_max": 最高賃料の数値か null,
  "desired_area": "希望地域・駅名（文字列またはnull）",
  "walk_minutes": 最寄り駅まで徒歩分数の数値か null,
  "commute_station": "通勤先駅名（文字列またはnull。例: 難波駅）",
  "commute_minutes": 通勤先まで電車での所要分数の数値か null,
  "floor_plan": "希望間取り（文字列またはnull）",
  "initial_cost_limit": 初期費用上限の数値か null,
  "building_age": 築年数上限の数値か null,
  "floor_area_min": 希望する部屋の広さの最低㎡数（数値か null。例:「30㎡以上」→ 30）,
  "preferences": "こだわり・希望条件（オートロック・ペット可・駐車場あり等。文字列またはnull）",
  "ng_points": "NG条件（1階NG・木造NG・角部屋希望等。文字列またはnull）",
  "other_requests": "その他要望・備考（文字列またはnull）"
}

JSONのみ返してください。説明文・コードブロック・マークダウンは一切不要です。`;

// エリアテキストから area_mode を推定（駅が1つでも含まれれば 'station'）
// classify-area-modes cron と同じ分類ロジック。条件更新時に即時反映するために使用。
export async function inferAreaMode(db: ReturnType<typeof getDb>, rawArea: string): Promise<'station' | 'ward' | 'auto'> {
  const PFX_RE = /^(?:阪急|阪神|南海|近鉄|JR|京阪|大阪メトロ|地下鉄)/;
  const tokens = rawArea
    .split(/[,、・\/\s　]+|又は|もしくは|など/)
    .map(t => t.replace(/駅$|周辺$|付近$|近く$|近辺$|沿線$|エリア$|あたり$/, "").trim())
    .filter(t => t.length >= 2 && !/^[0-9０-９]/.test(t) && !t.endsWith("線"));
  if (tokens.length === 0) return 'auto';

  const { data: lsRows } = await db.from("line_stations").select("station_name");
  const stationNames = new Set<string>((lsRows ?? []).map((r: { station_name: string }) => r.station_name));

  function isStation(token: string): boolean {
    const variants = [token, token.replace(/[町村]$/, ""), token.replace(PFX_RE, ""), token.replace(PFX_RE, "").replace(/[町村]$/, "")];
    return variants.some(v => stationNames.has(v));
  }
  // 2026-09-30（黒明様の事例）: 旧は「駅が1つでもあれば station」で、区の指定（大阪市西区・大阪市浪速区）に駅が1つ足されただけで区が検索から落ちた
  //   （9/29 の検索2回が wards:[]）。classify-area-modes の cron・拡張の setupAreaModeSelector と同じ「駅＋〇〇区の混在は ward」にそろえる（純関数 decideAreaMode）
  return decideAreaMode(tokens, isStation);
}

async function autoParseFormat(db: ReturnType<typeof getDb>, userId: string, convId: string, text: string, account: AccountConfig, sourceMsgId: string | null = null) {
  // 2026-09-30 入口の見分け（condition-source-gate）: 物件の問い合わせ・書類だけの文は条件として読まない。
  //   物件の話と条件が同居した文は条件の節だけを読む（うちのフォーマット＝condition_form はそのまま）
  const turnAP = classifyConditionTurn(text);
  if (!turnAP.conditionText) {
    console.log(JSON.stringify({ tag: "autoParseFormat:skip-property-inquiry", convId, kind: turnAP.kind, dropped: turnAP.dropped.map((d) => d.reason).slice(0, 4) }));
    return;
  }
  const parseText = turnAP.kind === "mixed" ? turnAP.conditionText : text;
  // ── 重複実行防止: 同じテキストを既に処理済みなら即リターン ──────────
  const { data: alreadyDone } = await db
    .from("property_customers")
    .select("id")
    .eq("line_user_id", userId)
    .eq("raw_format_text", text)
    .maybeSingle();
  if (alreadyDone?.id) { console.log(JSON.stringify({ tag: "autoParseFormat:skip-already-done", convId })); return; }

  // ── レート制限: 同一ユーザーの3秒以内の連続送信はAI解析をスキップ ──
  if (isRateLimited(userId)) {
    console.log(JSON.stringify({ tag: "autoParseFormat:skip-rate-limited", convId }));
    return;
  }

  const anthropic = new Anthropic({
    apiKey: process.env.ANTHROPIC_API_KEY,
    timeout: 30_000,
    maxRetries: 1,
    defaultHeaders: { "anthropic-beta": "prompt-caching-2024-07-31", ...sumoraLlmMarks("webhook_condition_parse") },
  });

  // ── Step 1: Haiku で分類（フォーマット知識＋会話文脈を使用） ────────
  // Sonnet 5 を呼ぶ前に「本当に条件メッセージか」を確認し、無関係なら早期リターン（コスト削減）
  const { data: recentMsgs } = await db
    .from("messages")
    .select("sender, text")
    .eq("conversation_id", convId)
    .not("text", "is", null)
    .order("created_at", { ascending: false })
    .limit(6);
  const recentContext = (recentMsgs ?? [])
    .reverse()
    .filter((m): m is { sender: string; text: string } => typeof m.text === "string");
  // 2026-09-18 竹内（💋chibi💋 事例）「お客さんから物件の条件送られたのに条件として読みとってない／
  //   物件検索の拡張ツールにも反映されていない」:
  //   **自分が送ったテンプレートが埋まって返ってきたか**は語の一覧で確実に分かる。判断の要らない事を
  //   LLM に聞くと、揺れる分だけ黙って落ちる（実データ 120日で126人中26人・21%が顧客データに入っていなかった）。
  //   決定論で確定できる時は分類を飛ばす（Haiku 1回分の費用も減る）。
  const deterministicForm = isFilledSumoraForm(text);
  let isFormalFormat = true;
  if (deterministicForm) {
    console.log(`[autoParseFormat] 決定論でフォーマット確定（分類をスキップ）: conv=${convId}`);
    // 影（Jev）: 決定論で確定した回は「硬い正解」として並べる（Jev が正式フォーマットを当てられるかの答え合わせ）
    shadowConditionClassify(convId, text, recentContext, { type: "formal_format", confidence: 1, source: "deterministic" });
  } else {
    const classification = await classifyConditionMessage(anthropic, parseText, recentContext);
    // 影（Jev）: Haiku と同じ入力で聞いて並べるだけ。判断は下の Haiku の答えのまま
    shadowConditionClassify(convId, parseText, recentContext, { type: shadowType(classification.type), confidence: classification.confidence, source: "haiku" });
    if (classification.type === "not_condition" || classification.type === "property_inquiry" || classification.confidence < 0.6) {
      console.log(`[autoParseFormat] skip: type=${classification.type} confidence=${classification.confidence}`);
      return;
    }
    isFormalFormat = classification.type === "formal_format";
  }

  // ── Step 2: Sonnet 5 でフィールド抽出 ──────────────────────────────
  // URLを除去してからClaudeに渡す（物件サイトURLパラメータの誤解釈防止）
  const cleanText = parseText.replace(/https?:\/\/[^\s]+/g, "[URL省略]").trim();
  let parsed: Record<string, unknown>;
  try {
    const res = await anthropic.messages.create({
      model: "claude-sonnet-5",
      max_tokens: 1024,
      // Sonnet 5 は thinking 省略時に adaptive がデフォルトON → max_tokens 1024 を食い潰すため明示的に無効化
      thinking: { type: "disabled" },
      // prompt cache: 静的な解析指示は system でキャッシュし、動的テキストのみ user に渡す
      system: [
        { type: "text", text: PARSE_FORMAT_SYSTEM_PROMPT, cache_control: { type: "ephemeral", ttl: "1h" } },
      ],
      messages: [{
        role: "user",
        content: `テキスト:\n${cleanText}`,
      }],
    });
    const raw = res.content?.find((b): b is typeof b & { text: string } => b.type === "text")?.text ?? "";
    const match = raw.replace(/```json?\s*/gi, "").replace(/```\s*/g, "").trim().match(/\{[\s\S]*\}/);
    if (!match) { console.warn(JSON.stringify({ tag: "autoParseFormat:parse-no-json", convId, head: raw.slice(0, 80) })); return; }
    parsed = JSON.parse(match[0]) as Record<string, unknown>;
  } catch (e) {
    // 2026-09-30: 黙って落ちていた（YUMA の確認で「エリアを西中島南方にも広げたい」がこの経路で書かれず、原因が見えなかった）→ 理由だけ残す
    console.warn(JSON.stringify({ tag: "autoParseFormat:parse-failed", convId, error: e instanceof Error ? e.message.slice(0, 200) : String(e).slice(0, 200) }));
    return;
  }

  // ── 家賃バリデーション（AIの単位誤りを自動修正）──────────────────
  for (const f of ["rent_min", "rent_max", "initial_cost_limit"]) {
    const v = parsed[f];
    if (typeof v === "number" && v > 0) {
      if (v <= 300) {
        // 万円単位で返ってきた（例: 11 → 110000）
        parsed[f] = v * 10000;
      } else if (v > 500000 && f !== "initial_cost_limit") {
        // 10倍誤り（例: 1100000 → 110000）
        parsed[f] = v / 10;
      }
    }
  }

  // 2026-09-29 竹内「設備系は設備のところ・NG は NG・その他はその他に1つ1つ」: 正式フォーマット・カジュアル更新とも、読み取った自由文を節ごとに振り分ける。
  //   フォームの「【その他ご要望】⇒…」の行は決定論で足す（監査で LLM が丸ごと落とした人がいた・重複は振り分けが除く）
  {
    const formOther = formOtherWants(text);
    const routed = routeConditionText({ preferences: strOrNull(parsed.preferences), ng_points: strOrNull(parsed.ng_points), other_requests: [strOrNull(parsed.other_requests), formOther].filter(Boolean).join("・") || null });
    for (const f of ["preferences", "ng_points", "other_requests"] as const) parsed[f] = routed[f];
  }

  // isFormalFormat は Step 1 の AI 分類結果を使用（丸数字カウントは廃止）

  // ── 保存フィールドを準備 ──────────────────────────────────────────
  // ベースフィールド（メタデータのみ。カジュアル更新でのマージ基準として使う）
  const baseFields: Record<string, unknown> = {
    format_received: true,
    raw_format_text: text,
    updated_at: new Date().toISOString(),
  };
  // 2026-12-02 作業員D（統括役の決め「なども」案A・FORM_AREA_RAW_KEEP 既定 off）: 埋まったフォームの⑤は元の言葉のまま desired_area に（app/lib/form-area-raw.ts）
  if (deterministicForm) keepFormAreaRaw(parsed, text);
  // 2026-12-05 作業員L 2代目（竹内さんの方針 12/05 昼「範囲を読み取って条件欄に入れる」・FORM_AREA_NOTE 既定 off）: 言い方のあるエリアは、
  //   （範囲は作業員D の areaSearchRange＝条件の段の読み＋書いてある駅・区の1つ・12/05）
  //   拡張が読む desired_area に条件の段が読んだ範囲（駅・区）を、意味（「京橋行きやすいエリア（乗り換え無しの電車15分）」）は desired_area_note に
  const areaNoteKept = deterministicForm && keepFormAreaNote(parsed, text, undefined, (ft) => areaRangeForWrite(analyzeSumoraFormForArea(ft).values.area));
  // 正式フォーマット用フィールド（全条件フィールド + additional_conditions リセット）
  // 新規顧客INSERT・売上番長通知にも使用する
  // 2026-09-27: 正式フォーマットでも「7畳以上」は面積の下限に（家賃の決まりはカジュアル更新だけ＝フォームの家賃欄はそのまま）
  if (parsed.floor_area_min == null) {
    const fa = floorAreaMinFromJo(text, typeof parsed.floor_plan === "string" ? parsed.floor_plan : null);
    if (fa) parsed.floor_area_min = fa.sqm;
  }
  // 2026-10-02 竹内さん「条件ヒアリングに入居人数を足す」: 入居人数は数が書いてある時だけ決定論で読む（⑨ご入居人数・「二人入居」「大人2 子ども1」・
  //   co-resident.occupantsFromText・scripts/audit-occupants.ts）。LLM の抽出には入れない（数を作らせない）。申込へのフォーマットの単独／同居ありに使う
  {
    const occ = occupantsFromText(parseText);
    if (occ) baseFields.occupants = occ.count;
  }
  const parsedFields: Record<string, unknown> = { ...baseFields };
  for (const f of ["move_in_time", "rent_min", "rent_max", "desired_area", "desired_area_note", "desired_area_note_fp", "walk_minutes", "commute_station", "commute_minutes", "floor_plan", "initial_cost_limit", "building_age", "floor_area_min", "preferences", "ng_points", "other_requests"]) {
    if (parsed[f] !== null && parsed[f] !== undefined) parsedFields[f] = parsed[f];
  }
  // 2026-12-11 作業員C（竹内さん 12/11・実物 38ca976f「大阪駅まで20分ぐらいで自転車で行ける距離」→ 通勤の欄に電車の20分）: 文の自転車・徒歩の起点と
  //   同じ駅の通勤の欄は電車として残さない（前の値も null で消す）。範囲は area-phrases の自転車の読み（desired_area）が受け持つ。止める: COMMUTE_MODE_GUARD=off
  {
    const cmg = guardCommuteMode(parsed, text);
    if (cmg.dropped) {
      parsedFields.commute_station = null; parsedFields.commute_minutes = null;
      console.log(JSON.stringify({ tag: "commute_mode_dropped", path: "format", mode: cmg.mode, station: cmg.station }));
    }
  }
  // 2026-12-05 作業員L 2代目（FORM_AREA_NOTE）: 範囲を書いた時だけ、拡張が先に使う area_mode を範囲に合わせる（駅の範囲は station・区だけは ward）
  if (areaNoteKept && (parsed.area_mode === "station" || parsed.area_mode === "ward")) parsedFields.area_mode = parsed.area_mode;
  // 正式フォーマット受信時は新着要望バナーに通知エントリを追加（スタッフへの物件検索通知）
  // ※ null クリアではなく "format" パターンエントリを書き込み → フロントがバナー表示
  if (isFormalFormat) {
    parsedFields.additional_conditions = `[${getJSTTimestamp()}|format] 正式条件フォーマット受信 → 物件を検索してください`;
    // 条件が新しくなるため拡張ツールの更新日制約をリセット（新条件で全件検索できるよう）
    Object.assign(parsedFields, RESET_ON_CONDITION_CHANGE); // 2026-11-10 ITANDI の手の指定（itandi_update_days）も戻す
  }

  // ── LINEプロフィールから名前を先に取得（名称未設定を防ぐ）────────
  let resolvedName = "名称未設定";
  if (account.token) {
    const profile = await fetchLineProfile(userId, account.token);
    if (profile?.displayName) resolvedName = profile.displayName;
  }

  // ── 会話レコードを取得（紐付け済み顧客IDを確認）──────────────────
  // 2026-09-30: 会話は line_user_id ではなくこの発言の会話（convId）で引く（同じ LINE の id の会話が複数ある時に別の会話の紐付けを読まない）
  const { data: conv } = await db
    .from("conversations")
    .select("customer_name, property_customer_id")
    .eq("id", convId)
    .maybeSingle();

  // プロフィールが取れなかった場合は会話の名前を使う
  if (resolvedName === "名称未設定" && conv?.customer_name && conv.customer_name !== "名称未設定") {
    resolvedName = conv.customer_name as string;
  }

  // ── 会話の名前もプロフィール名に更新 ─────────────────────────────
  if (resolvedName !== "名称未設定") {
    await db.from("conversations")
      .update({ customer_name: resolvedName })
      .eq("line_user_id", userId);
  }

  // ── property_customers を line_user_id で検索（カジュアル更新マージ用に条件フィールドも取得）──
  // 2026-09-30（YUMA の確認で発覚）: 会話が紐付いているお客様の行を先に使う。旧は line_user_id だけで引き、同じ LINE の id の行が
  //   2つ以上ある時（紐付け 231会話のうち 4会話＝YUMA と本物のお客様3人）に**紐付いていない古い行**へ条件を書いていた
  //   （YUMA の 9/27「難波あたりの1LDK・家賃10万まで」は画面の紐付け先 509cd061 ではなく古い行 ba838ac7 に入っていた）
  const PC_COND_COLS = "id, customer_name, desired_area, floor_plan, rent_min, rent_max, walk_minutes, commute_station, commute_minutes, move_in_time, building_age, floor_area_min, initial_cost_limit, preferences, ng_points, other_requests";
  const { data: existing } = conv?.property_customer_id
    ? await db.from("property_customers").select(PC_COND_COLS).eq("id", conv.property_customer_id as string).maybeSingle()
    : await db.from("property_customers").select(PC_COND_COLS).eq("line_user_id", userId).limit(1).maybeSingle();
  // 2026-12-08 作業員D（竹内さんの依頼 12/08・DESIRED_AREA_STATIONS_STORE 既定 off）: 言い方のエリア（通勤・乗り換えなし・分圏）は駅名の列挙で書く（元の言い方は other_requests の先頭・desired-area-stations.ts）
  { const ds = await storeDesiredAreaStationsFor(db, "format", parsedFields, (existing ?? null) as { other_requests?: unknown } | null, { conversationId: convId }); if (ds.changed) Object.assign(parsedFields, ds.updates); }

  let customerId: string;
  let isNewCustomer = false;

  // カジュアル更新時に additional_conditions へ追記するヘルパー
  // pattern を [MM/DD HH:MM|pattern] 形式で埋め込む（フロントのバッジ表示に使用）
  const appendAdditionalConditions = async (pcId: string, intent: ConditionIntent) => {
    const note = buildConditionNote(parsed);
    if (!note) return;
    const { data: cur } = await db.from("property_customers")
      .select("additional_conditions").eq("id", pcId).maybeSingle();
    const prev = (cur?.additional_conditions as string | null) ?? "";
    // auto エントリ（ブレイン自動反映済み）→ バナーに表示するが確認のみ・アクションボタンなし
    const newEntry = `[${getJSTTimestamp()}|auto] ${note}`;
    await db.from("property_customers")
      .update({ additional_conditions: prev ? `${prev}\n${newEntry}` : newEntry, updated_at: new Date().toISOString() })
      .eq("id", pcId);
  };

  // カジュアル更新用: インテント分類 → フィールドマージ
  const computeCasualUpdate = async (existingRec: Record<string, unknown> | null) => {
    const existingConds = (existingRec ?? {}) as ConditionFields;
    // 2026-09-27 家賃・広さの決まり（rent-raise.ts）: 「家賃を上げて」（漢字の「上げ」はこの経路に来る）＝登録の上限 +2万・
    //   下限は言った時だけ・「7畳以上」→ floor_area_min（未桜さん: 文字の希望だけ入り 25㎡ が残っていた）
    {
      const g = applyConditionGuards(text, existingConds, parsed, "p4");
      parsed = g.extracted;
      if (g.notes.length) console.log(JSON.stringify({ tag: "autoParseFormat:condition-guards", convId, notes: g.notes }));
    }
    // 2026-09-30 入口の関所: 新しく足す値のうち物件の話にだけある値・地名でない語（「4階のお部屋」）を落とす（今ある値は消さない）
    {
      const gg = gateExtractedConditions(parsed, turnAP, existingRec);
      if (gg.dropped.length) console.log(JSON.stringify({ tag: "autoParseFormat:source-gate", convId, dropped: gg.dropped }));
      parsed = gg.extracted;
    }
    let intentResult = classifyByKeywords(text, existingConds.desired_area as string | null);
    if (!intentResult) {
      intentResult = await classifyByAI(anthropic, text, existingConds.desired_area as string | null);
    }
    const mergedConds = mergeConditions(
      existingConds,
      parsed as unknown as ConditionFields,
      intentResult.intent,
      intentResult.excludeTargets,
    );
    // 2026-10-02 ⑫: 家賃の下限＞上限の行を作らない（今回言った側を残し、前の反対側を外す・rent-raise.withRentOrder）
    {
      const said: Record<string, unknown> = {};
      const p = parsed as Record<string, unknown>;
      if (p.rent_max != null) said.rent_max = p.rent_max;
      if (p.rent_min != null) said.rent_min = p.rent_min;
      const ro = withRentOrder(existingConds as { rent_max?: number | null; rent_min?: number | null }, said);
      if (ro.note) { Object.assign(mergedConds as Record<string, unknown>, ro.updates); console.log(JSON.stringify({ tag: "autoParseFormat:rent-order", convId, note: ro.note })); }
    }
    // 2026-12-08 作業員D（竹内さんの依頼 12/08・DESIRED_AREA_STATIONS_STORE 既定 off）: 言い方のエリア（通勤・乗り換えなし・分圏）は駅名の列挙で書く（元の言い方は other_requests の先頭・desired-area-stations.ts）
    { const ds = await storeDesiredAreaStationsFor(db, "format_casual", mergedConds as unknown as Record<string, unknown>, existingConds as { other_requests?: unknown }, { conversationId: convId }); if (ds.changed) Object.assign(mergedConds as unknown as Record<string, unknown>, ds.updates); }
    return { mergedConds, intent: intentResult.intent };
  };

  // 2026-09-27 カジュアル更新（正式フォームでない言い直し）で「今回だけ」の語があれば登録の条件を書かない（condition-change-scope.ts）
  //   2026-09-30: 登録の条件（existing）を渡す＝弱い語（一旦・とりあえず）は条件がある人の時だけ止める（初めての条件の文は書く）
  const casualScope = isFormalFormat ? { ok: true, evidence: null } : preBrainMayWriteRegistered(text, (existing ?? null) as Record<string, unknown> | null);
  if (existing?.id) {
    customerId = existing.id as string;
    if (isFormalFormat) {
      // 2026-12-09 作業員C（統括役の頼み・PREF_MAP_ARBITER_PATHS 既定 off＝そのまま）: こだわりの地図の関所に通す（pref-map-arbiter-paths.ts）
      const formalFields = await gatePrefMapPath(db, { customerId, writer: "format", messageId: sourceMsgId, current: existing as Record<string, unknown>, conds: parsedFields, convId });
      // 正式フォーマット → 全フィールド上書き（additional_conditions もリセット）
      await db.from("property_customers")
        .update({ ...formalFields, customer_name: resolvedName })
        .eq("id", customerId);
      // 2026-09-30: 正式フォーマットの上書きも履歴に残す（根拠の発言＝この条件の一覧。旧は残していなかった＝希望エリアの語の根拠を辿れない）
      void recordConditionHistory(db, customerId, existing as Record<string, unknown>, formalFields, conditionSourceTag("format", sourceMsgId))
        .catch((e) => console.warn("[condition-history] autoParseFormat formal:", e));
      // エリア条件が含まれている場合は area_mode を即時推定・更新
      if (formalFields.desired_area) {
        const _area = formalFields.desired_area as string;
        const _cid = customerId;
        after(async () => {
          const mode = await inferAreaMode(db, _area);
          if (mode !== 'auto') {
            await db.from("property_customers").update({ area_mode: mode }).eq("id", _cid);
            console.log(`[inferAreaMode] Path-A: ${_area} → ${mode}`);
          }
        });
      }
    } else if (!casualScope.ok) {
      // 2026-09-27 お客様が「今回だけ」と言った言い直しは登録の条件を書かない（condition-change-scope.ts・その回だけの上書きはブレインの後）
      console.log(JSON.stringify({ tag: "autoParseFormat:skip-temporary-scope", convId, evidence: casualScope.evidence }));
    } else {
      // カジュアル更新 → インテント分類 → スマートマージ（「追加」「除外」「変更」を正しく処理）
      const { mergedConds: mergedRaw, intent } = await computeCasualUpdate(existing as Record<string, unknown>);
      const mergedConds = await gatePrefMapPath(db, { customerId, writer: "format", messageId: sourceMsgId, current: existing as Record<string, unknown>, conds: mergedRaw as unknown as Record<string, unknown>, convId }); // 2026-12-09 作業員C（PREF_MAP_ARBITER_PATHS 既定 off）
      await db.from("property_customers")
        .update({ ...baseFields, ...mergedConds, customer_name: resolvedName, ...RESET_ON_CONDITION_CHANGE })
        .eq("id", customerId);
      // 2026-09-27: カジュアル更新も条件の履歴に残す（旧は残していなかった＝未桜さんの 9/27 の言い直しが履歴に無い）
      void recordConditionHistory(db, customerId, existing as Record<string, unknown>, mergedConds as Record<string, unknown>, conditionSourceTag("format", sourceMsgId))
        .catch((e) => console.warn("[condition-history] autoParseFormat:", e));
      await appendAdditionalConditions(customerId, intent);
    }
  } else if (conv?.property_customer_id) {
    // 会話がすでに売上サポ顧客と紐付け済み
    const linkedId = conv.property_customer_id as string;
    customerId = linkedId;
    if (isFormalFormat) {
      // 2026-12-09 作業員C（PREF_MAP_ARBITER_PATHS 既定 off）: 紐付け済みの正式フォームも関所に通す（今の値は読まない＝地図の決まり 2 と根拠の言葉だけで決まる）
      const formalFields = await gatePrefMapPath(db, { customerId, writer: "format", messageId: sourceMsgId, current: null, conds: parsedFields, convId });
      await db.from("property_customers")
        .update({ ...formalFields, line_user_id: userId, customer_name: resolvedName })
        .eq("id", customerId);
    } else if (!casualScope.ok) {
      console.log(JSON.stringify({ tag: "autoParseFormat:skip-temporary-scope", convId, evidence: casualScope.evidence }));
    } else {
      // カジュアル更新 → 既存条件フィールドを取得してマージ
      const { data: linkedConds } = await db.from("property_customers")
        .select("desired_area, floor_plan, rent_min, rent_max, walk_minutes, commute_station, commute_minutes, move_in_time, building_age, floor_area_min, initial_cost_limit, preferences, ng_points, other_requests")
        .eq("id", linkedId)
        .maybeSingle();
      const { mergedConds: mergedRaw, intent } = await computeCasualUpdate(linkedConds as Record<string, unknown> | null);
      const mergedConds = await gatePrefMapPath(db, { customerId, writer: "format", messageId: sourceMsgId, current: (linkedConds ?? null) as Record<string, unknown> | null, conds: mergedRaw as unknown as Record<string, unknown>, convId }); // 2026-12-09 作業員C（PREF_MAP_ARBITER_PATHS 既定 off）
      await db.from("property_customers")
        .update({ ...baseFields, ...mergedConds, line_user_id: userId, customer_name: resolvedName, ...RESET_ON_CONDITION_CHANGE })
        .eq("id", customerId);
      void recordConditionHistory(db, customerId, linkedConds as Record<string, unknown> | null, mergedConds as Record<string, unknown>, conditionSourceTag("format", sourceMsgId))
        .catch((e) => console.warn("[condition-history] autoParseFormat:", e));
      await appendAdditionalConditions(customerId, intent);
    }
  } else {
    // 未登録 → 新規登録（race condition対策: 再チェック後INSERT）
    const { data: recheck } = await db
      .from("property_customers")
      .select("id")
      .eq("line_user_id", userId)
      .maybeSingle();

    if (recheck?.id) {
      await db.from("property_customers")
        .update({ ...parsedFields, customer_name: resolvedName })
        .eq("id", recheck.id);
      customerId = recheck.id as string;
    } else {
      const { data: newCustomer } = await db
        .from("property_customers")
        .insert({ customer_name: resolvedName, line_user_id: userId, status: "new_inquiry", ...parsedFields })
        .select("id")
        .maybeSingle();
      if (!newCustomer?.id) return;
      customerId = newCustomer.id as string;
      isNewCustomer = true;
    }
  }

  // ── conversations.property_customer_id を自動セット ───────────────
  await db
    .from("conversations")
    .update({ property_customer_id: customerId })
    .eq("line_user_id", userId)
    .is("property_customer_id", null);

  // 売上番長グループに通知（新規のみ）
  // 2026-09-27: お客様役（テスト・YUMA）の番では売上番長グループに出さない（customer-sim-guard）
  if (isNewCustomer && !(await isSimulatedCustomerTurn(convId))) {
    notifyFormatReceived(db, resolvedName, parsedFields).catch((e) => console.warn("[line-webhook] notifyFormatReceived:", e));
  }
}

// フリーテキスト条件（preferences / ng_points / other_requests）のマージ保存用ヘルパー。
// 既存値を上書きせず「・」区切りで重複排除しつつ結合する。
function mergeFreeText(existing: string | null | undefined, extracted: string | null | undefined): string | null {
  if (!extracted?.trim()) return existing ?? null;
  if (!existing?.trim()) return extracted;
  const existingItems = existing.split(/[・\n,]/).map(s => s.trim()).filter(Boolean);
  const newItems = extracted.split(/[・\n,]/).map(s => s.trim()).filter(Boolean);
  const merged = [...new Set([...existingItems, ...newItems])];
  return merged.join("・");
}

// ── P4: カジュアル返信から物件希望条件を自動抽出 ────────────────────────────
// isFormatMessage() が false のメッセージ（真のカジュアル返信）が対象。
// スタッフの直近メッセージが条件ヒアリング文脈のとき Haiku で条件を抽出し
// property_customers を部分 UPDATE する（NULL フィールドは更新しない）。
async function extractConditionsFromCasualReply(
  db: ReturnType<typeof getDb>,
  convId: string,
  fullCustomerText: string,
  sourceMsgId: string | null = null,
): Promise<void> {
  // 顧客テキスト側の最低限フィルタ（完全に無関係なメッセージを除外してAPI節約）
  if (/^https?:\/\/\S+$/.test(fullCustomerText.trim())) return; // URLのみは対象外
  if (isPropertySiteUrl(fullCustomerText)) return; // 物件サイトURL含む → 物件シェアであり条件更新ではない
  if (fullCustomerText.length < 3) return;
  // 2026-09-30 竹内（黒明様の事例）: 入口の見分け。物件の問い合わせ（「4階のお部屋は11月初旬で…11階の方を抑えつつ」）・書類・物件のスクショは
  //   条件の欄に書かない（物件確認はお客様の依頼として別の流れ＝ブレイン・property-check-task が見る）。同居の文は条件の節だけを読む。
  //   以降の決定論の拾い・Haiku の分類・読み取りはすべて条件の部分（customerText）だけに当てる
  const turn: ConditionTurn = classifyConditionTurn(fullCustomerText);
  if (!turn.conditionText) {
    console.log(JSON.stringify({ tag: "P4:skip-property-inquiry", convId, kind: turn.kind, dropped: turn.dropped.map((d) => d.reason).slice(0, 4) }));
    return;
  }
  const customerText = turn.conditionText;

  // スタッフの直近3件を取得（1件だけだと「ご希望は？」の後に別メッセージが来たとき文脈を失う）
  const { data: recentStaffMsgs } = await db
    .from("messages")
    .select("text")
    .eq("conversation_id", convId)
    .eq("sender", "staff")
    .not("text", "is", null)
    .order("created_at", { ascending: false })
    .limit(3);

  const staffTexts = (recentStaffMsgs ?? []).map((m) => (m.text as string).slice(0, 200));
  if (staffTexts.length === 0) return;
  // 2026-09-30: 聞き取り中かの判定に、特定のお部屋の文（「1104号室家賃67,500円のお部屋の方でお間違いないでしょうか」・🌟の物件の文・御見積書）は数えない。
  //   黒明様の回は P4 の入口がこの文の「家賃」だけで開いた（お客様の文は条件の語に当たっていなかった）
  const combinedStaffText = staffTexts.filter((t) => !/🌟|号室|【[^】]{2,40}】|御見積書|」\s*駅?\s*徒歩/.test(t)).join(" ");

  // スタッフメッセージ群が条件ヒアリング文脈かを確認
  const hasStrongCondSignal = /ご希望|希望エリア|希望間取り|希望家賃|ご予算|入居時期|初期費用|こだわり|徒歩.*何分|何分.*徒歩|築年数|通勤|電車.*駅|.*駅まで.*分/.test(combinedStaffText);
  const hasMedCondSignal = /エリア|間取り|家賃|予算|入居/.test(combinedStaffText);
  const isViewingContext = /内覧|集合場所|ご案内.*場所|案内.*場所/.test(combinedStaffText);
  const isConditionContext = (hasStrongCondSignal || hasMedCondSignal) && !isViewingContext;
  // 顧客メッセージ自体に条件語彙が含まれる場合もOR発火（内覧調整中等に漏れる条件を拾う）
  // 2026-09-27: 「もう少し家賃あげて」（語の一覧に当たらない）・「7畳以上」も決定論で拾う
  // 2026-09-29 「初期費用10万以下で探して欲しい」も決定論で拾う（監査で列が空の人が9人・値引きの相談の文は除く＝customer-wants.initialCostLimitFromText）
  // 2026-09-30 YUMA「これからは駅10分以内でお願いします」: 語の一覧（駅…徒歩）に当たらず、スタッフの直前の文も聞き取りでなかったので P4 が始まらず、
  //   ブレインが「条件そのものを変える」と決めても登録の徒歩が変わらなかった → 「駅 N 分以内／徒歩 N 分以内」も決定論で拾う（walk-minutes-text.ts）
  const walkDet = walkMinutesInText(customerText || "");
  // 2026-10-06 ⑫ 竹内さん（質問4「入居時期いれる」）: 入居時期の言い直し（「入居時期が12月中旬になりそうです」）も決定論で拾う（condition-reading.moveInStatementOf・物件1件の入居可能日の質問は読まない）
  const moveInDet = moveInStatementOf(customerText || "");
  const deterministicCondHit = !!detectRentRaiseRequest(customerText || "") || roomJoMinInText(customerText || "") !== null || initialCostLimitFromText(customerText) !== null || walkDet !== null || moveInDet !== null;
  const customerMentionsCondition = CUSTOMER_CONDITION_VOCAB_RE.test(customerText || "") || deterministicCondHit;
  if (!isConditionContext && !customerMentionsCondition) return;
  // 2026-09-27 竹内「一時調整か、そもそもの条件の切り替えか」（condition-change-scope.ts）: お客様が「今回だけ・ついでに・参考に・〜にした場合の物件も」と
  //   言った時は登録の条件を書かない（ブレインより先に走るので文の語だけで決める）。その回だけの上書きはブレインの後に brain-core が AIX の検索に載せる
  {
    const sc = preBrainMayWriteRegistered(customerText);
    if (!sc.ok) { console.log(JSON.stringify({ tag: "P4:skip-temporary-scope", convId, evidence: sc.evidence })); return; }
  }

  // Haiku で「本当に条件メッセージか」を分類（フォーマット知識＋文脈利用）
  const anthropicP4 = new Anthropic({
    apiKey: process.env.ANTHROPIC_API_KEY,
    timeout: 15_000,
    maxRetries: 1,
    defaultHeaders: { "anthropic-beta": "prompt-caching-2024-07-31", ...sumoraLlmMarks("p4_condition_parse") },
  });
  const recentContext = staffTexts.reverse().map((t) => ({ sender: "staff" as const, text: t }));
  const p4Class = await classifyConditionMessage(anthropicP4, customerText, recentContext);
  // 影（Jev）: Haiku と同じ入力で聞いて並べるだけ。判断は下の Haiku の答えのまま
  shadowConditionClassify(convId, customerText, recentContext, { type: shadowType(p4Class.type), confidence: p4Class.confidence, source: "haiku" });
  // 物件の問い合わせと読んだ時は決定論の拾い（家賃を上げて等）があっても書かない（「この物件の家賃7万以内になりますか」の家賃を上限にしない）
  if (p4Class.type === "property_inquiry" && (p4Class.confidence >= 0.6 || !deterministicCondHit)) {
    console.log(JSON.stringify({ tag: "P4:skip-haiku-property-inquiry", convId, confidence: p4Class.confidence }));
    return;
  }
  if ((p4Class.type === "not_condition" || p4Class.confidence < 0.6) && !deterministicCondHit) {
    console.log(`[P4] skip: type=${p4Class.type} confidence=${p4Class.confidence}`);
    return;
  }

  // conversations から property_customer_id を取得
  const { data: conv } = await db
    .from("conversations")
    .select("property_customer_id")
    .eq("id", convId)
    .maybeSingle();
  const pcId = conv?.property_customer_id as string | null;
  if (!pcId) return; // 紐付けなし → スキップ

  let extracted: Record<string, unknown>;
  try {
    const staffContext = staffTexts.slice().reverse().map((t, i) => `[スタッフ発言${i + 1}] ${t}`).join("\n");
    const res = await anthropicP4.messages.create({
      model: "claude-haiku-4-5-20251001",
      max_tokens: 400,
      system: "あなたは不動産営業アシスタントです。JSONのみで回答してください。",
      messages: [{
        role: "user",
        content: `お客さんの返信から物件希望条件を抽出してください。

【スタッフの直近メッセージ（文脈）】
${staffContext}

【今回のお客さんの返信】
${customerText.slice(0, 600)}

【金額の文脈判断ルール（最重要）】
お客さんが「〇万円以内でお願いします」のように金額のみ言った場合、スタッフの質問から何の金額か判断すること:
● スタッフが「家賃」「賃料」「月々」「毎月」について聞いていた → rent_max
● スタッフが「初期費用」「初期コスト」「敷金」「礼金」「引越し」について聞いていた → initial_cost_limit
● 文脈不明な場合は金額の大きさで推測:
  - 〜19万円 → 家賃（rent_max）の可能性が高い
  - 20万円以上 → 初期費用（initial_cost_limit）の可能性が高い

【徒歩 vs 通勤の区別（重要）】
「最寄り駅まで徒歩○分」「駅から歩いて○分」など歩行時間 → walk_minutes（整数）
「○○駅まで電車で○分」「○○まで○分以内で行きたい」など通勤先への電車時間 → commute_station + commute_minutes
例: 「なんばまで電車30分以内で行けるところ」→ commute_station: "難波駅", commute_minutes: 30

【エリアと駅名の扱い】
エリア名（梅田周辺等）と駅名（梅田駅・塚本駅等）が両方ある場合、両方まとめて desired_area に入れる。

【こだわり・NG条件の優先度タグ（preferences / ng_points）】
絶対に譲れない条件には[必須]、あれば嬉しい条件には[希望]タグを付けること。
例: 風呂トイレ別[必須]・オートロック[希望]。顧客の言い方（「絶対」「〜じゃないと無理」→[必須]、「できれば」「あったら嬉しい」→[希望]）から判定。判断できない場合はタグなし。

【ゆるめる・外す（最重要・逆に読まない）】
「〇〇じゃなくてもいい」「〇〇でなくても大丈夫」「〇〇にこだわらない」は条件をゆるめる（外す）意味。ng_points にも preferences にも入れない（例:「ペット可じゃなくてもいい」→ ペット可を外す。「ペット可NG」と書かない）。

【家賃の込み】
「共益費込み10万」「管理費込みで8万以内」は rent_max にその額を入れ、other_requests に「家賃上限は共益費込み」（管理費なら「家賃上限は管理費込み」）を入れる。

読み取れた条件のみ以下の形式で返してください（不明な項目は省略してください）。
※お客さんの返信に明示された条件のみ。スタッフのメッセージに含まれる数字・条件は絶対に抽出しないこと。
金額はすべて円単位の整数（「8万」→80000、「8万円」→80000）。
{
  "desired_area": "希望エリア・駅名",
  "floor_plan": "間取り（例: 1LDK）",
  "rent_max": 最高家賃（円・整数）,
  "rent_min": 最低家賃（円・整数）,
  "walk_minutes": 最寄り駅まで徒歩分数（整数）,
  "commute_station": "通勤先駅名（例: 難波駅）",
  "commute_minutes": 通勤先まで電車での所要分数（整数）,
  "move_in_time": "入居時期（例: 9月、来月）",
  "building_age": 築年数上限（整数）,
  "initial_cost_limit": 初期費用上限（円・整数）,
  "preferences": "こだわり条件（例: オートロック[希望]・独立洗面・ペット可[必須]）",
  "ng_points": "NG条件（例: 1階NG[必須]・木造NG[希望]）",
  "other_requests": "その他要望"
}`,
      }],
    });

    const rawText = res.content?.find((b): b is typeof b & { text: string } => b.type === "text")?.text ?? "";
    const m = rawText.replace(/```json?\s*/gi, "").replace(/```\s*/g, "").trim().match(/\{[\s\S]*\}/);
    extracted = m ? JSON.parse(m[0]) as Record<string, unknown> : {};
  } catch {
    extracted = {}; // Haiku 失敗
  }
  // 決定論で拾える物（家賃を上げて・N帖以上）が無ければ、読めなかった時は今まで通り何もしない
  if (Object.keys(extracted).length === 0 && !deterministicCondHit) return;

  // 家賃バリデーション（autoParseFormat と同ロジック）
  for (const f of ["rent_min", "rent_max", "initial_cost_limit"]) {
    const v = extracted[f];
    if (typeof v === "number" && v > 0) {
      if (v <= 300) extracted[f] = v * 10000;
      else if (v > 500000 && f !== "initial_cost_limit") extracted[f] = v / 10;
    }
  }

  // C1: 非 null・非空 フィールドのみ UPDATE 対象にする
  const CONDITION_FIELDS = [
    "desired_area", "floor_plan", "rent_max", "rent_min", "floor_area_min",
    "walk_minutes", "commute_station", "commute_minutes",
    "move_in_time", "building_age", "initial_cost_limit",
    "preferences", "ng_points", "other_requests",
  ];

  // 型検証: 数値カラムに文字列が入るとUPDATE全体が失敗するため number 以外は破棄
  const NUMERIC_FIELDS = new Set(["rent_max", "rent_min", "floor_area_min", "walk_minutes", "commute_minutes", "building_age", "initial_cost_limit"]);
  for (const f of NUMERIC_FIELDS) {
    if (extracted[f] !== undefined && typeof extracted[f] !== "number") delete extracted[f];
  }

  // 2026-12-11 作業員C（COMMUTE_MODE_GUARD・既定 on）: 発言の自転車・徒歩の起点と同じ駅は、通勤の欄（電車の分）に書かない
  {
    const cmg = guardCommuteMode(extracted, customerText);
    if (cmg.dropped) {
      delete extracted.commute_station; delete extracted.commute_minutes;
      console.log(JSON.stringify({ tag: "commute_mode_dropped", path: "chat", mode: cmg.mode, station: cmg.station }));
    }
  }
  // after() C（resolve-area正規化）と競合するため、エリア指定メッセージでは desired_area を書かない
  if (isAreaSpecificationMessage(fullCustomerText)) delete extracted.desired_area;

  // 2026-09-29 要望の項目化の監査: LLM が初期費用上限を返さなかった時だけ、発言の「初期費用○万以内／以下／くらい」で埋める（決定論）
  if (typeof extracted.initial_cost_limit !== "number") {
    const icl = initialCostLimitFromText(customerText);
    if (icl != null) extracted.initial_cost_limit = icl;
  }

  // 2026-09-30 徒歩: LLM が返さなかった時だけ、発言の「駅 N 分以内／徒歩 N 分以内」で埋める（決定論・通勤の「〇〇駅まで N 分」は読まない）
  if (typeof extracted.walk_minutes !== "number" && walkDet !== null) extracted.walk_minutes = walkDet;
  // 入居時期はお客様の言った言い方のまま（LLM の言い換え・物件の入居可能日より、本人の希望の文を正にする）
  if (moveInDet) extracted.move_in_time = moveInDet;
  // 2026-12-08 作業員C（統括役②・condition-reading.viewingTimeAsMoveIn）: LLM が内覧の日時（「21日16時希望」）を入居時期として返した物は欄に書かない（MOVE_IN_VIEWING_TIME_GUARD・段・既定 off・印 move_in_viewing_time_dropped）
  else if (viewingTimeAsMoveIn(extracted.move_in_time) && await (async () => { try { const ss = await import("@/app/lib/switch-stage"); return ss.runWithSwitchStage(await ss.loadSwitchStageCtx(convId), () => ss.stagedOn("MOVE_IN_VIEWING_TIME_GUARD", process.env, ss.STAGE_OFF)); } catch { return false; } })()) {
    console.log(JSON.stringify({ tag: "move_in_viewing_time_dropped", convId: String(convId).slice(0, 8), value: String(extracted.move_in_time).slice(0, 20) }));
    delete extracted.move_in_time;
  }

  // 2026-09-29 竹内「設備系は設備のところにまとめる・NG は NG・その他はその他に1つ1つ」: 読み取った自由文を節ごとに振り分ける（決定論・customer-wants）
  {
    const routed = routeConditionText({ preferences: strOrNull(extracted.preferences), ng_points: strOrNull(extracted.ng_points), other_requests: strOrNull(extracted.other_requests) });
    for (const f of ["preferences", "ng_points", "other_requests"] as const) { if (routed[f]) extracted[f] = routed[f]; else delete extracted[f]; }
  }

  const { data: existingPc } = await db
    .from("property_customers")
    .select(["desired_area", "floor_plan", "rent_max", "rent_min", "floor_area_min", "walk_minutes", "commute_station", "commute_minutes", "move_in_time", "building_age", "initial_cost_limit", "preferences", "ng_points", "other_requests"].join(","))
    .eq("id", pcId)
    .maybeSingle();

  const existingPcRec = existingPc as unknown as Record<string, unknown> | null;
  // 2026-09-30 入口の関所（condition-source-gate）: 新しく足す値のうち、地名でない語（「4階のお部屋」）・条件の部分に根拠が無い語・
  //   物件の話の中にだけある値（「11月初旬」）・物件の話や依頼だけの節（「11階の方を抑えつつ」「新着でご連絡」）を落とす。今ある値は消さない
  {
    const gg = gateExtractedConditions(extracted, turn, existingPcRec);
    if (gg.dropped.length) console.log(JSON.stringify({ tag: "P4:source-gate", convId, dropped: gg.dropped }));
    extracted = gg.extracted;
  }
  // 2026-10-15 軸の直し（condition-polarity.ts）: ゆるめる（「ペット可じゃなくてもいい」）を NG・こだわりにしない＋今の登録からも外す／家賃の「共益費込み」の印を残す（CONDITION_POLARITY=off で前の形）
  let relaxPatch: { preferences?: string | null; ng_points?: string | null } = {};
  {
    const pol = applyConditionPolarity(customerText, extracted, existingPcRec as { preferences?: string | null; ng_points?: string | null } | null);
    extracted = pol.extracted;
    if (pol.preferencesAfterRelax !== undefined) relaxPatch.preferences = pol.preferencesAfterRelax;
    if (pol.ngAfterRelax !== undefined) relaxPatch.ng_points = pol.ngAfterRelax;
    if (pol.relaxed.length || pol.feeIncluded) console.log(JSON.stringify({ tag: "P4:condition-polarity", convId, relaxed: pol.relaxed, fee: pol.feeIncluded }));
  }
  // 2026-09-27 家賃・広さの決まり（rent-raise.ts）: 「家賃を上げて」＝登録の上限 +2万（金額を言えばその金額）・
  //   下限はお客様が言った時だけ（野口さん: スタッフの文「合計88,000円」を下限と読んだ）・「N帖以上」→ floor_area_min。
  //   相対の上げはここ（P4）だけが行う（ブレインの橋・条件ブレインは follow で家賃に触らない＝二重に上げない）
  {
    const g = applyConditionGuards(customerText, existingPcRec as { rent_max?: number | null; rent_min?: number | null; floor_area_min?: number | null } | null, extracted, "p4");
    extracted = g.extracted;
    if (g.notes.length) console.log(JSON.stringify({ tag: "P4:condition-guards", convId, notes: g.notes }));
  }

  // 2026-12-05 作業員A（P4_AREA_OWN_WORDS 既定 off・竹内さん 12/05 最優先）: 抜き出した希望エリアの地名がお客様のこの発言の字に無い（前のスタッフの物件の文の地名を読んだ）時は希望エリアを書き換えない（off の間はログだけ）
  if (extracted.desired_area) {
    const aow = await import("@/app/lib/area-own-words");
    const v = aow.areaInOwnWords(extracted.desired_area as string, customerText, (existingPcRec?.desired_area ?? null) as string | null);
    if (!v.ok) {
      const on = await aow.p4AreaOwnWordsOnFor(convId);
      console.log(JSON.stringify({ tag: "P4:area-own-words", convId, on, cores: v.cores.length }));
      if (on) delete (extracted as Record<string, unknown>).desired_area;
    }
  }
  // desired_area: インテント分類してマージ（「〜区もお願い」等の追加要求で既存エリアを上書きしない）
  if (extracted.desired_area && existingPcRec?.desired_area) {
    const existingArea = (existingPcRec.desired_area ?? "") as string;
    const intentRes = classifyByKeywords(customerText, existingArea)
      ?? await classifyByAI(anthropicP4, customerText, existingArea);
    if (intentRes.intent === "ADD") {
      const newAreas = (extracted.desired_area as string)
        .split(/[・、,]+/)
        .map((s: string) => s.trim())
        .filter((a: string) => a && !existingArea.includes(a));
      extracted.desired_area = newAreas.length
        ? `${existingArea}・${newAreas.join("・")}`
        : existingArea;
    }
  }

  const FIELD_LABELS: Record<string, string> = {
    desired_area: "エリア", floor_plan: "間取り", rent_max: "家賃上限", rent_min: "家賃下限", floor_area_min: "広さ(㎡以上)",
    walk_minutes: "徒歩分数", commute_station: "通勤先駅", commute_minutes: "通勤時間",
    move_in_time: "入居時期", building_age: "築年数",
    initial_cost_limit: "初期費用上限", preferences: "こだわり", ng_points: "NG条件", other_requests: "その他",
  };

  // フリーテキスト3カラムは上書きではなくマージ保存（「ペット可・2階以上」→新抽出「オートロック」で消える問題の防止）
  const FREE_TEXT_FIELDS = new Set(["preferences", "ng_points", "other_requests"]);

  const updates: Record<string, unknown> = {};
  const changedFields: Record<string, unknown> = {}; // 実際に値が変わるフィールド（バナー表示用）
  for (const f of CONDITION_FIELDS) {
    const v = extracted[f];
    if (v === null || v === undefined || v === "") continue;
    // ゆるめた語を外した後の今の登録（relaxPatch）を土台にする
    const existingVal = f in relaxPatch ? relaxPatch[f as "preferences" | "ng_points"] : (existingPc as Record<string, unknown> | null)?.[f];
    if (FREE_TEXT_FIELDS.has(f)) {
      const merged = mergeFreeText(existingVal as string | null | undefined, typeof v === "string" ? v : String(v));
      if (merged === null) continue;
      updates[f] = merged;
      // マージ結果が既存値と変わる場合のみバナー対象（新規項目の追加があったケース）
      if (existingVal !== merged) changedFields[f] = merged;
      continue;
    }
    updates[f] = v;
    // 値が変わる場合のみ changedFields に追加（同じ値の上書きはバナー不要）
    if (existingVal !== v) changedFields[f] = v;
  }

  // ゆるめて今の登録から外した欄（新しく足す値が無い時も書く）
  for (const [f, v] of Object.entries(relaxPatch)) {
    if (updates[f] === undefined) { updates[f] = v ?? null; changedFields[f] = v ?? null; }
  }
  if (Object.keys(updates).length === 0) return; // 抽出条件なし → スキップ
  // 2026-10-02 ⑫: 家賃の下限＞上限の行を作らない（rent-raise.withRentOrder・1191b1eb の 50,000＞20,000）
  {
    const ro = withRentOrder(existingPcRec as { rent_max?: number | null; rent_min?: number | null } | null, updates);
    if (ro.note) { Object.assign(updates, ro.updates); console.log(JSON.stringify({ tag: "P4:rent-order", convId, note: ro.note })); }
  }
  // 2026-12-09 作業員C（統括役の頼み・PREF_MAP_ARBITER_PATHS 既定 off＝そのまま）: こだわりの地図の関所に通す。止めた欄は書かず、帯にも出さない（pref-map-arbiter-paths.ts）
  {
    const kept = await gatePrefMapPath(db, { customerId: pcId, writer: "p4", messageId: sourceMsgId, current: existingPcRec, conds: updates, convId });
    for (const k of Object.keys(updates)) if (!(k in kept)) { delete updates[k]; delete changedFields[k]; }
    if (Object.keys(updates).length === 0) return;
  }

  // 2026-12-08 作業員D（竹内さんの依頼 12/08・DESIRED_AREA_STATIONS_STORE 既定 off）: 言い方のエリア（通勤・乗り換えなし・分圏）は駅名の列挙で書く（元の言い方は other_requests の先頭・desired-area-stations.ts）
  { const ds = await storeDesiredAreaStationsFor(db, "p4", updates, existingPcRec as { other_requests?: unknown } | null, { conversationId: convId }); if (ds.changed) { Object.assign(updates, ds.updates); if (ds.kind !== "town_pending") { changedFields.desired_area = ds.to; changedFields.other_requests = ds.updates.other_requests; } } }
  const { error: updateErr } = await db
    .from("property_customers")
    .update({ ...updates, updated_at: new Date().toISOString(), ...RESET_ON_CONDITION_CHANGE })
    .eq("id", pcId);

  if (updateErr) {
    console.warn("[line-webhook] P4 property_customers update failed:", updateErr.message);
  } else {
    // desired_area が更新された場合は area_mode を即時推定・上書き
    if (updates.desired_area) {
      const mode = await inferAreaMode(db, updates.desired_area as string);
      if (mode !== 'auto') {
        await db.from("property_customers").update({ area_mode: mode }).eq("id", pcId);
        console.log(`[inferAreaMode] Path-B: ${updates.desired_area} → ${mode}`);
      }
    }
    console.log(`[line-webhook] P4 条件抽出: conv=${convId} fields=${Object.keys(updates).join(",")}`);
    void recordConditionHistory(db, pcId, existingPc as Record<string, unknown> | null, updates, conditionSourceTag("p4", sourceMsgId))
      .catch((e) => console.warn("[condition-history] P4:", e));

    // 変更があった場合のみ新着要望バナーにPENDINGエントリを追加（スタッフへの物件再検索通知）
    if (Object.keys(changedFields).length > 0) {
      const noteText = Object.entries(changedFields)
        .map(([k, v]) => `${FIELD_LABELS[k] ?? k}: ${v}`)
        .join("、");
      const pendingEntry = `[${getJSTTimestamp()}|auto] ${noteText}`;
      const { data: cur } = await db.from("property_customers")
        .select("additional_conditions").eq("id", pcId).maybeSingle();
      const prev = (cur?.additional_conditions as string | null) ?? "";
      await db.from("property_customers")
        .update({ additional_conditions: prev ? `${prev}\n${pendingEntry}` : pendingEntry })
        .eq("id", pcId);
    }
  }
}

async function notifyFormatReceived(
  db: ReturnType<typeof getDb>,
  customerName: string,
  conditions: Record<string, unknown>,
) {
  const { data } = await db
    .from("hanbancyo_settings")
    .select("value")
    .eq("key", "group_id")
    .maybeSingle();
  const groupId = data?.value as string | undefined;
  const token = process.env.LINE_HANBANCYO_CHANNEL_ACCESS_TOKEN;
  if (!groupId || !token) {
    console.warn("[notify] group_id or token missing — skip notification");
    return;
  }

  // 条件テキストを整形
  const lines: string[] = [];
  if (conditions.desired_area)    lines.push(`📍 エリア: ${conditions.desired_area}`);
  if (conditions.rent_max) {
    const man = manYen(conditions.rent_max as number);
    const min = conditions.rent_min ? `${manYen(conditions.rent_min as number)}万〜` : "〜";
    lines.push(`💰 家賃: ${min}${man}万円`);
  }
  if (conditions.floor_plan)      lines.push(`🏠 間取り: ${conditions.floor_plan}`);
  if (conditions.move_in_time)    lines.push(`📅 入居: ${conditions.move_in_time}`);
  if (conditions.walk_minutes)    lines.push(`🚶 徒歩: ${conditions.walk_minutes}分以内`);
  if (conditions.building_age)    lines.push(`🏗️ 築年数: ${conditions.building_age}年以内`);
  if (conditions.initial_cost_limit) {
    lines.push(`💴 初期費用: ${manYen(conditions.initial_cost_limit as number)}万以内`);
  }
  if (conditions.other_requests)  lines.push(`📝 その他: ${conditions.other_requests}`);

  const condText = lines.length > 0
    ? "\n" + lines.join("\n")
    : "\n（条件詳細はAIXツールで確認）";

  // 2026-09-25 竹内「売上サポの名前は AIXツールに変更」（売上番長グループ＝スタッフ向けの通知）
  const text = `📋 新規条件が届きました！\n\n👤 ${customerName}様${condText}\n\nAIXツールで確認して物件を探しましょう！`;

  const res = await fetch("https://api.line.me/v2/bot/message/push", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ to: groupId, messages: [{ type: "text", text }] }),
    signal: AbortSignal.timeout(10_000),
  });

  if (!res.ok) {
    console.error("[notify] LINE push failed:", res.status, await res.text());
  }
}

// ── 物件確認済みキーワード検出 ────────────────────────────────────────────
const PROPERTY_VIEWED_KEYWORDS = [
  "確認しました", "確認できました", "確認取れました",
  "見ました", "見てみました", "見てます", "見てました",
  "チェックしました", "拝見しました", "拝見できました",
  "見せてもらいました", "見れました",
];

function isPropertyViewedMessage(text: string): boolean {
  return PROPERTY_VIEWED_KEYWORDS.some((k) => text.includes(k));
}

async function autoMarkPropertyViewed(
  db: ReturnType<typeof getDb>,
  userId: string,
): Promise<void> {
  // 物件を送った記録がある顧客だけマーク（誤検知防止）
  const { data: pc } = await db
    .from("property_customers")
    .select("id, last_property_sent_at")
    .eq("line_user_id", userId)
    .not("last_property_sent_at", "is", null)
    .limit(1)
    .maybeSingle();
  if (!pc?.id) return;

  await db
    .from("property_customers")
    .update({ property_viewed_at: new Date().toISOString() })
    .eq("id", pc.id);
}

// ── メッセージからタスクを自動検知・作成 ──────────────────────────────────
// 2026-09-27: 判定は app/lib/property-check-task.ts に移した（語の一覧は候補・物件確認は customerRequestedPropertyCheck も通った時だけ）。
//   旧は「内覧したい」「見学したい」の語だけで物件確認のタスクを作っていた（/api/line-tasks の判定を通らない入口）

async function autoDetectTask(
  db: ReturnType<typeof getDb>,
  convId: string,
  text: string,
): Promise<void> {
  // 語の一覧で候補を出し、物件確認は直前の会話（今回のお客様の連投まで・20通）で依頼かを確かめる（/api/line-tasks と同じ判定）
  if (!detectTaskTypeByKeywords(text)) return;
  const { data: recentRows } = await db.from("messages").select("sender, text").eq("conversation_id", convId)
    .order("created_at", { ascending: false }).limit(20);
  const recentOldestFirst = ((recentRows ?? []) as Array<{ sender: string; text: string | null }>).reverse();
  const taskType = decideAutoTask(text, recentOldestFirst);
  if (!taskType) {
    console.log(JSON.stringify({ tag: "line-webhook:property-check-not-requested", convId, head: text.slice(0, 40) }));
    return;
  }

  // 既にpending中なら重複作成しない
  const { data: existing } = await db
    .from("line_tasks")
    .select("id")
    .eq("conversation_id", convId)
    .eq("task_type", taskType)
    .eq("status", "pending")
    .maybeSingle();
  if (existing?.id) return;

  // 顧客名を取得
  const { data: conv } = await db
    .from("conversations")
    .select("customer_name")
    .eq("id", convId)
    .maybeSingle();
  const customerName = (conv?.customer_name as string | null) ?? "お客様";

  // タスク作成 + 要対応フラグをセット
  await Promise.all([
    db.from("line_tasks").insert({
      conversation_id: convId,
      task_type: taskType,
      customer_name: customerName,
      status: "pending",
    }),
    db.from("conversations").update({ is_flagged: true }).eq("id", convId),
  ]);

  // 売上番長グループへアナウンス（物件出しのみ）
  // 2026-09-12 竹内方針: 物件確認の依頼は返信・AIX 系なので通知しない（ブレインの判断→「AIX要対応」で届く）
  if (taskType === "property_check") return;
  // 2026-10-08 竹内さんの決定3「（物件出し依頼 自動検知の通知は）やめて良い ブレイン最優先」: AIX要対応（〇〇さん → AIX【物件ピックアップした】）と二重。
  //   戻す: PICKUP_AUTODETECT_NOTICE=on
  if (process.env.PICKUP_AUTODETECT_NOTICE !== "on") return;
  // 2026-09-27: お客様役（テスト・YUMA）の番では売上番長グループに出さない（customer-sim-guard）
  if (await isSimulatedCustomerTurn(convId)) return;
  const { data: grpRow } = await db.from("hanbancyo_settings").select("value").eq("key", "group_id").maybeSingle();
  const groupId = grpRow?.value as string | undefined;
  const token = process.env.LINE_HANBANCYO_CHANNEL_ACCESS_TOKEN;
  if (!groupId || !token) return;

  const label = "物件出し";
  const emoji = "🏠";
  const msgText = `${emoji}【${label}依頼 自動検知】\n${customerName}さんから「${label}」の依頼が届きました\n対応よろしくお願いします！`;

  try {
    const res = await fetch("https://api.line.me/v2/bot/message/push", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ to: groupId, messages: [{ type: "text", text: msgText }] }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      console.error("[autoDetectTask] LINE push failed:", res.status, await res.text());
    }
  } catch (e) {
    console.error("[autoDetectTask] LINE push error:", e);
  }
}


// ── エリア指定検知 → resolve-area抽出 → desired_area更新 + LINE通知 ──────────
// isAreaSpecificationMessage() をパスしたメッセージのみ呼ばれる（after()内で実行）
async function detectAndAnnounceAreaChange(
  db: ReturnType<typeof getDb>,
  convId: string,
  fullMsgText: string,
  sourceMsgId: string | null = null,
): Promise<void> {
  try {
    // 2026-09-30 入口の見分け: resolve-area には条件の部分だけを渡す（物件の問い合わせの節・書類の行の地名を足さない）
    const msgText = classifyConditionTurn(fullMsgText).conditionText;
    if (!msgText) return;
    // conversations から property_customer_id を取得
    const { data: conv } = await db
      .from("conversations")
      .select("property_customer_id")
      .eq("id", convId)
      .maybeSingle();
    if (!conv?.property_customer_id) return; // 紐付けなし → スキップ

    // resolve-area API でエリア名を抽出（Claude Haiku が自然言語を解釈）
    const baseUrl = process.env.NEXT_PUBLIC_SITE_URL
      ?? (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "http://localhost:3000");

    const areaRes = await fetch(`${baseUrl}/api/resolve-area`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ desired_area: msgText }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!areaRes.ok) {
      console.warn("[detectAndAnnounceAreaChange] resolve-area failed:", areaRes.status);
      return;
    }
    const areaJson = await areaRes.json() as {
      realpro?: { station_names?: string[]; city_codes?: string[] };
      itandi?: { station_names?: string[]; ward_names?: string[] };
      normalized_area?: string | null;
    };
    // 駅名（realpro/itandi） + 区名（ward_names）を dedup して統合
    const stationNames = [
      ...(areaJson.realpro?.station_names ?? []),
      ...(areaJson.itandi?.station_names ?? []),
    ];
    const wardNames = areaJson.itandi?.ward_names ?? [];
    const extractedAreas: string[] = [...new Set([...stationNames, ...wardNames])];
    if (extractedAreas.length === 0) return; // 抽出失敗 → サイレントスキップ

    // property_customers の既存エリアを取得
    const { data: pc } = await db
      .from("property_customers")
      .select("id, desired_area, area, customer_name, assignee")
      .eq("id", conv.property_customer_id as string)
      .single();
    if (!pc) return;

    // ADDマージ: 既存エリアと重複を排除して結合（condition-merge.ts の ADD ロジックと同等）
    // 2026-10-06 ⑫ 竹内（R）「LINEにしたがって物件検索の条件も変動するように」: 「〜に変えて」「〜じゃなくて」「エリアは変わり」は入れ替え
    //   （旧はいつも足すだけで、言い換えても前のエリアが残り続けた）。「〇〇でも」「同じような条件で〇〇方面は」は今まで通り足す（condition-restore.areaMergeMode）
    const oldArea = (pc.desired_area as string | null) ?? (pc.area as string | null) ?? "";
    const existing = oldArea.split(/[・、,]+/).filter(Boolean);
    const mergeMode = areaMergeMode(msgText);
    const negated = new Set(mergeMode === "replace" ? areasBeforeNegation(msgText, extractedAreas) : []);
    const replaced = extractedAreas.filter((a) => !negated.has(a));
    const merged = mergeMode === "replace" && replaced.length
      ? [...new Set(replaced)].join("・")
      : [...new Set([...existing, ...extractedAreas])].join("・");
    if (merged === existing.join("・")) return; // 変化なし → 通知不要
    // 2026-12-09 作業員C（統括役の頼み・PREF_MAP_ARBITER_PATHS 既定 off＝そのまま）: こだわりの地図の関所に通す。止めたら書かず通知もしない（pref-map-arbiter-paths.ts）
    if (!("desired_area" in await gatePrefMapPath(db, { customerId: pc.id as string, writer: "path_c", messageId: sourceMsgId, current: { desired_area: oldArea }, conds: { desired_area: merged }, convId }))) return;

    // 画面の帯（ブレイン自動更新）に何が変わったかを出す: 「[10/3 13:31|auto] エリア変更: +旭区・都島区・…」（元に戻すは帯のボタン）
    const changeLine = describeAreaChange(oldArea, merged);
    const { data: addRow } = await db.from("property_customers").select("additional_conditions").eq("id", pc.id as string).maybeSingle();
    const prevAdd = (addRow?.additional_conditions as string | null) ?? "";
    const addEntry = changeLine ? `[${getJSTTimestamp()}|auto] ${changeLine}` : null;
    await db.from("property_customers")
      .update({
        desired_area: merged,
        ...(addEntry ? { additional_conditions: prevAdd ? `${prevAdd}\n${addEntry}` : addEntry } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq("id", pc.id as string);
    // 2026-09-30: 経路C も条件の履歴に残す（旧は残していなかった＝見張り（search_audits.last_change・screen-watch）から見えず、黒明様の西中島南方を誰が書いたか追えなかった）
    void recordConditionHistory(db, pc.id as string, { desired_area: oldArea }, { desired_area: merged }, conditionSourceTag("path_c", sourceMsgId))
      .catch((e) => console.warn("[condition-history] Path C:", e));
    // エリアが更新されたので area_mode を即時推定・上書き
    {
      const mode = await inferAreaMode(db, merged);
      if (mode !== 'auto') {
        await db.from("property_customers").update({ area_mode: mode }).eq("id", pc.id as string);
        console.log(`[inferAreaMode] Path-C: ${merged} → ${mode}`);
      }
    }

    // LINE スタッフグループに通知（2026-09-27: お客様役（テスト・YUMA）の番では出さない）
    if (await isSimulatedCustomerTurn(convId)) return;
    let groupId: string | null = process.env.LINE_STAFF_GROUP_ID ?? process.env.LINE_GROUP_ID ?? null;
    if (!groupId) {
      const { data: grpRow } = await db.from("hanbancyo_settings").select("value").eq("key", "group_id").maybeSingle();
      groupId = (grpRow?.value as string) ?? null;
    }
    const token = process.env.LINE_HANBANCYO_CHANNEL_ACCESS_TOKEN;
    if (!groupId || !token) return;

    const { data: suzukiRow } = await db.from("hanbancyo_settings").select("value").eq("key", "suzuki_line_user_id").maybeSingle();
    const suzukiUserId = suzukiRow?.value as string | undefined;

    const customerName = (pc.customer_name as string | null) ?? "お客様";
    const oldAreaDisplay = oldArea || "（未設定）";
    const bodyText = `【地域指定】${customerName}さんから地域変更\n${oldAreaDisplay} → ${merged}\n※条件に反映済み`;

    const message = suzukiUserId
      ? { type: "textV2", text: `{0} ${bodyText}`, substitution: { "0": { type: "mention", mentionee: { type: "user", userId: suzukiUserId } } } }
      : { type: "text", text: bodyText };

    await fetch("https://api.line.me/v2/bot/message/push", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ to: groupId, messages: [message] }),
      signal: AbortSignal.timeout(10_000),
    }).catch((e) => console.warn("[detectAndAnnounceAreaChange] LINE push failed:", e));
  } catch (e) {
    console.warn("[detectAndAnnounceAreaChange] error:", e);
  }
}
// ── 申込フォーム＋もう1つの根拠が揃ったら applying に昇格する共通ヘルパー ──────────
// 判定は app/lib/applying-promotion.ts resolveApplyingPromotion（純関数）。ここは記録を引いて呼ぶだけ。
//   従来（2026-08-20）: applying_text_received と applying_image_received の両方が要る。
//   2026-09-23 課題②: 画像の旗が全会話で0件（申込の案内が AIX【申込へ】で行われ、旗の語が出ない）ため
//   status が27.4%の会話でブレインより後ろだった → 「14日以内に先行する AIX【申込へ】」を OR で足し、
//   画像の旗は本人確認書類（image_type=id_document）でも立てる。手で戻した会話（status_manual_back_at）は進めない。
export async function tryPromoteToApplying(
  db: ReturnType<typeof getDb>,
  convId: string,
  now: string,
  trigger: string,
): Promise<void> {
  const [{ data: conv }, { data: pushRows, error: pushErr }] = await Promise.all([
    db
      .from("conversations")
      .select("status, applying_text_received, applying_image_received, status_manual_back_at")
      .eq("id", convId)
      .maybeSingle(),
    db
      .from("aix_usage_logs")
      .select("created_at")
      .eq("conversation_id", convId)
      .eq("aix_type", "application_push")
      .order("created_at", { ascending: false })
      .limit(1),
  ]);
  if (!conv) return;
  // AIX の記録が読めなかった時はその根拠を使わない（従来の両旗だけで判定＝進めない側に倒す）
  if (pushErr) console.warn(`[line-webhook] aix_usage_logs 読取失敗（申込へ押下を根拠に使わない）: conv=${convId}`, pushErr.message);
  const status = (conv.status as string) ?? "";
  const decision = resolveApplyingPromotion({
    status,
    textReceived: conv.applying_text_received as boolean | null,
    imageReceived: conv.applying_image_received as boolean | null,
    statusManualBackAt: conv.status_manual_back_at as string | null,
    lastApplicationPushAt: pushErr ? null : ((pushRows?.[0]?.created_at as string | undefined) ?? null),
    now,
  });
  if (!decision.promote) {
    if (decision.blocked !== "not_pre_apply") console.log(`[line-webhook] applying昇格せず: conv=${convId} trigger=${trigger} blocked=${decision.blocked}`);
    return;
  }

  const { data: updated, error } = await db
    .from("conversations")
    .update({ status: "applying", updated_at: now })
    .eq("id", convId)
    .in("status", PRE_APPLY_STATUSES)
    .select("id");
  if (error) {
    console.error(`[line-webhook] applying昇格失敗: conv=${convId}`, error.message);
  } else if ((updated ?? []).length > 0) {
    console.log(`[line-webhook] applying自動昇格: conv=${convId} trigger=${trigger} reason=${decision.reason}`);
    // trigger に経路（text:individual / image:id_document / …）を残す。読む側で "customer_message" に絞る所は無い（2026-09-23 確認）
    void db.from("conversation_stage_history").insert({
      conversation_id: convId,
      from_status: status,
      to_status: "applying",
      trigger: `customer_message:${trigger}`,
    }).then(({ error: stageErr }) => { if (stageErr) console.warn("[stage_history] applying:", stageErr.message); }, () => {});
  }
}
