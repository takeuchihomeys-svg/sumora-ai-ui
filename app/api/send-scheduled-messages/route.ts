import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/app/lib/supabase-server";
import { newerCustomerMessageAfter, newerSubstantiveCustomerMessageAfter, staleDraftGuardOn } from "@/app/lib/draft-supersede";
import { cronRetryKey, linePushIdem, sendIdempotencyOn } from "@/app/lib/send-idempotency";
import { withCronLog } from "@/app/lib/cron-log-wrap";

// Vercel Functions のタイムアウト上限（秒）— 最大100件のLINE push送信に余裕を持たせる
export const maxDuration = 300;

const ACCOUNT_KEY_MAP: Record<string, string> = {
  "イエヤス": "ieyasu",
  "ギガ賃貸": "giga",
  "スモラ":   "sumora",
};

function getToken(accountKey: string): string | undefined {
  switch (accountKey) {
    case "ieyasu": return process.env.LINE_IEYASU_CHANNEL_ACCESS_TOKEN;
    case "giga":   return process.env.LINE_GIGA_CHANNEL_ACCESS_TOKEN;
    case "hasu":   return process.env.LINE_HASU_CHANNEL_ACCESS_TOKEN;
    default:       return process.env.LINE_SUMORA_CHANNEL_ACCESS_TOKEN;
  }
}

function resolveAccountKey(account?: string): string {
  if (!account) return "sumora";
  const validKeys = ["ieyasu", "giga", "hasu", "sumora"];
  if (validKeys.includes(account)) return account;
  return ACCOUNT_KEY_MAP[account] ?? "sumora";
}

// 2026-10-23 送信の二重防止: 予約の行の id から決まる鍵（X-Line-Retry-Key・回数や時刻に依らない）を付ける。
//   定期処理が重なる・LINE の返事が10秒で切れて「失敗」にした行を送り直す時、前に届いていれば LINE は送らずに 409
//   （同じ鍵はもう受け付けた）と届いた通の id を返す → 届いている扱いで続ける（二重に届かない・24時間有効）。戻す SEND_IDEMPOTENCY=off
async function pushToLine(lineUserId: string, messages: unknown[], token: string, retryKey: string | null): Promise<string[]> {
  const r = await linePushIdem({
    token, to: lineUserId, messages, sendId: null, retryKey,
    // LINE APIハング時にmaxDuration(300秒)まで滞留するのを防ぐ
    timeoutMs: 10_000,
  });
  if (!r.ok) throw new Error(r.errorText || `LINE push failed: ${r.status}`);
  if (r.alreadySent) console.warn(JSON.stringify({ tag: "send-scheduled:retry-key-accepted", ids: r.sentMessageIds.length }));
  return r.sentMessageIds;
}

