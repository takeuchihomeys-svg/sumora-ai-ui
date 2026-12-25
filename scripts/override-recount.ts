// scripts/override-recount.ts — 決め打ちの上書き（H6）を竹内さん本人の番で数え直す（台帳 #1732・LLM 0・本文なし・会話 id は頭8字だけ）
//
// 2026-12-25 作業員W2（台帳 #1732・統括役 12/25 11:39「W2: #1726・#1721 の1回目 → #1732」）: 純関数は scripts/lib/override-recount.ts（理解の書面もそこ）。
//   --plan  DB 0: 表・手元の判断の有無・LLM の一手の記録がある時期（2026-10-09〜）の竹内さん本人の番の数
//   --fetch 夜だけ（JST 22時〜翌8時半・全部の行の読み）: line_watch_turns（会話・お客様の番の時刻・decision_id）と brain_decision_logs（出どころ・最終の AIX・
//           digest の la と dm）を頁で読み、decision_id で結んで <exam-cache>/override-recount/decisions.json に置く（会話は頭8字・時刻・札だけ＝本文と id は置かない）
//   --run   DB 0・LLM 0: 決まりごとの表（上書きした番で 決まり＝竹内さん／LLM＝竹内さん／どちらも違う・LLM の AIX が後に出た）と 下げる候補／残す／数が少ない、
//           台帳が名を挙げた決まり（date_wish・meeting_too_early・answerable_direct・brought_estimate）を上に。出力 <exam-cache>/override-recount/recount-<表の日>.json
//   [--dir=<表の置き場>（既定 <exam-cache>/full-record・今夜は固定の写し full-record-pin/<版>-<日>）] [--min-n=5]
// 実行: npx tsx --env-file=.env.local scripts/override-recount.ts --fetch ／ npx tsx scripts/override-recount.ts --run --dir=<写し>
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import { fitNightOk } from "./lib/fit-loop";
import { LA_FROM_MS, LEDGER_RULES, OVERRIDE_MIN_N, recountRows, ruleStatsOf, type DecisionIn, type RecountTurn, type RuleStats } from "./lib/override-recount";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
/** scripts/lib/llm-cassette.examCacheRoot と同じ決まり（LLM の口を読み込まないために写した・scripts/rag-map-compare.ts と同じ） */
function cacheRoot(): string {
  const e = String(process.env.EXAM_CACHE_DIR ?? "").trim();
  if (e) return resolve(e);
  try { return join(dirname(execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { stdio: ["ignore", "pipe", "ignore"] }).toString().trim()), ".claude", "exam-cache"); }
  catch { return resolve("scripts/.exam-cache"); }
}
const dir = arg("dir") || join(cacheRoot(), "full-record");
const orDir = join(cacheRoot(), "override-recount");
const DEC_FILE = join(orDir, "decisions.json");
const readJsonl = <T>(f: string): T[] => readFileSync(f, "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l) as T);
const jstDay = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);
type DecFile = { at: string; watch: number; decisions: number; joined: number; laFrom: string; rows: DecisionIn[] };

