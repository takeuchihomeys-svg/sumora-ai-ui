// scripts/ledger-duplicates.ts — 台帳（work_items）の開いた行の重なりを出す（読むだけ・DB に書かない）
//   2026-12-10 作業員F（統括役の頼み）: 題の全文で同じ組と、題の頭（「（」の前）で同じ物の組。
//   12/24 作業員W1: 朝の点検の「二重の台帳の行」は ledgerDupExtraOf（頭が12字以上なら頭・短ければ全文）に替えた＝下の2つを合わせた数
//   dropped にするのは統括役が見てから（この台本は書かない）
// 実行: npx tsx --env-file=.env.local scripts/ledger-duplicates.ts [--head]（--head で題の頭の組も並べる）
import { createClient } from "@supabase/supabase-js";
import { duplicateGroups, titleHeadOf, type OpenRow } from "./lib/ledger-dedup";
import { fetchAllRowsResult } from "./lib/fetch-all-rows";

async function main() {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "");
  // 2026-12-24 作業員W1（KB 4dfe36db・統括役の頼み）: .limit(N>1000) は1回 1,000行で静かに切れる＝.range で全部読む（開いた行が 1,000 を超えると後ろの二重が見えない）
  const { data, error } = await fetchAllRowsResult<OpenRow & { owner: string | null; created_at: string }>((a, b) => sb.from("work_items").select("id,title,stage,switch_name,owner,created_at").not("stage", "in", "(done,dropped)").order("id").range(a, b), { label: "ledger-duplicates work_items", enabled: true });
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as Array<OpenRow & { owner: string | null; created_at: string }>;
  const g = duplicateGroups(rows);
  const show = (gs: OpenRow[][]) => {
    for (const grp of gs) {
      const r0 = grp[0] as (typeof rows)[number];
      console.log(`  ${titleHeadOf(r0.title).slice(0, 70)}（${grp.length}行）: ${grp.map((r) => `#${r.id}${r.stage !== "todo" ? `[${r.stage}]` : ""}`).join(" ")}  残す候補 #${grp[0].id}`);
    }
  };
  console.log(`開いた行 ${rows.length}`);
  console.log(`■ 題の全文で同じ: 余り ${g.extraByTitle}（${g.byTitle.length}組）`);
  show(g.byTitle);
  if (process.argv.includes("--head")) {
    console.log(`\n■ 題の頭（「（」の前）で同じ: 余り ${g.extraByHead}（${g.byHead.length}組）`);
    show(g.byHead);
  }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
