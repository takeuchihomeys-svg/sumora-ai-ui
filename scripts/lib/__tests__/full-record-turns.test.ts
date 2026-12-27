// npx tsx scripts/lib/__tests__/full-record-turns.test.ts
// 2026-12-25 作業員W2（台帳 #1682 段1・KB b8746c44）: 全部の記録の番・合図・めがけた所・結末・記録の割り当て（作った文だけ・本番の本文は使わない）
import assert from "node:assert/strict";
import { fullTurnsOf, customerSignalsOf, applyIntentOf, SIGNALS, monthsAheadOf, aimOfAct, materialGapsAt, convEndOf, nextMilestoneOf, assignRecords, compressSeq, majorityOf, dedupePressedAix, turnSceneOf, preTurnStateInput, yardOf, forecastFieldsOf, pairedAgreeDiff, unitCountsOf, FOLLOWUP_GAP_MS, FULL_RECORD_METRIC, daysToViewingOf, daysToViewingBucket, turnGateMarksOf, turnWindowMarkOf, type FMsg } from "../full-record-turns";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { locateAt } from "../route-locate-at";
import { routeTypeOf } from "../../../app/lib/brain-route-type";
import { isAckOnlyTurn } from "../../../app/lib/ack-topic-scope";
import type { CustomerStateInput } from "../../../app/lib/customer-state";
import { guideTurnsOf } from "../guide-measure";

let n = 0;
const t = (name: string, f: () => void) => { f(); n++; console.log("ok", name); };
const at = (h: number) => new Date(Date.UTC(2026, 9, 1, 0, 0) + h * 3_600_000).toISOString();
const cust = (h: number, text: string): FMsg => ({ sender: "customer", text, created_at: at(h) });
const tk = (h: number, text: string, aix = false, writer: string | null = "takeuchi"): FMsg => ({ sender: "staff", text, created_at: at(h), staff_writer: writer, staff_writer_source: writer ? "device" : null, is_aix_generated: aix });

t("最初の通が AIX の番も番にする（guideTurnsOf は飛ばす＝地図の監査が数えていない番）", () => {
  const ms = [cust(0, "物件ありますか"), tk(1, "物件のご案内", true, null), tk(1.1, "ご確認ください"), cust(5, "ありがとうございます"), tk(6, "ご都合のよろしい日時はございますか？")];
  const aix = [{ aix_type: "property_send", sent_at: at(1), created_at: at(1) }];
  const ours = fullTurnsOf(ms, aix);
  assert.equal(ours.length, 2);
  assert.equal(ours[0].act, "aix:property_send");
  assert.equal(ours[0].firstIsAix, true);
  assert.equal(ours[1].act, "reply:ask_schedule");
  const g = guideTurnsOf("c", ms as never, aix, [], 48, {});
  assert.equal(g.length, 1, "guideTurnsOf は最初の通が AIX の番を数えない（この差を出力の dropped で数える）");
});

t("書き手は番のこちらの通の中で最初に分かった物・従業員だけの番は入れない・従業員の後に竹内さんが続けた所は竹内さんの番（after_other）", () => {
  const ms = [cust(0, "こんにちは"), tk(1, "こんにちは", false, "employee"), cust(2, "質問です"), tk(3, "はい")];
  const ours = fullTurnsOf(ms, []);
  assert.equal(ours.length, 1);
  assert.equal(ours[0].at, at(3));
  assert.equal(ours[0].joined, "first");
  const mixed = [cust(0, "物件ありますか"), tk(0.1, "確認します", false, "employee"), tk(1, "物件のご案内", true, "takeuchi"), tk(1.1, "いかがでしょうか")];
  const x = fullTurnsOf(mixed, [{ aix_type: "property_send", sent_at: at(1), created_at: at(1) }]);
  assert.equal(x.length, 1);
  assert.equal(x[0].joined, "after_other");
  assert.equal(x[0].at, at(1));
  assert.equal(x[0].act, "aix:property_send");
  assert.equal(fullTurnsOf([cust(0, "a"), tk(1, "b", true, null)], [], { writer: null }).length, 1, "書き手の分からない番を数える");
  assert.equal(fullTurnsOf(mixed, [], { writer: null }).length, 0);
});

