// 2026-12-21 W2（型E: AI は AIX・人は手打ち）。実物の番（12/09〜19）のスタッフの文から（名前と物件名は伏せた）
// 実行: npx tsx app/lib/__tests__/aix-by-text-turn.test.ts
import assert from "node:assert/strict";
import { viewingScheduleByText, aixTurnByText, aixContentByText } from "../aix-by-text-turn";
import { classifyTurn, type WatchTurn } from "../../../scripts/lib/reply-match-daily";
let n = 0; const t = (name: string, ok: boolean) => { assert.ok(ok, name); n++; };

// 当てる（スタッフだけが知る案内の予定）
t("36bb96d9@12-17 時間の提案", viewingScheduleByText("前予定が入ってしまいましたので17：00ごろからお部屋ご案内させていただきたいのですがいかがでしょうか！！"));
t("36bb96d9@12-19 本日13:00から", viewingScheduleByText("かしこまりました！！\n本日13:00からお部屋ご案内させていただきます！！"));
t("36bb96d9@12-19 13:30大丈夫", viewingScheduleByText("かしこまりました！！ 13:30大丈夫です！！"));
t("36bb96d9@12-19 現地待ち合わせ", viewingScheduleByText("Aは現地エントランス前待ち合わせの程よろしくお願いいたします！！"));
t("36bb96d9@12-18 本日の時間帯", viewingScheduleByText("本日12:30〜14:00の間でしたらお部屋ご案内可能です！！"));
t("5f455f99@12-15 退去予定からの内覧日", viewingScheduleByText("Aは12月末退去予定となりますのでBと同様1/6日あたりからのご内覧が可能です！！"));
// 当てない（本物の外れ・関係ない文）
t("907950f1@12-18 確認の約束は当てない", !viewingScheduleByText("かしこまりました！！ 1番手でのお申し込みが入っておりますので、内覧可否含め確認させていただきます！！"));
t("af78236a@12-09 エリア外は当てない", !viewingScheduleByText("弊社 大阪の会社となり、愛媛県は内覧可能なエリア外となります。ご内覧ご希望の場合は地場の不動産仲介業者さんにてご内覧のほどよろしくお願い致します！！"));
t("b375bb14@12-16 確認の約束（物件確認した）", !viewingScheduleByText("お送り頂きましたAとBの2件、募集状況確認させて頂きます！！ 確認出来次第、御見積書とあわせてご連絡させて頂きます😊！！"));
t("ご内覧のご都合を聞く文は当てない", !viewingScheduleByText("ご内覧のご希望日時お教えいただけますでしょうか！！"));

// 見張りの理由
t("aix_by_text_staff_fact は一致", aixTurnByText({ verdict: "same_meaning", reason: "aix_by_text_staff_fact", brainAction: "property_check_result", staffTexts: ["管理会社に確認させていただきましたが、現在募集に出ていないとのことです！！"] }) === "watch_reason");
t("same_via_mapping は一致", aixTurnByText({ verdict: "same", reason: "same_via_mapping", brainAction: "property_check_result", staffTexts: ["x"] }) === "watch_reason");
t("理由が同じでも verdict が different なら数えない", aixTurnByText({ verdict: "different", reason: "aix_by_text_staff_fact", brainAction: "property_check_result", staffTexts: ["x"] }) === null);
t("内覧でない AIX は予定の文でも数えない", aixTurnByText({ verdict: "partial", reason: "aix_but_text", brainAction: "estimate_sheet", staffTexts: ["本日13:00からお部屋ご案内させていただきます"] }) === null);
t("acts_equal_close（確認の約束）は外れのまま", aixTurnByText({ verdict: "same_meaning", reason: "acts_equal_close", brainAction: "property_check_result", staffTexts: ["募集状況確認させて頂きます！！"] }) === null);

// classifyTurn: 既定 off は今まで通り・on で一致
const tk = (o: Partial<WatchTurn> & { vd?: Record<string, unknown> }): WatchTurn => ({ conversation_id: "c0000001-x", customer_turn_at: "2026-12-19T03:15:00Z", conv_status: "proposing", verdict: o.verdict ?? "partial", verdict_detail: { staff_writer: "employee", path: "AIX", ...(o.vd ?? {}) }, brain_reply_mode: "aix", brain_action: o.brain_action ?? "viewing_invite", draft_last: "", staff_texts: o.staff_texts ?? [{ text: "13:30大丈夫です！！" }], staff_aix: [] });
const prev = process.env.REPLY_MATCH_AIX_BY_TEXT;
delete process.env.REPLY_MATCH_AIX_BY_TEXT;
const off = classifyTurn(tk({ vd: { reason: "aix_but_text" } }));
t("off: 今まで通り外れ（場面）", off.judgeMatch === false && off.cause === "scene");
process.env.REPLY_MATCH_AIX_BY_TEXT = "on";
const on = classifyTurn(tk({ vd: { reason: "aix_but_text" } }));
t("on: 案内の時間の手打ちは一致", on.judgeMatch === true && on.cause === null);
const onCheck = classifyTurn(tk({ staff_texts: [{ text: "1番手でのお申し込みが入っておりますので、内覧可否含め確認させていただきます！！" }], vd: { reason: "aix_but_text" } }));
t("on: 確認の約束は外れのまま", onCheck.judgeMatch === false && onCheck.cause === "scene");
const onFact = classifyTurn(tk({ verdict: "same_meaning", brain_action: "property_check_result", staff_texts: [{ text: "管理会社に確認させていただきましたが、現在募集に出ていないとのことです！！" }], vd: { reason: "aix_by_text_staff_fact" } }));
t("on: 見張りの aix_by_text_staff_fact は一致", onFact.judgeMatch === true && onFact.cause === null);
if (prev === undefined) delete process.env.REPLY_MATCH_AIX_BY_TEXT; else process.env.REPLY_MATCH_AIX_BY_TEXT = prev;

