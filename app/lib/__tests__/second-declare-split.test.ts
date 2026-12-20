// 実行: npx tsx app/lib/__tests__/second-declare-split.test.ts
// 2026-12-16 W4（KB 2b64e02e）: 物件オススメの2通目（比べる形）の1行目を宣言だけにする（AIX_SECOND_DECLARE_SPLIT・既定 off）
//   本文は竹内さんの実送信と AI の下書き（名前は〈名〉・建物名は架空の名に伏せた）。
import { isDeclareOnlyFirst, secondDeclareSplitOn, declareSplitShapeLines, orderDeclareFirst, secondPropertyNameMissing, secondNameRetryLine } from "../second-declare-split";
import { buildSecondSceneNote, SECOND_MESSAGE_EXAMPLES } from "../second-message-scene";

let pass = 0, fail = 0;
function t(name: string, cond: boolean) { if (cond) pass++; else { fail++; console.error("FAIL:", name); } }

// ── 線（isDeclareOnlyFirst）: 竹内さんの実送信（宣言だけ）
const takeuchiDeclare = [
  "お送りさせて頂きましたお部屋の中でも特にサンプル南堀江 が特にオススメ出来るお部屋となります！！\n敷金礼金なしで初期費用を抑える事ができ・2024年11月築で築年数浅く、家賃管理費込147,000円で、〈名〉さんにかなりオススメ出来るお部屋となります😊！！\nお気に召されましたらご都合よろしいお日にちにお部屋ご案内させて頂きます！！",
  "お送りさせて頂きましたお部屋の中でも特にサンプル星田が〈名〉さん達にオススメ出来るお部屋となります！\n\n星田駅〜大阪駅まで30分とご条件ギリギリの立地となりますが、築年数浅く…",
  "お送りさせていただいたお部屋の中でもこちらのお部屋が〈名〉さんに特にオススメ出来る物件となります！！\n2024年1月築で築年数浅く、リビング12.7帖・洋室5.0帖の38.61㎡とゆとりある間取りで…",
  "お送りさせて頂きましたお部屋の中でも特にサンプル神戸WEST が最もオススメできるお部屋となります！！\n現在礼金0円キャンペーン中の為…",
  "お送りさせて頂きましたお部屋の中でも\nサンプル天王寺 203号室が\n特にオススメのお部屋となります！！\n\n駅徒歩1分・…",
];
for (const [k, s] of takeuchiDeclare.entries()) t(`竹内さんの宣言だけ ${k + 1}`, isDeclareOnlyFirst(s) === true);
// AI の下書き（理由を1文に詰める）
const aiPacked = [
  "お送りさせて頂きましたお部屋の中でも特にサンプル布施南2 703号室が敷金礼金なしで初期費用を抑える事ができ・オートロック付きでバス・トイレ別と・家賃管理費込67,000円で、〈名〉さんにかなりオススメ出来るお部屋となります！！",
  "お送りさせて頂きましたお部屋の中でも特にサンプル天満橋 303号室が敷金礼金なしで初期費用を抑える事ができ・オートロックや宅配ボックスなど設備も整っており、〈名〉さんにかなりオススメ出来るお部屋となります！！",
  "お送りさせて頂きましたお部屋の中でも特にサンプル本町 310号室が敷金礼金なしで初期費用を抑える事ができ・新築で、〈名〉さんにかなりオススメ出来るお部屋となります！！",
];
for (const [k, s] of aiPacked.entries()) t(`AI の詰めた形 ${k + 1}`, isDeclareOnlyFirst(s) === false);
// 比べる形でない文は判定しない
t("新着は判定しない", isDeclareOnlyFirst("お世話になっております！！\n1件新着で〈名〉さんにオススメ出来るお部屋が募集に出ました！！") === null);
t("空は判定しない", isDeclareOnlyFirst(null) === null);

// ── スイッチ
t("既定 off", secondDeclareSplitOn({}) === false);
t("on", secondDeclareSplitOn({ AIX_SECOND_DECLARE_SPLIT: "on" }) === true);

// ── 形の行に資料の語（敷金礼金・費用）を入れない（指示の語は本文に出る）
const lines = declareSplitShapeLines({ label: "サンプル 101号室", san: "〈名〉さん", appeal: true }).join("\n");
t("形の行: 宣言だけ", /1行目は宣言だけ/.test(lines) && /特にサンプル 101号室が特にオススメ出来るお部屋となります/.test(lines));
t("形の行: 費用の語なし", !/敷金|礼金|費用/.test(lines));
t("形の行: 名前の無い時", !/undefined|〈名〉さんに/.test(declareSplitShapeLines({ label: "X", san: "", appeal: false }).join("\n")));

