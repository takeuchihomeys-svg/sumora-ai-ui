// scripts/handoff-log.ts — 統括役が作業員に渡した頼みを <exam-cache>/handoffs.jsonl に1行足す（作業員L・2026-12-01・DB なし・LLM なし）
//   gap-intake（重ねない）と handoff-drafts（二重を除く）が7日の内の題を読む。題は1行・200字まで・お客様の名前や本文は書かない（会話は頭8字だけ）。
//   実行: npx tsx scripts/handoff-log.ts --to=作業員L --title="現状把握の物差しを毎晩1行"
import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { handoffLineOf } from "./lib/handoff-drafts";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
try {
  const line = handoffLineOf({ to: arg("to"), title: arg("title") });
  const f = join(examCacheRoot(), "handoffs.jsonl");
  appendFileSync(f, line + "\n");
  console.log(`足した: ${f}\n  ${line}`);
} catch (e) { console.error(String(e instanceof Error ? e.message : e)); process.exitCode = 1; }
