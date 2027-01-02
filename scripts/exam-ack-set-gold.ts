// scripts/exam-ack-set-gold.ts — 「約束の返信は済み・お客様はお礼・了承だけ」の問題の正解を、竹内さんの決め（2d0f33cf・d9dbb756・4caa9324）にそろえる
// 2027-01-02 統括役（台帳 #2307）。LLM なし・DB なし・費用0。見分けは app/lib/aix-set-turn.ts・直し方は scripts/lib/ack-set-gold.ts
// 使い方: npx tsx scripts/exam-ack-set-gold.ts            … 直す問題を出すだけ
//         npx tsx scripts/exam-ack-set-gold.ts --apply    … spec.json を直し、会話の写しを新しい正解の名前で共有の置き場に置き直す（正解を直すと写しの名前が変わる＝置き直さないと今夜その問題が抜ける）
//         npx tsx scripts/exam-ack-set-gold.ts --check    … 食い違いが残っていれば終わりの番号 1
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { ackSetFixOf, ACK_SET_KEEP, applyAckSetFix, type GoldProblem } from "./lib/ack-set-gold";
import { fillProblemsFromShared, publishProblems, readSharedProblem, specPart } from "./lib/exam-problems-store";

const SPEC_FILE = "scripts/brain-exam/spec.json", PROBLEMS_FILE = "scripts/brain-exam/problems.json";
type Obj = Record<string, unknown>;
const has = (k: string) => process.argv.includes(`--${k}`);
const raw = readFileSync(SPEC_FILE, "utf8"), crlf = /\r\n/.test(raw);
const spec = JSON.parse(raw) as Obj[];
const local = existsSync(PROBLEMS_FILE) ? (JSON.parse(readFileSync(PROBLEMS_FILE, "utf8")) as Obj[]) : [];
const filled = fillProblemsFromShared<Obj>(spec, local, { addMissing: () => true });
const byId = new Map(filled.problems.map((p) => [String(p.id), p]));
const found: Array<{ s: Obj; p: Obj; f: NonNullable<ReturnType<typeof ackSetFixOf>> }> = [];
for (const s of spec) {
  const p = byId.get(String(s.id));
  if (!p || !Array.isArray(p.context)) continue;
  const f = ackSetFixOf({ ...(p as unknown as GoldProblem), ...(specPart(s) as unknown as GoldProblem) });
  if (f) found.push({ s, p, f });
}
// 守りの問題（下書きの文を見る）が返信しない番に乗っている物は、正解を直さずに別の番へ替える（人の手・q813 → q901 の形）
const fixes = found.filter(({ f }) => !f.swap), swaps = found.filter(({ f }) => f.swap);
console.log(`問題 ${spec.length}・会話の写しのある問題 ${byId.size}・写しの無い問題 ${filled.missing.length}（${filled.missing.slice(0, 8).join("・")}）`);
console.log(`正解を直す問題 ${fixes.length}・わざと残す ${Object.keys(ACK_SET_KEEP).join("・")}`);
for (const { f } of swaps) console.log(`  ⚠ ${f.id}: ${f.swap}`);
for (const { f } of fixes) console.log(`  ${f.id}｜約束 ${f.turn.promises.join("+")}｜${f.from.join("|")} → ${f.accept.join("|")}${f.mustNot.length ? `｜✕${f.mustNot.join("|")}` : ""}`);
if (has("apply") && fixes.length) {
  const pubs: Obj[] = [];
  for (const { s, p, f } of fixes) {
    applyAckSetFix(s, f);
    pubs.push({ ...p, ...specPart(s) }); // 会話の写しはそのまま・正解の欄だけ新しく
  }
  const out = JSON.stringify(spec, null, 1);
  writeFileSync(SPEC_FILE, crlf ? out.replace(/\n/g, "\r\n") : out);
  const n = publishProblems(pubs), back = fixes.filter(({ s }) => readSharedProblem(s)).length;
  console.log(`書いた: ${SPEC_FILE}・共有の置き場に ${n}問（新しい正解で読み戻せた ${back}/${fixes.length}）`);
  if (back !== fixes.length) { console.error("✗ 新しい正解で読めない問題がある＝今夜の試験で抜ける"); process.exit(1); }
}
if (has("check") && found.length) process.exit(1);
