// 2026-11-30 作業員L（#878 ② の照らしで見つけた台帳の側の取りこぼし・どちらも既定 off）
//   REACTION_PASS_WIDE: 見送りの「指し示し＋件数」「好みでない言い方」／LEDGER_ESTIMATE_DECL_WIDE: 見積の約束の続ける形
//   全件の監査（9/1〜）: 見送り お客様の通 6,751 のうち変わったのは2通（どちらも本当の見送り・誤って止まったになる通は0）／見積 727通のうち1通（本当の約束）
// 実行: npx tsx app/lib/__tests__/pass-wide-estimate-decl.test.ts
import assert from "node:assert/strict";
import { detectPropertyPass, reactionPassWideOn } from "../reply-context";
import { classifyStaffTextFacts, ledgerEstimateDeclWideOn } from "../action-ledger";

// 既定 off
assert.equal(reactionPassWideOn({}), false);
assert.equal(ledgerEstimateDeclWideOn({}), false);

// 見送り: on だけで当たる
const staff = "🌟セレニテ阿波座ミラク 0403号室 お送りさせていただきました";
assert.equal(detectPropertyPass("こちらの2件はパスします。", { wide: false }), null);
assert.equal(detectPropertyPass("こちらの2件はパスします。", { wide: true })?.basis, "demonstrative");
assert.equal(detectPropertyPass("少しセレニテはあまり好きじゃありませんでして", { wide: false, recentStaffText: staff }), null);
assert.equal(detectPropertyPass("少しセレニテはあまり好きじゃありませんでして", { wide: true, recentStaffText: staff })?.object, "セレニテ");
// 条件・設備・階の好み・質問は見送りにしない
for (const t of ["ロフトはあまり好きじゃありません", "1階は好きじゃないです", "セレニテは好きじゃないですか？", "家賃は微妙です"]) assert.equal(detectPropertyPass(t, { wide: true, recentStaffText: staff }), null, t);
// 今までの形は off でも同じ
assert.equal(detectPropertyPass("こちらの物件は大丈夫です", { wide: false })?.basis, "demonstrative");

// 見積の約束の続ける形
const at = "2026-11-20T12:51:00Z";
const text = "お送りいただきました物件の御見積書も併せてお送りさせていただき、明日中に現在募集に出ているご条件に合ったお部屋ピックアップしお送りさせていただきます！！";
const kinds = (on: boolean) => { process.env.LEDGER_ESTIMATE_DECL_WIDE = on ? "on" : "off"; return classifyStaffTextFacts(text, at).map((e) => `${e.kind}/${e.status}`).sort(); };
assert.deepEqual(kinds(false), ["pickup_declared/promised"]);
assert.deepEqual(kinds(true), ["estimate_declared/promised", "pickup_declared/promised"]);
// 過去形（送った）は約束にしない
process.env.LEDGER_ESTIMATE_DECL_WIDE = "on";
assert.ok(!classifyStaffTextFacts("御見積書をお送りさせていただきました！！", at).some((e) => e.kind === "estimate_declared"));
delete process.env.LEDGER_ESTIMATE_DECL_WIDE;
console.log("pass-wide-estimate-decl ok 4");
