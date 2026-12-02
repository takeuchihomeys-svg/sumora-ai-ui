// app/lib/sent-facts.ts
// こちらが送ったこと・約束したことの「送信時の記録」（sent_facts）と、内覧の記録（viewing_history）を書く・読む。
// 2026-09-14 竹内「自分が送った内容を記憶して次の解析に引き継げるように。送った内容や AIX ボタンのどこ送ったか等は鮮度の高い部分」:
//   根本原因（設計知見「【根本原因】送った内容は送った時に記録せず、毎回本文から推測し直していた」）:
//   ・手打ちの送信（30日で47%）は何をしたかの記録が無く、毎回本文を正規表現で読み直していた（1通1分類・1通単位の時制で誤る）
//   ・AIX 待ち合わせ場所は画面で入力した日付・時刻が記録に渡らず、内覧の記録（viewing_history）も作られなかった（29回中7回）。
//     既存の最新の未完了行に物件名を上書きし「9/10 15:00 メゾン加美北 予定」のような誤った記録を作っていた
//   → 送った時（一番よく知っている所）に構造化して1回書く。行動台帳（action-ledger）は記録を一次証拠にし、本文の読み直しは記録前の古いメッセージだけ
import { supabase } from "@/app/lib/supabase-server";
import { calendarDonePatch } from "@/app/lib/calendar-done-at";
import { classifyStaffTextFacts, aixLedgerKind, aixTextPromises, extractViewingAppointment, appointmentFromMeetingInput, appointmentYmd, confirmObjectOf, confirmTopicForCheckPattern, fillConfirmObjectFromCustomer, isConfirmPartyObject, type RecordedFact, type ViewingAppointment, type LedgerEntry } from "@/app/lib/action-ledger";
// 2026-09-16 竹内「今日約束した事はカレンダーに【必ず】と入れて、お客さん名と要件を入れる（AIX と合わせて）」
import { promiseEventRows, planPromiseInsert, planPromiseCompletion, planEstimateCarryOver, PROMISE_MUST_MARK } from "@/app/lib/promise-calendar";
// 2026-09-26 お客様の状況（customer-state）: 見積の物件名を本文の【】から・申込の案内の物件をこちらの本文の「〇〇号室お申込み」から（純関数は customer-state に1つ）
import { estimateNamesFromText, applicationPropertyFromText } from "@/app/lib/customer-state";
// 2026-10-08 竹内さん「連絡する期間を約束したらカレンダーに入れる」: 送った文の連絡の日の約束（contact-promise）を同じカレンダーの【必ず】の行に
import { syncContactPromiseCalendar } from "@/app/lib/contact-promise-server";
// 2026-10-13 P1 0593a0aa: 【必ず】の確認の約束の物件名をブレイン基準に
import { applyBrainToPromiseEntries, brainPickFromMetas, brainPropertyDisplayEnabled, promiseBrainContext } from "@/app/lib/brain-property-display";
const deliveredOf = (entries: ReadonlyArray<{ kind: string; status: string }>) => entries.some((e) => e.status === "done" && (e.kind === "properties_sent" || e.kind === "estimate_sent"));

type FactRow = RecordedFact & { conversation_id: string };
type FactLike = Pick<LedgerEntry, "kind" | "status" | "evidence" | "detail">;

/**
 * 約束をカレンダーに【必ず】で置く／履行した送信で完了にする（送信時の記録と同じ一次証拠から・決定論）。
 *   ・実行（物件送付・御見積書送付・確認結果の報告）→ その約束の未完了の【必ず】行を完了に
 *   ・約束（ピックアップ・見積書・確認）→ 同じ要件の未完了が無ければ「お客様名 要件」の行を約束した日に置く
 *   【必ず】の行は calendar-auto-complete（時刻経過の自動完了）の対象外＝履行するまで残る（連絡漏れが見える）
 */
