/**
 * 前段ウォークの純関数試験（2026-12-08）。
 *   npx tsx app/lib/__tests__/layer-upstream-sweep.test.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  BOTTLENECK_LAYER,
  checkUpstreamBottlenecksInCode,
  layersAfter,
  layersUpTo,
  planUpstreamFromSignalLayers,
  planUpstreamSweep,
} from "../layer-upstream-sweep";
import { EXT_REFLECT_BOTTLENECKS } from "../ext-reflect-bottlenecks";

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error("FAIL: " + msg);
}

{
  const up = layersUpTo("settle_empty");
  assert(up[0] === "before_press", "先頭は押す前");
  assert(up.includes("during_press") && up.includes("after_press"), "押す最中・押したあと");
  assert(up[up.length - 1] === "settle_empty", "末尾は症状層");
  assert(!up.includes("handoff_next"), "次客はまだ洗わない");
  assert(layersAfter("settle_empty").includes("handoff_next"), "下流に次客");
  console.log("  ✓ layersUpTo／After");
}

{
  const plan = planUpstreamSweep("settle_empty");
  assert(plan.bottlenecks.length >= 3, "前段 bn が複数");
  assert(plan.bottlenecks.some((b) => b.layer === "before_press"), "押す前の bn");
  assert(plan.bottlenecks.some((b) => b.layer === "during_press"), "押す最中の bn");
  assert(plan.waits.some((w) => w.id === "reset_press_wait"), "待ち press");
  assert(plan.waits.some((w) => w.id === "reset_empty_check"), "待ち empty");
  console.log("  ✓ planUpstreamSweep settle_empty");
}

{
  const fromSig = planUpstreamFromSignalLayers(["during_press", "before_press"]);
  assert(fromSig.symptomLayer === "during_press", "最深層");
  assert(fromSig.layersToWash.includes("before_press"), "前も含む");
  assert(!fromSig.layersToWash.includes("settle_empty"), "未到達層は洗わない");
  console.log("  ✓ planUpstreamFromSignalLayers");
}

{
  const root = process.cwd();
  const bundle = {
    background: readFileSync(join(root, "chrome-extension/background.js"), "utf8"),
    page: readFileSync(join(root, "chrome-extension/page-script.js"), "utf8"),
    map: readFileSync(join(root, "app/lib/loop-flow-map.ts"), "utf8"),
    "bulk-dl": readFileSync(join(root, "chrome-extension/bulk-dl.js"), "utf8"),
    "deep-cause": readFileSync(join(root, "app/lib/deep-cause-checklist.ts"), "utf8"),
    "search-audit": readFileSync(join(root, "chrome-extension/search-audit.js"), "utf8"),
  };
  const gaps = checkUpstreamBottlenecksInCode("settle_empty", bundle);
  assert(gaps.length === 0, "ディスク前段緑: " + gaps.join(" / "));
  console.log("  ✓ ディスク前段緑");
}

{
  // 悪い入力: BOTTLENECK_LAYER 未登録の bn を混ぜる
  const fakeBn = {
    id: "fake_symptom_only_bn",
    since: "9.9.9",
    label: "症状だけ",
    files: ["bulk-dl" as const],
    must: [/never_match_xyz_123/],
  };
  const withFake = [...EXT_REFLECT_BOTTLENECKS, fakeBn];
  const root = process.cwd();
  const bundle = {
    background: "",
    page: "",
    map: "",
    "bulk-dl": "",
    "deep-cause": "",
    "search-audit": "",
  };
  const gaps = checkUpstreamBottlenecksInCode("settle_empty", bundle, withFake);
  assert(gaps.some((g) => /BOTTLENECK_LAYER 未登録: fake_symptom_only_bn/.test(g)), "層未登録で赤");
  console.log("  ✓ 層未登録 bn を止める");
}

{
  // 正本の bn はすべて層表にある（other 以外もキーがある）
  for (const b of EXT_REFLECT_BOTTLENECKS) {
    if (b.id === "deep_cause_checklist" || b.id === "layer_upstream_sweep") continue;
    assert(b.id in BOTTLENECK_LAYER, `BOTTLENECK_LAYER に ${b.id}`);
  }
  console.log("  ✓ bn×層表の対応");
}

console.log("layer-upstream-sweep.test OK");
