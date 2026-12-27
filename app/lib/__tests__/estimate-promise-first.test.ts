// app/lib/__tests__/estimate-promise-first.test.ts — 見積・初期費用は返信の約束が先（ESTIMATE_PROMISE_FIRST・既定 all（12/27 から・前は off）・2026-12-24 作業員W1・台帳 #1491）
//   2026-12-27 作業員W1: 既定 all に（試験 epf1227n 悪化0・良化3）。off の道は env の =off で見る（戻し方＝本番 env の =off＋出し直し・=off の文は前と1字も同じ）
//   竹内さんの決め ce45f2ac「「初期費用はどれくらい？」「見積も見せて」は、返信（作成してお送りします）→あとで AIX【見積書】」
//   ① off はプロンプトの固定部分（BRAIN_TURN_CONTRACT_RULES）が1字も変わらない（直す前の文の指紋＝sha256 の頭16字で止める）
//   ② on の時だけ answerableDirectRule の★の見積・初期費用／2通の★の見積の金額／sentCostEstimateRule の送った物件の見積が約束の返信に変わる
//   ③ 決め打ち（すぐ AIX(estimate)・two_choice_narrow(estimate)・主のお部屋の見積書の上書き）も on の時だけ約束のまま。持ち込みの見積は変えない
//   ⑥ brain-core の地図（AIX_CAPABILITY_MAP）の estimate_sheet【主のお部屋への見積もりの依頼】の行も on の時だけ約束が先（2026-12-26・#1491 ③）。
//      brain-core は3行（import・包みの始め・終わり）だけ・off の行は指紋 OFF_MAP_LINE_HASH で止める・残す3つ（物件確認したを挟まない・持ち込み・同じ連投）は残る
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
// ⑥ brain-core の AIX_CAPABILITY_MAP の estimate_sheet【主のお部屋への見積もりの依頼】の行（off・LF にそろえた1行）の指紋（2026-12-26 作業員W1・#1491 ③）
const OFF_MAP_LINE_HASH = "64c77b2b9468518a";
const ON = { ESTIMATE_PROMISE_FIRST: "on" };
const OFFE = { ESTIMATE_PROMISE_FIRST: "off" }; // 2026-12-27: 既定 all なので off の道は =off で見る

