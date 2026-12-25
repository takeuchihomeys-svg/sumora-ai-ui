// scripts/merge-precheck.ts — 合流の前の機械の門（台帳 #1674 v1・記録だけ）: 合流待ちの sha を頭にまとめ、main との食い違い・頭どうしの食い違い・
//   入れない sha の混入・画面の束の新しいサーバーの取り込みを出す（中身は scripts/lib/merge-precheck.ts）
// 使い方: npx tsx --env-file=.env.local scripts/merge-precheck.ts [--json] [--cwd=<倉庫の写し>]
//   読むのは work_log の14日の sha の行（merge-wait と同じ）と手元の git だけ。DB に書かない・ref を動かさない・push しない・LLM 0
// 2026-12-25 作業員W2（#1674・統括役 12/25 1:30「統括役の合流の時には全部緑の物だけ」）
import { createClient } from "@supabase/supabase-js";
import { mergeWaitFacts } from "./lib/merge-wait";
import { readPrecheck, precheckLines, gitExecIn } from "./lib/merge-precheck";

if (process.argv[1]?.endsWith("merge-precheck.ts")) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) { console.error("NEXT_PUBLIC_SUPABASE_URL・SUPABASE_SERVICE_ROLE_KEY が無い（--env-file=.env.local）"); process.exit(1); }
  const cwd = process.argv.find((a) => a.startsWith("--cwd="))?.slice(6) || process.cwd();
  const sb = createClient(url, key, { auth: { persistSession: false } });
  mergeWaitFacts(sb, Date.now(), { cwd }).then((f) => {
    const p = f ? readPrecheck(gitExecIn(cwd), f) : null;
    if (process.argv.includes("--json")) console.log(JSON.stringify(p, null, 2));
    else console.log(precheckLines(p).join("\n"));
  }).catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); });
}
