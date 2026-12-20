// 2026-12-12 作業員R3: ブレインの【関連ナレッジ】から網に当たる行を外す（RAG_KNOWLEDGE_SKIP_SCREENING・既定 off）
import assert from "node:assert/strict";
import { dropScreeningKnowledge, knowledgeLineForNet, customerRaisedScreening, ragKnowledgeSkipScreeningOn } from "../rag-knowledge-screening";
import { screeningSensitiveSignal } from "../screening-sensitive";

let n = 0;
const ok = (c: boolean, m: string) => { assert.ok(c, m); n++; };
// q175 で当たった型（題の頭は試験の出力の line のまま・中身は伏せた作り物）
const bankrupt = { id: "a", title: "自己破産告白への具体策返し", content: "【TPO場面】見積送付後、お申込直前に審査の不安を言われた時は独立系の保証会社で進める", category: "pattern", conversation_state: "不安対応" };
const plain = { id: "b", title: "内覧の日程の受け方", content: "候補日を2つ出して選んで頂く", category: "pattern", conversation_state: null };
const plain2 = { id: "c", title: "初期費用の聞かれ方", content: "総額を先に見せる", category: "knowledge", conversation_state: "費用説明" };
const rows = [bankrupt, plain, plain2];

ok(screeningSensitiveSignal(knowledgeLineForNet(bankrupt)) !== null, "型の行は網に当たる（今の止まり）");
ok(knowledgeLineForNet(bankrupt).startsWith("- [pattern/不安対応] 自己破産告白への具体策返し: "), "brain-core と同じ形の1行");
// off は何もしない
ok(dropScreeningKnowledge(rows, ["駅近で8万円以内"], false).length === 3, "off はそのまま");
// on・お客様が審査の事情を書いていない → 当たる行だけ外れる（並びは保つ）
const on = dropScreeningKnowledge(rows, ["駅近で8万円以内", "内覧できますか？"], true);
ok(on.length === 2 && on[0].id === "b" && on[1].id === "c", "当たる行だけ外れる");
// on・お客様が書いている → 外さない
ok(customerRaisedScreening(["実はカードの滞納があって"]), "お客様の滞納は当たる");
ok(dropScreeningKnowledge(rows, ["駅近で", "実は自己破産していて審査が不安です"], true).length === 3, "お客様が書いた会話は外さない");
// 網の語でなくても「審査が不安」「保証人がいない」等を書いた会話は外さない（30日の当てで悪くなる恐れの5番を0にした線）
ok(dropScreeningKnowledge(rows, ["審査通るか不安です"], true).length === 3, "審査の不安の語でも外さない");
ok(dropScreeningKnowledge(rows, ["保証会社はどこですか"], true).length === 3, "保証会社の話でも外さない");
// null の文・空でも落ちない
ok(dropScreeningKnowledge(rows, [null, undefined, ""], true).length === 2, "null の文は書いていない扱い");
ok(dropScreeningKnowledge([], ["x"], true).length === 0, "空");
// 当たらない行だけなら on でも同じ
ok(dropScreeningKnowledge([plain, plain2], ["x"], true).length === 2, "当たらない行は残る");
// スイッチは既定 off
ok(ragKnowledgeSkipScreeningOn({}) === false && ragKnowledgeSkipScreeningOn({ RAG_KNOWLEDGE_SKIP_SCREENING: "on" }) === true, "既定 off");
console.log(`rag-knowledge-screening ok ${n}`);
