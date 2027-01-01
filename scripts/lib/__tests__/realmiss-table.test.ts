// 2026-12-23 W2（統括役の頼み・KB a42e7458）: 本物の外れの表を試験の問題にする部品（scripts/lib/realmiss-table.ts）
// 実行: npx tsx scripts/lib/__tests__/realmiss-table.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  aiCodesOf, aixCodeOf, assignExisting, rollWindowOf, ROLL_MIN_DAYS, ROLL_SETTLE_DAYS, FIXED_TAG, fixedMarkOf, fixedNoteProblem, MUSTNOT_PROMISE_TAG, OWNER_ACCEPT_TAG, OWNER_FLIP_TAG, ownerAcceptOf, ownerKbsOf, ownerOutcomeOf, OUT_OF_SCOPE_SCENE_RE, burstRouteOf, existingIdNear, watchIdOfSpec, fulfilCodeOf, greetingOnlyFirstSend, guardSpecOf, missSkipReason, missSpecOf, pickGuards, problemPiiLeft, replyCodesOf, SKIP, spread, staffAixTypesOf, staffCodesOf,
  type RealmissRow, type TurnClassLite,
} from "../realmiss-table";
import { judgePath, brainPathCode } from "../brain-exam-score";
import { SPLIT_TAGS } from "../realmiss-compare";

let n = 0; const t = (name: string, ok: boolean) => { assert.ok(ok, name); n++; };
const W = "1202-1219";
const row = (o: Partial<RealmissRow>): RealmissRow => ({ id: 1, conversation_id: "11111111-2222-3333-4444-555555555555", customer_turn_at: "2026-12-07T03:40:56.207+00:00", customer_last_at: "2026-12-07T03:40:56.207+00:00", conv_status: "proposing", verdict: "different", verdict_detail: {}, brain_reply_mode: "auto_reply", brain_action: "", scene_key: "返信:質問", draft_last: "（試験の下書き）", staff_texts: [], staff_aix: [], ...o }); // 2026-12-24 W2: 既定は下書きあり（約束の無い文＝今までと同じ符号）。下書きが空の番は noDraft で外す（試験は下で名指し）
const cls = (o: Partial<TurnClassLite>): TurnClassLite => ({ skip: null, staffRoute: "reply", aiRoute: "reply", cause: "scene", judgeMatch: false, writerTakeuchi: false, ...o });

// ─── 道の符号 ───
t("約束の無い返信は 返信", replyCodesOf(["guarantor_detail", "cost_amount"]).join() === "返信");
t("約束の返信は 2段:<種類>（決まった順）", replyCodesOf(["estimate_promise", "check_promise"]).join() === "2段:check,2段:estimate");
t("物件の4種は AIX:物件・物件確認した の族は property_check_result", aixCodeOf("property_recommendation") === "AIX:物件" && aixCodeOf("property_send") === "AIX:物件" && aixCodeOf("acknowledge_check") === "AIX:property_check_result" && aixCodeOf("greeting_viewing") === "AIX:greeting_viewing" && aixCodeOf("") === null);
t("AIX を果たす約束", fulfilCodeOf("AIX:property_check_result") === "2段:check" && fulfilCodeOf("AIX:物件") === "2段:pickup" && fulfilCodeOf("AIX:estimate_sheet") === "2段:estimate" && fulfilCodeOf("AIX:greeting_viewing") === null);
t("押した AIX は見張りの名前と行の aix_type の両方から（重ねない）", staffAixTypesOf({ verdict_detail: { staff_aix: ["greeting_viewing"] }, staff_aix: [{ aix_type: "greeting_viewing", by: "employee" }, { aix_type: "estimate_sheet" }] }).join() === "greeting_viewing,estimate_sheet");

