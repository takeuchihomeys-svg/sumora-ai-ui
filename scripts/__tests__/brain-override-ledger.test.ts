// scripts/lib/brain-override-ledger.ts のテスト（ds の値は本番 brain_decision_logs 12/08〜12/10 の実物）
// 実行: npx tsx scripts/__tests__/brain-override-ledger.test.ts
import assert from "node:assert/strict";
import { OVERRIDE_LEDGER, ledgerOfDs, ledgerOfExit, winnerSeg, judgeEdit, draftBased } from "../lib/brain-override-ledger";

let n = 0;
const t = (name: string, fn: () => void) => { fn(); n++; console.log(`ok ${name}`); };

t("台帳の id は重ならない", () => {
  assert.equal(new Set(OVERRIDE_LEDGER.map((r) => r.id)).size, OVERRIDE_LEDGER.length);
});
t("勝った決まりの切り出し（頭の印は残す）", () => {
  assert.equal(winnerSeg("no_aix:rule:two_stage_promise(brought_both)"), "rule:two_stage_promise");
  assert.equal(winnerSeg("no_aix:llm+estimate_to_reply"), "estimate_to_reply");
  assert.equal(winnerSeg("guard:first_contact+keep_hearing"), "keep_hearing");
  assert.equal(winnerSeg("llm"), "llm");
  assert.equal(winnerSeg(null), "llm");
});
t("本番の decision_source が台帳の行に当たる", () => {
  const cases: Array<[string, string]> = [
    ["no_aix:rule:two_stage_promise(pickup_unless_ack)", "B21"],
    ["signal:scene_S3_guarantor", "B05"],
    ["rule:answerable_direct(check)", "B21"],
    ["guard:first_contact", "B22"],
    ["promise:pickup", "B08"],
    ["promise:check", "B08"],
    ["no_aix:brain:aix_follows_contract(reply)", "B20"],
    ["rule:two_stage_promise(pickup_unless_ack)+search_split", "B23"],
    ["rule:two_stage_promise(brought_estimate)+two_choice_narrow(estimate)", "B24"],
    ["no_aix:llm+estimate_to_reply", "B17"],
    ["guard:first_contact+keep_hearing", "B22"],
    ["rule:further_discount_daihyo", "B15"],
    ["no_aix:rule:procedure_question_reply", "B14"],
    ["guard:viewing", "B07"],
  ];
  for (const [ds, id] of cases) assert.equal(ledgerOfDs(ds)?.id, id, ds);
  assert.equal(ledgerOfDs("llm"), null);
  assert.equal(ledgerOfDs("no_aix:llm"), null);
});
t("exit 名が台帳の行に当たる", () => {
  assert.equal(ledgerOfExit("final_check_revision")?.id, "F01");
  assert.equal(ledgerOfExit("enforceOpening")?.id, "X01");
  assert.equal(ledgerOfExit("知らない出口"), null);
});
t("実送信で判定: 消した文をスタッフが送っていた＝外れ・送っていない＝正しい", () => {
  const sent = "お送り頂きましたお部屋の募集状況確認させて頂きます！！確認出来次第、最大限割引させて頂いた初期費用の御見積書を作成しお送りさせて頂きます😌！！";
  assert.deepEqual(judgeEdit(["確認出来次第、最大限割引させて頂いた初期費用の御見積書を作成しお送りさせて頂きます"], [], sent), { right: 0, wrong: 1, unsure: 0 });
  assert.deepEqual(judgeEdit(["内覧のご希望日時をお聞かせください"], [], sent), { right: 1, wrong: 0, unsure: 0 });
  assert.deepEqual(judgeEdit([], ["お送り頂きましたお部屋の募集状況確認させて頂きます"], sent), { right: 1, wrong: 0, unsure: 0 });
});
t("下書きを元に送った番だけ判定する", () => {
  assert.equal(draftBased("お部屋の募集状況確認させて頂きます！！", "お部屋の募集状況確認させて頂きます😊！！"), true);
  assert.equal(draftBased("お部屋の募集状況確認させて頂きます！！", "明日の10時でお願いします"), false);
});
console.log(`brain-override-ledger: ${n} ok`);
