// 初回の「挨拶の返信 → AIX をセット」（first-contact-followup.ts）のテスト（自己完結ハーネス）
// 実行: npx tsx app/lib/__tests__/first-contact-followup.test.ts
// 実物: 本番14日（〜2026-12-16）の初回ガードの会話（会話 id の頭8字だけ・本文は使わない）
import {
  firstContactFollowupLogOn, firstContactPairOn, firstContactPairUrlAskOn, brainEvalFirstContactSpanOn,
  firstContactSecondAix, firstContactPairNext, firstContactPairNote, keepFirstContactItem, widenFirstContactPickup,
  firstContactFollowupMark, firstContactWindowCloses, isPropertyImageType, FIRST_CONTACT_PAIR_NOTE_PREFIX, hasPropertySiteUrl,
} from "../first-contact-followup";
import { resolveFirstContactPickup } from "../first-contact-pickup";
import { pairBrainDecisions } from "../brain-aix-feedback";
import { staffTextFulfillsAixItem } from "../aix-item-cleanup";

let passed = 0, failed = 0; const failures: string[] = [];
function t(name: string, cond: boolean) { if (cond) { passed++; } else { failed++; failures.push(name); console.log(`  ✗ ${name}`); } }

const ON = { FIRST_CONTACT_PAIR: "on" };
const OFF: Record<string, string> = {};

// ── スイッチ ──
t("記録は既定 on", firstContactFollowupLogOn({}) === true);
t("記録は =off で止まる", firstContactFollowupLogOn({ FIRST_CONTACT_FOLLOWUP_LOG: "off" }) === false);
t("PAIR は既定 off", firstContactPairOn(OFF) === false);
t("PAIR=on", firstContactPairOn(ON) === true);
t("URL の空き確認は PAIR と一緒（竹内さんの答え③）", firstContactPairUrlAskOn(ON) === true);
t("URL の空き確認は PAIR なしでは入らない", firstContactPairUrlAskOn(OFF) === false);
t("測り方は既定 off", brainEvalFirstContactSpanOn({}) === false);

// ── 2枚目（竹内さんの決め: 条件が無ければ条件ヒアリング・あれば物件ピックアップ） ──
t("条件あり → 物件ピックアップ", firstContactSecondAix(true) === "property_send");
t("条件なし → 条件ヒアリング", firstContactSecondAix(false) === "condition_hearing");
t("off では2枚目を置かない", firstContactPairNext({ sentAixType: "property_check_result", priorAixCount: 0, conditionsKnown: false }, OFF) === null);
t("初回の物件確認の後（条件なし: 6896bd32・907950f1 の形）→ 条件ヒアリング", firstContactPairNext({ sentAixType: "property_check_result", priorAixCount: 0, conditionsKnown: false }, ON) === "condition_hearing");
t("初回の物件確認の後（条件あり: af78236a・e2c6d9ce の形）→ 物件ピックアップ", firstContactPairNext({ sentAixType: "property_check_result", priorAixCount: 0, conditionsKnown: true }, ON) === "property_send");
t("旧名 property_check も同じ", firstContactPairNext({ sentAixType: "property_check", priorAixCount: 0, conditionsKnown: true }, ON) === "property_send");
t("2本目以降の物件確認（aded0b44 の2本目）は置かない", firstContactPairNext({ sentAixType: "property_check_result", priorAixCount: 1, conditionsKnown: false }, ON) === null);
t("物件確認以外の AIX の後は置かない", firstContactPairNext({ sentAixType: "property_send", priorAixCount: 0, conditionsKnown: true }, ON) === null);
t("印の頭", firstContactPairNote("condition_hearing").startsWith(FIRST_CONTACT_PAIR_NOTE_PREFIX) && firstContactPairNote("condition_hearing").includes("条件ヒアリング"));
t("印は200字まで", firstContactPairNote("x".repeat(400)).length <= 200);