// ─── 読み（夜だけ）─────────────────────────────────────────────────────────
async function fetchAll(): Promise<void> {
  if (!fitNightOk(Date.now())) { console.error("⛔ 全部の行の読みは夜だけ（JST 22時〜翌8時半）。--plan か --run を使う"); process.exitCode = 1; return; }
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");
  const watch: Array<{ conv: string; turnAtMs: number; did: string }> = [];
  for (let i = 0; ; i += 1000) {
    const { data, error } = await sb.from("line_watch_turns").select("id, conversation_id, customer_turn_at, decision_id").not("decision_id", "is", null).order("id").range(i, i + 999);
    if (error) throw new Error(`line_watch_turns: ${error.message}`);
    for (const r of (data ?? []) as Array<{ conversation_id: string | null; customer_turn_at: string | null; decision_id: string | null }>) {
      const ms = Date.parse(String(r.customer_turn_at ?? ""));
      if (r.decision_id && r.conversation_id && Number.isFinite(ms)) watch.push({ conv: String(r.conversation_id).slice(0, 8), turnAtMs: ms, did: String(r.decision_id) });
    }
    if (!data || data.length < 1000) break;
  }
  const dec = new Map<string, { createdAtMs: number; ds: string | null; fin: string | null; la: string | null; dm: number }>();
  for (let i = 0; ; i += 1000) {
    const { data, error } = await sb.from("brain_decision_logs").select("id, created_at, decision_source, suggested_action, la:digest->>la, dm:digest->>dm").order("id").range(i, i + 999);
    if (error) throw new Error(`brain_decision_logs: ${error.message}`);
    for (const r of (data ?? []) as Array<{ id: string; created_at: string; decision_source: string | null; suggested_action: string | null; la: string | null; dm: string | null }>) {
      dec.set(String(r.id), { createdAtMs: Date.parse(r.created_at), ds: r.decision_source ?? null, fin: r.suggested_action ?? null, la: r.la ?? null, dm: Number(r.dm) || 0 });
    }
    if (!data || data.length < 1000) break;
  }
  const rows: DecisionIn[] = [];
  for (const w of watch) { const d = dec.get(w.did); if (d && Number.isFinite(d.createdAtMs)) rows.push({ conv: w.conv, turnAtMs: w.turnAtMs, ...d }); }
  mkdirSync(orDir, { recursive: true });
  const f: DecFile = { at: new Date().toISOString(), watch: watch.length, decisions: dec.size, joined: rows.length, laFrom: new Date(LA_FROM_MS).toISOString(), rows };
  writeFileSync(DEC_FILE, JSON.stringify(f));
  console.log(`読んだ: 見張りの番（判断あり）${watch.length}・判断 ${dec.size}・結べた ${rows.length} → ${DEC_FILE}（会話は頭8字・本文と id は置かない）`);
}

// ─── 手元の物を読む ─────────────────────────────────────────────────────────
function loadTable() {
  const turns = readJsonl<RecountTurn>(join(dir, "turns.jsonl"));
  const summary = JSON.parse(readFileSync(join(dir, "summary.json"), "utf8")) as { at?: string };
  return { turns, tableAt: summary.at ?? "" };
}
const line = (s: RuleStats) => `${s.rule}: 当たった番 ${s.n}（LLM の記録なし ${s.noLa}〈決まりが竹内さんと合う ${s.noLaHit}/${s.noLaKnown}〉・LLM と同じ ${s.same}〈うち竹内さんと合う ${s.sameHit}〉）｜上書き ${s.over}: 決まり＝竹内さん ${s.ruleHit}・LLM＝竹内さん ${s.llmHit}・どちらも違う ${s.neither}`
  + `・竹内さんの一手が分からない ${s.unknown}・LLM の AIX が後に出た ${s.llmLater}｜向き 返信に ${s.dir.toReply.over}（決まり ${s.dir.toReply.ruleHit}・LLM ${s.dir.toReply.llmHit}）`
  + `・AIX に ${s.dir.toAix.over}（決まり ${s.dir.toAix.ruleHit}・LLM ${s.dir.toAix.llmHit}）｜下げた上書きのある番 ${s.demotedTurns} → ${s.verdict}（${s.why}）`;

