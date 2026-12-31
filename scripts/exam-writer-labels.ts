// scripts/exam-writer-labels.ts — 試験の問題ごとの書き手の札と作り直しの印を writer-labels.json に付ける（毎晩・係の晩の費用0の仕事・LLM なし・費用 0）
//   2026-12-24 夜 作業員W1（台帳 #1649・竹内さんの決め be7569b1・統括役 12/24 夜の5つの決まり）。決め方は scripts/lib/exam-writer-labels.ts（純関数）
//   読む物: scripts/brain-exam/problems.json（W2 の問題・書かない）・前の writer-labels.json。材料（W2 の札・writer の欄・出所の文）で決まらない問題だけ
//     messages（お客様の番の時刻から、スタッフが返すまでの窓の中のスタッフの送信・1問1回・limit 3）を読む。読みの誤りが1つ出たら残りは読まずに止める
//   既定は dry（数えるだけ・書かない）。書くのは --write の時だけ。DB を読むのは夜だけ（22〜8時 JST・--force-day は統括役の許しがある時だけ。昼の dry は読まずに数える）
//   画面に出すのは数と問題の id だけ（お客様の文・名前は出さない）。writer-labels.json は problems.json と同じく倉庫に入れない（.gitignore・係の作業ツリーに置く）
//   2026-12-24 夜 版 2（KB 2cea51db・統括役の頼み）: 正解の元（answerFrom）を spec.json（W2 の札・decisions 欄・読むだけ）と決めの現行（system_design_thinking の id と is_current だけ・夜）で付ける。
//     材料が「従業員」の問題も messages で分ける。--cross-check（dry だけ・統括役の許し 12/24 夜「今夜1回だけ」）: 材料で決まった問題も messages で引いて、材料と messages の食い違いを数える（書かない）
// 実行: npx tsx --env-file=.env.local scripts/exam-writer-labels.ts [--write] [--problems=<道>] [--spec=<道>] [--out=<道>] [--max-lookups=<上限・既定なし>] [--max-read-secs=420] [--cross-check] [--force-day]
//   2026-12-25 W1（#1677 の 1）: 読みの既定は上限なし＝時間の枠の中で全部そろうまで（12/24 夜は既定 400 で 93問が読み残し）。枠を越えた残りは次の晩・数を出す
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { ANSWER_FROM_JA, buildWriterLabels, lookupCapOf, lookupReadSecsOf, needsLookup, problemHash, staffSendWindow, writerFromMaterials, writerFromSend, WRITER_LABELS_REL, type ExamAnswerFrom, type ExamProblemLite, type ExamSpecLite, type ExamWriterLabelsFile, type StaffSendIn } from "./lib/exam-writer-labels";
import { fetchAllRowsResult } from "./lib/fetch-all-rows";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const has = (k: string) => process.argv.includes(`--${k}`);
const write = has("write");
const crossCheck = has("cross-check");
const problemsPath = arg("problems") ?? join("scripts", "brain-exam", "problems.json");
const specPath = arg("spec") ?? join(dirname(problemsPath), "spec.json");
const outPath = arg("out") ?? WRITER_LABELS_REL;
const maxLookups = lookupCapOf(arg("max-lookups"));
const readSecs = lookupReadSecsOf(arg("max-read-secs"));
const jstHour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", hour12: false }).format(new Date())) % 24;
const daytime = jstHour >= 8 && jstHour < 22 && !has("force-day");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** spec.json（W2 の物・読むだけ）から id → 札・decisions。無い・形が違えば空（問題の欄だけで決める） */
function readSpecs(path: string): Map<string, ExamSpecLite> {
  const m = new Map<string, ExamSpecLite>();
  if (!existsSync(path)) return m;
  try {
    const rows = JSON.parse(readFileSync(path, "utf8")) as unknown;
    if (!Array.isArray(rows)) return m;
    for (const r of rows as Array<Record<string, unknown>>) {
      if (!r || typeof r.id !== "string") continue;
      m.set(r.id, { id: r.id, tags: Array.isArray(r.tags) ? (r.tags as unknown[]).map(String) : null, decisions: Array.isArray(r.decisions) ? (r.decisions as ExamSpecLite["decisions"]) : null });
    }
  } catch { /* 読めない spec は使わない（数の頭に出す） */ }
  return m;
}

