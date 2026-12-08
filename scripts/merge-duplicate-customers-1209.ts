// scripts/merge-duplicate-customers-1209.ts — 同じ LINE の人の重複の行を本物に寄せ、写しに印を付けて残す（作業員D・2026-12-09・竹内さんの決め 12/09 案(2)）
//
// 組（同じ line_user_id・同じ account・親の行。寄せ先は会話・送った物件・書式の生の字がある方。どちらにも無い組は先に作った方）:
//   1f1653cb（本物）← 2b4eb48d（写し）: 2つとも 05-31 12:32:08 に 15ms 差で作られ、書式あり・送った物件0・会話の結び無し・条件の値も同じ。
//     決め手が無いので sync-from-screening の守り（同じ LINE の行は作った順の古い方に結ぶ）と同じく、先に作った 1f1653cb を本物にする。
//     結ばれていない同じ LINE・同じアカウントの会話（5aa2b424）があるので、本物に結ぶ（空きだけの条件付き）。
//   d29eb260（本物）← a19e2aed（写し）: 本物は会話 71697d1c（44通）が結ばれ、状態は物件探し。写しは何も持たない
//   671ecc00（本物）← f379adf3（写し）: 本物は会話2つ・送った物件14・ピックアップ10・書式の生の字あり。写しは検索の記録だけ
//   ※ 統括役の頼みの文は a19e2aed→671ecc00・f379adf3→d29eb260 だったが、LINE の id が合うのは a19e2aed↔d29eb260・f379adf3↔671ecc00（下の確かめで止まる）
//
// 寄せる表（property_customer_id 等を持つ表を全部洗い出した・12/09）: 会話・送った物件・ピックアップ・条件の段の決め・統括の番の印・事実の台帳・見積・
//   物件の判定・候補の束・ピックアップの完了・メモ・検索の焦点・選び方の型・オススメの写し・検索の記録（search_audits・text）・見張り（screen_watch_events・text）・
//   拡張の写し（extension_snapshots・text）・次の一手の記録（next_action_logs.customer_id）
// 寄せない表: property_condition_history（その行の値の変わり方の記録＝写しの行の物として残す）・automation_commands.customer_ids（流し終えた命令の記録の配列）・
//   winning_pattern_logs（customer_id が会話か顧客か混ざる記録）
// 印: status=merged・property_memo の先頭に「写し: 本物 <id> に寄せた（…）」（customer-merged.ts・新しい列なし）。条件の履歴に status の変わりを1行。
// 既定は書かない（--dry-run と同じ・前後を出すだけ）。--apply --out=<json> の時だけ書く。条件付きの update（.eq(列, 写しの id)）・消さない。22時より後。
// 使い方: npx tsx --env-file=.env.local scripts/merge-duplicate-customers-1209.ts [--apply --out=<json>]
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { MERGED_STATUS, withMergedMemo } from "../app/lib/customer-merged";

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!) as SupabaseClient;
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=").slice(1).join("=");
const apply = process.argv.includes("--apply");
const WHY = "同じ LINE の人の重複の行・竹内さんの決め 12/09";

const PAIRS: Array<{ real: string; copy: string; why: string }> = [
  { real: "1f1653cb-aaad-4c2e-976e-1989487718a7", copy: "2b4eb48d-dd61-4bb0-8c14-08ee8d77891e", why: "15ms 差で同時に作られた2行・どちらも会話・送った物件なし・先に作った方を本物（sync-from-screening の守りと同じ）" },
  { real: "d29eb260-9520-49bc-a2a8-15ed404bbf9e", copy: "a19e2aed-8bc3-4583-a1d1-15d8c1a45182", why: "本物は会話が結ばれ物件探しの状態・写しは何も持たない" },
  { real: "671ecc00-3096-4cb8-bc69-7bcca09a75b0", copy: "f379adf3-ad58-4e61-98d5-3a70f99c0041", why: "本物は会話2つ・送った物件・ピックアップ・書式の生の字あり" },
];
const MOVE: Array<{ table: string; col: string }> = [
  { table: "conversations", col: "property_customer_id" }, { table: "sent_properties", col: "property_customer_id" },
  { table: "property_pickups", col: "property_customer_id" }, { table: "condition_scope_decisions", col: "property_customer_id" },
  { table: "conductor_turn_vectors", col: "property_customer_id" }, { table: "customer_fact_ledger", col: "property_customer_id" },
  { table: "estimate_records", col: "property_customer_id" }, { table: "property_brain_judgments", col: "property_customer_id" },
  { table: "property_candidate_pools", col: "property_customer_id" }, { table: "property_pickup_completions", col: "property_customer_id" },
  { table: "property_pickup_notes", col: "property_customer_id" }, { table: "property_search_focus", col: "property_customer_id" },
  { table: "property_selection_patterns", col: "property_customer_id" }, { table: "recommendation_snapshots", col: "property_customer_id" },
  { table: "search_audits", col: "property_customer_id" }, { table: "screen_watch_events", col: "property_customer_id" },
  { table: "extension_snapshots", col: "property_customer_id" }, { table: "next_action_logs", col: "customer_id" },
];
type Pc = { id: string; line_user_id: string | null; account: string | null; status: string | null; property_memo: string | null; parent_customer_id: string | null };