export async function syncPromiseCalendar(o: { conversationId: string; entries: ReadonlyArray<FactLike>; sentAt: string; /** 送った本文（【必ず】の物件名をブレイン基準にする時の安全の線に使う） */ text?: string | null }): Promise<void> {
  try {
    // checkPattern: AIX【確認した（条件・交渉）】の種類（入居時期・保証会社…）。どの約束を閉じるかは本文の先頭語よりこちらが確か（𝒮❦ 事例）
    const done = o.entries.filter((e) => e.status === "done").map((e) => ({ kind: e.kind, object: e.detail?.object ?? null, checkPattern: e.detail?.checkPattern ?? null, propertyNames: e.detail?.propertyNames ?? null })); // 2026-11-23 作業員L（#652）: 物件名は PROMISE_CALENDAR_CLOSE_WIDE=on の時だけ使う
    const hasPromise = o.entries.some((e) => e.status === "promised");
    if (done.length === 0 && !hasPromise) return;
    const { data: open } = await supabase.from("calendar_events").select("id, event_type, notes, is_done")
      .eq("conversation_id", o.conversationId).eq("is_done", false).like("notes", `${PROMISE_MUST_MARK}%`).limit(50);
    const openRows = (open ?? []) as Array<{ id: number; event_type: string | null; notes: string | null; is_done: boolean | null }>;
    const closeIds = planPromiseCompletion(done, openRows);
    // 2026-12-02 作業員L 2代目（#69・PROMISE_ESTIMATE_KEEP_ALT・既定 off＝空）: 募集終了・別のお部屋の報告で、御見積書の約束を閉じずに「別のお部屋」の見積として残す
    for (const c of planEstimateCarryOver(done, openRows)) {
      const { error } = await supabase.from("calendar_events").update({ notes: c.notes }).eq("id", c.id);
      if (error) console.warn("[sent-facts] promise calendar carry-over failed:", error.message);
    }
    if (closeIds.length > 0) {
      const { error } = await supabase.from("calendar_events").update(calendarDonePatch(true)).in("id", closeIds);
      if (error) console.warn("[sent-facts] promise calendar close failed:", error.message);
    }
    let inserted: string[] = [];
    if (hasPromise) {
      // 2026-10-13 P1 0593a0aa（未桜）: 確認の約束の物件名はブレインの今の物件を先にする（送る前の最新のお客様の発言に対する判断の時だけ。
      //   本文の「A・B」にブレインの1件が入る時は本文のまま・食い違う時は本文の名前を notes に残す）。戻す: BRAIN_PROPERTY_DISPLAY=off
      const withBrain = brainPropertyDisplayEnabled() && o.entries.some((e) => e.kind === "confirmation_promised" && e.status === "promised");
      const [{ data: conv }, recent] = await Promise.all([
        supabase.from("conversations").select(withBrain ? "customer_name, suggested_aix_meta, last_brain_meta" : "customer_name").eq("id", o.conversationId).maybeSingle(),
        withBrain
          ? supabase.from("messages").select("sender, text, created_at").eq("conversation_id", o.conversationId).lte("created_at", o.sentAt).order("created_at", { ascending: false }).limit(30)
          : Promise.resolve({ data: null, error: null }),
      ]);
      const cv = conv as unknown as { customer_name?: string | null; suggested_aix_meta?: { current_property?: unknown; analyzed_msg_ts?: unknown } | null; last_brain_meta?: { current_property?: unknown; analyzed_msg_ts?: unknown } | null } | null;
      // 2026-10-13 レビュー: 送信より後のお客様の発言への判断は使わない・最新のお客様の発言が読めない時は使わない（promiseBrainContext）
      const ctx = withBrain && !recent.error ? promiseBrainContext((recent.data ?? []) as Array<{ sender: string; text: string | null; created_at: string }>, o.sentAt) : null;
      const entries = ctx
        ? applyBrainToPromiseEntries(o.entries, brainPickFromMetas(...[cv?.suggested_aix_meta, cv?.last_brain_meta].filter((m) => typeof m?.analyzed_msg_ts === "string" && m.analyzed_msg_ts <= o.sentAt)), {
          latestCustomerAt: ctx.latestCustomerAt,
          customerTurnTexts: ctx.customerTurnTexts,
          promiseText: o.text ?? null,
        })
        : o.entries;
      const rows = planPromiseInsert(
        promiseEventRows(entries, { customerName: cv?.customer_name ?? null, conversationId: o.conversationId, sentAt: o.sentAt }),
        openRows.filter((r) => !closeIds.includes(r.id)),
      );
      if (rows.length > 0) {
        const { error } = await supabase.from("calendar_events").insert(rows);
        if (error) console.warn("[sent-facts] promise calendar insert failed:", error.message);
        else {
          inserted = rows.map((r) => r.title);
          // 先に立っていたブレインの推測の行（[Brain AIX]・同種・未完了）は、お客様に実際に約束した行に置き換える（推測より事実）
          const types = [...new Set(rows.map((r) => r.event_type))];
          const { error: e2 } = await supabase.from("calendar_events").update(calendarDonePatch(true))
            .eq("conversation_id", o.conversationId).eq("is_done", false).in("event_type", types).like("notes", "[Brain AIX]%");
          if (e2) console.warn("[sent-facts] brain row supersede failed:", e2.message);
        }
      }
    }
    if (closeIds.length > 0 || inserted.length > 0) {
      console.log(JSON.stringify({ tag: "promise:calendar", conversationId: o.conversationId, closed: closeIds, inserted }));
    }
  } catch (e) {
    // 約束がカレンダーに載らない＝連絡漏れの直接の原因なので、ログで拾える印を付ける（get_runtime_logs で promise:calendar:failed）
    console.error(JSON.stringify({ tag: "promise:calendar:failed", conversationId: o.conversationId, error: e instanceof Error ? e.message : String(e) }));
  }
}