// ── 手本の並び: 宣言だけを先に・中身は変えない
const ord = orderDeclareFirst(SECOND_MESSAGE_EXAMPLES.compare);
t("並び: 件数は同じ", ord.length === SECOND_MESSAGE_EXAMPLES.compare.length);
t("並び: 先頭は宣言だけ", isDeclareOnlyFirst(ord[0].text) === true);

// ── 注記: off は旧のまま・on は宣言だけの形と旧の「1文の中に入れる」を出さない
const base = { scene: "compare" as const, vacating: false, name: "〈名〉", propertyLabel: "サンプル 101号室", appeal: { rentTotal: 70000 } };
const save = process.env.AIX_SECOND_DECLARE_SPLIT;
delete process.env.AIX_SECOND_DECLARE_SPLIT;
const off = buildSecondSceneNote(base);
t("off: 旧の1段落目は1文", /1段落目は1文/.test(off) && !/1行目は宣言だけ/.test(off));
process.env.AIX_SECOND_DECLARE_SPLIT = "on";
const on = buildSecondSceneNote(base);
t("on: 宣言だけ", /1行目は宣言だけ/.test(on) && !/1段落目は1文/.test(on));
t("on: 旧の『の文に入れる』を出さない", !/の文に入れる/.test(on) && !/理由を別の文に切り出さない/.test(on));
t("on: 敷金礼金の決まりは残す", /敷金・礼金: どちらもなし/.test(on));
const onPick = buildSecondSceneNote({ ...base, pickupPush: true });
t("on でもピックアップの束の後は旧のまま", /1段落目は1文/.test(onPick));
const onNew = buildSecondSceneNote({ ...base, scene: "new_listing" });
t("on でも新着は変えない", !/1行目は宣言だけ/.test(onNew));
if (save === undefined) delete process.env.AIX_SECOND_DECLARE_SPLIT; else process.env.AIX_SECOND_DECLARE_SPLIT = save;

// ── 物件名の落ち（試験 w4-claude-16234b の on の文・建物名は架空に伏せた）
const firstOne = "〈名〉さん大変お待たせ致しました！！\n\n🌟サンプル南堀江 502号室🌟\n家賃管理費込123,000円";
const offText = "こちらのお部屋如何でしょうか😊！！\nサンプル南堀江 502号室が角部屋・オートロック・宅配ボックスで安心してお過ごし頂け、〈名〉さんにかなりオススメ出来るお部屋となります！！";
const onText = "こちらのお部屋如何でしょうか😊！！\n\n角部屋・オートロック・宅配ボックスと安心して暮らせる設備が整っており、家賃管理費込123,000円で、〈名〉さんにかなりオススメ出来るお部屋となります！！";
t("名前の落ち: off の文は落ちていない", secondPropertyNameMissing(offText, firstOne) === false);
t("名前の落ち: on の文（16234be2）は落ちている", secondPropertyNameMissing(onText, firstOne) === true);
t("名前の落ち: 空白なしでも当たる", secondPropertyNameMissing("サンプル南堀江502号室が〜", firstOne) === false);
t("名前の落ち: 1通目に物件名が無ければ判定しない", secondPropertyNameMissing(onText, "お待たせ致しました！！") === false);
const firstTwo = "🌟サンプル南堀江 502号室🌟\n家賃\n\n🌟テスト難波 1002号室🌟\n家賃";
t("名前の落ち: 2件の中の1件の名前があれば落ちていない", secondPropertyNameMissing("お送りさせて頂きましたお部屋の中でも特にテスト難波 1002号室が特にオススメ出来るお部屋となります！！", firstTwo) === false);
t("名前の落ち: 宣言だけの1行目に名前があれば落ちていない", secondPropertyNameMissing(takeuchiDeclare[0], "🌟サンプル南堀江 301号室🌟") === false);
t("作り直しの1行: 1件なら名前を例に", secondNameRetryLine(firstOne).includes("サンプル南堀江 502号室が"));
t("作り直しの1行: 2件なら型の例", secondNameRetryLine(firstTwo).includes("〈建物名〉"));

console.log(`second-declare-split: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
