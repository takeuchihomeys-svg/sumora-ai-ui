// scripts/audit-staff-added-phrases.ts — スタッフが毎回足す一言の型の表（台帳 #815・LLM なし・費用0・DB は日付と会話で絞った軽い読み）
// 2026-11-27 作業員L（統括役の頼み）: line_watch_turns（番ごとの AI の下書き draft_last と実送信 staff_texts）を、書き手（messages.staff_writer='takeuchi' が竹内さん本人）で分け、
//   場面（scene_key・無ければ tpo_label）×一言の型×足した割合を出す。文は出さない（型の名前と数だけ）。申込以降の番は数えない
// 2026-12-16 作業員W1: 読みを scripts/lib/staff-added-phrases-load.ts に切り出し、書き直しを除いた「足した／消した」の表（--edited・既定で一緒に出す）を足した
// 実行: npx tsx --env-file=.env.local scripts/audit-staff-added-phrases.ts [--days=60] [--min=5] [--kept=0.5] [--json=<file>]
import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { phraseTable, editedPhraseRates, draftKeptRatio, staffAddedMorningLine, PHRASE_JA } from "./lib/staff-added-phrases";
import { loadAddedTurns } from "./lib/staff-added-phrases-load";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;

async function main() {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)!, { auth: { persistSession: false } });
  const days = Number(arg("days", "60")) || 60;
  const turns = await loadAddedTurns(sb as never, days);
  const tbl = phraseTable(turns, Number(arg("min", "5")) || 5);
  console.log(`スタッフが足した一言の型（${days}日・下書きと実送信が揃う番 ${turns.length}・うち竹内さん本人 ${turns.filter((t) => t.writer === "takeuchi").length}・申込以降は除く）`);
  for (const who of ["竹内さん", "全員"] as const) {
    console.log(`\n## ${who}（足した割合の高い順・上位15・書き直しも含む）`);
    for (const r of tbl.filter((x) => x.who === who).slice(0, 15)) console.log(`- ${r.scene}｜${PHRASE_JA[r.kind]}｜${r.share}%（${r.added}/${r.turns}番）`);
  }
  const minKept = Number(arg("kept", "0.5")) || 0.5;
  const rates = editedPhraseRates(turns, { minKept, minLack: 8 });
  const kept = turns.filter((t) => !t.scene.startsWith("対象外") && draftKeptRatio(t.draft, t.sent) >= minKept).length;
  console.log(`\n## 書き直しを除いた番（下書きの2字の組が ${minKept * 100}% 以上残る ${kept}番）: 下書きに無い時に足した割合／下書きに有る時に消した割合（上位20）`);
  for (const r of rates.slice(0, 20)) console.log(`- ${r.scene}｜${PHRASE_JA[r.kind].split("（")[0]}｜足した ${r.addPct}%（${r.added}/${r.lack}）・消した ${r.removePct ?? "-"}%（${r.removed}/${r.had}）・竹内さん ${r.tkAdded}/${r.tkLack}`);
  console.log(`\n${staffAddedMorningLine(rates, kept, days)}`);
  if (arg("json")) writeFileSync(arg("json"), JSON.stringify({ at: new Date().toISOString(), days, turns: turns.length, table: tbl, edited: { minKept, kept, rates } }, null, 1));
}
main().catch((e) => { console.error(e); process.exit(1); });