(async () => {
  const tc = await import("../turn-contract");
  const { answerableDirectAix } = await import("../two-stage");
  const { narrowPromiseOrNow } = await import("../two-choice");
  const { withFocusedEstimateCheckFirst } = await import("../estimate-check-first");
  const { estimatePromiseFirstOn, replaceOnce } = await import("../estimate-promise-first");
  const { STAGED_SWITCHES, loadTimeOnlyRefusal, runWithSwitchStage, stagedOn } = await import("../switch-stage");

  await t("① =off: 3つの文は直す前と1字も変わらない（戻し方の env の =off で今までの文）", () => {
    for (const env of [OFFE]) {
      assert.equal(h(tc.answerableDirectRule(env)), OFF_HASH.answerable);
      assert.equal(h(tc.twoMessageAskRule(env)), OFF_HASH.twoMessage);
      assert.equal(h(tc.sentCostEstimateRule(env)), OFF_HASH.sentCost);
    }
    assert.equal(estimatePromiseFirstOn(OFFE), false);
    // 既定（env なし＝all）: 固定部分（読み込み時の定数）には on の文が入る・既定の文は =on と1字も同じ
    assert.equal(estimatePromiseFirstOn({}), true);
    for (const s of [tc.answerableDirectRule({}), tc.twoMessageAskRule({}), tc.sentCostEstimateRule({})]) assert.ok(tc.BRAIN_TURN_CONTRACT_RULES.includes(s), "固定部分に既定の文がそのまま無い");
    assert.ok(tc.answerableDirectRule({}) === tc.answerableDirectRule(ON) && tc.twoMessageAskRule({}) === tc.twoMessageAskRule(ON) && tc.sentCostEstimateRule({}) === tc.sentCostEstimateRule(ON), "既定の文が =on と違う");
    assert.ok(tc.answerableDirectRule(OFFE) !== tc.answerableDirectRule(ON), "=off と =on が同じ（差し替えが効いていない）");
    const src = readFileSync(join(__dirname, "..", "turn-contract.ts"), "utf8");
    assert.ok(/\$\{answerableDirectRule\(\)\}\$\{twoMessageAskRule\(\)\}/.test(src) && /\$\{sentCostEstimateRule\(\)\}/.test(src), "固定部分が3つの文を読み込み時に入れていない");
  });
  await t("② on: ★から見積・初期費用と estimate_sheet を外す（空き・設備・条件は残す）・持ち込みの★の前半は変えない", () => {
    const off = tc.answerableDirectRule(OFFE), on = tc.answerableDirectRule(ON);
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
    const off = tc.sentCostEstimateRule(OFFE), on = tc.sentCostEstimateRule(ON);
    assert.ok(off.includes("約束を挟まず route=\"aix\"・aix=estimate_sheet") && off.includes("初期費用176,180円"));
    assert.ok(!on.includes("約束を挟まず") && !on.includes("初期費用176,180円"), on);
    assert.ok(on.includes("まず返信（御見積書を作成しお送りします）→ 後で AIX【見積書送る】") && on.includes("ce45f2ac") && on.includes("route=\"promise\"・aix は空・about=property_cost"));
    assert.ok(on.includes("「最大限割引させて頂いた初期費用の御見積書を作成しお送りさせて頂きます！！」"));
    assert.ok(on.includes("お客様が今の連投で送ってきた物件なら上の★（見積の約束）のまま") && on.includes("物件の指定が無い費用の問いは返信"));
    const offT = tc.twoMessageAskRule(OFFE), onT = tc.twoMessageAskRule(ON);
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
    assert.equal(answerableDirectAix(est, i, OFFE), "estimate_sheet");
    assert.equal(answerableDirectAix(est, i, {}), null, "既定（all）は止める");
    assert.equal(answerableDirectAix(est, i, ON), null);
    assert.equal(answerableDirectAix(chk, i, ON), "property_check_result");
    assert.equal(answerableDirectAix(brought, i, { TWO_STAGE_BROUGHT_PROMISE: "off" }), "estimate_sheet");
    assert.equal(answerableDirectAix(brought, i, { TWO_STAGE_BROUGHT_PROMISE: "off", ...ON }), "estimate_sheet", "持ち込みの見積は触らない");
  });
  await t("③ two_choice_narrow(estimate): on の時は約束の側を見積書で決め切らない・その場の側／持ち込みは今のまま", () => {
    const p = { two: true, reason: "promise_or_now:estimate:promise", kind: "estimate", aix: "estimate_sheet", checkPattern: null, label: "見積の約束", side: "promise", replyHint: null } as const;
    assert.deepEqual(narrowPromiseOrNow(p, false, { decisionSource: "llm", estimatePromiseFirst: false }), { keep: false, decide: "aix_estimate" });
    assert.deepEqual(narrowPromiseOrNow(p, false, { decisionSource: "llm", estimatePromiseFirst: true }), { keep: false, decide: "keep_final" });
    assert.deepEqual(narrowPromiseOrNow({ ...p, side: "now" }, false, { decisionSource: "llm", estimatePromiseFirst: true }), { keep: false, decide: "keep_final" });
    assert.deepEqual(narrowPromiseOrNow(p, false, { decisionSource: "rule:two_stage_promise(brought_estimate)", broughtEstimateKeep: false, estimatePromiseFirst: true }), { keep: false, decide: "aix_estimate" }, "持ち込みは BROUGHT_ESTIMATE_KEEP_PROMISE の持ち物");
    process.env.ESTIMATE_PROMISE_FIRST = "on";
    try { assert.deepEqual(narrowPromiseOrNow(p, false, { decisionSource: "llm" }), { keep: false, decide: "keep_final" }, "env で読む"); } finally { delete process.env.ESTIMATE_PROMISE_FIRST; }
    assert.deepEqual(narrowPromiseOrNow(p, false, { decisionSource: "llm" }), { keep: false, decide: "keep_final" }, "既定（all）");
    process.env.ESTIMATE_PROMISE_FIRST = "off";
    try { assert.deepEqual(narrowPromiseOrNow(p, false, { decisionSource: "llm" }), { keep: false, decide: "aix_estimate" }, "env の =off で今まで通り"); } finally { delete process.env.ESTIMATE_PROMISE_FIRST; }
  });
  // 2026-12-27 作業員W1（#1491・統括役 12/27 15時台の OK）: 試験 epf1227-oa-offb→on の q497（見積の約束がもう開いている番・答え AIX:estimate_sheet・2段は言ってはいけない）が
  //   3/3 AIX:estimate_sheet→3/3 2段:estimate（rule:two_stage_promise(estimate)＋two_choice_narrow）＝③④の止めが果たす番まで止めていた。止めるのは約束がまだの番だけ
  await t("③④ 見積の約束がもう開いている番（q497 の形）: on でも果たす番は AIX 直接・narrow は aix_estimate のまま／約束がまだの番は今まで通り止める", () => {
    const i = { decisionSource: "llm", firstContact: false, asksCost: true, customerText: "見積よろしくお願いします", hourJst: 12 };
    const est = { kind: "estimate", direction: "", keyTopic: "", source: "rule:two_stage_promise(estimate)" } as Parameters<typeof answerableDirectAix>[0];
    assert.equal(answerableDirectAix(est, { ...i, estimatePromiseOpen: true }, ON), "estimate_sheet", "約束済み・未送付の番は見積書の直接");
    assert.equal(answerableDirectAix(est, { ...i, estimatePromiseOpen: false }, ON), null, "約束がまだの番は止める（今まで通り）");
    assert.equal(answerableDirectAix(est, i, ON), null, "印が無い番も今まで通り止める");
    assert.equal(answerableDirectAix(est, { ...i, estimatePromiseOpen: true }, OFFE), "estimate_sheet", "off は今まで通り");
    const p = { two: true, reason: "promise_or_now:estimate:promise", kind: "estimate", aix: "estimate_sheet", checkPattern: null, label: "見積の約束", side: "promise", replyHint: null } as const;
    assert.deepEqual(narrowPromiseOrNow(p, false, { decisionSource: "llm", estimatePromiseFirst: true, estimatePromiseOpen: true }), { keep: false, decide: "aix_estimate" });
    assert.deepEqual(narrowPromiseOrNow(p, false, { decisionSource: "llm", estimatePromiseFirst: true, estimatePromiseOpen: false }), { keep: false, decide: "keep_final" });
    assert.deepEqual(narrowPromiseOrNow(p, false, { decisionSource: "llm", estimatePromiseOpen: true }), { keep: false, decide: "aix_estimate" }, "off は今まで通り");
    // 配線: brain-core は今ある2つのオブジェクト（twoStageArgs・narrowPromiseOrNow の引数）に値を入れるだけ（文・分かれ道を足さない＝brain-core-flow-budget）
    const core = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8").replace(/\r\n/g, "\n");
    assert.equal(core.split("estimatePromiseOpen: brainLedger.facts.estimatePromisedUnfulfilled").length - 1, 2, "brain-core の2か所");
    assert.ok(core.includes("{ decisionSource, estimatePromiseOpen: brainLedger.facts.estimatePromisedUnfulfilled });"), "narrowPromiseOrNow の引数");
    assert.ok(/openPickupPromise: promiseAix\?\.kind === "pickup",\n[^\n]*\n\s+estimatePromiseOpen: brainLedger\.facts\.estimatePromisedUnfulfilled,\n/.test(core), "twoStageArgs の中");
  });
  await t("③ 主のお部屋の見積の依頼: on の時は見積書への上書きを止める・ESTIMATE_CHECK_FIRST の物件確認した が先は今のまま", () => {
    const fe = { hit: true, reason: "focused_estimate_request", focusName: "テスト南住吉", alsoVacancy: false };
    const fresh = { events: [{ kind: "sent", at: "2026-12-23T03:00:00Z" }], nowMs: Date.parse("2026-12-24T03:00:00Z") };
    const stale = { events: [{ kind: "sent", at: "2026-12-01T03:00:00Z" }], nowMs: Date.parse("2026-12-24T03:00:00Z") };
    const off = withFocusedEstimateCheckFirst(fe, fresh, OFFE);
    assert.equal(off.hit, true); assert.equal(off.aix, "estimate_sheet");
    const on = withFocusedEstimateCheckFirst(fe, fresh, ON);
    assert.equal(on.hit, false, "ブレインの約束を見積書の直接に戻さない"); assert.equal(on.overrideName, null);
    const cf = withFocusedEstimateCheckFirst(fe, stale, { ...ON, ESTIMATE_CHECK_FIRST: "on" });
    assert.equal(cf.hit, true); assert.equal(cf.aix, "property_check_result", "a092eb66 の古い資料の確かめは変えない");
    assert.equal(withFocusedEstimateCheckFirst({ ...fe, hit: false }, fresh, ON).hit, false);
  });
  await t("⑥ 地図の見積の行: 差し替え元は brain-core の AIX_CAPABILITY_MAP に1か所だけ・off は1字も変えない・on は約束が先で残す3つは残る", async () => {
    const { applyEstimatePromiseFirstMap, EPF_MAP_FROM, EPF_MAP_TO } = await import("../estimate-promise-first");
    const src = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8").replace(/\r\n/g, "\n");
    const a = src.indexOf("const AIX_CAPABILITY_MAP = "), b = src.indexOf("`.trim()", a);
    assert.ok(a >= 0 && b > a, "brain-core に AIX_CAPABILITY_MAP の固定部分が見つからない");
    const map = src.slice(a, b);
    const count = (s: string, x: string) => s.split(x).length - 1;
    assert.equal(count(map, EPF_MAP_FROM), 1, "差し替え元が地図の中に1か所だけでない（off の文が変わったら EPF_MAP_FROM を直す）");
    assert.equal(count(src, EPF_MAP_FROM), 1, "差し替え元が brain-core の他の所にもある");
    assert.equal(h(applyEstimatePromiseFirstMap(map, OFFE)), h(map), "off で地図の文が変わった");
    assert.equal(applyEstimatePromiseFirstMap(map, {}), applyEstimatePromiseFirstMap(map, ON), "既定（all）の地図が =on と違う");
    const on = applyEstimatePromiseFirstMap(map, ON);
    assert.notEqual(on, map);
    assert.ok(!on.includes(EPF_MAP_FROM) && count(on, EPF_MAP_TO) === 1);
    assert.equal(on.length - map.length, EPF_MAP_TO.length - EPF_MAP_FROM.length, "差し替え以外の所が変わった");
    const offLines = map.split("\n"), onLines = on.split("\n");
    assert.equal(onLines.length, offLines.length);
    const changed = offLines.map((l, i) => (l === onLines[i] ? -1 : i)).filter((i) => i >= 0);
    assert.equal(changed.length, 1, "変わる行は estimate_sheet【主のお部屋への見積もりの依頼】の1行だけ");
    // off の行の指紋（2026-12-26 の brain-core 860行・9/27 9de893ed の文）: この行を直した人は EPF_MAP_FROM／EPF_MAP_TO とこの指紋を一緒に直す（on の文が黙って古くならない）
    assert.equal(h(offLines[changed[0]]), OFF_MAP_LINE_HASH, "brain-core の見積の行（off）が変わった＝EPF_MAP_FROM・EPF_MAP_TO を見直す");
    const line = onLines[changed[0]];
    assert.ok(line.startsWith("- estimate_sheet（【主のお部屋への見積もりの依頼】）"), line.slice(0, 40));
    // a55046e1「区別は残り、変わるのは約束の返信を挟む順番だけ」: 順番の所だけ変わり、残す3つは残る
    assert.ok(line.includes("まず返信で約束（「御見積書を作成しお送りします」）・その後で estimate_sheet（2段:estimate"));
    assert.ok(line.includes("物件確認した（募集状況の確認）を先に挟まない（実送信52件中"), "物件確認したを挟まない が消えた");
    assert.ok(line.includes("お客様が持ち込んだお部屋（URL・画像）は従来どおり"), "持ち込みの区別が消えた");
    assert.ok(line.includes("同じ連投で空き状況・内覧も聞かれた時はその判断に任せる"), "同じ連投の空き・内覧の任せが消えた");
    assert.ok(EPF_MAP_TO.endsWith("物件確認した（募集状況の確認）を先に挟まない（") && EPF_MAP_FROM.endsWith("物件確認した（募集状況の確認）を先に挟まない（"), "差し替えの両端がそろっていない");
  });
  await t("⑥ brain-core は3行だけ（import・AIX_CAPABILITY_MAP の包みの始め・終わり）・スイッチを brain-core で読まない（if・try の塊を足さない）", () => {
    const src = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8").replace(/\r\n/g, "\n");
    assert.ok(/^import \{ applyEstimatePromiseFirstMap \} from "@\/app\/lib\/estimate-promise-first";/m.test(src), "import の1行が無い");
    assert.ok(/^const AIX_CAPABILITY_MAP = applyEstimatePromiseFirstMap\(applyPromptRules1113\(applyPromptRules1112\(`$/m.test(src), "AIX_CAPABILITY_MAP の包みの始めが無い（一番外に包む）");
    const a = src.indexOf("const AIX_CAPABILITY_MAP = "), b = src.indexOf("`.trim()", a);
    assert.equal(src.slice(b, b + 12), "`.trim())));", "AIX_CAPABILITY_MAP の包みの終わり（括弧3つ）が無い");
    assert.equal(src.split("applyEstimatePromiseFirstMap").length - 1, 2, "brain-core で applyEstimatePromiseFirstMap を import と包みの1か所より多く使っている");
    assert.ok(!src.includes("estimatePromiseFirstOn"), "brain-core でスイッチを読んでいる（分かれ道は estimate-promise-first に置く）");
  });
  await t("⑥ 悪い入力: 地図の差し替え元が無い・2か所ある時は on でも off の文のまま", async () => {
    const { applyEstimatePromiseFirstMap, EPF_MAP_FROM } = await import("../estimate-promise-first");
    assert.equal(applyEstimatePromiseFirstMap("- estimate_sheet: 別の文", ON), "- estimate_sheet: 別の文");
    const twice = `${EPF_MAP_FROM}あ\n${EPF_MAP_FROM}い`;
    assert.equal(applyEstimatePromiseFirstMap(twice, ON), twice);
    assert.equal(applyEstimatePromiseFirstMap("", ON), "");
  });
  await t("段の表: 名簿に既定 all（12/27 から）・読み込み時の定数（表の行は効かず env だけ）", () => {
    const r = STAGED_SWITCHES.find((s) => s.name === "ESTIMATE_PROMISE_FIRST");
    assert.ok(r && r.defaultStage.kind === "all" && r.loadTimeOnly === true, "名簿に既定 all・loadTimeOnly で無い");
    assert.ok(loadTimeOnlyRefusal("ESTIMATE_PROMISE_FIRST"));
    const ctx = { conversationId: "conv-test-0000", overrides: [{ switch_name: "ESTIMATE_PROMISE_FIRST", stage: "all", reason: "test" }], loadedAt: Date.now(), fellBack: false } as unknown as Parameters<typeof runWithSwitchStage>[0];
    assert.equal(runWithSwitchStage(ctx, () => stagedOn("ESTIMATE_PROMISE_FIRST")), false, "表の行で上がらない");
    assert.equal(stagedOn("ESTIMATE_PROMISE_FIRST", ON), true);
    assert.equal(estimatePromiseFirstOn(ON), true);
  });
  console.log(`estimate-promise-first: ${pass} pass / 0 fail`);
})().catch((e) => { console.error("NG", e); process.exit(1); });
