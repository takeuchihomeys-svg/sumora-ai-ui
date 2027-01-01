// scripts/term.ts — 言葉の正本引き（印・数・スイッチ・数えない理由の名前 → 定義を1行・ファイル:行）と、報告の文の点検（台帳 #2248 ①③・LLM 0・DB は読むだけ）
//
// 2027-01-01 作業員W1（統括役の頼み #2248・竹内さん 01/01 22時台「記憶間違い…最新のやつをちゃんと理解できるように」・KB 76e13454）:
//   報告・判断に印の名前や数を使う前に回す。覚えや字面で読まない（01/01 22時台に no_plan を「地図の木の計画が無い」と読み違えた）。
//   決まりは scripts/lib/term-lookup.ts（コードの定義の4つの形）と scripts/lib/term-sources.ts（同じ言葉で出どころの違う数の名簿）。
//   DB で足す物（--no-db で外す）: 設計知見で名前が出る行（定義ではない・字の一致）／台帳の段なら今の行数／物差しなら最新の値と書き手／
//   スイッチなら段の表の段とコードの既定と台帳の行／名簿の言葉なら出どころごとの今の数。
// 実行:
//   npx tsx --env-file=.env.local scripts/term.ts no_plan core:off_backlog built_off      … 名前ごとに定義
//   npx tsx --env-file=.env.local scripts/term.ts --q="作ったまま off"                     … 日本語の言葉（出どころの名簿）
//   npx tsx --env-file=.env.local scripts/term.ts --check-report=<報告の下書き.md> [--strict] … 印の定義を全部引く＋数の出どころの点検
//   npx tsx --env-file=.env.local scripts/term.ts --check-text="…"                        … 同じ（1行の文を直に渡す・複数行は --check-report=- で標準入力）
//   印の線（台帳 #2248【線】）: 報告に出た印のうち定義を引けた割合 100%。定義なしの印は、コードに定義（*_JA の表か注の「名前＝…」）を足してから報告に使う
//   [--no-db] [--max=6]
import { readFileSync } from "node:fs";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { lookupTermInFiles, marksInText, termLinesOf, termVerdictOf, TERM_NONE, type CodeFile } from "./lib/term-lookup";
import { termCodeFilesOf } from "./lib/term-lookup-files";
import { sourceWarnsOf, termSourceEntryOf, type TermSource } from "./lib/term-sources";
import { ledgerAreaOf } from "../app/lib/ledger-area-dict";
import { STAGED_SWITCHES } from "../app/lib/switch-stage";
import { codeDefaultsOf, defaultDriftOf, DEFAULT_HOW_JA } from "./lib/default-note-drift"; // 2027-01-02 作業員W1（#2252）: スイッチのコードの既定と、注の既定のずれ

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => argv.includes(`--${k}`);
const MAX = Number(arg("max", "6")) || 6;

function client(): SupabaseClient | null {
  if (flag("no-db")) return null;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  return url && key ? createClient(url, key, { auth: { persistSession: false } }) : null;
}
const jst = (iso: string) => new Date(Date.parse(iso) + 9 * 3600_000).toISOString().slice(5, 16).replace("-", "/").replace("T", " ");

async function sourceNow(sb: SupabaseClient, s: TermSource): Promise<string> {
  if (s.read.table === "quality_daily") {
    const { data } = await sb.from("quality_daily").select("day,value,n").eq("metric", s.read.metric).eq("scope", "all").order("day", { ascending: false }).limit(1);
    const r = (data ?? [])[0] as { day: string; value: number; n: number | null } | undefined;
    return r ? `${r.value}（${r.day}・n ${r.n ?? "—"}）` : "まだ無い";
  }
  const { count } = await sb.from("work_items").select("id", { count: "exact", head: true }).eq("stage", s.read.stage);
  return `${count ?? "—"}（今）`;
}

