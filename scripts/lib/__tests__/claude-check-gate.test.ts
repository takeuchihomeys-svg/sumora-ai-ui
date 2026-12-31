// scripts/lib/__tests__/claude-check-gate.test.ts — 本番と割れやすい場面の直しの Claude の確かめの関所（2026-11-25 作業員A）
//   実行: npx tsx scripts/lib/__tests__/claude-check-gate.test.ts
import { familyOfAnswer, scenesOfProblem, claudeCheckTargets, claudeGateVerdict, claudeCheckGateMode, claudeCheckLabel, SPLIT_SCENES } from "../claude-check-gate";
import { mergeSplitScenes, type LearnedSplitFile } from "../claude-split-learned";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`); } };
t("系統: AIX・2段・返信", familyOfAnswer("AIX:property_check_result") === "確認" && familyOfAnswer("2段:check") === "確認" && familyOfAnswer("2段:pickup") === "物件" && familyOfAnswer("返信") === "返信" && familyOfAnswer("AIX:物件") === "物件");
// 2026-12-25 W1（統括役の頼み・main で落ちていた）: 型の試験は表を渡す。既定の表（splitScenesNow）は晩に育つ exam-cache の覚えた表と重なり、
//   12/24 の晩に 内覧（5/6）が割れの型に入って「内覧だけの問題は当たらない」が落ちた＝コードは正しく、試験が晩の結果に揺れていた
const H = SPLIT_SCENES;
t("型: 正解が返信でも外れに物件確認した があれば当たる", scenesOfProblem({ id: "a", accept: ["返信"], mustNot: ["AIX:property_check_result"] }, H).length === 1);
t("型: 内覧だけの問題は手の表では当たらない", scenesOfProblem({ id: "b", accept: ["AIX:viewing_invite"], mustNot: ["返信"] }, H).length === 0);
t("型: 本番の道が物件の AIX なら当たる", scenesOfProblem({ id: "c", accept: ["返信"], prodBrain: { mode: "aix", action: "property_send" } }, H).length === 1);
const probs = new Map([["q1", { id: "q1", accept: ["AIX:property_check_result"] }], ["q2", { id: "q2", accept: ["AIX:meeting_place"] }]]);
const tg = claudeCheckTargets(["q1", "q2", "q9"], probs, H);
t("効く問題から型の合う物だけ", tg.length === 1 && tg[0].id === "q1");
// 覚えた表を重ねた時（決まった中身で・晩の置き場は読まない）: 割れた系統は当たる・割れが小さい系統は手の行から外れる
const learned: LearnedSplitFile = { v: 1, builtAt: "2026-12-24T00:00:00Z", minN: 5, maxRate: 0.85,
  families: { 確認: { agree: 3, n: 6 }, 内覧: { agree: 5, n: 6 }, 物件: { agree: 9, n: 10 } },
  scenes: [{ id: "learned_確認", label: "確認", families: ["確認"], rate: 0.5, n: 6, since: "2026-12-24" }, { id: "learned_内覧", label: "内覧", families: ["内覧"], rate: 0.83, n: 6, since: "2026-12-24" }] };
const M = mergeSplitScenes(H, learned);
t("覚えた表: 内覧が割れれば内覧だけの問題も当たる", scenesOfProblem({ id: "b", accept: ["AIX:viewing_invite"], mustNot: ["返信"] }, M).join() === "learned_内覧");
t("覚えた表: 割れが小さい系統（物件 9/10）は型から外れる", scenesOfProblem({ id: "c", accept: ["返信"], prodBrain: { mode: "aix", action: "property_send" } }, M).length === 0);
t("覚えた表: 効く問題に内覧の q2 も入る", claudeCheckTargets(["q1", "q2", "q9"], probs, M).map((x) => x.id).join() === "q1,q2");
t("関所: warn は止めない・on は記録が無ければ止める・記録があれば通す", !claudeGateVerdict({ mode: "warn", targets: tg, record: null }).block && claudeGateVerdict({ mode: "on", targets: tg, record: null }).block
  && !claudeGateVerdict({ mode: "on", targets: tg, record: { label: "cc-x", ids: ["q1"], pass: 1, n: 1 } }).block && claudeGateVerdict({ mode: "on", targets: [], record: null }).line === "");
t("既定は on（11/26）", claudeCheckGateMode({}) === "on" && claudeCheckGateMode({ CLAUDE_CHECK_GATE: "warn" }) === "warn");
t("組の名前", claudeCheckLabel("BRAIN_CHECK_PROMISE_FLOW", "2026-11-25") === "cc-brain-check-promise-flow-2026-11-25");
console.log(`claude-check-gate: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
