// scripts/audit-p4-area-own-words.ts — P4 の希望エリアの書き換え（property_condition_history・source p4:）に「お客様の字に地名があるか」を当てる（読むだけ・LLM なし・2026-12-05 作業員A）
//   止まる番を全部出す（お客様の字は地名の所だけ40字・会話の頭8字・名前は出さない）。誤削除0の線を目で確かめる用
//   実行: npx tsx --env-file=.env.local scripts/audit-p4-area-own-words.ts [--days=30] [--writer=p4]
import { createClient } from "@supabase/supabase-js";
import { areaInOwnWords } from "../app/lib/area-own-words";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
(async () => {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
  const since = new Date(Date.now() - Number(arg("days", "30")) * 864e5).toISOString();
  const writer = arg("writer", "p4");
  const { data } = await sb.from("property_condition_history").select("created_at, property_customer_id, old_value, new_value, source_message_id")
    .eq("changed_field", "desired_area").like("source_message_id", `${writer}:%`).gte("created_at", since).order("created_at", { ascending: false }).limit(500);
  const rows = (data ?? []) as Array<{ created_at: string; property_customer_id: string; old_value: string | null; new_value: string | null; source_message_id: string }>;
  let ok = 0, blocked = 0, noMsg = 0;
  for (const r of rows) {
    const mid = r.source_message_id.split(":")[1];
    const { data: m0 } = await sb.from("messages").select("text, conversation_id, created_at").eq("id", mid).maybeSingle();
    // --recent=N: 根拠の発言とその前の N-1 通のお客様の発言（24時間以内）を合わせて見る（ブレインの書き手の本番の判定と同じ）
    const recentN = Number(arg("recent", "1"));
    let m = m0 as { text: string | null; conversation_id: string; created_at: string } | null;
    if (m && recentN > 1) {
      const { data: prev } = await sb.from("messages").select("text").eq("conversation_id", m.conversation_id).eq("sender", "customer").lte("created_at", m.created_at).gte("created_at", new Date(Date.parse(m.created_at) - 864e5).toISOString()).order("created_at", { ascending: false }).limit(recentN);
      m = { ...m, text: ((prev ?? []) as Array<{ text: string | null }>).map((x) => x.text ?? "").join(" ") || m.text };
    }
    if (!m) { noMsg++; console.log(`  元の発言なし ${r.created_at.slice(0, 16)} pc ${r.property_customer_id.slice(0, 8)} → 新 ${String(r.new_value ?? "").slice(0, 40)}`); continue; }
    // 足した分だけを見る（前の値に無かった地名・areaInOwnWords の3つ目）
    const v = areaInOwnWords(r.new_value, (m as { text: string | null }).text, r.old_value);
    if (v.ok) ok++;
    else { blocked++; console.log(`  止まる ${r.created_at.slice(0, 16)} 会話 ${String((m as { conversation_id: string }).conversation_id).slice(0, 8)} 足した地名「${v.cores.join("・").slice(0, 40)}」｜お客様の字（地名の所）「${String((m as { text: string | null }).text ?? "").replace(/\s+/g, " ").slice(0, 40)}」`); }
  }
  console.log(JSON.stringify({ writer, rows: rows.length, ok, blocked, noMsg }));
})().catch((e) => { console.error(e); process.exit(1); });
