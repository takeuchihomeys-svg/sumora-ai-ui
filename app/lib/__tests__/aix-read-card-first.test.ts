// app/lib/__tests__/aix-read-card-first.test.ts — #827 札を AIX【物件確認した】の1通目にも渡す（AIX_READ_CARD_FIRST・既定 off）
import assert from "node:assert/strict";
import { aixReadCardFirstNote, aixReadCardFirstOn, aixBrainReadCard, isAixCardMetaStale, aixReadCardFirstLiveUsed, aixReadCardFirstAimsLiveOn, FIRST_PAST_STAGE_AIM_RE } from "../aix-brain-read-card";
import { readFileSync } from "node:fs";
import { SWITCH_WRITER_MARK } from "../../../scripts/lib/writer-marks-table";

let pass = 0, fail = 0;
const t = (name: string, fn: () => void) => { try { fn(); pass++; console.log("  OK  " + name); } catch (e) { fail++; console.log("  NG  " + name + "\n      " + (e as Error).message); } };
const meta = { turn_aims_after: { turnAim: "空きの結果を伝える", midAim: "内覧の日程へ", plant: "1部屋のみ・申込で抑えてから内覧も可" }, main_point: "空きと初期費用" };
const ON = { AIX_READ_CARD_FIRST: "on" };

t("既定 off＝空", () => { assert.equal(aixReadCardFirstOn({}), false); assert.equal(aixReadCardFirstNote(meta, "property_check_result", {}), ""); });
t("on で物件確認した＝2通目と同じ札", () => {
  const c = aixReadCardFirstNote(meta, "property_check_result", ON);
  assert.equal(c, aixBrainReadCard(meta).trim());
  assert.match(c, /この番の目的: 空きの結果を伝える/);
  assert.match(c, /次の2〜3番の狙い: 内覧の日程へ/);
});
t("on でも他の AIX には渡さない", () => {
  for (const a of ["property_send", "property_recommendation", "viewing_invite", "estimate_sheet", "greeting_viewing", ""]) assert.equal(aixReadCardFirstNote(meta, a, ON), "");
});
t("meta が無い時は空", () => { assert.equal(aixReadCardFirstNote(null, "property_check_result", ON), ""); assert.equal(aixReadCardFirstNote(undefined, "property_check_result", ON), ""); });
t("確認・約束の仕込みは札に出ない（結果・確認は入力のまま）", () => {
  const c = aixReadCardFirstNote({ turn_aims_after: { turnAim: "入居日を答える", plant: "最速入居日は管理会社に確認してすぐ連絡する" } }, "property_check_result", ON);
  assert.doesNotMatch(c, /管理会社に確認/);
});