/**
 * 本文だけから約束のカレンダーを同期する（予約送信の実送信・send-scheduled-messages）。
 *   送信時の記録（sent_facts）は書かない（AIX の予約は予約時点で記録済み・手打ちの予約は記録の経路が無い）。
 *   批評（Fable5・2026-09-16）: AIX の予約送信は予約時点で recordAixFacts が走るため、実送信前に約束が閉じてしまう
 *   → 予約時点では閉じず（recordAixFacts の skipCalendar）、実送信のここで閉じる
 */
export async function syncPromiseCalendarFromText(o: { conversationId: string; text: string; sentAt: string }): Promise<void> {
  const entries = classifyStaffTextFacts(o.text, o.sentAt).filter((e) => e.kind !== "media_sent");
  await syncContactPromiseCalendar({ conversationId: o.conversationId, text: o.text, sentAt: o.sentAt, delivered: deliveredOf(entries) });
  if (entries.length === 0) return;
  await syncPromiseCalendar({ conversationId: o.conversationId, entries, sentAt: o.sentAt, text: o.text });
}

async function upsertFacts(rows: FactRow[]): Promise<void> {
  if (rows.length === 0) return;
  const { error } = await supabase.from("sent_facts").upsert(
    rows.map((r) => ({ ...r, detail: r.detail ?? {}, evidence: (r.evidence ?? "").slice(0, 80) })),
    { onConflict: "conversation_id,sent_at,origin,kind", ignoreDuplicates: true },
  );
  if (error) console.warn("[sent-facts] upsert failed:", error.message);
  // 2026-11-15 作業員L（PROMISE_CLOSE_LINK・既定 off）: 果たした行を書いたら、同じ会話の開いている約束の行の detail.closed_by に結ぶ（status は変えない）
  try {
    const pcl = await import("./promise-close-link");
    if (!pcl.promiseCloseLinkOn()) return;
    const done = rows.filter((r) => r.status === "done" && pcl.PROMISE_OF_DONE[r.kind]);
    for (const conv of [...new Set(done.map((r) => r.conversation_id))]) {
      const { data: open } = await supabase.from("sent_facts").select("id, kind, status, sent_at, aix_type, line_message_id, detail").eq("conversation_id", conv)
        .in("kind", Object.values(pcl.PROMISE_OF_DONE)).eq("status", "promised").order("sent_at", { ascending: true }).limit(60);
      const links = pcl.linkPromiseClosures((open ?? []) as never, done.filter((r) => r.conversation_id === conv) as never);
      for (const l of links) {
        const row = (open ?? []).find((x) => String((x as { id: unknown }).id) === String(l.promiseId)) as { detail?: Record<string, unknown> | null } | undefined;
        const { error: e2 } = await supabase.from("sent_facts").update({ detail: { ...(row?.detail ?? {}), closed_by: l.closedBy } }).eq("id", l.promiseId);
        if (e2) console.warn("[sent-facts] promise-close-link:", e2.message);
      }
      if (links.length) console.log(JSON.stringify({ tag: "sent-facts:promise-close-link", conversationId: conv, linked: links.length, how: links.map((l) => l.closedBy.how) }));
    }
  } catch (e) { console.warn("[sent-facts] promise-close-link skipped:", e instanceof Error ? e.message : String(e)); }
}

