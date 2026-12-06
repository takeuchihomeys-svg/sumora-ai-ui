// scripts/gate-aix-card-material.ts — AIX の文の試験を積む前の関所: 札（AIX_BRAIN_READ_CARD）と2通目の決めた事（AIX_SECOND_DECIDED）が、
//   問題の写し（q.snap.testBrainMeta）と入力の会話で「材料が変わる」問題を数える（読むだけ・DB/LLM なし・2026-12-06 作業員A・#796）
//   札は aix-template-generate（2通目）の道だけで効く＝route がそれ以外の問題は数えない。
//   出す物: 形ごと（札の今の形／その場の目的・中期つき／絞った形／決めた事）に材料が出る問題の id（名前・本文は出さない）
//   実行: npx tsx scripts/gate-aix-card-material.ts [--qfile=questions.json]（置き場は <倉庫の根>/.claude/exam-cache/aix-text-exam）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { aixBrainReadCard, trailingCustomerText } from "../app/lib/aix-brain-read-card";
import { aixSecondDecidedNote } from "../app/lib/writer-decided-lines";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const file = join(examCacheRoot(), "aix-text-exam", arg("qfile", "questions.json"));
type Q = { id: string; route?: string; body?: Record<string, unknown>; snap?: { testBrainMeta?: Record<string, unknown> } };
const j = JSON.parse(readFileSync(file, "utf8")) as Q[] | { questions: Q[] };
const qs = (Array.isArray(j) ? j : j.questions).filter((q) => String(q.route ?? "").includes("aix-template-generate"));
const hit: Record<string, string[]> = { card: [], card_live: [], card_narrow_live: [], decided: [] };
for (const q of qs) {
  const meta = (q.snap?.testBrainMeta ?? null) as Parameters<typeof aixBrainReadCard>[0];
  const live = trailingCustomerText(((q.body?.recentMessages ?? q.body?.messages ?? []) as Array<{ sender?: string; text?: string }>));
  if (aixBrainReadCard(meta)) hit.card.push(q.id);
  if (aixBrainReadCard(meta, { liveCustomerText: live })) hit.card_live.push(q.id);
  if (aixBrainReadCard(meta, { liveCustomerText: live, narrow: true })) hit.card_narrow_live.push(q.id);
  if (aixSecondDecidedNote(meta as Record<string, unknown> | null, { situationNoteOn: false })) hit.decided.push(q.id);
}
console.log(`関所（${arg("qfile", "questions.json")}・2通目の問題 ${qs.length}）`);
for (const [k, ids] of Object.entries(hit)) console.log(`  ${k}: ${ids.length}${ids.length ? `  ${ids.join(",")}` : ""}`);
console.log(Object.values(hit).some((ids) => ids.length >= 3) ? "→ 3問以上の形あり（積んでよい）" : "→ どの形も3問未満（積まない）");
