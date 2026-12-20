// 2026-12-21 W2（型E: AI は AIX・人は手打ち）。実物の番（12/09〜19）のスタッフの文から（名前と物件名は伏せた）
// 実行: npx tsx app/lib/__tests__/aix-by-text-turn.test.ts
import assert from "node:assert/strict";
import { viewingScheduleByText, aixTurnByText } from "../aix-by-text-turn";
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

console.log(`aix-by-text-turn: ${n} 通り ok`);
