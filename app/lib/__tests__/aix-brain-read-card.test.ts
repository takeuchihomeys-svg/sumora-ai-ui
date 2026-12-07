// app/lib/__tests__/aix-brain-read-card.test.ts — #827 AIX ボタンの文作りに渡すブレインの読みの札
import assert from "node:assert/strict";
import { aixBrainReadCard, aixReadSrcOf, aixBrainReadCardOn, aixReadCardAimsLiveOn, aixReadCardNarrowOn, cardLiveAimsUsed, trailingCustomerText } from "../aix-brain-read-card";

let pass = 0, fail = 0;
const t = (name: string, fn: () => void) => { try { fn(); pass++; console.log("  OK  " + name); } catch (e) { fail++; console.log("  NG  " + name + "\n      " + (e as Error).message); } };

t("既定 off", () => { assert.equal(aixBrainReadCardOn({}), false); assert.equal(aixBrainReadCardOn({ AIX_BRAIN_READ_CARD: "on" }), true); });
t("meta が無ければ空", () => { assert.equal(aixBrainReadCard(null), ""); assert.equal(aixBrainReadCard({}), ""); });
t("番の目的・狙い・仕込み・要点・駅が事実の行で出る・言い回しと種類は変えない但し書き", () => {
  const c = aixBrainReadCard({
    turn_aims_after: { turnAim: "空きの結果を伝える", midAim: "内覧の日程へ", plant: "1部屋のみ・申込で抑えてから内覧も可" },
    main_point: "空きと初期費用",
    apply_route: { node: "proposing", branch: null, substate: { id: "proposing_liked_one" } },
  });
  assert.match(c, /この番の目的: 空きの結果を伝える/);
  assert.match(c, /次の2〜3番の狙い: 内覧の日程へ/);
  assert.match(c, /先の番のための一言.*1部屋のみ/);
  assert.match(c, /要点: 空きと初期費用/);
  assert.match(c, /今の駅: proposing（細かい状態 proposing_liked_one）/);
  assert.match(c, /AIX の種類・ピッカー・確認の結果・金額・日程は変えない/);
});
t("仕込みに確認・約束が入っていたら渡さない（q065 の教訓）", () => {
  const c = aixBrainReadCard({ turn_aims_after: { turnAim: "入居日を答える", plant: "最速入居日は管理会社に確認してすぐ連絡する" } });
  assert.doesNotMatch(c, /管理会社に確認/);
  assert.match(c, /この番の目的/);
});
t("分かれ道の駅は 分: で出す", () => {
  assert.match(aixBrainReadCard({ apply_route: { node: "proposing", branch: "条件変更" } }), /今の駅: 分:条件変更/);
});
t("材料の要約は決まった計算で取る（答え漏れ・逆算・駅の状態・誘い・140字で切る）", () => {
  const long = "あ".repeat(200);
  const src = aixReadSrcOf({ blocks: [
    { key: "unanswered", text: "【まだ答えていない問い: 駐車場の空き】" },
    { key: "route_backplan", text: "入居 1/10 から逆算: 申込は 12/10 ごろ" },
    { key: "station_state", text: long },
    { key: "pickup_why", text: "使わない" },
  ], holdSoftNext: "検討の後に内覧の候補日を添える" })!;
  assert.equal(src.unanswered, "まだ答えていない問い: 駐車場の空き");
  assert.match(src.backplan!, /逆算/);
  assert.equal(src.station_state!.length, 141);
  assert.equal(src.soft_next, "検討の後に内覧の候補日を添える");
  assert.equal(Object.keys(src).length, 4);
  const c = aixBrainReadCard({ aix_read_src: src });
  assert.match(c, /まだ答えていない事（この AIX で受ける物だけ触れる）: まだ答えていない問い: 駐車場の空き/);
  assert.match(c, /やわらかい次の一手の候補/);
});
t("材料が無ければ要約は null", () => { assert.equal(aixReadSrcOf({ blocks: [], holdSoftNext: "" }), null); });
t("ブレインの出力の turn_aims（BRAIN_TURN_AIMS・凍結）は読まない", () => {
  assert.equal(aixBrainReadCard({ turn_aims: { turnAim: "読まない目的" } } as never), "");
});
t("判断の後の決まった計算の目的（aix_read_src.aims）は札に入る", () => {
  const src = aixReadSrcOf({ blocks: [], aims: { turnAim: "好きな1件の中身に答える", midAim: "内覧へ", plant: "" } })!;
  const c = aixBrainReadCard({ aix_read_src: src });
  assert.match(c, /この番の目的: 好きな1件の中身に答える/);
  assert.match(c, /次の2〜3番の狙い: 内覧へ/);
});


