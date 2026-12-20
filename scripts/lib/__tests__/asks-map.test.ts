// 2026-12-01 作業員D: お客様の頼み事の地図（葉の一生・聞き返し・穴）
// 実行: npx tsx scripts/lib/__tests__/asks-map.test.ts
import assert from "node:assert/strict";
import { asksMapOf, asksMapTally, asksMapGaps, asksMapLines, sameThing, otherSubOf, topicJa, extraAnswered, applyCutOf, aixFitsAsk, TOPIC_AIX, isConditionStatement, sameThingStrict, REASK_WINDOW_MS } from "../asks-map";

const D = (d: number, h: number) => new Date(Date.UTC(2026, 10, d, h)).toISOString();
const msgs = [
  { sender: "customer", text: "初期費用はいくらですか？", at: D(1, 1) },
  { sender: "staff", text: "初期費用は約25万円です！！", at: D(1, 2) },
  { sender: "customer", text: "ペットは飼えますか？", at: D(1, 3) },
  { sender: "staff", text: "管理会社に確認させて頂きます！！", at: D(1, 4) },
  { sender: "customer", text: "初期費用ってもう少し安くなりますか？", at: D(2, 1) },
  { sender: "staff", text: "お調べして改めてご連絡致します", at: D(2, 2) },
  { sender: "customer", text: "了解です", at: D(6, 1) },
  { sender: "staff", text: "よろしくお願い致します", at: D(6, 2) },
  { sender: "customer", text: "今の通の問いはいつですか？", at: D(6, 3) },
];
const leaves = asksMapOf({ msgs, aix: [], nowMs: Date.parse(D(6, 4)) });
assert.equal(leaves.length, 3); // 今の番（最後のこちらの通の後）の問いは葉にしない
assert.equal(leaves[0].state, "answered");
assert.equal(leaves[1].topic, "property"); assert.equal(leaves[1].state, "lapsed"); // 確認の約束から5日・果たしていない
assert.equal(leaves[2].topic, "cost"); assert.equal(leaves[2].reAsked, false); // 12/01 夜の直し: 「もう少し安くなりますか」は別の問い（同じ言葉が無い）＝聞き返しではない
// 約束の後に AIX で果たした＝kept
const kept = asksMapOf({ msgs: msgs.slice(0, 4).concat([{ sender: "staff", text: "[画像]", at: D(1, 6) }]), aix: [{ aix_type: "property_check_result", at: D(1, 5) }], nowMs: Date.parse(D(1, 7)) });
assert.equal(kept[1].state, "kept");
const t = asksMapTally([leaves]);
assert.equal(t.leaves, 3); assert.equal(t.byTopic.property.lapsed, 1); assert.equal(t.byTopic.cost.reAsked, 0);
const g = asksMapGaps(t, "2026-12-01", 1);
assert.ok(g.some((x) => x.what === "頼み事の約束の抜け: 物件の中身" && x.foundation === "n.asks" && x.cause === "material"));
assert.ok(!g.some((x) => x.what === "頼み事の聞き返し: 費用"));
assert.ok(asksMapLines(t)[0].includes("葉 3"));
// 聞き返し＝答えた後に同じ物件・同じ言葉でまた聞いた（12/01 夜 統括役の条件）
const D2 = (h: number) => new Date(Date.UTC(2026, 10, 3, h)).toISOString();
const re = asksMapOf({ msgs: [
  { sender: "customer", text: "アーバネックスの初期費用はいくらですか？", at: D2(1) },
  { sender: "staff", text: "初期費用は約25万円です！！", at: D2(2) },
  { sender: "customer", text: "レジデンスの初期費用はいくらですか？", at: D2(3) },
  { sender: "staff", text: "約20万円です！！", at: D2(4) },
  { sender: "customer", text: "アーバネックスの初期費用は結局いくらになりますか？", at: D2(5) },
  { sender: "staff", text: "約25万円です", at: D2(6) },
], aix: [], nowMs: Date.parse(D2(7)) });
assert.deepEqual(re.map((l) => l.reAsked), [false, false, true]); // 別の物件の費用は聞き返しではない・同じ物件はまた聞いた
assert.equal(sameThing("初期費用はいくらですか", "初期費用を教えてください"), false);
// 12/01 夜: その他の細かい種類・確認の結果の AIX で約束を果たした
assert.equal(otherSubOf("もう少し探していただけますか?"), "探す");
assert.equal(otherSubOf("ここって厳しいですか?"), "物件の見立て");
assert.equal(otherSubOf("仮押さえとかは難しいのですよね?"), "押さえ・申込");
assert.equal(otherSubOf("どういう意味ですか?"), "意味・言葉");
assert.equal(topicJa("other:探す"), "その他・探す");
const D3 = (h: number) => new Date(Date.UTC(2026, 10, 5, h)).toISOString();
const kp = asksMapOf({ msgs: [
  { sender: "customer", text: "入居者アプリとはなんですか?", at: D3(1) },
  { sender: "staff", text: "管理会社に確認させて頂きます！！", at: D3(2) },
  { sender: "staff", text: "[画像]", at: D3(4) },
], aix: [{ aix_type: "property_check_result", at: D3(3) }], nowMs: Date.parse(D3(5)) + 5 * 86400000 });
assert.equal(kp[0].state, "kept"); // 確認の約束の後に確認の結果の AIX＝果たした
const sr = asksMapOf({ msgs: [
  { sender: "customer", text: "もう少し探していただけますか?", at: D3(1) },
  { sender: "staff", text: "かしこまりました！！", at: D3(2) },
  { sender: "staff", text: "続き", at: D3(3) },
], aix: [{ aix_type: "property_send", at: D3(2) }], nowMs: Date.parse(D3(4)) });
assert.deepEqual([sr[0].state, sr[0].sub], ["answered", "探す"]); // 探す＝物件の AIX が答え
// 12/02 未明: 申込の後の区間は葉にしない・はい／いいえ・名前・月の入居・取り消し
const D4 = (h: number) => new Date(Date.UTC(2026, 10, 7, h)).toISOString();
const ap = asksMapOf({ msgs: [
  { sender: "customer", text: "初期費用はいくらですか？", at: D4(1) },
  { sender: "staff", text: "【お申込者様記入欄】 ・氏名", at: D4(2), isAix: true },
  { sender: "customer", text: "鍵はいつもらえますか？", at: D4(3) },
  { sender: "staff", text: "続き", at: D4(4) },
], aix: [], nowMs: Date.parse(D4(5)) });
assert.deepEqual(ap.map((l) => l.quote.slice(0, 2)), ["初期"]); // 記入欄の後の問いは葉にしない
assert.equal(applyCutOf([], [{ aix_type: "application_push", at: "2026-11-07T02:00:00Z" }]), "2026-11-07T02:00:00Z");
assert.equal(extraAnswered("ではまたそれぐらいにお伺いしてもいいですか?", [{ text: "はい！！7月下旬から" }]), true);
assert.equal(extraAnswered("お名前を教えていただけますでしょうか?", [{ text: "担当させて頂いております鈴木と申します！！" }]), true);
assert.equal(extraAnswered("いちばん早くて10月末入居ですか?", [{ text: "10月中旬以降のご入居となります" }]), true);
assert.equal(extraAnswered("初期費用はいくらですか?", [{ text: "管理会社に確認させて頂きます" }]), false); // 約束は答えではない
const wd = asksMapOf({ msgs: [
  { sender: "customer", text: "社会保険証と住民票でも可能でしょうか?", at: D4(1) },
  { sender: "customer", text: "事情があり、この物件はキャンセルさせていただきたいです", at: D4(2) },
  { sender: "staff", text: "承知しました", at: D4(3) },
  { sender: "staff", text: "続き", at: D4(4) },
], aix: [], nowMs: Date.parse(D4(5)) + 9 * 86400000 });
assert.equal(wd[0].state, "withdrawn"); // こちらが返す前の取り消しも
// 12/02 未明: 問いの種類に合う AIX の表（一か所）と、手続きの言い切りの切れ目
assert.equal(aixFitsAsk("cost", null, "estimate_sheet"), true);
assert.equal(aixFitsAsk("cost", null, "property_recommendation"), false);
assert.equal(aixFitsAsk("viewing", null, "meeting_place"), true);
assert.equal(aixFitsAsk("availability", null, "property_check_result"), true);
assert.equal(aixFitsAsk("availability", null, "viewing_invite"), false);
assert.equal(aixFitsAsk("other", "探す", "property_send"), true);
assert.equal(aixFitsAsk("other", null, "property_send"), false);
assert.equal(Object.keys(TOPIC_AIX).sort().join(), "availability,cost,other,place,procedure,property,viewing,when");
assert.equal(applyCutOf([{ sender: "staff", text: "アカリ様より夢ナビVisaカードの作成でエラーが発生して", at: "2026-11-17T01:25:00Z" }], []), "2026-11-17T01:25:00Z");
assert.equal(applyCutOf([{ sender: "staff", text: "ご契約のお手続きは申込の後にご案内します", at: "2026-11-17T01:25:00Z" }], []), null); // 申込の前の説明では切らない
// 12/02: 条件の文は問いにしない・「教えて」の照らし
assert.equal(isConditionStatement("1DKが第1希望どこも無ければ1Kが第2希望でお願いします。"), true);
assert.equal(isConditionStatement("どこの不動産にいけばいいのですか"), false);
assert.equal(isConditionStatement("内覧お願いできますか？"), false);
assert.equal(extraAnswered("を月ごとに教えてください。", [{ text: "11月1日ご入居の場合11月分、12月分の2ヶ月分がフリーレントとなり、1月分の前家賃を初期費用でのお支払いとなります" }]), true);
assert.equal(extraAnswered("費用を教えてください", [{ text: "かしこまりました！！" }]), false); // 短い受けは答えではない