// 2026-12-24 W1（統括役 12/24・型E 12問・REPLY_MATCH_AIX_BY_TEXT_KINDS 既定 off）: ブレインの AIX と同じ種類の中身の手打ち（文は形だけ借りて作った・名前と物件名は伏せた）
{
  t("申込の受け: 2番手にて・お申し込みさせていただきます", aixContentByText("application_push", ["かしこまりました！！\nA2番手にてお申し込みさせていただきます！！\nBはただいま2部屋が募集中となります！！"]) === "apply_accept" && aixContentByText("application_push", ["かしこまりました！！ Aのお部屋お申し込みさせていただきます！！"]) === "apply_accept");
  t("申込の後押しの文（お気に召されましたら…いかがでしょうか）は当てない＝AI が書ける返信", aixContentByText("application_push", ["かしこまりました！！\nお気に召されましたらお部屋のお申し込みさせて頂きますがいかがでしょうか😊！！"]) === null);
  t("申込の後押しの AIX に管理会社に確かめた入居時期の手打ちは当てない（違う種類の中身）", aixContentByText("application_push", ["A205号室\n\n管理会社に入居可能時期交渉させていただきましたが、即日ご入居可能なお部屋となります。とのことです！！"]) === null);
  t("保証会社: 名前と種類", aixContentByText("guarantor_info", ["株式会社〇〇賃貸保証という保証会社となり、独立系の保証会社となります！！"]) === "guarantor" && aixContentByText("guarantor_info", ["保証会社 〇〇株式会社となり信用系の保証会社となります！！"]) === "guarantor");
  t("保証会社の確認の約束は当てない", aixContentByText("guarantor_info", ["保証会社につきましては管理会社に確認させていただきます！！"]) === null && aixContentByText("guarantor_info", ["独立系の保証会社かどうか管理会社に確認させていただきます！！"]) === null);
  t("費用の内訳: 項目と金額・見積書の直し", aixContentByText("cost_breakdown", ["[画像]", "失礼いたしました！！\n物件資料記載の保証金66,000円の表記が見積書から消えておりました！！\n35,000円はスモ割となり割引額となります！！"]) === "cost_breakdown");
  t("費用の内訳: 金額の無い文は当てない", aixContentByText("cost_breakdown", ["かしこまりました！！ ご確認ください！！"]) === null);
  t("内覧の予定: 時刻＋建物の前にて待ち合わせ・案内の時刻の変更", aixContentByText("viewing_invite", ["かしこまりました！！ 14:15分A前にて待ち合わせの程よろしくお願い致します！！"]) === "viewing_schedule" && aixContentByText("meeting_place", ["かしこまりました！！ 本日のご案内を14時に変更させていただきます！！"]) === "viewing_schedule");
  t("内覧の予定: 内覧可否の確認の約束は当てない（本物の外れ）", aixContentByText("viewing_invite", ["かしこまりました！！ 1番手でのお申し込みが入っておりますので、内覧可否含め確認させていただきます！！"]) === null);
  t("ブレインの AIX の種類が違えば当てない（見積書の AIX に申込の受け）", aixContentByText("estimate_sheet", ["かしこまりました！！ Aのお部屋お申し込みさせていただきます！！"]) === null && aixContentByText("viewing_invite", ["かしこまりました！！ Aのお部屋お申し込みさせていただきます！！"]) === null && aixContentByText("cost_breakdown", ["独立系の保証会社となります！！"]) === null && aixContentByText(null, ["保証会社 〇〇株式会社となり信用系の保証会社となります！！"]) === null);
  const prevK = process.env.REPLY_MATCH_AIX_BY_TEXT_KINDS;
  const turnApply = tk({ brain_action: "application_push", staff_texts: [{ text: "かしこまりました！！\nA2番手にてお申し込みさせていただきます！！" }], vd: { reason: "aix_but_text" } });
  delete process.env.REPLY_MATCH_AIX_BY_TEXT_KINDS;
  const offK = classifyTurn(turnApply);
  process.env.REPLY_MATCH_AIX_BY_TEXT_KINDS = "on";
  const onK = classifyTurn(turnApply);
  const onKPush = classifyTurn(tk({ brain_action: "application_push", staff_texts: [{ text: "お気に召されましたらお申し込みいかがでしょうか😊！！" }], vd: { reason: "aix_but_text" } }));
  if (prevK === undefined) delete process.env.REPLY_MATCH_AIX_BY_TEXT_KINDS; else process.env.REPLY_MATCH_AIX_BY_TEXT_KINDS = prevK;
  t("既定 off は今まで通り外れ・on で申込の受けの手打ちは一致・後押しの文は外れのまま", offK.judgeMatch === false && offK.cause === "scene" && onK.judgeMatch === true && onK.cause === null && onKPush.judgeMatch === false);
}

console.log(`aix-by-text-turn: ${n} 通り ok`);
