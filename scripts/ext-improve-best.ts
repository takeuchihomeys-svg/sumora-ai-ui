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
import { checkPanelNowClosure } from "../app/lib/panel-now-closure";
import {
  checkUpstreamBottlenecksInCode,
  planUpstreamFromSignalLayers,
  renderUpstreamSweepGuide,
} from "../app/lib/layer-upstream-sweep";
import { checkImproveLinkCoverage, checkImproveUntilDoneWiring, renderImproveUntilDoneGuide } from "../app/lib/improve-until-done";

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

  // ①b 枠の「いま」チャネル（本線1本で止めない関所・2026-12-08）
  console.log("\n■ ①b 枠のいま（書き手・潰し手・待ち表）が閉じているか");
  const nowGaps = checkPanelNowClosure({
    bulkDl: bundle["bulk-dl"],
    graspJs: read("chrome-extension/bulk-panel-grasp.js"),
    graspTs: read("app/lib/bulk-panel-grasp.ts"),
  });
  if (nowGaps.length) {
    console.log("  ❌ いまチャネルが開いたまま:");
    nowGaps.forEach((m, i) => console.log(`     ${i + 1}. ${m}`));
  } else {
    console.log("  ✅ checkPanelNowClosure 緑（書き手・潰し手・reset_* 表）");
  }

  // ①c 症状層の前までのボトルネック（上流ウォーク・2026-12-08）
  console.log("\n■ ①c ボトルネックとなる前までの層（上流ウォーク）");
  const upMissing = checkUpstreamBottlenecksInCode("settle_empty", bundle);
  if (upMissing.length) {
    console.log("  ❌ 前段が開いたまま:");
    upMissing.forEach((m, i) => console.log(`     ${i + 1}. ${m}`));
  } else {
    console.log("  ✅ settle_empty までの前段 bn はコードに残っている");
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

  // ②b 発見した層から前段ウォークの計画を出す
  const sigLayers = [...new Set(signals.map((s) => s.layer).filter((l) => l && l !== "other"))];
  if (sigLayers.length) {
    console.log("\n■ ②b 発見層の前までを洗う計画");
    const upPlan = planUpstreamFromSignalLayers(sigLayers);
    console.log(`  症状の最深層: ${upPlan.symptomLayer} ／ 洗う: ${upPlan.layersToWash.join(" → ")}`);
    console.log(`  前段bn ${upPlan.bottlenecks.length}／症状 ${upPlan.watchers.length}／待ち ${upPlan.waits.length}`);
    const openWatch = upPlan.watchers.filter((w) => signals.some((s) => s.id === w.id));
    if (openWatch.length) {
      console.log("  ⚠ 前段〜症状で監査に当たっている物:");
      openWatch.forEach((w) => console.log(`     ・[${w.layer}] ${w.id}: ${w.label}`));
    }
  } else {
    console.log("\n■ ②b 発見層なし → 既定で settle_empty までの前段を想定");
    console.log(renderUpstreamSweepGuide("settle_empty").split("\n").slice(0, 6).map((l) => "  " + l).join("\n"));
  }

  // ③ 前提・反映鎖の形
  console.log("\n■ ③ 前提と反映鎖の形（change-premise --check）");
  const chk = sh("npx", ["tsx", "--env-file=.env.local", "scripts/change-premise.ts", "--check"]);
  const chkLine = (chk.stdout || chk.stderr || "").split(/\r?\n/).filter((l) => l.trim()).slice(-1)[0] || "";
  console.log("  " + (chk.status === 0 ? "✅ " : "❌ ") + chkLine);

  // ③a 原因のあと改善まで閉じる土台（2026-12-23）
  console.log("\n■ ③a 原因の報告で止めず、改善まで閉じる");
  const untilGaps = [
    ...checkImproveUntilDoneWiring({
      canon: read("app/lib/improve-until-done.ts"),
      script: read("scripts/improve-until-done.ts"),
      premise: read("scripts/change-premise.ts"),
      rules: read(".cursor/rules/sumora-ai-ui.mdc"),
      claude: read("CLAUDE.md"),
      best: read("scripts/ext-improve-best.ts"),
      deep: read("app/lib/deep-cause-checklist.ts"),
    }),
    ...checkImproveLinkCoverage({
      linkTest: read("tests/chrome-extension/bulk-tier-link-v28389.test.js"),
      graspTest: read("tests/chrome-extension/bulk-tier-done-grasp-v28388.test.js"),
      chainTest: read("tests/chrome-extension/bulk-tier2-chain-v28387.test.js"),
      sim: read("tests/chrome-extension/lib/bulk-sim.js"),
    }),
  ];
  if (untilGaps.length) {
    console.log("  ❌ 土台が欠けている:");
    untilGaps.forEach((m, i) => console.log(`     ${i + 1}. ${m}`));
  } else {
    console.log("  ✅ 原因のあと直す・試験する関所がある");
  }
  console.log(renderImproveUntilDoneGuide().split("\n").slice(0, 4).map((l) => "  " + l).join("\n"));

  // ③b 最新改善を試験で閉じる（構造点検だけでは足りない・2026-12-08）
  console.log("\n■ ③b 最新改善の試験ゲート（ext-verify-latest-improve）");
  const verRun = sh("npx", ["tsx", "--env-file=.env.local", "scripts/ext-verify-latest-improve.ts"]);
  const verOut = (verRun.stdout || verRun.stderr || "").split(/\r?\n/).filter((l) => l.trim());
  const verLine = verOut.find((l) => /最新改善ゲート|判定:/.test(l)) || verOut.slice(-2).join(" ");
  console.log("  " + (verRun.status === 0 ? "✅ " : "❌ ") + verLine);
  if (verRun.status !== 0) {
    verOut.filter((l) => /✗|❌|FAIL|未完/.test(l)).slice(0, 8).forEach((l) => console.log("     " + l));
  }

  // ④ 次にやること（順位付き）
  console.log("\n■ ④ 次にやること（この順で閉じる）");
  const next: string[] = [];
  if (nowGaps.length) next.push("いまチャネルを閉じる（①b／panel-now-closure）→ 潰し手・待ち表まで緑");
  if (upMissing.length) next.push("前段ボトルネックを閉じる（①c／layer-upstream-sweep）→ BOTTLENECK_LAYER も揃える");
  if (missing.length) next.push("コードに戻ったボトルネックを直す（①）→ 正本 must が通るまで");
  if (untilGaps.length) next.push("原因のあと改善まで閉じる土台を戻す: npx tsx --env-file=.env.local scripts/improve-until-done.ts --check");
  if (verRun.status !== 0) next.push("最新改善の試験を緑にする: npx tsx --env-file=.env.local scripts/ext-verify-latest-improve.ts");
  if (chk.status !== 0) next.push("change-premise --check を緑にする");
  const high = signals.filter((s) => s.severity === "高");
  for (const s of high.slice(0, 5)) next.push(`[発見] ${s.label} → ${s.next}（層=${s.layer}の前までも洗う）`);
  if (signals.some((s) => s.kind === "disk_ahead")) {
    next.push("chrome 再読込→自動2客→ npx tsx --env-file=.env.local scripts/ext-reflect-ready.ts --fix=" + disk + " --audit-hours=2");
  }
  if (signals.some((s) => s.kind === "version_without_bn")) {
    next.push(`この版の直しを正本へ: npx tsx --env-file=.env.local scripts/ext-improve-best.ts --scaffold=<id> --label=<説明> → BOTTLENECK_LAYER に層を書く`);
  }
  next.push("直す前: change-premise --area=reset → ⑥の層＋Q8＋Q9（前までの層）");
  next.push("直し後: ext-verify-latest-improve 緑 → bn1行＋層 → ext-release → --all → 再読込→2客→ reflect-ready → improve-best");
  next.push("F64（Claude同型）: npx tsx --env-file=.env.local scripts/root-cause-improve-loop.ts（DB証拠＋実証印まで）");
  next.push("区切りを残す: npx tsx --env-file=.env.local scripts/work-log.ts --add \"拡張改善\" --status=.. --summary=.. --next=..");
  next.push("迷い・矛盾時の統括: npx tsx --env-file=.env.local scripts/supervisor-talk.ts（生の言葉・言い換えない）");
  next.push("API／DB／migrate が要る → Claude Code へ申し送り（memory/brief_*_for_claude.md）。Cursorは拡張画面側");
  next.forEach((n, i) => console.log(`  ${i + 1}. ${n}`));

  console.log("\n■ 使い方メモ");
  console.log("  最新改善の試験: npx tsx --env-file=.env.local scripts/ext-verify-latest-improve.ts");
  console.log("  Cursor×Claude 抜け: npx tsx scripts/check-improve-parity-claude.ts");
  console.log("  見つけた抜けを正本化: --scaffold=<id> --label=<短い説明>（BOTTLENECK_LAYER 必須）");
  console.log("  反映の最新点検: scripts/ext-reflect-ready.ts");
  console.log("  いまチャネル閉じ: app/lib/panel-now-closure.ts");
  console.log("  前段ウォーク: app/lib/layer-upstream-sweep.ts（症状層だけ直さない）");
  console.log("  軟保険契約: app/lib/now-wait-sync-rules.ts（bulk-dl と一致必須）");
  console.log("  根本完了線（F64）: scripts/root-cause-improve-loop.ts");
  console.log("  work_log: scripts/work-log.ts ／ 統括: scripts/supervisor-talk.ts");

  const hard =
    missing.length > 0 ||
    nowGaps.length > 0 ||
    upMissing.length > 0 ||
    verRun.status !== 0 ||
    chk.status !== 0 ||
    untilGaps.length > 0 ||
    high.some((s) => s.kind === "regress" || s.kind === "version_without_bn");
  process.exit(hard ? 2 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