t("束の文は [画像] の通を外す・画像だけで期限切れは burstImageLost・返事が止まった時間", () => {
  const ms: FMsg[] = [{ sender: "customer", text: "[画像]", created_at: at(0), image_url: "x", image_expires_at: at(1) }, tk(60, "その後いかがでしょうか")];
  const [x] = fullTurnsOf(ms, [], { nowMs: Date.parse(at(100)) });
  assert.equal(x.burstText, "");
  assert.equal(x.burstImageLost, true);
  assert.equal(x.quietH, 60);
  const [y] = fullTurnsOf([{ sender: "customer", text: "[画像] 【物件の画面】", created_at: at(0), image_url: "x", image_expires_at: at(1) }, tk(1, "確認します")], [], { nowMs: Date.parse(at(100)) });
  assert.equal(y.burstImageLost, false, "読みの文が付いた画像は残る");
});

t("合図: 8つの語の決まり（写真を見たいは部屋を見たいにしない・返事が止まったは追客の番で48時間）", () => {
  const A = Date.parse(at(0));
  assert.deepEqual(customerSignalsOf("内覧できますか", { atMs: A, silentH: null }), ["部屋を見たい"]);
  assert.deepEqual(customerSignalsOf("写真をもっと見たいです", { atMs: A, silentH: null }), ["その他"]);
  assert.deepEqual(customerSignalsOf("初期費用はいくらですか", { atMs: A, silentH: null }), ["費用を気にする"]);
  assert.deepEqual(customerSignalsOf("東京から引っ越すので現地に行けないです", { atMs: A, silentH: null }), ["遠方"]);
  assert.deepEqual(customerSignalsOf("他の物件と迷っています", { atMs: A, silentH: null }), ["比べている"]);
  assert.deepEqual(customerSignalsOf("家族と相談します", { atMs: A, silentH: null }), ["家族と相談"]);
  assert.deepEqual(customerSignalsOf("ありがとうございます", { atMs: A, silentH: 72 }), ["返事が止まった"], "追客の番: こちらの前の通から72時間お客様の返事が無い");
  assert.deepEqual(customerSignalsOf("ありがとうございます", { atMs: A, silentH: 30 }), ["その他"], "48時間より短い");
  assert.deepEqual(customerSignalsOf("内覧したいけど初期費用が気になる", { atMs: A, silentH: null }), ["部屋を見たい", "費用を気にする"], "並びは統括役の並び");
});

t("合図: 申込の意思（W1 の頼み・駅の中の状態 apply_intent に揃える・費用を抑えたい／日程を決めたい／ほかの申込は付けない）", () => {
  const A = Date.parse(at(0));
  assert.deepEqual([...SIGNALS], ["部屋を見たい", "費用を気にする", "遠方", "比べている", "入居が先", "家族と相談", "返事が止まった", "申込の意思", "その他"], "前の7つの並びは変えず「その他」の前");
  for (const x of ["申込したいです", "こちらの物件で申し込みをしても大丈夫ですか", "お申込みさせて頂きたいです", "契約したいです", "ここに決めます", "203号室でお願いします", "このお部屋にしたいです", "決めたいと思っています", "押さえてもらえますか", "仮押さえできますか", "申込お願いします", "この部屋を抑えてもらえますか", "抑えておいて頂けますか", "押さえておいてください", "こちらに決めました", "203号室を先に抑えたいです"])
    assert.equal(applyIntentOf(x), true, x);
  for (const x of ["初期費用を抑えたいです", "家賃は抑えたい", "内覧の日程を決めたいです", "引越し日を決めたい", "電気の申込します", "申込が入っていますか", "申込の流れを教えてください", "申込しました", "まだ決めていません", "ネット回線の申し込みしたい", "連絡は明日にします",
    // 12/25 03時 本番の全部の記録の語の数えから（抑えたい の多くは費用・こちらでお願い は日時の候補への返事）
    "なるべく抑えたいです", "5万以内に抑えたい", "安く抑えられますか", "できるだけ抑えてもらえると助かります", "こちらでお願いします", "ここにします", "内覧してから決めたい", "見学の日を決めたいです"])
    assert.equal(applyIntentOf(x), false, x);
  assert.equal(applyIntentOf("日程を決めたいです。こちらで申込したいです"), true, "文ごとに見る（外す語が別の文にあっても消さない）");
  assert.equal(applyIntentOf("初期費用が少し高いです。抑えてもらえますか"), false, "頼む形の抑えは前の文の費用の語でも外す");
  assert.equal(applyIntentOf("初期費用が少し高いです。この部屋を抑えてもらえますか"), true, "物の語のある抑えは前の文が費用でも残す");
  assert.deepEqual(customerSignalsOf("申込したいのですが初期費用が気になります", { atMs: A, silentH: null }), ["費用を気にする", "申込の意思"]);
  assert.deepEqual(customerSignalsOf("ここに決めます", { atMs: A, silentH: null }), ["申込の意思"], "合図なし（その他）にならない");
});

