// npx tsx app/lib/__tests__/aix-sent-equipment.test.ts
// 2026-12-08 作業員L2: AIX【物件について】→設備について（送った物件の中から設備のある物件をスタッフが選んで文を作る・LLM 0回）
import assert from "node:assert/strict";
import {
  composeSentEquipmentText, equipmentFromQuestion, normalizeEquipmentName, parseSentEquipmentItems, sentEquipmentFollowups,
  sentEquipmentInputError, sentEquipmentPickerChoices, SENT_EQUIPMENT_TEXT, type SentEquipmentItem,
} from "../aix-sent-equipment";
import { aixTextPromises } from "../action-ledger";

let n = 0;
const t = (name: string, f: () => void) => { f(); n++; console.log("ok", name); };

// 実物（会話の頭8字 3bc32fb5・12/08 18:40）
const Q = "ピックアップされてるとこから温水洗浄便座付きの部屋ありますか？";
const A = "セレッソコート西心斎橋 0402号室";
const B = "物件B 201号室";
const C = "物件C・南館 305号室";

t("問いから設備の名前を拾う（実物）", () => assert.equal(equipmentFromQuestion(Q), "温水洗浄便座"));
t("問いから: 一覧に無い設備は「〇〇付き」の〇〇", () => assert.equal(equipmentFromQuestion("この中でガス乾燥機付きのところありますか"), "ガス乾燥機"));
t("問いから: 一覧の長い方を先に（浴室乾燥機＞浴室乾燥）", () => assert.equal(equipmentFromQuestion("浴室乾燥機あるところは？"), "浴室乾燥機"));
t("問いから: 拾えなければ空", () => assert.equal(equipmentFromQuestion("ありがとうございます"), ""));
t("名前を整える（付き・の部屋・あり を落とす）", () => {
  assert.equal(normalizeEquipmentName("温水洗浄便座付きの部屋"), "温水洗浄便座");
  assert.equal(normalizeEquipmentName(" 独立洗面台あり "), "独立洗面台");
  assert.equal(normalizeEquipmentName("「宅配ボックス」"), "宅配ボックス");
});

t("あり がある: 頭＋🌟物件名＋となります（なし は書かない）", () => {
  const items: SentEquipmentItem[] = [{ name: A, answer: "has" }, { name: B, answer: "none" }];
  const s = composeSentEquipmentText({ equipment: "温水洗浄便座", items });
  assert.equal(s, `お送りさせて頂いたお部屋の中ですと、温水洗浄便座付きのお部屋は\n🌟${A}\nとなります😊！！`);
  assert.ok(!s.includes(B));
});
t("あり 2件: 1行ずつ・名前の中の「・」を崩さない", () => {
  const s = composeSentEquipmentText({ equipment: "温水洗浄便座", items: [{ name: A, answer: "has" }, { name: C, answer: "has" }] });
  assert.ok(s.includes(`🌟${A}\n🌟${C}\n`));
});
t("あり がある時だけ誘導の締め（内覧／申込）", () => {
  const v = composeSentEquipmentText({ equipment: "温水洗浄便座", items: [{ name: A, answer: "has" }], guidance: "内覧" });
  assert.ok(v.endsWith(SENT_EQUIPMENT_TEXT.closeViewing));
  const a = composeSentEquipmentText({ equipment: "温水洗浄便座", items: [{ name: A, answer: "has" }], guidance: "apply" });
  assert.ok(a.endsWith(SENT_EQUIPMENT_TEXT.closeApply));
});
t("① 資料に無い の物件は文に入れない（あり がある時）", () => {
  const s = composeSentEquipmentText({ equipment: "温水洗浄便座", items: [{ name: A, answer: "has" }, { name: C, answer: "unknown" }] });
  assert.ok(!s.includes(C));
  assert.deepEqual(sentEquipmentFollowups([{ name: A, answer: "has" }, { name: C, answer: "unknown" }, { name: C, answer: "unknown" }]), [C]);
});
t("② 全部なし: ございませんでした＋探し直してお送りする約束（締めは付けない）", () => {
  const s = composeSentEquipmentText({ equipment: "温水洗浄便座", items: [{ name: A, answer: "none" }, { name: B, answer: "none" }], guidance: "内覧" });
  assert.ok(s.startsWith("お送りさせて頂いたお部屋の中ですと、温水洗浄便座付きのお部屋はございませんでした"));
  assert.ok(s.includes("改めてお探しして、ピックアップでき次第お送りさせて頂きます"));
  assert.ok(!s.includes(SENT_EQUIPMENT_TEXT.closeViewing));
});
t("② 全部なしの文は行動台帳で探す約束（pickup_declared）として読まれる（AIX の本文の約束＝今ある探す約束の流れに乗る）", () => {
  const s = composeSentEquipmentText({ equipment: "温水洗浄便座", items: [{ name: A, answer: "none" }] });
  const ps = aixTextPromises("property_check_result", s, "2026-12-08T10:00:00Z");
  assert.ok(ps.some((e) => e.kind === "pickup_declared" && e.status === "promised"), `台帳: ${JSON.stringify(ps)}`);
});
t("あり の文は探す約束を作らない（台帳に余計な約束を足さない）", () => {
  const s = composeSentEquipmentText({ equipment: "温水洗浄便座", items: [{ name: A, answer: "has" }], guidance: "内覧" });
  assert.deepEqual(aixTextPromises("property_check_result", s, "2026-12-08T10:00:00Z").map((e) => e.kind), []);
});
t("送る前の確かめ: 設備の名前・物件・全部 資料に無い・なしと資料に無いだけ", () => {
  assert.match(sentEquipmentInputError({ equipment: "", items: [{ name: A, answer: "has" }] }) ?? "", /設備の名前/);
  assert.match(sentEquipmentInputError({ equipment: "温水洗浄便座", items: [] }) ?? "", /1件以上/);
  assert.match(sentEquipmentInputError({ equipment: "温水洗浄便座", items: [{ name: A, answer: "unknown" }] }) ?? "", /全部「資料に無い」/);
  assert.match(sentEquipmentInputError({ equipment: "温水洗浄便座", items: [{ name: A, answer: "none" }, { name: B, answer: "unknown" }] }) ?? "", /言い切れません/);
  assert.equal(sentEquipmentInputError({ equipment: "温水洗浄便座", items: [{ name: A, answer: "has" }, { name: B, answer: "unknown" }] }), null);
});
t("記録の形（picker_choices）", () => {
  assert.deepEqual(sentEquipmentPickerChoices({ equipment: "温水洗浄便座付き", items: [{ name: A, answer: "has" }, { name: B, answer: "none" }, { name: C, answer: "unknown" }] }),
    { equipment_name: "温水洗浄便座", equipment_has: [A], equipment_none: [B], equipment_unknown: [C] });
});
t("サーバーで items を読む（壊れた値は捨てる）", () => {
  assert.deepEqual(parseSentEquipmentItems(JSON.stringify([{ name: A, answer: "has" }, { name: "", answer: "has" }, { name: B, answer: "maybe" }, 3])), [{ name: A, answer: "has" }]);
  assert.deepEqual(parseSentEquipmentItems("{壊れ"), []);
  assert.deepEqual(parseSentEquipmentItems(null), []);
});
console.log(`aix-sent-equipment: ok ${n}`);