// ─── 2026-11-24 作業員L（台帳 #672・竹内さん 11/23 P0「約束の部分もぬけや足りない土台がないか細部まで」・統括役の決め: 直しは既定 off）───
//   スタッフが手で送った物件の画像（send-line-message の staff_image・物件名を照合できた物）は sent_properties にだけ残り、行動台帳（sent_facts）に
//   物件の送付（properties_sent）が残らなかった（14日で 4件）。カレンダーの【必ず】物件ピックアップ送付は sent_facts の送付で閉じるので、送ったのに開いたまま
//   （b253f423: 11/12 に手で送ったのに 11/10 の約束の行が開いたまま）。見張り（promise-drop-watch）は sent_properties を読むので果たした扱い＝2つが食い違っていた。
//   SENT_IMAGE_FACT（既定 off・=on で使う）: 照合できた手の画像の送付を properties_sent（done・origin=staff_text・evidence=[画像]）で書き、約束の行を閉じる。
//   照合できなかった画像（source=vision・室内写真・地図など）は書かない（物件の送付かが分からない）。AIX の画像は recordAixFacts が書くので触らない。
//   テスト: app/lib/__tests__/sent-image-fact.test.ts
export { sentImageFactOn, staffImageSentEntry } from "./sent-image-fact";
export async function recordStaffImageSentFact(o: { conversationId: string; sentAt: string; entry: FactLike }): Promise<void> {
  await upsertFacts([{ conversation_id: o.conversationId, sent_at: o.sentAt, origin: "staff_text", aix_type: null, kind: o.entry.kind, status: o.entry.status, line_message_id: null, detail: o.entry.detail, evidence: o.entry.evidence } as FactRow]);
  await syncPromiseCalendar({ conversationId: o.conversationId, entries: [o.entry], sentAt: o.sentAt });
}

/** 手打ちの送信を1回分類して記録する（send-line-message・送信成功後）。待ち合わせの案内なら内覧の記録も書く */
export async function recordStaffTextFacts(o: { conversationId: string; text: string; sentAt: string; lineMessageId?: string | null; viewingOnlyFrom?: string }): Promise<number> {
  const entries = classifyStaffTextFacts(o.text, o.sentAt).filter((e) => e.kind !== "media_sent");
  // 2026-10-06 ⑫ 竹内（チンシャン事例）: 「確認出来次第ご連絡させて頂きます」だけの約束は要件が無い（【必ず】が「確認事項」・AIX が 物件確認した）。
  //   直前のお客様の連投（「畳を新品に出来るか」）から要件を埋める（台帳の読み直しと同じ関数 fillConfirmObjectFromCustomer）
  if (entries.some((e) => e.kind === "confirmation_promised" && isConfirmPartyObject(e.detail.object))) {
    try {
      const { data: prev } = await supabase.from("messages").select("sender, text, created_at").eq("conversation_id", o.conversationId)
        .lt("created_at", o.sentAt).order("created_at", { ascending: false }).limit(12);
      const msgs = [...(prev ?? []) as Array<{ sender: string; text: string | null }>].reverse();
      msgs.push({ sender: "staff", text: o.text });
      for (const e of entries) fillConfirmObjectFromCustomer(e, msgs, msgs.length - 1);
    } catch (e) {
      console.warn("[sent-facts] confirm object from customer:", e);
    }
  }
  // 1通に複数の行為がある時は主な行為を先頭に保つ（読む時は送信時刻の昇順＝主な行為が「直前スタッフ発言」になる）ため 1ms ずつずらす
  const base = Date.parse(o.sentAt);
  await upsertFacts(entries.map((e, i) => ({
    conversation_id: o.conversationId, sent_at: Number.isFinite(base) ? new Date(base + i).toISOString() : o.sentAt, origin: "staff_text", aix_type: null, kind: e.kind, status: e.status,
    line_message_id: o.lineMessageId ?? null, detail: e.detail, evidence: e.evidence,
  })));
  const meeting = entries.find((e) => e.kind === "meeting_place_sent")?.detail.appointment;
  if (meeting) await recordViewingFromAppointment({ conversationId: o.conversationId, appointment: meeting, sentAt: o.sentAt, source: "staff_text", onlyFrom: o.viewingOnlyFrom });
  // 遡って記録する時（viewingOnlyFrom あり）はカレンダーを触らない（過去の約束を今のやることにしない）
  if (!o.viewingOnlyFrom) {
    await syncPromiseCalendar({ conversationId: o.conversationId, entries, sentAt: o.sentAt, text: o.text });
    await syncContactPromiseCalendar({ conversationId: o.conversationId, text: o.text, sentAt: o.sentAt, delivered: deliveredOf(entries) });
  }
  return entries.length;
}