t("入居が先: 入居・引越の行の N月が2か月以上先・まだ先 等の語（日付の内覧の話は数えない）", () => {
  const oct = Date.parse("2026-10-05T03:00:00Z");
  assert.equal(monthsAheadOf("1月に入居したいです", oct), 3);
  assert.equal(monthsAheadOf("10月25日に内覧したいです", oct), null);
  assert.deepEqual(customerSignalsOf("1月に入居したいです", { atMs: oct, silentH: null }), ["入居が先"]);
  assert.deepEqual(customerSignalsOf("11月に引越し予定です", { atMs: oct, silentH: null }), ["その他"], "翌月は先にしない");
  assert.deepEqual(customerSignalsOf("入居はまだ先です", { atMs: oct, silentH: null }), ["入居が先"]);
  assert.deepEqual(customerSignalsOf("3ヶ月後に住みたい", { atMs: oct, silentH: null }), ["入居が先"]);
});

t("めがけた所: AIX・返信の締め・AIX の後の手打ちの誘い", () => {
  assert.deepEqual(aimOfAct("aix:estimate_sheet"), ["見積"]);
  assert.deepEqual(aimOfAct("aix:property_send", "invite_viewing"), ["物件を送る", "内覧"]);
  assert.deepEqual(aimOfAct("aix:application_push", "invite_apply"), ["申込で押さえる"]);
  assert.deepEqual(aimOfAct("reply:invite_apply"), ["申込で押さえる"]);
  assert.deepEqual(aimOfAct("reply:wait"), ["関係をつなぐ"]);
  assert.deepEqual(aimOfAct("reply:ask"), ["条件を聞く"]);
  assert.deepEqual(aimOfAct("aix:unknown"), ["その他の AIX"]);
});

t("材料の欠け・結末・番の後の節目", () => {
  assert.deepEqual(materialGapsAt(Date.parse("2026-08-01T00:00:00Z"), { 送った物件: "2026-08-16T00:00:00Z", 前の判断: "2026-09-05T00:00:00Z", AIX: "2026-06-26T00:00:00Z", 無い表: null }), ["送った物件", "前の判断"]);
  const e = convEndOf([{ viewing_at: "2026-10-03T00:00:00Z" }, { applied_at: "2026-10-09T00:00:00Z", lost_type: null }]);
  assert.equal(e.end, "申込"); assert.equal(e.ledger, true);
  assert.equal(convEndOf([]).end, "止まった"); assert.equal(convEndOf([]).ledger, false);
  assert.equal(convEndOf([{ won_at: "2026-10-20T00:00:00Z", applied_at: "2026-10-10T00:00:00Z" }]).end, "成約");
  assert.deepEqual(nextMilestoneOf(Date.parse("2026-10-02T00:00:00Z"), e.at), { kind: "内覧", h: 24 });
  assert.equal(nextMilestoneOf(Date.parse("2026-12-01T00:00:00Z"), e.at), null);
});

t("記録の割り当て: 番の2分前から次のお客様の通まで・外は -1", () => {
  const turns = [{ at: at(1), endAt: at(5) }, { at: at(6), endAt: null }];
  assert.deepEqual(assignRecords(turns, [at(0.99), at(4.9), at(5.5), at(9), at(0)]), [0, 0, -1, 1, -1]);
});

t("並びの圧縮・一番多い物", () => {
  assert.deepEqual(compressSeq(["見積", "見積", "内覧", "見積"]), ["見積", "内覧", "見積"]);
  assert.equal(majorityOf(["ack", null, "cost", "cost"]), "cost");
  assert.equal(majorityOf([null]), null);
});

