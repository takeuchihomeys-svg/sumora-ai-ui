// scripts/audit-ng-mention-asked.ts — FC_NG_EXCLUDE_ASKED の監査（2026-12-10 作業員C）
//   30日の見張りの番で最終チェックの pre に NG_PROPERTY_MENTION が出た番に ngExcludeAsked を当て、外した行・人の実送信・その物件への断りの記録を並べる（読むだけ）。
//   名簿は今の last_brain_meta（その時の名簿の上位集合に近い）・引用先は quoted_message_id。current_property・turn_contract は今の物（参考）
//   実行: npx tsx --env-file=.env.local scripts/audit-ng-mention-asked.ts [--days=30]
import { createClient } from "@supabase/supabase-js";
import { fetchAllRows } from "./lib/fetch-all-rows";
import { ngExcludeAsked, normBuildingName } from "../app/lib/ng-mention-asked";
const days = Number((process.argv.find((a) => a.startsWith("--days=")) ?? "--days=30").split("=")[1]);
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");
(async () => {
  const since = new Date(Date.now() - days * 86400000).toISOString();
  // 2026-12-24 W1（KB 4dfe36db・関所の頁なし）: 30日は 425行・60日で 928（--days を延ばすと 1,000 で切れる）→ 全部読む
  const turns = await fetchAllRows<{ id: number; conversation_id: string; customer_turn_at: string; customer_last_at: string; final_check: unknown; staff_texts: unknown; draft_last: string | null; draft_first: string | null }>((a, b) => sb.from("line_watch_turns").select("id, conversation_id, customer_turn_at, customer_last_at, final_check, staff_texts, draft_last, draft_first").gte("created_at", since).not("final_check", "is", null).order("id").range(a, b), { label: "line_watch_turns" });
  const hits = (turns ?? []).filter((t) => JSON.stringify((t.final_check as { pre?: unknown })?.pre ?? "").includes("NG_PROPERTY_MENTION"));
  let nRemoved = 0;
  for (const t of hits) {
    const { data: conv } = await sb.from("conversations").select("last_brain_meta").eq("id", t.conversation_id).single();
    const meta = (conv?.last_brain_meta ?? {}) as { property_search_params?: { ng_properties?: Array<{ property_name: string; room_no: string }> } };
    const ng = (meta.property_search_params?.ng_properties ?? []).filter((p) => p?.property_name).map((p) => `${p.property_name}${p.room_no ? ` ${p.room_no}` : ""}`);
    const { data: msgs } = await sb.from("messages").select("text, quoted_message_id, created_at").eq("conversation_id", t.conversation_id).eq("sender", "customer")
      .gte("created_at", t.customer_turn_at).lte("created_at", t.customer_last_at).order("created_at");
    const customerText = (msgs ?? []).map((m) => m.text).join("\n");
    const qid = (msgs ?? []).map((m) => m.quoted_message_id).filter(Boolean).pop();
    let quotedText = "";
    if (qid) { const { data: q } = await sb.from("messages").select("text").eq("conversation_id", t.conversation_id).eq("line_message_id", qid).maybeSingle(); quotedText = q?.text ?? ""; }
    const r = ngExcludeAsked({ ng, customerText, quotedText });
    const staff = JSON.stringify(t.staff_texts ?? "");
    const { data: sp } = await sb.from("sent_properties").select("property_name, room_no, customer_reaction").eq("conversation_id", t.conversation_id);
    const rows = r.removed.map((e) => {
      const named = staff.normalize("NFKC").replace(/\s/g, "").includes(e.split(/\s+/)[0].normalize("NFKC").replace(/\s/g, ""));
      const rx = (sp ?? []).filter((s) => normBuildingName(s.property_name) === normBuildingName(e.split(/\s+(?=[0-9]+$)/)[0])).map((s) => `${s.room_no ?? ""}:${s.customer_reaction ?? "-"}`).join(",");
      return `${e}｜人が名前を出した=${named ? "はい" : "いいえ"}｜反応=${rx || "-"}`;
    });
    if (r.removed.length) nRemoved++;
    console.log(`#${t.id} ${String(t.conversation_id).slice(0, 8)} ${String(t.customer_turn_at).slice(0, 10)} 外す=${r.removed.length}\n  客: ${customerText.replace(/\n/g, "/").slice(0, 90)}${quotedText ? `\n  引用: ${quotedText.replace(/\n/g, "/").slice(0, 70)}` : ""}\n  下書き: ${String(t.draft_last ?? t.draft_first ?? "").replace(/\n/g, "/").slice(0, 90)}\n  人: ${staff.slice(0, 120)}${rows.length ? "\n  " + rows.join("\n  ") : ""}`);
  }
  console.log(`\n対象 ${hits.length}番・外す行がある番 ${nRemoved}`);
})();
