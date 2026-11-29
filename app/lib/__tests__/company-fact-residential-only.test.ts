// 実行: npx tsx app/lib/__tests__/company-fact-residential-only.test.ts
// 台帳 #881・竹内さんの決定 11/29: 店舗・事務所だけの物件は仲介しない・住まいを事業にも使う（SOHO）は探す（実物の本文・名前は入っていない文）
import assert from "node:assert/strict";
import { isCommercialUseAsk, matchCompanyFacts, buildCompanyFactsNote } from "../company-facts";

// 当てる（店舗・事務所の話で、探す・借りる・使えるかを聞いている）
for (const t of [
  "難波でバーとかスナックの箱探して欲しいです", // ad97cd40 11-27
  "近いうちに引越し、またはサロンを開く為に物件を探してます。 相談させて頂きたいです。", // 2479762a 11-26
  "⑧その他こだわり条件（ペット・保証人・駐車場等） 独立洗面台 お店おkかどうか", // 2479762a 11-27
  "事務所用の物件も紹介できますか？",
  "飲食店の居抜き物件を借りたいです",
]) assert.ok(isCommercialUseAsk(t), `当てる: ${t.slice(0, 20)}`);
// 外す（監査 6/1〜で読んだ実物）
for (const t of [
  "おはようございます！ この後12:00頃に事務所に伺わせていただきます！", // 8590144d 弊社の事務所へ来る
  "事務所は、場所どこでしょう？", // 95019eb8
  "至急調べてください。テナントファーストって何系の保証会社なんでしょうか", // ac34b364 保証会社
  "すみません💦 予算オーバーです(ぴえん)", // カタカナの中のバー
  "今マイナンバーカード紛失して再発行中でして", // マイナンバー
  "風俗で働いているのですが、職場の住所とかはお店のことを書いたらいいですか？", // 勤め先のお店
  "[画像] 【物件の画面（ポータル）】 ペット可・事務所使用可の難波駅まで徒歩圏内新築1LDK", // 画像の書き起こし
  "ウルバーノイリス 7F",
]) assert.equal(isCommercialUseAsk(t), false, `外す: ${t.slice(0, 20)}`);

// 段階で読む: enabledStaged に名前が無ければ渡さない（既定 off＝今と同じ）
const ask = "難波でバーとかスナックの箱探して欲しいです";
assert.equal(matchCompanyFacts(ask).some((f) => f.id === "residential_only"), false, "名前を渡さない所（最終チェック等）には出ない");
assert.equal(matchCompanyFacts(ask, { enabledStaged: new Set() }).some((f) => f.id === "residential_only"), false);
const on = new Set(["COMPANY_FACT_RESIDENTIAL_ONLY"]);
assert.ok(matchCompanyFacts(ask, { enabledStaged: on }).some((f) => f.id === "residential_only"));
const note = buildCompanyFactsNote(ask, { enabledStaged: on });
assert.ok(note.includes("住居用のお部屋のみ") && note.includes("SOHO"), "事実に住居用のみと SOHO は探せるの両方が入る");
assert.equal(buildCompanyFactsNote("事務所は、場所どこでしょう？", { enabledStaged: on }).includes("住居用のお部屋のみ"), false);
console.log("company-fact-residential-only: PASS");
