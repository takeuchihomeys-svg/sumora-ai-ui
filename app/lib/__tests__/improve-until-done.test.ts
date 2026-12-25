/**
 * 原因の報告で止めない（2026-12-23）。
 *   npx tsx app/lib/__tests__/improve-until-done.test.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  checkImproveLinkCoverage,
  checkImproveUntilDoneWiring,
  evaluateImproveUntilDone,
  IMPROVE_LINK_FIELDS,
  IMPROVE_LINK_PROBES,
  IMPROVE_UNTIL_DONE_STAGES,
  renderImproveUntilDoneGuide,
  type ImproveUntilDoneInput,
} from "../improve-until-done";

let fail = 0;
function ok(name: string, cond: boolean, detail?: string) {
  if (cond) console.log("  ✓ " + name);
  else {
    fail++;
    console.log("  ✗ " + name + (detail ? "  " + detail.slice(0, 180) : ""));
  }
}

function base(over: Partial<ImproveUntilDoneInput> = {}): ImproveUntilDoneInput {
  return {
    dbRead: true,
    premiseRead: true,
    layer: "handoff_next",
    writersListed: true,
    causeWritten: true,
    causeOnlyStop: false,
    ownerAskedCauseOnly: false,
    requestTruncated: false,
    sessionAsksImprove: true,
    codeChanged: true,
    testsRan: true,
    testsCheckStructure: true,
    linkChecked: {
      grasp: true,
      now: true,
      next: true,
      action: true,
      individual: true,
      bulk: true,
      chain: true,
    },
    symptomIsLink: true,
    latestGateOk: true,
    claimedDiskDone: true,
    claimedReflected: false,
    runtimeReloadedAndTwoCustomers: false,
    ...over,
  };
}

console.log("■ improve-until-done");
ok("段は原因のあとに直す・試験がある", IMPROVE_UNTIL_DONE_STAGES.some((s) => s.id === "cause") && IMPROVE_UNTIL_DONE_STAGES.some((s) => s.id === "fix"));
ok("連携の欄は把握・いま・つぎ・行動・個別・一括・鎖", ["grasp", "now", "next", "action", "individual", "bulk", "chain"].every((id) => IMPROVE_LINK_FIELDS.some((f) => f.id === id)));
ok("連携の印は7欄を全部持つ", ["grasp", "now", "next", "action", "individual", "bulk", "chain"].every((id) => IMPROVE_LINK_PROBES.some((p) => p.id === id)));

{
  const r = evaluateImproveUntilDone(base());
  ok("揃えばディスク上は完了", r.ok, r.gaps.join(" / "));
}
{
  const r = evaluateImproveUntilDone(base({ causeOnlyStop: true, codeChanged: false, testsRan: false, latestGateOk: false, claimedDiskDone: false }));
  ok("原因だけで止めたら赤", r.ok === false);
  ok("原因だけで止めた理由が出る", r.gaps.some((g) => /原因の報告で止め/.test(g)), r.gaps.join(" / "));
}
{
  const r = evaluateImproveUntilDone(base({
    causeOnlyStop: true,
    ownerAskedCauseOnly: true,
    sessionAsksImprove: false,
    codeChanged: false,
    testsRan: false,
    latestGateOk: false,
    claimedDiskDone: false,
    symptomIsLink: false,
    linkChecked: {},
  }));
  ok("原因だけと明示されたら、原因の報告で止めてよい", r.ok, r.gaps.join(" / "));
}
{
  const r = evaluateImproveUntilDone(base({
    requestTruncated: true,
    causeOnlyStop: true,
    codeChanged: false,
    testsRan: false,
    latestGateOk: false,
    claimedDiskDone: false,
  }));
  ok("依頼文が切れても改善なら赤", r.ok === false && r.gaps.some((g) => /途中で切れ/.test(g)), r.gaps.join(" / "));
}
{
  const r = evaluateImproveUntilDone(base({ linkChecked: { grasp: true, now: true, next: true } }));
  ok("行動・個別・一括・鎖が欠けると連携は赤", r.ok === false && r.gaps.some((g) => /行動/.test(g)), r.gaps.join(" / "));
}
{
  const r = evaluateImproveUntilDone(base({ claimedReflected: true, runtimeReloadedAndTwoCustomers: false }));
  ok("再読込前に反映済みは赤", r.ok === false && r.gaps.some((g) => /反映済み/.test(g)));
}
{
  const r = evaluateImproveUntilDone(base({ testsCheckStructure: false }));
  ok("文言だけの試験は赤", r.ok === false && r.gaps.some((g) => /文言/.test(g)));
}

{
  const root = process.cwd();
  const gaps = checkImproveUntilDoneWiring({
    canon: readFileSync(join(root, "app/lib/improve-until-done.ts"), "utf8"),
    script: readFileSync(join(root, "scripts/improve-until-done.ts"), "utf8"),
    premise: readFileSync(join(root, "scripts/change-premise.ts"), "utf8"),
    rules: readFileSync(join(root, ".cursor/rules/sumora-ai-ui.mdc"), "utf8"),
    claude: readFileSync(join(root, "CLAUDE.md"), "utf8"),
    best: readFileSync(join(root, "scripts/ext-improve-best.ts"), "utf8"),
    deep: readFileSync(join(root, "app/lib/deep-cause-checklist.ts"), "utf8"),
  });
  ok("配線が揃っている", gaps.length === 0, gaps.join(" / "));
  const t = renderImproveUntilDoneGuide();
  ok("案内に原因のあと直すとある", /同じ回で直して試験する/.test(t) && /把握/.test(t));
  const cover = checkImproveLinkCoverage({
    linkTest: readFileSync(join(root, "tests/chrome-extension/bulk-tier-link-v28389.test.js"), "utf8"),
    graspTest: readFileSync(join(root, "tests/chrome-extension/bulk-tier-done-grasp-v28388.test.js"), "utf8"),
    chainTest: readFileSync(join(root, "tests/chrome-extension/bulk-tier2-chain-v28387.test.js"), "utf8"),
    sim: readFileSync(join(root, "tests/chrome-extension/lib/bulk-sim.js"), "utf8"),
  });
  ok("連携の欄は試験の模擬まで届いている", cover.length === 0, cover.join(" / "));
  const missing = checkImproveLinkCoverage({ linkTest: "文字だけ", graspTest: "doneTier", chainTest: "c2:r2", sim: "_findOpenDoneRun pass: ctx.pass" });
  ok("模擬が無い連携の試験は赤", missing.length > 0 && missing.some((g) => /個別/.test(g)), missing.join(" / "));
}

if (fail) {
  console.log("NG " + fail);
  process.exit(1);
}
console.log("OK");