/** AIX の送信を記録する（log-aix-usage）。待ち合わせ場所は画面で入力した日付・時刻・物件で内覧の記録も書く */
export async function recordAixFacts(o: {
  conversationId: string; aixType: string; sentAt: string; lineMessageId?: string | null; generatedText?: string | null;
  checkPattern?: string | null; propertyNames?: string[] | null; estimateSent?: boolean | null;
  meeting?: { date?: string | null; time?: string | null; propertyName?: string | null; address?: string | null } | null;
  /** 2026-09-15 竹内（YUYA 事例）: AIX 保証会社についての画面入力（物件ごとの保証会社名・種類・並行審査ON）。ブレインの台帳で読める */
  guarantors?: { properties: Array<{ name: string; company: string; type: string }>; parallel: boolean } | null;
  /** 遡って記録する時だけ: この日（YYYY-MM-DD）より前の内覧の記録は作らない */
  viewingOnlyFrom?: string;
  /** 2026-09-27: 物件ピックアップ・物件オススメで送った物件の数（送った資料の枚数）と名前（売上サポの行）。台帳の物件送付の件数に使う */
  sentPropertyCount?: number | null;
  sentPropertyNames?: string[] | null;
  /** 予約送信の予約時点（まだ送っていない）: 約束のカレンダーは触らない（実送信で send-scheduled-messages が同期する） */
  skipCalendar?: boolean;
}): Promise<void> {
  const map = aixLedgerKind(o.aixType);
  if (!map) return;
  const detail: Record<string, unknown> = {};
  if (o.checkPattern) detail.checkPattern = o.checkPattern;
  // AIX【確認します】等の確認の約束・確認結果の報告: 本文から確認の対象（保証会社・募集状況…）を取る（約束の行の要件・閉じる時の絞り込み）
  if (map.kind === "confirmation_promised" || map.kind === "confirmation_reported") {
    // check_pattern（mgmt_move_in 等）があれば要件はそこから（本文の先頭語「審査」「退去」で別の約束に化けない。実データ mgmt_move_in 4件中2件）
    const obj = confirmTopicForCheckPattern(o.checkPattern) ?? confirmObjectOf(o.generatedText);
    if (obj) detail.object = obj;
  }
  if (o.propertyNames?.length) { detail.propertyNames = o.propertyNames; detail.propertyCount = o.propertyNames.length; }
  // 2026-09-27 竹内「重い順から治す」: 物件ピックアップで10件送っても台帳は +1（detail={} → action-ledger の propertyCount ?? 1）。
  //   送った物件の名前（売上サポの行）か数（送った資料の枚数・1〜20）を入れる。物件確認した 等の propertyNames は上のまま
  if (map.kind === "properties_sent" && !o.propertyNames?.length) {
    const names = (o.sentPropertyNames ?? []).map((n) => String(n ?? "").trim()).filter(Boolean).slice(0, 20);
    const cnt = typeof o.sentPropertyCount === "number" && Number.isInteger(o.sentPropertyCount) && o.sentPropertyCount >= 1 && o.sentPropertyCount <= 20 ? o.sentPropertyCount : null;
    if (names.length) { detail.propertyNames = names; detail.propertyCount = Math.max(names.length, cnt ?? 0); }
    else if (cnt !== null) detail.propertyCount = cnt;
  }
  if (map.kind === "estimate_sent" && o.propertyNames?.length) detail.estimateFor = o.propertyNames;
  // 2026-09-26（お客様の状況・入口）: AIX【見積書送る】は画面から物件名が来ない（sent_facts の estimateFor は84%が空）。
  //   本文の【建物 部屋号室】ラベルは92%が送った物件と建物＋部屋で一致する（scripts/audit-customer-state.ts）→ ラベルから埋める
  else if (map.kind === "estimate_sent") {
    const names = estimateNamesFromText(o.generatedText);
    if (names.length) detail.estimateFor = names;
  }
  // 2026-09-26（お客様の状況・入口）: AIX【申込へ】の本文は申込フォーマットだけで物件名が無い（申込案内の100%が物件名なし）。
  //   AIX の本文・直前30分のこちらの本文「〇〇 102号室お申込みさせていただきます」があればその物件（スタッフが書いた事実）だけを記録する。
  //   直前の見積・確認の1件からの推定は入れない（2026-09-26 監査: 本文と比べられた13通で推定は6通しか合わない＝見積の後に別の物件へ申込む・同じ建物の別の部屋）
  if (map.kind === "application_guided" && !o.propertyNames?.length) {
    const name = await applicationPropertyNearSend(o.conversationId, o.sentAt, o.generatedText);
    if (name) { detail.propertyNames = [name]; detail.propertyCount = 1; }
  }
  if (map.kind === "guarantor_explained" && o.guarantors?.properties.length) {
    detail.guarantors = o.guarantors.properties; detail.parallel = o.guarantors.parallel;
    detail.propertyNames = o.guarantors.properties.map((g) => g.name); detail.propertyCount = o.guarantors.properties.length;
  }
  let appointment: ViewingAppointment | null = null;
  if (map.kind === "meeting_place_sent") {
    appointment = appointmentFromMeetingInput(o.meeting) ?? extractViewingAppointment(o.generatedText, o.sentAt);
    // 本文から読んだ時も、物件は画面で選んだ名前を正にする
    if (appointment && o.meeting?.propertyName?.trim()) appointment = { ...appointment, place: o.meeting.propertyName.trim() };
    if (appointment) detail.appointment = appointment;
  }
  const rows: FactRow[] = [{
    conversation_id: o.conversationId, sent_at: o.sentAt, origin: "aix", aix_type: o.aixType, kind: map.kind, status: map.status,
    line_message_id: o.lineMessageId ?? null, detail: detail as RecordedFact["detail"], evidence: `${o.aixType}${o.checkPattern ? "/" + o.checkPattern : ""}`,
  }];
  // 物件確認した 等に御見積書を同封した → 見積書の送付も記録（台帳 ① と同じ）
  if (map.kind !== "estimate_sent" && o.estimateSent === true) {
    rows.push({ conversation_id: o.conversationId, sent_at: o.sentAt, origin: "aix", aix_type: o.aixType, kind: "estimate_sent", status: "done",
      line_message_id: o.lineMessageId ?? null, detail: o.propertyNames?.length ? { estimateFor: o.propertyNames } : {}, evidence: `estimate_sent@${o.aixType}` });
  }
  // 2026-09-15 竹内（ゆうこ事例）: AIX の本文に書き足した約束（「改めてオススメできるお部屋ピックアップさせて頂きます」等）も記録する。
  //   AIX の行より後（+1ms〜）に置き、台帳の「直前スタッフ発言」を約束にする → ブレインが約束の履行の AIX（promise:）と判定・一覧にも AIX が出る
  const base = Date.parse(o.sentAt);
  aixTextPromises(o.aixType, o.generatedText, o.sentAt, { estimateEnclosed: o.estimateSent === true }).forEach((p, i) => {
    rows.push({
      conversation_id: o.conversationId, sent_at: Number.isFinite(base) ? new Date(base + 1 + i).toISOString() : o.sentAt, origin: "aix", aix_type: o.aixType,
      kind: p.kind, status: p.status, line_message_id: o.lineMessageId ?? null, detail: p.detail ?? {}, evidence: p.evidence,
    });
  });
  await upsertFacts(rows);
  if (appointment) await recordViewingFromAppointment({ conversationId: o.conversationId, appointment, address: o.meeting?.address ?? null, sentAt: o.sentAt, source: "aix", onlyFrom: o.viewingOnlyFrom });
  // AIX の送信で約束を履行（物件ピックアップした→ピックアップの約束・物件確認した→確認の約束）／AIX 本文に書き足した約束は【必ず】に
  if (!o.viewingOnlyFrom && !o.skipCalendar) {
    await syncPromiseCalendar({
      conversationId: o.conversationId, sentAt: o.sentAt, text: o.generatedText ?? null,
      entries: rows.map((r) => ({ kind: r.kind as LedgerEntry["kind"], status: r.status as LedgerEntry["status"], evidence: r.evidence ?? "", detail: (r.detail ?? {}) as LedgerEntry["detail"] })),
    });
    await syncContactPromiseCalendar({ conversationId: o.conversationId, text: o.generatedText ?? "", sentAt: o.sentAt, delivered: deliveredOf(rows) });
  }
}

