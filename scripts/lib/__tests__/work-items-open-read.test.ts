// scripts/lib/__tests__/work-items-open-read.test.ts — 台帳（work_items）の開いた行・todo/building の全部読みは id の並びの頁読み（.limit で読まない・DB 0・LLM 0）
// 実行: npx tsx scripts/lib/__tests__/work-items-open-read.test.ts
// 2026-12-25 作業員W2（KB 4dfe36db と同じ型・1,000行切れの関所 supabase-limit-guard は .limit(1000超) だけを数え、.limit(1000) ちょうどは数えない）:
//   開いた行は 1,078行（12/25）で、self-improve の統括の受け持ちの結び（dutyGapLinks）と audit-conductor-duty の .limit(1000) が並びの無い 78行を黙って落としていた。
//   todo/building（作業員ごとの割り振り）は 502行・開いた行は7日で 271行増える。ほかに絞りの無い「開いた行だけ」「todo/building だけ」の読みを .limit で書いたら落とす
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

let pass = 0, fail = 0;
const t = (name: string, fn: () => void) => { try { fn(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}: ${e instanceof Error ? e.message.slice(0, 400) : String(e)}`); } };
const ROOT = join(__dirname, "..", "..", "..");

/** 絞りの無い開いた行・todo/building の読みで、頁読み（.range）でなく .limit で終わる物 */
export const BAD_OPEN_READ = [
  /from\("work_items"\)\.select\([^)]*\)\.not\("stage", "in", "\(done,dropped\)"\)(?:\.order\("[a-z_]+"(?:, \{[^}]*\})?\))?\.limit\(/,
  /from\("work_items"\)\.select\([^)]*\)\.in\("stage", \["todo", "building"\]\)(?:\.order\("[a-z_]+"(?:, \{[^}]*\})?\))?\.limit\(/,
];
const badLine = (l: string) => BAD_OPEN_READ.some((re) => re.test(l));

function* tsFiles(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "__tests__" || name.startsWith(".")) continue;
    const p = join(dir, name);
    const s = statSync(p);
    if (s.isDirectory()) yield* tsFiles(p);
    else if (/\.(ts|tsx|mts)$/.test(name)) yield p;
  }
}

t("自己点検: 12/25 の前の3つの形（開いた行だけ .limit(1000)・todo/building .limit(1000)）は当たり、頁読み・絞りのある読みは当たらない", () => {
  assert.ok(badLine(`const { data: wi } = await sb.from("work_items").select("id, switch_name, stage, title").not("stage", "in", "(done,dropped)").limit(1000);`));
  assert.ok(badLine(`await sb.from("work_items").select("id,title,owner,stage,priority,updated_at,next_step,switch_name,blocker").in("stage", ["todo", "building"]).limit(1000);`));
  assert.ok(badLine(`sb.from("work_items").select("id").not("stage", "in", "(done,dropped)").order("id").limit(500)`));
  assert.equal(badLine(`fetchAllRowsResult((a, b) => sb.from("work_items").select("id, switch_name, stage, title").not("stage", "in", "(done,dropped)").order("id").range(a, b), { label: "x" })`), false);
  assert.equal(badLine(`sb.from("work_items").select("title").like("title", "連携の切れ目: %").not("stage", "in", "(done,dropped)").limit(300)`), false, "題で絞った読みは数えない");
  assert.equal(badLine(`sb.from("work_items").select("switch_name").not("switch_name", "is", null).not("stage", "in", "(done,dropped)").limit(3000)`), false, "1,000超の limit は関所（supabase-limit-guard）の名簿で数える");
});
t("倉庫の全部（app・scripts・試験を除く）に、絞りの無い開いた行／todo/building の .limit の読みが無い", () => {
  const hits: string[] = [];
  for (const top of ["app", "scripts"]) for (const f of tsFiles(join(ROOT, top))) {
    const lines = readFileSync(f, "utf8").split(/\r?\n/);
    lines.forEach((l, i) => { if (badLine(l)) hits.push(`${relative(ROOT, f).replace(/\\/g, "/")}:${i + 1}`); });
  }
  assert.deepEqual(hits, [], `頁読み（scripts は fetchAllRowsResult・app は readRowsUpTo の .order("id").range(a, b)）に直す: ${hits.join("・")}`);
});
t("12/25 に直した3か所は頁読み（self-improve の統括の受け持ちの結び・作業員ごとの割り振り／audit-conductor-duty）", () => {
  const si = readFileSync(join(ROOT, "scripts", "self-improve.ts"), "utf8");
  assert.match(si, /fetchAllRowsResult<DutyLedgerItem>\(\(a, b\) => sb\.from\("work_items"\)\.select\("id, switch_name, stage, title"\)\.not\("stage", "in", "\(done,dropped\)"\)\.order\("id"\)\.range\(a, b\)/);
  assert.match(si, /fetchAllRowsResult\(\(a, b\) => sb\.from\("work_items"\)\.select\("id,title,owner,stage,priority,updated_at,next_step,switch_name,blocker"\)\.in\("stage", \["todo", "building"\]\)\.order\("id"\)\.range\(a, b\)/);
  const cd = readFileSync(join(ROOT, "scripts", "audit-conductor-duty.ts"), "utf8");
  assert.match(cd, /fetchAllRowsResult<DutyLedgerItem>\(\(a, b\) => sb\.from\("work_items"\)\.select\("id, switch_name, stage, title"\)\.not\("stage", "in", "\(done,dropped\)"\)\.order\("id"\)\.range\(a, b\)/);
});

console.log(`\n${pass} ok / ${fail} fail`);
if (fail) process.exit(1);
