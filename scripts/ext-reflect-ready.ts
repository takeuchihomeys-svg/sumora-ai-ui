/**
 * 拡張「更新したら最新か」＋「昔のボトルネックが残っていないか」を1本で点検する（2026-12-07）。
 *
 *   竹内さん「格調ツール更新おしたらちゃんと最新のものになるように／仕組みとして／
 *    ちゃんと改善されたか、昔のボトルネックのこっていないのかも根本的に確認していく」
 *
 * なぜ今まで足りなかったか:
 *   ・再読込は「ディスク上の chrome-extension」しか載せない（Vercel では届かない・8d76db56）
 *   ・push／本番手順書／他PCの pull が抜けても「更新した」つもりになれた
 *   ・main 未取り込みで push できないのに、手元だけ新しい状態が続く
 *   ・改善したつもりでも、古い時計・空誤読・枠の待ち欠落がコードに残っているか見なかった
 *
 * 使い方:
 *   npx tsx --env-file=.env.local scripts/ext-reflect-ready.ts
 *   npx tsx --env-file=.env.local scripts/ext-reflect-ready.ts --fix=2.8.333   … この版向けボトルネック
 *   npx tsx --env-file=.env.local scripts/ext-reflect-ready.ts --audit-hours=24 … 本番監査の版も見る
 *
 * 終了コード: 0=再読込で「このPCの最新コード」にできる／2=まだ（push・main・ボトルネック残）
 */
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { DEEP_CAUSE_MISS_PATTERNS } from "../app/lib/deep-cause-checklist";
import { EXT_REFLECT_BOTTLENECKS, findMissingBottleneckFixes } from "../app/lib/ext-reflect-bottlenecks";

const ROOT = process.cwd();
const PROD = process.env.AUDIT_BASE || "https://sumora-ai-ui.vercel.app";
const argv = process.argv.slice(2);
const arg = (k: string) => (argv.find((a) => a.startsWith(`--${k}=`)) || "").slice(k.length + 3);
const wantFix = arg("fix") || "";
const auditHours = Math.max(1, Number(arg("audit-hours") || "24") || 24);
const OK = "✅", NG = "❌", WA = "⚠";
const bad: string[] = [];
const warn: string[] = [];
const say = (s: string) => console.log(s);
function check(label: string, good: boolean, detail = "", soft = false) {
  if (good) say(`  ${OK} ${label}`);
  else if (soft) { say(`  ${WA} ${label}${detail ? `：${detail}` : ""}`); warn.push(label); }
  else { say(`  ${NG} ${label}${detail ? `：${detail}` : ""}`); bad.push(label + (detail ? `（${detail}）` : "")); }
}
function read(p: string) { return fs.readFileSync(path.join(ROOT, p), "utf8"); }
function ver(re: RegExp, text: string) { return (text.match(re) || [])[1] || ""; }
function cmpVer(a: string, b: string): number {
  const x = a.split(".").map(Number), y = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d < 0 ? -1 : 1; }
  return 0;
}
function sh(cmd: string, args: string[]) {
  const r = spawnSync(cmd, args, { cwd: ROOT, shell: process.platform === "win32", encoding: "utf8" });
  return { code: r.status ?? 1, out: `${r.stdout ?? ""}${r.stderr ?? ""}` };
}
const git = (a: string[]) => sh("git", a);

