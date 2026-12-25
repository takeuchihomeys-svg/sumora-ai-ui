/**
 * 外す把握が入れる並みに細かいこと（決定論・DOM無し）
 * npx tsx app/lib/__tests__/clear-detail-grasp.test.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PLAYBOOK_EXTRA_GUIDES, PLAYBOOK_BUILD_V } from "../action-playbook";
import { AUTO_RULES } from "../auto-procedure-rules";

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(msg);
}

const page = readFileSync(join(process.cwd(), "chrome-extension/page-script.js"), "utf8");

assert(PLAYBOOK_BUILD_V >= 11, "build_v11");
const clear = PLAYBOOK_EXTRA_GUIDES.find((g) => g.id === "clear");
assert(!!clear, "clear guide");
assert((clear!.steps.length || 0) >= 5, "clear steps >=5");
// 2026-12-26 統括役（全部の試験の晩・main で落ちていた）: 12/07 の 2.8.333 で ③ の手から「残りを名前付きで空かを確かめる」の文が
//   秒の鎖（落ち着かせる→空を確かめる reset_empty_check）の文に変わった（外しはリセットボタン＝竹内さんの決め 9b03186d・bd70ae51）。
//   名前付きで残りを言う把握は、clear の手順書に付く決まり clear_detail_grasp（「名前付きで1つずつ言う」）が持つ。
//   手の文か、付いた決まりの文のどちらかにあればよい（手が空を確かめることは要る）
const namedRule = AUTO_RULES.find((r) => r.id === "clear_detail_grasp");
assert(
  clear!.steps.some((t) => /名前付き|1つずつ言う/.test(t)) ||
    (clear!.rules.includes("clear_detail_grasp") && /名前付き/.test(String(namedRule?.text ?? "")) && clear!.steps.some((t) => /空を確かめる|reset_empty_check/.test(t))),
  "named grasp step（手の文か、付いた決まり clear_detail_grasp）",
);
assert(clear!.rules.includes("clear_detail_grasp"), "rule clear_detail_grasp on guide");
assert(clear!.rules.includes("clear_then_fill_gate"), "rule clear_then_fill_gate on guide");

assert(AUTO_RULES.some((r) => r.id === "clear_detail_grasp"), "AUTO_RULES has clear_detail_grasp");
assert(page.includes("function _listLeftoverNamedItems"), "_listLeftoverNamedItems");
assert(page.includes("_guideLikeClearGrasp(cond)"), "clear grasp wired in _doReset");
assert(page.includes("guide_clear_detail"), "guide_clear_detail mark");
assert(page.includes("外す前 "), "guide_phase_one before clear");
assert(/区残|駅残|間取残|控え:/.test(page), "named leftover prefixes");

console.log("clear-detail-grasp.test OK");
