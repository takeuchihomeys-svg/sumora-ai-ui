/**
 * 深く考える正本が壊れないか（2026-12-07）。
 * npx tsx app/lib/__tests__/deep-cause-checklist.test.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  DEEP_CAUSE_LAYERS,
  DEEP_CAUSE_MISS_PATTERNS,
  DEEP_CAUSE_QUESTIONS,
  renderDeepCauseChecklist,
} from "../deep-cause-checklist";

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error("FAIL: " + msg);
}

{
  assert(DEEP_CAUSE_LAYERS.length === 5, "層は5つ（押す前〜次客）");
  assert(DEEP_CAUSE_QUESTIONS.length === 7, "7問");
  assert(DEEP_CAUSE_MISS_PATTERNS.length >= 3, "取りこぼし型");
  const t = renderDeepCauseChecklist({ area: "reset" });
  assert(/⑥ 深く考える/.test(t), "見出し");
  assert(/during_press/.test(t) && /before_press/.test(t), "層");
  assert(/時計を全部列挙/.test(t) && /見送り・誤読の門/.test(t), "7問の芯");
  assert(/⑤の連鎖は/.test(t), "⑤の前に洗う注意");
  console.log("  ✓ 正本の形");
}

{
  const premise = readFileSync(join(process.cwd(), "scripts/change-premise.ts"), "utf8");
  assert(/renderDeepCauseChecklist/.test(premise), "change-premise が深く考える正本を出す");
  assert(/deep-cause-checklist/.test(premise), "正本ファイルを import");
  console.log("  ✓ change-premise 配線");
}

{
  const rules = readFileSync(join(process.cwd(), ".cursor/rules/sumora-ai-ui.mdc"), "utf8");
  assert(/深く考える|deep-cause|⑥/.test(rules), "Cursor ルールに深く考えるが載っている");
  console.log("  ✓ Cursor ルール");
}

console.log("deep-cause-checklist.test OK");
