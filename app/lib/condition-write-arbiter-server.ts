// app/lib/condition-write-arbiter-server.ts
// condition-write-arbiter.ts の DB の口（直前の履歴と根拠の発言の時刻を読む）。読むのは1人の直近6時間の履歴だけ（軽い）。
// スイッチ CONDITION_WRITE_ARBITER=shadow（既定）|on|off。off の時は DB を読まずにそのまま返す。
import type { SupabaseClient } from "@supabase/supabase-js";
import { arbitrateConditionUpdates, conditionWriteArbiterMode, REVERT_WINDOW_MS, type HistoryRowLike } from "./condition-write-arbiter";

export async function applyConditionWriteArbiter(
  db: SupabaseClient,
  args: { customerId: string; writer: string; messageId?: string | null; current: Record<string, unknown> | null; updates: Record<string, unknown>; convId?: string | null },
): Promise<Record<string, unknown>> {
  // 2026-12-12 作業員S2（竹内さん 12/12「地域や駅についてちゃんと読みとる」・AREA_LIST_LOOKBACK 既定 off・area-list-lookback.ts）: 空の希望エリアを1駅で埋める時、
  //   前の通（行ができる前も含む・24時間・10通）でお客様が並べた駅の列の一部なら列で書く（実物 e8154cab: 7駅の列の後の「大物で物件はないですか？」で「大物」だけになった）
  //   off の間は DB を読まずに何もしない（記録もしない）
  if ((args.writer === "brain_bridge" || args.writer === "condition_brain") && typeof args.updates.desired_area === "string" && args.messageId && !String(args.current?.desired_area ?? "").trim()) {
    try {
      const all = await import("./area-list-lookback");
      if (all.areaListLookbackOn()) {
        const { data: m } = await db.from("messages").select("text, created_at, conversation_id").eq("id", args.messageId).maybeSingle();
        const mm = (m ?? null) as { text?: string | null; created_at?: string; conversation_id?: string } | null;
        if (mm?.conversation_id && mm.created_at) {
          const { data: prev } = await db.from("messages").select("text").eq("conversation_id", mm.conversation_id).eq("sender", "customer")
            .lt("created_at", mm.created_at).gte("created_at", new Date(Date.parse(mm.created_at) - 864e5).toISOString()).order("created_at", { ascending: false }).limit(10);
          const w = all.widenFromEarlierList(args.updates.desired_area, args.current?.desired_area ?? null, mm.text ?? "", ((prev ?? []) as Array<{ text: string | null }>).map((x) => x.text));
          if (w) {
            console.log(JSON.stringify({ tag: "condition:area-list-lookback", writer: args.writer, convId: args.convId ?? null, from: w.from, to: w.value, n: w.stations.length }));
            args = { ...args, updates: { ...args.updates, desired_area: w.value } };
          }
        }
      }
    } catch { /* 読み直しの失敗で書き込みを止めない */ }
  }
  // 2026-12-05 作業員A（竹内さん 12/05 最優先・BRAIN_AREA_OWN_WORDS 既定 off）: ブレインの橋・条件ブレインが、地名の無いお客様の発言を根拠に希望エリアを書く形（30日で 5番）を止める。
  //   P4 と同じ判定（area-own-words）。off の間はログ condition:area-own-words だけ。書き手は brain_bridge・condition_brain だけ
  if ((args.writer === "brain_bridge" || args.writer === "condition_brain") && typeof args.updates.desired_area === "string" && args.messageId) {
    try {
      // ブレインは会話をまとめて書く＝根拠の発言だけでなく、その前の数通のお客様の発言（AREA_OWN_RECENT 既定 3通・24時間以内）にある地名も「お客様の言葉」とみなす
      //   （12/05 目の確かめ: condition_brain の「礼金が…」の番は、1通前のお客様の発言に北区・中央区・城東区・西区があった）
      const { data: m } = await db.from("messages").select("text, created_at, conversation_id").eq("id", args.messageId).maybeSingle();
      const mm = (m ?? null) as { text?: string | null; created_at?: string; conversation_id?: string } | null;
      let own = mm?.text ?? "";
      if (mm?.conversation_id && mm.created_at) {
        const n = Math.max(1, Math.min(10, Number(process.env.AREA_OWN_RECENT ?? "3") || 3));
        const { data: prev } = await db.from("messages").select("text").eq("conversation_id", mm.conversation_id).eq("sender", "customer")
          .lte("created_at", mm.created_at).gte("created_at", new Date(Date.parse(mm.created_at) - 864e5).toISOString()).order("created_at", { ascending: false }).limit(n);
        own = ((prev ?? []) as Array<{ text: string | null }>).map((x) => x.text ?? "").join(" ") || own;
      }
      const aow = await import("./area-own-words");
      const v = aow.areaInOwnWords(args.updates.desired_area as string, own, (args.current?.desired_area ?? null) as string | null);
      if (!v.ok) {
        const on = await aow.brainAreaOwnWordsOnFor(args.convId ?? null);
        console.log(JSON.stringify({ tag: "condition:area-own-words", writer: args.writer, convId: args.convId ?? null, on, cores: v.cores.length }));
        if (on) { const rest = { ...args.updates }; delete rest.desired_area; args = { ...args, updates: rest }; }
      }
    } catch { /* 判定の失敗で書き込みを止めない */ }
  }
  // 2026-12-09 作業員E ⑩（竹内さんの決定 12/09 f77f229c・PREF_MAP_WRITE_ARBITER 既定 off＝DB を読まずそのまま）: こだわりの地図の言った時刻と
  //   根拠の発言の言葉で、古い発言の読み直し・根拠の無い狭めを止める（pref-map-write-arbiter.ts）
  {
    const { applyPrefMapWriteArbiter } = await import("./pref-map-write-arbiter-server");
    args = { ...args, updates: await applyPrefMapWriteArbiter(db, args) };
  }
  const mode = conditionWriteArbiterMode();
  if (mode === "off" || !args.customerId || Object.keys(args.updates).length === 0) return args.updates;
  try {
    const now = new Date();
    const { data: hist } = await db.from("property_condition_history")
      .select("changed_field, old_value, new_value, source_message_id, created_at")
      .eq("property_customer_id", args.customerId)
      .gte("created_at", new Date(now.getTime() - REVERT_WINDOW_MS).toISOString())
      .order("created_at", { ascending: false }).limit(60);
    const rows = (hist ?? []) as HistoryRowLike[];
    if (!rows.length) return args.updates;
    const ids = [...new Set([args.messageId ?? "", ...rows.map((r) => String(r.source_message_id ?? "").split(":")[1] ?? "")].filter((x) => /^[0-9a-f-]{36}$/i.test(x)))];
    const at = new Map<string, string>();
    if (ids.length) {
      const { data: ms } = await db.from("messages").select("id, created_at").in("id", ids);
      for (const m of (ms ?? []) as Array<{ id: string; created_at: string }>) at.set(String(m.id), String(m.created_at));
    }
    const r = arbitrateConditionUpdates({
      mode, writer: args.writer, now: now.toISOString(), messageId: args.messageId ?? null, messageAt: args.messageId ? at.get(args.messageId) ?? null : null,
      current: args.current, updates: args.updates, history: rows, messageAtOf: (id) => at.get(id),
    });
    if (r.skipped.length) {
      // 2026-11-21 作業員M（台帳 #482・統括役の決め: 新しい表は作らず今ある記録に印・記録だけなので既定 on）: 止めた欄＝条件の更新の案を見張りの行
      //   （line_watch_turns.materials.brain.condition_suggest）に残す＝連携の地図 staff.condition_suggest の値の来る所。値は条件の語を30字まで（名前・連絡先の欄は条件に無い）
      if (args.convId) {
        try {
          const { noteWatchMaterials } = await import("@/app/lib/line-watch-materials-server");
          noteWatchMaterials(args.convId, "brain", "condition_suggest", { mode, writer: args.writer, fields: r.skipped.slice(0, 8).map((x) => ({ field: x.field, against: x.against?.writer ?? null, proposed: String(args.updates[x.field] ?? "").slice(0, 30) })) });
        } catch { /* 記録の失敗で本処理を止めない */ }
      }
      // 止めた欄＝「条件の更新の案」（画面に出すのは aix_feature_suggestions の案が通ってから）
      console.log(JSON.stringify({
        tag: mode === "on" ? "condition-arbiter:skip" : "condition-arbiter:shadow", convId: args.convId ?? null, customerId: args.customerId, writer: args.writer,
        fields: r.skipped.map((s) => ({ field: s.field, against: s.against?.writer, proposed: String(args.updates[s.field] ?? "").slice(0, 60) })),
      }));
    }
    return r.updates;
  } catch (e) {
    console.warn("[condition-arbiter]", e instanceof Error ? e.message : e);
    return args.updates;
  }
}
