// app/lib/__tests__/estimate-promise-first.test.ts — 見積・初期費用は返信の約束が先（ESTIMATE_PROMISE_FIRST・既定 off・2026-12-24 作業員W1・台帳 #1491）
//   竹内さんの決め ce45f2ac「「初期費用はどれくらい？」「見積も見せて」は、返信（作成してお送りします）→あとで AIX【見積書】」
//   ① off はプロンプトの固定部分（BRAIN_TURN_CONTRACT_RULES）が1字も変わらない（直す前の文の指紋＝sha256 の頭16字で止める）
//   ② on の時だけ answerableDirectRule の★の見積・初期費用／2通の★の見積の金額／sentCostEstimateRule の送った物件の見積が約束の返信に変わる
//   ③ 決め打ち（すぐ AIX(estimate)・two_choice_narrow(estimate)・主のお部屋の見積書の上書き）も on の時だけ約束のまま。持ち込みの見積は変えない
//   指紋を変える時: off の文を直した人がこの試験の OFF_HASH を直す（キャッシュの固定部分が変わる＝その日の費用に効く）
//   実行: npx tsx app/lib/__tests__/estimate-promise-first.test.ts
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

delete process.env.ESTIMATE_PROMISE_FIRST; // 読み込み時の定数は import の前に env を決める
let pass = 0;
const t = async (name: string, fn: () => void | Promise<void>) => { await fn(); pass++; console.log(`  OK  ${name}`); };
const h = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);
// 直す前（c6224ba5b）の off の文の指紋（env 空＝既定の段）
const OFF_HASH = { answerable: "d4a7ed226392ab20", twoMessage: "56493cd5cea6b9ad", sentCost: "c9af74de6f4ad154" };
const ON = { ESTIMATE_PROMISE_FIRST: "on" };

