// 2026-12-27 作業員W2（台帳 #1903・柱5）: 訴求の入力のお客様の読みの歯止め（APPEAL_POSITIVE_GUARD・既定 off）
// 実行: npx tsx app/lib/__tests__/appeal-positive-guard.test.ts
// 本文は本番の会話の写し（6/1〜の全部の記録で「訴求の必須」になった物件提案の後の 27番）。名前・建物名・駅名は〇〇に伏せ、個人の事情は一般の条件に言い換えた。
//   読み違い 11番＝on で前向きでなくなる・必須が外れる／本当に前向き 16番＝on でも off と1字も同じ
//   ＋前向きの文なのに歯止めの語に似ている文（待ち合わせの「できれば〜でお願い」・評価つきの見積の頼み・こちらが送った URL の貼り直し 等）は前向きのまま
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  appraisalGuardOf, appealPositiveGuardOn, appealPositiveGuardMark, buildAppealInput, resolveAppealFromConversation, resolveAppealTiming, withAppealDirection,
  customerSentUrls, conditionListAsked, APPRAISAL_CONCERN_RE, APPRAISAL_CONDITION_RE, APPRAISAL_NEGATED_RE, APPRAISAL_ALTERNATIVE_RE, ESTIMATE_REQUEST_RE,
  type AppealMsg,
} from "../appeal-timing";
import { STAGED_SWITCHES } from "../switch-stage";
import { SWITCH_TARGET_MARK } from "../../../scripts/lib/exam-snapshot-need";
import { heavyReadOk, isSearchPromiseText } from "../../../scripts/audit-appeal-positive-guard";

