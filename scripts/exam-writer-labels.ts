// scripts/exam-writer-labels.ts — 試験の問題ごとの書き手の札と作り直しの印を writer-labels.json に付ける（毎晩・係の晩の費用0の仕事・LLM なし・費用 0）
//   2026-12-24 夜 作業員W1（台帳 #1649・竹内さんの決め be7569b1・統括役 12/24 夜の5つの決まり）。決め方は scripts/lib/exam-writer-labels.ts（純関数）
//   読む物: scripts/brain-exam/problems.json（W2 の問題・書かない）・前の writer-labels.json。材料（W2 の札・writer の欄・出所の文）で決まらない問題だけ
//     messages（お客様の番の時刻から、スタッフが返すまでの窓の中のスタッフの送信・1問1回・limit 3）を読む。読みの誤りが1つ出たら残りは読まずに止める
//   既定は dry（数えるだけ・書かない）。書くのは --write の時だけ。DB を読むのは夜だけ（22〜8時 JST・--force-day は統括役の許しがある時だけ。昼の dry は読まずに数える）
//   画面に出すのは数と問題の id だけ（お客様の文・名前は出さない）。writer-labels.json は problems.json と同じく倉庫に入れない（.gitignore・係の作業ツリーに置く）
// 実行: npx tsx --env-file=.env.local scripts/exam-writer-labels.ts [--write] [--problems=<道>] [--out=<道>] [--max-lookups=400] [--force-day]
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { buildWriterLabels, needsLookup, problemHash, staffSendWindow, WRITER_LABELS_REL, type ExamProblemLite, type ExamWriterLabelsFile, type StaffSendIn } from "./lib/exam-writer-labels";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const has = (k: string) => process.argv.includes(`--${k}`);
const write = has("write");
const problemsPath = arg("problems") ?? join("scripts", "brain-exam", "problems.json");
const outPath = arg("out") ?? WRITER_LABELS_REL;
const maxLookups = Math.max(0, Number(arg("max-lookups") ?? 400) || 400);
const jstHour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", hour12: false }).format(new Date())) % 24;
const daytime = jstHour >= 8 && jstHour < 22 && !has("force-day");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const t0 = Date.now();
  if (!existsSync(problemsPath)) { console.error(`問題の置き場が無い: ${problemsPath}`); process.exit(1); }
  const problems = JSON.parse(readFileSync(problemsPath, "utf8")) as Array<ExamProblemLite & Record<string, unknown>>;
  if (!Array.isArray(problems) || problems.some((p) => !p || typeof p.id !== "string")) { console.error("problems.json の形が違う（id のある行の並びでない）"); process.exit(1); }
  const prev = existsSync(outPath) ? (JSON.parse(readFileSync(outPath, "utf8")) as ExamWriterLabelsFile) : null;
  const nowMs = Date.now();
  const need = problems.filter((p) => needsLookup(p, problemHash(p), prev?.labels?.[p.id], nowMs) && staffSendWindow(p));
  const lookups = new Map<string, StaffSendIn[] | null>();
  let reads = 0, stopped: string | null = null;
  if (need.length && daytime) {
    if (write) { console.error(`今は JST ${jstHour}時。messages を読むのは 22〜8時だけ（読む問題 ${need.length}・--force-day は統括役の許しがある時だけ）`); process.exit(2); }
    console.log(`今は JST ${jstHour}時＝messages は読まない（読む問題 ${need.length} は前の札のまま数える）`);
  } else if (need.length) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) { console.error("SUPABASE_SERVICE_ROLE_KEY が無い（--env-file=.env.local）"); process.exit(1); }
    const sb = createClient(url, key, { auth: { persistSession: false } });
    for (const p of need.slice(0, maxLookups)) {
      const w = staffSendWindow(p);
      if (!w) continue;
      const { data, error } = await sb.from("messages").select("id, created_at, staff_writer, staff_writer_confidence").eq("conversation_id", w.conv).eq("sender", "staff")
        .gte("created_at", w.from).lte("created_at", w.to).order("created_at").limit(3);
      reads++;
      if (error) { lookups.set(p.id, null); stopped = `${p.id}: ${error.message.slice(0, 120)}`; break; }
      lookups.set(p.id, (data ?? []) as StaffSendIn[]);
      await sleep(30);
    }
  }
  const file = buildWriterLabels({ problems, prev, lookups, nowIso: new Date().toISOString(), problemsPath: problemsPath.replace(/\\/g, "/") });
  const c = file.counts;
  const how = Object.entries(c).filter(([k]) => k.startsWith("how:")).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k.slice(4)} ${v}`).join("・");
  console.log(`書き手の札: ${file.problems}問 竹内さん ${c["writer:takeuchi"] ?? 0}・従業員 ${c["writer:employee"] ?? 0}・分からない ${c["writer:unknown"] ?? 0}（決め方: ${how}）`);
  console.log(`  作り直し待ち（従業員・分からない） ${c["rebuild:pending"] ?? 0}・材料の食い違い ${c.conflict ?? 0}・札の無い問題（読みの誤り・読み残し） ${c.unlabeled ?? 0}`);
  console.log(`  messages の読み ${reads}回（読む問題 ${need.length}${need.length > maxLookups ? `・上限 ${maxLookups}・残りは次の晩` : ""}）・${Math.round((Date.now() - t0) / 100) / 10}秒${stopped ? `・読みの誤りで止めた（${stopped}）` : ""}`);
  if (write) { writeFileSync(outPath, `${JSON.stringify(file, null, 1)}\n`); console.log(`  書いた: ${outPath}`); }
  else console.log("  dry（書かない・--write で書く）");
  if (stopped) process.exit(1);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
