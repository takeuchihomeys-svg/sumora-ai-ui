// npx tsx app/lib/__tests__/tiers-turn-age-size.test.ts
// フォームより後の発言で足した築年数・数の無い広さを、条件の段の1行に添える（CONDITION_TIERS_TURN_AGE_SIZE・q566・q567）
import assert from "node:assert/strict";
import { turnAgeSizeOf, turnAgeSizeLine } from "../tiers-turn-age-size";
import { buildConditionTiers, conditionTiersLine } from "../condition-tiers";
import { withTurnAgeSize, tiersTurnAgeSizeOn } from "../condition-tiers-server";

let n = 0;
const t = (name: string, fn: () => void) => { fn(); n++; console.log("  ✓", name); };

// 実物の発言（試験の問題 q566・q567 のお客様の番・個人の値なし）
const Q566 = "こちらに変更御願いします。\n築浅5年以内。";
const Q567 = "お願いします🙇‍♀️\n子供が3人いるので少し広めがいいです！";

t("q566: 築浅5年以内＝築5年以内（数のある築浅は書いた数・10年にしない）", () => {
  const r = turnAgeSizeOf([Q566]);
  assert.deepEqual(r.age.map((a) => a.years), [5]); assert.equal(r.size.length, 0);
  assert.match(turnAgeSizeLine([Q566]), /築5年以内「/);
});
t("q567: 少し広め＝数なしの広さ（㎡・帖に決めつけない）", () => {
  const r = turnAgeSizeOf([Q567]);
  assert.equal(r.age.length, 0); assert.equal(r.size.length, 1); assert.match(r.size[0], /広め/);
  assert.match(turnAgeSizeLine([Q567]), /広さ「.*広め.*」（数なし＝㎡・帖に決めつけず、人数や広さを確かめる）/);
});
t("数の無い築浅＝築10年以内（竹内さんの決め 12/09）・新築は印", () => {
  assert.deepEqual(turnAgeSizeOf(["築浅の物件がいいです"]).age.map((a) => a.years), [10]);
  assert.equal(turnAgeSizeOf(["新築がいいです"]).age[0]?.newBuild, true);
});
t("拾わない: 部屋の一部の広さ・こだわらない・物件の話の築年数・数のある広さ・画像の書き起こし", () => {
  assert.equal(turnAgeSizeLine(["キッチン広めがいいです"]), "");
  assert.equal(turnAgeSizeLine(["広さはこだわらないです"]), "");
  assert.equal(turnAgeSizeLine(["築20年の物件ですね"]), "");
  assert.equal(turnAgeSizeLine(["8帖以上の広めがいいです"]), "");
  assert.equal(turnAgeSizeLine(["[画像] 【物件の資料】 築浅 広めの1LDK"]), "");
  assert.equal(turnAgeSizeLine(["築浅でなくても大丈夫です"]), "");
});
t("新しい3通だけ見る（古い発言の条件を今の条件にしない）", () => {
  assert.equal(turnAgeSizeLine(["はい", "お願いします", "ありがとうございます", "築浅5年以内"]), "");
});
t("off（既定）は段をそのまま返す・on は1行に添える・検索の値（parts・tiers）は変えない", () => {
  assert.equal(tiersTurnAgeSizeOn({}), false);
  const base = buildConditionTiers({ form: { floor_plan: "2LDK以上", rent: "6万円〜9万円", area: "十三", building_age: "綺麗てあればOK" }, env: {} });
  assert.ok(base);
  assert.equal(withTurnAgeSize(base, [Q566], {}), base);
  const on = withTurnAgeSize(base, [Q566], { CONDITION_TIERS_TURN_AGE_SIZE: "on" })!;
  assert.deepEqual(on.parts, base!.parts); assert.deepEqual(on.tiers, base!.tiers);
  assert.match(conditionTiersLine(on), /｜フォームより後の発言で足した条件（検索の値にはまだ入っていない）: 築5年以内/);
  assert.equal(conditionTiersLine(base), conditionTiersLine({ ...base!, turn_line: undefined }), "turn_line が無ければ今までと同じ1行");
  assert.equal(withTurnAgeSize(base, ["よろしくお願いします"], { CONDITION_TIERS_TURN_AGE_SIZE: "on" }), base, "拾う物が無ければそのまま");
  assert.equal(withTurnAgeSize(null, [Q566], { CONDITION_TIERS_TURN_AGE_SIZE: "on" }), null);
});
console.log(`tiers-turn-age-size ok ${n}`);
