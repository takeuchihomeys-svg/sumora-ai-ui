// app/lib/__tests__/fc-rule-cite.test.ts — 最終の点検の RULE_VIOLATION の当たった学習ルール（竹内さん 12/12 ③・#22321 54f412ce の形）
import assert from "node:assert/strict";
import { ruleCitesOf, citeRule, splitRulesText, noteRuleKeys, ruleKeyOfText, clearRuleKeys, fcRuleCiteRecordOn, RULE_CITE_MIN } from "../fc-rule-cite";
import { selectRulesForCheck } from "../final-check-rules";

let pass = 0, fail = 0;
const t = (name: string, fn: () => void) => { try { fn(); pass++; console.log("  OK  " + name); } catch (e) { fail++; console.log("  NG  " + name + "\n      " + (e as Error).message); } };

// 点検に渡る形（fetchPromptRules の見出し＋「・」の行）。ルールの文は試験用の作り（本番の文ではない）
const RULES_SRC = "\n\n【永久ルール（最上位・絶対厳守）】\n・【線引き】審査の結果の見通しを言わない。保証会社の判断となる旨だけ伝える\n・申込前に部屋を押さえられると断定しない（入金で押さえる等の表現は禁止）\n\n【AI学習ルール（参考）】\n・「スタッフ一同」を使わない\n・初回はお客様のお名前に「さん」を付けて呼ぶ";
const ROWS = [
  { rule_key: "BOUNDARY-001", rule_text: "審査の結果の見通しを言わない。保証会社の判断となる旨だけ伝える" },
  { rule_key: "FEEDBACK-abc12345", rule_text: "申込前に部屋を押さえられると断定しない（入金で押さえる等の表現は禁止）" },
  { rule_key: "FEEDBACK-def67890", rule_text: "「スタッフ一同」を使わない" },
];

t("ルールの文字列を1本ずつに分ける（見出しは混ざらない）", () => {
  const r = splitRulesText(RULES_SRC);
  assert.equal(r.length, 4);
  assert.ok(r[1].startsWith("申込前に部屋を押さえられると断定しない"));
  assert.ok(!r[1].includes("AI学習ルール"));
});
t("「」で引いたルールの文に当たる（近さ 1）・rule_key は取得の控えから引く（【線引き】の頭は外して照らす）", () => {
  clearRuleKeys(); noteRuleKeys(ROWS);
  const sel = selectRulesForCheck(RULES_SRC).text;
  const c = ruleCitesOf([
    { code: "RULE_VIOLATION", severity: "warning", message: "ルール「申込前に部屋を押さえられると断定しない」に反して「お申込みでお部屋を抑えさせて頂きます」と断定している", evidence: "お申込みでお部屋を抑えさせて頂きます！！" },
    { code: "NANISOTSU_MISPLACED", severity: "warning", message: "何卒の位置", evidence: "" },
  ], sel, {});
  assert.equal(c.length, 1);
  assert.equal(c[0].key, "FEEDBACK-abc12345"); assert.equal(c[0].s, 1);
  assert.ok(c[0].rule?.startsWith("申込前に部屋を押さえられると"));
  assert.match(c[0].ev, /抑えさせて/);
  assert.equal(ruleKeyOfText("【線引き】審査の結果の見通しを言わない。保証会社の判断となる旨だけ伝える"), "BOUNDARY-001");
});
t("引用が無くても言葉の重なりで当たる・どれにも近くなければ rule=null（近さは残す）", () => {
  const rules = splitRulesText(RULES_SRC);
  assert.ok(citeRule("審査の結果の見通しを断定している（保証会社の判断となる旨が無い）", rules).rule?.startsWith("【線引き】審査"));
  const none = citeRule("あいうえお", rules); assert.equal(none.rule, null); assert.ok(none.s < RULE_CITE_MIN);
});
t("スイッチ: 既定 on・FC_RULE_CITE_RECORD=off で何も残さない・RULE_VIOLATION が無ければ空", () => {
  assert.equal(fcRuleCiteRecordOn({}), true);
  assert.deepEqual(ruleCitesOf([{ code: "RULE_VIOLATION", message: "「スタッフ一同」を使っている" }], RULES_SRC, { FC_RULE_CITE_RECORD: "off" }), []);
  assert.deepEqual(ruleCitesOf([{ code: "FABRICATED_PROPERTY", message: "x" }], RULES_SRC, {}), []);
});

console.log(`\n${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
