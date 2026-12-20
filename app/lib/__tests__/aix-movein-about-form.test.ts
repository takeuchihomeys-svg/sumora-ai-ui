// npx tsx app/lib/__tests__/aix-movein-about-form.test.ts
// 2026-12-11 16:20 竹内さん（KB【決定】P1 b2bcbbe4）: AIX【物件について→入居日について】の文の型。手本＝実送信 12/11（名前は伏せた）
import assert from "node:assert/strict";
import { aboutMoveInTakeuchiTemplate, moveInWishOf, moveInWishFit, MOVEIN_ABOUT_APPLY_LINE, aixMoveInAboutOn } from "../aix-movein-about";

let n = 0;
const t = (name: string, f: () => void) => { f(); n++; console.log("ok", name); };

const SAMPLE = "〇〇さん\nお世話になっております！！\n\nはい！！\nKSレジデンス上新庄303号室12月下旬でのご入居可能です😊！！\n\nお気に召されましたらお部屋お申込みさせていただきます！！";
const Q = "申し訳ございません。\n残業続きで返信を失念しておりました。\n\n一点質問なのですが、こちらの物件に決めたとして、12/30に入居することは可能でしょうか？";
const O = { nowMonth: 12, viewingLine: "[お客様名]ご都合よろしいお日にちにご内覧のご案内させて頂きます😊！！", aboutViaRule: "・(物件について)" };
const fill = (f: string) => f.replace("（時候の挨拶）", "〇〇さん\nお世話になっております！！").replace("[物件名]", "KSレジデンス上新庄").replace("[号室]", "303号室").replace("[入居可能時期]", "12月下旬");

t("スイッチは既定 off（route は今の型のまま）", () => assert.equal(aixMoveInAboutOn({}), false));
const tk = aboutMoveInTakeuchiTemplate({ status: "空室", moveInTiming: "12月下旬", guidance: "申込" }, { ...O, customerText: Q });
t("手本の問い（12/30に入居することは可能でしょうか）→ 型を埋めると手本と1字も同じ", () => assert.equal(fill(tk!.format), SAMPLE));
t("はい！！ の印と間に合う", () => { assert.equal(tk!.yes, true); assert.equal(tk!.fit, "fits"); });
t("決まりに 型の行を変えない・時期は字のまま", () => assert.ok(/字のまま/.test(tk!.rules) && /確認させて頂きました/.test(tk!.rules)));
t("誘導なしも申込の1行", () => assert.ok(aboutMoveInTakeuchiTemplate({ status: "空室", moveInTiming: "12月下旬", guidance: null }, { ...O, customerText: Q })!.format.endsWith(MOVEIN_ABOUT_APPLY_LINE)));
t("内覧誘導は内覧の1行", () => assert.ok(aboutMoveInTakeuchiTemplate({ status: "空室", moveInTiming: "12月下旬", guidance: "内覧" }, { ...O, customerText: Q })!.format.endsWith(O.viewingLine)));
const when = aboutMoveInTakeuchiTemplate({ status: "空室", moveInTiming: "12月下旬" }, { ...O, customerText: "ここの場合いつ頃入居になりますか？？" })!;
t("いつ頃の問い（58ae93f3）は はい！！ なし・時期の行", () => { assert.ok(!/はい！！/.test(when.format)); assert.ok(when.format.includes("[物件名][号室][入居可能時期]でのご入居可能です😊！！")); });
const late = aboutMoveInTakeuchiTemplate({ status: "空室", moveInTiming: "12月下旬" }, { ...O, customerText: "12/10に入居できますか？" })!;
t("希望日より遅い時は はい！！ なし（文は統括役に確認中）", () => { assert.equal(late.fit, "late"); assert.ok(!/はい！！/.test(late.format)); assert.ok(late.format.includes("最短で[入居可能時期]から")); });
t("即入居は はい！！＋すぐに", () => { const x = aboutMoveInTakeuchiTemplate({ status: "空室", moveInTiming: "即入居可" }, { ...O, customerText: "1/5から住めますか？" })!; assert.ok(x.yes && x.format.includes("すぐにご入居可能です😊！！")); });
t("相談は はい！！ なし（読めない）", () => { const x = aboutMoveInTakeuchiTemplate({ status: "空室", moveInTiming: "相談" }, { ...O, customerText: "1/5に入居できますか？" })!; assert.ok(!x.yes && x.format.includes("ご相談頂ける形")); });
t("居住中・退去予定は null（今の型のまま）", () => {
  assert.equal(aboutMoveInTakeuchiTemplate({ status: "居住中", moveInTiming: "1月中旬" }, { ...O, customerText: Q }), null);
  assert.equal(aboutMoveInTakeuchiTemplate({ status: "退去予定", moveInTiming: "1月中旬" }, { ...O, customerText: Q }), null);
  assert.equal(aboutMoveInTakeuchiTemplate({ status: null, moveInTiming: "1月中旬" }, { ...O, customerText: Q }), null);
});
t("希望: 12/30 の問い", () => assert.deepEqual(moveInWishOf(Q), { month: 12, day: 30, word: "12/30" }));
t("希望: 1月中旬に入れますか", () => assert.equal(moveInWishOf("1月中旬に入れますか？")?.day, 11));
t("希望: 問いでない（12/30に引越します）は null", () => assert.equal(moveInWishOf("12/30に引越します"), null));
t("希望: いつ・最短の問いは null", () => { assert.equal(moveInWishOf("最短で12月中に入居できますか？"), null); assert.equal(moveInWishOf("いつから入居できますか？"), null); });
t("年をまたぐ: 12月に 1/5 の希望・12月下旬から → 間に合う", () => assert.equal(moveInWishFit({ month: 1, day: 5, word: "" }, "12月下旬", 12), "fits"));
t("年をまたぐ: 12/30 の希望・1月上旬から → 遅い", () => assert.equal(moveInWishFit({ month: 12, day: 30, word: "" }, "1月上旬", 12), "late"));
t("読めない時期は unknown", () => assert.equal(moveInWishFit({ month: 12, day: 30, word: "" }, "要確認", 12), "unknown"));

console.log(`\n${n} passed`);
