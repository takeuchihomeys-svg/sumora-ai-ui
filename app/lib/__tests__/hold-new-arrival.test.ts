// npx tsx app/lib/__tests__/hold-new-arrival.test.ts
// 竹内さんの決め 470df100（12/23）: 保留の番の「引き続き新着で〜お送り」は送った部屋が刺さっていない時だけ。
// 実物（本番 30日の「返信:検討中・一時保留」・型G の外れ・名前は伏せた・新しい順）をそのまま使う。
import {
  readHoldPierce, holdTurnText, pierceEvidenceOf, holdNewArrivalBrainText, holdNewArrivalDirectionSuffix, holdNewArrivalWriterNote,
  HOLD_NEW_ARRIVAL_LINE, HOLD_NA_HEAD, holdNewArrivalOn, type HoldMsg,
} from "../hold-new-arrival";
import { decidedTurnCloseLine } from "../decided-turn-close";
import { CONSIDERING_CLOSE_DIRECTION } from "../takeuchi-reply-form-r13";

let pass = 0, fail = 0;
function t(name: string, fn: () => void) {
  try { fn(); pass++; console.log(`ok - ${name}`); } catch (e) { fail++; console.log(`NG - ${name}: ${e instanceof Error ? e.message : e}`); }
}
function eq<T>(a: T, b: T, msg = "") { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${msg} got ${JSON.stringify(a)} want ${JSON.stringify(b)}`); }
const c = (text: string, at: string): HoldMsg => ({ sender: "customer", text, created_at: at });
const s = (text: string, at: string): HoldMsg => ({ sender: "staff", text, created_at: at });

// ── 実物 d3f3003e（12/19・竹内さんの手打ちは新着の一言を足した・AI は2文で閉じた） ──
const d3f: HoldMsg[] = [
  c("お返事できてなくてすみません！\n彼女とも一緒に見てみて、\nまた他の物件もサイトで見た中で気になるものがあれば随時連携させていただきます🙇", "2026-12-19T09:47:00Z"),
  s("お送りさせて頂きましたお部屋の中でも特にドゥエリング森小路 603号室が、2018年2月築で築年数浅く、京阪本線 森小路駅8分の家賃管理費込95,000円で、〇〇さんにかなりオススメ出来るお部屋となります😊！！\nお仕事終わりのお手隙の際にご査収ください😌！！", "2026-12-16T07:00:00Z"),
  s("🌟ドゥエリング森小路 603号室\n家賃管理費込95,000円・1LDKで、〇〇さんにかなりオススメ出来るお部屋となります！！", "2026-12-16T06:59:30Z"),
  s("（室内イメージ）\nhttps://www.homes.co.jp/chintai/room/0000/", "2026-12-16T06:59:20Z"),
  s("[画像]", "2026-12-16T06:59:10Z"),
  c("ありがとうございます！\n仕事終わりに拝見させていただきます！", "2026-12-16T06:57:00Z"),
  s("〇〇さん\nお待たせいたしました！！\n阿波座・西長堀・桜川・谷町四丁目・九条・堺筋本町周辺と京阪本線 の森小路駅〇〇さん達にオススメできる1LDKのお部屋ピックアップさせて頂きました！！\nお手隙の際にご査収ください😌！！", "2026-12-16T06:52:30Z"),
  s("[画像]", "2026-12-16T06:52:00Z"),
];
// ── 実物 cc5c9d1e（12/18 内覧の後・人は「引き続きオススメできるお部屋もピックアップ」を足した・内覧の前の「見に行きたい」は数えない） ──
const cc5View: HoldMsg[] = [
  c("お世話になっております。\n本日は本当にありがとうございました！\n即決できず申し訳ありませんでした。\n宜しくお願い致します！", "2026-12-18T10:25:19Z"),
  s("〇〇さん\n本日お時間頂きありがとうございました！！\nウェルスクエア江坂Ⅱ407号室の初期費用確認でき次第最大限割引させていただいたお見積書お送りさせていただきます😊！！", "2026-12-18T10:23:00Z"),
  s("かしこまりました！！\nお気をつけてお越しください！！", "2026-12-18T07:00:00Z"),
  c("あと五分で到着します", "2026-12-18T06:58:00Z"),
  c("宜しくお願い致します！", "2026-12-18T03:32:00Z"),
  s("かしこまりました！！\nお送りした2件もあわせてご案内させていただきます！！", "2026-12-18T03:31:00Z"),
  c("こちらも見に行きたいです！", "2026-12-18T03:11:00Z"),
  s("〇〇さん\nお待たせいたしました！！\n福島・桜川・江坂・西中島南方周辺全域から、本日〇〇さんにオススメできる広めの1LDKのお部屋2件ピックアップさせて頂きました😊！！", "2026-12-18T02:17:00Z"),
];
// ── 同じ会話 12/19（御見積書の後の「しっかりと検討します」・直前の文に新着の約束がある＝足さない） ──
const cc5Est: HoldMsg[] = [
  c("ありがとうございます😭\nしっかりと検討します！！", "2026-12-19T11:24:00Z"),
  s("〇〇さん\nお待たせいたしました！！\n昨日ご内覧いただきましたウェルスクエア江坂Ⅱ 407号室の最大限割引させていただいたお見積書をお送りさせていただきました😊！！\nお手隙の際にご査収ください！！\n新着でオススメ出来るお部屋もピックアップさせていただきます！！", "2026-12-19T09:07:00Z"),
  s("【ウェルスクエア江坂Ⅱ 407号室】\n初期費用さらに\n🌟70,000円割引させて頂き\n初期費用：205,550円", "2026-12-19T09:05:30Z"),
  s("[画像]", "2026-12-19T09:05:00Z"),
  c("どうぞ宜しくお願い致します！！", "2026-12-18T10:29:00Z"),
  s("全然大丈夫です！！\n〇〇さんのご都合に合わせてじっくりご検討ください😌！！\n引き続きオススメできるお部屋もピックアップさせていただきます😊！！", "2026-12-18T10:27:00Z"),
  ...cc5View, // 内覧の後の「即決できず」から前
];
// ── 実物 a59bedf9（12/22・「こちらが1番ありです…の順で検討したいです」＝刺さっている・AI は新着の1文を足した） ──
const a59: HoldMsg[] = [
  c("ガーデンコート桜川\nゼウス桜川プレミアム\nワイズコート難波イースト\nセレニテ桜川駅前プレミア\nタイホウハイツ敷津四番館\nの順で検討したいです🙇🏻‍♀️", "2026-12-22T10:12:40Z"),
  c("ありがとうございます！お送り頂いた中だとこちらが1番ありです！オール電化でWiFi込なのありがたいですね...", "2026-12-22T10:12:10Z"),
  s("お送りさせて頂きましたお部屋の中でも特にセレニテ桜川駅前プレミア 0308号室が2021年1月築で築年数浅く、リビング約10帖の広めの1LDK・家賃管理費込120,200円で、〇〇さんにかなりオススメ出来るお部屋となります！！\nお手隙の際にご査収ください😌！！", "2026-12-22T09:11:30Z"),
  s("🌟セレニテ桜川駅前プレミア 0308号室", "2026-12-22T09:11:00Z"),
  s("〇〇さん\nお待たせいたしました！！\n桜川・難波・大国町・谷町九丁目周辺全域から〇〇さんにオススメできる広めの1LDKのお部屋ピックアップさせて頂きました😊！！", "2026-12-22T09:07:00Z"),
];
// ── 実物 2cc8695b（12/14 内覧の後「とてもいい部屋でした！また連絡します」＝刺さっている・人は新着を足さない） ──
const c2c: HoldMsg[] = [
  c("前もドタキャンしたのにありがとうございます、、\nとてもいい部屋でした！\nまた連絡しますよろしくお願いします🙇‍♂️", "2026-12-14T09:07:00Z"),
  s("〇〇さん\n本日お時間頂きありがとうございました！！\nお部屋お気に召されましたらお申込しお部屋抑えさせて頂きます😊！！\nお気軽にお知らせください！！", "2026-12-14T08:51:00Z"),
];
// ── 実物 a3cc571e（12/05 ご自分で選んだ物件の URL を送った後の「内見ないときついんで…検討します」＝刺さっている） ──
const a3c: HoldMsg[] = [
  c("かしこまりました\nちょっと内見ないときついんで\nそれも踏まえて\n検討します！", "2026-12-05T09:08:00Z"),
  s("〇〇さん\nお世話になっております！！\n募集状況再度確認させていただきましたが、現在募集中のお部屋105号室の1部屋のみとなります！！", "2026-12-05T02:29:00Z"),
  c("ラムールサイトだと入居即のところもあるんですが\n空いてるのは2月末ごろのこの部屋だけですか？", "2026-12-04T15:51:00Z"),
  s("〇〇さん確認させていただきました！！\nラムール難波西現在募集中となります！！\n1月末空き予定、2月末頃ご入居可能となります！！", "2026-12-04T06:16:00Z"),
  c("ラムール難波西 1階\nhttps://suumo.jp/chintai/bc_0000/ by SUUMO", "2026-12-04T04:53:30Z"),
  c("あとでゆっくり確認します\nあと追加でなんですが\nここはあいてますか？", "2026-12-04T04:53:00Z"),
  s("お送りさせて頂きましたお部屋の中でも特にエスリード難波SOUTH 1001号室が、〇〇さんにオススメ出来るお部屋となります！！", "2026-12-04T02:52:00Z"),
];
// ── 実物 fd241181（12/11「すごくいいんですけど…西成区が引っかかって」＝打ち消し付きの好意は数えない） ──
const fd2: HoldMsg[] = [
  c("ありがとうございます！\n少し検討します🥲\nすごくいいんですけど\nやっぱり西成区ってのが引っかかって、、\nあと引越し時期ですがまだ確定ではないですが早くて3月頃になりそうです！", "2026-12-11T06:24:00Z"),
  s("〇〇さん\nお世話になっております！！\n1件新着で〇〇さん達にオススメ出来るお部屋が募集に出ました！！\n堺筋線 天下茶屋駅 徒歩8分の家賃管理費込130,000円となります！！", "2026-12-11T03:19:00Z"),
  s("🌟ファミールフタバ 601号室", "2026-12-11T03:16:00Z"),
];
const ON = { HOLD_NEW_ARRIVAL_PIERCE: "on" };

// ═══ off は空 ═══
t("off: スイッチ off は読みを使う口が何も出さない（decidedTurnCloseLine ③ も空・印なし）", () => {
  eq(holdNewArrivalOn({}), false);
  const marks: Record<string, number> = {};
  eq(decidedTurnCloseLine({ messages: d3f }, marks, {}), "");
  eq(Object.keys(marks).length, 0);
});

// ═══ 刺さっていない＝付ける ═══
t("d3f3003e（竹内さん 12/19）: 「彼女とも一緒に見てみて…気になるものがあれば随時連携」は保留・刺さっていない＝新着の一言を付ける", () => {
  const r = readHoldPierce({ messages: d3f });
  eq(r, { hold: true, state: "not_pierced", evidence: "", alreadySaid: false });
  const b = holdNewArrivalBrainText(r);
  if (!b.includes(HOLD_NA_HEAD) || !b.includes(HOLD_NEW_ARRIVAL_LINE)) throw new Error(b);
  if (!/物件の追加提案・催促に当たらない/.test(b)) throw new Error("物件の追加提案に当たらない旨が無い");
  if (!/全力でサポート/.test(b) || !/状況で決める/.test(b)) throw new Error("全力サポートは状況で（a92b6655③）が無い");
  const marks: Record<string, number> = {};
  const line = decidedTurnCloseLine({ messages: d3f }, marks, ON);
  if (!line.includes(HOLD_NA_HEAD) || !marks.hold_new_arrival) throw new Error("③の行・印が無い");
});
t("cc5c9d1e（12/18 内覧の後「即決できず」）: 内覧で窓を切る＝内覧の前の「見に行きたい」は数えない・刺さっていない", () => {
  eq(readHoldPierce({ messages: cc5View }), { hold: true, state: "not_pierced", evidence: "", alreadySaid: false });
});
t("fd241181: 「すごくいいんですけど…引っかかって」は好意に数えない（刺さっていない）", () => {
  eq(readHoldPierce({ messages: fd2 }).state, "not_pierced");
});
t("cc5c9d1e 12/19: 直前の文にもう新着の約束がある＝足さない（noRepeat・もう言った事と食い違わない）", () => {
  const r = readHoldPierce({ messages: cc5Est });
  eq([r.state, r.alreadySaid], ["not_pierced", true]);
  eq(holdNewArrivalBrainText(r), "");
  eq(holdNewArrivalDirectionSuffix(r), "");
  eq(holdNewArrivalWriterNote(r, false), "");
});

// ═══ 刺さっている＝付けない ═══
t("a59bedf9（12/22）: 「こちらが1番ありです…の順で検討したいです」＝刺さっている・新着の一言は付けない", () => {
  const r = readHoldPierce({ messages: a59 });
  eq([r.state, r.evidence], ["pierced", "1番あり"]);
  const b = holdNewArrivalBrainText(r);
  if (!/付けない/.test(b) || b.includes(HOLD_NEW_ARRIVAL_LINE)) throw new Error(b);
  eq(holdNewArrivalDirectionSuffix(r), "");
  if (!/書かない/.test(holdNewArrivalWriterNote(r, false))) throw new Error("書き手の注記が無い");
});
t("2cc8695b（内覧の後「とてもいい部屋でした！また連絡します」）＝刺さっている", () => {
  eq(readHoldPierce({ messages: c2c }).state, "pierced");
});
t("a3cc571e: ご自分で選んだ物件（URL）を送った後の保留＝刺さっている（「内見ないときつい」は好意に数えない）", () => {
  const r = readHoldPierce({ messages: a3c });
  eq([r.state, r.evidence], ["pierced", "ご自分で選んで送った物件"]);
  eq(pierceEvidenceOf("ちょっと内見ないときついんで"), "");
});

// ═══ 好意の読みの細部 ═══
t("条件の「気になるものがあれば」・心配の「日当たりが気になります」・「内覧できない」は好意でない／「ここ気になります」「いいですね」「有力」は好意", () => {
  eq(pierceEvidenceOf("気になるものがあれば随時連携させていただきます"), "");
  eq(pierceEvidenceOf("日当たりが少し気になります"), "");
  eq(pierceEvidenceOf("内覧できないのは残念です"), "");
  if (!pierceEvidenceOf("ここ気になります！")) throw new Error("ここ気になります");
  if (!pierceEvidenceOf("めっちゃいいですね")) throw new Error("いいですね");
  if (!pierceEvidenceOf("今のとこワイズコート難波イーストが有力かなあと思っています")) throw new Error("有力");
  if (!pierceEvidenceOf("この中でしたら堺筋本町かスプランディッド城東関目がいいなぁと思いました")) throw new Error("がいいなぁ");
  if (!pierceEvidenceOf("こちらの初期費用を見積もりしていただきたいです。")) throw new Error("見積の依頼");
});

// ═══ 保留の読み（入れない番） ═══
t("保留の言い方: 検討します・ゆっくり見てみます・即決できず・一旦〜みてみます（改行をまたぐ）・後ほど確認致します は保留", () => {
  for (const x of ["検討してみます。", "ありがとうございます。\nゆっくり見てみます。", "即決できず申し訳ありませんでした。", "一旦Googleで周辺になにあるか\nみてみます", "ありがとうございます。\n後ほど確認致します。"]) {
    if (!holdTurnText(x)) throw new Error(x);
  }
});
t("入れない番: 質問が主（他社の物件も可能なのでしょうか？）・探すのを止める・もっと探してと頼む・断り", () => {
  eq(holdTurnText("ありがとうございます。\n検討します。\nちなみになんですが他社が出してる物件も可能なのでしょうか？"), false);
  eq(holdTurnText("時間が無くなってしまって、すぐ引っ越せない状況になったので探してくださったのに申し訳ありません。また落ち着いたら連絡します"), false);
  eq(holdTurnText("検討します。他にも良いお部屋あれば探してください"), false);
  eq(holdTurnText("今回は見送りにします。また連絡します"), false);
});
t("許しを求める「相談してどうするか伝えさせて頂いてもよろしいでしょうか？」は質問ではない（保留）", () => {
  eq(holdTurnText("かしこまりました！\nまた相談してどうするか伝えさせていただいてもよろしいでしょうか？"), true);
});
t("画像を送った番・申込以降は読まない", () => {
  eq(readHoldPierce({ messages: d3f, hasImage: true }).hold, false);
  eq(readHoldPierce({ messages: d3f, postApply: true }).hold, false);
});
t("窓に新しいお部屋の束・内覧が無い（Q&A だけ・「募集に出ましたらお送り」の約束だけ）＝読めない（刺さっていないと言わない）", () => {
  const qa: HoldMsg[] = [c("検討します！", "2026-12-10T05:00:00Z"), s("〇〇さん\nペット可のお部屋もご紹介可能です！！\n新着で募集に出ましたらお送りさせて頂きます！！", "2026-12-10T04:00:00Z")];
  eq(readHoldPierce({ messages: qa }), { hold: true, state: null, evidence: "", alreadySaid: false });
});
t("直前のこちらの文が全部募集なしの報告＝読まない（unavailable-ack・CHECK_PARTIAL_ACK_CLOSE の番）", () => {
  const un: HoldMsg[] = [
    c("わかりました、また検討します", "2026-12-10T05:00:00Z"),
    s("〇〇さんお送り頂きましたシティエール東梅田につきまして募集状況確認させて頂きましたところ、現在募集に出ていないお部屋となっております！！", "2026-12-10T04:00:00Z"),
    ...d3f.slice(1),
  ];
  eq(readHoldPierce({ messages: un }).state, null);
});
t("2番手で申込中の番は読まない（SECOND_RANK_WAIT_CLOSE・fa3c2889 の番＝ピックアップの約束を付けない決めと食い違わない）", () => {
  const sr: HoldMsg[] = [
    c("別の物件にするか空き待ちにするか検討します", "2026-12-14T08:50:00Z"),
    s("〇〇さん\nかしこまりました！！\nスプランディッド難波2番手にてお申し込みさせていただきます！！", "2026-12-12T09:00:00Z"),
    ...d3f.slice(1),
  ];
  eq(readHoldPierce({ messages: sr }).state, null);
  const marks: Record<string, number> = {};
  if (decidedTurnCloseLine({ messages: sr }, marks, ON).includes(HOLD_NA_HEAD)) throw new Error("③が出た");
});

// ═══ 書き手の型の末尾・注記 ═══
t("書き手: 刺さっていない番は型（誘わず閉じる 2文）の末尾に決めの1文と「物件の追加の禁止に当たらない」を足す／型に足した番は注記を重ねない", () => {
  const r = readHoldPierce({ messages: d3f });
  const dir = CONSIDERING_CLOSE_DIRECTION + holdNewArrivalDirectionSuffix(r);
  if (!dir.startsWith(CONSIDERING_CLOSE_DIRECTION) || !dir.includes(HOLD_NEW_ARRIVAL_LINE)) throw new Error(dir);
  if (!/物件の追加」「具体アクション宣言」の禁止・避ける話題の物件追加提案に当たらない/.test(dir)) throw new Error("禁止とぶつけない旨が無い");
  eq(holdNewArrivalWriterNote(r, true), "");
  if (!holdNewArrivalWriterNote(r, false).includes(HOLD_NEW_ARRIVAL_LINE)) throw new Error("型に足さなかった番の注記が無い");
  eq(holdNewArrivalDirectionSuffix(null), "");
  eq(holdNewArrivalWriterNote(null, false), "");
});
t("お礼だけの番（58ae93f3「ありがとうございます😭」）は保留ではない＝③は出ない（CHECK_PARTIAL_ACK_CLOSE の番）", () => {
  eq(holdTurnText("ありがとうございます😭"), false);
});
// ── 試験の問題に当てて見つけた穴（12/23・正解と決めが食い違わない形に） ──
t("内覧の段取りの番（試験 q501「向かってたんですが…また改めてご連絡致します」・日程の変更）は保留ではない", () => {
  eq(holdTurnText("向かってたんですが、緊急で仕事に行かないといけなくなり、また改めてご連絡致します。\n申し訳ございません。"), false);
  eq(holdTurnText("内覧の日程はまた改めてご連絡します"), false);
  eq(holdTurnText("また改めてご連絡します"), true);
});
t("内覧が決まっている窓（待ち合わせ・日時つきのご案内）の後の保留＝刺さっている（内覧の予定）", () => {
  const r = readHoldPierce({ messages: [
    c("ありがとうございます。\nゆっくり考えます", "2026-12-10T10:00:00Z"),
    s("かしこまりました！！\n12/12 14:00にTOWAローゼンビル長堀 502号室 現地エントランスお待ち合わせで何卒よろしくお願い致します！！", "2026-12-10T09:00:00Z"),
    s("🌟エフアール城東中央 206号室\n家賃管理費込74,000円", "2026-12-09T04:34:00Z"),
  ] });
  eq([r.hold, r.state, r.evidence], [true, "pierced", "内覧の予定"]);
});
t("送った部屋の中から選んでいる（試験 q522「どこにするのか少し考えさせて」・q144「長居の方と悩んでいる」）＝刺さっている", () => {
  eq(pierceEvidenceOf("どこにするのか少し考えさせてください🙇"), "どこにする");
  eq(pierceEvidenceOf("ありがとうございます。\n長居の方と悩んでいるので検討させていただきます。").startsWith("悩んで"), true);
});
t("引越しがずっと先（試験 q599「引っ越しは来年度以降で検討」・年末に引っ越しは考えていない）は保留の締めの番ではない", () => {
  eq(holdTurnText("年末に引っ越しは考えていないので 引っ越しは来年度以降で検討しております"), false);
  eq(holdTurnText("少し検討します"), true);
});
t("刺さっていない番のブレインの1行: 返信の中の一言（two_stage の pickup にしない）・柔らかい一言はそのまま", () => {
  const r = readHoldPierce({ messages: d3f });
  const b = holdNewArrivalBrainText(r, ON);
  if (!/two_stage の pickup にはしない/.test(b)) throw new Error("two_stage にしない旨が無い");
  if (!/お気に召されましたらご案内 等）はそのまま＝この一言を足すだけ/.test(b)) throw new Error("柔らかい一言はそのままの旨が無い");
});

console.log(`\n${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
