// scripts/audit-search-view-bare.ts — 検索の見立ての家賃（rentBasisOf）を、CONDITION_TIERS_BARE_UNITS の off と on で過去のお客様の通に当てて比べる（読むだけ・LLM なし・2026-12-04 作業員A・#820 のつなぎ）
//   画面には件数と、違った答えの「欄の答えの字（金額の所だけ・40字まで）→ off の万 → on の万」だけを出す（名前・会話の id は出さない）。夜に流す
//   実行: npx tsx --env-file=.env.local scripts/audit-search-view-bare.ts [--days=60] [--limit=400]
import { createClient } from "@supabase/supabase-js";
import { rentBasisOf } from "../app/lib/search-condition-view";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
(async () => {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
  const since = new Date(Date.now() - Number(arg("days", "60")) * 86400_000).toISOString();
  const { data, error } = await sb.from("messages").select("text").eq("sender", "customer").gte("created_at", since)
    .or("text.ilike.%管理費込%,text.ilike.%共益費込%,text.ilike.%駐車場と併せて%,text.ilike.%駐車場込%").order("created_at", { ascending: false }).limit(Number(arg("limit", "400")));
  if (error) { console.error(error.message); process.exit(1); }
  let n = 0, same = 0, diff = 0, offNull = 0, onNull = 0;
  const rows: string[] = [];
  for (const r of (data ?? []) as Array<{ text: string | null }>) {
    const t = String(r.text ?? "");
    const a = rentBasisOf([t]), b = rentBasisOf([t], { bareUnits: true });
    if (!a && !b) continue;
    n++;
    if (a?.amountMan == null) offNull++;
    if (b?.amountMan == null) onNull++;
    if (a?.basis === b?.basis && a?.amountMan === b?.amountMan) { same++; continue; }
    diff++;
    const q = (b ?? a)!.quote.replace(/\n/g, " ");
    // 金額の所だけ（込みの見出しの後ろ 30字）
    const k = t.normalize("NFKC").search(/管理費込|共益費込|駐車場/);
    const seg = k >= 0 ? t.normalize("NFKC").slice(k, k + 40).replace(/\s+/g, " ") : q;
    rows.push(`  ${seg} → off ${a?.basis ?? "-"} ${a?.amountMan ?? "-"} ／ on ${b?.basis ?? "-"} ${b?.amountMan ?? "-"}`);
  }
  console.log(JSON.stringify({ messages: (data ?? []).length, read: n, same, diff, offNoAmount: offNull, onNoAmount: onNull }));
  for (const x of rows) console.log(x);
})();