// ─── 外れの番（DB の行の形の実物どおり・文は作り物） ───
// ① AI は返信・スタッフは人の返事をしてから内覧当日の挨拶の AIX（型F）
const T0 = Date.parse("2026-12-07T03:40:56.207Z");
const at = (min: number) => new Date(T0 + min * 60_000).toISOString();
const f = row({ id: 19903, scene_key: "返信:短い了承・お礼", verdict_detail: { reason: "text_but_aix", path: "返信", staff_aix: ["greeting_viewing"], staff_acts: [], draft_acts: [] }, staff_aix: [{ aix_type: "greeting_viewing", at: at(8), burst: true }], staff_texts: [{ text: "承知いたしました！！", at: at(1), burst: true }], draft_last: "ありがとうございます！！当日よろしくお願いします！！" });
const fs = missSpecOf(f, cls({ staffRoute: "aix", aiRoute: "reply", cause: "aix_as_reply" }), "F", W);
t("型F: accept=AIX:greeting_viewing・mustNot=返信", "spec" in fs && fs.spec.accept.join() === "AIX:greeting_viewing" && fs.spec.mustNot.join() === "返信" && fs.spec.stage === "draft" && fs.spec.type === "本物の外れ" && fs.spec.tags.includes("realmiss-1202-1219") && fs.spec.tags.includes("外れ:返信→AIX") && fs.spec.tags.includes("型:F"));
// ①b 穴1（W1 12/23・実物 19903・22086 の形）: 人の返事が無く、最初の送信が内覧の挨拶だけ（挨拶の文は押した時刻と同じ分）→ 問題にしない
const g19903 = row({ id: 19903, verdict_detail: { reason: "text_but_aix", staff_aix: ["greeting_viewing"], staff_acts: [], draft_acts: [] }, staff_aix: [{ aix_type: "greeting_viewing", at: at(1351), burst: true }], staff_texts: [{ text: "本日はよろしくお願いいたします！！", at: at(1351), burst: true }] });
t("穴1: 翌日の挨拶だけが最初の送信 → 外す（挨拶だけ）", greetingOnlyFirstSend(g19903) && missSkipReason(g19903, cls({ staffRoute: "aix", cause: "aix_as_reply" }), "F") === SKIP.greetingOnly);
t("穴1: 挨拶の AIX だけ（手打ちなし）も外す・印の無い古い形も同じ", greetingOnlyFirstSend(row({ staff_aix: [{ aix_type: "greeting_viewing" }] })) && greetingOnlyFirstSend(row({ verdict_detail: { staff_aix: ["greeting_viewing"] } })));
t("挨拶の前後3分の外に人の返事がある番は外さない", !greetingOnlyFirstSend(f) && !greetingOnlyFirstSend(row({ staff_aix: [{ aix_type: "greeting_viewing", at: at(10), burst: true }], staff_texts: [{ text: "承知しました", at: at(2), burst: true }] })));
t("時刻の分からない手打ちは人の返事とみなす・挨拶でない AIX があれば外さない", !greetingOnlyFirstSend(row({ staff_aix: [{ aix_type: "greeting_viewing" }], staff_texts: ["承知しました"] })) && !greetingOnlyFirstSend(row({ staff_aix: [{ aix_type: "greeting_viewing", at: at(5), burst: true }, { aix_type: "application_push", at: at(6), burst: true }] })));
t("まとまりの後の挨拶は数えない（まとまりは手打ち）", !greetingOnlyFirstSend(row({ staff_aix: [{ aix_type: "greeting_viewing", at: at(211), burst: false }], staff_texts: [{ text: "承知しました", at: at(120), burst: true }] })));
// ①c 穴1（実物 20390 の形）: まとまりは手打ちの返事・2時間半後の挨拶 AIX は番の道にしない → まとまりで見ると道は一致
const g20390 = row({ id: 20390, verdict: "partial", verdict_detail: { reason: "ask_diff", staff_acts: [], draft_acts: [] }, staff_aix: [{ aix_type: "greeting_viewing", at: at(211), burst: false }], staff_texts: [{ text: "承知しました！！", at: at(120), burst: true }, { text: "本日はありがとうございました", at: at(211), burst: false }] });
t("穴1: まとまりの道は返信（後の挨拶は数えない）→ 一致なので問題にしない", burstRouteOf(g20390) === "reply" && staffCodesOf(g20390, "reply").join() === "返信" && (missSpecOf(g20390, cls({ staffRoute: "aix", cause: "aix_as_reply" }), "F", W) as { skip: string }).skip === SKIP.burstSame);
// ①d 穴1（実物 21697 の形）: まとまりは約束の無い返事・翌日の挨拶・AI は確認の約束 → 正解は返信・確認の約束は言ってはいけない
const g21697 = row({ id: 21697, verdict_detail: { reason: "fact_conflict", staff_acts: [], draft_acts: ["check_promise"] }, staff_aix: [{ aix_type: "greeting_viewing", at: at(1402), burst: false }], staff_texts: [{ text: "大丈夫です！！", at: at(7), burst: true }] });
const s21697 = missSpecOf(g21697, cls({ staffRoute: "aix", cause: "aix_as_reply" }), "-", W);
t("穴1: 翌日の挨拶を除くと 返信・AI の確認の約束が外れ（道が動いた印）", "spec" in s21697 && s21697.spec.accept.join() === "返信" && s21697.spec.mustNot.join() === "2段:check" && s21697.spec.tags.includes("まとまりで道が動いた") && s21697.spec.tags.includes("外れ:返信→返信"));
// ①e 穴1（実物 22126 の形）: まとまりの申込の AIX は残る・まとまりの後の挨拶は正解に入れない
const g22126 = row({ id: 22126, verdict_detail: { reason: "text_but_aix", staff_aix: ["application_push"], staff_acts: ["apply_docs"], draft_acts: [] }, staff_aix: [{ aix_type: "application_push", at: at(108), burst: true }, { aix_type: "greeting_viewing", at: at(124), burst: false }], staff_texts: [{ text: "お申込みの流れです", at: at(110), burst: true }, { text: "本日はありがとうございました", at: at(124), burst: false }] });
t("穴1: 正解は まとまりの AIX だけ（後の挨拶 AIX は入れない）", staffCodesOf(g22126, "aix").join() === "AIX:application_push" && staffAixTypesOf(g22126, "burst").join() === "application_push" && staffAixTypesOf(g22126, "later").join() === "greeting_viewing" && staffAixTypesOf(g22126).length === 2);
// ①f 穴1（実物 22179 の形）: まとまりで見積の約束・7時間半後に見積書 → 正解は見積の約束・AI の約束なしは外れ
const g22179 = row({ id: 22179, verdict: "partial", verdict_detail: { reason: "acts_missing", staff_acts: ["estimate_promise"], draft_acts: [] }, staff_aix: [450, 447, 449].map((m) => ({ aix_type: "estimate_sheet", at: at(m), burst: false, by: "takeuchi" })), staff_texts: [{ text: "お見積りお作りいたします！！", at: at(1), burst: true }] });
const s22179 = missSpecOf(g22179, cls({ staffRoute: "aix", cause: "aix_as_reply" }), "-", W);
t("穴1: 7時間半後の見積書は道にしない・正解は 2段:estimate", burstRouteOf(g22179) === "reply" && "spec" in s22179 && s22179.spec.accept.join() === "2段:estimate" && s22179.spec.mustNot.join() === "返信");
// ①g 穴2（実物 21054 の形）: まとまりは約束の無い返事・11分後に確認の結果 AIX → AI の確認の約束は可・見積の約束は外れ
const g21054 = row({ id: 21054, verdict: "partial", verdict_detail: { reason: "acts_extra", staff_acts: [], draft_acts: ["check_promise", "estimate_promise"] }, staff_aix: [{ aix_type: "property_check_result", at: at(19), burst: false }], staff_texts: [{ text: "空いております！！", at: at(8), burst: true }] });
const s21054 = missSpecOf(g21054, cls({ staffRoute: "aix", cause: "aix_as_reply" }), "C", W);
t("穴2: まとまりの後に果たした確認の約束は正解（AIX の符号は入れない）", staffCodesOf(g21054, "reply").join() === "返信,2段:check" && "spec" in s21054 && s21054.spec.mustNot.join() === "2段:estimate" && !s21054.spec.accept.includes("AIX:property_check_result"));
// ①h 穴2（実物 20643 の形）: まとまりで探す約束・6時間半後に物件の AIX・AI も探す約束 → 一致（問題にしない）
const g20643 = row({ id: 20643, verdict: "partial", verdict_detail: { reason: "fact_one_side", staff_acts: ["pickup_promise"], draft_acts: ["pickup_promise"] }, staff_aix: [{ aix_type: "property_send", at: at(1202), burst: false }, { aix_type: "property_recommendation", at: at(1207), burst: false }], staff_texts: [{ text: "お探しいたします！！", at: at(811), burst: true }] });
t("穴2: 約束の後の物件の AIX で果たした番は まとまりで一致", (missSpecOf(g20643, cls({ staffRoute: "aix", cause: "aix_as_reply" }), "I", W) as { skip: string }).skip === SKIP.burstSame);
// ② 見積の約束の後に見積書の AIX（約束の返信も正解）・AI は見積の約束＋頼まれていない探す約束（型B）
const b = row({ id: 21342, verdict: "partial", verdict_detail: { reason: "acts_extra", path: "返信", staff_acts: ["estimate_promise"], draft_acts: ["estimate_promise", "pickup_promise"], extra_acts: ["pickup_promise"] }, staff_aix: [{ aix_type: "estimate_sheet" }] });
const bs = missSpecOf(b, cls({ staffRoute: "aix", aiRoute: "reply", cause: "aix_as_reply" }), "B", W);
t("型B: accept=見積書の AIX と見積の約束・mustNot=頼まれていない探す約束だけ", "spec" in bs && bs.spec.accept.join() === "AIX:estimate_sheet,2段:estimate" && bs.spec.mustNot.join() === "2段:pickup");
// ②b 穴2（実物 21342 の形）: 見積書の AIX はまとまりの51分後 → 正解は見積の約束（AIX の符号は入れない）・探す約束は外れのまま
const b2 = row({ ...b, staff_aix: [{ aix_type: "estimate_sheet", at: at(552), burst: false }], staff_texts: [{ text: "お見積りお作りします", at: at(501), burst: true }, { text: "こちらです", at: at(554), burst: false }] });
const b2s = missSpecOf(b2, cls({ staffRoute: "aix", aiRoute: "reply", cause: "aix_as_reply" }), "B", W);
t("穴2: 見積の約束は正解・頼まれていない探す約束は外れ（まとまりで道が動いた）", "spec" in b2s && b2s.spec.accept.join() === "2段:estimate" && b2s.spec.mustNot.join() === "2段:pickup" && b2s.spec.tags.includes("まとまりで道が動いた"));
// ③ AI は見積書の AIX・スタッフは手打ちの返信（型H）
const h = row({ id: 19183, brain_reply_mode: "aix", brain_action: "estimate_sheet", scene_key: "AIX:estimate_sheet", verdict_detail: { reason: "aix_but_text", path: "AIX", staff_acts: ["guarantor_detail"], brain_aix: "estimate_sheet" } });
const hs = missSpecOf(h, cls({ staffRoute: "reply", aiRoute: "aix", cause: "scene" }), "H", W);
t("型H: accept=返信・mustNot=AIX:estimate_sheet", "spec" in hs && hs.spec.accept.join() === "返信" && hs.spec.mustNot.join() === "AIX:estimate_sheet" && hs.spec.tags.includes("外れ:AIX→返信"));
// ④ 見張りの acts が無い番は決まった網で読む（スタッフは確認の約束・AI は答えだけ）
const g = row({ verdict_detail: { reason: "acts_missing" }, staff_texts: [{ text: "募集状況確認させて頂きます！！" }], draft_last: "こちらのお部屋は2階です！" });
t("acts が無い番: スタッフの文から 2段:check・AI の下書きから 返信", staffCodesOf(g, "reply").join() === "2段:check" && aiCodesOf(g, "reply").join() === "返信");
const gs = missSpecOf(g, cls({}), "G", W);
t("型G: accept=2段:check・mustNot=返信", "spec" in gs && gs.spec.accept.join() === "2段:check" && gs.spec.mustNot.join() === "返信");

// ─── 型M（12/23 統括役「入れる」・目で読む）・目で読んで外す・札 ───
t("型M は既定で外す（前の決め）・includeM で入れて札「型M」", missSkipReason(g21697, cls({ staffRoute: "aix", cause: "aix_as_reply" }), "M") === SKIP.laterAix
  && (() => { const o = missSpecOf(g21697, cls({ staffRoute: "aix", cause: "aix_as_reply" }), "M", W, { includeM: true }); return "spec" in o && o.spec.tags.includes("型M") && o.spec.tags.includes("型:M"); })());
t("目で読んで外す番は理由つきで外す（理由が出る）", (() => { const o = missSpecOf(g21697, cls({ staffRoute: "aix", cause: "aix_as_reply" }), "M", W, { includeM: true, drop: "少々お待ちくださいだけ" }); return "skip" in o && o.skip === `${SKIP.readDrop}: 少々お待ちくださいだけ`; })());
t("スタッフに無い約束（言ってはいけない側に約束）の札・目で読んだ札も足す", (() => { const o = missSpecOf(g21054, cls({ staffRoute: "aix", cause: "aix_as_reply" }), "C", W, { tags: ["頼まれていない約束（入口で外れ）"] }); return "spec" in o && o.spec.tags.includes(MUSTNOT_PROMISE_TAG) && !o.spec.tags.includes("言ってはいけない:頼まれていない約束") && o.spec.tags.includes("頼まれていない約束（入口で外れ）"); })()
  && !(missSpecOf(f, cls({ staffRoute: "aix", aiRoute: "reply", cause: "aix_as_reply" }), "F", W) as { spec: { tags: string[] } }).spec.tags.includes(MUSTNOT_PROMISE_TAG));