/**
 * 申込の案内（AIX【申込へ】）の物件（書いていなければ null）。customer-state の読む側と同じ: AIX の本文 → 直前30分のこちらの本文の
 * 「〇〇 102号室お申込みさせていただきます」（applicationPropertyFromText）。推定はしない
 */
export async function applicationPropertyNearSend(conversationId: string, sentAt: string, generatedText?: string | null): Promise<string | null> {
  try {
    const fromText = applicationPropertyFromText(generatedText);
    if (fromText) return fromText;
    const t = Date.parse(sentAt);
    if (!Number.isFinite(t)) return null;
    const { data } = await supabase.from("messages").select("text, created_at").eq("conversation_id", conversationId).eq("sender", "staff")
      .gte("created_at", new Date(t - 30 * 60_000).toISOString()).lte("created_at", new Date(t + 60_000).toISOString()).order("created_at", { ascending: false }).limit(10);
    for (const m of (data ?? []) as Array<{ text: string | null }>) {
      const n = applicationPropertyFromText(m.text);
      if (n) return n;
    }
    return null;
  } catch (e) {
    console.warn("[sent-facts] applicationPropertyNearSend failed:", e instanceof Error ? e.message : e);
    return null;
  }
}

/** 行動台帳に渡す送信時の記録（古→新）。取得範囲より古い送信も忘れないよう、メッセージの取得件数より多めに読む */
export async function loadRecordedFacts(conversationId: string, limit = 120): Promise<RecordedFact[]> {
  try {
    const { data, error } = await supabase.from("sent_facts")
      .select("sent_at, origin, aix_type, kind, status, line_message_id, detail, evidence")
      .eq("conversation_id", conversationId).order("sent_at", { ascending: false }).limit(limit);
    if (error) { console.warn("[sent-facts] load failed:", error.message); return []; }
    return ((data ?? []) as RecordedFact[]).reverse();
  } catch { return []; }
}

