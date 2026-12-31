// scripts/lib/__tests__/turn-substate-src.test.ts — 細かい状態の札の出どころ（route_substate_src・台帳 #1941 (b)・LLM 0・DB 0・文は作り物）
//   構造: off は今まで通り（網 v1・出どころの列を返さない・読まない）／on は llm の札を残し、ほかは網 v2／止める所が書く前にある／取り込みは2列だけ・条件付き
//   悪い入力: 出どころが空・知らない値・「llm:」だけ・大文字・llm なのに札が空か一覧に無い（食い違い）・古い版の行・同じ行に違う答え・網の控えに無い行・回の名前が変
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  SUBSTATE_SRC_COLUMN, SUBSTATE_SRC_LLM_PREFIX, SUBSTATE_WHY_JA, isLlmSrc, knownSubstate, substateColumnGuardOf, substateDecisionOf, substateGuardOf,
  substateImportPlanOf, substateKeepModeOf, substateNetV2Of, substateOfLlmNewName, substateSrcTagOf, SUBSTATE_FROM_LLM_NEW,
} from "../turn-substate-src";
import { BACKDATA_COLS, BACKDATA_VERSION, backdataOf, backdataSrcOf, burstBefore, substateIdOf, type BdMsg } from "../turn-backdata";
import { SUBSTATES } from "../../../app/lib/apply-route-substate";
import { GRASP_DICT_VERSION } from "../../../app/lib/grasp-dictionary";

