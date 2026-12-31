// npx tsx scripts/lib/__tests__/writer-field-metrics.test.ts
// 2026-11-23 作業員L（台帳 #466）: 欄ごとの下書きに入ったかの見方（本番の値と下書きをそのまま・名前は伏せた）と数の名前
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { inDraftOf, skipReason, tokensFor, metricRowsOf, focusOfSub, NEAR_SKIP, FOCUS_SUB_AIX_SKIP } from "../writer-field-metrics";

// focus: 方向の種類で見る
assert.equal(inDraftOf("focus", "relation＝短い了承。受けて関係を続ける番", "はい！！ 何卒よろしくお願い致します！！"), true);
assert.equal(inDraftOf("focus", "promise_make＝初回の条件の提示は、探して送る約束が竹内さんの形", "ご希望のお部屋をピックアップしてお送りさせて頂きます！！"), true);
assert.equal(inDraftOf("focus", "promise_make＝初回の条件の提示は、探して送る約束が竹内さんの形", "かしこまりました！！"), false);
assert.equal(inDraftOf("focus", "appeal＝推す", "何でも"), null);
// our_side: 「なし」は数えない・時間の語は探さない・引用の中身で見る
assert.equal(skipReason("our_side", "・開いている約束: なし"), "値なし");
assert.ok(!tokensFor("our_side", "・開いている約束: 他の約束「お送り頂き次第、プレミアフェニックス501号室お申込みし審査かけさせて頂きます！」（23時間前・結果はまだ送っていない）").includes("23時"));
assert.equal(inDraftOf("our_side", "・開いている約束: 他の約束「1DKも含めさせて頂き、阪急京都線付近・家賃管理費込み5〜6万円」（0分前）", "かしこまりました！！ 1DKも含めさせて頂き、阪急京都線付近・家賃管理費込み5〜6万円"), true);
// asks: 挨拶だけは要件にしない・英数字の語で見る
assert.equal(inDraftOf("asks", "かしこまりました", "はい！！"), null);
assert.equal(inDraftOf("asks", "申し訳ございませんが、宜しくお願い致します。", "全然大丈夫です！！"), null);
assert.equal(inDraftOf("asks", "1DKでも探していただけますでしょうか", "かしこまりました！！ 1DKも含めさせて頂き"), true);
// 数の名前
const rows = metricRowsOf({ fields: [{ key: "focus", val: 7, writerOk: 7, inDraftN: 4, inDraft: 3 }, { key: "near", val: 0, writerOk: 0, inDraftN: 0, inDraft: 0 }], brief: { open: { n: 10, used: 7 } }, hours: 24 });
assert.deepEqual(rows.map((r) => `${r.metric}=${r.value}/${r.n}`), ["writer_link:field:focus:delivered=100/7", "writer_link:field:focus:in_draft=75/4", "writer_link:brief:open:in_draft=70/10"]);
console.log("writer-field-metrics: ok");
// 2026-11-23 追記: 挨拶の言い回しだけの要件・約束の種類の言い直し
assert.equal(inDraftOf("asks", "引き続き宜しくお願いします", "かしこまりました！！"), null);
assert.equal(inDraftOf("asks", "こちらこそありがとうございました。引き続きよろしくお願いしま", "はい😊！！"), null);
assert.equal(inDraftOf("our_side", "・開いている約束: 確認の約束「管理会社本日お休みでしたので翌営業日に空き状況確認させていただきます！」（5時間前・結果はまだ送っていない）", "はい！！ 確認出来次第ご連絡させて頂きますので、何卒よろしくお願い致します！！"), true);
assert.equal(inDraftOf("our_side", "・開いている約束: 探すの約束「本日中に物件お送りさせて頂きます😊！」（6分前・結果はまだ送っていない）", "物件ピックアップ出来次第お送りさせて頂きます！！"), true);
assert.equal(inDraftOf("our_side", "・開いている約束: 見積の約束「御見積書も併せてお送りさせていただき」（21時間前）", "ピックアップ出来次第お送りさせて頂きます！！"), false);
console.log("writer-field-metrics-2: ok");
// 2026-12-31 統括役（#907 の続き）: focus_sub は正本の札で下書きを読む・near は数えない（値の形は本番の96時間の物のまま・文は作り例）
assert.equal(focusOfSub("check_estimate"), "promise_make");
assert.equal(focusOfSub(" fulfill_now "), "promise_keep");
assert.equal(focusOfSub("fact"), "answer");
assert.equal(focusOfSub("budget"), null);
// 英語の符号の語は下書きに出ない＝前の見方（語の一致）では check_estimate の下書きでも外れだった
assert.equal(inDraftOf("focus_sub", "check_estimate", "管理会社に確認させて頂き、御見積書を作成しお送りさせて頂きます！！"), true);
assert.equal(inDraftOf("focus_sub", "check_estimate", "管理会社に確認させて頂きます！！"), false); // 確認だけ＝check（見積が抜けた）
assert.equal(inDraftOf("focus_sub", "check", "管理会社に確認させて頂きます！！"), true);
assert.equal(inDraftOf("focus_sub", "search", "ご希望のお部屋をピックアップしてお送りさせて頂きます！！"), true);
assert.equal(inDraftOf("focus_sub", "search", "かしこまりました！！"), false);
assert.equal(inDraftOf("focus_sub", "fact", "こちらのお部屋はペット可でございます！！"), true);
assert.equal(inDraftOf("focus_sub", "fact", "ご予算はいかがでしょうか？"), false); // 聞き返し＝ask_back
assert.equal(inDraftOf("focus_sub", "screening", "審査のご不安につきましては保証会社にて対応可能でございます！！"), true);
assert.equal(inDraftOf("focus_sub", "fulfill_now", "何でも"), null);
assert.equal(skipReason("focus_sub", "report"), FOCUS_SUB_AIX_SKIP);
assert.equal(inDraftOf("focus_sub", "budget", "何でも"), null);
// near: 指示の1行は語が全部下書きにあっても数えない（届いたかは delivered で見る）
const nearLine = "近い竹内さんの番 5件のうち 3件（60%）で、竹内さんの最初の一手は 返信";
assert.equal(inDraftOf("near", nearLine, nearLine), null);
assert.equal(skipReason("near", nearLine), NEAR_SKIP);
// 数えない欄は in_draft の行が出ない（見せかけの0 を出さない）・delivered は今まで通り
const rows3 = metricRowsOf({ fields: [{ key: "near", val: 5, writerOk: 4, inDraftN: 0, inDraft: 0 }], brief: {}, hours: 72 });
assert.deepEqual(rows3.map((r) => `${r.metric}=${r.value}/${r.n}`), ["writer_link:field:near:delivered=80/5"]);
// 正本を読む（同じ札を数え方の側に写さない）
const src = readFileSync(join(__dirname, "..", "writer-field-metrics.ts"), "utf8");
assert.ok(/focusSubOfTakeuchiText\(/.test(src) && /from "\.\.\/\.\.\/app\/lib\/conductor-focus"/.test(src), "focus_sub の見方は正本 conductor-focus の札を読む");
assert.ok(!/ピックアップ\[\^。！!\]/.test(src), "下の種類の札を数え方の側に写さない");
console.log("writer-field-metrics-3: ok");