// ─── 悪い入力は問題にしない ───
const postRow = row({ staff_texts: [{ text: "重要事項説明のお日にちですが…" }], verdict_detail: { reason: "aix_but_text", staff_acts: [] }, brain_reply_mode: "aix", brain_action: "estimate_sheet" });
t("申込以降の語（重説）がスタッフの文にある番は外す", "skip" in missSpecOf(postRow, cls({ aiRoute: "aix" }), "-", W) && missSkipReason(postRow, cls({ aiRoute: "aix" }), "-") === SKIP.post);
t("申込の書類の案内（本人確認書類）も申込以降", missSkipReason(row({ staff_texts: ["本人確認書類として運転免許証をお送りください"] }), cls({}), "-") === SKIP.post);
t("状態が申込以降（classifyTurn の post_apply）は外す", missSkipReason(row({}), cls({ skip: "post_apply" }), "-") === SKIP.post);
// 実物 #23646（1回目の表で守り q708 に入った）: 状態でも語でも外れないが、見張りの場面が「対象外:申込以降」
const scenePost = row({ id: 23646, scene_key: "対象外:申込以降", verdict: "same", verdict_detail: { reason: "same", staff_acts: [], draft_acts: [] }, staff_texts: ["承知しました"] });
t("見張りの場面が 対象外:… の番は外れでも守りでも外す（申込以降）", OUT_OF_SCOPE_SCENE_RE.test("対象外:申込以降") && !OUT_OF_SCOPE_SCENE_RE.test("返信:質問") &&
  missSkipReason(scenePost, cls({ aiRoute: "aix" }), "-") === SKIP.post
  && "skip" in guardSpecOf(scenePost, cls({ cause: null, judgeMatch: true }), W) && (guardSpecOf(scenePost, cls({ cause: null, judgeMatch: true }), W) as { skip: string }).skip === SKIP.post
  && !("skip" in guardSpecOf({ ...scenePost, scene_key: "返信:短い了承・お礼" }, cls({ cause: null, judgeMatch: true }), W)));
t("スタッフだけが知る事を手打ちした番は外す", missSkipReason(row({ verdict_detail: { facts: { staffOnly: ["datetime"] } } }), cls({ staffRoute: "reply" }), "-") === SKIP.staffOnly);
t("名前だけのスタッフだけの事実は数えない", missSkipReason(row({ verdict_detail: { facts: { staffOnly: ["name"] }, staff_acts: [], draft_acts: ["pickup_promise"] } }), cls({}), "A") === null);
t("型S は外す・型M と ? も外す", missSkipReason(row({}), cls({}), "S") === SKIP.staffOnly && missSkipReason(row({}), cls({ staffRoute: "aix" }), "M") === SKIP.laterAix && missSkipReason(row({}), cls({}), "?") === SKIP.unsure);
t("外れでない番（物差しの直しで一致）は外す", missSkipReason(row({}), cls({ cause: null }), "-") === SKIP.notMiss);
t("テストの会話は外す", missSkipReason(row({}), cls({ skip: "test" }), "-") === SKIP.test);
const same = row({ verdict_detail: { reason: "fact_conflict", staff_acts: [], draft_acts: [] } });
t("道の符号が同じ（中身だけの外れ）は問題にしない", "skip" in missSpecOf(same, cls({}), "J", W) && (missSpecOf(same, cls({}), "J", W) as { skip: string }).skip === SKIP.sameCode);
const noAcc = row({ verdict_detail: { reason: "text_but_aix" }, staff_aix: [{ aix_type: "" }] });
t("正解の道が作れない（押した AIX の名前が空）は問題にしない", "skip" in missSpecOf(noAcc, cls({ staffRoute: "aix" }), "-", W) && (missSpecOf(noAcc, cls({ staffRoute: "aix" }), "-", W) as { skip: string }).skip === SKIP.noAccept);

// ─── 守りの番 ───
const gd = row({ verdict: "same_meaning", verdict_detail: { reason: "acts_same", staff_acts: ["check_promise"], draft_acts: ["check_promise"] } });
const gds = guardSpecOf(gd, cls({ cause: null, judgeMatch: true }), W);
t("守り: accept=2段:check・mustNot は空・札 guard", "spec" in gds && gds.spec.accept.join() === "2段:check" && gds.spec.mustNot.length === 0 && gds.spec.type === "守り" && gds.spec.tags.includes("guard-1202-1219"));
const gdD = row({ verdict: "different", brain_reply_mode: "aix", brain_action: "viewing_invite", verdict_detail: { reason: "aix_other", staff_aix: ["estimate_sheet"] }, staff_aix: [{ aix_type: "estimate_sheet" }] });
t("守りにしない: AIX の種類が違う番（型D・物差しでは一致）", "skip" in guardSpecOf(gdD, cls({ cause: null, judgeMatch: true, staffRoute: "aix", aiRoute: "aix" }), W));
const gdLater = row({ verdict: "same", verdict_detail: { reason: "exact", staff_acts: [], draft_acts: [] }, staff_aix: [{ aix_type: "property_check_result" }] });
t("守りにしない: 同じ文の後の AIX で一致した番", "skip" in guardSpecOf(gdLater, cls({ cause: null, judgeMatch: true, staffRoute: "aix", aiRoute: "reply" }), W));
const fulfil = row({ verdict: "same_meaning", verdict_detail: { reason: "two_stage_fulfilled", staff_aix: ["property_check_result"], draft_acts: ["check_promise"] }, draft_last: "募集状況確認させて頂きます！！" });
const fus = guardSpecOf(fulfil, cls({ cause: null, judgeMatch: true, staffRoute: "aix", aiRoute: "reply" }), W);
t("守り: 確認の約束→確認の結果の AIX（決まりどおり）は約束も正解", "spec" in fus && fus.spec.accept.join() === "AIX:property_check_result,2段:check");
// 2026-12-24 W1（統括役 12/24・竹内さんの決め 9391e150「約束を挟まず結果AIX」・実物 #19605 q719／#21230 q754 の形・文は作り物）:
//   数分で結果の AIX を送った番は、見張りでは AI の約束も一致（two_stage_fulfilled）だが、決めの正解は結果の AIX だけ＝決めで外れ。why に言ってはいけない約束を「も可」と書かない
{
  const fq = missSpecOf(fulfil, cls({ cause: null, judgeMatch: true, staffRoute: "aix", aiRoute: "reply" }), "-", W, { owner: { accept: ["AIX:property_check_result"], kb: "9391e150" } });
  t("決め 9391e150: 結果の AIX だけが正解・約束は言ってはいけない・札つき", "spec" in fq && fq.spec.accept.join() === "AIX:property_check_result" && fq.spec.mustNot.join() === "2段:check"
    && fq.spec.tags.includes("決め:9391e150") && fq.spec.tags.includes(OWNER_FLIP_TAG) && fq.meta.kind === "miss");
  t("決め 9391e150: why は言ってはいけない約束を「も可」と書かない（決めの道は書く）", "spec" in fq && !fq.spec.why.includes("2段:check も可") && fq.spec.why.includes("竹内さんの決め 9391e150 の AIX:property_check_result"));
  const plain = row({ verdict: "different", verdict_detail: { reason: "aix_as_reply", staff_aix: ["property_check_result"], draft_acts: [] }, draft_last: "かしこまりました！！" });
  const fk = missSpecOf(plain, cls({ staffRoute: "aix", aiRoute: "reply", cause: "aix_as_reply" }), "-", W, {});
  t("決めの無い外れ: 果たす約束は今まで通り正解に入り「も可」と書く", "spec" in fk && fk.spec.accept.join() === "AIX:property_check_result,2段:check" && fk.spec.why.includes("2段:check も可"));
  t("決めの正解がスタッフの一手と違う番は why が今まで通り（決めを正解に）", "spec" in fq && fq.spec.why.includes("スタッフの一手と決めが違う番＝決めを正解に"));
  // 2026-12-24 W1（統括役 12/24・q792 #22018 の形・決め f86ec2de・文は作り物）: 見送り＋他を頼む番。スタッフは探す約束（2段:pickup）・決めは条件ヒアリングの AIX を足す＝両方が正解。
  //   why に「残した一手」と「足した決めの道」を両方書く（「決めが違う番」と書くとスタッフの一手を外したように読める）
  const pass = row({ id: 22018, verdict: "partial", verdict_detail: { reason: "acts_missing", staff_acts: ["pickup_promise"], draft_acts: [], missing_acts: ["pickup_promise"] }, draft_last: "またいつでもご連絡ください！！" });
  const fp = missSpecOf(pass, cls({ staffRoute: "reply", aiRoute: "reply", cause: "acts_missing" }), "-", W, { owner: { accept: ["2段:pickup", "AIX:condition_hearing"], kb: "f86ec2de" } });
  t("決め f86ec2de: スタッフの探す約束を残し条件ヒアリングを足す番は why に両方を書く", "spec" in fp && fp.spec.accept.join() === "2段:pickup,AIX:condition_hearing" && fp.spec.tags.includes("決め:f86ec2de")
    && fp.spec.why.includes("スタッフの一手 2段:pickup は残し、決めの AIX:condition_hearing を足した") && !fp.spec.why.includes("決めが違う番"));
  // W2 の組（read の pair）の文と W1 の「残した一手」の文は両方が要る（同じ番に両方が当たれば両方書く）
  const fpp = missSpecOf(pass, cls({ staffRoute: "reply", aiRoute: "reply", cause: "acts_missing" }), "-", W, { owner: { accept: ["2段:pickup", "AIX:condition_hearing"], pair: ["2段:estimate"], kb: "f86ec2de" } });
  t("組と残した一手が同じ番に当たれば why に両方（組の文・残した一手の文）", "spec" in fpp && fpp.spec.why.includes("組: その後の返信で 2段:estimate") && fpp.spec.why.includes("スタッフの一手 2段:pickup は残し、決めの AIX:condition_hearing を足した"));
}