let passed = 0, failed = 0; const failures: string[] = [];
function it(name: string, fn: () => void) {
  try { fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { failed++; failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); console.log(`  ✗ ${name}\n      ${e instanceof Error ? e.message : String(e)}`); }
}
function eq<T>(a: T, b: T, label = "") { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${label} expected ${JSON.stringify(b)} but got ${JSON.stringify(a)}`); }
function ok(c: unknown, label: string) { if (!c) throw new Error(label); }

const SW = "APPEAL_POSITIVE_GUARD";
function withGuard<T>(on: boolean, fn: () => T): T {
  const prev = process.env[SW];
  if (on) process.env[SW] = "on"; else delete process.env[SW];
  try { return fn(); } finally { if (prev === undefined) delete process.env[SW]; else process.env[SW] = prev; }
}
const P = "https://suumo.jp/chintai/bc_100000000000/";
const P2 = "https://suumo.jp/chintai/bc_100000000001/";
const H = "https://www.homes.co.jp/chintai/room/0000000000000000000000000000000000000000/?bid=1000000000000&nx_id=archive_room_publish_frame";
const toMsgs = (rows: Array<[string, string, string]>): AppealMsg[] => rows.map(([sender, at, text]) => ({ sender, text, createdAt: new Date(at.replace(" ", "T") + ":00+09:00").toISOString() }));
/** 物件オススメの文（🌟・オススメ出来る・ご都合よろしいお日にちにご案内）＝場面 after_recommend・今ご内覧頂ける部屋 */
const STAFF_RECOMMEND = "🌟〇〇 201号室\n家賃管理費込63,000円・敷金礼金なしで〇〇さんにかなりオススメ出来るお部屋となります！！\nお気に召されましたらご都合よろしいお日にちにお部屋ご案内させて頂きます！！\nお手隙の際にご査収ください😌！！";
const readTurn = (rows: Array<[string, string, string]>) => resolveAppealFromConversation({ msgs: toMsgs(rows), aixLogs: [] });

// ───── 読み違い 11番（本番の写し・伏せた） ─────
type Miss = { id: string; expect: "concern" | "condition_change" | "other"; why: RegExp; rows: Array<[string, string, string]> };
const MISSES: Miss[] = [
  { id: "否定（06-23）", expect: "other", why: /否定/, rows: [
    ["staff", "2026-06-23 20:38", "〇〇さんお待たせ致しました！！\n〇〇・〇〇周辺全域から〇〇さんご希望のご条件に近いお部屋全てピックアップさせて頂きました！！\nお手隙の際にご査収ください！！"],
    ["staff", "2026-06-23 20:43", "[画像]"],
    ["staff", "2026-06-23 20:44", "（室内イメージ）\n" + P],
    ["staff", "2026-06-23 20:46", "こちらのお部屋東向きバルコニーとなりますが、〇〇と類似した間取りのお部屋となります！！\n初期費用面もかなり抑える事が出来ますので〇〇さんにかなりオススメ出来るお部屋となります！！\nお気に召されましたら〇〇さんご都合よろしいお日にちにご案内させて頂きます😊！！"],
    ["customer", "2026-06-23 20:47", "せっかく送って頂いたのですが\n気に入った物件がありませんでした😭😭"],
  ] },
  { id: "評価＋ですが＋地域の条件＋他なら（08-16）", expect: "condition_change", why: /以外/, rows: [
    ["staff", "2026-08-16 22:50", "[画像]"],
    ["staff", "2026-08-16 22:50", "（室内イメージ）\n" + P],
    ["staff", "2026-08-16 22:50", "🌟〇〇 0103\n（オススメポイント）\n・家賃60,000円・管理費3,000円（合計63,000円）\n・リノベーション物件（室内綺麗です！）\n・敷金礼金なしのため初期費用をかなり抑えてご入居頂けます！！"],
    ["staff", "2026-08-16 22:54", "地域のご条件広げさせて頂いたところ1件かなりオススメのお部屋御座いました！！\n〇〇のお部屋となりますがこちらのお部屋如何でしょうか😊！！\nリノベーションされている為設備も新しく室内綺麗なお部屋となります😌！！"],
    ["customer", "2026-08-16 23:04", "ありがとうございます。\nとても魅力的ですが、〇〇までだと思っています。\n他なら〇〇や〇〇に近くがあれば嬉しいです"],
  ] },
  { id: "ですが＋というのが気になります（08-17・見積書の後）", expect: "concern", why: /懸念/, rows: [
    ["staff", "2026-08-17 13:41", "[画像]"],
    ["staff", "2026-08-17 13:41", "（室内イメージ）\n" + H],
    ["staff", "2026-08-17 13:41", "🌟〇〇 201\n敷金礼金なし・家賃5万円台で初期費用１０万円以内の〇〇さんにかなりオススメ出来るお部屋となります！！\n（オススメポイント）\n・家賃54,000円・管理費6,000円（合計60,000円）\n🌟最大限割引しました初期費用の御見積書同封させて頂きました！"],
    ["staff", "2026-08-17 13:43", "〇〇さん\n大阪市全域からお引越し費用10万円以内でご入居可能なお部屋探させていただき1件募集中でしたのでお送りさせていただきました😊！！\nご費用面含めお気に召されましたらお部屋のご案内もさせていただきます！！\nお手隙の際にご査収ください！！"],
    ["customer", "2026-08-17 17:27", "ありがとうございます。\nとても広いお部屋ですが、〇〇区というのが気になります"],
  ] },
  { id: "めっちゃいい＋けど＋引っかかって（10-19）", expect: "concern", why: /懸念/, rows: [
    ["staff", "2026-10-19 14:21", "お送りさせて頂きましたお部屋の中でも特に〇〇 402号室が新築・バス・トイレ別で、〇〇さんにかなりオススメ出来るお部屋となります😊！！\n〇〇さんお気に召されましたお部屋ご都合よろしいお日にちにご案内させて頂きます！！\nお気軽にお申し付けください😌！！"],
    ["customer", "2026-10-19 18:09", "全部見て今日中にまた連絡します！"],
    ["staff", "2026-10-19 18:33", "はい😊！！\nごゆっくりご確認頂けますと幸いです！！\n〇〇さん気になる点出てきましたら何時でもお気軽にご連絡ください😌！！"],
    ["customer", "2026-10-19 18:54", "〇〇402めっちゃいいんですけど入居可能日が引っかかってまして。"],
  ] },
  { id: "お客様が送った物件の URL（11-06・6時間で区切った番）", expect: "other", why: /URL/, rows: [
    ["staff", "2026-11-05 17:51", "ご条件お送り頂きありがとうございます😊！！\n〇〇駅までアクセス20分圏内・家賃9〜12万円・リビング広めの1LDKもしくは2LDKで、〇〇さんにオススメできるお部屋をピックアップしてお送りさせて頂きます！！"],
    ["staff", "2026-11-05 18:08", "〇〇さんご満足頂くお部屋が見つかるまでお部屋探し全力でサポートさせて頂きます！！"],
    ["customer", "2026-11-06 10:45", "〇〇 1階\n" + P + "\nby SUUMO\n間取りはこんな感じめっちゃいいです！\nただ、一階というのが、、、💦"],
    ["customer", "2026-11-06 10:50", "〇〇 1階\n" + P2 + "\nby SUUMO\nこれも、一階、、、"],
  ] },
  { id: "綺麗でいい＋のですが＋気まずい＋ここ以外で（11-26）", expect: "condition_change", why: /以外/, rows: [
    ["staff", "2026-11-26 12:13", "[画像]"],
    ["staff", "2026-11-26 12:13", "（室内イメージ）\n" + H],
    ["staff", "2026-11-26 12:13", "🌟〇〇 1203号室\n1件新着で〇〇さんにかなりオススメ出来るお部屋が募集に出ました！！"],
    ["staff", "2026-11-26 12:17", "お送りさせていただきましたお部屋の中でも特に〇〇さんにオススメ出来るお部屋となります！！\nお気に召されましたらご都合よろしいお日にちにお部屋ご案内させて頂きます！！\nお手隙の際にご査収ください😌！！"],
    ["customer", "2026-11-26 13:33", "〇〇の物件キッチンとか綺麗でいいのですが、職場の近く過ぎて気まずいのでここ以外で見たいです！"],
  ] },
  { id: "見積の頼み（12-09・評価の語なし）", expect: "other", why: /見積/, rows: [
    ["staff", "2026-12-08 18:24", "〇〇さん\nお待たせいたしました！！\n〇〇駅付近周辺全域から〇〇さんにオススメできる家賃3.5万〜6万円程のお部屋ピックアップさせて頂きました😊！！\nお手隙の際にご査収ください😌！！"],
    ["staff", "2026-12-08 18:28", "🌟〇〇 0402号室\n敷金礼金なし・家賃管理費込59,000円で、〇〇さんにかなりオススメ出来るお部屋となります！！"],
    ["staff", "2026-12-08 18:29", "最寄り駅〇〇駅となりますがこちらのお部屋如何でしょうか！！\nお送りさせて頂きましたお部屋の中でも特に〇〇 0402号室が敷金礼金なしで初期費用を抑える事ができ、〇〇さんにかなりオススメ出来るお部屋となります😊！！\nお手隙の際にご査収ください😌！！"],
    ["customer", "2026-12-08 18:40", "ピックアップされてるとこから温水洗浄便座付きの部屋ありますか？"],
    ["customer", "2026-12-09 02:47", "[画像] 【物件の資料】 物件名：〇〇"],
    ["customer", "2026-12-09 02:47", "こちら見積も見たいです！"],
  ] },
  { id: "〜がよくて（08-26・行の終わり）", expect: "condition_change", why: /条件/, rows: [
    ["staff", "2026-08-26 14:48", "お送りさせて頂きましたお部屋の中でも特に〇〇201が敷金礼金なしで初期費用を抑えられ、〇〇さんにかなりオススメ出来るお部屋となります！！\n現在空室のため9月入居にも対応可能です！！\nお気に召されましたらお部屋のご案内もさせていただきます！！"],
    ["customer", "2026-08-26 14:58", "今どきの綺麗な部屋がよくて"],
    ["customer", "2026-08-26 14:58", "[画像] 初期費用 〇〇"],
  ] },
  { id: "条件の箇条書き＋探していただきたい（10-27）", expect: "condition_change", why: /条件/, rows: [
    ["staff", "2026-10-27 17:17", "（室内イメージ）\n" + H],
    ["staff", "2026-10-27 17:17", "🌟〇〇 312号室\n1件新着で〇〇さんにかなりオススメ出来るお部屋が募集に出ました！！\nフルリノベーション済みで、システムキッチン・浴室・トイレも入替済みとなっております！！"],
    ["customer", "2026-10-27 17:18", "・2人入居可\nまたは\n・ルームシェア可\n・犬1匹あり\n・初期費用10万円〜13万円ほど くらい\n・〇〇駅、〇〇駅が最寄り\n・12月1日くらいから入居できる\n上記に当てはまるような物件を探していただきたいです\n雰囲気的には〇〇や〇〇が好きです"],
  ] },
  { id: "できれば〜避けたい＋大満足（09-01）", expect: "condition_change", why: /条件/, rows: [
    ["staff", "2026-09-01 18:19", "🌟〇〇 405\n家賃管理費込98,000円・敷金礼金なし、〇〇さんにかなりオススメ出来るお部屋となります！！"],
    ["staff", "2026-09-01 18:23", "お送りさせて頂きましたお部屋の中でも特に〇〇405が敷金礼金なしで初期費用を抑えられ、〇〇さんにかなりオススメ出来るお部屋となります！！\n〇〇さんお気に召されましたらご都合よろしいお日にちにお部屋ご案内させて頂きます😊！！"],
    ["customer", "2026-09-01 18:44", "できれば押入れなども和室の味が残っているものは避けたいなとおもっておりまして、、、\n鉄骨であったり、水回りが綺麗なところは大満足です！\nわがままですみません🙇‍♀️"],
  ] },
  { id: "できれば〜のような〜マンションでお願いしたい（12-04）", expect: "condition_change", why: /条件/, rows: [
    ["customer", "2026-12-04 16:24", "探して頂くことは可能でしょうか？\n家賃は管理費共益費込みで15万以内であれば嬉しいです！！"],
    ["staff", "2026-12-04 16:34", "かしこまりました！！\n家賃管理費込み15万以内の2LDKで、〇〇さんにオススメできるお部屋を大阪市内の幅広い沿線からピックアップしてお送りさせて頂きます😊！！"],
    ["customer", "2026-12-04 16:35", "ありがとうございます😊\nできれば〇〇のような綺麗めのマンションでお願いしたいです💦"],
  ] },
];

console.log("読み違い 11番: off は今のまま（前向き×必須）・on で前向きでなくなり必須が外れる");
for (const m of MISSES) {
  it(m.id, () => {
    const off = withGuard(false, () => readTurn(m.rows))!;
    const on = withGuard(true, () => readTurn(m.rows))!;
    eq(off.input.customer, "positive", "off のお客様の読み（今の読み違いが写せているか）");
    eq(off.verdict.level, "must", "off の訴求");
    eq("positiveGuard" in off.input, false, "off は印の元を持たない（入力は今と1字も同じ）");
    eq(on.input.customer, m.expect, "on のお客様の読み");
    ok(on.verdict.level !== "must", `on で必須が外れる（${on.verdict.level}）`);
    ok(m.why.test(String(on.input.positiveGuard ?? "")), `理由 ${String(on.input.positiveGuard)}`);
    // 場面・部屋の読みは変えない（お客様の読みだけ）
    eq([on.input.scene, on.input.room, on.input.viewingDelayed], [off.input.scene, off.input.room, off.input.viewingDelayed], "場面と部屋");
    // 決定論の方向にも必須の1文を足さない
    eq(withAppealDirection("お部屋をお送りする", on.verdict), "お部屋をお送りする", "方向に足さない");
  });
}

// ───── 本当に前向き 16番（本番の写し・伏せた）: on でも off と1字も同じ ─────
const POSITIVES = [
  "ならアネックスの方が気に入ってます！\nならアネックスの方が気に入ってます！",
  "ここもいいですね！！",
  "ここいいですね！",
  "〇〇とここ気になります！",
  "こちらも気になります",
  "〇〇のとこめっちゃいいですね",
  "すいません\nこの写真のがいいかもです！",
  "こちらかなりいいですね、、、\nいったん保留で！",
  "ここもよさそうです！",
  "今送っていただいてるおうち全部いい感じです(うるうる) 全部管理費10,000円台なので家見て次第もあるかもですが、初期費用含めお得に入居できれば1番いいなと(T ^ T)\nここはエアコンないですよね！",
  "今のところここがいいかもです！",
  "お世話になっております。\nどれもいい感じの物件なんですが実際に見て決めたいです。",
  "ありがとうございます！\n〇〇気になります！",
  "こちら気になります",
  "おおきに〇〇気になります！",
  "めっちゃいいですね( ᴖ ̫ᴖ)و🎶",
];
// 前向きの文なのに歯止めの語に似ている文（作った文・ここで前向きのままであること＝誤って必須を外さない）
const LOOKALIKES = [
  "いいですね！できれば〇〇駅で待ち合わせでお願いします",
  "ここいいですね！できれば見積もお願いします",
  "こちら気になります！見積お願いします",
  "ここ以外は完璧です！すごく良いですね",
  "こちらのお部屋がよくて、すごく気に入りました",
  "天井が高くて素敵です！",
  "素敵ですね！できれば土曜日の午後でお願いします",
  "最高です！ここに住みたいです",
  "綺麗ですね！気に入りました",
  "いいですね！他の物件も見たいです",
  // 決め 34c4e0e6（12/24 竹内さん）: こちらが送った物件を送り返して「ここが気になってます」＝内覧へ（前向きのまま）
  "ここが気になってます！",
];
console.log("本当に前向き 16番と似た文: on でも off と1字も同じ");
for (const text of [...POSITIVES, ...LOOKALIKES]) {
  it(`前向きのまま: ${text.replace(/\n/g, " ").slice(0, 28)}`, () => {
    eq(appraisalGuardOf(text, STAFF_RECOMMEND), null, "歯止めは効かない");
    const rows: Array<[string, string, string]> = [["staff", "2026-12-20 12:00", STAFF_RECOMMEND], ["customer", "2026-12-20 12:30", text]];
    const off = withGuard(false, () => readTurn(rows));
    const on = withGuard(true, () => readTurn(rows));
    eq(JSON.stringify(on), JSON.stringify(off), "on と off が同じ");
  });
}
it("こちらが送った物件の URL を貼り直して「ここいいですね」は前向きのまま（お客様が見つけた URL だけ数える）", () => {
  const rows: Array<[string, string, string]> = [["staff", "2026-12-20 12:00", "（室内イメージ）\n" + P], ["staff", "2026-12-20 12:00", STAFF_RECOMMEND], ["customer", "2026-12-20 12:30", P + "\nここいいですね！"]];
  eq(customerSentUrls(P + "\nここいいですね！", "（室内イメージ）\n" + P), []);
  const on = withGuard(true, () => readTurn(rows))!;
  eq(on.input.customer, "positive"); eq(on.verdict.level, "must");
  // 別の URL（お客様が見つけた物件）なら読み直す
  eq(customerSentUrls(P2 + "\nここいいですね！", "（室内イメージ）\n" + P), [P2]);
});

console.log("前向き以外の読みは触らない（歯止めは前向きの番だけ）");
it("質問（「綺麗ですが、駐車場ってありますか？」）は質問のまま・内覧の希望は内覧の希望のまま", () => {
  for (const [text, kind] of [["綺麗ですが、駐車場ってありますか？", "question"], ["綺麗ですけど駅から遠いのが気になります、内覧できますか？", "viewing_wish"]] as const) {
    const rows: Array<[string, string, string]> = [["staff", "2026-12-20 12:00", STAFF_RECOMMEND], ["customer", "2026-12-20 12:30", text]];
    const off = withGuard(false, () => readTurn(rows))!;
    const on = withGuard(true, () => readTurn(rows))!;
    eq(off.input.customer, kind, `off ${text}`);
    eq(JSON.stringify(on), JSON.stringify(off), `on と off が同じ ${text}`);
  }
});
it("customerKind を渡す口（generate-reply の形）でも同じ: 前向き（positive）と渡された懸念の文だけ読み直す", () => {
  const msgs = toMsgs([["staff", "2026-12-20 12:00", STAFF_RECOMMEND], ["customer", "2026-12-20 12:30", "とても広いお部屋ですが、〇〇区というのが気になります"]]);
  const off = withGuard(false, () => buildAppealInput({ msgs, aixLogs: [], customerKind: "positive" }));
  const on = withGuard(true, () => buildAppealInput({ msgs, aixLogs: [], customerKind: "positive" }));
  eq([off.customer, resolveAppealTiming(off).level], ["positive", "must"]);
  eq([on.customer, resolveAppealTiming(on).level], ["concern", "avoid"]);
  // 返信生成の口が別の読み（thinking）を渡した時は触らない
  const th = withGuard(true, () => buildAppealInput({ msgs, aixLogs: [], customerKind: "thinking" }));
  eq([th.customer, "positiveGuard" in th], ["thinking", false]);
});

console.log("順番（1つの文に複数の型がある時）");
it("この部屋以外を探して（condition_change）は懸念（concern）より先・お客様が送った URL は全部より先", () => {
  eq(appraisalGuardOf("とても魅力的ですが、〇〇までだと思っています。\n他なら〇〇に近くがあれば嬉しいです")?.customer, "condition_change");
  eq(appraisalGuardOf("とても魅力的ですが、〇〇までだと思っています。")?.customer, "concern");
  eq(appraisalGuardOf(P + " 気に入ったところがありませんでした", "")?.why, "お客様が送った物件（URL）");
  eq(appraisalGuardOf("気に入った物件がありませんでした。他なら〇〇であれば")?.customer, "other");
});
it("見積の頼みは評価・興味の語がある時は読み直さない（10/07 チンシャンの決め＝見積書の約束の時も締めの訴求を落とさない）", () => {
  eq(appraisalGuardOf("こちら見積も見たいです！")?.customer, "other");
  eq(appraisalGuardOf("いいですね！見積も見たいです"), null);
  eq(appraisalGuardOf("こちら気になります、見積お願いします"), null);
  eq(appraisalGuardOf("内覧の前に見積もお願いします"), null);
});

console.log("悪い入力");
it("空・null・空白だけ・形の違う値は読み直さない（投げない）", () => {
  for (const bad of [null, undefined, "", "   ", "\n\n"]) eq(appraisalGuardOf(bad as string | null | undefined, undefined), null, `入力 ${JSON.stringify(bad)}`);
  eq(customerSentUrls(null, null as unknown as string), []);
  eq(conditionListAsked(null as unknown as string), false);
  const empty = withGuard(true, () => buildAppealInput({ msgs: [], aixLogs: [], customerKind: null }));
  eq([empty.customer, "positiveGuard" in empty], ["other", false]);
});
it("箇条書きが1行だけ・探しての頼みが無い箇条書きは条件の箇条書きにしない", () => {
  eq(conditionListAsked("・犬1匹あり\n上記に当てはまるような物件を探していただきたいです"), false);
  eq(conditionListAsked("・ここが良い\n・あそこも良い"), false);
  eq(conditionListAsked("・犬1匹あり\n・駅徒歩10分\n探していただきたいです"), true);
});
it("正規表現の自己点検: 当たるべき文に当たり、当たらない文に当たらない（空振りの試験にしない）", () => {
  ok(APPRAISAL_NEGATED_RE.test("気に入った物件がありませんでした") && !APPRAISAL_NEGATED_RE.test("気に入ってます！") && !APPRAISAL_NEGATED_RE.test("気に入りました"), "否定");
  ok(APPRAISAL_CONCERN_RE.test("広いお部屋ですが、〇〇区というのが気になります") && !APPRAISAL_CONCERN_RE.test("〇〇とここ気になります！") && !APPRAISAL_CONCERN_RE.test("どれもいい感じの物件なんですが実際に見て決めたいです。"), "懸念");
  ok(APPRAISAL_CONDITION_RE.test("今どきの綺麗な部屋がよくて") && !APPRAISAL_CONDITION_RE.test("今どきの綺麗な部屋がよくて、ここに決めたいと思いました"), "「がよくて」は行の終わりだけ（文の途中の「がよくて、」は数えない）");
  ok(!APPRAISAL_CONDITION_RE.test("こちらのお部屋がよくて、すごく気に入りました") && !APPRAISAL_CONDITION_RE.test("いいですね！できれば〇〇駅で待ち合わせでお願いします"), "条件に当たらない文");
  ok(APPRAISAL_ALTERNATIVE_RE.test("ここ以外で見たいです") && !APPRAISAL_ALTERNATIVE_RE.test("ここ以外は完璧です"), "この部屋以外");
  ok(ESTIMATE_REQUEST_RE.test("こちら見積も見たいです！") && !ESTIMATE_REQUEST_RE.test("御見積書ありがとうございます"), "見積の頼み");
});

console.log("つながり（スイッチの名簿・段の口・印）");
it("スイッチは段の名簿に既定 off で1行・読むのは appeal-timing の staged-global の口だけ", () => {
  const rows = STAGED_SWITCHES.filter((s) => s.name === SW);
  eq(rows.length, 1, "名簿の行"); eq(rows[0].defaultStage.kind, "off", "既定");
  const src = readFileSync(join(__dirname, "..", "appeal-timing.ts"), "utf8");
  const reads = [...src.matchAll(/stagedOnGlobal\(\s*"APPEAL_POSITIVE_GUARD"/g)].length;
  eq(reads, 1, "appeal-timing の読みの口");
  ok(!/from\s+"\.\/switch-stage"/.test(src), "appeal-timing は switch-stage を import しない（画面の束に node:async_hooks を入れない＝12/18 のビルドの落ち）");
  ok(!/env\.APPEAL_POSITIVE_GUARD/.test(src), "env を直に読まない（段で読む・竹内さん 11/27）");
  eq(withGuard(false, () => appealPositiveGuardOn()), false, "off");
  eq(appealPositiveGuardOn({ [SW]: "on" }), true, "env の on");
});
it("buildAppealInput の中で: お客様の読みの後・取り消しの読みの前・前向きの番だけで歯止めを呼ぶ（形の点検）", () => {
  const src = readFileSync(join(__dirname, "..", "appeal-timing.ts"), "utf8");
  const body = src.slice(src.indexOf("export function buildAppealInput("), src.indexOf("export function resolveDelayKind("));
  const iChain = body.indexOf('else customer = "other";');
  const iGuard = body.search(/if \(customer === "positive" && appealPositiveGuardOn\(\)\) \{/);
  const iCancel = body.indexOf("const viewingCancelled = VIEWING_CANCEL_RE.test(turnText);");
  ok(iChain > 0 && iGuard > iChain && iCancel > iGuard, `順番 chain=${iChain} guard=${iGuard} cancel=${iCancel}`);
  // 自己点検: 歯止めの行が無い本文では見つからない（上の検索が空振りでないこと）
  ok(body.replace(/if \(customer === "positive" && appealPositiveGuardOn\(\)\) \{/, "").search(/if \(customer === "positive" && appealPositiveGuardOn\(\)\) \{/) < 0, "自己点検");
});
it("印: 試験の物差しの表（SWITCH_TARGET_MARK）と brain-core の印が同じ名で、入力の positiveGuard から付く", () => {
  eq(SWITCH_TARGET_MARK[SW], "appeal_positive_guard");
  const core = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8");
  // 2026-12-27 統括役（合流 8c2469bf5 の tsc の直し）: brain-core の大きな関数に if を1行足すと tsc が TS2563（型の流れの解析の上限）で落ちた。
  //   印は入れ物（materialMarks）を作る式に混ぜる（分かれ道は appeal-timing.appealPositiveGuardMark・brain-core は値を渡すだけ）
  const decl = core.split(/\r?\n/).find((l) => l.includes("const materialMarks: Record<string, number> =")) ?? "";
  ok(decl.includes("...appealPositiveGuardMark(appealTiming)"), "brain-core の入れ物を作る式に印が混ざっていない");
  const ifLine = /if \(appealTiming\?\.input\.positiveGuard\)/;
  ok(!ifLine.test(core), "brain-core に印の if の行がある（TS2563）");
  // 自己点検: 前の形（if の1行）なら上の検査が止める
  ok(ifLine.test("  if (appealTiming?.input.positiveGuard) materialMarks.appeal_positive_guard = 1;"), "自己点検（if の行）");
  // 入れ物を作る式は appealTiming を決めた後にある（const の前に読まない）
  ok(core.indexOf("const appealTiming = ") > 0 && core.indexOf("const appealTiming = ") < core.indexOf("...appealPositiveGuardMark(appealTiming)"), "appealTiming の後");
  // 印の値: 読み直した番だけ 1・それ以外は空（off・null・理由なし）
  eq(appealPositiveGuardMark({ input: { positiveGuard: "concern" } }), { appeal_positive_guard: 1 });
  eq(appealPositiveGuardMark({ input: { positiveGuard: null } }), {});
  eq(appealPositiveGuardMark({ input: {} }), {});
  eq(appealPositiveGuardMark(null), {});
  eq(appealPositiveGuardMark(undefined), {});
});

console.log("全部の記録の監査（scripts/audit-appeal-positive-guard.ts）の部品");
it("重い読みは JST 22時〜翌9時だけ（21:59 と 9:00 は流さない）", () => {
  const at = (hhmm: string) => Date.parse(`2026-12-27T${hhmm}:00+09:00`);
  eq([heavyReadOk(at("21:59")), heavyReadOk(at("22:00")), heavyReadOk(at("08:59")), heavyReadOk(at("09:00")), heavyReadOk(at("13:00"))], [false, true, true, false, false]);
});
it("子の候補②の探す約束の文: 「オススメできるお部屋を…ピックアップしてお送りさせて頂きます」は約束・🌟／ご査収の文は物件を見せた文", () => {
  eq(isSearchPromiseText("かしこまりました！！\n家賃管理費込み15万以内の2LDKで、〇〇さんにオススメできるお部屋を大阪市内の幅広い沿線からピックアップしてお送りさせて頂きます😊！！"), true);
  eq(isSearchPromiseText(STAFF_RECOMMEND), false);
  eq(isSearchPromiseText("〇〇周辺全域からお部屋ピックアップさせて頂きました😊！！\nお手隙の際にご査収ください😌！！"), false);
  for (const bad of [null, undefined, ""]) eq(isSearchPromiseText(bad), false, `入力 ${JSON.stringify(bad)}`);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { for (const f of failures) console.log(" - " + f); process.exit(1); }
