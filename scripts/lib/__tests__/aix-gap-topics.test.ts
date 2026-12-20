// npx tsx scripts/lib/__tests__/aix-gap-topics.test.ts
// 2026-12-08 作業員L2: 合う AIX が無い場面の読み（型 A／B・話題・束ね・提案の線・伏せ方）
import assert from "node:assert/strict";
import { readGapTurn, gapTopicOf, bucketGaps, proposableBuckets, suggestionRowOf, maskGapExample, type GapTurn } from "../aix-gap-topics";

let n = 0;
const t = (name: string, f: () => void) => { f(); n++; console.log("ok", name); };
const turn = (o: Partial<GapTurn>): GapTurn => ({ id: 1, conversationId: "aaaaaaaa-0000", at: "2026-12-01T10:00:00Z", staffTexts: [], staffAixCount: 0, draft: null, ...o });

t("手打ちの確かめた事実は型 A", () => {
  const h = readGapTurn(turn({ staffTexts: ["管理会社に確認しましたところ、上の階の方の足音は特に苦情は出ていないとの事でした！！"] }));
  assert.equal(h?.kind, "A"); assert.equal(h?.topic?.key, "noise");
});
t("下書きが約束だった番は型 B", () => {
  const h = readGapTurn(turn({ staffTexts: ["管理会社に確認しましたところ、日当たりは良好とのことでした！！"], draft: "日当たりにつきまして確認させて頂きます！！" }));
  assert.equal(h?.kind, "B"); assert.equal(h?.topic?.key, "sunlight");
});
t("AIX を押した番は数えない", () => assert.equal(readGapTurn(turn({ staffTexts: ["管理会社に確認しましたところ…"], staffAixCount: 1 })), null));
t("約束だけの手打ちは数えない（事実ではない）", () => assert.equal(readGapTurn(turn({ staffTexts: ["管理会社に確認させて頂きます！！"] })), null));
t("覆われる話題は AIX あり", () => assert.equal(gapTopicOf("確認取れましたところ募集終了となっておりました")?.coveredBy, "availability"));
t("設備は今の AIX で覆われる", () => assert.equal(gapTopicOf("管理会社に確認したところエアコンは2台です")?.coveredBy, "mgmt_equipment"));

const many = [1, 2, 3].map((i) => readGapTurn(turn({ id: i, conversationId: i === 3 ? "bbbbbbbb-1" : "aaaaaaaa-1", staffTexts: ["管理会社に確認しましたところ鍵交換は入居前に行うとの事です"] }))!);
t("束ね: 話題・数・会話の数", () => { const b = bucketGaps(many)[0]; assert.equal(b.topicKey, "key_exchange"); assert.equal(b.a, 3); assert.equal(b.conversations, 2); });
t("提案は覆われない話題で3番・2会話以上だけ", () => {
  assert.equal(proposableBuckets(bucketGaps(many)).length, 1);
  assert.equal(proposableBuckets(bucketGaps(many.slice(0, 2))).length, 0);
  assert.equal(proposableBuckets(bucketGaps(many.map((h) => ({ ...h, turn: { ...h.turn, conversationId: "same" } })))).length, 0);
});
t("提案の行は new_picker・例は伏せて60字以内", () => {
  const r = suggestionRowOf(bucketGaps(many)[0], 30);
  assert.equal(r.suggestion_type, "new_picker"); assert.equal(r.status, "pending");
  assert.ok(String(r.suggested_title).length <= 60);
});
t("伏せ方: 物件名・号室・お名前", () => {
  const m = maskGapExample("【スモラ本町】302号室の件、たろうさん管理会社に確認しましたところ");
  assert.ok(!m.includes("スモラ本町") && !m.includes("302") && !m.includes("たろう"));
});

// 2026-12-08 実物（30日の手打ち）: 事実の文で話題を決める
t("床材の色味の確かめは内覧でなく内装の色", () => assert.equal(readGapTurn(turn({ staffTexts: ["こちら室内イメージとなります!! 管理会社に床材の色味など確認させていただきましたが、床材などの色味の正確な資料が無く色味に関しては内覧時にご確認ください。とのご返答でした!!"] }))?.topic?.key, "interior_color"));
t("掲載されていない＝募集状況", () => assert.equal(readGapTurn(turn({ staffTexts: ["シティエール東梅田確認させていただきましたが現在募集サイトに掲載されていないお部屋となります!!"] }))?.topic?.key, "vacancy"));
console.log(`aix-gap-topics: ok ${n}`);
