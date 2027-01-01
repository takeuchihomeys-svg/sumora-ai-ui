// app/lib/sent-image-record.ts
// こちらが送った画像1枚 → どの物件か（物件名・号室）を**1回だけ読んで**記録する。
//
// 2026-09-22 竹内「やる」（同じ画像の物件名・号室を DeepSeek で2回読んでいたのを1回にまとめる）:
//   旧は2つの経路が同じ画像を別々に読んでいた。
//     ① /api/extract-property-info（画面の送信・AIX 物件オススメが裏で呼ぶ）… 照合なしでも記録
//     ② /api/send-line-message の after … 会話に出ている物件名と照合できた物だけ記録（家賃・募集状況も）
//   → ここに一本化。読むのは1回・結果の使い方は①②の両方を保つ:
//     ・照合できた   → 照合済みの名前で記録（sent_image_properties を上書き・sent_properties に新規なら追加）
//     ・照合できない → 読んだ名前のまま記録（既存の記録は上書きしない・source="vision"）＝①と同じ範囲を記録
//   既に同じ画像の記録があれば**読み直さず**、記録済みの名前を照合し直すだけ（AIX 物件オススメは
//   生成の時と送る時に同じ画像を渡すので、2回目は DeepSeek を呼ばない）。
import { supabase } from "@/app/lib/supabase-server";
import { ensureCustomerForSent } from "@/app/lib/auto-customer-from-sent";
import { channelFromSource, isCustomerRow, rowChannel } from "@/app/lib/sent-delivery";
import { starHeadBuilding } from "@/app/lib/aix-material-facts";

export type SentImageRecordResult = {
  read: "deepseek" | "reused" | "not_property" | "failed";
  matched: boolean;
  propertyName: string | null;
  roomNo: string | null;
  sentProperties: "inserted" | "duplicate_skipped" | "skipped" | string;
  tokens?: { input: number; output: number } | null;
};

/** その会話で既に分かっている物件名（照合の辞書）: 送った物件＋本文の物件名 */
// 2026-09-27 竹内「重い順から治す」（YUMA）: 旧は sent_properties を**順序なしの50行**だけ読んでいた。YUMA は 81行に増え、
//   50行を超えた 03:41 以降、新しく送った物件が辞書に入らず source=vision（照合できなかった印）に落ちた（03:47 の物件オススメ・手元の往復 13行中12行）。
//   → 新しい順・会話 ID と物件顧客 ID の両方・直近14日の売上サポのピックアップ（これから送る物件＝property_pickups）の物件名も辞書に入れる。
//   本文の「🌟建物 0205」（号室の字なし）も物件名として拾う（extractPropertyLabels は「号室」が要る）。
//   辞書はその会話の物件に限る（全社の辞書は誤照合する・property-name-match.ts の記録）
async function knownPropertyNames(conversationId: string, propertyCustomerId?: string | null): Promise<string[]> {
  const { extractPropertyLabels } = await import("@/app/lib/action-ledger");
  const known = new Set<string>();
  let spq = supabase.from("sent_properties").select("property_name");
  spq = propertyCustomerId ? spq.or(`conversation_id.eq.${conversationId},property_customer_id.eq.${propertyCustomerId}`) : spq.eq("conversation_id", conversationId);
  const { data: sp } = await spq.order("sent_at", { ascending: false }).limit(300);
  for (const r of (sp ?? []) as Array<{ property_name: string | null }>) if (r.property_name) known.add(r.property_name.trim());
  const { data: pk } = await supabase.from("property_pickups").select("property_name").eq("conversation_id", conversationId)
    .gte("created_at", new Date(Date.now() - 14 * 86400000).toISOString()).order("created_at", { ascending: false }).limit(300);
  for (const r of (pk ?? []) as Array<{ property_name: string | null }>) if (r.property_name) known.add(r.property_name.trim());
  const { data: ms } = await supabase.from("messages").select("text").eq("conversation_id", conversationId).order("created_at", { ascending: false }).limit(80);
  const texts = ((ms ?? []) as Array<{ text: string | null }>).map((m) => m.text ?? "");
  for (const lbl of extractPropertyLabels(texts.join("\n"))) {
    known.add(lbl.replace(/\s*[0-9０-９]{1,4}号室\s*$/, "").trim());
  }
  for (const t of texts) { const b = starHeadBuilding(t); if (b) known.add(b); }
  return [...known].filter((s) => s.length >= 2);
}

