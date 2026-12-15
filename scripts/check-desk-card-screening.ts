// scripts/check-desk-card-screening.ts — 今の AIX の担当の札（aix_desk_cards）が審査の事情の網に当たる行（読むだけ・DB を書かない・LLM なし）
// 2026-12-15 作業員W2。実行: npx tsx --env-file=.env.local scripts/check-desk-card-screening.ts
//   出す物は 鍵・語・区分・行の種類・取り除く表で外れるか だけ（札の本文は出さない）。こちらの文で表に無い当たりがあれば exit 1
import { createClient } from "@supabase/supabase-js";
import { deskCardScreeningHits, deskCardScreeningSummary } from "../app/lib/desk-card-screening-watch";

(async () => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) { console.error("SUPABASE_SERVICE_ROLE_KEY が無い（札の表は RLS 有効・サーバーの鍵だけで読める）"); process.exit(2); }
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const { data, error } = await sb.from("aix_desk_cards").select("key, card_text, generated_at");
  if (error) { console.error(error.message); process.exit(2); }
  const rows = (data ?? []) as Array<{ key: string; card_text: string | null; generated_at: string | null }>;
  const s = deskCardScreeningSummary(deskCardScreeningHits(rows.map((r) => ({ key: r.key, text: r.card_text }))));
  const latest = rows.map((r) => r.generated_at ?? "").sort().pop();
  console.log(`札 ${rows.length}枚（作り直し ${latest}）・網に当たる行 ${s.hits}（こちらの文で取り除く表に無い ${s.ownTextUncovered}・竹内さんの番＝お客様の文 ${s.staffExample}）`);
  for (const h of s.items) console.log(`  ${h.kind.padEnd(13)} ${h.coveredByExtra ? "表で外れる" : "表に無い  "} ${h.category}「${h.word}」 ${h.key}`);
  if (s.ownTextUncovered) process.exit(1);
})().catch((e) => { console.error(e); process.exit(2); });