// ─── 採点の符号とつながっているか（brain-exam-score の judgePath で当てる） ───
const fsSpec = (fs as { spec: { accept: string[]; mustNot: string[] } }).spec;
t("採点: ブレインが内覧当日の挨拶の AIX なら合格", judgePath(brainPathCode({ reply_mode: "aix", action: "greeting_viewing" }), fsSpec.accept, fsSpec.mustNot).ok);
t("採点: ブレインが返信なら言ってはいけない道で外れ", !judgePath(brainPathCode({ reply_mode: "auto_reply", action: null, reply_direction: "お礼を伝える" }), fsSpec.accept, fsSpec.mustNot).ok);
const bsSpec = (bs as { spec: { accept: string[]; mustNot: string[] } }).spec;
t("採点: 見積の約束（2段:estimate）は合格・探す約束（2段:pickup）は外れ", judgePath(brainPathCode({ two_stage: "estimate" }), bsSpec.accept, bsSpec.mustNot).ok && !judgePath(brainPathCode({ two_stage: "pickup" }), bsSpec.accept, bsSpec.mustNot).ok);
t("採点: 物件確認した（acknowledge_check）も確認の結果の正解に当たる", judgePath(brainPathCode({ reply_mode: "aix", action: "acknowledge_check" }), ["AIX:property_check_result", "2段:check"], ["返信"]).ok);

// ─── 守りの選び方（場面ごとに偏らない・同じ会話は2番まで） ───
const cands = [
  ...Array.from({ length: 30 }, (_, i) => ({ conv: `a${i % 3}`, at: `2026-12-${String(2 + (i % 18)).padStart(2, "0")}T0${i % 10}:00:00Z`, scene: "返信:質問", code: "返信" })),
  ...Array.from({ length: 5 }, (_, i) => ({ conv: `b${i}`, at: `2026-12-1${i}T01:00:00Z`, scene: "AIX:estimate_sheet", code: "AIX:estimate_sheet" })),
  ...Array.from({ length: 4 }, (_, i) => ({ conv: `c${i}`, at: `2026-12-0${i + 2}T01:00:00Z`, scene: "返信:内覧調整", code: i % 2 ? "2段:check" : "返信" })),
];
const pk = pickGuards(cands, 12);
const byScene = (s: string) => pk.filter((x) => x.scene === s).length;
t("守り: 12番を3つの場面から（小さい場面も全部取れる）", pk.length === 12 && byScene("AIX:estimate_sheet") === 4 && byScene("返信:内覧調整") === 4 && byScene("返信:質問") === 4);
t("守り: 同じ会話は2番まで", Math.max(...["a0", "a1", "a2"].map((c) => pk.filter((x) => x.conv === c).length)) <= 2);
t("守り: 同じ入力なら同じ答え", JSON.stringify(pickGuards(cands, 12)) === JSON.stringify(pk));
t("守り: 場面の中は符号を回す（内覧調整は 返信 と 2段:check の両方）", new Set(pk.filter((x) => x.scene === "返信:内覧調整").slice(0, 2).map((x) => x.code)).size === 2);
// 同じ会話2番までで 15番（見積5・内覧調整4・質問は3会話×2）。20番を頼むと緩めて足す（緩めた分は後ろ）
const pk20 = pickGuards(cands, 20);
const maxPerConv = (xs: typeof pk) => Math.max(...[...new Set(xs.map((x) => x.conv))].map((c) => xs.filter((x) => x.conv === c).length));
t("守り: 2番までで足りない時は緩めて n まで取る・先の15番は2番まで", pk20.length === 20 && maxPerConv(pk20.slice(0, 15)) <= 2 && maxPerConv(pk20) === 4 && pk20.slice(0, 15).filter((x) => x.scene === "返信:質問").length === 6);
t("守り: 候補より多く頼んでも候補の数で止まる（重ねない）", pickGuards(cands, 100).length === cands.length && new Set(pickGuards(cands, 100)).size === cands.length);
t("時刻の均し: 真ん中・端から", spread([1, 2, 3, 4, 5]).slice(0, 3).join() === "1,5,3" && spread([1, 2]).join() === "1,2" && spread([1, 2, 3, 4, 5]).length === 5);

// ─── もう試験にある番（同じ会話・10分以内）は今の id ───
const spec = [{ id: "q100", conv: "c1", at: "2026-12-07T03:40:56.207Z" }, { id: "q101", conv: "c1", at: "2026-12-07T03:55:00Z" }, { id: "q102", conv: "c2", at: "2026-12-07T03:41:00Z" }];
t("同じ時刻 → その id", existingIdNear(spec, "c1", ["2026-12-07T03:40:56.207+00:00"])?.id === "q100");
t("10分以内で一番近い id・最初の通と最後の通の近い方", existingIdNear(spec, "c1", ["2026-12-07T03:30:00Z", "2026-12-07T03:52:00Z"])?.id === "q101");
t("別の会話・10分より離れた番は無し", existingIdNear(spec, "c3", ["2026-12-07T03:40:56Z"]) === null && existingIdNear(spec, "c2", ["2026-12-07T03:55:00Z"]) === null);
// 同じ会話の8分違いの2番（外れと守り）が、前に作った外れの問題に両方当たらない（12/23 の作り直しで q686 が2番に当たった形）
{
  const sp = [
    { id: "q686", conv: "c9", at: "2026-12-10T01:00:00Z", watch: 500, addedBy: "W2" },
    { id: "q700", conv: "c9", at: "2026-12-10T03:00:00Z", why: "守りの番（見張り #777・x）", addedBy: "W2" },
    { id: "q600", conv: "c8", at: "2026-12-10T01:00:00Z", why: "別の作り" },
  ];
  const mine = (s: { id: string }) => s.id !== "q600";
  const a = assignExisting([
    { watchId: 500, conv: "c9", ats: ["2026-12-10T01:00:00Z"] },
    { watchId: 501, conv: "c9", ats: ["2026-12-10T01:08:00Z"] },
    { watchId: 777, conv: "c9", ats: ["2026-12-10T03:00:00Z"] },
    { watchId: 900, conv: "c8", ats: ["2026-12-10T01:03:00Z"] },
    { watchId: 901, conv: "c8", ats: ["2026-12-10T01:04:00Z"] },
  ], sp, mine);
  t("当て: 自分の問題は同じ見張りの番に（watch・why の #）・他の番の問題は使わない", a[0]?.id === "q686" && a[0]?.mine && a[1] === null && a[2]?.id === "q700" && a[2]?.mine === true);
  t("当て: 他の作りの問題は近い番に1つだけ（2つ目は無し）", a[3]?.id === "q600" && a[3]?.mine === false && a[4] === null);
  t("見張りの id の読み", watchIdOfSpec({ watch: 12 }) === 12 && watchIdOfSpec({ why: "本物の外れ（見張り #19903・x）" }) === 19903 && watchIdOfSpec({}) === null);
}

// ─── 作った問題に個人の値が残っていないか ───
t("個人の値なし → null", problemPiiLeft({ context: [{ t: "YUMAさん お世話になっております！！" }], customer: "空いてますか？", staffText: "確認させて頂きます" }, ["山田"]) === null);
t("携帯の番号が残った → 外す", problemPiiLeft({ context: [{ t: "090-1234-5678 までお願いします" }] }) === "携帯電話の番号");
t("メールが残った → 外す", problemPiiLeft({ staffText: "abc.def@example.com に送ります" }) === "メールアドレス");
t("伏せた印のメール（yuma@example.com）は個人の値でない", problemPiiLeft({ staffText: "yuma@example.com にお送りします" }) === null);
t("お客様の名前が残った → 外す", problemPiiLeft({ staffText: "山田さん お世話になっております" }, ["山田"]) === "お客様の名前");
t("英字の名前は語の境で（短すぎる名前は見ない）", problemPiiLeft({ customer: "itemの件" }, ["it"]) === null && problemPiiLeft({ customer: "Kenji です" }, ["kenji"]) === "お客様の名前" && problemPiiLeft({ customer: "Kenjiro です" }, ["Kenji"]) === null);