// ── 2026-12-06 作業員A（#796 案A）: AIX_READ_CARD_AIMS_LIVE・AIX_READ_CARD_NARROW
t("新しい2つのスイッチは既定 off", () => {
  assert.equal(aixReadCardAimsLiveOn({}), false); assert.equal(aixReadCardAimsLiveOn({ AIX_READ_CARD_AIMS_LIVE: "on" }), true);
  assert.equal(aixReadCardNarrowOn({}), false); assert.equal(aixReadCardNarrowOn({ AIX_READ_CARD_NARROW: "on" }), true);
});
t("AIMS_LIVE: 記録に目的・中期が無い時だけその場で作る（AIX の番の形）", () => {
  const meta = { main_point: "空きと初期費用" };
  const off = aixBrainReadCard(meta);
  assert.doesNotMatch(off, /この番の目的/);
  const opts = { liveCustomerText: "内覧は土曜日の午後いけますか" };
  const on = aixBrainReadCard(meta, opts);
  assert.match(on, /この番の目的: 日時を決める/);
  assert.match(on, /次の2〜3番の狙い: 待ち合わせ→内覧/);
  assert.match(on, /要点: 空きと初期費用/);
  assert.equal(cardLiveAimsUsed(meta, opts, on), true);
});
t("AIMS_LIVE: 記録に目的があれば記録を使う（その場では作らない）", () => {
  const meta = { turn_aims_after: { turnAim: "空きの結果を伝える", midAim: "内覧の日程へ" } };
  const opts = { liveCustomerText: "申込したいです" };
  const c = aixBrainReadCard(meta, opts);
  assert.match(c, /この番の目的: 空きの結果を伝える/);
  assert.doesNotMatch(c, /受けて申込/);
  assert.equal(cardLiveAimsUsed(meta, opts, c), false);
});
t("AIMS_LIVE: 当たらない言葉（お礼だけ）は作らない・meta が無くても元があれば札を作れる", () => {
  assert.equal(aixBrainReadCard(null, { liveCustomerText: "ありがとうございます" }), "");
  assert.match(aixBrainReadCard(null, { liveCustomerText: "申込したいです" }), /この番の目的: 受けて申込のフォーマット/);
});
t("AIMS_LIVE: その場の仕込みに確認・約束が入っていたら渡さない（q065 の線のまま）", () => {
  const c = aixBrainReadCard({}, { liveCustomerText: "x", liveAims: () => ({ turnAim: "答える", plant: "管理会社に確認して連絡" }) });
  assert.doesNotMatch(c, /管理会社に確認/);
});
t("NARROW: 目的・中期・こちら側だけ（要点・駅・仕込みは出さない）", () => {
  const meta = { turn_aims_after: { turnAim: "空きの結果を伝える", midAim: "内覧の日程へ", plant: "1部屋のみ" }, main_point: "空き", apply_route: { node: "proposing" }, our_side_note: "物件を2件お送り済み\n空きを確認済み\n3行目" };
  const c = aixBrainReadCard(meta, { narrow: true });
  assert.match(c, /この番の目的/); assert.match(c, /次の2〜3番の狙い/);
  assert.match(c, /こちら側の状態: 物件を2件お送り済み ／ 空きを確認済み/);
  assert.doesNotMatch(c, /3行目|要点|今の駅|先の番のための一言/);
});
t("NARROW: こちら側を AIX_SECOND_DECIDED が渡す時は重ねない・何も無ければ空", () => {
  const meta = { our_side_note: "物件を2件お送り済み" };
  assert.equal(aixBrainReadCard(meta, { narrow: true, ourSideElsewhere: true }), "");
  assert.match(aixBrainReadCard(meta, { narrow: true }), /こちら側の状態/);
});
t("末尾のお客様の連投: こちらの通の後ろは飛ばし、その前の連投だけをつなぐ", () => {
  const msgs = [{ sender: "customer", text: "前の話" }, { sender: "staff", text: "返信" }, { sender: "customer", text: "この部屋気になります" }, { sender: "customer", text: "内覧できますか" }, { sender: "staff", text: "AIX の1通目" }];
  assert.equal(trailingCustomerText(msgs), "この部屋気になります\n内覧できますか");
  assert.equal(trailingCustomerText([]), "");
});
console.log(`\n合計: ${pass}/${pass + fail}`); if (fail) process.exit(1);