// ─── 2026-12-25 1時 W2（統括役の点検 7つ）────────────────────────────────
t("追客の番: こちらの通の後 24時間以上お客様の返事が無く続けた送信は別の番（joined=followup・silentH・prevOursAt）・前の番の終わりは追客の番の始まり", () => {
  const ms = [cust(0, "物件ありますか"), tk(1, "物件のご案内", true, null), tk(1.1, "ご確認ください"), tk(50, "その後いかがでしょうか"), tk(50.1, "ご不明点があれば"), cust(60, "見ました")];
  const aix = [{ aix_type: "property_send", sent_at: at(1), created_at: at(1) }, { aix_type: "followup_revive", sent_at: at(50), created_at: at(50) }];
  const ours = fullTurnsOf(ms, aix);
  assert.equal(ours.length, 2);
  assert.equal(ours[0].joined, "first"); assert.equal(ours[0].endAt, at(50), "前の番の終わり＝追客の番の始まり（記録が追客の番に入る）"); assert.equal(ours[0].silentH, null); assert.equal(ours[0].act, "aix:property_send");
  assert.equal(ours[1].joined, "followup"); assert.equal(ours[1].at, at(50)); assert.equal(ours[1].endAt, at(60)); assert.equal(ours[1].prevOursAt, at(1.1)); assert.equal(ours[1].silentH, 48.9);
  assert.equal(ours[1].act, "aix:followup_revive"); assert.equal(ours[1].lastCustAt, at(0), "お客様の最後の通は同じ");
  assert.equal(fullTurnsOf(ms, aix, { followupGapMs: 100 * 3_600_000 }).length, 1, "間が線より短ければ前の番のまま");
  assert.equal(FOLLOWUP_GAP_MS, 24 * 3_600_000);
  const other = [cust(0, "a"), tk(1, "b"), tk(30, "c", false, "employee")];
  assert.equal(fullTurnsOf(other, []).length, 1, "従業員の追客は竹内さんの番にしない");
  const g = guideTurnsOf("c", ms as never, aix, [], 48, {});
  assert.ok(!g.some((x) => x.at === at(50)), "guideTurnsOf は追客の番を数えない");
});

t("点検 1: 押した AIX の二重（AIX の送信の2通目以降の aix_unknown）を落とす・種類つきの行が無い aix_unknown は3分以内の続きを1回に", () => {
  const rec = (kind: string, h: number, source_table: string, scene_raw: string | null, c = "c1") => ({ kind, said_at: at(h), conversation_id: c, source_table, scene_raw });
  const recs = [
    rec("pressed_aix", 1, "aix_usage_logs", "property_send"), rec("pressed_aix", 1.01, "messages", "aix_unknown"), rec("pressed_aix", 1.05, "messages", "aix_unknown"),
    rec("sent_line", 1.1, "messages", null),
    rec("pressed_aix", 5, "messages", "aix_unknown"), rec("pressed_aix", 5.02, "messages", "aix_unknown"), rec("pressed_aix", 9, "messages", "aix_unknown"),
    rec("pressed_aix", 1.02, "messages", "aix_unknown", "c2"),
  ];
  const d = dedupePressedAix(recs);
  assert.equal(d.dupTyped, 2, "同じ会話の ±10分に種類つきの行がある2通");
  assert.equal(d.sameRun, 1, "種類つきの無い押しの2通目（3分以内）");
  assert.deepEqual(d.kept.map((r) => `${r.conversation_id}:${r.kind}:${r.said_at.slice(11, 16)}`), ["c1:pressed_aix:01:00", "c1:sent_line:01:06", "c1:pressed_aix:05:00", "c1:pressed_aix:09:00", "c2:pressed_aix:01:01"], "別の会話の種類つきの行では落とさない・元の並び");
  assert.equal(dedupePressedAix([rec("pressed_aix", 1, "aix_usage_logs", "estimate_sheet")]).kept.length, 1);
});

t("点検 3: 番の場面はお客様の束の文から（押した AIX の種類＝答えから作らない）", () => {
  const ms = [cust(0, "ありがとうございます！"), tk(1, "御見積書を送ります", true, null), tk(1.05, "ご確認くださいませ")];
  const [x] = fullTurnsOf(ms, [{ aix_type: "estimate_sheet", sent_at: at(1), created_at: at(1) }]);
  assert.equal(x.act, "aix:estimate_sheet");
  assert.equal(turnSceneOf(x.burstRaw), "ack", "答えは見積でも、場面はお客様の文（お礼）＝取り込みの AIX_SCENE なら cost になる所");
  assert.equal(turnSceneOf("初期費用はいくらですか"), "cost");
  assert.equal(turnSceneOf(""), null);
  const [y] = fullTurnsOf([cust(0, "[画像]"), cust(0.1, "この物件どうですか"), tk(1, "確認します")], []);
  assert.equal(y.burstRaw, "[画像]\nこの物件どうですか", "場面の読みは [画像] の通も入れる（取り込みの customerTurnBefore と同じ）");
  assert.equal(y.burstText, "この物件どうですか", "合図の文は [画像] を外す（locateAt の turnText と同じ）");
});