(async () => {
  const tc = await import("../turn-contract");
  const { answerableDirectAix } = await import("../two-stage");
  const { narrowPromiseOrNow } = await import("../two-choice");
  const { withFocusedEstimateCheckFirst } = await import("../estimate-check-first");
  const { estimatePromiseFirstOn, replaceOnce } = await import("../estimate-promise-first");
  const { STAGED_SWITCHES, loadTimeOnlyRefusal, runWithSwitchStage, stagedOn } = await import("../switch-stage");

  await t("① off: 3つの文は直す前と1字も変わらない・BRAIN_TURN_CONTRACT_RULES にその文のまま入る", () => {
    for (const env of [{}, { ESTIMATE_PROMISE_FIRST: "off" }]) {
      assert.equal(h(tc.answerableDirectRule(env)), OFF_HASH.answerable);
      assert.equal(h(tc.twoMessageAskRule(env)), OFF_HASH.twoMessage);
      assert.equal(h(tc.sentCostEstimateRule(env)), OFF_HASH.sentCost);
    }
    for (const s of [tc.answerableDirectRule({}), tc.twoMessageAskRule({}), tc.sentCostEstimateRule({})]) assert.ok(tc.BRAIN_TURN_CONTRACT_RULES.includes(s), "固定部分に off の文がそのまま無い");
    assert.equal(estimatePromiseFirstOn({}), false);
    const src = readFileSync(join(__dirname, "..", "turn-contract.ts"), "utf8");
    assert.ok(/\$\{answerableDirectRule\(\)\}\$\{twoMessageAskRule\(\)\}/.test(src) && /\$\{sentCostEstimateRule\(\)\}/.test(src), "固定部分が3つの文を読み込み時に入れていない");
  });
  await t("② on: ★から見積・初期費用と estimate_sheet を外す（空き・設備・条件は残す）・持ち込みの★の前半は変えない", () => {
    const off = tc.answerableDirectRule({}), on = tc.answerableDirectRule(ON);
    assert.notEqual(on, off);
    assert.ok(off.includes("見積・初期費用・設備") && off.includes("費用・見積＝estimate_sheet"));
    assert.ok(!on.includes("見積・初期費用・設備") && !on.includes("費用・見積＝estimate_sheet"), on);
    assert.ok(on.includes("（空き状況・募集状況・設備・入居条件・内覧できるか）は、確認の約束（promise）を挟まず route=\"aix\"（空き・設備・条件＝property_check_result）"));
    assert.ok(on.includes("見積（初期費用・見積の問いは下の費用の★＝約束の返信が先）"));
    assert.ok(on.includes("★ただしお客様が送ってきた（持ち込みの）物件の空き・募集状況・見積は、route=\"promise\""), "持ち込みの見積の★は残す");
    assert.ok(!on.includes("こちらが送った物件の空き・見積の問いは上の★のまま") && on.includes("こちらが送った物件の空きの問いは上の★のまま route=\"aix\"（費用・見積の問いは下の費用の★"));
    assert.ok(on.includes("見積の約束の後＝estimate_sheet"), "約束の後のお礼で約束を果たす AIX は残す（ce45f2ac の「あとで AIX」）");
  });
  await t("② on: 費用の★は送った物件でも約束の返信が先 → 後で AIX【見積書送る】（ce45f2ac の言葉）・持ち込み／指定なしは今のまま", () => {
    const off = tc.sentCostEstimateRule({}), on = tc.sentCostEstimateRule(ON);
    assert.ok(off.includes("約束を挟まず route=\"aix\"・aix=estimate_sheet") && off.includes("初期費用176,180円"));
    assert.ok(!on.includes("約束を挟まず") && !on.includes("初期費用176,180円"), on);
    assert.ok(on.includes("まず返信（御見積書を作成しお送りします）→ 後で AIX【見積書送る】") && on.includes("ce45f2ac") && on.includes("route=\"promise\"・aix は空・about=property_cost"));
    assert.ok(on.includes("「最大限割引させて頂いた初期費用の御見積書を作成しお送りさせて頂きます！！」"));
    assert.ok(on.includes("お客様が今の連投で送ってきた物件なら上の★（見積の約束）のまま") && on.includes("物件の指定が無い費用の問いは返信"));
    const offT = tc.twoMessageAskRule({}), onT = tc.twoMessageAskRule(ON);
    assert.ok(offT.includes("（その物件の空き・見積の金額）") && !onT.includes("見積の金額") && onT.includes("（その物件の空き）は route=\"aix\" のまま（見積・初期費用は費用の★＝約束の返信が先）"));
  });
  await t("差し替え元が無い時は off の文のまま（読み込みで落とさない）", () => {
    assert.equal(replaceOnce("あいう", "x", "y"), "あいう");
    assert.equal(replaceOnce("あxいxう", "x", "y"), "あxいxう", "2か所ある時も変えない");
    assert.equal(replaceOnce("あxう", "x", "y"), "あyう");
  });
  await t("③ すぐ AIX(estimate) の決め打ち: on の時は見積の2段の約束を AIX 直接にしない・持ち込み／確認は今のまま", () => {
    const i = { decisionSource: "llm", firstContact: false, asksCost: true, customerText: "こちらの初期費用いくらですか？", hourJst: 12 };
    const est = { kind: "estimate", direction: "", keyTopic: "", source: "rule:two_stage_promise(estimate)" } as Parameters<typeof answerableDirectAix>[0];
    const chk = { kind: "check", direction: "", keyTopic: "", source: "rule:two_stage_promise(check)" } as Parameters<typeof answerableDirectAix>[0];
    const brought = { kind: "estimate", direction: "", keyTopic: "", source: "rule:two_stage_promise(brought_estimate)" } as Parameters<typeof answerableDirectAix>[0];
    assert.equal(answerableDirectAix(est, i, {}), "estimate_sheet");
    assert.equal(answerableDirectAix(est, i, ON), null);
    assert.equal(answerableDirectAix(chk, i, ON), "property_check_result");
    assert.equal(answerableDirectAix(brought, i, { TWO_STAGE_BROUGHT_PROMISE: "off" }), "estimate_sheet");
    assert.equal(answerableDirectAix(brought, i, { TWO_STAGE_BROUGHT_PROMISE: "off", ...ON }), "estimate_sheet", "持ち込みの見積は触らない");
  });
  await t("③ two_choice_narrow(estimate): on の時は約束の側を見積書で決め切らない・その場の側／持ち込みは今のまま", () => {
    const p = { two: true, reason: "promise_or_now:estimate:promise", kind: "estimate", aix: "estimate_sheet", checkPattern: null, label: "見積の約束", side: "promise", replyHint: null } as const;
    assert.deepEqual(narrowPromiseOrNow(p, false, { decisionSource: "llm" }), { keep: false, decide: "aix_estimate" });
    assert.deepEqual(narrowPromiseOrNow(p, false, { decisionSource: "llm", estimatePromiseFirst: true }), { keep: false, decide: "keep_final" });
    assert.deepEqual(narrowPromiseOrNow({ ...p, side: "now" }, false, { decisionSource: "llm", estimatePromiseFirst: true }), { keep: false, decide: "keep_final" });
    assert.deepEqual(narrowPromiseOrNow(p, false, { decisionSource: "rule:two_stage_promise(brought_estimate)", broughtEstimateKeep: false, estimatePromiseFirst: true }), { keep: false, decide: "aix_estimate" }, "持ち込みは BROUGHT_ESTIMATE_KEEP_PROMISE の持ち物");
    process.env.ESTIMATE_PROMISE_FIRST = "on";
    try { assert.deepEqual(narrowPromiseOrNow(p, false, { decisionSource: "llm" }), { keep: false, decide: "keep_final" }, "env で読む"); } finally { delete process.env.ESTIMATE_PROMISE_FIRST; }
  });
  await t("③ 主のお部屋の見積の依頼: on の時は見積書への上書きを止める・ESTIMATE_CHECK_FIRST の物件確認した が先は今のまま", () => {
    const fe = { hit: true, reason: "focused_estimate_request", focusName: "テスト南住吉", alsoVacancy: false };
    const fresh = { events: [{ kind: "sent", at: "2026-12-23T03:00:00Z" }], nowMs: Date.parse("2026-12-24T03:00:00Z") };
    const stale = { events: [{ kind: "sent", at: "2026-12-01T03:00:00Z" }], nowMs: Date.parse("2026-12-24T03:00:00Z") };
    const off = withFocusedEstimateCheckFirst(fe, fresh, {});
    assert.equal(off.hit, true); assert.equal(off.aix, "estimate_sheet");
    const on = withFocusedEstimateCheckFirst(fe, fresh, ON);
    assert.equal(on.hit, false, "ブレインの約束を見積書の直接に戻さない"); assert.equal(on.overrideName, null);
    const cf = withFocusedEstimateCheckFirst(fe, stale, { ...ON, ESTIMATE_CHECK_FIRST: "on" });
    assert.equal(cf.hit, true); assert.equal(cf.aix, "property_check_result", "a092eb66 の古い資料の確かめは変えない");
    assert.equal(withFocusedEstimateCheckFirst({ ...fe, hit: false }, fresh, ON).hit, false);
  });
  await t("段の表: 名簿に既定 off・読み込み時の定数（表の行は効かず env だけ）", () => {
    const r = STAGED_SWITCHES.find((s) => s.name === "ESTIMATE_PROMISE_FIRST");
    assert.ok(r && r.defaultStage.kind === "off" && r.loadTimeOnly === true, "名簿に loadTimeOnly で無い");
    assert.ok(loadTimeOnlyRefusal("ESTIMATE_PROMISE_FIRST"));
    const ctx = { conversationId: "conv-test-0000", overrides: [{ switch_name: "ESTIMATE_PROMISE_FIRST", stage: "all", reason: "test" }], loadedAt: Date.now(), fellBack: false } as unknown as Parameters<typeof runWithSwitchStage>[0];
    assert.equal(runWithSwitchStage(ctx, () => stagedOn("ESTIMATE_PROMISE_FIRST")), false, "表の行で上がらない");
    assert.equal(stagedOn("ESTIMATE_PROMISE_FIRST", ON), true);
    assert.equal(estimatePromiseFirstOn(ON), true);
  });
  console.log(`estimate-promise-first: ${pass} pass / 0 fail`);
})().catch((e) => { console.error("NG", e); process.exit(1); });
