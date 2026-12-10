// 2026-12-10 作業員L2（統括役の頼み・route:closing v3／closeKindOf v5）: 添えの締めの一文は決めに行く判断ではない（実送信の文を名前・物件名を外して使う）
// 実行: npx tsx app/lib/__tests__/closing-addon.test.ts
import assert from "node:assert/strict";
import { CLOSE_TEXT_RE, closeSentenceOf, isAddonAfterAix, applyInviteOf } from "../closing-chance";

// 物件・見積の AIX の後の手打ちの2通目（v2 で見逃し8番に入っていた型）
const addon = [
  "お送りさせて頂きましたお部屋の中でも特に〇〇201号室がご希望のご条件にぴったりのお部屋となり、かなりオススメ出来る好条件のお部屋となります😊！！",
  "10月31日退去予定のため、11月1日以降ご内覧可能となります！！",
  "お気に召されましたらお申込しお部屋抑えさせて頂きます！！",
  "お手隙の際にご査収ください😌！！",
].join("\n");
assert.equal(CLOSE_TEXT_RE.test(addon), true);
assert.equal(closeSentenceOf(addon), null);
assert.equal(applyInviteOf(addon, "v4"), true);
assert.equal(applyInviteOf(addon), false);
// 改行なしで1行に続いても文で分ける
assert.equal(closeSentenceOf("〇〇の御見積書となります！！ お気に召されましたらお申込みしお部屋押さえさせて頂きます😌！！ お手隙の際にご査収ください😌！！"), null);
// ら の抜け（実送信）
assert.equal(closeSentenceOf("お気に召されましたお申込しお部屋抑えさせて頂きます！"), null);
// 申込の手順（お客様が決めた後）
assert.equal(closeSentenceOf("上記フォーマットご入力いただき、ご本人確認書類の写真をお送りください！！\nお送り頂き次第、お部屋お申込し抑えさせて頂きます！！"), null);
assert.equal(applyInviteOf("ご本人確認書類の写真をお送り頂きますとお申込しお部屋抑えさせて頂きます！！"), false);
// 問いへの答えの本体で勧める文は数える
const real = "こちらどちらも即入居可能なお部屋となります！！\nお申込し早くて1週間〜2週間でご入居可能となります！！\nよろしければお申込しお部屋を抑えさせて頂きます！！";
assert.equal(closeSentenceOf(real), "よろしければお申込しお部屋を抑えさせて頂きます!!");
assert.equal(applyInviteOf(real), true);
// 問いの文は添えの形でも誘い
assert.notEqual(closeSentenceOf("お気に召されましたらお申込みでお部屋を抑えましょうか？"), null);
// 前からの網（お申込み頂ければ）は v3 から変えない
assert.equal(applyInviteOf("お気に召されましたらお申込み頂ければお部屋抑えます！！", "v3"), true);
assert.equal(applyInviteOf("お気に召されましたらお申込み頂ければお部屋抑えます！！"), true);
// AIX の後10分以内・同じ書き手
const aix = { at: 0, writer: "takeuchi", aix: true };
assert.equal(isAddonAfterAix({ at: 9 * 60_000, writer: "takeuchi", aix: false }, [aix]), true);
assert.equal(isAddonAfterAix({ at: 11 * 60_000, writer: "takeuchi", aix: false }, [aix]), false);
assert.equal(isAddonAfterAix({ at: 60_000, writer: "employee", aix: false }, [aix]), false);
assert.equal(isAddonAfterAix({ at: 60_000, writer: "takeuchi", aix: false }, []), false);
console.log("closing-addon OK");
