/**
 * 最新改善を試験で閉じる一本の入口（2026-12-08）。
 *   npx tsx --env-file=.env.local scripts/ext-verify-latest-improve.ts
 *
 * 竹内さん「最新の改善もちゃんとできているのか／テストして確認／ちゃんとテストも行う仕組み」
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  evaluateLatestVerify,
  LATEST_IMPROVE_GATES,
  LATEST_IMPROVE_STAMP_REL,
  type LatestVerifyItem,
} from "../app/lib/ext-latest-improve-verify";

const root = process.cwd();

function runGate(g: (typeof LATEST_IMPROVE_GATES)[number]): LatestVerifyItem {
  const abs = join(root, g.path);
  const t0 = Date.now();
  if (!existsSync(abs)) {
    return { id: g.id, why: g.why, ok: false, ms: 0, detail: "file missing: " + g.path };
  }
  const isEnv = g.path.includes("change-premise") || g.path.includes("ext-");
  const cmd = g.kind === "node" ? "node" : "npx";
  const args =
    g.kind === "node"
      ? [abs]
      : isEnv
        ? ["tsx", "--env-file=.env.local", abs, ...(g.args || [])]
        : ["tsx", abs, ...(g.args || [])];
  const r = spawnSync(cmd, args, {
    cwd: root,
    encoding: "utf8",
    shell: process.platform === "win32",
    env: process.env,
    timeout: 120_000,
  });
  const ms = Date.now() - t0;
  const out = `${r.stdout || ""}\n${r.stderr || ""}`.trim();
  const ok = r.status === 0;
  const detail = ok
    ? (out.split(/\r?\n/).filter((l) => /OK|✓|緑|pass/i.test(l)).slice(-1)[0] || "ok").slice(0, 140)
    : (out.split(/\r?\n/).filter(Boolean).slice(-4).join(" | ") || `exit=${r.status}`).slice(0, 280);
  return { id: g.id, why: g.why, ok, ms, detail };
}

function main() {
  console.log("────────────────────────────────────────");
  console.log("【最新改善】試験で閉じる（いま同期／いま閉じ／前段ウォーク）");
  console.log(`  ゲート ${LATEST_IMPROVE_GATES.length} 本`);
  console.log("────────────────────────────────────────");

  const items: LatestVerifyItem[] = [];
  for (const g of LATEST_IMPROVE_GATES) {
    process.stdout.write(`  … ${g.id} `);
    const item = runGate(g);
    items.push(item);
    console.log(item.ok ? `✓ ${item.ms}ms` : `✗ ${item.ms}ms`);
    if (!item.ok) console.log(`     ${item.detail.slice(0, 200)}`);
  }

  const stamp = evaluateLatestVerify(items);
  const stampPath = join(root, LATEST_IMPROVE_STAMP_REL);
  mkdirSync(dirname(stampPath), { recursive: true });
  writeFileSync(stampPath, JSON.stringify(stamp, null, 2) + "\n", "utf8");

  console.log("────────────────────────────────────────");
  console.log(`■ 判定: ${stamp.ok ? "✓完了" : "未完"}`);
  console.log(`  ${stamp.line}`);
  console.log(`  次: ${stamp.next}`);
  console.log(`  スタンプ: ${LATEST_IMPROVE_STAMP_REL}`);
  if (stamp.ok) {
    console.log("  【Claude Code と同型でまだ人の手】");
    console.log("    ・work_log: npx tsx --env-file=.env.local scripts/work-log.ts --add \"最新改善検証\" --status=done --summary=\"ext-verify-latest-improve 緑\" --next=\"再読込→2客\"");
    console.log("    ・統括（迷い・矛盾時）: npx tsx --env-file=.env.local scripts/supervisor-talk.ts");
    console.log("    ・実機実証: chrome 再読込→自動2客→監査印 now_wait_sync／now_press_soft_sync → ext-reflect-ready");
    console.log("    ・API／DB／migrate が要る直し → Claude Code へ申し送り（Cursorは拡張画面側）");
  }
  console.log("────────────────────────────────────────");

  process.exit(stamp.ok ? 0 : 1);
}

main();