(async () => {
  if (apply && !arg("out")) throw new Error("--apply には --out=<前後の JSON> が要る");
  const out: Array<Record<string, unknown>> = [];
  for (const p of PAIRS) {
    const { data: rows, error } = await db.from("property_customers").select("id, line_user_id, account, status, property_memo, parent_customer_id").in("id", [p.real, p.copy]);
    if (error) throw new Error(error.message);
    const real = (rows ?? []).find((r) => r.id === p.real) as Pc | undefined, copy = (rows ?? []).find((r) => r.id === p.copy) as Pc | undefined;
    if (!real || !copy) { console.log(`  ${p.copy.slice(0, 8)}: 行が無い・飛ばす`); continue; }
    // 確かめ: 同じ LINE・同じアカウント・どちらも親の行・写しにまだ印が無い
    if (!real.line_user_id || real.line_user_id !== copy.line_user_id || real.account !== copy.account || real.parent_customer_id || copy.parent_customer_id) {
      console.log(`  ${p.copy.slice(0, 8)} → ${p.real.slice(0, 8)}: LINE・アカウントが合わない／子の行・止める`); out.push({ pair: p, stopped: "mismatch" }); continue;
    }
    if (copy.status === MERGED_STATUS) { console.log(`  ${p.copy.slice(0, 8)}: もう印がある・飛ばす`); continue; }
    const item: Record<string, unknown> = { real: p.real, copy: p.copy, why: p.why, moves: [] as unknown[] };
    console.log(`■ ${p.copy.slice(0, 8)}（写し）→ ${p.real.slice(0, 8)}（本物）: ${p.why}`);
    for (const m of MOVE) {
      // id の列が無い表（conductor_turn_vectors 等）もあるので、数は head で数え、書く時は列の値だけで絞る（条件付き）
      const { count, error: e } = await db.from(m.table).select("*", { count: "exact", head: true }).eq(m.col, p.copy);
      if (e) { console.log(`    ${m.table}: 読めない ${e.message}`); continue; }
      if (!count) continue;
      const { data: hit } = await db.from(m.table).select("id").eq(m.col, p.copy).limit(1000);
      const ids = ((hit ?? []) as Array<{ id: string | number }>).map((r) => r.id);
      let moved = 0;
      if (apply) {
        const { data: up, error: ue } = await db.from(m.table).update({ [m.col]: p.real }).eq(m.col, p.copy).select(m.col);
        if (ue) console.log(`    ${m.table}: 書けない ${ue.message}`); else moved = (up ?? []).length;
      }
      (item.moves as unknown[]).push({ table: m.table, col: m.col, ids, before: p.copy, after: p.real, moved });
      console.log(`    ${m.table}: ${count}行（前 ${p.copy.slice(0, 8)} → 後 ${p.real.slice(0, 8)}）${apply ? `・寄せた ${moved}` : ""}`);
    }
    // 同じ LINE・同じアカウントで、まだ結ばれていない会話は本物に結ぶ（空きだけ）
    const { data: free } = await db.from("conversations").select("id").eq("line_user_id", real.line_user_id).eq("account", real.account ?? "").is("property_customer_id", null);
    for (const c of (free ?? []) as Array<{ id: string }>) {
      let linked = 0, filled = 0;
      if (apply) {
        const { data: up } = await db.from("conversations").update({ property_customer_id: p.real }).eq("id", c.id).is("property_customer_id", null).select("id");
        linked = (up ?? []).length;
        const { data: sp } = await db.from("sent_properties").update({ property_customer_id: p.real }).eq("conversation_id", c.id).is("property_customer_id", null).select("id");
        filled = (sp ?? []).length;
      }
      (item.moves as unknown[]).push({ table: "conversations(link)", ids: [c.id], before: null, after: p.real, moved: linked, sent_filled: filled });
      console.log(`    結ばれていない会話 ${c.id.slice(0, 8)} を本物に結ぶ${apply ? `・結んだ ${linked}・送った物件 ${filled}` : ""}`);
    }
    // 写しに印（条件付き: 前の status のまま）
    const after = { status: MERGED_STATUS, property_memo: withMergedMemo(copy.property_memo, p.real, WHY) };
    item.copy_before = { status: copy.status, property_memo: copy.property_memo };
    item.copy_after = after;
    console.log(`    写しの印: status ${copy.status} → ${MERGED_STATUS}・memo の先頭に「写し: 本物 ${p.real.slice(0, 8)}… に寄せた」`);
    if (apply) {
      const q = db.from("property_customers").update(after).eq("id", p.copy);
      const { data: up, error: ue } = await (copy.status == null ? q.is("status", null) : q.eq("status", copy.status)).select("id");
      item.marked = !ue && (up ?? []).length === 1;
      if (item.marked) await db.from("property_condition_history").insert({ property_customer_id: p.copy, changed_field: "status", old_value: copy.status, new_value: MERGED_STATUS, source_message_id: "merge_duplicate_1209" });
      console.log(`    印を付けた: ${item.marked}${ue ? `・${ue.message}` : ""}`);
    }
    out.push(item);
  }
  if (arg("out")) { writeFileSync(arg("out")!, JSON.stringify({ at: new Date().toISOString(), apply, pairs: out }, null, 1)); console.log(`前後: ${arg("out")}`); }
  if (!apply) console.log("（書いていない・--apply --out=<json> で書く）");
})().catch((e) => { console.error(e); process.exit(1); });
