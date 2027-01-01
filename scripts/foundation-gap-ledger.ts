// scripts/foundation-gap-ledger.ts — 土台の穴を台帳へ（晩の仕事・台帳 #2221・#1879 と同じ道・KB 99b8b6b5・178b3086・LLM 0）
//   npx tsx --env-file=.env.local scripts/foundation-gap-ledger.ts            … 計画を出すだけ（書かない）
//   npx tsx --env-file=.env.local scripts/foundation-gap-ledger.ts --apply    … 台帳と quality_daily foundation_gap:summary に書く（既定 on・止める時は REACH_GAP_FOUNDATION=off）
// 2027-01-01 作業員W1（竹内さん 01/01 13時台「これでどこまで質上がっていくか」「足りていない土台みつかればいれるようにする」・統括役 問3＝ア）:
//   事実の根（scripts/audit-fact-root.ts）と外れの層（scripts/audit-miss-layer.ts）が毎晩 quality_daily foundation_gap:<出す所> に書いた土台の穴の型
//   （土台が無い・取り切れていない・材料に載らない・木・駅・部品の 持つ／届く）を、型ごとに1行の台帳にする。作り方と閉じ方は #1879 と同じ
//   （2晩続いたら作る・数が変われば番の数と会話 id8 を1行足す・2晩続けて 0 で本番の数つきで閉じる）。決まりは scripts/lib/foundation-gap-rows.ts・書くのは scripts/lib/reach-gap-run.ts。
//   晩の鎖では事実の根のすぐ後の1本（同じ晩の型を読む）。流れの点検 reach_gaps_linked が、on の時に台帳へ写していない型と止まった行を赤にする。
import { createClient } from "@supabase/supabase-js";
import { runFoundationGapLedger } from "./lib/reach-gap-run";

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) { console.error("NEXT_PUBLIC_SUPABASE_URL・SUPABASE_SERVICE_ROLE_KEY が無い（--env-file=.env.local）"); process.exit(1); }
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const r = await runFoundationGapLedger(sb, { apply: process.argv.includes("--apply") });
  for (const e of r.errors) console.error(e);
  if (r.errors.length) process.exitCode = 1;
}

main().catch((e) => { console.error(e instanceof Error ? e.stack ?? e.message : String(e)); process.exit(1); });