let pass = 0, fail = 0;
const t = (name: string, f: () => void) => { try { f(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}: ${(e as Error).message}`); } };
const ROOT = join(__dirname, "..", "..", "..");
const src = (p: string) => readFileSync(join(ROOT, p), "utf8").replace(/\r\n/g, "\n");
const MIN = 60_000, H = 3_600_000, D = 86_400_000;
const T0 = Date.parse("2026-11-01T03:00:00.000Z");
const m = (id: string, sender: string, text: string, atMs: number): BdMsg => ({ id, sender, text, atMs });
// 作り物の束: 網 v1 は当たらず、網 v2 は条件の型（hearing_many_conditions）に当たる＝v1 と v2 が分かれる行
const msgs: BdMsg[] = [
  m("a", "staff", "前のこちら", T0 - 3 * H),
  m("b", "customer", "お部屋探し中です", T0 - 20 * MIN),
  m("c", "customer", "ご希望の家賃は7万円までです", T0 - 10 * MIN),
  m("s", "staff", "（送信）", T0),
];
const before = burstBefore(msgs, 3);
const V1 = substateIdOf(before), V2 = substateNetV2Of(before);
const ID = (i: number) => SUBSTATES[i].id;

t("前提: 作り物の束で網 v1 と網 v2 が分かれる（分かれないと on と off の違いを試せない）", () => {
  assert.equal(V1, null);
  assert.equal(V2, "hearing_many_conditions");
  assert.notEqual(V1, V2);
  assert.ok(knownSubstate(V2));
  assert.equal(substateNetV2Of([]), null);
});
t("スイッチ: on（大小・前後の空白は同じ）だけ on・空・未設定・ほかの値は off", () => {
  assert.equal(substateKeepModeOf({ BACKDATA_SUBSTATE_KEEP: "on" }), "on");
  assert.equal(substateKeepModeOf({ BACKDATA_SUBSTATE_KEEP: " ON " }), "on");
  assert.equal(substateKeepModeOf({}), "off");
  assert.equal(substateKeepModeOf({ BACKDATA_SUBSTATE_KEEP: "" }), "off");
  assert.equal(substateKeepModeOf({ BACKDATA_SUBSTATE_KEEP: "all" }), "off");
  assert.equal(substateKeepModeOf({ BACKDATA_SUBSTATE_KEEP: "1" }), "off");
});
t("出どころの読み: llm:<回> だけ llm・「llm:」だけ・大文字・空・null・net_v2 は llm でない", () => {
  assert.equal(isLlmSrc("llm:2b-1227-gpt-6-luna"), true);
  assert.equal(isLlmSrc(SUBSTATE_SRC_LLM_PREFIX), false);
  assert.equal(isLlmSrc("LLM:x"), false);
  assert.equal(isLlmSrc(""), false);
  assert.equal(isLlmSrc(null), false);
  assert.equal(isLlmSrc(undefined), false);
  assert.equal(isLlmSrc("net_v2"), false);
  assert.equal(isLlmSrc("net_v1"), false);
});
t("一覧の id: SUBSTATES の26個（#1941 2d で初期費用の確認・#1966 ⓪-1 で物件ピックアップ 5・内覧予定 2・問い合わせ 3 を足した）だけ・空・null・知らない値・none／new は一覧に無い", () => {
  assert.equal(SUBSTATES.length, 26);
  assert.ok(knownSubstate("cost_initial_question") && knownSubstate("pickup_waiting") && knownSubstate("viewing_set_detail") && knownSubstate("inquiry_question"));
  for (const s of SUBSTATES) assert.ok(knownSubstate(s.id), s.id);
  for (const x of ["", null, undefined, "foo", "none", "new", "初期費用の確認", "Viewing_dates"]) assert.equal(knownSubstate(x as string | null | undefined), false, String(x));
});
t("決め: off は今の札と出どころを見ない（llm の札でも網 v1・出どころは書かない）", () => {
  const d = substateDecisionOf({ mode: "off", current: { label: ID(0), src: "llm:r1x" }, netV1: "v1x", netV2: "v2x" });
  assert.deepEqual(d, { label: "v1x", src: null, why: "off_net_v1" });
  assert.deepEqual(substateDecisionOf({ mode: "off", current: null, netV1: null, netV2: "v2x" }), { label: null, src: null, why: "off_net_v1" });
});
t("決め on: llm:<回> で札が一覧にある → 札と出どころをそのまま残す（網 v1・v2 と違っても）", () => {
  const d = substateDecisionOf({ mode: "on", current: { label: "viewing_dates", src: "llm:r1x" }, netV1: null, netV2: "hearing_many_conditions" });
  assert.deepEqual(d, { label: "viewing_dates", src: "llm:r1x", why: "llm_kept" });
});
t("決め on（悪い入力・出どころと札の食い違い）: llm なのに札が空・一覧に無い → 網 v2 で出どころは net_v2", () => {
  for (const label of [null, "", "foo", "none", "new", "初期費用の確認"]) {
    const d = substateDecisionOf({ mode: "on", current: { label, src: "llm:r1x" }, netV1: "v1x", netV2: "hearing_many_conditions" });
    assert.deepEqual(d, { label: "hearing_many_conditions", src: "net_v2", why: "llm_bad" }, String(label));
  }
});
t("決め on（悪い入力・出どころが空・知らない値・今までの行）: 網 v2・出どころ net_v2", () => {
  const cases: Array<{ label: string | null; src: string | null } | null> = [
    null, { label: null, src: null }, { label: "viewing_dates", src: null }, { label: "viewing_dates", src: "" }, { label: "viewing_dates", src: "xyz" },
    { label: "viewing_dates", src: "llm:" }, { label: "viewing_dates", src: "LLM:r1x" }, { label: "viewing_dates", src: "net_v1" }, { label: "viewing_dates", src: "net_v2" },
  ];
  for (const current of cases) {
    const d = substateDecisionOf({ mode: "on", current, netV1: "v1x", netV2: "cost_installment" });
    assert.deepEqual(d, { label: "cost_installment", src: "net_v2", why: "net_v2" }, JSON.stringify(current));
  }
  const n = substateDecisionOf({ mode: "on", current: null, netV1: "v1x", netV2: null });
  assert.deepEqual(n, { label: null, src: "net_v2", why: "net_v2" }, "網 v2 が当たらない行は空の札（推測で埋めない）");
  for (const w of ["off_net_v1", "llm_kept", "llm_bad", "net_v2"] as const) assert.ok(SUBSTATE_WHY_JA[w].length > 0);
});
t("止める（列）: on で列が無い → 止める・off で列が無い → 今まで通り（止めない）・on で列がある → 止めない", () => {
  assert.ok(substateColumnGuardOf({ mode: "on", hasColumn: false })?.includes(SUBSTATE_SRC_COLUMN));
  assert.equal(substateColumnGuardOf({ mode: "off", hasColumn: false }), null);
  assert.equal(substateColumnGuardOf({ mode: "on", hasColumn: true }), null);
});
t("止める（off のまま書く）: 列に出どころの行（llm でも net_v2 だけでも）があって off で --apply の時だけ", () => {
  assert.ok(substateGuardOf({ mode: "off", hasColumn: true, srcRows: 5, llmRows: 3, apply: true })?.includes("llm 3"));
  assert.ok(substateGuardOf({ mode: "off", hasColumn: true, srcRows: 4, llmRows: 0, apply: true }), "net_v2 だけでも網 v1 で上書きすると札と出どころが食い違う");
  assert.equal(substateGuardOf({ mode: "off", hasColumn: true, srcRows: 5, llmRows: 3, apply: false }), null, "書かない時は止めない");
  assert.equal(substateGuardOf({ mode: "on", hasColumn: true, srcRows: 5, llmRows: 3, apply: true }), null);
  assert.equal(substateGuardOf({ mode: "off", hasColumn: false, srcRows: 0, llmRows: 0, apply: true }), null, "列の前＝今まで通り");
  assert.equal(substateGuardOf({ mode: "off", hasColumn: true, srcRows: 0, llmRows: 0, apply: true }), null, "列があっても空なら今まで通り");
});
t("表の版: off は今までと同じ文字（sub:v1）・on は sub:v2keep（on にした最初の1回は全部の行を埋め直す）・grasp は最後のまま", () => {
  const off = backdataSrcOf("mtest-20261227"), def = backdataSrcOf("mtest-20261227", "off"), on = backdataSrcOf("mtest-20261227", "on");
  assert.equal(off, def);
  assert.ok(off.includes("|sub:v1|"), off);
  assert.ok(on.includes("|sub:v2keep|"), on);
  assert.notEqual(on, off);
  assert.ok(off.startsWith(`${BACKDATA_VERSION}|`) && on.startsWith(`${BACKDATA_VERSION}|`), "毎朝の点検（startsWith）は同じ版と読む");
  assert.ok(off.endsWith(`|grasp:${GRASP_DICT_VERSION}`) && on.endsWith(`|grasp:${GRASP_DICT_VERSION}`));
  assert.equal(substateSrcTagOf("off"), "sub:v1");
  assert.equal(substateSrcTagOf("on"), "sub:v2keep");
});

const baseIn = (srcName: string) => ({ nowMs: T0 + D, src: srcName, mapVersion: null, msgs, sendIdx: 3, turn: null, sameConvTurns: [], pickOf: () => null, win: null, deals: null, events: null });
t("表の1行（off・渡さない）: 今まで通り網 v1・出どころの列は返さない（列の前でも書ける）", () => {
  const a = backdataOf(baseIn(backdataSrcOf("mtest-20261227")));
  assert.equal(a.route_substate, V1);
  assert.ok(!("route_substate_src" in a), "off は列ごと無い");
  const b = backdataOf({ ...baseIn(backdataSrcOf("mtest-20261227")), substate: { mode: "off", current: { label: "viewing_dates", src: "llm:r1x" } } });
  assert.equal(b.route_substate, V1, "off は llm の札も網 v1（止めるのは fill の substateGuardOf）");
  assert.ok(!("route_substate_src" in b));
});
t("表の1行（on）: 今の出どころが無い → 網 v2 と net_v2・llm の札 → 残す・食い違い → 網 v2", () => {
  const s = backdataSrcOf("mtest-20261227", "on");
  const a = backdataOf({ ...baseIn(s), substate: { mode: "on", current: null } });
  assert.equal(a.route_substate, V2);
  assert.equal(a.route_substate_src, "net_v2");
  const k = backdataOf({ ...baseIn(s), substate: { mode: "on", current: { label: "viewing_dates", src: "llm:r1x" } } });
  assert.equal(k.route_substate, "viewing_dates");
  assert.equal(k.route_substate_src, "llm:r1x");
  const bad = backdataOf({ ...baseIn(s), substate: { mode: "on", current: { label: "foo", src: "llm:r1x" } } });
  assert.equal(bad.route_substate, V2);
  assert.equal(bad.route_substate_src, "net_v2");
  assert.ok(!JSON.stringify(k).includes("お部屋探し") && !JSON.stringify(k).includes("家賃"), "お客様の文を書かない");
});
t("表の1行（on・版が上がった時）: 古い版（@4・古い写し）の行の llm の札も残す・版は新しい src で書く", () => {
  const newSrc = backdataSrcOf("mnew-20261228", "on");
  const r = backdataOf({ ...baseIn(newSrc), substate: { mode: "on", current: { label: "apply_intent", src: "llm:2b-1227-gpt-6-luna" } } });
  assert.equal(r.route_substate, "apply_intent");
  assert.equal(r.route_substate_src, "llm:2b-1227-gpt-6-luna");
  assert.equal(r.backdata_src, newSrc);
});
t("埋まりの数え（BACKDATA_COLS）に出どころの列を入れない（毎朝の backdata:fill:* と点検の列は変わらない）", () => {
  assert.ok(!(BACKDATA_COLS as ReadonlyArray<string>).includes(SUBSTATE_SRC_COLUMN));
  assert.ok((BACKDATA_COLS as ReadonlyArray<string>).includes("route_substate"));
});

// ─── 1回だけの取り込みの計画 ───
const L = (sk: string, id: string | null, err?: string) => ({ sk, id, ...(err ? { err } : {}) });
const N = (sk: string, v2: string | null, stored: string | null = null) => ({ sk, v2, stored });
t("取り込み: 回の名前が変（空・短い・記号・長い）→ 投げる", () => {
  for (const run of ["", "ab", "a b c", "llm:x", "x".repeat(41), "回の名前"]) assert.throws(() => substateImportPlanOf({ run, llm: [], net: [] }), /回の名前/, run);
  assert.doesNotThrow(() => substateImportPlanOf({ run: "2b-1227-gpt-6-luna", llm: [], net: [] }));
});
t("取り込み: 一覧の id は llm:<回>・none／new／答えなし／誤りは網 v2（一覧に無い網の値は空）・書くのは網の控えにある行だけ", () => {
  const p = substateImportPlanOf({
    run: "r1x",
    llm: [L("k1", "viewing_dates"), L("k2", "none"), L("k3", "new"), L("k4", "foo"), L("k5", "apply_intent", "timeout"), L("k9", "apply_intent")],
    net: [N("k1", "hearing_many_conditions", "cost_installment"), N("k2", "cost_installment"), N("k3", null), N("k4", "bar"), N("k5", "apply_intent"), N("k6", "viewing_cannot")],
  });
  const by = new Map(p.rows.map((r) => [r.sk, r]));
  assert.deepEqual(by.get("k1"), { sk: "k1", before: "cost_installment", label: "viewing_dates", src: "llm:r1x" });
  assert.deepEqual(by.get("k2"), { sk: "k2", before: null, label: "cost_installment", src: "net_v2" });
  assert.deepEqual(by.get("k3"), { sk: "k3", before: null, label: null, src: "net_v2" });
  assert.deepEqual(by.get("k4"), { sk: "k4", before: null, label: null, src: "net_v2" }, "LLM も網も一覧に無い値 → 空の札");
  assert.deepEqual(by.get("k5"), { sk: "k5", before: null, label: "apply_intent", src: "net_v2" }, "誤りの行の答えは使わない");
  assert.deepEqual(by.get("k6"), { sk: "k6", before: null, label: "viewing_cannot", src: "net_v2" }, "答えの無い行");
  assert.ok(!by.has("k9"), "網の控えに無い行は書かない");
  assert.equal(p.rows.length, 6);
  assert.equal(p.llm, 1);
  assert.equal(p.net, 5);
  assert.equal(p.llmNotCatalog, 1);
  assert.equal(p.netUnknown, 1);
  assert.equal(p.llmOutside, 1);
  assert.equal(p.llmConflict, 0);
  for (const r of p.rows) assert.ok(r.src === "net_v2" || isLlmSrc(r.src));
  for (const r of p.rows) assert.ok(r.label === null || knownSubstate(r.label), "一覧に無い札を書かない");
});
t("取り込み（悪い入力）: 同じ行に違う答え → llm と見ない（網 v2・数える）・同じ答えが2回 → 食い違いでない・網の控えの重なりは1回", () => {
  const p = substateImportPlanOf({
    run: "r1x",
    llm: [L("k1", "viewing_dates"), L("k1", "apply_intent"), L("k1", "cost_installment"), L("k2", "viewing_dates"), L("k2", "viewing_dates"), L("k3", null), L("k3", "apply_intent")],
    net: [N("k1", "hearing_many_conditions"), N("k2", null), N("k2", "apply_intent"), N("k3", "cost_installment")],
  });
  const by = new Map(p.rows.map((r) => [r.sk, r]));
  assert.equal(p.llmConflict, 2, "k1（3つ）と k3（空と id）を1回ずつ");
  assert.deepEqual(by.get("k1"), { sk: "k1", before: null, label: "hearing_many_conditions", src: "net_v2" });
  assert.deepEqual(by.get("k2"), { sk: "k2", before: null, label: "viewing_dates", src: "llm:r1x" });
  assert.deepEqual(by.get("k3"), { sk: "k3", before: null, label: "cost_installment", src: "net_v2" });
  assert.equal(p.rows.filter((r) => r.sk === "k2").length, 1);
  assert.equal(p.rows.length, 3);
});
t("取り込み（悪い入力）: sk の無い行・空の sk は飛ばす", () => {
  const p = substateImportPlanOf({
    run: "r1x",
    llm: [{ sk: "", id: "viewing_dates" }, L("k1", "viewing_dates")],
    net: [N("", "apply_intent"), N("k1", null)],
  });
  assert.equal(p.rows.length, 1);
  assert.equal(p.rows[0].src, "llm:r1x");
});

t("new の型の名（#1941 2d）: 初期費用＋確認・見積・内訳・日割は初期費用の確認・抑える・ゼロ・値下げ・安く・ほかの名・空は null", () => {
  for (const n of ["初期費用確認", "初期費用見積依頼", "初期費用の確認", "初期費用の日割り確認", "初期費用の内訳確認", "初期費用の見積依頼", " 初期費用の確認 "]) assert.equal(substateOfLlmNewName(n), "cost_initial_question", n);
  for (const n of ["初期費用抑制希望", "初期費用を抑えたい", "初期費用ゼロ希望", "初期費用の値下げ確認", "初期費用を安く見積", "初期費用ゼロの確認", "見積希望", "費用確認", "確認の初期費用", "", null, undefined]) assert.equal(substateOfLlmNewName(n as string | null | undefined), null, String(n));
  for (const x of SUBSTATE_FROM_LLM_NEW) assert.ok(knownSubstate(x.id), `決まりの行き先が正本にある: ${x.id}`);
});
t("取り込み（#1941 2d）: new の型の名が正本の状態に当たる行は llm:<回>・当たらない名は網 v2・食い違いは今まで通り llm と見ない", () => {
  const p = substateImportPlanOf({
    run: "r2d",
    llm: [{ sk: "k1", id: "new", new: "初期費用確認" }, { sk: "k2", id: "new", new: "初期費用を抑えたい" }, { sk: "k3", id: "new", new: "初期費用の確認" }, { sk: "k3", id: "viewing_dates" }, { sk: "k4", id: "new" }, { sk: "k5", id: "new", new: "初期費用の内訳確認" }, { sk: "k6", id: "viewing_dates" }, { sk: "k5", id: "new", new: "初期費用見積依頼" }],
    net: [N("k1", "brought_vacancy", "brought_vacancy"), N("k2", "cost_over_budget"), N("k3", null), N("k4", "apply_intent"), N("k5", null), N("k6", null)],
  });
  const by = new Map(p.rows.map((r) => [r.sk, r]));
  assert.deepEqual(by.get("k1"), { sk: "k1", before: "brought_vacancy", label: "cost_initial_question", src: "llm:r2d" });
  assert.deepEqual(by.get("k2"), { sk: "k2", before: null, label: "cost_over_budget", src: "net_v2" }, "費用の相談の名は入れない");
  assert.deepEqual(by.get("k3"), { sk: "k3", before: null, label: null, src: "net_v2" }, "同じ行に違う答え（初期費用の確認と内覧の日時）");
  assert.deepEqual(by.get("k4"), { sk: "k4", before: null, label: "apply_intent", src: "net_v2" }, "名の無い new");
  assert.deepEqual(by.get("k5"), { sk: "k5", before: null, label: "cost_initial_question", src: "llm:r2d" }, "同じ状態に当たる2つの名は食い違いでない");
  assert.deepEqual(by.get("k6"), { sk: "k6", before: null, label: "viewing_dates", src: "llm:r2d" }, "一覧の札の llm は今まで通り（new の名からではない）");
  assert.equal(p.llm, 3);
  assert.equal(p.llmFromNew, 2, "new の型の名から入れた行だけ数える");
  assert.equal(p.llmConflict, 1);
  assert.equal(p.llmNotCatalog, 0, "当たらない new は一覧に無い札に数えない（今まで通り）");
});

// ─── 書き手（fill-turn-backdata）の構造 ───
const fill = src("scripts/fill-turn-backdata.ts");
const at = (s: string) => { const i = fill.indexOf(s); assert.ok(i >= 0, `無い: ${s}`); return i; };
t("fill: スイッチは env から1か所・on の時だけ今の札と出どころを読み、backdataOf に渡す", () => {
  at("const SUB_MODE = substateKeepModeOf(process.env);");
  assert.ok(/select\(rowSelect\)/.test(fill));
  assert.ok(/SUB_MODE === "on" && hasSrcCol \? `, route_substate, \$\{SUBSTATE_SRC_COLUMN\}` : ""/.test(fill), "off・列なしは今までの列だけ読む");
  assert.ok(/substate: SUB_MODE === "on" \? \{ mode: "on", current: \{ label: r\.route_substate \?\? null, src: r\.route_substate_src \?\? null \} \} : undefined/.test(fill));
  assert.ok(/backdataSrcOf\(pinName, SUB_MODE\)/.test(fill));
});
t("fill: 列の確かめ（無い列の誤りだけ「列なし」・ほかの誤りは止める）と止める所が、写しを読む前・書く前にある", () => {
  assert.ok(/probe\.error && !\(probe\.error\.code === "42703" \|\| \/does not exist\/i\.test\(probe\.error\.message\)\)\) throw/.test(fill));
  const colStop = at("if (colStop) throw new Error(colStop);"), keepStop = at("if (keepStop) throw new Error(keepStop);");
  const pin = at("const pinDir = arg(\"pin\") || latestPinDir();"), write = at(".update(b.cols)");
  assert.ok(colStop < pin && keepStop < pin && keepStop < write);
  assert.ok(/substateGuardOf\(\{ mode: SUB_MODE, hasColumn: hasSrcCol, srcRows, llmRows, apply: APPLY \}\)/.test(fill));
});
t("fill の取り込み: on の時だけ・写しの前で終わる・2列だけ・今の札が控えと同じ行だけ・書く前に控える", () => {
  const imp = at("if (SUB_IMPORT) {"), pin = at("const pinDir = arg(\"pin\") || latestPinDir();");
  const block = fill.slice(imp, pin);
  assert.ok(/if \(SUB_MODE !== "on"\) throw/.test(block));
  assert.ok(/await importSubstates\([^\n]*\);\n\s*return;/.test(block), "取り込みの後は埋める所へ進まない");
  const fn = fill.slice(at("async function importSubstates("), at("async function main()"));
  assert.ok(/\.update\(\{ route_substate: r\.label, \[SUBSTATE_SRC_COLUMN\]: r\.src \}\)/.test(fn), "2列だけ");
  assert.equal((fn.match(/\.update\(/g) ?? []).length, 1);
  assert.ok(/r\.before === null \? q\.is\("route_substate", null\) : q\.eq\("route_substate", r\.before\)/.test(fn), "今の札が控えと同じ行だけ");
  assert.ok(fn.indexOf("writeFileSync(bak") >= 0 && fn.indexOf("writeFileSync(bak") < fn.indexOf(".update("), "書く前に控える");
  assert.ok(fn.indexOf("if (!o.apply)") >= 0 && fn.indexOf("if (!o.apply)") < fn.indexOf(".update("), "既定は書かない");
});
t("migrate-schema: 列・説明・戻しの DROP が SQL の中に同じ所でそろう", () => {
  const mig = src("app/api/migrate-schema/route.ts");
  const open = mig.indexOf("const SQL = `"), close = mig.indexOf("`.trim();", open);
  const add = mig.indexOf("ALTER TABLE conductor_turn_vectors ADD COLUMN IF NOT EXISTS route_substate_src TEXT;");
  const com = mig.indexOf("COMMENT ON COLUMN conductor_turn_vectors.route_substate_src IS '");
  const drop = mig.indexOf("-- 戻す時: ALTER TABLE conductor_turn_vectors DROP COLUMN IF EXISTS route_substate_src;");
  assert.ok(open >= 0 && close > open, "SQL の入れ物");
  for (const [n, i] of [["ADD", add], ["COMMENT", com], ["DROP", drop]] as const) assert.ok(i > open && i < close, `${n} が SQL の中に無い`);
  assert.ok(add < com && com < drop && drop - add < 600, "近くに並ぶ");
  assert.ok(mig.indexOf("ADD COLUMN IF NOT EXISTS backdata_src TEXT;") < add, "表の列（backdata_src）より後");
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
