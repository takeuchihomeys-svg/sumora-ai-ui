/**
 * build_v14+: 手順書の骨組みの外しは「1つずつ外す」ではなくリセットボタン（2026-11-26 竹内さん）
 * npx tsx app/lib/__tests__/playbook-reset-skeleton.test.ts
 */
import { PLAYBOOK_BUILD_V, PLAYBOOK_FLOW_SERIES, PLAYBOOK_EXTRA_GUIDES } from "../action-playbook";
import { AUTO_RULES } from "../auto-procedure-rules";
import { RESET_AFTER_PRESS_CHAIN, RESET_EMPTY_CHECK_RANGE } from "../reset-facts";

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(msg);
}

assert(PLAYBOOK_BUILD_V >= 41, "build_v41（settle→empty_check の鎖）");
const clear = PLAYBOOK_EXTRA_GUIDES.find((g) => g.id === "clear")!;
const text = clear.steps.join("\n");
assert(/リセット/.test(clear.steps[1]), "手2はリセットを押す");
assert(/30秒以上/.test(text), "ラグ待ち30秒以上");
assert(clear.steps[2].includes(RESET_AFTER_PRESS_CHAIN), "手3は settle→empty_check の鎖（正本）");
assert(clear.steps[2].includes(RESET_EMPTY_CHECK_RANGE), "手3に空確認 20〜30秒");
assert(/空/.test(clear.steps[3]) && /reset_settled/.test(clear.steps[3]), "手4は空と読めたら完了（reset_settled）");
assert(!/待つだけ＝空とみなす/.test(text), "『待つだけ＝空とみなす』は手順書に残さない");
assert(/API/.test(clear.steps[4]) && /customer_api_reload/.test(clear.steps[4]), "手5は次客の条件をAPIから読み直して入れる");
assert(!/猶予を置く/.test(text), "リセット後の猶予は置かない");
assert(!/1つずつカーソルで外す|1駅ずつ外す|箱ごとに開ける→/.test(text), "旧の1つずつ外す手が残っていない");
// 2.8.327（竹内さん 2026-11-27「それでもダメならスクショを撮って止める」）: 最後の手は止める。1つずつ外すへ戻らない
assert(/止める/.test(clear.steps[clear.steps.length - 1]) && !/1つずつ外す(?!.*行かない)/.test(clear.steps[clear.steps.length - 1]), "保険の最後は止める（1つずつ外すへ戻らない）");
for (const id of ["reset_replaces_clear", "reset_between_customers", "reset_retry_insurance"]) {
  assert(clear.rules.includes(id), "clear の決まりに " + id);
}
assert(!clear.rules.includes("clear_one_by_one") && !clear.rules.includes("clear_per_panel"), "1つずつ外す決まりを clear から外した");
for (const id of clear.rules) assert(AUTO_RULES.some((r) => r.id === id), "決まりが実在する: " + id);
const sw = PLAYBOOK_EXTRA_GUIDES.find((g) => g.id === "switch")!;
assert(/リセット/.test(sw.steps[2]) && sw.steps[2].includes(RESET_AFTER_PRESS_CHAIN), "switch 手3も settle→empty_check");
assert(!/待つだけ＝空とみなす/.test(sw.steps.join("\n")), "switch にも『待つだけ＝空とみなす』を残さない");
for (const id of ["before_clear", "clear_then_fill", "after_clear"]) {
  const ph = PLAYBOOK_FLOW_SERIES.find((p) => p.id === id)!;
  assert(ph.grasp.some((g) => /^reset_/.test(g)), id + " にリセットの印");
}
assert(PLAYBOOK_FLOW_SERIES.find((p) => p.id === "before_clear")!.grasp.includes("reset_press"), "before_clear に reset_press");
assert(PLAYBOOK_FLOW_SERIES.find((p) => p.id === "before_clear")!.grasp.includes("reset_empty_check"), "before_clear に reset_empty_check");
console.log("playbook-reset-skeleton.test OK");
