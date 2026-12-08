// scripts/shadow-claude-confirm.ts — 影の比べ（DeepSeek）で「段上げの候補」になった直しの、段上げ前の Claude の確かめの口（2026-12-06 作業員A）
//
// 竹内さんの決め（12/06 21時台 ④）: shadowVerdictOf で段上げの候補になった直しだけ、段上げの前に Claude で1〜2回確かめる（最後の Claude の1日の上限 60 の中で＝exam-conductor が数えて止める）。
//   朝の段上げの1枚には「Claude の確かめ待ち」と出す（brain-shadow.shadowMorningLine・採点の cron の lines）。
// 使い方（読みは軽い・LLM は呼ばない）:
//   見る:   npx tsx --env-file=.env.local scripts/shadow-claude-confirm.ts
//           → 確かめ待ちの直しごとに、使う問題（影で違った番から D の入口が作った question_id・近づいた番を先に・最大2つ）と exam-conductor の積み方を出す
//   積んだ: npx tsx --env-file=.env.local scripts/shadow-claude-confirm.ts --queued=<SWITCH>               （shadow_targets.claude_check=pending）
//   結果:   npx tsx --env-file=.env.local scripts/shadow-claude-confirm.ts --record=<SWITCH> --result=pass|fail [--note=...]
import { createClient } from "@supabase/supabase-js";
import { shadowVerdictOf, claudeConfirmStateOf, claudeConfirmPick, shadowMorningLine, SHADOW_LINES } from "../app/lib/brain-shadow";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? null;

async function main() {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
  const queued = arg("queued"), record = arg("record");
  if (queued || record) {
    const sw = (queued ?? record) as string;
    const result = queued ? "pending" : String(arg("result") ?? "").toLowerCase();
    if (!["pending", "pass", "fail"].includes(result)) throw new Error("--result=pass|fail が要る");
    const { data, error } = await sb.from("shadow_targets").update({ claude_check: result, claude_check_at: new Date().toISOString(), claude_check_note: arg("note") }).eq("switch_name", sw).select("switch_name");
    if (error) throw new Error(error.message);
    if (!data?.length) throw new Error(`shadow_targets に ${sw} が無い`);
    console.log(`${sw}: claude_check=${result}`);
    return;
  }
  const since = new Date(Date.now() - SHADOW_LINES.windowDays * 86_400_000).toISOString();
  const { data: rows, error } = await sb.from("shadow_brain_runs").select("switch_name, provider, differs, outcome, question_id, created_at")
    .gte("created_at", since).eq("marked", true).is("error", null).limit(5000);
  if (error) throw new Error(error.message);
  const { data: tg } = await sb.from("shadow_targets").select("switch_name, claude_check");
  const checkOf = new Map(((tg ?? []) as Array<{ switch_name: string; claude_check: string | null }>).map((t) => [t.switch_name, t.claude_check]));
  const rs = (rows ?? []) as Array<{ switch_name: string; provider: string | null; differs: boolean | null; outcome: string | null; question_id: string | null; created_at: string }>;
  const verdicts = shadowVerdictOf(rs);
  if (!verdicts.length) { console.log("影の比べの行がまだ無い（直近7日）"); return; }
  for (const v of verdicts) {
    console.log(shadowMorningLine(v, checkOf.get(v.switch_name) ?? null));
    if (claudeConfirmStateOf(v, checkOf.get(v.switch_name)) !== "wait") continue;
    const qs = claudeConfirmPick(rs, v.switch_name);
    if (!qs.length) { console.log(`    問題がまだ無い（影で違った番から D の入口が question_id を付けるのを待つ）`); continue; }
    console.log(`    Claude の確かめ（${qs.length}問×1回・最後の Claude の1日の上限の中で）:`);
    console.log(`      npx tsx --env-file=.env.local scripts/exam-conductor.ts --add --label=shc-${v.switch_name.toLowerCase().slice(0, 24)} --owner=作業員A --switch=${v.switch_name} --cwd=<作業ツリー> --only=${qs.join(",")} --stage=brain --repeat=1 --env=LLM_TEST_FINAL_CLAUDE=1`);
    console.log(`      積んだら: scripts/shadow-claude-confirm.ts --queued=${v.switch_name}／結果: --record=${v.switch_name} --result=pass|fail`);
  }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