// ─── 2026-12-23 W2（統括役 12/23）: 竹内さんの決め（P1）で正解を上書き（スタッフの一手が決めと違う番・実物 22252 の形・文は作り物） ───
const g22252 = row({ id: 22252, scene_key: "返信:条件提示", conv_status: "hearing", verdict_detail: { reason: "text_but_aix", path: "返信", staff_aix: ["condition_hearing"], draft_acts: ["pickup_promise"], staff_acts: ["pickup_promise"], missing_acts: [], extra_acts: [], facts: { conflict: ["name"], draftOnly: [], staffOnly: ["property"] } },
  staff_aix: [{ aix_type: "condition_hearing", at: at(1143), burst: true, by: "employee" }], staff_texts: [{ text: "はじめまして！！物件番号お送りいただけましたら詳細お送りさせて頂きます！！", at: at(1143), burst: true }, { text: "こちらのフォーマットお送りいただけましたらピックアップさせて頂きます！！", at: at(1144), burst: true }],
  draft_last: "はじめまして！！難波周辺からオススメできるお部屋をピックアップしてお送りさせて頂きます！！" });
const c22252 = cls({ staffRoute: "aix", aiRoute: "reply", cause: "aix_as_reply" });
const OWN = { accept: ["AIX:property_check_result"], kb: "b13a287b", why: "SNS の最初の通の物件の詳細" };
const s0 = missSpecOf(g22252, c22252, "M", W, { includeM: true });
const s1 = missSpecOf(g22252, c22252, "M", W, { includeM: true, owner: OWN });
t("決めの上書きなし: 正解はスタッフの道（条件ヒアリング）", "spec" in s0 && s0.spec.accept.includes("AIX:condition_hearing") && !s0.spec.tags.some((x) => x.startsWith("決め:")));
t("決めの上書き: 正解は決めの道・言ってはいけない道は AI の道のまま・札 決め:<kb>＋正解:竹内さんの決め・表の staff はスタッフの道のまま",
  "spec" in s1 && "spec" in s0 && s1.spec.accept.join() === "AIX:property_check_result" && s1.spec.mustNot.join() === s0.spec.mustNot.join() && s1.spec.mustNot.length > 0
  && s1.spec.tags.includes("決め:b13a287b") && s1.spec.tags.includes(OWNER_ACCEPT_TAG) && s1.meta.staffCodes.join() === s0.meta.staffCodes.join() && s1.meta.ownerKb === "b13a287b" && (s1.meta.ownerAccept ?? []).join() === "AIX:property_check_result"
  && s1.spec.why.includes("竹内さんの決め b13a287b") && s1.spec.why.includes("AIX:condition_hearing"));
t("AI がもう決めの道なら外れにしない（同じ符号）", (() => { const o = missSpecOf(g22252, c22252, "M", W, { includeM: true, owner: { accept: s0 && "spec" in s0 ? s0.spec.mustNot : [], kb: "b13a287b" } }); return "skip" in o && o.skip === SKIP.sameCode; })());
t("上書きの欄の門: accept が空・kb が id 頭8字でない・kb が無い は使わない", ownerAcceptOf({ accept: [], kb: "b13a287b" }) === null && ownerAcceptOf({ accept: ["AIX:property_check_result"], kb: "b13a287" }) === null && ownerAcceptOf({ accept: ["AIX:property_check_result"] }) === null && ownerAcceptOf(null) === null
  && ownerAcceptOf({ accept: ["AIX:property_check_result", "AIX:property_check_result"], kb: "b13a287b" })?.accept.join() === "AIX:property_check_result");