t("点検 4: 地図に当てる材料から今の値を外す（状態・手で戻した印・ブレインの段階・状況・今の物件）", () => {
  const input = { status: "lost", isPostApply: true, statusManualBackAt: at(1), brainPhase: "viewing", brainPhaseUpdatedAt: at(2), brainSituation: "x", brainProperty: null, messages: [], aixRows: [], recordedFacts: [], viewingHistory: [], sentProperties: [] } as unknown as CustomerStateInput;
  const p = preTurnStateInput(input);
  assert.equal(p.status, null); assert.equal(p.isPostApply, null); assert.equal(p.statusManualBackAt, null); assert.equal(p.brainPhase, null); assert.equal(p.brainPhaseUpdatedAt, null); assert.equal(p.brainSituation, null);
  assert.equal(p.messages, input.messages, "番の材料（通・AIX・送った物件）はそのまま（番の時刻で切るのは cutAt）");
  assert.equal(input.status, "lost", "元は書き換えない");
});

t("点検 5: 主の物差し（Wilson の幅・穴は n に入れない）・台帳の見込みの欄・前と後の答え合わせ", () => {
  const ag = [...Array(977).fill("aix_match"), ...Array(562).fill("push_missed"), null, null];
  const y = yardOf(ag);
  assert.equal(y.n, 1539); assert.equal(y.k, 977); assert.equal(y.pct, 63.5);
  assert.ok(y.halfPt! >= 2 && y.halfPt! <= 3, `幅 ±${y.halfPt}（統括役の ±2〜3点）`);
  assert.deepEqual(yardOf([]), { k: 0, n: 0, pct: null, lo: null, hi: null, halfPt: null });
  assert.equal(yardOf(["promise_match", "reply_invite", "reply_match", "other_aix"]).k, 3, "合う側は audit-route-progress-takeuchi と同じ4つ");
  const ff = forecastFieldsOf(y, { fromDay: "2026-05-30", toDay: "2026-12-20" });
  assert.equal(ff.forecast_metric, FULL_RECORD_METRIC); assert.equal(ff.forecast_before, 63.5); assert.equal(ff.forecast_before_n, 1539); assert.ok(Number(ff.forecast_low) < 63.5 && Number(ff.forecast_high) > 63.5);
  const before = [{ conv: "a", at: at(1), agree: "aix_match" }, { conv: "a", at: at(2), agree: "push_missed" }, { conv: "b", at: at(3), agree: "aix_match" }, { conv: "c", at: at(4), agree: null }];
  const after = [{ conv: "a", at: at(1), agree: "other_aix" }, { conv: "a", at: at(2), agree: "reply_invite" }, { conv: "b", at: at(3), agree: "aix_match" }, { conv: "d", at: at(5), agree: "aix_match" }];
  assert.deepEqual(pairedAgreeDiff(before, after), { both: 3, better: 1, worse: 1, onlyBefore: 0, onlyAfter: 1, worseKeys: [`a|${at(1)}`] });
});

t("点検 2: 吹き出し（行）・番・会話の3つの数", () => {
  const recs = [{ kind: "sent_line", conversation_id: "c1" }, { kind: "sent_line", conversation_id: "c1" }, { kind: "sent_line", conversation_id: "c2" }, { kind: "pressed_aix", conversation_id: "c1" }, { kind: "sent_line", conversation_id: "c3" }];
  const u = unitCountsOf(recs, ["c1|0", "c1|0", "c2|3", "c1|0", null]);
  assert.deepEqual(u.sent_line, { records: 4, turns: 2, convs: 3, outside: 1 });
  assert.deepEqual(u.pressed_aix, { records: 1, turns: 1, convs: 1, outside: 0 });
});

