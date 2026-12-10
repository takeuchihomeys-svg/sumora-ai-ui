// current_property の持ち越し（current-property-carry.ts・2026-12-11 作業員F）。実物の文（伏せ字）
// 実行: npx tsx app/lib/__tests__/current-property-carry.test.ts
import { carryCurrentProperty, emptyOrAckOnly } from "../current-property-carry";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, d?: unknown) => { if (ok) pass++; else { fail++; console.log("  NG  " + n + (d !== undefined ? "  " + JSON.stringify(d) : "")); } };
const ON = { CURRENT_PROPERTY_CARRY: "on" };
const M = (sender: string, text: string, at: string) => ({ sender, text, created_at: `2026-12-02T${at}:00Z` });
const run = (prev: string, customerText: string, msgs: ReturnType<typeof M>[], extra: Record<string, unknown> = {}) => {
  const marks: Record<string, number> = {};
  const v = carryCurrentProperty(null, { prevProp: prev, customerText, messagesNewestFirst: msgs, marks, env: ON, ...extra } as never);
  return { v, marks };
};

t("空・お礼・了承", emptyOrAckOnly("") && emptyOrAckOnly("承知しました！") && emptyOrAckOnly("有り難うございます") && !emptyOrAckOnly("似たような物件もなさそうですよね"));

// 51bdf318 08:08 型: 申込の話の後のお礼だけ → 前の物件のまま
{ const r = run("KSレジデンス上新庄 303号室", "有り難うございます", [
  M("customer", "有り難うございます", "08:07"), M("staff", "保証会社の審査に必要な書類お送りさせて頂きます！！", "08:00"),
  M("customer", "KSレジデンス上新庄でお願いします", "07:50"), M("customer", "前のお客様の発言", "07:00")]);
  t("51bdf318 型: お礼だけは前の物件を持ち越す", r.v === "KSレジデンス上新庄 303号室" && r.marks.current_property_carry === 1, r); }
// 2cb0feb7 型: お客様の発言が空（こちらが結果を送った後の番）
{ const r = run("ラブニール西長堀パークフロント(10階)", "", [
  M("staff", "お送り頂きましたラブニール西長堀パークフロントにつきまして募集状況確認させて頂きましたところ", "00:40"), M("customer", "ここ空いてますか", "00:30"), M("customer", "こんにちは", "00:10")]);
  t("2cb0feb7 型: 発言が空は持ち越す", r.v === "ラブニール西長堀パークフロント(10階)", r); }
// 守り: 新しい探し（3623ee42・51bdf318 04:43/05:01＝お客様が条件・別の建物を書いた）
{ const r = run("ドゥーエ玉造 1207号室", "桜川、谷町四丁目、谷町六丁目で探しています", [M("customer", "桜川、谷町四丁目、谷町六丁目で探しています", "08:20"), M("customer", "x", "07:00")]);
  t("守り 3623ee42: 条件の発言は持ち越さない", r.v === null && !r.marks.current_property_carry); }
{ const r = run("KSレジデンス上新庄 303号室", "ポリアフって建物取り扱ってますか？", [M("customer", "ポリアフって建物取り扱ってますか？", "04:42"), M("customer", "x", "04:00")]);
  t("守り 51bdf318 04:43: 別の建物を聞いた", r.v === null); }
{ const r = run("ポリアフ", "似たような物件もなさそうですよね", [M("customer", "似たような物件もなさそうですよね", "05:00"), M("customer", "x", "04:50")]);
  t("守り 51bdf318 05:01: 似た物件を探す", r.v === null); }
// 守り: 間に別の物件
{ const r = run("ザカラー東本町B棟 102号室", "", [M("staff", "【ハルカス武庫川 102号室】 初期費用さらに 🌟31,000円割引させて頂き", "03:20"), M("customer", "お願いします", "03:00"), M("customer", "x", "02:00")], { knownNames: ["ハルカス武庫川 102号室", "ザカラー東本町B棟 102号室"] });
  t("守り 37677382: 間に別の建物（号室が同じでも）", r.v === null); }
{ const r = run("ドゥーエ玉造 1207号室", "ありがとうございます", [M("customer", "ありがとうございます", "09:00"), M("customer", "x", "07:00")], { aixLogs: [{ aix_type: "property_send", created_at: "2026-12-02T08:00:00Z", property_names: ["別の物件 101"] }] });
  t("守り: 間に別の物件の送付（AIX）", r.v === null); }
{ const r = run("ドゥーエ玉造 1207号室", "ありがとうございます", [M("customer", "ありがとうございます", "09:00"), M("customer", "x", "07:00")], { aixLogs: [{ aix_type: "property_recommendation", created_at: "2026-12-02T08:00:00Z", property_names: ["ドゥーエ玉造 1207号室"] }] });
  t("同じ物件の送付は別にしない", r.v === "ドゥーエ玉造 1207号室"); }
{ const r = run("プレサンス南堀江ザ・センス 209号室", "", [M("staff", "かしこまりました！！ 堀江周辺でペット飼育可能なお部屋をピックアップしてお送りさせて頂きます！！", "01:46"), M("customer", "堀江周辺でペット可の所探していただけますか、？", "01:40"), M("customer", "x", "01:00")]);
  t("守り 2cc8695b: 直前のこちらの文が探す約束", r.v === null); }
t("守り: 画像の番", run("A棟 101号室", "", [M("customer", "[画像]", "09:00")], { hasImage: true }).v === null);
t("守り: 見送りの番", run("A棟 101号室", "ありがとうございます", [M("customer", "ありがとうございます", "09:00")], { propertyPass: true }).v === null);
t("今の値があれば変えない", carryCurrentProperty("B棟 202号室", { prevProp: "A棟 101号室", customerText: "", messagesNewestFirst: [], env: ON }) === "B棟 202号室");
t("既定 off は持ち越さない", carryCurrentProperty(null, { prevProp: "A棟 101号室", customerText: "", messagesNewestFirst: [], env: {} }) === null);
t("前の物件が無ければ null", carryCurrentProperty(null, { prevProp: null, customerText: "", messagesNewestFirst: [], env: ON }) === null);

console.log(`current-property-carry: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