// 2026-12-23 W2（統括役 12/23 夜「q680 は探している番の決めと見積の依頼の決めの KB id を必ず欄の kb に」）: 決めが2つの欄
{
  const two = ownerAcceptOf({ accept: ["2段:check", "2段:pickup", "2段:estimate"], kb: "0874801e,7b18f795" });
  t("上書きの欄: kb は「,」でつないだ2つでもよい・札は1つずつ", !!two && two.kb === "0874801e,7b18f795" && ownerKbsOf(two).join("|") === "0874801e|7b18f795");
  t("上書きの欄: kb は配列でもよい", ownerAcceptOf({ accept: ["返信"], kb: ["1ce03414", "1ce03414"] })?.kb === "1ce03414");
  t("上書きの欄の門: 1つでも id 頭8字でなければ使わない", ownerAcceptOf({ accept: ["返信"], kb: "0874801e,d0c67ad" }) === null && ownerAcceptOf({ accept: ["返信"], kb: "," }) === null);
  const s2 = missSpecOf(g22252, c22252, "M", W, { includeM: true, owner: { accept: ["AIX:property_check_result"], kb: "b13a287b,1ce03414" } });
  t("決めが2つ: 札 決め:<id> を1つずつ・why に両方", "spec" in s2 && s2.spec.tags.includes("決め:b13a287b") && s2.spec.tags.includes("決め:1ce03414") && !s2.spec.tags.includes("決め:b13a287b,1ce03414") && s2.spec.why.includes("b13a287b・1ce03414") && s2.meta.ownerKb === "b13a287b,1ce03414");
}
// 上書きの番が表でどうなったか（表の窓の ownerOutcome）
{
  const base = { skip: null, staffRoute: "reply" as const, aiRoute: "reply" as const, cause: "material", judgeMatch: false, writerTakeuchi: false };
  t("ownerOutcome: 窓に無い・数えない・合っていた番・外す・表の行", ownerOutcomeOf(undefined, null) === "窓に無い" && ownerOutcomeOf({ ...base, skip: "staff_only_turn" }, null) === "数えない（staff_only_turn）"
    && ownerOutcomeOf({ ...base, cause: null }, null) === "合っていた番" && ownerOutcomeOf(base, { skip: SKIP.sameCode }) === `外す: ${SKIP.sameCode}` && ownerOutcomeOf(base, { spec: {} }) === "表の行");
}
// 2026-12-24 W2（統括役 12/24・竹内さんの決め 470df100）: 見張りでは合っていた番（cause なし）でも、決めが AI の道を外す番は「決めで外れ」（実物 #19240 q674 の形・文は作り物）
{
  const g19240 = row({ id: 19240, scene_key: "返信:検討中・一時保留", verdict: "same", verdict_detail: { reason: "exact", path: "返信", staff_aix: [], draft_acts: [], staff_acts: [], missing_acts: [], extra_acts: [], facts: {} },
    staff_texts: [{ text: "はい！！ごゆっくりご検討頂けますと幸いです！！", at: at(54), burst: true }], draft_last: "はい！！ごゆっくりご検討頂けますと幸いです！！" });
  const c19240 = cls({ cause: null });
  const NA = { accept: ["2段:pickup"], kb: "470df100" };
  const flip = missSpecOf(g19240, c19240, "-", W, { owner: NA });
  t("決めで外れ: 合っていた番でも決めが AI の道を外せば外れの問題（正解は決め・言ってはいけないは AI の道・札つき）", "spec" in flip && flip.spec.accept.join() === "2段:pickup" && flip.spec.mustNot.join() === "返信"
    && flip.spec.tags.includes(OWNER_FLIP_TAG) && flip.spec.tags.includes("決め:470df100") && flip.spec.tags.includes(OWNER_ACCEPT_TAG) && flip.meta.kind === "miss" && flip.meta.ownerKb === "470df100");
  t("決めで外れの門: 決めが AI の道を含む番は合っていた番のまま（外れにしない）・決めが無い合っていた番は今まで通り外れにしない",
    (() => { const same = missSpecOf(g19240, c19240, "-", W, { owner: { accept: ["返信", "2段:pickup"], kb: "470df100" } }); return "skip" in same && same.skip === SKIP.sameCode; })() && missSkipReason(g19240, c19240, "-", {}) === SKIP.notMiss);
  t("ownerOutcome: 合っていた番でも決めで外れの行があれば「表の行」", ownerOutcomeOf(c19240, flip) === "表の行" && ownerOutcomeOf(c19240, { skip: SKIP.sameCode }) === "合っていた番");
  t("決めで外れの札は外れの番（cause あり）の上書きには付かない", (() => { const o = missSpecOf(g22252, c22252, "M", W, { includeM: true, owner: OWN }); return "spec" in o && !o.spec.tags.includes(OWNER_FLIP_TAG); })());
}
// 2026-12-24 W2（統括役 12/24「保留の問題の正解を決めに・刺さっていない番だけ」）: 保留の問題（W1 q673〜q677・W2 q672）の正解は刺さっているかで分かれる
//   比べの物差し（下書きの文の約束）は「引き続き新着で〜お送り」を 2段:pickup と数える＝刺さっていない番は 2段:pickup が正解・刺さっている番（札「刺さっている」）は今のまま NG
{
  const spec = JSON.parse(readFileSync("scripts/brain-exam/spec.json", "utf8")) as Array<{ id: string; accept: string[]; mustNot?: string[]; tags: string[] }>;
  const table = JSON.parse(readFileSync("scripts/brain-exam/realmiss-table.json", "utf8")) as { windows: Record<string, { rows: Array<{ id: string; kind: string; watch: number; tags: string[]; ownerAccept?: string[]; ownerKb?: string }> }> };
  const hold = spec.filter((x) => x.id === "q672" || x.tags.includes("HOLD_NEW_ARRIVAL_PIERCE"));
  t("保留の問題は6つ（q672〜q677）", hold.map((x) => x.id).sort().join() === "q672,q673,q674,q675,q676,q677");
  for (const x of hold) {
    const pierced = x.tags.includes("刺さっている");
    t(`保留 ${x.id}: ${pierced ? "刺さっている＝新着の一言（2段:pickup）は NG のまま" : "刺さっていない＝決め 470df100 の 2段:pickup が正解・NG に無い"}`, pierced
      ? (x.mustNot ?? []).includes("2段:pickup") && !x.accept.includes("2段:pickup") && !x.tags.includes("決め:470df100")
      : x.accept.join() === "2段:pickup" && !(x.mustNot ?? []).includes("2段:pickup") && x.tags.includes("決め:470df100") && x.tags.includes(OWNER_ACCEPT_TAG));
  }
  const rows = table.windows["1202-1219"].rows;
  const r674 = rows.find((x) => x.id === "q674"), r672 = rows.find((x) => x.id === "q672"), r677 = rows.find((x) => x.id === "q677");
  t("表: q674（#19240）は決めで外れの行・守りに無い／q672（#25635）は決めの札つきの外れ／q677（刺さっている）は守りのまま", r674?.kind === "miss" && r674.watch === 19240 && r674.tags.includes(OWNER_FLIP_TAG) && !rows.some((x) => x.kind === "guard" && x.watch === 19240)
    && r672?.kind === "miss" && r672.ownerKb === "470df100" && r677?.kind === "guard" && !r677.ownerKb);
}
// 置き場の3つ（型の字のファイルの read・spec.json・表のファイル）が同じ正解（作り直しても戻らない・手で片方だけ直していない）
//   2026-12-23 W2: 表に行が無い上書きの番（決めの道が AI の道と同じ＝同じ符号・数えない番・合っていた番）は、作り直しが表の窓に書いた ownerOutcome に理由があり、spec の表の問題にも無い事を確かめる
//     （#19198 q678・#19520 q680 は統括役 12/23 の見張りの付け直しで数えない番 staff_only_turn に移った）。表の行がある番は ownerOutcome も「表の行」
{
  const types = JSON.parse(readFileSync("scripts/brain-exam/realmiss-types-1202-1219.json", "utf8")) as { read: Record<string, unknown> };
  const spec = JSON.parse(readFileSync("scripts/brain-exam/spec.json", "utf8")) as Array<{ id: string; watch?: number; accept: string[]; tags: string[] }>;
  const table = JSON.parse(readFileSync("scripts/brain-exam/realmiss-table.json", "utf8")) as { windows: Record<string, { rows: Array<{ id: string; watch: number; ownerAccept?: string[]; ownerKb?: string }>; ownerOutcome?: Record<string, string> }> };
  for (const [wid, note] of Object.entries(types.read)) {
    const o = ownerAcceptOf(note as never); if (!o) continue;
    const tr = table.windows["1202-1219"].rows.find((x) => x.watch === Number(wid));
    // 2026-12-24 W1: 前からある問題を表が使う番（reused・q638＝#23580）は spec に watch と表の札が無い＝表の行の id で引く（作り直しは書き換えない番なので手で揃えた物を見る）
    const sp = spec.find((x) => x.watch === Number(wid) && x.tags.includes("realmiss-1202-1219")) ?? (tr ? spec.find((x) => x.id === tr.id) : undefined);
    const outcome = table.windows["1202-1219"].ownerOutcome?.[wid];
    if (!tr) { t(`上書き #${wid}: 表に行が無い番は理由（ownerOutcome）があり spec の表の問題にも無い`, !sp && !!outcome && outcome !== "表の行"); continue; }
    t(`上書き #${wid}: 表の行がある番の ownerOutcome は「表の行」`, outcome === "表の行");
    t(`上書き #${wid}: spec の正解・札と表の行が read と同じ`, !!sp && sp.accept.join() === o.accept.join() && ownerKbsOf(o).every((k) => sp.tags.includes(`決め:${k}`)) && !!tr && tr.ownerKb === o.kb && (tr.ownerAccept ?? []).join() === o.accept.join());
  }
  // 2026-12-24 W1（統括役の了承）: q638（#23580）は竹内さんの決め fa3c2889 で 返信・2段:check を正解に（前からある問題を表が使う番）
  const o638 = ownerAcceptOf(types.read["23580"] as never);
  const sp638 = spec.find((x) => x.id === "q638");
  t("上書き #23580: q638 の正解は決め fa3c2889 の 返信・2段:check（read と spec がそろう）", o638?.kb === "fa3c2889" && o638.accept.join() === "返信,2段:check" && sp638?.accept.join() === "返信,2段:check" && !!sp638?.tags.includes("決め:fa3c2889"));
  // 2026-12-24 W2（統括役の了承 12/24・型C）: 持ち込みの物件の約束は竹内さんの決め 44fd05d5（募集状況の確認＋最大限割引した初期費用の御見積書の両方）。
  //   #21054（q684）・#22969（q688）は AI が両方を約束し社員が確認だけ＝AI の道が決めの中で同じ符号＝表にも spec にも無い（作り直しの下見でも 外す: 同じ符号）
  for (const [wid, qid] of [["21054", "q684"], ["22969", "q688"]] as const) {
    const o = ownerAcceptOf(types.read[wid] as never);
    t(`上書き #${wid}: 決め 44fd05d5 の 確認＋見積の両方・表にも spec にも無い・理由は同じ符号`, o?.kb === "44fd05d5" && o.accept.join() === "2段:check,2段:estimate"
      && !table.windows["1202-1219"].rows.some((x) => x.watch === Number(wid) || x.id === qid) && !spec.some((x) => x.id === qid || x.watch === Number(wid))
      && table.windows["1202-1219"].ownerOutcome?.[wid] === `外す: ${SKIP.sameCode}`);
  }
  // 決めの形: kb に 44fd05d5 を書いた上書きは確認と見積の両方を正解に持つ（片方だけにすると決めと違う正解になる）
  for (const [wid, note] of Object.entries(types.read)) { const o = ownerAcceptOf(note as never); if (!o || !ownerKbsOf(o).includes("44fd05d5")) continue; t(`上書き #${wid}: 決め 44fd05d5 は確認と見積の両方`, o.accept.includes("2段:check") && o.accept.includes("2段:estimate")); }
}

