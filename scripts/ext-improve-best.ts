/**
 * 拡張改善の「最善の1本」（2026-12-07）。
 *   見つける → 深く考える → 直す → 正本に積む → 反映まで閉じる、を毎回同じ順で出す。
 *
 *   npx tsx --env-file=.env.local scripts/ext-improve-best.ts
 *   npx tsx --env-file=.env.local scripts/ext-improve-best.ts --hours=48
 *   npx tsx --env-file=.env.local scripts/ext-improve-best.ts --scaffold=reset_press_foo --label=説明
 *
 * 竹内さん「抜け見つかったら改善できる／みつけられる／最善の形」
 */
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { findMissingBottleneckFixes, EXT_REFLECT_BOTTLENECKS } from "../app/lib/ext-reflect-bottlenecks";
import {
  discoverGapsFromAudits,
  formatGapSignals,
  scaffoldBottleneckLine,
  type AuditRowLite,
} from "../app/lib/ext-gap-discover";

const ROOT = process.cwd();
const argv = process.argv.slice(2);
const arg = (k: string) => (argv.find((a) => a.startsWith(`--${k}=`)) || "").slice(k.length + 3);
const hours = Math.max(1, Number(arg("hours") || "48") || 48);
const scaffoldId = arg("scaffold");
const scaffoldLabel = arg("label") || scaffoldId || "新しい抜け";

function read(p: string) {
  return fs.readFileSync(path.join(ROOT, p), "utf8");
}
function ver(re: RegExp, text: string) {
  return (text.match(re) || [])[1] || "";
}
function sh(cmd: string, args: string[]) {
  return spawnSync(cmd, args, { cwd: ROOT, shell: process.platform === "win32", encoding: "utf8", maxBuffer: 1 << 24 });
}

async function main() {
  const disk = ver(/"version":\s*"([\d.]+)"/, read("chrome-extension/manifest.json"));

  if (scaffoldId) {
    console.log("■ 正本に積む雛形（app/lib/ext-reflect-bottlenecks.ts に足す）\n");
    console.log(
      scaffoldBottleneckLine({
        id: scaffoldId,
        since: disk || "2.8.x",
        label: scaffoldLabel,
        mustExample: "コードに残すべき一意な断片",
        files: ["background"],
      }),
    );
    console.log("\n足したら: 試験 ext-reflect-chain ／ ext-reflect-ready --fix=" + disk);
    return;
  }

  console.log("■ 拡張改善・最善チェック（見つける→積む→閉じる）");
  console.log(`  ディスク版: ${disk || "?"} ／ 監査窓: 直近${hours}時間\n`);

  // ① コード側の再発防止（残存）
  console.log("■ ① 昔のボトルネックがコードから消えていないか（正本）");
  const bundle = {
    background: read("chrome-extension/background.js"),
    page: read("chrome-extension/page-script.js"),
    map: read("app/lib/loop-flow-map.ts"),
    "bulk-dl": read("chrome-extension/bulk-dl.js"),
    "deep-cause": read("app/lib/deep-cause-checklist.ts"),
    "search-audit": read("chrome-extension/search-audit.js"),
  };
  const missing = findMissingBottleneckFixes(bundle, disk);
  if (missing.length) {
    console.log("  ❌ 消えている／足りない:");
    missing.forEach((m, i) => console.log(`     ${i + 1}. ${m}`));
  } else {
    console.log(`  ✅ 正本 ${EXT_REFLECT_BOTTLENECKS.length} 件はコードに残っている`);
  }

  // ② 本番監査から抜け候補を見つける
  console.log(`\n■ ② 本番監査から抜けを見つける（直近${hours}h）`);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
  let rows: AuditRowLite[] = [];
  if (!url || !key) {
    console.log("  ⚠ Supabase 環境変数が無い → 監査からの発見はスキップ");
  } else {
    const sb = createClient(url, key);
    const since = new Date(Date.now() - hours * 3600 * 1000).toISOString();
    const { data, error } = await sb
      .from("search_audits")
      .select("id, ext_version, created_at, status, steps")
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(80);
    if (error) console.log("  ⚠ 監査読込失敗: " + String(error.message || error).slice(0, 100));
    else rows = (data || []) as AuditRowLite[];
    const vers = [...new Set(rows.map((r) => String(r.ext_version || "-")))];
    console.log(`  読んだ監査: ${rows.length}件 ／ 版: ${vers.join(", ") || "（0）"}`);
  }
  const signals = discoverGapsFromAudits({ rows, diskVersion: disk });
  console.log(formatGapSignals(signals));

  // ③ 前提・反映鎖の形
  console.log("\n■ ③ 前提と反映鎖の形（change-premise --check）");
  const chk = sh("npx", ["tsx", "--env-file=.env.local", "scripts/change-premise.ts", "--check"]);
  const chkLine = (chk.stdout || chk.stderr || "").split(/\r?\n/).filter((l) => l.trim()).slice(-1)[0] || "";
  console.log("  " + (chk.status === 0 ? "✅ " : "❌ ") + chkLine);

  // ④ 次にやること（順位付き）
  console.log("\n■ ④ 次にやること（この順で閉じる）");
  const next: string[] = [];
  if (missing.length) next.push("コードに戻ったボトルネックを直す（①）→ 正本 must が通るまで");
  const high = signals.filter((s) => s.severity === "高");
  for (const s of high.slice(0, 5)) next.push(`[発見] ${s.label} → ${s.next}`);
  if (signals.some((s) => s.kind === "disk_ahead")) {
    next.push("chrome 再読込→自動2客→ npx tsx --env-file=.env.local scripts/ext-reflect-ready.ts --fix=" + disk + " --audit-hours=2");
  }
  if (signals.some((s) => s.kind === "version_without_bn")) {
    next.push(`この版の直しを正本へ: npx tsx --env-file=.env.local scripts/ext-improve-best.ts --scaffold=<id> --label=<説明>`);
  }
  next.push("直す前: npx tsx --env-file=.env.local scripts/change-premise.ts --area=reset|list|all → ⑥の層を1つ書く");
  next.push("直し後: bottlenecks に1行（auditBad も）→ 試験 → ext-release →（OK後）--all → 再読込→2客→ reflect-ready");
  next.forEach((n, i) => console.log(`  ${i + 1}. ${n}`));

  console.log("\n■ 使い方メモ");
  console.log("  見つけた抜けを正本化: --scaffold=<id> --label=<短い説明>");
  console.log("  反映の最新点検: scripts/ext-reflect-ready.ts");
  console.log("  根本完了線（F64）: scripts/root-cause-improve-loop.ts");

  const hard = missing.length > 0 || high.some((s) => s.kind === "regress" || s.kind === "version_without_bn");
  process.exit(hard ? 2 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
