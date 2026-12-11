// 物件を指さない「最短でいつ入居」（GENERAL_MOVEIN_ANSWER・既定 off・台帳 #876・竹内さん 11/29）のテスト（自己完結ハーネス）
// 2026-12-09 作業員F。q065 は実物のお客様の文（会話 cc657974・09/05）。
// 実行: npx tsx app/lib/__tests__/general-movein-question.test.ts
import { isGeneralMoveInQuestion, isGeneralMoveInTurn, generalMoveInMaterial, generalMoveInExit, generalMoveInInputOf, generalMoveInAlignToReply } from "../general-movein-question";
import { alignAixToContract, replyPlanAfterFollow } from "../aix-follows-contract";
import { resolveTwoStageOrDirect } from "../two-stage";

let passed = 0, failed = 0;
function it(name: string, fn: () => void) {
  try { fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { failed++; console.log(`  ✗ ${name}\n      ${e instanceof Error ? e.message : String(e)}`); }
}
const eq = (a: unknown, b: unknown, m = "") => { if (a !== b) throw new Error(`${m} expected ${JSON.stringify(b)} but got ${JSON.stringify(a)}`); };
const ON = { GENERAL_MOVEIN_ANSWER: "on" };
const OFF = {};

const Q065 = "ありがとうございます\n最速で入居できるとしていつくらいになりそうですか？";
const base = { text: Q065, hasImage: false, quoted: false, turnStartAt: "2026-09-05T17:53:21Z", lastPropertySentAt: null };

it("q065 は物件を指さない入居時期の問い", () => {
  eq(isGeneralMoveInQuestion(Q065), true);
  eq(isGeneralMoveInTurn(base), true);
});
it("他の言い方も拾う", () => {
  eq(isGeneralMoveInQuestion("最短でいつ入居できますか？"), true);
  eq(isGeneralMoveInQuestion("入居まで最短でどのくらいかかりますか"), true);
  eq(isGeneralMoveInQuestion("申し込んでから入居までどれくらいですか？"), true);
});
it("物件を指す問いは外す（特定の物件の入居日は確かめる）", () => {
  eq(isGeneralMoveInQuestion("この部屋は最短でいつ入居できますか？"), false);
  eq(isGeneralMoveInQuestion("そちらの物件いつから入居できますか？"), false);
  eq(isGeneralMoveInQuestion("301号室は最短いつ入居できますか？"), false);
  eq(isGeneralMoveInQuestion("プレサンス本町の部屋は最短いつ入居できますか？"), false);
  eq(isGeneralMoveInQuestion("https://suumo.jp/x 最短いつ入居できますか？"), false);
  // 試験の問題の実物: q539（3件の見積の番）・Q059（4階の物件）
  eq(isGeneralMoveInQuestion("この3つ全部初期費用知りたいです！\n1番上のやつ最短入居いくらですか？"), false);
  eq(isGeneralMoveInQuestion("なるほどです！丁寧にありがとうございます\n４階の物件は早くて何日から入居できるかはわからないですよね？"), false);
  eq(isGeneralMoveInQuestion("こちらの物件今申し込みすると\n最短でいつから入居できますか？"), false);
});
it("試験の問題の実物で拾う物（q375・q490）", () => {
  eq(isGeneralMoveInQuestion("ありがとうございます😭\n最短でどのくらいで入居までいけますか"), true);
  eq(isGeneralMoveInQuestion("こんばんは。\nどの物件もそうなんですが、最短でいつ頃入居できますでしょうか？"), true);
});
it("問いでない・入居時期でない文は外す", () => {
  eq(isGeneralMoveInQuestion("最短で入居したいです"), false);
  eq(isGeneralMoveInQuestion("初期費用はいくらですか？"), false);
});
it("画像・引用・直前72時間の送付がある番は外す（送った物件を指す主語の抜けの恐れ）", () => {
  eq(isGeneralMoveInTurn({ ...base, hasImage: true }), false);
  eq(isGeneralMoveInTurn({ ...base, quoted: true }), false);
  eq(isGeneralMoveInTurn({ ...base, lastPropertySentAt: "2026-09-05T10:00:00Z" }), false);
  eq(isGeneralMoveInTurn({ ...base, lastPropertySentAt: "2026-08-20T10:00:00Z" }), true, "古い送付は外さない");
  eq(isGeneralMoveInTurn({ ...base, text: "こんばんは。\nどの物件もそうなんですが、最短でいつ頃入居できますでしょうか？", lastPropertySentAt: "2026-09-05T10:00:00Z" }), true, "q490 どの物件も");
});
it("材料: off は空・on は1行と印", () => {
  eq(generalMoveInMaterial(base, OFF).line, "");
  const m = generalMoveInMaterial(base, ON);
  eq(m.line.includes("お申込日から10日程"), true);
  eq(m.marks.general_movein_material, 1);
});
it("出口: on・check の2段だけ返信に・off/持ち込み/ピックアップは変えない", () => {
  const ex = { ...base, verdictKind: "check", verdictSource: "rule:two_stage_promise(check)", brought: false };
  eq(generalMoveInExit(ex, ON), true);
  eq(generalMoveInExit({ ...ex, verdictSource: "rule:two_stage_promise(check_question)" }, ON), true);
  eq(generalMoveInExit(ex, OFF), false);
  eq(generalMoveInExit({ ...ex, brought: true }, ON), false);
  eq(generalMoveInExit({ ...ex, verdictKind: "pickup", verdictSource: "rule:two_stage_promise(pickup)" }, ON), false);
  eq(generalMoveInExit({ ...ex, verdictSource: "rule:two_stage_promise(work_support)" }, ON), false);
});
it("入力の組み立て: 今の番の最初の時刻・引用・送付の最後", () => {
  const msgs = [
    { sender: "customer", text: "最速で入居できるとしていつくらいになりそうですか？", created_at: "2026-09-05T17:53:21Z" },
    { sender: "customer", text: "ありがとうございます", created_at: "2026-09-05T17:53:10Z" },
    { sender: "staff", text: "かしこまりました！！", created_at: "2026-09-05T17:30:00Z" },
  ];
  const i = generalMoveInInputOf(msgs, { text: Q065, hasImage: false }, ["2026-08-01T00:00:00Z", null, "2026-08-10T00:00:00Z"]);
  eq(i.turnStartAt, "2026-09-05T17:53:10Z"); eq(i.quoted, false); eq(i.lastPropertySentAt, "2026-08-10T00:00:00Z");
});

it("two-stage: q065 の形 off は AIX 直接（今の外れ）・on は返信の印（AIX 直接なし）", () => {
  const args = { finalAix: "property_check_result", decisionSource: "llm", pickupReady: false, postApply: false, customerText: Q065, ackOnly: false, askAbout: "vacancy", openPickupPromise: true, hourJst: 2, generalMoveIn: base };
  const prev = process.env.GENERAL_MOVEIN_ANSWER;
  try {
    delete process.env.GENERAL_MOVEIN_ANSWER;
    const off = resolveTwoStageOrDirect(args);
    eq(off.direct, "property_check_result"); eq(off.coreSource, "rule:two_stage_promise(check)");
    const offNoInput = resolveTwoStageOrDirect({ ...args, generalMoveIn: undefined });
    eq(JSON.stringify(off), JSON.stringify(offNoInput), "off は入力の有無で変わらない");
    process.env.GENERAL_MOVEIN_ANSWER = "on";
    const on = resolveTwoStageOrDirect(args);
    eq(on.direct, null); eq(on.verdict, null, "2段を作らない");
  } finally { if (prev === undefined) delete process.env.GENERAL_MOVEIN_ANSWER; else process.env.GENERAL_MOVEIN_ANSWER = prev; }
});
it("aix-follows-contract: q065 のブレインの依頼（about=vacancy・route=promise・property なし）は on で返信・方向は目安の答え", () => {
  const asks = [{ route: "promise", about: "vacancy", aix: null, property: null }];
  const prev = process.env.GENERAL_MOVEIN_ANSWER;
  try {
    delete process.env.GENERAL_MOVEIN_ANSWER;
    eq(alignAixToContract({ finalAix: "property_send", rawAix: "property_send", asks, generalMoveIn: base }), null, "off");
    process.env.GENERAL_MOVEIN_ANSWER = "on";
    eq(JSON.stringify(alignAixToContract({ finalAix: "property_send", rawAix: "property_send", asks, generalMoveIn: base })), JSON.stringify({ to: "reply", rule: "general_movein" }));
    eq(JSON.stringify(alignAixToContract({ finalAix: "property_check_result", rawAix: "property_check_result", asks, generalMoveIn: base })), JSON.stringify({ to: "reply", rule: "general_movein" }));
    eq(alignAixToContract({ finalAix: "property_send", rawAix: "property_send", asks: [...asks, { route: "promise", about: "search_condition", aix: null, property: null }], generalMoveIn: base }), null, "探す依頼がある番は変えない");
    const askProperty = { route: "promise", about: "vacancy", aix: null, property: "プレジオ本町 1005号室" };
    eq(alignAixToContract({ finalAix: "property_check_result", rawAix: "property_check_result", asks: [askProperty], generalMoveIn: base }), null, "物件を指す依頼");
    eq(generalMoveInAlignToReply({ ...base, hasImage: true }, asks), false);
    const rp = replyPlanAfterFollow({ direction: "最速入居時期は管理会社に確認して分かり次第連絡すると約束する", keyTopics: ["ピックアップした物件の送付", "最速入居時期は管理会社へ確認する旨"], avoidTopics: [], openPickupPromise: true, rule: "general_movein" });
    eq(rp.direction.includes("お申込日から10日程"), true); eq(rp.keyTopics.length, 0); eq(rp.changed, true);
    eq(replyPlanAfterFollow({ direction: "x", keyTopics: [], avoidTopics: [], openPickupPromise: false }).changed, false, "rule なしは今まで通り");
  } finally { if (prev === undefined) delete process.env.GENERAL_MOVEIN_ANSWER; else process.env.GENERAL_MOVEIN_ANSWER = prev; }
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
