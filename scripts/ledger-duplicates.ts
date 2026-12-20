// scripts/ledger-duplicates.ts — 台帳（work_items）の開いた行の重なりを出す（読むだけ・DB に書かない）
//   2026-12-10 作業員F（統括役の頼み）: 朝の点検の「二重の台帳の行」（system-check と同じ数え＝題の全文）と、題の頭（「（」の前）で同じ物の組。
//   dropped にするのは統括役が見てから（この台本は書かない）
// 実行: npx tsx --env-file=.env.local scripts/ledger-duplicates.ts [--head]（--head で題の頭の組も並べる）
import { createClient } from "@supabase/supabase-js";
import { duplicateGroups, titleHeadOf, type OpenRow } from "./lib/ledger-dedup";

async function main() {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "");
  const { data, error } = await sb.from("work_items").select("id,title,stage,switch_name,owner,created_at").not("stage", "in", "(done,dropped)").limit(5000);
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
  console.log(`■ 題の全文で同じ（朝の点検の「二重の台帳の行」と同じ数え）: 余り ${g.extraByTitle}（${g.byTitle.length}組）`);
  show(g.byTitle);
  if (process.argv.includes("--head")) {
    console.log(`\n■ 題の頭（「（」の前）で同じ: 余り ${g.extraByHead}（${g.byHead.length}組）`);
    show(g.byHead);
  }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
