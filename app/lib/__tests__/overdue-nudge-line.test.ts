// 実行: npx tsx app/lib/__tests__/overdue-nudge-line.test.ts（決定論・LLM/DB なし・文は作った物）
// 2026-12-02 作業員A（#64）: 確認の約束の後の催促の番に 竹内さんの決めの1行
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { overdueNudgeLineFor, overdueNudgeRuleLineOn, OVERDUE_NUDGE_RULE_LINE } from "../overdue-nudge-line";
let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) { pass++; console.log("  OK ", name); } else { fail++; console.log("  NG ", name); } };
const ON = { OVERDUE_NUDGE_RULE_LINE: "on" };
t("既定 off", !overdueNudgeRuleLineOn({}) && overdueNudgeRuleLineOn(ON));
t("off は何も足さない", overdueNudgeLineFor({ text: "どうなりましたか？", confirmOpen: true, isCustomerTurn: true }, {}) === "");
t("確認の約束がまだ・催促の番 → 1行", overdueNudgeLineFor({ text: "どうなりましたか？", confirmOpen: true, isCustomerTurn: true }, ON) === OVERDUE_NUDGE_RULE_LINE);
t("「まだですか？」も催促", overdueNudgeLineFor({ text: "まだですか？", confirmOpen: true, isCustomerTurn: true }, ON) !== "");
t("確認の約束が無い番は足さない", overdueNudgeLineFor({ text: "どうなりましたか？", confirmOpen: false, isCustomerTurn: true }, ON) === "");
t("催促でない番（新しい問い）は足さない", overdueNudgeLineFor({ text: "駐車場はありますか？", confirmOpen: true, isCustomerTurn: true }, ON) === "");
t("こちらが最後の番は足さない", overdueNudgeLineFor({ text: "どうなりましたか？", confirmOpen: true, isCustomerTurn: false }, ON) === "");
t("1行: 結果あり→AIX（物件確認した／確認した（条件・交渉））・無し→お詫び＋新しい期限", /物件確認した/.test(OVERDUE_NUDGE_RULE_LINE) && /確認した（条件・交渉）/.test(OVERDUE_NUDGE_RULE_LINE) && /お詫び/.test(OVERDUE_NUDGE_RULE_LINE) && /新しい期限/.test(OVERDUE_NUDGE_RULE_LINE));
const src = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8").replace(/\r\n/g, "\n");
t("配線: 行動台帳の確認の約束と今の通・印 overdue_nudge_rule", /overdueNudgeLineFor\(\{ text: unrepliedTurn\.text \?\? "", confirmOpen: brainLedger\.facts\.confirmationPromisedUnfulfilled/.test(src) && /materialMarks\.overdue_nudge_rule = ol\.length/.test(src));
console.log(`overdue-nudge-line: ${pass} pass / ${fail} fail`);
if (fail) process.exitCode = 1;