async function handleCronGET(req: NextRequest) {
  // Vercel Cron は Authorization: Bearer <CRON_SECRET> を送る
  // fail-closed: CRON_SECRET 未設定時も拒否（未認証実行を防ぐ）
  const cronSecret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization") ?? "";
  if (!cronSecret || auth !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const now = new Date().toISOString();

  // stale sending リカバリ（タイムアウトや前回クラッシュで stuck したものを回収）
  const staleThreshold = new Date(Date.now() - 15 * 60 * 1000).toISOString();
  await supabase
    .from("scheduled_messages")
    .update({ status: "failed", error: "stale sending (timeout recovery)" })
    .eq("status", "sending")
    .lt("updated_at", staleThreshold);

  const { data: pending, error: fetchErr } = await supabase
    .from("scheduled_messages")
    .select("*")
    .eq("status", "pending")
    .lte("scheduled_at", now)
    .order("scheduled_at", { ascending: true })
    .limit(100);

  if (fetchErr) return NextResponse.json({ error: fetchErr.message }, { status: 500 });
  if (!pending?.length) return NextResponse.json({ ok: true, processed: 0 });

  let processed = 0;

  for (const msg of pending) {
    try {
      // アトミッククレーム: 並行実行での二重送信を防止
      const { data: claimed, error: claimErr } = await supabase
        .from("scheduled_messages")
        .update({ status: "sending", updated_at: new Date().toISOString() })
        .eq("id", msg.id as string)
        .eq("status", "pending")
        .select("id");
      if (claimErr) {
        // クレーム失敗（例: CHECK制約違反）を握り潰さず可視化する。
        // failed 化すればUIの失敗通知フローに乗り、pending のまま永久スキップされる事態を防ぐ
        console.error("[send-scheduled] claim失敗:", claimErr.message, "id:", msg.id);
        await supabase
          .from("scheduled_messages")
          .update({ status: "failed", error: `claim failed: ${claimErr.message}` })
          .eq("id", msg.id as string)
          .eq("status", "pending");
        continue;
      }
      if (!claimed?.length) continue;

      // 2026-09-21 竹内「LINEのグループにおくるはずが個人のLINEにおくらないように」:
      //   予約送信も即時送信と同じ関門を通す（会話の宛先と違う・送信停止の会話 → 送らずに失敗にする）
      // 2026-10-20 竹内さん（P1 f9d261d4・アカウントの取り違え）: 予約の行のアカウントと会話のアカウントが違えば送らない・会話のアカウントで送る
      //   （send-account.checkSendAccount・戻す SEND_ACCOUNT_GATE=off）
      let convAccount: string | null = null;
      let autoSendConv = false;
      {
        const { checkSendTarget } = await import("@/app/lib/line-target");
        const { data: convRows } = msg.conversation_id
          ? await supabase.from("conversations").select("line_user_id, send_blocked_reason, auto_send_enabled, account").eq("id", msg.conversation_id as string).limit(1)
          : { data: [] as unknown[] };
        const conv = ((convRows ?? [])[0] as { line_user_id: string | null; send_blocked_reason: string | null; auto_send_enabled?: boolean | null; account?: string | null } | undefined) ?? null;
        autoSendConv = conv?.auto_send_enabled === true;
        const check = checkSendTarget(msg.line_user_id as string, conv);
        if (!check.ok) throw new Error(`送信を止めました: ${check.message}`);
        convAccount = conv?.account ?? null;
      }
      const { checkSendAccount, sendAccountGateEnabled } = await import("@/app/lib/send-account");
      const acctCheck = sendAccountGateEnabled(process.env) ? checkSendAccount(msg.account as string | undefined, convAccount) : null;
      if (acctCheck && !acctCheck.ok) {
        console.warn(JSON.stringify({ tag: "send-scheduled:account-mismatch", id: msg.id, requested: acctCheck.requested, conversation: acctCheck.conversation }));
        throw new Error(`送信を止めました: ${acctCheck.message}`);
      }

      // 2026-10-20 竹内さん（設計知見 P1 54ec8c71「返信を送る前にお客様から新しい LINE が来たら、その新しい発言に返信する」）:
      //   自動返信（auto-reply-dispatch が下書きを積む・待ち時間の後に送る）は、積んだ後にお客様の新しい発言が届いていたら送らない（古い下書き）。
      //   取り消し（cancelled）にするだけ＝新しい発言で作り直した下書きを dispatch が次に積む。本番 60日で自動の会話の予約 7件中 2件が新しい発言の後に送られていた。
      //   自動の会話（auto_send_enabled）の AIX 以外の予約だけ。手で予約した文は下（止めて知らせる）。戻す STALE_DRAFT_GUARD=off
      if (staleDraftGuardOn() && autoSendConv && !(msg.is_aix as boolean | null) && msg.conversation_id) {
        const newerAt = await newerCustomerMessageAfter(msg.conversation_id as string, msg.created_at as string);
        if (newerAt) {
          await supabase.from("scheduled_messages")
            .update({ status: "cancelled", error: "superseded: 予約の後にお客様から新しい LINE（古い下書きは送らない）" })
            .eq("id", msg.id as string).eq("status", "sending");
          console.log(JSON.stringify({ tag: "auto-reply:stale-cancelled", conversationId: msg.conversation_id, scheduledId: msg.id, createdAt: msg.created_at, newerAt }));
          continue;
        }
      }
      // 2026-10-20 竹内さん（作る人の質問への答え・おすすめ）: 手で予約した文も、予約の後にお客様の新しい発言が届いていたら送らずに止め、スタッフに知らせる。
      //   status=failed（画面の30秒ごとの見回りが「⚠️ 予約送信が失敗しました: …」で知らせる・朝の報告の失敗数にも出る）＋分かる理由の文。
      //   自動の会話（上）以外・AIX 以外・文のある予約だけ（画像だけの予約は止めない＝画面の送信と同じ）。短いお礼・了承だけの発言では止めない（isTrivialAckText）。
      //   戻す STALE_MANUAL_SCHEDULE_GUARD=off（STALE_DRAFT_GUARD=off でも止まる）
      if (staleDraftGuardOn() && (process.env.STALE_MANUAL_SCHEDULE_GUARD ?? "").trim().toLowerCase() !== "off"
        && !autoSendConv && !(msg.is_aix as boolean | null) && msg.conversation_id && String(msg.text ?? "").trim()) {
        const newer = await newerSubstantiveCustomerMessageAfter(msg.conversation_id as string, msg.created_at as string);
        if (newer) {
          await supabase.from("scheduled_messages")
            .update({ status: "failed", error: "予約の後にお客様から新しい LINE が届いたため送っていません。新しい発言を確かめて、送り直すか予約し直してください" })
            .eq("id", msg.id as string).eq("status", "sending");
          console.log(JSON.stringify({ tag: "scheduled:manual-stale-stopped", conversationId: msg.conversation_id, scheduledId: msg.id, createdAt: msg.created_at, newerAt: newer.at }));
          continue;
        }
      }

      const accountKey = acctCheck?.ok && acctCheck.source === "conversation" && acctCheck.key ? acctCheck.key : resolveAccountKey(msg.account as string | undefined);
      const token = getToken(accountKey);
      if (!token) throw new Error(`LINE token not configured: ${accountKey}`);

      const imageUrls: string[] = Array.isArray(msg.image_urls) ? (msg.image_urls as string[]) : [];
      const text: string = (msg.text as string) || "";
      // 2026-10-02 竹内「監視が防げる部分」: 予約・自動返信も即時送信と同じ最後の網（JSON・コードの名残・テストの印は送らずに失敗にする）
      {
        const { detectOutgoingResidue, describeOutgoingResidue } = await import("@/app/lib/outgoing-residue");
        const residue = detectOutgoingResidue(text);
        if (residue.length) throw new Error(`送信を止めました: ${describeOutgoingResidue(residue)}`);
      }
      const sentAt = new Date();

      // 画像送信（1枚ずつ）・鍵は行の id ＋何枚目（同じ行を2回送っても同じ鍵）
      const keyOn = sendIdempotencyOn();
      const rowKey = (part: string) => (keyOn ? cronRetryKey("scheduled_messages", `${msg.id as string}\u0001${part}`) : null);
      let firstImageLineId: string | null = null;
      for (let i = 0; i < imageUrls.length; i++) {
        const ids = await pushToLine(msg.line_user_id as string, [
          { type: "image", originalContentUrl: imageUrls[i], previewImageUrl: imageUrls[i] },
        ], token, rowKey(`img${i}`));
        if (i === 0) firstImageLineId = ids[0] ?? null;
      }

      // テキスト送信
      let textLineId: string | null = null;
      if (text) {
        textLineId = (await pushToLine(msg.line_user_id as string, [{ type: "text", text }], token, rowKey("text")))[0] ?? null;
      }

      // messages テーブルに記録
      // AIXフラグ引き継ぎ: scheduled_messages.is_aix → messages.is_aix_generated（nullの場合も明示的に false）
      const isAixGenerated: boolean = (msg.is_aix as boolean | null | undefined) ?? false;
      if (imageUrls.length > 0) {
        const imageUrlData = imageUrls.length === 1 ? imageUrls[0] : JSON.stringify(imageUrls);
        const { error: imgInsertErr } = await supabase.from("messages").insert({
          conversation_id: msg.conversation_id,
          sender: "staff",
          text: "[画像]",
          image_url: imageUrlData,
          created_at: sentAt.toISOString(),
          is_aix_generated: isAixGenerated,
          ...(firstImageLineId ? { line_message_id: firstImageLineId } : {}),
        });
        if (imgInsertErr) {
          console.error("[send-scheduled] 画像message記録失敗（LINE送信は成功）:", imgInsertErr.message, "id:", msg.id);
        }
      }
      if (text) {
        const textAt = imageUrls.length > 0 ? new Date(sentAt.getTime() + 1000) : sentAt;
        const { error: textInsertErr } = await supabase.from("messages").insert({
          conversation_id: msg.conversation_id,
          sender: "staff",
          text,
          created_at: textAt.toISOString(),
          is_aix_generated: isAixGenerated,
          ...(textLineId ? { line_message_id: textLineId } : {}),
        });
        if (textInsertErr) {
          console.error("[send-scheduled] message記録失敗（LINE送信は成功）:", textInsertErr.message, "id:", msg.id);
        }
      }

      // 2026-09-16 竹内「今日約束した事はカレンダーに【必ず】」: 予約で送った本文で約束のカレンダーを同期する
      //   （AIX の予約は予約時点で閉じない → ここで閉じる。手打ちの予約に約束があれば行を作る）
      if (text && msg.conversation_id) {
        try {
          const { syncPromiseCalendarFromText } = await import("@/app/lib/sent-facts");
          await syncPromiseCalendarFromText({ conversationId: msg.conversation_id as string, text, sentAt: sentAt.toISOString() });
        } catch (e) {
          console.warn("[send-scheduled] promise calendar sync failed:", e instanceof Error ? e.message : e);
        }
      }

      // conversations 更新
      const lastText = text || (imageUrls.length > 0 ? "[画像]" : "");
      const { error: convUpdateErr } = await supabase
        .from("conversations")
        // B6(Fable5): suggested_aix_meta も同時クリア（送信済み後の陳腐化した「次アクション」表示を防ぐ）
        .update({ last_message: lastText, last_sender: "staff", updated_at: sentAt.toISOString(), ai_draft: null, suggested_aix_meta: null })
        .eq("id", msg.conversation_id as string);
      if (convUpdateErr) {
        console.error("[send-scheduled] conversations更新失敗:", convUpdateErr.message, "id:", msg.id);
      }

      const { error: sentErr } = await supabase.from("scheduled_messages").update({ status: "sent" }).eq("id", msg.id as string);
      if (sentErr) {
        // LINE送信は成功済み。DBステータス更新が失敗しても "failed" にしない（次回Cronで重複送信されるのを防ぐ）
        console.error("[send-scheduled] status更新失敗（LINE送信は成功）:", sentErr.message, "id:", msg.id);
      }
      processed++;
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      await supabase.from("scheduled_messages").update({ status: "failed", error: errMsg }).eq("id", msg.id as string);
    }
  }

  return NextResponse.json({ ok: true, processed });
}

// 2026-12-23 統括役: vercel.json の cron なのに cron_run_logs に記録が無く、止まっても誰も気づけなかった（改善の流れの点検の20行目・KB ec8cb2ad）。
//   記録だけ・動きは変えない（止める CRON_LOG_WRAP=off）。毎分の仕事なので失敗の時と毎時0分の回だけ書く（hourly）
export const GET = withCronLog("send-scheduled-messages", handleCronGET, { hourly: true });
