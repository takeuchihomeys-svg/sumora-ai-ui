import { NextRequest, NextResponse, after } from "next/server";
import { imageDetailPartOn, partOfAixImage } from "@/app/lib/image-detail-part";
import { runBrainWithFollowups } from "@/app/lib/brain-attention-server";
import { flagOn } from "@/app/lib/brain-attention";
import { supabase } from "@/app/lib/supabase-server";
import { requireInternalAuth } from "@/app/lib/api-auth";
import { isGenerationFailureText } from "@/app/lib/example-hygiene";
import { classifyStaffTextFacts } from "@/app/lib/action-ledger";
import { runBrainAndNotify } from "@/app/lib/brain-core";
import { buildCallRequestFlex, callUrlSettingKey, isValidLineCallUrl } from "@/app/lib/phone-call";
// 2026-09-27 竹内: テスト用の会話（YUMA）は学習に入れない（一覧は test-conversations.ts の1か所）
import { isTestConversation } from "@/app/lib/test-conversations";
import { isTestModeAllowed } from "@/app/lib/llm-test-mode";
import { newerSubstantiveCustomerMessageAfter, staleDraftGuardOn } from "@/app/lib/draft-supersede";
import { STALE_REPLY_ERROR_CODE } from "@/app/lib/stale-reply";
import { sendPrecheckFastOn, withCap, SEND_PRECHECK_CAP_MS } from "@/app/lib/send-precheck-cap";
import { parseSendId, parseRetryKeyAccepted, retryKeyFor, sendIdempotencyOn } from "@/app/lib/send-idempotency";

// 宣言直後のブレイン再分析（after 内で最大 ~20秒待ち＋分析）に余裕を持たせる
export const maxDuration = 120;

// LINE アカウント → チャンネルアクセストークンのマッピング
// line_contacts.account（日本語名）→ 英語キー の変換も行う
const ACCOUNT_KEY_MAP: Record<string, string> = {
  "イエヤス": "ieyasu",
  "ギガ賃貸": "giga",
  "スモラ":   "sumora",
};

function getToken(accountKey?: string): string | undefined {
  switch (accountKey) {
    case "ieyasu": return process.env.LINE_IEYASU_CHANNEL_ACCESS_TOKEN;
    case "giga":   return process.env.LINE_GIGA_CHANNEL_ACCESS_TOKEN;
    case "hasu":   return process.env.LINE_HASU_CHANNEL_ACCESS_TOKEN;
    default:       return process.env.LINE_SUMORA_CHANNEL_ACCESS_TOKEN;
  }
}

// アカウントキーを解決する
// UIで明示指定されたアカウント（providedAccount）を最優先で使用する
// → long-press→アカウント変更でユーザーが指定したアカウントを確実に尊重する
async function resolveAccountKey(lineUserId: string, providedAccount?: string, capMs?: number): Promise<string> {
  // UIから明示的に指定されたアカウントキーを最優先
  const validKeys = ["ieyasu", "giga", "hasu", "sumora"];
  if (providedAccount && validKeys.includes(providedAccount)) {
    return providedAccount;
  }
  // 日本語名で渡された場合も変換して使用
  if (providedAccount && ACCOUNT_KEY_MAP[providedAccount]) {
    return ACCOUNT_KEY_MAP[providedAccount];
  }

  // 未指定の場合のみ line_contacts を参照（フォールバック）
  const q = supabase
    .from("line_contacts")
    .select("account")
    .eq("line_user_id", lineUserId)
    .limit(1)
    .single();
  // SEND_PRECHECK_FAST=on: 送信の前の読みは capMs で切る（読めない時は今と同じ sumora）
  const { data } = capMs ? await withCap(q, capMs, { data: null } as unknown as Awaited<typeof q>, () => console.warn(JSON.stringify({ tag: "send-line-message:precheck-cap", step: "line_contacts" }))) : await q;

  if (data?.account) {
    const key = ACCOUNT_KEY_MAP[data.account as string];
    if (key) return key;
  }

  return "sumora";
}