async function main() {
say("■ A. このPCのディスク＝再読込で載る版（Chrome拡張は Vercel では届かない）");
const vs = {
  manifest: ver(/"version":\s*"([\d.]+)"/, read("chrome-extension/manifest.json")),
  page: ver(/_AXLX_PAGE_VER\s*=\s*"([\d.]+)"/, read("chrome-extension/page-script.js")),
  itandi: ver(/_AXLX_ITANDI_PAGE_VER\s*=\s*"([\d.]+)"/, read("chrome-extension/itandi-page-script.js")),
  rules: ver(/AUTO_RULES_REVIEWED_UP_TO\s*=\s*"([\d.]+)"/, read("app/lib/auto-procedure-rules.ts")),
  itandiRules: ver(/ITANDI_RULES_REVIEWED_UP_TO\s*=\s*"([\d.]+)"/, read("app/lib/auto-itandi-rules.ts")),
};
const version = vs.manifest;
check(`5か所とも同じ版 ${version || "?"}`, !!version && Object.values(vs).every((v) => v === version), JSON.stringify(vs));
const dirty = git(["status", "--porcelain", "--", "chrome-extension", "app/lib/auto-procedure-rules.ts", "app/lib/auto-itandi-rules.ts"]).out.split(/\r?\n/).filter(Boolean);
check("拡張のコードがコミット済み（未保存の直しが再読込に混ざらない）", dirty.length === 0, dirty.slice(0, 2).join(" / "));
const head = git(["rev-parse", "--short", "HEAD"]).out.trim();
say(`  手元 HEAD: ${head} ／ 再読込で載るディスク版: ${version}`);

say("\n■ B. 他PC・本番手順書まで『最新』にする関所（再読込だけでは届かない）");
git(["fetch", "origin", "main"]);
const anc = git(["merge-base", "--is-ancestor", "origin/main", "HEAD"]);
// main 未取込は「このPCの再読込」は止めないが、「全体の最新」には必須（soft）
check("origin/main を取り込み済み（push できる）", anc.code === 0, "先に: git merge origin/main（衝突を直してから）", true);
const ahead = git(["rev-list", "--count", "origin/cursor-ext..HEAD"]).out.trim();
const mainAhead = git(["rev-list", "--count", "origin/main..HEAD"]).out.trim();
say(`  origin/cursor-ext より先: ${ahead || "?"} コミット ／ origin/main より先: ${mainAhead || "?"} コミット`);
if (anc.code !== 0) {
  say("  → 取り込み後: npx tsx --env-file=.env.local scripts/ext-release.ts --all");
  warn.push("origin/main 未取り込み");
} else if (Number(ahead) > 0 || Number(mainAhead) > 0) {
  say("  → まだ remote に無い。竹内さん OK の後: npx tsx --env-file=.env.local scripts/ext-release.ts --all");
  warn.push("remote 未 push");
}

let live = "";
try {
  const r = await fetch(`${PROD}/api/human-learn-profile?touch=0&scope=realpro`, { cache: "no-store", signal: AbortSignal.timeout(25000) });
  const j = (await r.json()) as Record<string, unknown>;
  live = j.server_rules_up_to != null ? String(j.server_rules_up_to) : "";
} catch { live = ""; }
check(`本番の見直し上限 ≥ 手元 ${version}`, !!live && cmpVer(live, version) >= 0, `本番=${live || "読めない"}（デプロイ待ち／未 push）`, true);

say("\n■ C. 昔のボトルネックがコードに残っていないか（根本確認・正本 app/lib/ext-reflect-bottlenecks.ts）");
const bundle = {
  background: read("chrome-extension/background.js"),
  page: read("chrome-extension/page-script.js"),
  map: read("app/lib/loop-flow-map.ts"),
  "bulk-dl": read("chrome-extension/bulk-dl.js"),
  "deep-cause": fs.existsSync(path.join(ROOT, "app/lib/deep-cause-checklist.ts"))
    ? read("app/lib/deep-cause-checklist.ts")
    : "",
  "search-audit": read("chrome-extension/search-audit.js"),
};
const missingBn = findMissingBottleneckFixes(bundle, wantFix || version);
for (const b of EXT_REFLECT_BOTTLENECKS) {
  if (wantFix && cmpVer(b.since, wantFix) > 0) continue;
  if (cmpVer(b.since, version) > 0) continue;
  const hit = !missingBn.some((m) => m.startsWith(b.id + ":"));
  check(b.label, hit, hit ? "" : "正本のパターンがコードから消えている");
}
check("深く考える正本ファイルがある", !!bundle["deep-cause"]);
if (wantFix) check(`指定の直し版 ${wantFix} ≤ ディスク ${version}`, cmpVer(version, wantFix) >= 0, "版が古い＝直しがディスクに無い");
say(`  正本 ${EXT_REFLECT_BOTTLENECKS.length} 件（直しを足したら app/lib/ext-reflect-bottlenecks.ts に must＋auditBad を1行）`);
const bnForVer = EXT_REFLECT_BOTTLENECKS.filter((b) => b.since === version);
check(`この版 ${version} の直しが bottlenecks にある（次回見つけられる）`, bnForVer.length > 0, "版を上げたら since=版 の行を足す。無いと仕組みが見ない", true);
say("  取りこぼし型（知見）:");
for (const m of DEEP_CAUSE_MISS_PATTERNS) say(`    ・${m}`);
say("  抜け発見: npx tsx --env-file=.env.local scripts/ext-improve-best.ts --hours=48");

say(`\n■ D. 本番監査（直近${auditHours}時間）にディスク版が載っているか`);
const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
if (!url || !key) {
  check("Supabase 環境変数", false, "監査を読めない", true);
} else {
  const sb = createClient(url, key);
  const since = new Date(Date.now() - auditHours * 3600 * 1000).toISOString();
  const { data, error } = await sb.from("search_audits").select("id, ext_version, created_at, status")
    .gte("created_at", since).order("created_at", { ascending: false }).limit(40);
  if (error) check("search_audits 読込", false, String(error.message || error).slice(0, 80), true);
  else {
    const rows = data || [];
    const vers = [...new Set(rows.map((r) => String((r as { ext_version?: string }).ext_version || "-")))];
    say(`  直近の ext_version: ${vers.join(", ") || "（0件）"}`);
    const hasDisk = rows.some((r) => String((r as { ext_version?: string }).ext_version || "") === version);
    check(`監査にディスク版 ${version} がある（再読込＋自動が走った証拠）`, hasDisk, hasDisk ? "" : "再読込後に自動2客以上を回す", true);
  }
}

say("\n■ 結論");
if (bad.length === 0) {
  say(`${OK} このPCは再読込でディスク最新（${version}）を載せられる`);
  say("  1. chrome://extensions → 再読み込み（リアプロ／ITANDI のタブも開き直す）");
  say("  2. 自動を2客以上 → もう一度この道具（--audit-hours=2）で監査の版を確かめる");
  if (warn.length) {
    say(`${WA} まだ『全体の最新』ではない所:`);
    warn.forEach((w, i) => say(`   ${i + 1}. ${w}`));
    say("  → main取り込み済なら: npx tsx --env-file=.env.local scripts/ext-release.ts --all");
  }
  process.exit(0);
}
say(`${NG} まだ再読込＝最新にできない所 ${bad.length} 件:`);
bad.forEach((b, i) => say(`   ${i + 1}. ${b}`));
say("  道具: npx tsx --env-file=.env.local scripts/ext-release.ts  → 通ったら --all（竹内さん OK 後）");
process.exit(2);
}
main().catch((e) => { console.error(e); process.exit(1); });