// 2026-12-12 作業員R1（ASKS_REASK_STRICT・既定 off）: 費用の聞き返し3の目読み（実物の問い・伏せ字）
assert.equal(sameThing("ここも初期費用知りたいです!", "届いた2件の初期費用知りたいです!"), true); // 今までの読み違い（「初期費用知」が1語）
assert.equal(sameThingStrict("ここも初期費用知りたいです!", "届いた2件の初期費用知りたいです!"), false); // ad97cd40: 別の物件
assert.equal(sameThingStrict("ここの初期費用教えて下さい🙇‍♀️", "ここの、初期費用教えてください。 西区 1LDK 5階"), false); // 110b3053: 別の物件
assert.equal(sameThingStrict("アベニール 101号室の初期費用はいくらですか", "アベニールの初期費用もう一度教えてください"), true); // 同じ物件名は残る
assert.equal(sameThingStrict("1006号室の見積まだですか", "1006号室の見積いつ頃になりますか"), true); // 号室の数字は残る
{
  const R = (d: number, h: number) => new Date(Date.UTC(2026, 9, d, h)).toISOString();
  const m2 = [
    { sender: "customer", text: "アベニールの初期費用はいくらですか？", at: R(1, 1) },
    { sender: "staff", text: "アベニールの初期費用は約15万円です！！", at: R(1, 2) },
    { sender: "customer", text: "アベニールの初期費用もう一度教えてください？", at: R(20, 1) },
    { sender: "staff", text: "かしこまりました！！", at: R(20, 2) },
  ];
  const loose = asksMapOf({ msgs: m2, aix: [], nowMs: Date.parse(R(20, 3)) });
  const strict = asksMapOf({ msgs: m2, aix: [], nowMs: Date.parse(R(20, 3)), reaskStrict: true });
  assert.equal(loose[1]?.reAsked, true); assert.equal(strict[1]?.reAsked, false); // 19日空いた問いは聞き返しにしない（14日まで）
  const m3 = m2.map((x, i) => (i >= 2 ? { ...x, at: R(5, i) } : x));
  assert.equal(asksMapOf({ msgs: m3, aix: [], nowMs: Date.parse(R(5, 9)), reaskStrict: true })[1]?.reAsked, true); // 4日後の同じ物件の聞き直しは聞き返し
  assert.ok(REASK_WINDOW_MS === 14 * 86_400_000);
}
console.log("asks-map: ok");