// 2026-12-25 W2（W1 の頼み3）: 番ごとの routeType と daysToViewing
t("内覧までの日数: JST の日で数える（今日=0・日付の境の前後）・過ぎた予定と読めない日は null", () => {
  const jst = (s: string) => Date.parse(`${s}+09:00`);
  assert.equal(daysToViewingOf("2026-12-26", jst("2026-12-25T23:30:00")), 1, "23:30 は前の日＝翌日の予定は 1");
  assert.equal(daysToViewingOf("2026-12-26", jst("2026-12-26T00:10:00")), 0, "日付が変われば当日＝0（UTC ではまだ 12/25）");
  assert.equal(daysToViewingOf("2026-12-26", jst("2026-12-26T18:00:00")), 0, "今日の予定は時刻が過ぎていても 0");
  assert.equal(daysToViewingOf("2027-01-02", jst("2026-12-30T09:00:00")), 3, "年をまたいでも日で数える");
  assert.equal(daysToViewingOf("2026-12-24", jst("2026-12-25T10:00:00")), null, "過ぎた予定は負の数でなく null");
  for (const bad of [null, undefined, "", "日時は履歴で確認"]) assert.equal(daysToViewingOf(bad, jst("2026-12-25T10:00:00")), null);
  assert.deepEqual([null, 0, 1, 2, 3, 4, 7, 8].map(daysToViewingBucket), ["（なし）", "当日", "翌日", "2〜3日", "2〜3日", "4〜7日", "4〜7日", "8日以上"]);
});

t("地図に当てる時の内覧の日と番の型: locateAt が番の時点の upcomingViewing と本番と同じ入力の routeTypeOf を返す", () => {
  const jstIso = (s: string) => new Date(Date.parse(`${s}+09:00`)).toISOString();
  const msgs = [
    { sender: "staff", text: "内覧の日時と待ち合わせ場所をお送りします", createdAt: jstIso("2026-12-20T10:00:00") },
    { sender: "customer", text: "当日は何を持っていけばいいですか？", createdAt: jstIso("2026-12-25T10:00:00") },
  ];
  const base: CustomerStateInput = { status: null, messages: msgs, aixRows: [], recordedFacts: [], viewingHistory: [], sentProperties: [], lineTasks: [] };
  const T = Date.parse(`2026-12-25T10:00:01+09:00`);
  const vh = (date: string, status = "scheduled") => ({ scheduled_date: date, scheduled_time: "14:00", status, property_name: "テスト館 101", created_at: jstIso("2026-12-20T10:00:00") });
  const r = locateAt({ ...base, viewingHistory: [vh("2026-12-27")] }, T, false);
  assert.deepEqual(r.upcoming, { ymd: "2026-12-27" });
  assert.equal(daysToViewingOf(r.upcoming?.ymd ?? null, T), 2);
  assert.equal(r.rt, routeTypeOf({ customerText: "当日は何を持っていけばいいですか？", prevStaffText: "内覧の日時と待ち合わせ場所をお送りします", ackOnly: isAckOnlyTurn("当日は何を持っていけばいいですか？") }), "型は本番 brain-core と同じ入力（束の文・前のこちらの通・受けだけか）");
  // 番の時刻より前の予定（過ぎた予定）は upcoming に入らない＝daysToViewing は null（負の数は出ない）
  const past = locateAt({ ...base, viewingHistory: [vh("2026-12-23")] }, T, false);
  // 2026-12-25 統括役（tsc-merge-1225r TS2339）: assert.equal(x, null) の後は x が null に絞られて ?.ymd が never になる＝先に日数を見てから null を見る（当てる中身は同じ）
  assert.equal(daysToViewingOf(past.upcoming?.ymd ?? null, T), null);
  assert.equal(past.upcoming, null);
  // 予定が無い会話
  assert.equal(locateAt(base, T, false).upcoming, null);
  // 番の時刻より後に作られた予定は、番の時点ではまだ無い（cutAt）
  const later = locateAt({ ...base, viewingHistory: [{ ...vh("2026-12-27"), created_at: jstIso("2026-12-25T12:00:00") }] }, T, false);
  assert.equal(later.upcoming, null);
});