/**
 * 2026-10-08 8巡目（記録）: AIX【物件送付】は本文にも画面にも物件名が無い（60日 302通で名前があったのは13通）。
 *   同じ時に送った資料の画像を読んだ記録（sent_properties・AIX の送信の後 中央値4秒・9割18秒で入る）から名前を取り、
 *   送信時の記録（sent_facts の properties_sent の行）の detail.propertyNames に足す。名前が既にある行は触らない。
 *   読み取りを待つため waits（ミリ秒）の後に読む（既定 10秒・22秒の2回）。失敗しても投げない。戻す: AIX_SENT_NAMES=off
 */
export async function fillPropertySendNamesFromSentProperties(o: { conversationId: string; sentAt: string; aixType: string; waits?: number[]; aixUsageLogId?: string | null }): Promise<{ names: number; updated: boolean; logUpdated?: boolean }> {
  const { aixSentNamesEnabled, namesNearSend } = await import("@/app/lib/aix-sent-names");
  if (!aixSentNamesEnabled()) return { names: 0, updated: false };
  let names: string[] = [];
  try {
    const t = Date.parse(o.sentAt);
    if (!Number.isFinite(t)) return { names: 0, updated: false };
    for (const w of o.waits ?? [10_000, 12_000]) {
      await new Promise((r) => setTimeout(r, w));
      const { data } = await supabase.from("sent_properties").select("property_name, room_no, sent_at, delivery")
        .eq("conversation_id", o.conversationId).gte("sent_at", new Date(t - 5 * 60_000).toISOString()).lte("sent_at", new Date(t + 3 * 60_000).toISOString()).limit(60);
      names = namesNearSend((data ?? []) as Array<{ property_name: string | null; room_no: string | null; sent_at: string | null; delivery: string | null }>, o.sentAt);
    }
    if (names.length === 0) return { names: 0, updated: false };
    // 2026-10-08 続き: AIX の記録（aix_usage_logs.property_names）にも残す（名前がまだ無い行だけ）
    let logUpdated = false;
    if (o.aixUsageLogId) {
      const { error: le } = await supabase.from("aix_usage_logs").update({ property_names: names.map((n) => n.slice(0, 100)) }).eq("id", o.aixUsageLogId).is("property_names", null);
      logUpdated = !le;
      if (le) console.warn("[sent-facts] property_send log names update failed:", le.message);
    }
    const { data: rows } = await supabase.from("sent_facts").select("id, detail").eq("conversation_id", o.conversationId)
      .eq("origin", "aix").eq("aix_type", o.aixType).eq("kind", "properties_sent").eq("sent_at", o.sentAt).limit(1);
    const row = (rows ?? [])[0] as { id: number | string; detail: Record<string, unknown> | null } | undefined;
    if (!row) return { names: names.length, updated: false, logUpdated };
    const d = row.detail ?? {};
    if (Array.isArray(d.propertyNames) && (d.propertyNames as unknown[]).length > 0) return { names: names.length, updated: false, logUpdated };
    const cnt = typeof d.propertyCount === "number" ? d.propertyCount : 0;
    const { error } = await supabase.from("sent_facts").update({ detail: { ...d, propertyNames: names, propertyCount: Math.max(cnt, names.length), namesFrom: "sent_properties" } }).eq("id", row.id);
    if (error) console.warn("[sent-facts] property_send names update failed:", error.message);
    return { names: names.length, updated: !error, logUpdated };
  } catch (e) {
    console.warn("[sent-facts] property_send names failed:", e instanceof Error ? e.message : String(e));
    return { names: names.length, updated: false };
  }
}

