// final-check-brain-keep.ts のテスト（実物の本文・名前は〇〇に伏せた）
// 実行: npx tsx app/lib/__tests__/final-check-brain-keep.test.ts
import { brainKeyWords, revisionLostBrainKeys, revisionNewViolations, keepBrainKey, issueHead, BRAIN_KEY_NEVER_RE } from "../final-check-brain-keep";

let passed = 0, failed = 0;
function it(name: string, fn: () => void) {
  try { fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { failed++; console.log(`  ✗ ${name}\n      ${e instanceof Error ? e.message : String(e)}`); }
}
function eq<T>(a: T, b: T, m = "") { const x = JSON.stringify(a), y = JSON.stringify(b); if (x !== y) throw new Error(`${m}\n   got ${x}\n  want ${y}`); }
function ok(c: unknown, m = "") { if (!c) throw new Error(m || "false"); }

// aya ae321772（12/10・C の調べ）: 書き直しが「最大限割引」「作成し」を消し、誤った指摘 ESTIMATE_REPEAT_PROMISE／CONDITION_ECHO_MISSING に合わせた
const AYA_DIR = "お客様が送ってきた物件の初期費用・御見積を頼まれている。最大限割引した初期費用の御見積書を作成しお送りすると約束する返信にする（金額は書かない・募集状況は御見積書と一緒に確かめる・送るのは後で AIX【見積書送る】）。言い方は実際の送信の形「かしこまりました！！お送り頂きましたお部屋の最大限割引させていただいた初期費用の御見積書を作成しお送りさせて頂きます😊！！」同じ発言の他のご希望・ご質問にも一言ずつ応える（お客様がはっきり書いた事だけ・頼まれていない内覧・申込の一文は足さない）。";
const AYA_PRE = "〇〇さんお世話になっております！！\nご条件お送り頂きありがとうございます😊！！\nお送り頂いたお部屋の募集状況を確認のうえ、最大限割引した初期費用の御見積書を作成し、お送りさせて頂きます😌！！";
const AYA_REV = "〇〇さんお世話になっております！！\n年明けにご連絡いただきありがとうございます😊！！\nお送り頂いたお部屋の初期費用の御見積書はお送りさせて頂きますね😌！！";
const AYA_PRE_CODES = ["ESTIMATE_REPEAT_PROMISE:warning", "CONDITION_ECHO_MISSING:warning", "RULE_VIOLATION:warning"];

console.log("brainKeyWords");
it("aya の方針から要の語（最大限割引・作成）が取れる", () => { const k = brainKeyWords(AYA_DIR); ok(k.includes("最大限割引"), k.join(",")); ok(k.includes("作成"), k.join(",")); });
it("一般の語だけ（確認・物件・内覧）は要にしない", () => eq(brainKeyWords("物件の確認をして内覧の案内をする"), []));
it("方針が空なら空", () => eq(brainKeyWords(null), []));

console.log("revisionLostBrainKeys");
it("aya: 最大限割引と作成が消えた", () => { const l = revisionLostBrainKeys(AYA_PRE, AYA_REV, AYA_DIR); ok(l.includes("最大限割引") && l.includes("作成"), l.join(",")); });
it("方針に無い語は守らない（前の本文にだけある語）", () => eq(revisionLostBrainKeys("最大限割引いたします", "お送りします", "御見積書を送る"), []));
it("後にも残っていれば消えていない", () => eq(revisionLostBrainKeys(AYA_PRE, AYA_PRE.replace("ご条件", "条件"), AYA_DIR), []));
it("前と後が同じなら空", () => eq(revisionLostBrainKeys(AYA_PRE, AYA_PRE, AYA_DIR), []));

console.log("revisionNewViolations");
it("code が同じでも中身の頭が違えば新しい（aya の RULE_VIOLATION）", () => {
  const pre = [issueHead({ code: "RULE_VIOLATION", message: "年明けの挨拶が抜けています" })];
  const post = [issueHead({ code: "RULE_VIOLATION", message: "最大限割引した見積書を作成する旨が抜けています。" })];
  eq(revisionNewViolations(pre, post).length, 1);
});
it("code と中身が同じなら新しくない", () => { const h = [issueHead({ code: "X", message: "同じ" })]; eq(revisionNewViolations(h, h), []); });
it("古い記録（CODE:severity）は code だけで比べる", () => { eq(revisionNewViolations(["A:warning"], ["A:block", "B:warning"]), ["B"]); });

console.log("keepBrainKey");
it("aya: 要の語が消えたので書き直しの前に戻す（ESTIMATE_REPEAT_PROMISE は戻すのを止めない）", () => {
  const r = keepBrainKey({ before: AYA_PRE, after: AYA_REV, direction: AYA_DIR, preCodes: AYA_PRE_CODES });
  eq(r.reason, "reverted_key"); eq(r.text, AYA_PRE);
});
it("消すのが正しい指摘（物件名の捏造など）があれば戻さない", () => {
  const r = keepBrainKey({ before: AYA_PRE, after: AYA_REV, direction: AYA_DIR, preCodes: ["FABRICATED_PROPERTY:block", ...AYA_PRE_CODES] });
  eq(r.reason, "never_code"); eq(r.text, AYA_REV);
});
it("ESTIMATE_REPEAT_PROMISE は BRAIN_KEY_NEVER_RE に入らない・NG_PROPERTY_MENTION は入る", () => { ok(!BRAIN_KEY_NEVER_RE.test("ESTIMATE_REPEAT_PROMISE:warning")); ok(BRAIN_KEY_NEVER_RE.test("NG_PROPERTY_MENTION:block")); });
it("書き直しの後に code＋中身で新しい block が出たら戻す", () => {
  const before = "お世話になっております！！\nお送りさせて頂きます！！";
  const after = "お世話になっております！！\n明日お送りします！！";
  const r = keepBrainKey({ before, after, direction: null, preCodes: ["STYLE_X:warning"], preHeads: [issueHead({ code: "STYLE_X", message: "a" })], postHeads: [issueHead({ code: "SCHEDULE_X", message: "日付の言い切り" })], postBlockCodes: ["SCHEDULE_X"] });
  eq(r.reason, "reverted_new"); eq(r.text, before);
});
it("新しい指摘が warning だけなら戻さない", () => {
  const r = keepBrainKey({ before: "あ。", after: "い。", direction: null, preCodes: [], preHeads: [], postHeads: [issueHead({ code: "W", message: "x" })], postBlockCodes: [] });
  eq(r.reason, "none"); eq(r.text, "い。");
});
it("方針の要が残る普通の書き直しは戻さない", () => {
  const r = keepBrainKey({ before: AYA_PRE, after: AYA_PRE.replace("ご条件お送り頂き", "ご連絡頂き"), direction: AYA_DIR, preCodes: ["RULE_VIOLATION:warning"] });
  eq(r.reason, "none");
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