// 2026-12-24 W2（統括役 12/24・W1 の型 F の読み）: #24873 は AI に下書きも判断も無い番（測りの誤り）＝read の drop（理由つき）で表にも spec にも入れない
{
  const types = JSON.parse(readFileSync("scripts/brain-exam/realmiss-types-1202-1219.json", "utf8")) as { read: Record<string, { decision?: string; why?: string }> };
  const spec = JSON.parse(readFileSync("scripts/brain-exam/spec.json", "utf8")) as Array<{ watch?: number }>;
  const table = JSON.parse(readFileSync("scripts/brain-exam/realmiss-table.json", "utf8")) as { windows: Record<string, { rows: Array<{ watch: number }> }> };
  const d = types.read["24873"];
  t("#24873: read の drop・理由に下書きも判断も無い事・表にも spec にも無い", d?.decision === "drop" && /下書き/.test(d.why ?? "") && /判断も無い/.test(d.why ?? "") && !spec.some((x) => x.watch === 24873) && !table.windows["1202-1219"].rows.some((x) => x.watch === 24873));
}
// 2026-12-24 W2（統括役 12/24・型なしの案）: 返信の番なのに下書きが空で、見張りが下書きの約束（draft_acts）も記録していない番は道が読めない＝表で数えない
//   （実物 #22615・#23717 の形・文は作り物: ブレインは持ち込みの確認＋見積の約束を決めていたが下書きが無く、AI の道は「返信」とだけ数えられていた）
{
  const nd = row({ id: 22615, scene_key: "返信:持ち込み物件", draft_last: "", verdict_detail: { reason: "text_but_aix", path: "返信", staff_aix: ["property_check_result"] },
    staff_aix: [{ aix_type: "property_check_result", at: at(23), burst: true, by: "employee" }] });
  const cnd = cls({ staffRoute: "aix", aiRoute: "reply", cause: "aix_as_reply" });
  t("下書きが空・約束の記録も無い返信の番は外す（道が読めない）", missSkipReason(nd, cnd, "-") === SKIP.noDraft && (missSpecOf(nd, cnd, "-", W) as { skip?: string }).skip === SKIP.noDraft);
  t("下書きの約束の記録（draft_acts）がある番・下書きがある番・AIX の番は外さない",
    missSkipReason(row({ ...nd, verdict_detail: { ...nd.verdict_detail, draft_acts: [] } }), cnd, "-") === null
    && missSkipReason(row({ ...nd, draft_last: "募集状況確認させて頂きます！！" }), cnd, "-") === null
    && missSkipReason(nd, cls({ staffRoute: "aix", aiRoute: "aix", cause: "aix_diff" }), "-") === null);
  t("ほかの外す理由（申込以降・スタッフだけ・型M）が先", missSkipReason(nd, cnd, "S") === SKIP.staffOnly && missSkipReason(nd, cls({ ...cnd, skip: "post_apply" }), "-") === SKIP.post);
}
// 2026-12-24 W2（統括役 12/24・W1 の型 I・N・AB の読み）: 直し済み 6番は外れから外さず札「直し済み（直す前の番）」で数える・測りの揺れ 4番は read の drop（理由つき）
{
  const FX = { fixed: { fix: "VIEWING_ACK_DATE_CLOSE", why: "12/13 の直しの前の番" } };
  t("直し済みの欄: fix はスイッチの名か commit の頭・why が要る", fixedMarkOf(FX)?.fix === "VIEWING_ACK_DATE_CLOSE" && fixedMarkOf({ fixed: { fix: "c6b550f08", why: "正解の直し" } })?.fix === "c6b550f08"
    && fixedMarkOf({ fixed: { fix: "直した", why: "x" } }) === null && fixedMarkOf({ fixed: { fix: "VIEWING_ACK_DATE_CLOSE", why: " " } }) === null && fixedMarkOf({}) === null);
  t("直し済みの欄の門: drop と一緒・形が違うのは誤り（無い・keep と一緒は可）", fixedNoteProblem({ decision: "drop", ...FX }) !== null && fixedNoteProblem({ decision: "keep", fixed: { fix: "", why: "x" } }) !== null
    && fixedNoteProblem({ decision: "keep", ...FX }) === null && fixedNoteProblem({ decision: "drop" }) === null);
  const fr = row({ id: 23580, verdict_detail: { reason: "acts_conflict", path: "返信", staff_acts: ["check_promise"], draft_acts: ["pickup_promise"] } });
  const fc = cls({ cause: "acts" });
  const plain = missSpecOf(fr, fc, "AB", W), marked = missSpecOf(fr, fc, "AB", W, { fixed: fixedMarkOf({ fixed: { fix: "c6b550f08", why: "正解の直し" } }) });
  t("直し済み: 外れの問題のまま（外さない）・札 直し済み と 直し:<fix>・meta.fixed・正解は印なしと同じ", "spec" in plain && "spec" in marked && marked.spec.tags.includes(FIXED_TAG) && marked.spec.tags.includes("直し:c6b550f08")
    && !plain.spec.tags.includes(FIXED_TAG) && marked.meta.fixed === "c6b550f08" && marked.spec.accept.join() === plain.spec.accept.join() && marked.spec.mustNot.join() === plain.spec.mustNot.join());
  t("毎晩の比べは直し済みの札を分けて出す（SPLIT_TAGS）", (SPLIT_TAGS as readonly string[]).includes(FIXED_TAG));
  const types = JSON.parse(readFileSync("scripts/brain-exam/realmiss-types-1202-1219.json", "utf8")) as { read: Record<string, { decision?: string; why?: string; fixed?: unknown }> };
  const FIXED_IDS: Record<string, string> = { "19750": "VIEWING_ACK_DATE_CLOSE", "19869": "VIEWING_ACK_DATE_CLOSE", "21321": "VIEWING_ACK_DATE_CLOSE", "21072": "VIEWING_ACK_DATE_CLOSE", "20643": "FAR_MOVE_IN_SEARCH_NOW", "23580": "c6b550f08" };
  for (const [id, fix] of Object.entries(FIXED_IDS)) t(`直し済み #${id}: read は keep・fixed は ${fix}`, types.read[id]?.decision === "keep" && fixedMarkOf(types.read[id])?.fix === fix);
  for (const id of ["19992", "20437", "19892", "22907"]) t(`測りの揺れ #${id}: read は drop・理由は「測りの揺れ」で始まる・直し済みの印なし`, types.read[id]?.decision === "drop" && /^測りの揺れ/.test(types.read[id]?.why ?? "") && types.read[id]?.fixed === undefined);
  t("read の全部の番で直し済みの欄の誤りが無い（作り直しが止まらない）", Object.values(types.read).every((v) => fixedNoteProblem(v) === null));
}
// 2026-12-24 W2（統括役 12/24 07:40「表の4行は、決めに合わせて」）: 入れ物の直し2つ（実物の形・文は作り物）
//   ① 組（read の pair）: q587 #22160 は決め 5cb26143「AIX【待ち合わせ】を先に送り、その後の返信で見積書を作る事を伝える（AIX→返信の2つ）」。
//      accept はどれか1つで合格なので、後の手（2段:estimate）は accept に入れず pair に書く＝言ってはいけない側に入れない・それだけでは外れのまま
//   ② 正解がピッカーまでの符号: q553 #19476 は決め ebf25577・9c749549 で AIX:property_check_result/mgmt_contract_terms。表が見る AI の符号は族だけ（brain_action）なので族を言ってはいけない側に入れない
{
  const g22160 = row({ id: 22160, scene_key: "返信:質問", verdict_detail: { reason: "text_but_aix", path: "返信", staff_aix: ["meeting_place"], draft_acts: ["estimate_promise"], staff_acts: [], facts: {} },
    staff_aix: [{ aix_type: "meeting_place", at: at(28), burst: true, by: "takeuchi" }], staff_texts: [], draft_last: "かしこまりました！！こちらの物件も御見積書を作成しお送りさせて頂きます！！" });
  const c22160 = cls({ staffRoute: "aix", aiRoute: "reply", cause: "aix_as_reply", writerTakeuchi: true });
  const P = ownerAcceptOf({ accept: ["AIX:meeting_place"], pair: ["2段:estimate"], kb: "5cb26143" });
  const sp = missSpecOf(g22160, c22160, "F", W, { owner: P });
  const sn = missSpecOf(g22160, c22160, "F", W, { owner: ownerAcceptOf({ accept: ["AIX:meeting_place"], kb: "5cb26143" }) });
  t("組: 後の手（2段:estimate）は言ってはいけない側に入れない・札「言ってはいけない:スタッフに無い約束」も付かない・外れのまま",
    "spec" in sp && sp.spec.accept.join() === "AIX:meeting_place" && sp.spec.mustNot.length === 0 && !sp.spec.tags.includes(MUSTNOT_PROMISE_TAG) && sp.spec.tags.includes("決め:5cb26143") && sp.meta.kind === "miss" && (sp.meta.ownerPair ?? []).join() === "2段:estimate"
    && sp.spec.why.includes("組: その後の返信で 2段:estimate"));
  t("組の欄が無ければ今まで通り（2段:estimate は言ってはいけない側・札つき）", "spec" in sn && sn.spec.mustNot.join() === "2段:estimate" && sn.spec.tags.includes(MUSTNOT_PROMISE_TAG) && sn.meta.ownerPair === undefined);
  t("組: 採点は最初の手の AIX【待ち合わせ】で合格・見積の約束だけ（本番の AI の答え）は外れ", "spec" in sp
    && judgePath(brainPathCode({ reply_mode: "aix", action: "meeting_place" }), sp.spec.accept, sp.spec.mustNot).ok && !judgePath(brainPathCode({ two_stage: "estimate" }), sp.spec.accept, sp.spec.mustNot).ok);
  t("組: AI がもう最初の手（AIX:meeting_place）なら同じ符号で外れにしない", (() => { const o = missSpecOf(row({ ...g22160, brain_action: "meeting_place", brain_reply_mode: "aix" }), cls({ ...c22160, aiRoute: "aix" }), "F", W, { owner: P }); return "skip" in o && o.skip === SKIP.sameCode; })());
  t("組の欄の門: accept と重なる手は組から外す・組だけ（accept なし）は使わない", ownerAcceptOf({ accept: ["AIX:meeting_place"], pair: ["AIX:meeting_place", "2段:estimate"], kb: "5cb26143" })?.pair?.join() === "2段:estimate"
    && ownerAcceptOf({ pair: ["2段:estimate"], kb: "5cb26143" }) === null && ownerAcceptOf({ accept: ["AIX:meeting_place"], kb: "5cb26143" })?.pair === undefined);
  const g19476 = row({ id: 19476, scene_key: "AIX:property_check_result", brain_reply_mode: "aix", brain_action: "property_check_result", verdict_detail: { reason: "aix_but_text", path: "AIX", brain_aix: "property_check_result", staff_aix: [], staff_acts: [] },
    staff_texts: [{ text: "退去時のクリーニング代は資料の通りでございます！！", at: at(2), burst: true }], draft_last: "" });
  const c19476 = cls({ staffRoute: "reply", aiRoute: "aix", cause: "text_as_aix" });
  const PK = ownerAcceptOf({ accept: ["AIX:property_check_result/mgmt_contract_terms"], kb: "ebf25577,9c749549" });
  const pk = missSpecOf(g19476, c19476, "H", W, { owner: PK });
  t("ピッカーまでの正解: AI の族の符号（AIX:property_check_result）を言ってはいけない側に入れない・外れのまま・札は決め2つ",
    "spec" in pk && pk.spec.accept.join() === "AIX:property_check_result/mgmt_contract_terms" && pk.spec.mustNot.length === 0 && pk.meta.kind === "miss" && pk.spec.tags.includes("決め:ebf25577") && pk.spec.tags.includes("決め:9c749549"));
  t("ピッカーまでの正解: 採点は 契約の条件 のピッカーで合格・ピッカーなし（募集状況）と返信は外れ", "spec" in pk
    && judgePath(brainPathCode({ reply_mode: "aix", action: "property_check_result", check_pattern: "mgmt_contract_terms" }), pk.spec.accept, pk.spec.mustNot).ok
    && !judgePath(brainPathCode({ reply_mode: "aix", action: "property_check_result", check_pattern: null }), pk.spec.accept, pk.spec.mustNot).ok
    && !judgePath(brainPathCode({ reply_mode: "auto_reply", action: null, reply_direction: "退去時のクリーニング代をお伝えする" }), pk.spec.accept, pk.spec.mustNot).ok);
  t("族までの正解は今まで通り（AI が同じ族なら同じ符号で外す）", (() => { const o = missSpecOf(g19476, c19476, "H", W, { owner: ownerAcceptOf({ accept: ["AIX:property_check_result"], kb: "ebf25577" }) }); return "skip" in o && o.skip === SKIP.sameCode; })());
}
// 置き場の4行（read・spec・表）が統括役 12/24 の決めの形（q622 は e26b511a の答え待ちで触らない）
{
  const types = JSON.parse(readFileSync("scripts/brain-exam/realmiss-types-1202-1219.json", "utf8")) as { read: Record<string, { accept?: string[]; pair?: string[]; kb?: string }> };
  const spec = JSON.parse(readFileSync("scripts/brain-exam/spec.json", "utf8")) as Array<{ id: string; accept: string[]; mustNot?: string[]; tags: string[]; asks?: Array<{ route: string }> }>;
  const table = JSON.parse(readFileSync("scripts/brain-exam/realmiss-table.json", "utf8")) as { windows: Record<string, { rows: Array<{ id: string; watch: number; tags: string[]; ownerPair?: string[]; ownerKb?: string }> }> };
  const rows = table.windows["1202-1219"].rows, sp = (id: string) => spec.find((x) => x.id === id);
  const r587 = rows.find((x) => x.watch === 22160), q587 = sp("q587");
  t("q587 #22160: 決め 5cb26143・正解は AIX:meeting_place と 2段:estimate の組・札「言ってはいけない:スタッフに無い約束」なし・後の手は2つ目の依頼（約束）",
    types.read["22160"]?.kb === "5cb26143" && (types.read["22160"]?.pair ?? []).join() === "2段:estimate" && r587?.id === "q587" && (r587.ownerPair ?? []).join() === "2段:estimate" && !r587.tags.includes(MUSTNOT_PROMISE_TAG)
    && q587?.accept.join() === "AIX:meeting_place" && !(q587.mustNot ?? []).includes("2段:estimate") && q587.asks?.[1]?.route === "promise" && q587.tags.includes("決め:5cb26143"));
  t("q682 #20465: 決め 9c749549・正解は 管理会社に確認した（床の色）", types.read["20465"]?.kb === "9c749549" && sp("q682")?.accept.join() === "AIX:property_check_result/mgmt_floor_color" && !!sp("q682")?.tags.includes("決め:9c749549"));
  for (const [wid, qid] of [["19476", "q553"], ["22621", "q662"]] as const) {
    const q = sp(qid);
    t(`${qid} #${wid}: 決め ebf25577・9c749549 の両方・返信は正解に無い・依頼の答え方は AIX・言ってはいけない側に AIX の族が無い`, types.read[wid]?.kb === "ebf25577,9c749549" && !!q && !q.accept.includes("返信") && q.accept.every((a) => a.startsWith("AIX:property_check_result/"))
      && (q.asks ?? []).every((a) => a.route === "aix") && !(q.mustNot ?? []).some((m) => m.startsWith("AIX")) && q.tags.includes("決め:ebf25577") && q.tags.includes("決め:9c749549") && rows.some((x) => x.watch === Number(wid) && x.id === qid && x.ownerKb === "ebf25577,9c749549"));
  }
  t("q622 は read に上書きが無い（e26b511a の答え待ち）", !Object.entries(types.read).some(([wid, v]) => rows.find((x) => x.watch === Number(wid))?.id === "q622" && (v.accept || v.kb)));
}
// ─── 2027-01-01 統括役（#1428 ②・#2160）: 表の窓を毎朝ずらす（--roll）。12/20〜12/31 の外れ 63番が試験に0問だった（窓が手で決める1回の作り） ───
{
  const ws = { "1202-1219": { until: "2026-12-19" }, "1220-1229": { until: "2026-12-29" } };
  const r0101 = rollWindowOf(ws, "2027-01-01");
  t("今日 01/01: 前の窓の翌日 12/30〜判定がそろった日 12/29 は 0日＝足さない（理由に「足りない」）", r0101.since === null && "why" in r0101 && /足りない/.test(r0101.why));
  const r0103 = rollWindowOf(ws, "2027-01-03");
  t("今日 01/03: 12/30〜12/31 は 2日＝3日に足りない", r0103.since === null);
  const r0104 = rollWindowOf(ws, "2027-01-04");
  t("今日 01/04: 窓 12/30〜01/01（3日・年をまたぐ）", r0104.since === "2026-12-30" && "until" in r0104 && r0104.until === "2027-01-01");
  const shuffled = rollWindowOf({ "1220-1229": { until: "2026-12-29" }, "0101-0103": { until: "2027-01-03" }, "1202-1219": { until: "2026-12-19" } }, "2027-01-09");
  t("窓の並びに頼らず一番新しい until の翌日から（01/04〜01/06）", shuffled.since === "2027-01-04" && "until" in shuffled && shuffled.until === "2027-01-06");
  t("表が空・窓の無い表は足さない（最初は --since・--until）", rollWindowOf({}, "2027-01-09").since === null && rollWindowOf(null, "2027-01-09").since === null && /窓が無い/.test(String((rollWindowOf(undefined, "2027-01-09") as { why?: string }).why)));
  const bad = rollWindowOf({ a: { until: "2026-13-40" }, b: { until: null }, c: null, d: { until: "2026-12-19" } }, "2026-12-25");
  t("読めない until（月13・無い）は数えない＝ 12/19 の翌日から", bad.since === "2026-12-20" && "until" in bad && bad.until === "2026-12-22");
  t("今日が読めない時は足さない", rollWindowOf(ws, "01/04").since === null && rollWindowOf(ws, "").since === null);
  t("判定を待つ日と最小の日は引数で変えられる（待ち0・最小1＝前の日まで）", (() => { const r = rollWindowOf(ws, "2026-12-31", { settleDays: 0, minDays: 1 }); return r.since === "2026-12-30" && "until" in r && r.until === "2026-12-30"; })());
  t("既定は 待ち 2日・最小 3日", ROLL_SETTLE_DAYS === 2 && ROLL_MIN_DAYS === 3);
  t("今日が前の窓より前（時計の誤り）でも足さない", rollWindowOf(ws, "2026-12-20").since === null);
  // 本物の表: 一番新しい until は日付の形・その翌日から窓が始まる（表が増えても崩れない形で確かめる）
  const real = JSON.parse(readFileSync("scripts/brain-exam/realmiss-table.json", "utf8")) as { windows: Record<string, { until?: string }> };
  const lastUntil = Object.values(real.windows).map((w) => String(w.until ?? "")).sort().pop() ?? "";
  const far = new Date(Date.parse(`${lastUntil}T00:00:00Z`) + 10 * 86_400_000).toISOString().slice(0, 10);
  const rr = rollWindowOf(real.windows, far);
  t("本物の表: 10日後の朝は前の窓の翌日から窓ができる", /^\d{4}-\d{2}-\d{2}$/.test(lastUntil) && rr.since === new Date(Date.parse(`${lastUntil}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10));
  // 台本のつなぎ（--roll が決まりの関数を使い・--since と一緒に断り・守りの数を外れと同じに・足す窓が無ければ終わる）
  const src = readFileSync("scripts/realmiss-table-build.ts", "utf8");
  t("台本: --roll は rollWindowOf で窓を決める", /flag\("roll"\) \? rollWindowOf\(/.test(src));
  t("台本: --roll と --since・--until は一緒に使わない", /flag\("roll"\) && \(arg\("since"\) \|\| arg\("until"\)\)\) throw/.test(src));
  t("台本: 足す窓が無ければ何もせずに終わる（return）", /if \(rolled && rolled\.since === null\) \{[^\n]*return; \}/.test(src));
  // 2027-01-01 作業員W2（#2225）: 竹内さんの窓（--writer=takeuchi）の守りの既定 60 を先に足した（--roll の形は同じ）
  t("台本: --roll の守りの数は外れの候補と同じ（--guards が無い時）", /const guardsN = guardsArg \|\| \(writerMode \? TAKEUCHI_WINDOW_CAP : rw \? Math\.max\(missOut\.length, 5\) : 100\);/.test(src));
  t("台本: --roll は竹内さんの窓を除いて次の窓を決める（rollWindowsOnly）", /flag\("roll"\) \? rollWindowOf\(rollWindowsOnly\(/.test(src));
}
console.log(`realmiss-table ok ${n}`);