// ── 返信の後の「AIX なし」で取り下げない ──
const now = Date.parse("2026-12-16T12:00:00Z");
t("off では残さない（今まで通り取り下げ）", keepFirstContactItem({ openAction: "property_check_result", aixSentCount: 0, paused: false }, OFF).keep === false);
t("初回の物件確認（AIX 0本: aded0b44・af78236a が 4分で取り下げられた形）→ 残す", keepFirstContactItem({ openAction: "property_check_result", aixSentCount: 0, paused: false }, ON).keep === true);
t("お客様が止まった・断った → 取り下げ", keepFirstContactItem({ openAction: "property_check_result", aixSentCount: 0, paused: true }, ON).keep === false);
t("もう AIX を送った会話の物件確認 → 今まで通り", keepFirstContactItem({ openAction: "property_check_result", aixSentCount: 2, paused: false }, ON).keep === false);
t("初回でも条件ヒアリング（印なし）は今まで通り", keepFirstContactItem({ openAction: "condition_hearing", aixSentCount: 0, paused: false }, ON).keep === false);
t("2枚目の印の行（1時間）→ 残す", keepFirstContactItem({ openAction: "condition_hearing", openNote: firstContactPairNote("condition_hearing"), openCreatedAt: new Date(now - 3600_000).toISOString(), aixSentCount: 1, paused: false, nowMs: now }, ON).keep === true);
t("2枚目の印の行（73時間）→ 取り下げ", keepFirstContactItem({ openAction: "condition_hearing", openNote: firstContactPairNote("condition_hearing"), openCreatedAt: new Date(now - 73 * 3600_000).toISOString(), aixSentCount: 1, paused: false, nowMs: now }, ON).keep === false);
t("2枚目の印の行でも止まった → 取り下げ", keepFirstContactItem({ openAction: "property_send", openNote: firstContactPairNote("property_send"), openCreatedAt: new Date(now).toISOString(), aixSentCount: 1, paused: true, nowMs: now }, ON).keep === false);

// ── 最初の一手を広げる（3783f340: 間取りの画像・場面の証拠なし・ブレインは物件送付） ──
t("画像の種類 floor_plan・property_photo だけ", isPropertyImageType("floor_plan") && isPropertyImageType("property_photo") && !isPropertyImageType("other") && !isPropertyImageType(null) && !isPropertyImageType("id_document"));
t("off は広げない", widenFirstContactPickup("property_send", { custSentConditionForm: false, imageType: "floor_plan" }, OFF).pickup === "property_send");
t("間取りの画像・フォームなし → 物件確認", widenFirstContactPickup("property_send", { custSentConditionForm: false, imageType: "floor_plan" }, ON).pickup === "property_check_result");
t("物件写真・null の一手 → 物件確認", widenFirstContactPickup(null, { custSentConditionForm: false, imageType: "property_photo" }, ON).widened === "property_image");
t("条件フォーム＋間取りの画像（3783f340）も物件確認が先", widenFirstContactPickup("property_send", { custSentConditionForm: true, imageType: "floor_plan" }, ON).pickup === "property_check_result");
t("条件フォームだけ（画像・URL なし）は物件送付のまま", widenFirstContactPickup("property_send", { custSentConditionForm: true, imageType: null, scene: null }, ON).pickup === "property_send");
t("条件フォーム＋物件の指名（画像）→ 物件確認", widenFirstContactPickup("property_send", { custSentConditionForm: true, scene: { reason: "property_nomination", property_by: "image" } }, ON).widened === "nomination");
t("other の画像は広げない", widenFirstContactPickup("property_send", { custSentConditionForm: false, imageType: "other" }, ON).pickup === "property_send");
t("URL の空き確認（e2c6d9ce）off は広げない", widenFirstContactPickup(null, { custSentConditionForm: false, scene: { reason: "availability_question", property_by: "url" } }, OFF).pickup === null);
t("URL の空き確認（e2c6d9ce）on → 物件確認（竹内さんの答え③）", widenFirstContactPickup(null, { custSentConditionForm: false, scene: { reason: "availability_question", property_by: "url" } }, ON).widened === "url_ask");
t("URL でも空き確認でない（物件の言葉だけ）は広げない", widenFirstContactPickup(null, { custSentConditionForm: false, scene: { reason: "property_word", property_by: "url" } }, ON).pickup === null);