/** DB なしで足す行: 同じ言葉の出どころの名簿（DB があれば今の数つき）・スイッチの名簿の既定・台帳の分野の名前 */
async function pureLines(sb: SupabaseClient | null, name: string, files: readonly CodeFile[]): Promise<string[]> {
  const out: string[] = [];
  const ent = termSourceEntryOf(name);
  if (ent) {
    out.push(`  ◆ 同じ言葉「${ent.word}」の数の出どころ ${ent.sources.length}つ（${ent.note}・scripts/lib/term-sources.ts）:`);
    for (const s of ent.sources) out.push(`    - ${s.name}${sb ? ` ＝ ${await sourceNow(sb, s).catch((e) => `読めない（${String(e).slice(0, 60)}）`)}` : ""}: ${s.def}（${s.file}）`);
  }
  const code = STAGED_SWITCHES.find((s) => s.name === name);
  if (code) out.push(`  ◆ スイッチの名簿（app/lib/switch-stage.ts STAGED_SWITCHES）: コードの既定 ${code.defaultStage.kind === "pct" ? `pct:${code.defaultStage.pct}` : code.defaultStage.kind}`);
  // 2027-01-02 作業員W1（#2252）: 名簿に無いスイッチは env の読みの形で既定を出す（CONDUCTOR_COMBINE は名簿に無く、読みは off でなければ on なのに、古い注は off と書いていた）。
  //   注の既定が本当の既定と違う所は ⚠ で出す（報告の点検でも出る）。決まりは scripts/lib/default-note-drift.ts
  if (/^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/.test(name)) {
    const defs = codeDefaultsOf(files, STAGED_SWITCHES, [name]);
    const d = defs.get(name);
    if (d && d.how === "env") out.push(`  ◆ コードの既定（${DEFAULT_HOW_JA.env}）: ${d.d}（${d.at}）`);
    const drift = defaultDriftOf(files, defs);
    if (drift.length) out.push(`  ⚠ 注の既定が本当の既定（${d?.d}）と違う ${drift.length} か所: ${drift.slice(0, 3).map((x) => `${x.file}:${x.line}`).join("・")}${drift.length > 3 ? " ほか" : ""}（scripts/audit-default-notes.ts --name=${name}）`);
  }
  const area = ledgerAreaOf(name);
  if (area.how === "name" || area.how === "alias") out.push(`  ◆ 台帳の分野の名前 → ${area.area}（${area.how === "alias" ? "言い換え" : "正式の名前"}・app/lib/ledger-area-dict.ts）`);
  return out;
}

/** DB で足す行（定義ではない物は「定義ではない」と書く） */
async function dbLines(sb: SupabaseClient, name: string): Promise<string[]> {
  const out: string[] = [];
  if (/^[a-z][a-z_]+$/.test(name)) {
    const { count } = await sb.from("work_items").select("id", { count: "exact", head: true }).eq("stage", name);
    if (count) out.push(`  ◆ 台帳の段 ${name}: 今 ${count}行（work_items.stage・この時刻）`);
  }
  if (name.includes(":")) {
    const { data } = await sb.from("quality_daily").select("day,value,n,source").eq("metric", name).order("day", { ascending: false }).limit(1);
    const r = (data ?? [])[0] as { day: string; value: number; n: number | null; source: string | null } | undefined;
    if (r) out.push(`  ◆ 物差しの最新: ${r.day} 値 ${r.value}（n ${r.n ?? "—"}）・書き手 ${r.source ?? "—"}（quality_daily）`);
  }
  if (/^[A-Z][A-Z0-9_]+$/.test(name)) {
    const { data: ov } = await sb.from("rollout_overrides").select("stage,bucket_key,updated_at").eq("switch_name", name);
    const top = ((ov ?? []) as Array<{ stage: string; bucket_key: string | null; updated_at: string | null }>).filter((r) => !r.bucket_key);
    const { data: wi } = await sb.from("work_items").select("id,stage").eq("switch_name", name).limit(5);
    const inCode = STAGED_SWITCHES.some((s) => s.name === name);
    const stage = top[0] ? `段の表 ${top[0].stage}${top[0].updated_at ? `（${jst(top[0].updated_at)}）` : ""}` : inCode ? "段の表に行なし＝コードの既定のまま" : "段の表にもコードの名簿にも無い（env だけ・本番の段は見えない）";
    out.push(`  ◆ スイッチ ${name}: ${stage}${(wi ?? []).length ? `・台帳 ${(wi as Array<{ id: number; stage: string }>).map((w) => `#${w.id} ${w.stage}`).join("・")}` : ""}`);
  }
  const kb = new Map<string, { id: string; title: string; priority: number | null; created_at: string }>();
  for (const col of ["title", "insight"]) {
    const { data } = await sb.from("system_design_thinking").select("id,title,priority,created_at").eq("is_current", true).ilike(col, `%${name}%`).order("created_at", { ascending: false }).limit(4);
    for (const r of (data ?? []) as Array<{ id: string; title: string; priority: number | null; created_at: string }>) kb.set(r.id, r);
  }
  if (kb.size) {
    out.push(`  ◆ 設計知見で名前が出る行（定義ではない・新しい順・scripts/kb.ts --id= で本文）:`);
    for (const r of [...kb.values()].sort((a, b) => (a.priority ?? 9) - (b.priority ?? 9) || b.created_at.localeCompare(a.created_at)).slice(0, 4)) {
      out.push(`    - ${r.id.slice(0, 8)} P${r.priority ?? "?"} ${jst(r.created_at)} ${String(r.title).slice(0, 80)}`);
    }
  }
  return out;
}

