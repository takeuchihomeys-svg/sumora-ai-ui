// npx tsx app/lib/__tests__/customer-from-answer.test.ts
// 2026-12-10 作業員F（統括役の頼み 1「条件の行が作られない穴」）。実物は本番 effba46a の最初の通（見出しの無い条件の答え・webhook の isFormatMessage に当たらず行が作られなかった）
import assert from "node:assert/strict";
import { readConditionAnswer, conditionAnswerFields } from "../condition-answer-read";
import { answerFieldsFromRecent, autoCustomerFromAnswerOn } from "../customer-from-answer";

const EFFBA = "すぐにでも\n4〜8\nワンケー\n特に 桜川 大国 南船場 島之内 本町\n5\n20安ければ安いほど助かる\nトイレ風呂別 2階以上";

// 1. 実物は読める（1K・家賃4〜8万・徒歩5分・初期費用20万・2階以上・エリア）
{
  const a = readConditionAnswer(EFFBA);
  assert.ok(a, "effba46a は条件の答えとして読める");
  const f = conditionAnswerFields(a!);
  assert.equal(f.floor_plan, "1K");
  assert.equal(f.rent_min, 40000);
  assert.equal(f.rent_max, 80000);
  assert.equal(f.walk_minutes, 5);
  assert.equal(f.initial_cost_limit, 200000);
  assert.equal(f.floor_min, 2);
  assert.equal(f.move_in_time, "すぐにでも");
  assert.match(String(f.desired_area), /桜川/);
  assert.match(String(f.desired_area), /本町/);
  assert.match(String(f.other_requests), /トイレ風呂別/);
}

// 2. 物件の紹介文（物件名・所在地・URL）は読まない
{
  const listing = "物件名 〇〇マンション\n所在地 大阪市西区\n1K\n家賃 6.5万\n管理費 5000円\n徒歩5分\nhttps://example.com/x";
  assert.equal(readConditionAnswer(listing), null);
}

// 3. 番号付きの書式（①② や 1. 2.）は webhook の書式の読みの持ち分なので読まない
{
  assert.equal(readConditionAnswer("①すぐ\n②1K\n③8万\n④本町\n⑤5分"), null);
  assert.equal(readConditionAnswer("1. すぐ\n2. 1K\n3. 8万\n4. 本町\n5. 5分"), null);
}

// 4. 短い会話・間取りの無い文は読まない
{
  assert.equal(readConditionAnswer("ありがとうございます"), null);
  assert.equal(readConditionAnswer("了解です\n明日は大丈夫です\nよろしくお願いします\n本町"), null);
  assert.equal(readConditionAnswer(null), null);
}

// 5. 今の番の通（新しい順）から読める最初の1通・6時間より古い通は見ない
{
  const now = Date.parse("2026-12-10T01:30:00Z");
  const msgs = [
    { text: "よろしくお願いします", created_at: "2026-12-10T01:28:00Z" },
    { text: EFFBA, created_at: "2026-12-10T01:26:00Z" },
  ];
  const f = answerFieldsFromRecent(msgs, now);
  assert.ok(f);
  assert.equal(f!.floor_plan, "1K");
  const old = [{ text: EFFBA, created_at: "2026-12-09T12:00:00Z" }];
  assert.equal(answerFieldsFromRecent(old, now), null);
  assert.equal(answerFieldsFromRecent([], now), null);
}

// 6. 既定は off
{
  assert.equal(autoCustomerFromAnswerOn({}), false);
  assert.equal(autoCustomerFromAnswerOn({ AUTO_CUSTOMER_FROM_ANSWER: "on" }), true);
}

console.log("customer-from-answer: ok");