// ─── #1966 ⓪-4 作り手の門の印（2026-12-28 作業員W2・統括役の OK）───
const tks = (h: number, text: string, conf: string | null = "sure"): FMsg => ({ ...tk(h, text), staff_writer_confidence: conf });
t("作り手の門の印: 番の送信の直前12通＋送信の文に書類の語があれば docsGate・13通前と後の通は見ない（文は返さない）", () => {
  const mid = Array.from({ length: 12 }, (_, i) => (i % 2 ? tks(1 + i * 0.1, `通${i}`) : cust(1 + i * 0.1, `通${i}`)));
  const ms = [cust(0, "免許証あります"), ...mid, tks(3, "承知しました"), cust(4, "申込書ください")];
  assert.deepEqual(turnGateMarksOf(ms, at(3)), { docsGate: false, writerLabel: "sure" }, "免許証は13通前・申込書は送信の後");
  const ms11 = [cust(0, "免許証あります"), ...mid.slice(1), tks(3, "承知しました")];
  assert.equal(turnGateMarksOf(ms11, at(3)).docsGate, true, "12通前に入れば止める");
  assert.equal(turnGateMarksOf([cust(0, "こんにちは"), tks(1, "勤務先を教えてください")], at(1)).docsGate, true, "送信の文");
  assert.deepEqual(Object.keys(turnGateMarksOf(ms, at(3))).sort(), ["docsGate", "writerLabel"], "印だけ（文は持たない）");
  assert.deepEqual(turnGateMarksOf([...ms].reverse(), at(3)), turnGateMarksOf(ms, at(3)), "並んでいない通も並べ直して同じ");
});
t("作り手の門の印: 送信の書き手の札（takeuchi・sure／空＝missing／ほか＝other）・送信の通が無い時刻は両方 null", () => {
  const base = [cust(0, "こんにちは")];
  assert.equal(turnGateMarksOf([...base, tks(1, "はい")], at(1)).writerLabel, "sure");
  assert.equal(turnGateMarksOf([...base, tk(1, "はい", true, null)], at(1)).writerLabel, "missing", "AIX の通の札が空");
  assert.equal(turnGateMarksOf([...base, tks(1, "はい", "unsure")], at(1)).writerLabel, "other");
  assert.equal(turnGateMarksOf([...base, tk(1, "はい", false, "employee")], at(1)).writerLabel, "other");
  assert.deepEqual(turnGateMarksOf([...base, tks(1, "はい")], at(0)), { docsGate: null, writerLabel: null }, "お客様の通の時刻");
  assert.deepEqual(turnGateMarksOf([...base, tks(1, "はい")], at(2)), { docsGate: null, writerLabel: null }, "通の無い時刻");
});
t("作り手の門の印: fullTurnsOf の番の at は番の最初のこちらの通＝作り手が選ぶ送信（AIX が先で札が空の番は missing・従業員の後の番は竹内さんの通）", () => {
  const ms = [cust(0, "物件ありますか"), tk(1, "物件のご案内", true, null), tks(1.1, "ご確認ください"), cust(5, "ありがとうございます"), tks(6, "ご都合のよろしい日時はございますか")];
  const ours = fullTurnsOf(ms, [{ aix_type: "property_send", sent_at: at(1), created_at: at(1) }]);
  assert.equal(ours.length, 2);
  assert.deepEqual(ours.map((x) => turnGateMarksOf(ms, x.at).writerLabel), ["missing", "sure"], "1番目は AIX の通（札が空）が送信＝記録の書き手（device）と食い違う形");
  assert.equal(ours[0].writerSrc, "device");
  const ms2 = [cust(0, "こんにちは"), tk(1, "こんにちは", false, "employee"), cust(2, "質問です"), tks(3, "はい")];
  assert.deepEqual(fullTurnsOf(ms2, []).map((x) => turnGateMarksOf(ms2, x.at)), [{ docsGate: false, writerLabel: "sure" }]);
});
t("作り手の門の印（配線）: 記録は送信の札の確かさも読み、番ごとに turnGateMarksOf を足す・数えを summary に出す", () => {
  const src = readFileSync(join(__dirname, "..", "..", "full-record-turns.ts"), "utf8");
  assert.match(src, /select\("sender, text, created_at, staff_writer, staff_writer_confidence, staff_writer_source,/);
  assert.match(src, /\.\.\.turnGateMarksOf\(msgs, t\.at\),/);
  assert.match(src, /gateMarks: \{ docsGate: inS\.filter\(\(x\) => x\.docsGate === true\)\.length/);
  assert.ok(!/APPLY_DOCS_RE|applyDocsGateOf/.test(src), "記録を作る所で門を書かない（純関数を通す）");
});

// ─── #1975 作り手の窓の印・会話の表の行の印（2026-12-28 作業員W2・統括役の OK 案 A「記録だけにして、流れの物差しで決まりで外すに数える。赤にはしない」）───
t("作り手の窓の印: 直前の通（どの送り手でも）が送信の前 30日より前なら windowOut・ちょうど30日は内・直前の通が無い番は false・送信の通が無い時刻は null（文は返さない）", () => {
  const D = 24;
  assert.deepEqual(turnWindowMarkOf([cust(0, "物件ありますか"), tks(30 * D, "ご連絡いたします")], at(30 * D)), { windowOut: false }, "ちょうど30日は作り手の窓の内");
  assert.deepEqual(turnWindowMarkOf([cust(0, "物件ありますか"), tks(30 * D + 0.001, "ご連絡いたします")], at(30 * D + 0.001)), { windowOut: true }, "30日と3.6秒は外");
  const revival = [cust(0, "見積お願いします"), cust(0.1, "よろしくお願いします"), tks(0.2, "承知しました"), cust(0.3, "ありがとうございます"), tks(123.4 * D, "その後いかがでしょうか")];
  assert.equal(turnWindowMarkOf(revival, at(123.4 * D)).windowOut, true, "12/28 の dry の形（直前のお客様の通が 123日前）");
  assert.equal(turnWindowMarkOf(revival, at(0.2)).windowOut, false, "同じ会話の前の番は内");
  assert.equal(turnWindowMarkOf([cust(0, "a"), tks(700, "b"), tks(30 * D + 1, "c")], at(30 * D + 1)).windowOut, false, "直前の通はどの送り手でも（こちらの通が窓の内にあれば内）");
  assert.equal(turnWindowMarkOf([tks(1, "はじめまして")], at(1)).windowOut, false, "直前の通が無い番は外と決めない");
  assert.deepEqual(turnWindowMarkOf([cust(0, "a"), tks(1, "b")], at(0)), { windowOut: null }, "お客様の通の時刻");
  assert.deepEqual(turnWindowMarkOf([cust(0, "a"), tks(1, "b")], at(2)), { windowOut: null }, "通の無い時刻");
  assert.deepEqual(turnWindowMarkOf([...revival].reverse(), at(123.4 * D)), turnWindowMarkOf(revival, at(123.4 * D)), "並んでいない通も並べ直して同じ");
  const mixed = [cust(0, "a"), tks(700, "b"), tks(30 * D + 1, "c")];
  assert.deepEqual([turnWindowMarkOf([...mixed].reverse(), at(30 * D + 1)), turnWindowMarkOf([mixed[1], mixed[2], mixed[0]], at(30 * D + 1))], [{ windowOut: false }, { windowOut: false }], "並びが逆でも直前の通は一番新しい通（古い通を直前と取り違えない）");
  assert.deepEqual(Object.keys(turnWindowMarkOf(revival, at(123.4 * D))), ["windowOut"], "印だけ（文は持たない）");
});
t("作り手の窓の印: 記録の番の形は first のままで、窓の外は別の印（番の形を変えない・流れの物差しが決まりで外すに数える）", () => {
  const ms = [cust(0, "物件ありますか"), tks(0.5, "お探しします"), cust(1, "お願いします"), tks(131 * 24, "お久しぶりです")];
  const turns = fullTurnsOf(ms, []);
  assert.deepEqual(turns.map((x) => [x.joined, turnWindowMarkOf(ms, x.at).windowOut]), [["first", false], ["first", true]]);
});
t("作り手の窓の印・会話の表の行の印（配線）: 記録は番ごとに turnWindowMarkOf と convRow を足す・会話の表は主キーで束ねて読む・数えを summary に出す", () => {
  const src = readFileSync(join(__dirname, "..", "..", "full-record-turns.ts"), "utf8");
  assert.match(src, /\.\.\.turnGateMarksOf\(msgs, t\.at\),\s*\n\s*\/\/ #1975[^\n]*\n\s*\.\.\.turnWindowMarkOf\(msgs, t\.at\), convRow: convRowIds\.has\(c\),/);
  assert.match(src, /const \{ data, error \} = await sb\.from\("conversations"\)\.select\("id"\)\.in\("id", convs\.slice\(i, i \+ 100\)\);/);
  assert.ok(src.includes("if (error) throw new Error(`conversations（会話の行）: "), "読めない時は止める（全部 false にして静かに外さない）");
  assert.match(src, /windowOut: inS\.filter\(\(x\) => x\.windowOut === true\)\.length, noConv: inS\.filter\(\(x\) => x\.convRow === false\)\.length/);
  assert.ok(src.indexOf("const convRowIds = new Set<string>();") > src.indexOf("if (maxConv > 0) convs = convs.slice(0, maxConv);"), "会話を絞った後に読む");
  assert.ok(!/TURN_VECTOR_PREV_DAYS|30 \* 86_400_000|prevOutsideTurnWindowOf/.test(src), "記録を作る所で窓の日数と判定を書かない（純関数を通す）");
});

console.log(`\n${n} ok`);
