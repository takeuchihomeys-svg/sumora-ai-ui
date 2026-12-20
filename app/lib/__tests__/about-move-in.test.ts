// 2026-12-10 作業員L2代目（54f412ce・統括役の頼み）: 何についての値 move_in（入居の時期）・ABOUT_MOVE_IN（既定 off・読み込み時の定数）
// 実行: npx tsx app/lib/__tests__/about-move-in.test.ts
import { ABOUT_VALUES, ABOUT_JA, aboutPromptValues, topicOfAbout } from "../request-ledger";
import { contractPromiseIsCheck } from "../brain-route-fix-1020";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra?: unknown) => { if (cond) pass++; else { fail++; console.error("✕", name, extra !== undefined ? JSON.stringify(extra) : ""); } };

ok("off: ブレインに見せる値は今までと同じ（move_in なし）", !aboutPromptValues({}).includes("move_in") && aboutPromptValues({}).length === ABOUT_VALUES.length - 1);
ok("off の並びは今までの11個そのまま", aboutPromptValues({}).join("|") === "property_equipment|property_cost|vacancy|viewing_day|procedure|company|search_condition|reaction_to_sent|other_party|self|other");
ok("on: move_in を見せる", aboutPromptValues({ ABOUT_MOVE_IN: "on" }).includes("move_in"));
ok("読み（受け取り）は常に move_in を受ける", ABOUT_VALUES.includes("move_in"));
ok("日本語の名前", ABOUT_JA.move_in.startsWith("入居の時期"));
ok("確認事項の種類は move_in（入居の時期）", topicOfAbout("move_in") === "move_in");
ok("CHECK_ABOUT と揃う: 入居の時期の約束は確認の約束", contractPromiseIsCheck({ asks: [{ route: "promise", about: "move_in", answer: "お調べ致します" }] }));

console.log(`about-move-in: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
