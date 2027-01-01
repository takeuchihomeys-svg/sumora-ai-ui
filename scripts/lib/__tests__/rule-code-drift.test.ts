// npx tsx scripts/lib/__tests__/rule-code-drift.test.ts — 決まりとコードの食い違いの見張り（台帳 #818）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { switchNamesInText, switchDefaultsInCode, scanCodeDefaults, ruleCodeDrift, writtenAsSwitch, idLinkedSwitchesInCode, idLinkDrift, driftLedgerTitle, type KbRow } from "../rule-code-drift";
import { scanStageReach } from "../stage-coverage";
import { codeUnreadWhyOf } from "../switch-life";

assert.deepEqual(switchNamesInText("戻す TWO_STAGE_ANSWERABLE_DIRECT=off・JST_ISO と A_B は拾わない・NEXT_PUBLIC_SUPABASE_URL も"), ["TWO_STAGE_ANSWERABLE_DIRECT"]);
const d = switchDefaultsInCode('(env.A_SW_ON ?? "").trim().toLowerCase() !== "off"; env.B_SW_OFF === "on"; stagedOn("C_SW_ALL", env, STAGE_ALL); stageOnNow("D_SW_ST", c)');
assert.deepEqual([d.get("A_SW_ON"), d.get("B_SW_OFF"), d.get("C_SW_ALL"), d.get("D_SW_ST")], ["on", "off", "on", "staged"]);
// 2026-12-24 W1: 既定が三項（override-demote の形）は on と数えない＝段の名簿の既定で決まる（全部 on から抜けた元）
const d3 = switchDefaultsInCode('if (f === "x") return stagedOn("E_SW_TERN", env, DEFAULT_ON[f] ? STAGE_ALL : STAGE_OFF); stagedOn("F_SW_KIND", env, on ? { kind: "all" } : { kind: "off" })');
assert.deepEqual([d3.get("E_SW_TERN"), d3.get("F_SW_KIND")], ["staged", "staged"], "三項の既定は staged");
{ // 2027-01-02 作業員W1（#2265）: stagedOnGlobal・clientStagedOnFor・同じファイルの定数・名前の表の形も段階で読む（既定の字 all は on・三項は staged）
  const g = switchDefaultsInCode([
    'export const xOn = (env: Env) => stagedOnGlobal("G_SW_LIT", env);',
    'export const yOn = (env: Env) => stagedOnGlobal("G_SW_ALL", env, { kind: "all" });',
    'export const K_SWITCH = "G_SW_CONST"; export function kOn(env: Env) { return stagedOnGlobal(K_SWITCH, env); }',
    'const T_SWITCH: string = "G_SW_TYPED"; const tOn = (env: Env) => stagedOn(T_SWITCH, env, STAGE_ALL);',
    'const C2 = "G_SW_TERN2"; stagedOnGlobal(C2, env, c ? STAGE_ALL : STAGE_OFF);',
    'function f(name: string, env: Env) { return stagedOnGlobal(name, env); }',
    'clientStagedOnFor("G_SW_CLIENT", conv);',
  ].join("\n"));
  assert.deepEqual(["G_SW_LIT", "G_SW_ALL", "G_SW_CONST", "G_SW_TYPED", "G_SW_TERN2", "G_SW_CLIENT"].map((n) => g.get(n)), ["staged", "on", "staged", "on", "staged", "staged"], "段階の口の形");
  assert.equal(g.size, 6, "引数の変数（name）は読まない＝定数の無い形で名前を作らない");
  const tb = switchDefaultsInCode('export const TBL = { a: { name: "G_SW_TBL_A", mark: "a" }, b: { name: "G_SW_TBL_B", mark: "b" } };\nexport const on = (p: P, env: Env) => stagedOn(TBL[p].name, env);');
  assert.deepEqual([tb.get("G_SW_TBL_A"), tb.get("G_SW_TBL_B")], ["staged", "staged"], "名前の表を通して読む形（relation-wire）");
  const reg = switchDefaultsInCode('export const STAGED_SWITCHES = [{ name: "G_SW_REG", defaultStage: { kind: "off" } }];\nfor (const s of STAGED_SWITCHES) stagedOn(STAGED_SWITCHES[i].name, env);');
  assert.equal(reg.get("G_SW_REG"), undefined, "名簿のファイル（switch-stage.ts）は名前が並ぶだけ＝読まない");
  assert.equal(switchDefaultsInCode('const K = someName(); stagedOnGlobal(K, env);').size, 0, "定数が名前の字でなければ読まない");
}
{ // 実物（名前だけ）: 01/01 の夜の候補で「コードの既定の読み方が分からない」61本。55本は段階か on で読める・6本は決まった形で読めない＝訳を付けて残す
  const READ55 = [
    "ABOUT_MOVE_IN", "AIX_BRAIN_CONTRACT_TEMPLATE", "AIX_CATALOG_DECIDED", "AIX_FLOW_OLD_MAP_DROP", "AIX_SECOND_APPEAL_POINTS", "AIX_SECOND_KNOWLEDGE",
    "AIX_SECOND_LEAN", "AIX_SECOND_LINK", "AIX_SECOND_REREAD", "APPEAL_POSITIVE_VIEWING_OPTIONAL", "AREA_PLAN_LINE", "BRAIN_AIX_PICKER_MAP", "BRAIN_DIR_FULL",
    "BRAIN_OWNER_BOOK_ONLY_BASE", "BRAIN_PET_FALSE_WORDING", "BRAIN_READ_CANDIDATES", "BRAIN_SCREENSHOT_SPEAKER", "BRAIN_SEARCH_COND_EXTRA", "BRIEF_CARRY_TO_WRITER",
    "BRIEF_FILL_FROM_TYPE", "BROUGHT_SCREENING_NO_PROMISE", "COMPOSE_PHRASE_CATALOG", "COMPOSE_PLAN_ROWS_V2", "CONDITION_SHAPE_KEEP_FIRST_ONLY",
    "CONDUCTOR_INTAKE_DS_COMPARE", "COST_Q_OTHER_UNSENT", "ESTIMATE_REPORT_NOT_PROMISE", "FC_VERIFY_KEEP_OTHERS", "HOLD_BRAIN_MOVE_FIRST", "HOLD_NEW_ARRIVAL_PIERCE",
    "LATENT_FIVE", "LINE_WATCH_MONEY_SAME", "MAP_TREE_LINE", "MATERIAL_PRIORITY", "PAIR_BRAIN_FIRST", "PICKER_SUGGEST_PROMISE", "PROMPT_TIME_WORDS_LEDGER",
    "PROPERTY_REF_ANCHOR_HINT", "PROPERTY_STAGE_LINE", "PROPERTY_THREAD_SAME_BUILDING_FOCUS", "RELATION_EFFECT_LINE", "RENT_MAX_MGMT_FLAG_STORE",
    "REPLY_NO_UNASKED_MUST_INCLUDE", "REPLY_NO_UNASKED_PROMISE_GAPS", "SEARCH_NEXT_STEP", "SITUATION_WRITER_TIMELINE_PROMISES", "STATION_EXPECT_LINE",
    "TIMELINE_VIEWING_HOLD", "TURN_ELAPSED_TWO_CHOICE", "TURN_READ", "TWO_STAGE_ACK_NO_CHECK", "TWO_STAGE_STAMP_ACK", "VIEWING_CHECK_OTHER_APPLICATION",
    "VIEWING_CONFIRMED_ONLY", "VIEWING_MEETING_AGREED_WIDE",
  ];
  const LEFT6 = ["AIX_SUGGEST_TOP3", "BRAIN_MATERIAL_CLASH", "BUDGET_FORECAST_ADVICE", "CUSTOMER_FACT_LEDGER", "PROMISE_DROP_WATCH", "REPLY_MATCH_BURST_ROUTE"];
  const code = scanCodeDefaults(["app/lib", "app/api"]);
  const reach = scanStageReach(["app/lib", "app/api"]);
  // コードから名前が消えた物は飛ばす（消した部品＝読み方の試験の外）
  const bad = READ55.filter((n) => code.seen.has(n) && !["staged", "on"].includes(code.defaults.get(n) ?? ""));
  assert.deepEqual(bad, [], `段階か on で読めるはずの実物: ${bad.join("・")}`);
  assert.ok(READ55.filter((n) => code.seen.has(n)).length >= 50, "実物の 55本の大半がまだコードにある（試験が空回りしていない）");
  for (const n of LEFT6) {
    if (code.defaults.has(n)) continue; // 読めるようになった物は訳が要らない
    const why = codeUnreadWhyOf({ seen: code.seen.has(n) ? "app" : "none", envRead: reach.envRead.has(n), stagedRead: reach.stagedRead.has(n) });
    assert.ok(why.length > 0 && !/段階で読む口はある/.test(why), `${n} の訳: ${why}`);
  }
  if (!code.defaults.has("CUSTOMER_FACT_LEDGER")) assert.match(codeUnreadWhyOf({ seen: "app", envRead: reach.envRead.has("CUSTOMER_FACT_LEDGER"), stagedRead: false }), /多値の口/, "多値の口（off／shadow／on）");
}
{ // 本物の override-demote.ts: 8本とも on と読まない
  const real = switchDefaultsInCode(readFileSync(join(process.cwd(), "app/lib/override-demote.ts"), "utf8"));
  for (const n of ["BRAIN_DEMOTE_SIGNAL_DATE_WISH_S3", "BRAIN_DEMOTE_SEARCH_EXHAUSTED", "BRAIN_DEMOTE_ANSWERABLE_DIRECT"]) assert.equal(real.get(n), "staged", `${n} は三項の既定＝staged`);
}
assert.equal(writtenAsSwitch("戻す FOO_BAR_X=off で", "FOO_BAR_X"), true);
assert.equal(writtenAsSwitch("SWITCH_TARGET_MARK に足す", "SWITCH_TARGET_MARK"), false);