function run(): void {
  const { turns, tableAt } = loadTable();
  if (!existsSync(DEC_FILE)) { console.error(`⛔ 手元に判断が無い（${DEC_FILE}）＝夜に --fetch`); process.exitCode = 1; return; }
  const df = JSON.parse(readFileSync(DEC_FILE, "utf8")) as DecFile;
  const minN = Math.max(1, Number(arg("min-n", String(OVERRIDE_MIN_N))) || OVERRIDE_MIN_N);
  const { rows, stats } = recountRows(turns, df.rows);
  const rs = ruleStatsOf(rows, minN);
  const L: string[] = [];
  L.push(`# 決め打ちの上書きを竹内さん本人の番で数え直す（#1732・LLM 0・DB 0）表 ${tableAt}（${dir}）・判断 ${df.at}（見張りの番 ${df.watch}・判断 ${df.decisions}・結べた ${df.joined}）`);
  L.push(`届き: 竹内さんの番に結べた判断 ${stats.matched}（会話が表に無い ${stats.noConv}・7日の内に竹内さんの番が無い ${stats.outside}）・申込以降 ${stats.outScope}・従業員の後や追客の番 ${stats.notFirst}・決まりでない（LLM・空）${stats.noRule}・数えた行 ${stats.rows}`);
  L.push(`  LLM の一手（digest.la）の記録は ${df.laFrom} から＝それより前の行は決まりの当たりだけ（上書きの比べに入らない）・7/11〜9/04 の番はブレインの記録が無い`);
  L.push(`\n■ 台帳 #1732 が名を挙げた決まり（線 ${minN}）`);
  for (const k of LEDGER_RULES) {
    const xs = rs.filter((s) => k.re.test(s.rule));
    L.push(xs.length ? xs.map((s) => `  [${k.key}] ${line(s)}`).join("\n") : `  [${k.key}] 竹内さん本人の番で当たった番 0（この表の期間）`);
  }
  L.push(`\n■ 決まりごと（上書きの多い順・上位 25）`);
  for (const s of rs.slice(0, 25)) L.push(`  ${line(s)}`);
  const demote = rs.filter((s) => s.verdict === "下げる候補");
  L.push(`\n下げる候補 ${demote.length}: ${demote.map((s) => s.rule).join("・") || "なし"}｜残す ${rs.filter((s) => s.verdict === "残す").length}・決まらない ${rs.filter((s) => s.verdict === "決まらない").length}・数が少ない ${rs.filter((s) => s.verdict === "数が少ない").length}`);
  L.push("  下げる候補は家族と戻すスイッチ（BRAIN_DEMOTE_*）に結んでから材料＋ログにする（W1 の overrideFamilyOf・合流待ち）。決めるのは統括役と竹内さん（この表は数だけ）");
  const out = arg("out") || join(orDir, `recount-${jstDay(Date.parse(tableAt) || Date.now())}.json`);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), table: tableAt, dir, decisions: df.at, minN, stats, rules: rs }, null, 1));
  L.push(`\n結果: ${out}`);
  console.log(L.join("\n"));
}

function plan(): void {
  const { turns, tableAt } = loadTable();
  const inS = turns.filter((t) => t.scope === "in");
  const first = inS.filter((t) => (t.joined ?? "first") === "first");
  const afterLa = first.filter((t) => Date.parse(t.at) >= LA_FROM_MS);
  console.log([
    `# 段取り（DB 0・LLM 0）表 ${tableAt}（${dir}）・竹内さん本人の番（申込より前）${inS.length}・お客様の通に最初に応えた番 ${first.length}・そのうち LLM の一手の記録がある時期（${new Date(LA_FROM_MS).toISOString()}〜）${afterLa.length}`,
    `手元の判断: ${existsSync(DEC_FILE) ? `あり（${(JSON.parse(readFileSync(DEC_FILE, "utf8")) as DecFile).at}）` : "無し＝夜に --fetch（見張りの番と判断の札だけ・本文は読まない）"}`,
    `次: ${existsSync(DEC_FILE) ? "npx tsx scripts/override-recount.ts --run [--dir=<固定の写し>]" : "npx tsx --env-file=.env.local scripts/override-recount.ts --fetch（JST 22時〜翌8時半）→ --run"}`,
  ].join("\n"));
}

async function main() {
  if (argv.includes("--fetch")) return fetchAll();
  if (argv.includes("--run")) return run();
  return plan();
}
main().catch((e) => { console.error(`⛔ ${(e as Error).message}`); process.exitCode = 1; });