// ─── 内覧の記録（viewing_history）───

/**
 * 案内した待ち合わせで内覧の記録を作る／同じ日の記録を更新する（最新の案内をその会話の主な内覧＝is_primary にする）。
 * 旧（log-aix-usage M3）: 既存の最新の未完了行に物件名だけを上書きしていた＝日付が違う古い行に新しい物件が載った
 */
export async function recordViewingFromAppointment(o: { conversationId: string; appointment: ViewingAppointment; address?: string | null; sentAt: string; source: "aix" | "staff_text"; onlyFrom?: string }): Promise<void> {
  const a = o.appointment;
  if (!a.dateMD) return;
  const ymd = appointmentYmd(a.dateMD, o.sentAt);
  if (!ymd || (o.onlyFrom && ymd < o.onlyFrom)) return;
  try {
    const { data: same } = await supabase.from("viewing_history").select("id, property_name, scheduled_time")
      .eq("conversation_id", o.conversationId).eq("scheduled_date", ymd).limit(1).maybeSingle();
    let id = same?.id as string | undefined;
    const fields = {
      scheduled_time: a.time ?? (same?.scheduled_time as string | null) ?? null,
      property_name: a.place ?? (same?.property_name as string | null) ?? null,
      ...(o.address ? { property_address: o.address } : {}),
      status: "scheduled",
      notes: `待ち合わせの案内（${o.source === "aix" ? "AIX 待ち合わせ場所" : "手打ち"}・${o.sentAt}）`,
      updated_at: new Date().toISOString(),
    };
    if (id) {
      await supabase.from("viewing_history").update(fields).eq("id", id);
    } else {
      const { data: ins, error } = await supabase.from("viewing_history")
        .insert({ conversation_id: o.conversationId, scheduled_date: ymd, is_primary: false, ...fields }).select("id").single();
      if (error) { console.warn("[sent-facts] viewing_history insert failed:", error.message); return; }
      id = ins?.id as string | undefined;
    }
    if (!id) return;
    await supabase.from("viewing_history").update({ is_primary: false }).eq("conversation_id", o.conversationId).neq("id", id);
    await supabase.from("viewing_history").update({ is_primary: true }).eq("id", id);
    console.log(JSON.stringify({ tag: "viewing:recorded", conversationId: o.conversationId, date: ymd, time: a.time, source: o.source }));
  } catch (e) {
    console.warn("[sent-facts] recordViewingFromAppointment failed:", e instanceof Error ? e.message : e);
  }
}