const row = (o: Partial<KbRow>): KbRow => ({ id: "aaaa1111-0000", title: "t", insight: "", rationale: "", applied_to: "", tags: [], is_current: true, priority: 2, retired_reason: null, superseded_by: null, ...o });
const code = { defaults: new Map([["OLD_RULE_SW", "on" as const], ["NEW_RULE_SW", "off" as const]]), where: new Map([["OLD_RULE_SW", ["app/lib/x.ts"]]]), seen: new Set(["OLD_RULE_SW", "NEW_RULE_SW"]) };
const ds = ruleCodeDrift([
  row({ id: "r1aaaaaa-x", is_current: false, insight: "OLD_RULE_SW=on で", retired_reason: "改めた", superseded_by: "n1" }),
  row({ id: "c1aaaaaa-x", priority: 1, insight: "NEW_RULE_SW（既定 off）を入れる" }),
  row({ id: "c2aaaaaa-x", priority: 0, insight: "GONE_RULE_SW=on にする" }),
  row({ id: "c3aaaaaa-x", priority: 2, insight: "NEW_RULE_SW=on" }),
], code);
assert.deepEqual(ds.map((x) => [x.kind, x.sw]), [["退役・コードは生きている", "OLD_RULE_SW"], ["決まりは生きている・コードは止まっている", "NEW_RULE_SW"], ["決まりは生きている・コードに無い", "GONE_RULE_SW"]], "P2 の行はコードに無い・止まっているを出さない");
assert.equal(ds[0].currentMentions, 0);