async function main() {
  const t0 = Date.now();
  if (crossCheck && write) { console.error("--cross-check は dry だけ（書かない）。--write と一緒に使わない"); process.exit(2); }
  if (!existsSync(problemsPath)) { console.error(`問題の置き場が無い: ${problemsPath}`); process.exit(1); }
  const problems = JSON.parse(readFileSync(problemsPath, "utf8")) as Array<ExamProblemLite & Record<string, unknown>>;
  if (!Array.isArray(problems) || problems.some((p) => !p || typeof p.id !== "string")) { console.error("problems.json の形が違う（id のある行の並びでない）"); process.exit(1); }
  const specs = readSpecs(specPath);
  const prev = existsSync(outPath) ? (JSON.parse(readFileSync(outPath, "utf8")) as ExamWriterLabelsFile) : null;
  const nowMs = Date.now();
  // --cross-check: 材料で決まった問題も読む（窓のある全部）。ふだんは決まらない問題・材料が従業員の問題だけ
  const need = problems.filter((p) => staffSendWindow(p) && (crossCheck || needsLookup(p, problemHash(p), prev?.labels?.[p.id], nowMs)));
  const lookups = new Map<string, StaffSendIn[] | null>();
  let reads = 0, stopped: string | null = null, timeCut = false, kbNote = "決めの現行は確かめていない（昼）";
  let kbCurrent: ((kb8: string) => boolean | undefined) | undefined;
  const wantKb = new Set<string>();
  for (const p of problems) {
    const sp = specs.get(p.id);
    for (const d of [...(p.decisions ?? []), ...(sp?.decisions ?? [])]) { const k = String(d?.kb ?? "").trim().toLowerCase().slice(0, 8); if (/^[0-9a-f]{8}$/.test(k)) wantKb.add(k); }
    for (const t of [...(p.tags ?? []), ...(sp?.tags ?? [])]) { const k = (/^決め:([0-9a-f]{8})$/.exec(String(t)) ?? /竹内さんの決め\s*([0-9a-f]{8})\b/.exec(String(t)))?.[1]; if (k) wantKb.add(k); }
  }
  if (daytime && (need.length || wantKb.size)) {
    if (write || crossCheck) { console.error(`今は JST ${jstHour}時。messages と設計知見を読むのは 22〜8時だけ（読む問題 ${need.length}・--force-day は統括役の許しがある時だけ）`); process.exit(2); }
    console.log(`今は JST ${jstHour}時＝messages は読まない（読む問題 ${need.length} は前の札か材料のまま数える）`);
  } else if (need.length || wantKb.size) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) { console.error("SUPABASE_SERVICE_ROLE_KEY が無い（--env-file=.env.local）"); process.exit(1); }
    const sb = createClient(url, key, { auth: { persistSession: false } });
    // 決めの現行（id と is_current の2列だけ・頁で全部）。読めなければ現行の扱い（数の頭に出す）
    if (wantKb.size) {
      const { data: kbRows, error: kbErr } = await fetchAllRowsResult<{ id: string; is_current: boolean | null }>((a, b) => sb.from("system_design_thinking").select("id, is_current").order("id").range(a, b), { label: "writer-labels kb" });
      reads += Math.max(1, Math.ceil((kbRows?.length ?? 0) / 1000));
      if (kbErr || !kbRows) kbNote = `決めの現行が読めない（現行の扱い・${String(kbErr?.message ?? "").slice(0, 80)}）`;
      else {
        const cur = new Map<string, boolean>();
        for (const r of kbRows) { const k = String(r.id).slice(0, 8); if (wantKb.has(k)) cur.set(k, (cur.get(k) ?? false) || r.is_current !== false); }
        kbCurrent = (k: string) => cur.get(k);
        const retired = [...wantKb].filter((k) => cur.get(k) === false);
        kbNote = `決め ${wantKb.size}本（退役 ${retired.length}${retired.length ? `: ${retired.slice(0, 6).join(" ")}` : ""}・見つからない ${[...wantKb].filter((k) => !cur.has(k)).length}）`;
      }
    }
    const readT0 = Date.now();
    for (const p of need.slice(0, maxLookups)) {
      if (Date.now() - readT0 > readSecs * 1000) { timeCut = true; break; }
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
  const secs = () => Math.round((Date.now() - t0) / 100) / 10;
  // 読み残し（上限・時間の枠・読みの誤りで読まなかった問題）。昼は読まないので数えない
  const unread = daytime ? 0 : need.length - lookups.size;
  const unreadNote = unread > 0 ? `・読み残し ${unread}（${stopped ? "読みの誤り" : timeCut ? `時間の枠 ${readSecs}秒` : `上限 ${maxLookups}`}・次の晩）` : "";
  if (crossCheck) {
    // 材料（W2 の札・writer の欄・出所の文）と messages.staff_writer（sure）の突き合わせ（書かない・問題の id だけ出す）
    const tab = new Map<string, number>(), diff: string[] = [];
    for (const p of problems) {
      if (!lookups.has(p.id)) continue;
      const mat = writerFromMaterials(p).writer ?? "none";
      const r = writerFromSend(lookups.get(p.id) ?? null);
      const col = r.how === "msg" ? `msg:${r.writer}` : r.how;
      tab.set(`${mat}|${col}`, (tab.get(`${mat}|${col}`) ?? 0) + 1);
      if (r.how === "msg" && mat !== "none" && mat !== r.writer) diff.push(`${p.id}(${mat}→${r.writer})`);
    }
    console.log(`材料と messages の突き合わせ（dry・書かない）: 引いた ${lookups.size}問${unreadNote}・読み ${reads}回・${secs()}秒${stopped ? `・読みの誤りで止めた（${stopped}）` : ""}`);
    for (const mat of ["takeuchi", "employee", "none"]) {
      const cols = ["msg:takeuchi", "msg:employee", "msg:unsure", "msg:none", "lookup_failed"].map((c) => `${c} ${tab.get(`${mat}|${c}`) ?? 0}`).join("・");
      console.log(`  材料 ${mat === "none" ? "決まらない" : mat === "takeuchi" ? "竹内さん" : "従業員"}: ${cols}`);
    }
    console.log(`  食い違い（材料と sure の書き手が違う） ${diff.length}${diff.length ? `: ${diff.slice(0, 30).join(" ")}` : ""}`);
    if (stopped) process.exit(1);
    return;
  }
  const file = buildWriterLabels({ problems, prev, lookups, nowIso: new Date().toISOString(), problemsPath: problemsPath.replace(/\\/g, "/"), specs, kbCurrent });
  const c = file.counts;
  const how = Object.entries(c).filter(([k]) => k.startsWith("how:")).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k.slice(4)} ${v}`).join("・");
  const fromLine = (Object.keys(ANSWER_FROM_JA) as ExamAnswerFrom[]).map((k) => `${ANSWER_FROM_JA[k]} ${c[`from:${k}`] ?? 0}`).join("・");
  const fromHow = Object.entries(c).filter(([k]) => k.startsWith("fromHow:")).map(([k, v]) => `${k.slice(8)} ${v}`).join("・");
  console.log(`書き手の札: ${file.problems}問 竹内さん ${c["writer:takeuchi"] ?? 0}・従業員 ${c["writer:employee"] ?? 0}・分からない ${c["writer:unknown"] ?? 0}（決め方: ${how}）`);
  console.log(`  正解の元: ${fromLine}（決め方: ${fromHow}・spec ${specs.size}問・${kbNote}）`);
  console.log(`  作り直し待ち（正解の元が従業員の送信・分からない） ${c["rebuild:pending"] ?? 0}・材料の食い違い ${c.conflict ?? 0}・札の無い問題（読みの誤り・読み残し） ${c.unlabeled ?? 0}`);
  console.log(`  読み ${reads}回（messages の読む問題 ${need.length}${unreadNote}）・${secs()}秒${stopped ? `・読みの誤りで止めた（${stopped}）` : ""}`);
  if (write) { writeFileSync(outPath, `${JSON.stringify(file, null, 1)}\n`); console.log(`  書いた: ${outPath}`); }
  else console.log("  dry（書かない・--write で書く）");
  if (stopped) process.exit(1);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