// 2026-12-15 作業員W1（#827 足りない物 a・b）: 古い判断の門と印
const fresh = { ...meta, analyzed_msg_ts: "2026-12-15T03:00:00.000Z" };
t("古い判断（読んだ後にお客様の発言）＝空", () => { assert.equal(aixReadCardFirstNote(fresh, "property_check_result", ON, { lastCustomerAt: "2026-12-15T03:05:00.000Z" }), ""); });
t("読んだ発言が最後＝札を渡す", () => { assert.equal(aixReadCardFirstNote(fresh, "property_check_result", ON, { lastCustomerAt: "2026-12-15T03:00:00.000Z" }), aixBrainReadCard(fresh).trim()); });
t("読んだ後の発言でも早い時刻＝札を渡す", () => { assert.notEqual(aixReadCardFirstNote(fresh, "property_check_result", ON, { lastCustomerAt: "2026-12-15T02:00:00.000Z" }), ""); });
t("時刻が無い・読めない時は古さで落とさない（2通目と同じ）", () => {
  assert.equal(isAixCardMetaStale(meta, "2026-12-15T03:05:00.000Z"), false);
  assert.equal(isAixCardMetaStale(fresh, null), false);
  assert.equal(isAixCardMetaStale(fresh, "nope"), false);
  assert.equal(isAixCardMetaStale({ analyzed_msg_ts: "x" }, "2026-12-15T03:05:00.000Z"), false);
  assert.equal(isAixCardMetaStale(null, "2026-12-15T03:05:00.000Z"), false);
});
t("off なら古くなくても空", () => { assert.equal(aixReadCardFirstNote(fresh, "property_check_result", {}, { lastCustomerAt: "2026-12-15T03:00:00.000Z" }), ""); });
t("aix/action は最後のお客様の時刻を渡し・届いた番に印", () => {
  const src = readFileSync("app/api/aix/action/route.ts", "utf8");
  assert.match(src, /aixCardFirstOpts = \{ lastCustomerAt: lastCustomerMsg\?\.rawCreatedAt \?\? null,/);
  assert.match(src, /aixReadCardFirstNote\(aixBrainMeta, String\(action \?\? ""\), process\.env, aixCardFirstOpts\)/);
  // 2026-12-16 W1: 印は札が書き手の材料に入った所（aixCardFirstReach）で1回だけ。作った所では付けない
  assert.match(src, /if \(!aixCardFirstMarked\) \{[\s\S]{0,80}noteWriterMark\("aix_read_card_first"\)/);
  assert.doesNotMatch(src, /if \(aixReadCardFirst\) \{ noteWriterMark\(/);
});
t("印の表に AIX_READ_CARD_FIRST（#827・aix）", () => { assert.deepEqual(SWITCH_WRITER_MARK.AIX_READ_CARD_FIRST, { mark: "aix_read_card_first", path: "aix", ledger: 827 }); });

// 2026-12-15 作業員W1（#827 c・AIX_READ_CARD_FIRST_AIMS_LIVE 既定 off）: 記録に目的・中期が無い時に最後のお客様の連投から作る
const LIVE = { AIX_READ_CARD_FIRST: "on", AIX_READ_CARD_FIRST_AIMS_LIVE: "on" };
const stubAims = () => ({ turnAim: "審査の不安に答える", midAim: "審査をかけてみる", plant: "" });
const noAimsMeta = { main_point: "空きと初期費用", analyzed_msg_ts: "2026-12-15T03:00:00.000Z" };
t("AIMS_LIVE は既定 off＝その場で作らない", () => {
  assert.equal(aixReadCardFirstAimsLiveOn({}), false);
  const c = aixReadCardFirstNote(noAimsMeta, "property_check_result", ON, { liveCustomerText: "審査通りますか", liveAims: stubAims });
  assert.doesNotMatch(c, /この番の目的/);
});
t("on: 記録に目的・中期が無い時だけ作って札に載せる・印が立つ", () => {
  const o = { liveCustomerText: "審査通りますか", liveAims: stubAims };
  const c = aixReadCardFirstNote(noAimsMeta, "property_check_result", LIVE, o);
  assert.match(c, /この番の目的: 審査の不安に答える/); assert.match(c, /次の2〜3番の狙い: 審査をかけてみる/); assert.match(c, /要点: 空きと初期費用/);
  assert.equal(aixReadCardFirstLiveUsed(noAimsMeta, LIVE, o, c), true);
  const c2 = aixReadCardFirstNote(meta, "property_check_result", LIVE, o); // 記録に目的がある時は記録のまま
  assert.match(c2, /この番の目的: 空きの結果を伝える/);
  assert.equal(aixReadCardFirstLiveUsed(meta, LIVE, o, c2), false);
});
t("古い判断＋AIMS_LIVE: 判断は捨て、その場で作った目的・中期だけ", () => {
  const c = aixReadCardFirstNote(noAimsMeta, "property_check_result", LIVE, { lastCustomerAt: "2026-12-15T03:05:00.000Z", liveCustomerText: "審査通りますか", liveAims: stubAims });
  assert.match(c, /この番の目的: 審査の不安に答える/); assert.doesNotMatch(c, /要点/);
  assert.equal(aixReadCardFirstNote(noAimsMeta, "property_check_result", LIVE, { lastCustomerAt: "2026-12-15T03:05:00.000Z", liveCustomerText: "" }), "");
});
t("確認の約束の段（持ち込みの空きの問い）は 物件確認した では過ぎた段＝載せない（写し 09d9764e の形・本物の計算）", () => {
  assert.ok(FIRST_PAST_STAGE_AIM_RE.test("募集状況の確認の約束"));
  const txt = "これのこの部屋も埋まってますかね🥲\nややこしくてよく分からなくなってしまってすみません\nhttps://example.invalid/x\nby SUUMO";
  const c = aixReadCardFirstNote(null, "property_check_result", LIVE, { liveCustomerText: txt });
  assert.doesNotMatch(c, /確認の約束/); assert.equal(c, "");
});
t("最短の入居の問い（q065）は作らない（写し f8fd2253 の形・本物の計算）", () => {
  assert.equal(aixReadCardFirstNote(null, "property_check_result", LIVE, { liveCustomerText: "かしこまりました\nこちら\n最短の入居はいつが可能でしょうか？" }), "");
});
t("配線: aix/action は AIMS_LIVE が on の時だけ連投を渡し・その場で作った番に印 aix_card_first_aims_live", () => {
  const src = readFileSync("app/api/aix/action/route.ts", "utf8");
  assert.match(src, /liveCustomerText: aixReadCardFirstAimsLiveOn\(\) \? trailingCustomerText\(recentMsgArray/);
  assert.match(src, /aixReadCardFirstLiveUsed\(aixBrainMeta, process\.env, aixCardFirstOpts, aixReadCardFirst\)\) noteWriterMark\("aix_card_first_aims_live"\)/);
  assert.deepEqual(SWITCH_WRITER_MARK.AIX_READ_CARD_FIRST_AIMS_LIVE, { mark: "aix_card_first_aims_live", path: "aix", ledger: 827 });
  assert.match(readFileSync("app/lib/switch-stage.ts", "utf8"), /\{ name: "AIX_READ_CARD_FIRST_AIMS_LIVE", defaultStage: \{ kind: "off" \} \}/);
  assert.doesNotMatch(readFileSync("app/lib/brain-core.ts", "utf8"), /AIX_READ_CARD_FIRST_AIMS_LIVE|aixReadCardFirstLiveUsed/);
});
t("費用のコメント（モデル・トークン・円）がある", () => {
  const src = readFileSync("app/lib/aix-brain-read-card.ts", "utf8");
  assert.match(src, /LLM を呼ばない/); assert.match(src, /約200トークン/); assert.match(src, /claude-sonnet-5-5/); assert.match(src, /円/);
});

console.log(`\n${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