// コメントが設計知見の id を根拠に書いている所（名前が決まりの文に無くても照らせる）
const src = ["// 設計知見 5aa28356 を改める", "function f(env) {", '  return (env.TWO_STAGE_ANSWERABLE_DIRECT ?? "").trim().toLowerCase() !== "off";', "}"].join("\n");
const links = idLinkedSwitchesInCode(src).map((l) => ({ ...l, file: "app/lib/turn-contract.ts" }));
assert.ok(links.some((l) => l.id8 === "5aa28356" && l.sw === "TWO_STAGE_ANSWERABLE_DIRECT" && l.code === "on"));
const il = idLinkDrift([row({ id: "5aa28356-1111", is_current: false, title: "A1 すぐ AIX" })], links);
assert.equal(il.length, 1); assert.equal(il[0].sw, "TWO_STAGE_ANSWERABLE_DIRECT");
assert.equal(idLinkDrift([row({ id: "5aa28356-1111", is_current: true })], links).length, 0, "現行の行の id は出さない");
assert.ok(driftLedgerTitle(il[0]).startsWith("決まりとコードの食い違い: TWO_STAGE_ANSWERABLE_DIRECT"));
// 2026-11-27 統括役の決め 3・6: 戻す口（=on で昔に戻す）とスイッチだけやめた物は「止まっている」に出さない
import("../rule-code-drift").then(({ revertSwitchesInText, droppedSwitchesInText }) => {
  assert.deepEqual(revertSwitchesInText("戻す: HUMAN_LEARN_DAYTIME_REBUILD=on（昼も作る）"), ["HUMAN_LEARN_DAYTIME_REBUILD"]);
  assert.deepEqual(revertSwitchesInText("LOST_AS_NEGATIVE は昔の動きに戻す口（=on で旧）"), ["LOST_AS_NEGATIVE"]);
  assert.deepEqual(droppedSwitchesInText("（#818）このスイッチは台帳でやめた: AIX_FIRST_BLUEPRINT＝台帳 #21（もう要らない）"), ["AIX_FIRST_BLUEPRINT"]);
  const c2 = { defaults: new Map([["REV_SW_X", "off" as const], ["DROP_SW_X", "off" as const], ["LIVE_SW_X", "off" as const]]), where: new Map(), seen: new Set(["REV_SW_X", "DROP_SW_X", "LIVE_SW_X"]), revert: new Set(["REV_SW_X"]) };
  const d2 = ruleCodeDrift([row({ id: "c9aaaaaa-x", priority: 1, insight: "REV_SW_X=on で入る・DROP_SW_X=on・LIVE_SW_X=on\nこのスイッチは台帳でやめた: DROP_SW_X＝台帳 #9" })], c2);
  assert.deepEqual(d2.map((x) => x.sw), ["LIVE_SW_X"], "戻す口とやめたスイッチは出さない");
  console.log("rule-code-drift ok 16");
});
// 2026-11-27 作業員L（#822 の続き）: 決まり同士の一部の上書き（fd949dd7 ← 5bb9f76a の形）
import("../rule-code-drift").then(({ partialOverrides, fnNamesInAppliedTo }) => {
  const k = (o: Partial<KbRow> & { id: string }): KbRow => ({ title: "t", insight: "", rationale: null, applied_to: null, tags: [], is_current: true, priority: 1, retired_reason: null, superseded_by: null, ...o });
  assert.deepEqual(fnNamesInAppliedTo("app/lib/hold-soft-next.ts（holdSoftMoveFor・holdSoftNextMaterial）・customer-mindset.hesitationMoveOf・generate-reply"), ["hesitationMoveOf", "holdSoftMoveFor", "holdSoftNextMaterial"]);
  const old = k({ id: "fd949dd7-0000", title: "保留の柔らかい1文・家族の相談でも添える", applied_to: "customer-mindset.hesitationMoveOf" });
  const nw = k({ id: "5bb9f76a-0000", title: "家族と相談は締め＋サポート", insight: "10/15 の1文と食い違っていた。ブレインの材料（hesitationMoveOf）から 10/15 の一手を外す", applied_to: "app/lib/customer-mindset.ts の hesitationMoveOf" });
  assert.deepEqual(partialOverrides([old, nw]).map((p) => `${p.oldId.slice(0, 8)}<${p.newId.slice(0, 8)}:${p.fns.join()}`), ["fd949dd7<5bb9f76a:hesitationMoveOf"]);
  assert.equal(partialOverrides([k({ ...old, insight: "家族の番は 5bb9f76a で上書き" }), nw]).length, 0, "古い方に追記があれば出さない");
  assert.equal(partialOverrides([k({ ...old, superseded_by: "x" }), nw]).length, 0);
  assert.equal(partialOverrides([k({ ...old, priority: 2 }), nw]).length, 0, "P2 は見ない");
  assert.equal(partialOverrides([old, k({ ...nw, insight: "材料を足す" })]).length, 0, "上書きの語が無い");
  assert.equal(partialOverrides([nw, old]).length, 0, "新しい方が後ろ（作った順）");
  console.log("rule-code-drift partial-override ok 7");
});
import("../rule-code-drift").then(({ partialOverrides }) => {
  const k = (o: Partial<KbRow> & { id: string }): KbRow => ({ title: "t", insight: "", rationale: null, applied_to: null, tags: [], is_current: true, priority: 1, retired_reason: null, superseded_by: null, ...o });
  const old = k({ id: "2cb3be5a-x", applied_to: "matchAnchors" }); const nw = k({ id: "fbedd55b-x", insight: "上書き", applied_to: "matchAnchors" });
  assert.equal(partialOverrides([old, nw]).length, 0, "外れと決めた組は出さない");
  console.log("rule-code-drift dismissed ok");
});