// 5f455f99 の型（物件サイトの URL・場面の証拠が null）
t("物件サイトの URL: suumo・TikTok・homes", hasPropertySiteUrl("https://suumo.jp/chintai/jnc_000/?bc=1") && hasPropertySiteUrl("https://vt.tiktok.com/ZSabc/") && hasPropertySiteUrl("https://www.homes.co.jp/chintai/room/1/"));
t("会社のサイト・LINE の URL は物件サイトでない", !hasPropertySiteUrl("https://example-fudosan.co.jp/") && !hasPropertySiteUrl("https://lin.ee/abc") && !hasPropertySiteUrl(null));
t("URL・証拠 null・on → 物件確認", widenFirstContactPickup("property_send", { custSentConditionForm: false, scene: null, customerPropertyUrl: true }, ON).widened === "property_url");
t("URL・証拠 null・off → そのまま", widenFirstContactPickup("property_send", { custSentConditionForm: false, scene: null, customerPropertyUrl: true }, OFF).pickup === "property_send");
t("条件フォーム＋物件サイトの URL → 物件確認（2枚目は物件ピックアップ）", widenFirstContactPickup("property_send", { custSentConditionForm: true, scene: null, customerPropertyUrl: true }, ON).pickup === "property_check_result");
t("証拠があり物件の指名でない（業者の質問等）なら URL だけでは広げない", widenFirstContactPickup(null, { custSentConditionForm: false, scene: { reason: "company_question", property_by: null }, customerPropertyUrl: true }, ON).pickup === null);

// resolveFirstContactPickup を通しても同じ（既定の env では変わらない）
const prevPair = process.env.FIRST_CONTACT_PAIR;
delete process.env.FIRST_CONTACT_PAIR;
t("resolve: off は今まで通り物件送付", resolveFirstContactPickup({ finalAix: "property_send", custSentConditionForm: false, sceneEvidence: null, imageType: "floor_plan" }) === "property_send");
process.env.FIRST_CONTACT_PAIR = "on";
t("resolve: on は物件確認", resolveFirstContactPickup({ finalAix: "property_send", custSentConditionForm: false, sceneEvidence: null, imageType: "floor_plan" }) === "property_check_result");
t("resolve: on でも条件フォーム＋本人確認書類の画像の指名は物件送付のまま", resolveFirstContactPickup({ finalAix: null, custSentConditionForm: true, sceneEvidence: { scene: "S1_vacancy", reason: "property_nomination", property_by: "image" }, imageType: "id_document" }) === "property_send");
t("resolve: on でも本人確認書類の画像の指名は null のまま", resolveFirstContactPickup({ finalAix: null, custSentConditionForm: false, sceneEvidence: { scene: "S1_vacancy", reason: "property_nomination", property_by: "image" }, imageType: "id_document" }) === null);
t("resolve: on・5f455f99 の型（suumo の URL・証拠 null・ブレインは物件送付）→ 物件確認", resolveFirstContactPickup({ finalAix: "property_send", custSentConditionForm: false, sceneEvidence: null, imageType: null, customerPropertyUrl: true }) === "property_check_result");
t("resolve: on でも画像なし・証拠なしの null は null", resolveFirstContactPickup({ finalAix: null, custSentConditionForm: false, sceneEvidence: null, imageType: null }) === null);
if (prevPair === undefined) delete process.env.FIRST_CONTACT_PAIR; else process.env.FIRST_CONTACT_PAIR = prevPair;