/** 確信度のゲートの読み直しを始めてよい締め切り（この関数の始めから・呼び出し元で一番短い extract-property-info の 90秒より前に記録を書き終える） */
const GATE_DEADLINE_MS = 70_000;

/**
 * 送った画像の物件を記録する（失敗しても投げない）。
 * @param source 照合できた時の記録の出所（"aix:property_send" / "staff_image" / "vision" など）
 */
export async function recordSentImageProperty(opts: {
  imageUrl: string;
  conversationId: string;
  source: string;
  propertyCustomerId?: string | null;
  /** 2026-11-05 読み直し（sent-image-reread）: 元の送信の時刻。送った物件の行の sent_at・募集状況を見た時刻に使う（無ければ今） */
  sentAt?: string | null;
}): Promise<SentImageRecordResult> {
  const { imageUrl, conversationId, source } = opts;
  // 経路は渡された source から決める（照合できなかった時の 'vision' への落とし込みより前・2026-09-24 竹内「どれ物件ピックアップで送ったか…わかる」）
  const channel = channelFromSource(source);
  const out: SentImageRecordResult = { read: "failed", matched: false, propertyName: null, roomNo: null, sentProperties: "skipped" };
  const t0 = Date.now();
  try {
    const [{ sharedPropertyImageRead, SENT_IMAGE_READ_TIMEOUT_MS }, { resolveReadProperty }, { isSameProperty }] = await Promise.all([
      import("@/app/lib/property-image-read"),
      import("@/app/lib/property-name-match"),
      import("@/app/lib/sent-property-record"),
    ]);

    // ① 既に読んだ画像なら読み直さない
    const { data: prevRow } = await supabase.from("sent_image_properties")
      .select("property_name, room_no, source").eq("image_url", imageUrl).maybeSingle();
    const prev = prevRow as { property_name: string; room_no: string | null; source: string | null } | null;
    type Item = { propertyName: string; roomNumber: string; rent?: number | null; status?: string | null; deposit?: number | null; keyMoney?: number | null; vacancyDate?: string | null };
    let item: Item | null = null;
    // 2026-09-25 竹内「候補の記憶を太くする」: 読んだ画像1枚ごとの値（家賃・管理費・敷礼・間取り・㎡・駅と徒歩・築年月・AD）。
    //   一覧の画像（号室が複数）は部屋ごとに値が違うので残さない（1件の画像だけ）
    let freshFacts: Record<string, unknown> | null = null;
    // 2026-10-14 確信度のゲート（reading-gate-server.ts）に渡す: 名前の直しの結果・1件の画像か
    let nameFixResult: import("@/app/lib/property-name-fix").NameFixResult | null = null;
    let singleItem = false;
    let retriedThin = false;   // 2027-01-01 作業員W2（#2223）: 欄の少ない読みを読み直して替えた（台帳の印を付けない）
    if (prev?.property_name) {
      item = { propertyName: prev.property_name, roomNumber: prev.room_no ?? "" };
      out.read = "reused";
    } else {
      // 2026-11-21 作業員G（#461 案2）: こちらが手で送った見積書・御請求書は、受け取り時の書き起こし（messages.text）の「物件名：」で
      //   会話の既知の物件名と照合できた時だけ記録する（LLM なし・DeepSeek に出さない＝金額・宛名の載る書類を外に出さない）。
      //   照合できなければ記録しない。物件を送った記録（sent_properties）にはしない（見積は物件の送付ではない）。既定 off（ESTIMATE_SENT_RECORD=on）
      {
        const { estimateSentRecordOn, isEstimateImageText, parseEstimatePropertyRef } = await import("@/app/lib/sent-estimate-ref");
        if (estimateSentRecordOn()) {
          const { data: mrow } = await supabase.from("messages").select("text")
            .eq("conversation_id", conversationId).eq("sender", "staff").like("image_url", `%${imageUrl}%`).limit(1).maybeSingle();
          const mtext = (mrow as { text: string | null } | null)?.text ?? null;
          if (isEstimateImageText(mtext)) {
            const ref = parseEstimatePropertyRef(mtext);
            let pcId0 = opts.propertyCustomerId ?? null;
            if (!pcId0) {
              const { data: conv0 } = await supabase.from("conversations").select("property_customer_id").eq("id", conversationId).maybeSingle();
              pcId0 = (conv0 as { property_customer_id?: string | null } | null)?.property_customer_id ?? null;
            }
            const hit = ref ? resolveReadProperty({ propertyName: ref.propertyName, roomNumber: ref.roomNo ?? "" }, await knownPropertyNames(conversationId, pcId0)) : null;
            out.read = "not_property";
            if (hit) {
              out.matched = true;
              out.propertyName = hit.propertyName;
              out.roomNo = hit.roomNumber || null;
              await supabase.from("sent_image_properties").upsert(
                { image_url: imageUrl, conversation_id: conversationId, property_name: hit.propertyName, room_no: out.roomNo, source: "estimate_text", ...(channel ? { channel } : {}) },
                { onConflict: "image_url", ignoreDuplicates: true },
              );
              out.sentProperties = "skipped";
            }
            console.log(JSON.stringify({ tag: "sent-image-record:estimate-text", conversationId, read: !!ref, matched: !!hit }));
            return out;
          }
        }
      }
      // 2026-09-26 竹内「申込の間の部分は DeepSeek に渡さず、切り替えたところ以降渡せば個人情報防げる」:
      //   読み取りは DeepSeek（property_image_read）。申込中の会話で送った画像は読まない（送った直後に呼ばれる＝今の時刻で見る・読めなければ読まない）
      const { loadDeepseekCutoff, isAfterCutoff } = await import("@/app/lib/post-apply");
      const cutoff = await loadDeepseekCutoff(supabase, conversationId);
      // 2026-11-05: 後から読み直す時（sentAt あり）は、送った時刻が渡してよい側（線より後）の時だけ読む
      if (cutoff === null || (opts.sentAt && !isAfterCutoff(opts.sentAt, cutoff))) {
        console.log(JSON.stringify({ tag: "deepseek-cutoff:skip-image-read", route: "sent-image-record", conversationId }));
        return out;
      }
      // 2026-11-21 作業員G: 会話の状態が申込に変わる前でも、前後10分のこちらの文で書類（契約・請求・重説・内定通知 等）の番と判る画像は読まない（sent-image-doc-guard.ts・SENT_IMAGE_DOC_GUARD=off で止める）
      {
        const { sentImageIsDocTurn } = await import("@/app/lib/sent-image-doc-guard");
        const g = await sentImageIsDocTurn(supabase, conversationId, opts.sentAt ?? null, { aix: source.startsWith("aix:") ? true : source === "staff_image" ? false : null, imageUrl });
        if (g.doc) {
          console.log(JSON.stringify({ tag: "sent-image-doc-guard:skip", route: "sent-image-record", conversationId, hit: g.hit }));
          return out;
        }
      }
      // 2026-09-29 API 費用: 推論なし・温度0（property-image-read.ts 末尾の注記）。同じ画像を ensureImageDetail が物件名で
      //   売上サポの行に結ぶ時もこの1回の読み取りを待つだけ（sharedPropertyImageRead＝同じ URL は1回）
      const read = await sharedPropertyImageRead(imageUrl, { timeoutMs: SENT_IMAGE_READ_TIMEOUT_MS, conversationId });
      out.tokens = read.usage ?? null;
      // 見積書・本人確認書類は物件として記録しない
      if (!read.isProperty || read.items.length === 0) { out.read = !read.isProperty && read.raw.startsWith("{") ? "not_property" : "failed"; return out; }
      item = read.items[0];
      out.read = "deepseek";
      // 2026-11-22 作業員G（#509）: 1件の資料の画像で家賃・間取り・築年のうち2つ以上が空＝欄の少ない答え（DeepSeek がまれに返す）なら、
      //   同じ問いで1回だけ読み直して埋まった欄の多い方を使う。既定 off（SENT_IMAGE_READ_RETRY_THIN=on）
      if (read.items.length === 1) {
        const { sentReadRetryThinOn, isThinRead, pickRicher } = await import("@/app/lib/sent-read-retry");
        if (sentReadRetryThinOn() && isThinRead(read.items[0])) {
          const { readPropertyImage } = await import("@/app/lib/property-image-read");
          const again = await readPropertyImage(imageUrl, { timeoutMs: SENT_IMAGE_READ_TIMEOUT_MS }).catch(() => null);
          const pick = pickRicher(read.items[0], again?.isProperty && again.items.length === 1 ? again.items[0] : null);
          console.log(JSON.stringify({ tag: "sent-image-read:retry-thin", conversationId, used: pick.used, retryTokens: again?.usage ?? null }));
          if (pick.used === "retry") { item = pick.item; read.items[0] = pick.item; retriedThin = true; }
        }
      }
      // 2026-10-14 竹内さん「物件名はシリーズ名＋地名…化けは正しい地名に直す（候補が1つの時だけ）」:
      //   読んだ名前を地名の表・物件名の帳簿・化けの癖の表で直す（property-name-fix.ts）。迷う時はそのまま（下の照合で寄らなければ vision＝確かではない印）
      try {
        const { fixReadPropertyNameWithLedger } = await import("@/app/lib/property-name-ledger-server");
        const nf = await fixReadPropertyNameWithLedger(item.propertyName);
        nameFixResult = nf;
        if (nf.status === "fixed") {
          console.log(JSON.stringify({ tag: "property-name-fix", route: "sent-image-record", from: item.propertyName, to: nf.name, rule: nf.rule }));
          item = { ...item, propertyName: nf.name };
        }
      } catch { /* 直せなくても記録は続ける */ }
      if (read.items.length === 1) {
        singleItem = true;
        try {
          const { factsFromImageRead } = await import("@/app/lib/candidate-facts");
          const { fixReadStationName } = await import("@/app/lib/property-name-fix");
          const it0 = read.items[0];
          // 駅の名前は確かな直しだけ（旧字「大國町→大国町」・3つ以上の建物で見た化け）
          const f = factsFromImageRead({ ...it0, station: it0.station ? fixReadStationName(it0.station) : it0.station });
          // 2026-10-14 敷金・礼金の「万」の読み違い（20→200,000・5.5→55,000）を同じ読み取りの賃料で直す（reading-amounts.ts・READ_AMOUNT_GUARD=off）
          const { checkReadAmounts } = await import("@/app/lib/reading-amounts");
          const g = checkReadAmounts(f);
          if (g.changes.length) console.log(JSON.stringify({ tag: "read-amount-guard", imageUrl: imageUrl.slice(-40), changes: g.changes }));
          // 2027-01-01 作業員W2（#2223・AIX_LEDGER_CANON の時だけ）: AIX の台帳から来た読みには read_from=ledger を付ける（監査 aix_ledger:reuse が数える・src は変えない）
          const { ledgerCanonOn, isLedgerRead, withLedgerMark } = await import("@/app/lib/ledger-canon");
          if (Object.keys(g.facts).length) freshFacts = withLedgerMark({ ...g.facts, src: "image", model: process.env.PROPERTY_IMAGE_MODEL ?? "deepseek-flash" }, isLedgerRead(read.raw) && !retriedThin, ledgerCanonOn());
        } catch { /* 値が読めなくても物件の記録は続ける */ }
      }
    }

    // ② 照合（会話に出ている物件名に寄せる）
    let pcId = opts.propertyCustomerId ?? null;
    if (!pcId) {
      const { data: conv } = await supabase.from("conversations").select("property_customer_id").eq("id", conversationId).maybeSingle();
      pcId = (conv as { property_customer_id?: string | null } | null)?.property_customer_id ?? null;
    }
    const known = await knownPropertyNames(conversationId, pcId);
    let fixed = resolveReadProperty(item, known);
    // ②' 2026-10-14 竹内さん「自信が無い時だけ深く調べる」（設計知見 56ecf24a）: 今読んだ1件の画像だけ、怪しい印のある欄を
    //   売上サポの行と照らし、決まらなければ拡大して読み直す（reading-gate-server.ts・READING_CONFIDENCE=off で止める）
    //   2026-10-14 確かめる人: 呼び出し元の関数の時間（send-line-message 120秒・extract-property-info 90秒）を超えると
    //   下の記録ごと失うので、読み取りの始めから GATE_DEADLINE_MS までの残りだけ読み直しに使う。ゲートの失敗は記録を止めない
    if (out.read === "deepseek" && singleItem && nameFixResult) try {
      const { runReadingGate } = await import("@/app/lib/reading-gate-server");
      const g = await runReadingGate({ imageUrl, nameFix: { ...nameFixResult, name: item.propertyName }, matched: !!fixed, roomNumber: item.roomNumber || null, facts: freshFacts, recheckTimeoutMs: GATE_DEADLINE_MS - (Date.now() - t0) });
      if (g.name) {
        item = { ...item, propertyName: g.name.name };
        fixed = resolveReadProperty(item, known);
      }
      if (g.room) { item = { ...item, roomNumber: g.room }; if (fixed) fixed = { ...fixed, roomNumber: g.room }; }
      if (g.facts) freshFacts = g.facts;
      if (g.room && freshFacts) {
        const { floorFromRoomNo } = await import("@/app/lib/candidate-facts");
        const fl = floorFromRoomNo(g.room);
        freshFacts = { ...freshFacts, room_no: g.room, ...(fl != null ? { floor: fl } : {}) };
        if (fl == null) delete freshFacts.floor;
      }
      if (g.signals.name.length || g.signals.room.length || g.signals.amount.length) {
        console.log(JSON.stringify({ tag: "reading-gate", imageUrl: imageUrl.slice(-40), signals: g.signals, rechecked: g.rechecked, log: g.log }));
      }
    } catch (e) { console.warn("[sent-image-record] 確信度のゲート失敗（元の値で続ける）:", e instanceof Error ? e.message : e); }
    const named = fixed ?? item;
    out.matched = !!fixed;
    out.propertyName = named.propertyName?.trim() || null;
    out.roomNo = (named.roomNumber ?? "").trim() || null;
    if (!out.propertyName) return out;

    // ③ 画像ごとの記録。照合できた時だけ上書きする（照合なしで照合済みを消さない）
    const already = prev?.property_name && prev.source !== "vision";   // 照合済みの記録が既にある
    if (fixed) {
      // 読み取り（最大80秒）の間に別の書き手（売上サポのピックアップの記録など）が照合済みの名前を書いていたら上書きしない
      const { data: curRow } = await supabase.from("sent_image_properties").select("source").eq("image_url", imageUrl).maybeSingle();
      const curSource = (curRow as { source: string | null } | null)?.source ?? null;
      const overtaken = !!curRow && curSource !== "vision" && curSource !== (prev?.source ?? null);
      if (!overtaken) {
        await supabase.from("sent_image_properties").upsert(
          { image_url: imageUrl, conversation_id: conversationId, property_name: out.propertyName, room_no: out.roomNo, source, ...(channel ? { channel } : {}) },
          { onConflict: "image_url" },
        );
      }
    } else if (!prev) {
      await supabase.from("sent_image_properties").upsert(
        { image_url: imageUrl, conversation_id: conversationId, property_name: out.propertyName, room_no: out.roomNo, source: "vision", ...(channel ? { channel } : {}) },
        { onConflict: "image_url", ignoreDuplicates: true },
      );
    } else if (channel) {
      // 照合できなかったが経路は分かっている → 経路だけ補う（source は触らない＝照合済みの印は変えない）
      await supabase.from("sent_image_properties").update({ channel }).eq("image_url", imageUrl).is("channel", null);
    }

    // ③' 画像ごとの値（まだ無い時だけ・上の③で行は必ずある）。列が無い DB（migrate 前）でも止めない
    if (freshFacts) {
      const { error: fErr } = await supabase.from("sent_image_properties")
        .update({ facts: freshFacts, facts_read_at: new Date().toISOString() }).eq("image_url", imageUrl).is("facts", null);
      if (fErr) console.warn("[sent-image-record] facts 書き込み失敗:", fErr.message);
    }

    // ④ 送った物件（同じ物件の2回目は書かない＝送った物件の数え方を守る）
    if (already && !fixed) { out.sentProperties = "skipped"; return out; }
    const { data: rows } = await supabase.from("sent_properties")
      .select("id, property_name, room_no, image_url, source, delivery, channel, pickup_id, sent_at")
      .eq("conversation_id", conversationId).order("sent_at", { ascending: false }).limit(300); // 2026-09-27: 新しい順（旧は順序なし200行）
    type Row = { id: string; property_name: string | null; room_no: string | null; image_url: string | null; source: string | null; delivery: string | null; channel: string | null; pickup_id: number | null; sent_at: string | null };
    // 2026-09-24: お客様に送った行とだけ比べる（グループに共有した line_group の行に当たって、送った記録を捨てない）
    const customerRows = ((rows ?? []) as Row[]).filter((r) => isCustomerRow(r));
    const hit = customerRows.find((r) => r.image_url === imageUrl)
      ?? customerRows.find((r) => isSameProperty({ property_name: r.property_name ?? "", room_no: r.room_no }, { property_name: out.propertyName!, room_no: out.roomNo ?? "" }));
    if (hit) {
      out.sentProperties = "duplicate_skipped";
      // 経路が分からない行（オススメの生成時に extract-property-info が vision で先に書いた行など）へ、送った時の経路を補う。
      //   同じ画像か2時間以内の行だけ（昔の行に今日の経路を付けない）
      const recent = Math.abs(Date.now() - Date.parse(hit.sent_at ?? "")) <= 2 * 60 * 60 * 1000;
      if (channel && rowChannel(hit) === null && (hit.image_url === imageUrl || recent)) {
        await supabase.from("sent_properties").update({ channel }).eq("id", hit.id).is("channel", null);
        out.sentProperties = "duplicate_skipped:channel_filled";
      }
      return out;
    }
    const { error: spErr } = await supabase.from("sent_properties").insert({
      conversation_id: conversationId,
      property_customer_id: pcId,
      property_name: out.propertyName,
      room_no: out.roomNo ?? "",
      image_url: imageUrl,
      source: fixed ? source : "vision",
      // 2026-09-24: 照合できなくても経路は残す（source='vision' は照合できなかった印のまま・経路は channel に）
      delivery: "customer",
      ...(channel ? { channel } : {}),
      // 読めなかった項目は入れない（0 や "open" に丸めない）
      ...(opts.sentAt ? { sent_at: opts.sentAt } : {}),
      ...(item.status ? { recruitment_status: item.status, recruitment_checked_at: opts.sentAt ?? new Date().toISOString() } : {}),
      ...(typeof item.rent === "number" ? { rent: item.rent } : {}),
    });
    out.sentProperties = spErr ? `error:${spErr.message}` : "inserted";
    // 2026-12-09 作業員D (B): 書式の無い会話で送った時、お客様の行が無ければ作って結ぶ（AUTO_CUSTOMER_FROM_SENT・既定 off）
    if (!spErr && !pcId) await ensureCustomerForSent(supabase, conversationId);
    return out;
  } catch (e) {
    console.warn("[sent-image-record] 失敗:", e instanceof Error ? e.message : e);
    return out;
  } finally {
    console.log(JSON.stringify({ tag: "sent-image-record", conversationId, source, ...out }));
  }
}
