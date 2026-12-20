// npx tsx app/lib/__tests__/sent-scope-equipment-question.test.ts
// 2026-12-08 作業員L2: 送った物件の中の設備の有無を聞かれた番（判断の入口の網・厳しめ）
import assert from "node:assert/strict";
import { sentScopeEquipmentQuestion, sentScopeEquipmentMaterial } from "../sent-scope-equipment-question";
import { normalizeBrainCheckPattern } from "../brain-check-pattern";

let n = 0;
const t = (name: string, f: () => void) => { f(); n++; console.log("ok", name); };
const hit = (s: string, sent = 7) => sentScopeEquipmentQuestion(s, { sentCount: sent });

t("実物（3bc32fb5・18:40）", () => assert.equal(hit("ピックアップされてるとこから温水洗浄便座付きの部屋ありますか？")?.equipment, "温水洗浄便座"));
t("送ってもらった中で", () => assert.equal(hit("送ってもらった中で独立洗面台ある部屋どれですか")?.equipment, "独立洗面台"));
t("この中で", () => assert.equal(hit("この中で宅配ボックスついてるとこありますか？")?.equipment, "宅配ボックス"));
t("頂いた物件", () => assert.equal(hit("頂いた物件で浴室乾燥機付いてるのはありますか？")?.equipment, "浴室乾燥機"));
t("送った物件が無い会話は当てない", () => assert.equal(hit("ピックアップされてるとこから温水洗浄便座付きの部屋ありますか？", 0), null));
t("範囲の語が無い（条件の追加）は当てない", () => assert.equal(hit("温水洗浄便座付きの部屋がいいです"), null));
t("範囲の語が無い問いも当てない（新しく探す番かもしれない）", () => assert.equal(hit("温水洗浄便座付きの部屋ありますか？"), null));
t("探し直しの頼みは当てない", () => assert.equal(hit("送ってもらった中に無ければ、温水洗浄便座付きで新たに探してほしいです"), null));
t("問いの形でない（お礼）は当てない", () => assert.equal(hit("送って頂いた物件拝見しました、ありがとうございます"), null));
t("設備の語が無い問いは当てない（空き・費用は別の AIX）", () => assert.equal(hit("送ってもらった中で一番安いのはどれですか？"), null));
const REAL = "ピックアップされてるとこから温水洗浄便座付きの部屋ありますか？";
t("off（既定）は材料も印も空", () => assert.deepEqual(sentScopeEquipmentMaterial(REAL, 7, {}), { line: "", marks: {} }));
t("on で当たる番は1行と印", () => {
  const m = sentScopeEquipmentMaterial(REAL, 7, { SENT_SCOPE_EQUIPMENT_AIX: "on" });
  assert.ok(m.line.includes("check_pattern=sent_equipment") && m.line.includes("温水洗浄便座") && m.line.includes("新たに探す"));
  assert.deepEqual(m.marks, { sent_scope_equipment: 1 });
});
t("on でも当たらない番は空", () => assert.deepEqual(sentScopeEquipmentMaterial("温水洗浄便座付きの部屋がいいです", 7, { SENT_SCOPE_EQUIPMENT_AIX: "on" }), { line: "", marks: {} }));
t("ブレインの値 sent_equipment は off の時は読まない", () => { delete process.env.SENT_SCOPE_EQUIPMENT_AIX; assert.equal(normalizeBrainCheckPattern("sent_equipment"), null); });
t("ブレインの値 sent_equipment は on の時だけ読む", () => { process.env.SENT_SCOPE_EQUIPMENT_AIX = "on"; try { assert.equal(normalizeBrainCheckPattern("sent_equipment"), "sent_equipment"); } finally { delete process.env.SENT_SCOPE_EQUIPMENT_AIX; } });
// 2026-12-15 作業員W2（竹内さんの答え 12/15・KB 2d752774）: 資料で分かる部屋も返信で答えない
t("on の1行: 資料で分かる部屋も返信で答えない（2d752774）", () => { const l = sentScopeEquipmentMaterial("ピックアップされてるとこから温水洗浄便座付きの部屋ありますか？", 7, { SENT_SCOPE_EQUIPMENT_AIX: "on" }).line; assert.ok(l.includes("資料で設備が分かる部屋があっても返信では答えない")); assert.ok(l.includes("AIX【物件について】")); });
console.log(`sent-scope-equipment-question: ok ${n}`);