// ── 返信の本文の「確認致します」で要対応が閉じない（staff_text・本番60日の初回の物件確認 17件で 0件） ──
for (const text of [
  "初めまして！ご連絡ありがとうございます😊\nお送り頂いたお部屋の募集状況を管理会社に確認致しますので少々お待ちください！！",
  "お問い合わせありがとうございます！\nこちらのお部屋確認致します！！",
  "初めまして！\nお送り頂いたお部屋確認致しますので、ご希望のご条件もお聞かせ頂けますでしょうか？",
]) {
  t(`確認の約束だけでは物件確認は済みにならない: ${text.slice(0, 16)}`, staffTextFulfillsAixItem({ action: "property_check_result", check_pattern: null }, text).done === false);
  t(`確認の約束だけでは2枚目（条件ヒアリング）も済みにならない: ${text.slice(0, 16)}`, staffTextFulfillsAixItem({ action: "condition_hearing", check_pattern: null }, text).done === false);
}

// ── 記録の印 ──
const mk = firstContactFollowupMark({ at: "brain_no_aix", conversationId: "aded0b44", open: "property_check_result", aixSentCount: 0, result: "kept", why: "first_check" }, ON);
t("印の名前と pair", mk.tag === "first-contact-followup" && mk.pair === true && mk.result === "kept");

// ── 一致の測り方（26% の正体: 返信の直後の判断で窓が閉じる） ──
t("off は今まで通り閉じる", firstContactWindowCloses("guard:first_contact", { suggested_action: null }, {}) === true);
const SPAN = { BRAIN_EVAL_FIRST_CONTACT_SPAN: "on" };
t("on: 初回ガード×AIX なしの次の判断では閉じない", firstContactWindowCloses("guard:first_contact", { suggested_action: null }, SPAN) === false);
t("on: +keep_hearing も同じ", firstContactWindowCloses("guard:first_contact+keep_hearing", { suggested_action: "" }, SPAN) === false);
t("on: 次の判断が AIX を出したら閉じる", firstContactWindowCloses("guard:first_contact", { suggested_action: "property_send" }, SPAN) === true);
t("on: 初回ガード以外の行は今まで通り", firstContactWindowCloses("llm", { suggested_action: null }, SPAN) === true);

// pairBrainDecisions を通す（2b5398dc の形: ガード→64分後に返信と約束待ちの判断→400分後に物件ピックアップ）
const g0 = "2026-12-10T01:00:00Z";
const decs = [
  { id: "a", conversation_id: "c1", created_at: g0, suggested_action: "property_send", decision_source: "guard:first_contact" },
  { id: "b", conversation_id: "c1", created_at: "2026-12-10T02:04:00Z", suggested_action: null, decision_source: "no_aix:rule:two_stage_promise(pickup_unless_ack)" },
];
const presses = [{ conversation_id: "c1", aix_type: "property_send", created_at: "2026-12-10T07:40:00Z" }];
const nowMs = Date.parse("2026-12-12T00:00:00Z");
const prevSpan = process.env.BRAIN_EVAL_FIRST_CONTACT_SPAN;
delete process.env.BRAIN_EVAL_FIRST_CONTACT_SPAN;
const offPairs = pairBrainDecisions(decs, presses, nowMs);
t("pair off: ガードの行は外れ（窓が返信の直後で閉じる）", offPairs.find((p) => p.decision.id === "a")?.matched === false);
process.env.BRAIN_EVAL_FIRST_CONTACT_SPAN = "on";
const onPairs = pairBrainDecisions(decs, presses, nowMs);
t("pair on: ガードの行は 400分後の物件ピックアップと一致", onPairs.find((p) => p.decision.id === "a")?.matched === true);
t("pair on: 約束待ちの行は今まで通り（押されたので外れ）", onPairs.find((p) => p.decision.id === "b")?.matched === false);
const decs2 = [decs[0], { ...decs[1], suggested_action: "condition_hearing" }];
t("pair on: 次の判断が AIX を出していたら窓はそこで閉じる", pairBrainDecisions(decs2, presses, nowMs).find((p) => p.decision.id === "a")?.matched === false);
if (prevSpan === undefined) delete process.env.BRAIN_EVAL_FIRST_CONTACT_SPAN; else process.env.BRAIN_EVAL_FIRST_CONTACT_SPAN = prevSpan;

console.log(`first-contact-followup: ${passed} pass / ${failed} fail`);
if (failed) { console.log(failures.join("\n")); process.exit(1); }