export async function POST(req: NextRequest) {
  const authError = requireInternalAuth(req);
  if (authError) return authError;

  const { line_user_id, message, image_url, image_urls, account, conversation_id, origin, call_button, aix_type, check_pattern, reply_based_on_customer_at, allow_stale, send_id } = await req.json() as {
    line_user_id?: string;
    message?: string;
    image_url?: string;
    /**
     * 2026-09-22 竹内「公式LINEから送るような形で物件資料と見積書を横並びに／物件ピックアップも10枚までまとめて」:
     * 複数の画像を**1回の送信にまとめて**送る（最大10枚・LINE の push は1回5通までなので 5 ずつ区切る）。
     * これがある時は image_url は使わない。本文（message）は画像の後に送る。
     */
    image_urls?: string[];
    account?: string;
    /** 送信時の記録（sent_facts）用。画面の手打ち送信が渡す（無い呼び出しは記録しない＝台帳は本文の読み直しで補う） */
    conversation_id?: string;
    /** "manual"＝手打ち（AI 下書きを含む）。"aix"＝AIX の本文（記録は log-aix-usage が AIX の種類・画面入力で書く） */
    origin?: "manual" | "aix";
    /** 2026-09-15 AIX【電話をかける】: LINEコールの「電話をかける」ボタンのカードを送る（行き先はアカウントごとの通話URL・aix_settings） */
    call_button?: boolean;
    /**
     * 2026-09-20 竹内「お客さんに送った画像の中でも物件オススメで送ったと区別できるようにする」:
     * origin="aix" の時の AIX の種類（画面の activeAixFlow をそのまま渡す）。
     * 画像から読み取った物件を sent_image_properties に source="aix:<種類>" で記録するのに使う。
     */
    aix_type?: string;
    /** 2026-11-22 作業員K2（#287・IMAGE_DETAIL_PART）: AIX【物件確認した】の確認の型（interior_photo なら送った画像は室内）。無くてもよい */
    check_pattern?: string;
    /**
     * 2026-10-20 竹内さん（設計知見 P1 54ec8c71・すれ違い）: 画面の入力欄の文を作り始めた時点のお客様の最新の発言の時刻（stale-reply.ts nextComposerBase）。
     * これより後にお客様の発言が届いていたら送らずに 409 stale_reply を返す（画面が「このまま送る／作り直す」を出す）。無い呼び出しは見ない。
     */
    reply_based_on_customer_at?: string | null;
    /** スタッフが画面で「このまま送る」を選んだ（新しい発言を見た上で送る） */
    allow_stale?: boolean;
    /**
     * 2026-10-23 送信の二重防止（send-idempotency.ts）: 画面が送信1回ごとに作る印（UUID）。押し直しでも同じ印。
     * LINE の X-Line-Retry-Key に入れる → 前の送信で届いていたら LINE は送らずに 409＋届いた通の id を返す
     */
    send_id?: string;
  };
  const sendId = sendIdempotencyOn() ? parseSendId(send_id) : null;

  const batchImages = Array.isArray(image_urls) ? image_urls.filter((u) => typeof u === "string" && u.trim()) : [];
  if (!line_user_id || (!message && !image_url && !call_button && batchImages.length === 0)) {
    return NextResponse.json({ ok: false, error: "line_user_id and message or image_url required" }, { status: 400 });
  }
  // 2026-10-09 竹内さん承認: LINE につながっていないテスト専用の会話（YUMA2〜）には送らない（宛先の形に関わらず・記録の書き込みより前で止める）
  {
    const { isNoLineTestConversation, isNoLineTestLineUserId } = await import("@/app/lib/test-conversations");
    if (isNoLineTestConversation(conversation_id) || isNoLineTestLineUserId(line_user_id)) {
      console.warn(JSON.stringify({ tag: "send-line-message:test-no-line", conversationId: conversation_id ?? null }));
      return NextResponse.json({ ok: false, errorCode: "test_no_line", error: "LINE につながっていないテスト専用の会話です。送信しません" }, { status: 409 });
    }
  }
  // 2026-09-11 データ衛生（統合設計 §7）: 生成失敗文（「AI返信の生成に失敗しました…」）はお客様に送らない
  //   （9/11 に手動送信で実際に LINE 配信された。スタッフが下書き欄の失敗文をそのまま送信した経路を止める）
  if (message && isGenerationFailureText(message)) {
    return NextResponse.json({ ok: false, error: "generation_failure_text", message: "AI返信の生成に失敗した文は送信できません。再生成するか本文を入力してください" }, { status: 400 });
  }
  // 2026-10-02 竹内「監視が防げる部分」「テスト送信入っている。紛れないように」: 送る直前の最後の網。
  //   JSON・コードの名残（「…😊！！","closing":"…"}」）とテストの印（【テスト送信…】）は送らない（app/lib/outgoing-residue.ts・
  //   本番のスタッフの送信 365日 8,441通で当たり 0＝scripts/audit-outgoing-residue.ts）。本文は直さずスタッフに返す
  if (message) {
    const { detectOutgoingResidue, describeOutgoingResidue } = await import("@/app/lib/outgoing-residue");
    const residue = detectOutgoingResidue(message);
    if (residue.length) {
      console.warn(JSON.stringify({ tag: "send-line-message:residue-blocked", conversationId: conversation_id ?? null, origin: origin ?? null, aixType: aix_type ?? null, hits: residue }));
      return NextResponse.json({ ok: false, errorCode: "outgoing_residue", error: describeOutgoingResidue(residue), residue }, { status: 422 });
    }
  }

  // ── 2026-09-21 竹内「LINEのグループにおくるはずが個人のLINEにおくらないように。グループに送るときはグループに送る」──
  //   送る直前に「会話の宛先」と「送ろうとしている宛先」を突き合わせる（判定は line-target.ts の1か所）。
  //   ・グループの会話から個人へ／個人の会話からグループへ → 送らない
  //   ・グループの発言から誤って個人の会話として作られた会話（send_blocked_reason）→ 送らない
  //   実例: 9/21 黒明様お部屋探し。グループへの返信のつもりが黒明さん個人の会話から送られていた。
  // 2026-10-20 竹内さん（P1 f9d261d4・アカウントの取り違え）: 会話の id がある時は、その会話のアカウント（conversations.account）も読む。
  //   送ろうとしているアカウントと違えば送らない・アカウントは会話の物を使う（send-account.checkSendAccount・戻す SEND_ACCOUNT_GATE=off）
  let convAccount: string | null = null;
  // 2026-10-28 SEND_PRECHECK_FAST=on（#19 陽菜）: 送信の前の DB の読み（会話の行・新しい発言・アカウントの補い）を並べて投げ、各 4秒で切る。
  //   読めない時の扱いは今と同じ（確かめずに進む）。旧は1本ずつ REST の上限 25秒まで待ち、確かめの要求も LINE に届く前に画面が時間切れになった
  const fastPre = sendPrecheckFastOn();
  const capLog = (step: string) => () => console.warn(JSON.stringify({ tag: "send-line-message:precheck-cap", step, conversationId: conversation_id ?? null }));
  const staleNeeded = !!(conversation_id && reply_based_on_customer_at && !allow_stale && staleDraftGuardOn());
  const stalePromise = fastPre && staleNeeded
    ? withCap(newerSubstantiveCustomerMessageAfter(conversation_id!, reply_based_on_customer_at), SEND_PRECHECK_CAP_MS, null, capLog("stale"))
    : null;
  {
    const { checkSendTarget } = await import("@/app/lib/line-target");
    const convQ = conversation_id
      ? supabase.from("conversations").select("line_user_id, send_blocked_reason, account").eq("id", conversation_id).limit(1)
      : supabase.from("conversations").select("line_user_id, send_blocked_reason").eq("line_user_id", line_user_id).limit(1);
    const { data: convRows } = fastPre ? await withCap(convQ, SEND_PRECHECK_CAP_MS, { data: null } as unknown as Awaited<typeof convQ>, capLog("conversations")) : await convQ;
    const convForCheck = ((convRows ?? [])[0] as { line_user_id: string | null; send_blocked_reason: string | null; account?: string | null } | undefined) ?? null;
    const check = checkSendTarget(line_user_id, convForCheck);
    if (!check.ok) {
      console.warn(JSON.stringify({ tag: "send-line-message:blocked", reason: check.reason, conversationId: conversation_id ?? null, to: line_user_id.slice(0, 5) }));
      return NextResponse.json({ ok: false, errorCode: check.reason, error: check.message }, { status: 409 });
    }
    if (conversation_id) convAccount = convForCheck?.account ?? null;
  }
  const { checkSendAccount, sendAccountGateEnabled } = await import("@/app/lib/send-account");
  const acctCheck = sendAccountGateEnabled(process.env) ? checkSendAccount(account, convAccount) : null;
  if (acctCheck && !acctCheck.ok) {
    console.warn(JSON.stringify({ tag: "send-line-message:account-mismatch", conversationId: conversation_id ?? null, requested: acctCheck.requested, conversation: acctCheck.conversation, origin: origin ?? null, aixType: aix_type ?? null }));
    return NextResponse.json({ ok: false, errorCode: acctCheck.reason, error: acctCheck.message }, { status: 409 });
  }

  // 2026-10-20 竹内さん（設計知見 P1 54ec8c71「返信を送る前にお客様から新しい LINE が来たら、その新しい発言に返信する」）:
  //   入力欄の文を作り始めた後にお客様の新しい発言が届いていたら、送る前に止めて画面に知らせる（時刻だけの安全の線・何に答えるかはブレインと作り直しの下書き）。
  //   画面の手元の一覧が遅れていても DB で見る（10/19 21:08 は新しい発言の19秒後に前の質問への答えが送られた）。戻す STALE_DRAFT_GUARD=off
  if (conversation_id && reply_based_on_customer_at && !allow_stale && staleDraftGuardOn()) {
    // 短いお礼・了承だけの新しい発言では止めない（画面の確かめと同じ線・stale-reply.ts isTrivialAckText・戻す STALE_ACK_EXEMPT=off）
    const newerAt = (await (stalePromise ?? newerSubstantiveCustomerMessageAfter(conversation_id, reply_based_on_customer_at)))?.at ?? null;
    if (newerAt) {
      console.warn(JSON.stringify({ tag: "send-line-message:stale-reply", conversationId: conversation_id, basedOn: reply_based_on_customer_at, newerAt, origin: origin ?? null }));
      return NextResponse.json({ ok: false, errorCode: STALE_REPLY_ERROR_CODE, newerAt, error: "この文を作った後にお客様から新しい LINE が届いています。新しい発言を確かめてから送ってください" }, { status: 409 });
    }
  }

  // conversations.account が null/wrong でも line_contacts から正しいアカウントを解決（会話のアカウントが分かる時はそれを使う）
  const accountKey = acctCheck?.ok && acctCheck.source === "conversation" && acctCheck.key ? acctCheck.key : await resolveAccountKey(line_user_id, account, fastPre ? SEND_PRECHECK_CAP_MS : undefined);
  const token = getToken(accountKey);
  // 2026-09-27 お客様役の DeepSeek の段（手元の開発サーバー）: 手元には LINE の鍵が無いので、YUMA だけ LINE には送らず記録だけ進める。
  //   鍵3つ（手元＝isTestModeAllowed・LOCAL_SIM_SKIP_LINE_PUSH=1・テスト用の会話）。本番（Vercel）では isTestModeAllowed が false なので通らない
  const skipLinePush = !token && isTestModeAllowed(process.env) && process.env.LOCAL_SIM_SKIP_LINE_PUSH === "1" && isTestConversation(conversation_id);

  if (!token && !skipLinePush) {
    return NextResponse.json({ ok: false, error: `LINE token not configured for account: ${accountKey}` }, { status: 500 });
  }

  const messages: unknown[] = [];
  // 「電話をかける」ボタン（通話リクエストと同じ見た目のカード）を先に送る。通話URL が未登録なら送らずに知らせる
  if (call_button) {
    const { data: urlRow } = await supabase.from("aix_settings").select("value").eq("key", callUrlSettingKey(accountKey)).maybeSingle();
    const callUrl = (urlRow?.value as string | undefined) ?? "";
    if (!isValidLineCallUrl(callUrl)) {
      return NextResponse.json({ ok: false, errorCode: "call_url_not_set", error: `${accountKey} の LINEコールの通話URLが未登録です。AIX【電話をかける】の画面で通話URLを登録してください` }, { status: 400 });
    }
    // 2026-10-02 竹内「不在の通知がはいるようにする」: LINEコールは着信・不在着信が webhook に来ないので、
    //   ボタンの行き先を /api/call-tap（押された記録→グループとトーク画面に知らせる→通話URL へ転送）にする。手元・鍵なしは通話URL のまま
    const { buildCallTapUrl, callTapSecret } = await import("@/app/lib/call-tap");
    const buttonUrl = buildCallTapUrl({ origin: process.env.NEXT_PUBLIC_BASE_URL || req.nextUrl.origin, conversationId: conversation_id, accountKey, callUrl, secret: callTapSecret(process.env) });
    messages.push(buildCallRequestFlex(buttonUrl));
  }
  // 送る塊（push 1回分ずつ）。従来は1回。まとめて送る画像がある時は 5通ずつに区切った複数回
  let pushes: unknown[][];
  if (batchImages.length > 0) {
    const { buildImageBatchPushes } = await import("@/app/lib/line-image-batch");
    const built = buildImageBatchPushes(batchImages, message ?? null);
    if (!built.ok) return NextResponse.json({ ok: false, errorCode: "invalid_images", error: built.error }, { status: 400 });
    pushes = built.pushes;
    if (messages.length > 0) pushes.unshift(messages);   // 電話ボタンが同時に来た時だけ先に送る
  } else {
    if (message) messages.push({ type: "text", text: message });
    if (image_url) messages.push({ type: "image", originalContentUrl: image_url, previewImageUrl: image_url });
    pushes = [messages];
  }

  let res: Response | null = null;
  let sentMessageIds: string[] = [];
  // 同じ印の push が「もう届いていた」回数（全部がそうなら、前の送信で届いていた＝今回は何も送っていない）
  let alreadyAcceptedPushes = 0;
  // 送った通の数だけ id を返す（画像をまとめて送った時も1枚ずつ messages.line_message_id に入る・LINE の応答と同じ形）
  if (skipLinePush) sentMessageIds = pushes.flat().map(() => `simstaff-${crypto.randomUUID()}`);
  for (let pi = 0; pi < (skipLinePush ? 0 : pushes.length); pi++) {
    res = await fetch("https://api.line.me/v2/bot/message/push", {
      method: "POST",
      headers: {
        "Content-Type": "application/json", Authorization: `Bearer ${token}`,
        ...(sendId ? { "X-Line-Retry-Key": retryKeyFor(sendId, pi) } : {}),
      },
      body: JSON.stringify({ to: line_user_id, messages: pushes[pi] }),
      // LINE APIハング時に関数がタイムアウト上限まで滞留するのを防ぐ
      signal: AbortSignal.timeout(10_000),
    });
    if (sendId && res.status === 409) {
      // 2026-10-23 同じ印の2回目: LINE は送らずに「最初に届いた通の id」を返す → 届いている扱いで続ける（二重にしない）
      const bodyText = await res.text().catch(() => "");
      const acc = parseRetryKeyAccepted(res.status, bodyText);
      if (acc.accepted) {
        alreadyAcceptedPushes++;
        sentMessageIds.push(...acc.sentMessageIds);
        console.warn(JSON.stringify({ tag: "send-line-message:retry-key-accepted", conversationId: conversation_id ?? null, pushIndex: pi, ids: acc.sentMessageIds.length }));
        res = new Response(null, { status: 200 });
        continue;
      }
      res = new Response(bodyText, { status: 409 });
      break;
    }
    if (!res.ok) break;
    // P4: LINE push レスポンスの sentMessages から message id を取得（送った順）
    try {
      const lineJson = await res.json() as { sentMessages?: Array<{ id?: string }> };
      sentMessageIds.push(...(lineJson.sentMessages ?? []).map((m) => m.id).filter((x): x is string => Boolean(x)));
    } catch {
      // レスポンスがJSONでなくても送信自体は成功しているので続行
    }
  }

  if (res && !res.ok) {
    const text = await res.text();
    console.error(`LINE push error [${accountKey}] status=${res.status}:`, text);

    // LINE APIエラーを種別判定し、ユーザー向けの日本語メッセージ + errorCode を返す
    // （生JSONをそのままUIに露出させない。フロントはerrorCodeで再試行可否を判断する）
    let errorCode: "monthly_limit" | "invalid_token" | "unknown" = "unknown";
    let friendlyError: string;
    if (res.status === 429 || text.includes("monthly limit")) {
      errorCode = "monthly_limit";
      friendlyError = "今月のLINE送信上限（200通）に達しました。プランをアップグレードするか、翌月になるまでお待ちください。";
    } else if (res.status === 401 || text.toLowerCase().includes("access token")) {
      errorCode = "invalid_token";
      friendlyError = "LINE APIトークンが無効です。管理者に連絡してください。";
    } else {
      // LINE APIレスポンス（JSON）から message だけを抽出して表示する
      let detail = text;
      try {
        const parsed = JSON.parse(text) as { message?: string };
        if (parsed.message) detail = parsed.message;
      } catch {
        // JSONでなければ生テキストのまま
      }
      friendlyError = `LINE送信に失敗しました: ${detail}`;
    }
    // まとめて送った時、途中の塊まで届いていれば何通届いたかも返す（画面は届いた分だけ記録する）
    return NextResponse.json(
      { ok: false, error: friendlyError, errorCode, lineStatus: res.status, sentMessageIds, partialSent: sentMessageIds.length > 0 },
      { status: 500 }
    );
  }

  // 2026-10-23 送信の二重防止: 全部が前の送信で届いていた（同じ印の押し直し）→ 何も送っていないので、送信の後の記録・分析は繰り返さない
  //   （前の送信の処理が後で続けている／続けた）。画面は届いた通の id で messages の行を入れる
  if (!skipLinePush && pushes.length > 0 && alreadyAcceptedPushes === pushes.length) {
    return NextResponse.json({ ok: true, account: accountKey, sentMessageIds, alreadySent: true });
  }

  // 2026-10-08 竹内「竹内のLINEか従業員のLINEかで考える方がかなり分析の質が変わる」「端末で…判断」:
  //   どの端末から送ったか（画面が添える x-staff-device と User-Agent）を LINE の message id つきで残す。
  //   画面が直後に入れる messages の行へは DB のトリガーが写す → 応答の前に待つ（表が無い・失敗しても送信は止めない・STAFF_SEND_LOG=off で止める）
  if (!skipLinePush && sentMessageIds.length) {
    const { recordStaffSend } = await import("@/app/lib/staff-send-log-server");
    const logP = recordStaffSend({
      headers: req.headers, conversationId: conversation_id ?? null, lineMessageIds: sentMessageIds, origin: origin ?? null, aixType: aix_type ?? null,
      kind: call_button ? "call_button" : batchImages.length ? "images" : image_url && !message ? "image" : "text",
    }).catch(() => {});
    // 2026-10-23 竹内「LINE送ったのに固まる」: DB が重い時にこの記録を最大100秒待って応答が遅れ、画面が「送信エラー」になっていた
    //   （LINE には届いている）。待つのは最大3秒・残りは応答の後（after）で続ける
    await Promise.race([logP, new Promise((r) => setTimeout(r, 3_000))]);
    after(() => logP);
  }

  // 2026-09-14 竹内「自分が送った内容を記憶して次の解析に引き継ぐ」: 手打ちの送信は送った時に1回だけ分類して記録する（sent_facts）。
  //   行動台帳はこの記録を本文の読み直しより優先し、メッセージの取得範囲より古い送信も忘れない。待ち合わせの案内なら内覧の記録も書く
  const sentAtIsoForFacts = new Date().toISOString();
  // 2026-11-15 作業員M（継ぎ目②・ASK_PROGRESS=on の時だけ・既定 off）: 手打ちの返信を送った事を要件の帳面に当てて conversations.ask_progress に書く（AIX は log-aix-usage が書く）
  if (message && conversation_id && origin !== "aix" && !skipLinePush && sentMessageIds.length) {
    after(async () => {
      const { recordAskProgress } = await import("@/app/lib/ask-progress-server");
      await recordAskProgress(supabase, conversation_id, { kind: "reply" });
    });
  }
  if (message && conversation_id && origin !== "aix") {
    after(async () => {
      try {
        const { recordStaffTextFacts } = await import("@/app/lib/sent-facts");
        // 2026-12-10 作業員C（#976・LEDGER_AWAIT_CUSTOMER_PROMISE を yuma で確かめる）: 会話の入れ物の中で記録する（入れ物の外では段の yuma・pct が効かない）
        await (await import("@/app/lib/staged-conv-server")).withConversationStage(conversation_id, () => recordStaffTextFacts({ conversationId: conversation_id, text: message, sentAt: sentAtIsoForFacts, lineMessageId: sentMessageIds[0] ?? null }));
      } catch (e) {
        console.warn("[send-line-message] sent_facts record failed:", e instanceof Error ? e.message : e);
      }
    });
  }

  // ── 2026-09-20 竹内「お客さん毎に送った物件のテーブル作ってそこから読み取れるようにすれば良いのでは。
  //   その画像の読み込みに限定して deepseek V4.1 Flash のモデルを使う」──────────────────
  //   スタッフが手で送った画像は今まで1枚も物件に直せていなかった（直近30日 1,624枚中 24枚＝1%）。
  //   ブレインは sent_properties / sent_image_properties からしか物件を知らないので、
  //   画像だけで物件を送ると**ブレインが物件を1件も知らないまま文を書く**（文のすれ違いの元）。
  //   → 送信が終わった後（after）に画像を読み、**既知の物件名と照合できた物だけ**記録する。
  //     送信そのものは待たせない。失敗しても送信には影響しない。
  //   実測（スタッフの実画像10枚）: 10/10 読めて 10/10 照合を通過・月$2.02。
  //     誤読も照合で直った（「スプレンディッド堀江」→ スプランディッド堀江）
  // 2026-09-22: まとめて送った時は1枚ずつ同じ処理をする（物件名の読み取り・資料の中身の読み取り）
  const sentImageList = batchImages.length > 0 ? batchImages : image_url ? [image_url] : [];
  if (sentImageList.length > 0 && conversation_id) for (const image_url of sentImageList) {
    after(async () => {
      try {
        const [{ recordSentImageProperty }, { ensureImageDetail }] = await Promise.all([
          import("@/app/lib/sent-image-record"),
          import("@/app/lib/image-detail-store"),
        ]);
        // 2026-09-20 竹内「お客さんに送った画像の中でも物件オススメで送ったと区別できるようにする」:
        //   source に**どの経路で送ったか**を入れる。後で「この物件はオススメで送った」と数えられる。
        //     aix:property_recommendation … AIX【物件オススメ】で送った
        //     aix:property_send           … AIX【物件ピックアップ】で送った
        //     aix:estimate_sheet          … AIX【見積書送る】で送った
        //     staff_image                 … スタッフが手で送った
        //   （従来の "vision" は extract-property-info＝物件出しツール経由）
        const src = origin === "aix" && typeof aix_type === "string" && aix_type.trim()
          ? `aix:${aix_type.trim()}`
          : "staff_image";
        // 2026-09-22 竹内「やる」: 物件名・号室の読み取りは recordSentImageProperty の1回だけ
        //   （旧は extract-property-info と ここの2か所で同じ画像を DeepSeek で読んでいた）。
        //   資料の中身の読み取り（ensureImageDetail）とは並べて動かす。どちらかが失敗してももう一方は残る
        const sentAtIso = new Date().toISOString();
        // 画面が確認の型を送った時だけ使う（画面は今 check_pattern を送っていない＝下の送った後の付け直しが主）
        const partCheckPattern: string | null = typeof check_pattern === "string" ? check_pattern : null;
        const [rec] = await Promise.all([
          recordSentImageProperty({ imageUrl: image_url, conversationId: conversation_id, source: src }),
          // 2026-11-22 作業員K2（#287・IMAGE_DETAIL_PART=on の時だけ・既定 off）: AIX の種類と確認の型から画像の部分（listing／interior／cost）を読み取りに渡す（行を書く時に一緒に入れる）
          ensureImageDetail(image_url, conversation_id, imageDetailPartOn() ? { part: partOfAixImage({ aixType: origin === "aix" ? aix_type : null, checkPattern: partCheckPattern }) } : undefined).catch((e) => {
            console.warn("[send-line-message] 資料の中身の読み取り失敗:", e instanceof Error ? e.message : e);
            return null;
          }),
        ]);
        // 2026-11-22 作業員G（#509 ③）: 物件の読みの値（facts）の空の欄を、同じ画像の書き写しの読み（image_details.lines）から埋める（上書きしない・LLM なし）。既定 off（SENT_FACTS_FROM_DETAIL=on）
        try {
          const { sentFactsFromDetailOn, factsPatchFromDetail } = await import("@/app/lib/sent-facts-from-detail");
          if (sentFactsFromDetailOn()) {
            const { supabase: sbF } = await import("@/app/lib/supabase-server");
            const [{ data: sipRow }, { data: det }] = await Promise.all([
              sbF.from("sent_image_properties").select("facts").eq("image_url", image_url).maybeSingle(),
              sbF.from("image_details").select("lines").eq("image_url", image_url).eq("kind", "property").limit(1).maybeSingle(),
            ]);
            const cur = (sipRow as { facts: Record<string, unknown> | null } | null);
            const lines = (det as { lines: string[] | null } | null)?.lines ?? null;
            if (cur && lines?.length) {
              const patch = factsPatchFromDetail(cur.facts, lines);
              if (Object.keys(patch).length) await sbF.from("sent_image_properties").update({ facts: { ...(cur.facts ?? {}), ...patch } }).eq("image_url", image_url);
            }
          }
        } catch (e) { console.warn("[send-line-message] 値の埋め直し失敗:", e instanceof Error ? e.message : e); }
        // 2026-11-21 作業員G（#448）: AIX で送った画像で物件が読み取れなかった（室内写真など）時は、同じ時の AIX の記録の物件名（1件だけの時）に結ぶ。
        //   AIX の記録（log-aix-usage）は送信の後に書かれることがあるので少し待つ。既定 off（SENT_IMAGE_AIX_ATTRIBUTE=on）
        // 2026-11-22 作業員K2（#287・IMAGE_DETAIL_PART=on の時だけ・画面は変えない＝統括役の決め 11/22）: 【物件確認した】の室内写真の部分（interior）を、
        //   送った後に同じ会話の AIX の記録（aix_usage_logs.check_pattern）から付け直す。生成の記録（aix_generate_log）は室内写真の型では書かれない（route が先に返す）＝AIX の記録を読む。
        //   AIX の記録は送信の後に書かれることがある＝G の #448 と同じく少し待つ。読み取りの行（kind=property・part 空）がある時だけ書く（先に行を作らない）
        //   下の G の待ち（最大30秒）と並べて走らせる（読み取り80秒＋待ち30秒＜ maxDuration 120 を崩さない）
        const partFix = (async () => { if (imageDetailPartOn() && !partCheckPattern && origin === "aix" && aix_type === "property_check_result") {
          const { supabase: sbPart } = await import("@/app/lib/supabase-server");
          for (const waitMs of [10_000, 20_000]) {
            await new Promise((r) => setTimeout(r, waitMs));
            const { data: ul } = await sbPart.from("aix_usage_logs").select("check_pattern").eq("conversation_id", conversation_id).eq("aix_type", "property_check_result")
              .gte("created_at", new Date(Date.parse(sentAtIso) - 10 * 60_000).toISOString()).order("created_at", { ascending: false }).limit(1);
            const cp = ((ul ?? []) as Array<{ check_pattern?: string | null }>)[0]?.check_pattern ?? null;
            if (!cp) continue;
            const pt = partOfAixImage({ aixType: "property_check_result", checkPattern: cp });
            if (pt) await sbPart.from("image_details").update({ part: pt }).eq("image_url", image_url).eq("kind", "property").is("part", null);
            break;
          }
        } })().catch((e) => console.warn("[send-line-message] 画像の部分の付け直し失敗:", e instanceof Error ? e.message : e));
        // 2026-11-24 作業員L（#672・SENT_IMAGE_FACT 既定 off）: 照合できた手の画像の送付を行動台帳の物件の送付に残し、約束の【必ず】の行を閉じる（app/lib/sent-facts.ts の説明）
        try {
          const sf = await import("@/app/lib/sent-facts");
          // 2026-12-06 作業員D: その会話の段で読む（SENT_IMAGE_FACT を yuma・pct で上げられる）
          const sfOn = await (await import("@/app/lib/staged-conv-server")).withConversationStage(conversation_id, () => sf.sentImageFactOn());
          const entry = sfOn ? sf.staffImageSentEntry({ source: src, matched: rec.matched, sentProperties: rec.sentProperties, propertyName: rec.propertyName, roomNo: rec.roomNo }) : null;
          if (entry) await sf.recordStaffImageSentFact({ conversationId: conversation_id, sentAt: sentAtIso, entry });
        } catch (e) { console.warn("[send-line-message] 手の画像の送付の記録失敗:", e instanceof Error ? e.message : e); }
        if (!rec.matched && src.startsWith("aix:")) {
          const { attributeSentImageFromAixLog } = await import("@/app/lib/sent-image-aix-attribute-server");
          const { sentImageAixAttributeOn } = await import("@/app/lib/sent-image-aix-attribute");
          if (sentImageAixAttributeOn()) {
            const { supabase } = await import("@/app/lib/supabase-server");
            // 読み取り（最大80秒）＋待ち30秒＜ maxDuration 120・間に合わない物は夜の backfill-sent-image-aix-attribute で埋める
            for (const waitMs of [10_000, 20_000]) {
              await new Promise((r) => setTimeout(r, waitMs));
              const res = await attributeSentImageFromAixLog(supabase, { imageUrl: image_url, conversationId: conversation_id, source: src, sentAt: sentAtIso });
              if (res !== "no_match") break;
            }
          }
        }
        await partFix;
      } catch (e) {
        console.warn("[send-line-message] 画像の物件読み取り失敗:", e instanceof Error ? e.message : e);
      }
    });
  }
  // 2026-11-21 作業員G（#461 案3）: 手でまとめて送った束の、文字の無い室内写真を同じ束の資料の物件に結ぶ（LLM なし・sent-batch-photo.ts）。
  //   1枚ずつの読み（上の after・最大80秒）が終わるのを待ってから、束の記録を読んで物件がちょうど1つの時だけ結ぶ。既定 off（SENT_BATCH_PHOTO_ATTRIBUTE=on）
  if (batchImages.length >= 2 && conversation_id && origin !== "aix") {
    after(async () => {
      try {
        const { sentBatchPhotoAttributeOn, batchPhotoAttribution } = await import("@/app/lib/sent-batch-photo");
        if (!sentBatchPhotoAttributeOn()) return;
        await new Promise((r) => setTimeout(r, 90_000));
        const { supabase: sbB } = await import("@/app/lib/supabase-server");
        const { data } = await sbB.from("sent_image_properties").select("image_url, property_name, room_no").in("image_url", batchImages);
        const byUrl = new Map(((data ?? []) as Array<{ image_url: string; property_name: string | null; room_no: string | null }>).map((r) => [r.image_url, r]));
        const links = batchPhotoAttribution(batchImages.map((u) => ({ url: u, propertyName: byUrl.get(u)?.property_name ?? null, roomNo: byUrl.get(u)?.room_no ?? null })));
        for (const l of links) {
          await sbB.from("sent_image_properties").upsert(
            { image_url: l.url, conversation_id, property_name: l.propertyName, room_no: l.roomNo, source: "batch_sheet", channel: "staff_image" },
            { onConflict: "image_url", ignoreDuplicates: true },
          );
        }
        console.log(JSON.stringify({ tag: "sent-batch-photo", conversationId: conversation_id, images: batchImages.length, linked: links.length }));
      } catch (e) {
        console.warn("[send-line-message] 束の写真の物件結び失敗:", e instanceof Error ? e.message : e);
      }
    });
  }
  // 2026-11-05 作業員1（案3'・竹内さんの決まり「読み取りは必ず DeepSeek」の中で）: この会話で前に読めなかった送付の画像（72時間・最大3枚）を DeepSeek で読み直して
  //   送った物件の記録を埋める（今回送った画像は上で読むので外す）。LINE には何も送らない。止める SENT_IMAGE_REREAD=off
  if (sentImageList.length > 0 && conversation_id) {
    after(async () => {
      try {
        const { runSentImageReread } = await import("@/app/lib/sent-image-reread-server");
        await runSentImageReread({ conversationId: conversation_id, limit: 3, excludeUrls: sentImageList });
      } catch (e) {
        console.warn("[send-line-message] 前の送付の画像の読み直し失敗:", e instanceof Error ? e.message : e);
      }
    });
  }

  // スタッフ送信メッセージに「物件ピックアップ・お送り」フレーズ → 物件出しタスク自動作成 + ステータス変更
  if (message) {
    // 「ご査収ください」はAIX物件ピックアップしたの完了文に含まれる→実際の送信であり予告ではないので除外
    const isActualSend = message.includes("ご査収ください");

    // 実際に物件を送った → pending の property_send タスクをサーバー側でも自動完了（安全網）
    if (isActualSend) {
      after(async () => {
        try {
          const { data: convRow } = await supabase
            .from("conversations")
            .select("id")
            .eq("line_user_id", line_user_id)
            .eq("account", accountKey)
            .maybeSingle();
          if (!convRow?.id) return;
          const { data: pendingTask } = await supabase
            .from("line_tasks")
            .select("id")
            .eq("conversation_id", convRow.id as string)
            .eq("task_type", "property_send")
            .eq("status", "pending")
            .maybeSingle();
          if (pendingTask?.id) {
            const baseUrl = process.env.NEXT_PUBLIC_BASE_URL ?? "https://sumora-ai-ui.vercel.app";
            fetch(`${baseUrl}/api/line-tasks/complete`, {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${process.env.INTERNAL_API_SECRET ?? ""}`,
              },
              body: JSON.stringify({ id: pendingTask.id }),
            }).catch(() => {});
          }
        } catch {}
      });
    }

    // 2026-09-12 竹内（あや事例）: 「お部屋お送り頂きますと…御見積させて頂きます」（お客様が送る側）・「お部屋お送りいただきありがとうございます」
    //   でも「お部屋お送り」のキーワードに当たり物件ピックアップのやることが作られていた。キーワード検知を別判断にせず、
    //   ブレインの約束の判定（行動台帳 classifyStaffTextForLedger の pickup_declared）と同じ判定で作る（旧 STAFF_SEND_KEYWORDS は削除）
    //   「新着が出次第お送り」の条件付きの約束は、いつ届けるか決まっていないのでやることを作らない（ブレインの約束→AIX と同じ扱い）
    // 2026-09-14: 1通に複数の行為があっても拾う（「御見積書を作成しお送り＋お部屋ピックアップさせて頂きます」のピックアップの約束・ゆうこ事例）
    const sendEntry = classifyStaffTextFacts(message, null).find((e) => e.kind === "pickup_declared") ?? null;
    const triggered = !isActualSend && sendEntry?.kind === "pickup_declared"
      && !/(?:新着|募集|出|見つかり)(?:が)?(?:出)?次第/.test(sendEntry.evidence ?? "");
    if (triggered) {
      after(async () => {
        try {
          const { data: convRow } = await supabase
            .from("conversations")
            .select("id, customer_name, status")
            .eq("line_user_id", line_user_id)
            .eq("account", accountKey)
            .maybeSingle();
          if (!convRow?.id) return;

          const { data: existing } = await supabase
            .from("line_tasks")
            .select("id")
            .eq("conversation_id", convRow.id as string)
            .eq("task_type", "property_send")
            .eq("status", "pending")
            .maybeSingle();

          // タスク未作成の場合のみ: タスク作成 + ステータス昇格 + 要対応 + 通知
          // 2026-10-08 竹内さんの決定1「タスクは、ブレインの判断（AIX要対応）から作る形に一本化する」:
          //   スタッフの送信の語ではやること（line_tasks）を作らない・要対応（is_flagged）も立てない。
          //   この送信の後のブレイン（下の runBrainWithFollowups・promise:pickup）が約束を読んで やること を置く（brain-attention brainTaskTypes）。
          //   段階の昇格（ヒアリング→物件提案中）は「次にやる事」ではないので今まで通り。戻す: BRAIN_TASKS_ONLY=off
          const legacyTask = !flagOn(process.env.BRAIN_TASKS_ONLY);
          if (!existing?.id) {
            const currentStatus = (convRow.status as string) ?? "";
            const earlyStatuses = ["hearing", "first_reply", "condition_hearing", "availability_check"];
            const customerName = (convRow.customer_name as string) ?? "お客様";

            await Promise.all([
              legacyTask
                ? supabase.from("line_tasks").insert({
                    conversation_id: convRow.id as string,
                    task_type: "property_send",
                    customer_name: customerName,
                    status: "pending",
                  })
                : Promise.resolve(null),
              // ヒアリング段階なら物件提案中に昇格、それ以外でも is_flagged=true（旧）
              earlyStatuses.includes(currentStatus)
                ? supabase.from("conversations")
                    .update(legacyTask ? { status: "proposing", is_flagged: true } : { status: "proposing" })
                    .eq("id", convRow.id as string)
                : legacyTask
                  ? supabase.from("conversations")
                      .update({ is_flagged: true })
                      .eq("id", convRow.id as string)
                  : Promise.resolve(null),
            ]);

            // H2: タスク起因のステータス昇格を stage_history に記録
            if (earlyStatuses.includes(currentStatus)) {
              await supabase.from("conversation_stage_history").insert({
                conversation_id: convRow.id as string,
                from_status: currentStatus || null,
                to_status: "proposing",
                trigger: "staff_reply",
              });
            }

            // 旧「🏠【物件出し開始】〇〇さんへの物件ピックアップを開始しました」は 2026-09-12 に廃止。
            //   同じ送信でブレインが宣言→AIX【物件ピックアップした】を判断し、AIX要対応（〇〇さん → AIX【物件ピックアップした】）として
            //   売上番長グループへ届くため（二重通知になる）。条件付き（出次第）の宣言は AIX要対応にならない
            void customerName;
          }
        } catch {}
      });
    }
  }

  // 2026-09-12 竹内「見積書送る宣言したら AIX 見積書送る をセット。LINE グループにアナウンスするまでがセット」:
  //   スタッフが見積書・物件ピックアップを宣言した送信の直後にブレインを分析し直す（顧客の新着が無くても forceIncremental）。
  //   ブレインが「未履行の宣言 → それを履行する AIX」（aix-task-link.resolveStaffPromiseAix）と判断 → AIX要対応に登録・
  //   売上番長グループへ「〇〇さん → AIX【見積書送る】」。宣言の判定は行動台帳と同じ classifyStaffTextForLedger
  // 2026-09-27 竹内「返信の本文で AIX の仕事を済ませた時は自動で済み」: 通常の返信（AIX の本文でない）が pending の AIX要対応の仕事を
  //   済ませていれば完了（✅ 返信で済み）にする（判定 aix-item-cleanup.staffTextFulfillsAixItem）。
  //   下の宣言の再分析（ブレインが次の AIX を登録し直す）より先に済ませる＝同じ after の中で await してから再分析へ進む
  //   （順が逆だと、再分析の「同じ指示は再通知しない」に吸われた後に完了して、宣言の要対応が消える）
  const completeByText = async (cid: string | null, o: { advanceQueue?: boolean } = {}): Promise<void> => {
    if (!message || origin === "aix" || !cid) return;
    try {
      const { completeAixActionItemByStaffText } = await import("@/app/lib/aix-action-items");
      const done = await completeAixActionItemByStaffText(cid, message, sentAtIsoForFacts);
      // 2026-10-09: 返信の本文で要対応を済ませた → 残りの約束の次の AIX要対応を立てる（約束の送信の後はブレインの再分析が立てるので呼ばない・戻す PROMISE_QUEUE=off）
      if (done && o.advanceQueue) {
        const { advancePromiseQueue } = await import("@/app/lib/promise-queue-server");
        await advancePromiseQueue(cid, { trigger: "staff_text", sentText: message, sentAt: sentAtIsoForFacts });
      }
    } catch (e) {
      console.warn("[send-line-message] complete aix item by staff text failed:", e instanceof Error ? e.message : e);
    }
  };
  if (message) {
    const promiseEntry = classifyStaffTextFacts(message, null).find((e) => e.status === "promised" && (e.kind === "estimate_declared" || e.kind === "pickup_declared" || e.kind === "confirmation_promised")) ?? null;
    if (!(promiseEntry?.status === "promised") && origin !== "aix") {
      after(async () => {
        let cid = conversation_id ?? null;
        if (!cid) {
          const { data: convRow } = await supabase.from("conversations").select("id").eq("line_user_id", line_user_id).eq("account", accountKey).maybeSingle();
          cid = (convRow?.id as string | undefined) ?? null;
        }
        await completeByText(cid, { advanceQueue: true });
      });
    }
    // 2026-09-12 竹内（Sさん事例）: 募集状況等の確認の宣言（「お送り頂きました物件、募集状況確認させて頂きます」）も対象
    //   → ブレインが AIX【物件確認した】をセット（お客様から確認の依頼があった時だけ・aix-task-link.resolveStaffPromiseAix）
    if (promiseEntry?.status === "promised" && (promiseEntry.kind === "estimate_declared" || promiseEntry.kind === "pickup_declared" || promiseEntry.kind === "confirmation_promised")) {
      const sentAtIso = new Date(Date.now() - 60_000).toISOString();
      after(async () => {
        try {
          const { data: convRow } = await supabase
            .from("conversations").select("id")
            .eq("line_user_id", line_user_id).eq("account", accountKey).maybeSingle();
          if (!convRow?.id) return;
          const cid = convRow.id as string;
          // 宣言と同じ通に報告もある（「募集終了…／他のお部屋も確認させて頂きます」）→ 先に今の要対応を済みにしてから再分析で登録し直す
          await completeByText(cid);
          // 画面（page.tsx）がこの送信を messages に保存するのを待つ（ブレインが宣言を読めるように・最大15秒）
          for (let i = 0; i < 8; i++) {
            const { data: saved } = await supabase
              .from("messages").select("id")
              .eq("conversation_id", cid).eq("sender", "staff").gte("created_at", sentAtIso)
              .limit(1);
            if (saved && saved.length > 0) break;
            await new Promise((r) => setTimeout(r, 2000));
          }
          await new Promise((r) => setTimeout(r, 2000)); // 会話行の更新（updated_at）が落ち着いてから分析（ウォーターマーク競合を避ける）
          // 2026-10-22: 募集状況の確認・見積書の約束だけで次の AIX がはっきり決まる時は Sonnet を呼ばず決まった計算で要対応を立てる
          //   （既定 OFF・BRAIN_POSTSEND_CHEAP=on・試算 scripts/audit-brain-postsend-value.ts）。分からない時・失敗した時は今まで通りブレイン
          const { tryPostSendCheap } = await import("@/app/lib/brain-postsend-cheap-server");
          if (await tryPostSendCheap(cid, message, new Date(Date.parse(sentAtIso) + 60_000).toISOString()).catch((e) => {
            console.warn("[send-line-message] postsend cheap failed:", e instanceof Error ? e.message : e);
            return false;
          })) return;
          // 2026-09-24 竹内「22時〜9時のお客さんは分析せず」: スタッフの宣言送信は夜も動かす（origin: staff・費用は人の操作回数で有界）
          await runBrainWithFollowups(cid, undefined, { forceIncremental: true, origin: "staff" });
        } catch (e) {
          console.warn("[send-line-message] brain after staff promise failed:", e instanceof Error ? e.message : e);
        }
      });
    }
  }

  // Fire-and-forget: 返信後の顧客反応を計測開始（reply_engagement_signals）
  // 時間閾値なし — 顧客の次の返信が来た時点で line-webhook 側が resolve する
  after(async () => {
    try {
      const { data: convRow } = await supabase
        .from("conversations")
        .select("id")
        .eq("line_user_id", line_user_id)
        .eq("account", accountKey)
        .maybeSingle();
      if (!convRow?.id) return;
      // 2026-09-27 竹内: テスト用の会話（YUMA）は返信後の反応の計測（学習の材料）に入れない
      if (isTestConversation(convRow.id as string)) return;
      await supabase.from("reply_engagement_signals").insert({
        conversation_id: convRow.id as string,
        staff_sent_at: new Date().toISOString(),
        signal_type: "pending",
      });
    } catch {
      // 計測失敗は送信成功に影響させない
    }
  });

  return NextResponse.json({ ok: true, account: accountKey, sentMessageIds });
}