async function lookupMany(names: readonly string[], files: readonly CodeFile[], sb: SupabaseClient | null, withDb: boolean) {
  const res: Array<{ name: string; found: boolean; lines: string[] }> = [];
  for (const n of names) {
    const v = termVerdictOf(n, lookupTermInFiles(n, files));
    const lines = termLinesOf(v, { max: MAX });
    const ent = termSourceEntryOf(n);
    // 名簿の言葉はコードに「名前＝…」が無くても、名簿の定義がある（定義なしにしない）
    if (v.state === "none" && ent) lines[0] = `■ ${n}: 同じ言葉の出どころの名簿にある（コードの定義の形は無い・scripts/lib/term-sources.ts）`;
    lines.push(...(await pureLines(sb, n, files)));
    if (sb && withDb) { try { lines.push(...(await dbLines(sb, n))); } catch (e) { lines.push(`  ◆ DB は読めない: ${String(e instanceof Error ? e.message : e).slice(0, 100)}`); } }
    res.push({ name: n, found: v.state !== "none" || !!ent, lines });
  }
  return res;
}

async function main() {
  const t0 = Date.now();
  const files = termCodeFilesOf(process.cwd());
  const sb = client();
  const reportFile = arg("check-report");
  // 複数行は --check-report=<file> か --check-report=-（標準入力）で渡す（Windows の npx は引数の改行で切れる）
  const reportText = reportFile ? readFileSync(reportFile === "-" ? 0 : reportFile, "utf8") : arg("check-text");
  if (reportText) {
    const marks = marksInText(reportText).slice(0, 60);
    const res = await lookupMany(marks, files, sb, flag("db"));
    const none = res.filter((r) => !r.found);
    const warns = sourceWarnsOf(reportText);
    const pct = marks.length ? Math.round(((marks.length - none.length) / marks.length) * 100) : 100;
    console.log(`[報告の点検]（台帳 #2248 ③・LLM 0・コード ${files.length} ファイル・${Date.now() - t0}ms）`);
    console.log(`- 印 ${marks.length}・定義を引けた ${marks.length - none.length}（${pct}%）・${TERM_NONE} ${none.length}${none.length ? `（${none.map((r) => r.name).join("・")}）` : ""}・数の出どころ ${warns.length ? `⚠ ${warns.length}` : "OK"}`);
    for (const w of warns) console.log(`- ⚠ ${w.text}`);
    for (const r of res) for (const l of (flag("full") ? r.lines : r.lines.filter((x, i) => i === 0 || x.startsWith("  ⚠")))) console.log(l);
    if (flag("strict") && (none.length || warns.length)) process.exit(1);
    return;
  }
  const names = [...(arg("q") ? arg("q").split(",") : []), ...argv.filter((a) => !a.startsWith("--"))].map((s) => s.trim()).filter(Boolean);
  if (!names.length) { console.log("使い方: scripts/term.ts <名前> [<名前>…] ／ --q=\"言葉\" ／ --check-report=<file> ／ --check-text=\"…\" [--no-db] [--max=6]"); return; }
  const res = await lookupMany(names, files, sb, true);
  for (const r of res) { for (const l of r.lines) console.log(l); console.log(""); }
  console.log(`（コード ${files.length} ファイル・${Date.now() - t0}ms・${sb ? "DB は読むだけ" : "DB なし"}）`);
}
main().catch((e) => { console.error(String(e instanceof Error ? e.message : e)); process.exit(1); });
