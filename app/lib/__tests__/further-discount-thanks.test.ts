// 2026-12-10 作業員C: 割引へのお礼を代表確認の依頼と読まない（further-discount.ts discountThanksOnly・FURTHER_DISCOUNT_THANKS_SKIP）の試験。実物の文
// 実行: npx tsx app/lib/__tests__/further-discount-thanks.test.ts
import { discountThanksOnly, customerAsksFurtherDiscount, furtherDiscountThanksSkipOn } from "../further-discount";
let pass = 0, fail = 0;
const eq = (n: string, g: unknown, w: unknown) => { if (JSON.stringify(g) === JSON.stringify(w)) pass++; else { fail++; console.log(`✕ ${n} got ${JSON.stringify(g)} want ${JSON.stringify(w)}`); } };
// 3d2b1f6a 11/12（人は物件の AIX）・12/09（人は申込）
const t1 = "お値引きのご対応ありがとうございます！\n\n引き続きよろしくお願いいたします🙇‍♂️";
const t2 = "お値引きありがとうございます🙇‍♂️\n\nエステムコート難波Ⅱアレグリアの入居申し込みお願いできますでしょうか。";
eq("thanks1", discountThanksOnly(t1), true);
eq("thanks2", discountThanksOnly(t2), true);
// 本物の依頼は外さない（37677382 の実物・77b29095 型）
const asks = ["もぉ少し安くなりませんか？", "大物の物件ってもぉ少し初期費用安くなりませんか？？\n\nもしくは同じ場所付近で、似たような他の物件とか。", "割引してほしいのこの物件です", "お値引きありがとうございます！もう少し安くなりませんか？", "こちらはこれ以上安くなるのは厳しいですか？"];
for (const a of asks) eq(`ask kept: ${a.slice(0, 12)}`, discountThanksOnly(a), false);
// スイッチ: off は今まで通り（お礼も当たる）・on でお礼だけは外す
const prev = process.env.FURTHER_DISCOUNT_THANKS_SKIP;
delete process.env.FURTHER_DISCOUNT_THANKS_SKIP;
eq("off default", furtherDiscountThanksSkipOn({}), false);
eq("off thanks still hits", customerAsksFurtherDiscount(t2), true);
process.env.FURTHER_DISCOUNT_THANKS_SKIP = "on";
eq("on thanks skipped", customerAsksFurtherDiscount(t2), false);
eq("on thanks1 skipped", customerAsksFurtherDiscount(t1), false);
eq("on real ask kept", customerAsksFurtherDiscount("お値引きありがとうございます！もう少し安くなりませんか？"), true);
eq("on 37677382 kept", customerAsksFurtherDiscount("もぉ少し安くなりませんか？"), true);
if (prev === undefined) delete process.env.FURTHER_DISCOUNT_THANKS_SKIP; else process.env.FURTHER_DISCOUNT_THANKS_SKIP = prev;
console.log(`further-discount-thanks: ${pass} PASS / ${fail} FAIL`);
if (fail) process.exit(1);
