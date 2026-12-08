// app/lib/__tests__/staged-switches-1207.test.ts
// 2026-12-07 作業員D（統括役の決め 12/06・本番の届く数の上位6本）: env だけで読んでいた6本を段階で読む形に。
//   env の =on／未設定の答えは今と同じ・会話の入れ物の中では yuma の段が効く（出したら yuma だけ・pct 以上は on/off の道具で効きを見てから）
import { flowSignalsOn } from "../flow-signals";
import { promiseDeadlineWordsEnabled } from "../promise-deadline-words";
import { turnElapsedOn } from "../turn-elapsed";
import { ourPartsPromiseWideOn } from "../our-part-types";
import { confirmAckWaitLineEnabled } from "../repeat-brain-align";
import { stagedOnGlobal } from "../staged-global";
import { STAGED_SWITCHES, runWithSwitchStage } from "../switch-stage";
import { YUMA_CONVERSATION_ID } from "../test-conversations";

let passed = 0, failed = 0;
function t(name: string, ok: boolean) { if (ok) { passed++; console.log("  ✓ " + name); } else { failed++; console.log("  ✗ " + name); } }

type Env = Record<string, string | undefined>;
const READERS: Array<[string, (env: Env) => boolean]> = [
  ["BRAIN_FLOW_SIGNALS", (e) => flowSignalsOn(e)],
  ["PROMISE_DEADLINE_WORDS", (e) => promiseDeadlineWordsEnabled(e)],
  ["TASK_RESULT_TO_LEDGER", (e) => stagedOnGlobal("TASK_RESULT_TO_LEDGER", e)], // brain-core の読み（関数に出していない・同じ口）
  ["TURN_ELAPSED_TWO_CHOICE", (e) => turnElapsedOn(e)],
  ["OUR_PARTS_PROMISE_WIDE", (e) => ourPartsPromiseWideOn(e)],
  ["ACK_CONFIRM_WAIT_LINE", (e) => confirmAckWaitLineEnabled(e)], // REPEAT_BRAIN_ALIGN（既定 on）の下
];
const ctx = (conversationId: string, name: string, stage: string | null) => ({ conversationId, overrides: stage ? [{ switch_name: name, stage }] : [], loadedAt: 0, fellBack: false });
const other = "00000000-0000-0000-0000-000000000001";

for (const [name, read] of READERS) {
  console.log("■ " + name);
  t("名簿に既定 off で入る", STAGED_SWITCHES.some((s) => s.name === name && s.defaultStage.kind === "off"));
  t("入れ物の外: env 無しは off・=on は on・=off は off（今と同じ）", !read({}) && read({ [name]: "on" }) && !read({ [name]: "off" }));
  t("表の yuma: YUMA の会話だけ on", runWithSwitchStage(ctx(YUMA_CONVERSATION_ID, name, "yuma"), () => read({})) && !runWithSwitchStage(ctx(other, name, "yuma"), () => read({})));
  t("表の all: どの会話でも on・表の off は env の =on より先", runWithSwitchStage(ctx(other, name, "all"), () => read({})) && !runWithSwitchStage(ctx(other, name, "off"), () => read({ [name]: "on" })));
  t("表に行が無い: 既定 off（env の =on は効く）", !runWithSwitchStage(ctx(other, name, null), () => read({})) && runWithSwitchStage(ctx(other, name, null), () => read({ [name]: "on" })));
}
console.log("■ ACK_CONFIRM_WAIT_LINE は REPEAT_BRAIN_ALIGN=off なら今まで通り off");
t("REPEAT_BRAIN_ALIGN=off", !confirmAckWaitLineEnabled({ REPEAT_BRAIN_ALIGN: "off", ACK_CONFIRM_WAIT_LINE: "on" }));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
