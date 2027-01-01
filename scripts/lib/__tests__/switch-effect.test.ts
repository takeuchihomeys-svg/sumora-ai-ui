// 試験: scripts/lib/switch-effect.ts（全部 on の組からスイッチごとの効き・#1704）と読み書き・つなぎ（LLM なし・DB なし）
//   実行: npx tsx scripts/lib/__tests__/switch-effect.test.ts
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  aggregateSwitchEffect, attributableNight, compareGuardsWhy, effectMissGapsOf, EFFECT_MISS_TITLE_HEAD, firedOf, nightEffectOf, switchEffectFlowVerdict, switchEffectFactOf, unmeasuredOfRows,
  switchEffectGroups, switchEffectLine, switchEffectQualityRows, switchMarkDefOf, SWITCH_EFFECT_MIN_TOUCHED, type EffectNoteLite, type EffectPairLite, type EffectRowLite, type NightEffect, type SwitchEffectRow, type SwitchMarkDef,
} from "../switch-effect";
import { buildMissingNights, buildNightFromResults, nightFileOf, readNightEffects, switchEffectFacts, writeVerdictFile } from "../switch-effect-files";
import { autoOnCandidates, readGroup } from "../night-results";
import { SWITCH_TARGET_MARK } from "../exam-snapshot-need";

let n = 0;
const t = (name: string, f: () => void) => { f(); n++; void name; };

// ① 印の決まり（ブレインの段・言い換え・届きの表）
t("印の決まり", () => {
  assert.deepEqual(switchMarkDefOf("BRAIN_CHECK_PROMISE_FLOW"), { marks: [SWITCH_TARGET_MARK.BRAIN_CHECK_PROMISE_FLOW], metaKey: null });
  assert.ok(switchMarkDefOf("ROUTE_MOVE_IN_LATER_SPLIT").marks.includes("far_move_in_search_now"), "night-results の言い換え");
  assert.equal(switchMarkDefOf("TURN_READ").metaKey, "turn_read", "届きの表の brain の欄");
  assert.ok(switchMarkDefOf("BRAIN_FULFIL_TURN").marks.includes("fulfil_turn"), "届きの表の印");
  assert.deepEqual(switchMarkDefOf("NO_SUCH_SWITCH_X"), { marks: [], metaKey: null });
});

// ② 立った印（0 は立たない・brain の欄は空でない時だけ・書き手の印も合わせる）
t("立った印", () => {
  const f = firedOf([
    { id: "q1", brain: { material_marks: { a: 3, b: 0 }, turn_read: { x: 1 }, empty: {} } },
    { id: "q1", brain: { material_marks: { c: 1 } }, writerMarks: { w: 2 } },
    { id: "q2", brain: null, error: "x" },
  ], ["turn_read", "empty"]);
  assert.deepEqual([...f.get("q1")!].sort(), ["a", "c", "meta:turn_read", "w"]);
  assert.equal(f.get("q2")!.size, 0);
});

const note = (o: Partial<EffectNoteLite> & { label: string }): EffectNoteLite => ({ group: "on", half: null, head: "h1", dropFp: "fp", endedAt: "2026-12-24T20:00:00Z", at: "2026-12-24T14:00:00Z", spare: null, on: [], ...o });
// ③ 寄せてよい晩
t("寄せてよい晩", () => {
  const m = note({ label: "rt-main", group: "main" }), o = note({ label: "rt-on", on: ["A"] });
  assert.equal(attributableNight(m, o).ok, true);
  assert.equal(attributableNight(m, { ...o, half: "a" }).ok, false);
  assert.equal(attributableNight(m, { ...o, head: "h2" }).ok, false);
  assert.equal(attributableNight(m, { ...o, dropFp: "x" }).ok, false);
  assert.equal(attributableNight({ ...m, endedAt: undefined }, o).ok, false);
  assert.equal(attributableNight(m, { ...o, spare: { ids: ["q1"] } }).ok, false);
  assert.equal(attributableNight(null, o).ok, false);
  assert.equal(compareGuardsWhy({ stageDiff: [], matMiss: [] }), null);
  assert.ok(compareGuardsWhy({ better: [] })!.includes("古い形"), "12/23 の晩の形（段の違いの見分けの前）は寄せない");
});

// 印の表を試験の中で決める（defOf）
const DEF: Record<string, SwitchMarkDef> = { A: { marks: ["ma"], metaKey: null }, B: { marks: ["mb"], metaKey: null }, W: { marks: ["mw"], metaKey: null }, U: { marks: [], metaKey: null }, Z: { marks: ["mz"], metaKey: null }, BOTH: { marks: ["mboth"], metaKey: null } };
const defOf = (sw: string) => DEF[sw] ?? { marks: [], metaKey: null };
const row = (id: string, marks: Record<string, number>): EffectRowLite => ({ id, brain: { material_marks: marks } });
/** 1晩: 問題ごとの動きと on の側の印（W は全部の問題に立つ・BOTH は main でも立つ） */
function night(day: string, ps: Array<{ id: string; move: EffectPairLite["move"]; on: string[] }>, o: { ok?: boolean; ranAt?: string; onLabel?: string } = {}): NightEffect {
  const onSw = ["A", "B", "W", "U", "Z", "BOTH"];
  const pairs = ps.map((p) => ({ id: p.id, kind: "miss", move: p.move }));
  const onRows = ps.map((p) => row(p.id, Object.fromEntries([...p.on, "W", "BOTH"].map((s) => [`m${s.toLowerCase()}`, 1]))));
  const mainRows = ps.map((p) => row(p.id, { mboth: 1 }));
  const ne = nightEffectOf({ night: day, main: note({ label: `rt-main-${day}`, group: "main" }), on: note({ label: o.onLabel ?? `rt-on-${day}`, on: onSw, at: o.ranAt ?? `${day}T14:00:00Z` }), pairs, mainRows, onRows, defOf, at: `${day}T21:00:00Z` });
  return o.ok === false ? { ...ne, ok: false, why: "版が違う" } : ne;
}
// ④ 晩の控え: on の側にだけ立った印・main でも立った印・印の無い候補
t("晩の控え", () => {
  const ne = night("2026-12-24", [{ id: "q1", move: "良くなった", on: ["A"] }, { id: "q2", move: "比べられない", on: [] }]);
  assert.deepEqual(ne.problems[0].sw.sort(), ["A", "W"]);
  assert.deepEqual(ne.problems[1].sw, ["W"]);
  assert.deepEqual(ne.both.BOTH, ["q1", "q2"]);
  assert.deepEqual(ne.unmarked, ["U"]);
  assert.equal(ne.compared, 1);
  assert.equal(ne.ok, true);
  assert.equal(nightEffectOf({ ...{ night: "d", main: note({ label: "m", group: "main" }), on: note({ label: "o", on: ["A"] }), pairs: [], mainRows: [], onRows: [], defOf }, cmpWhy: "古い形" }).ok, false, "比べの形が古い晩は寄せない");
});

// ⑤ 足し上げと判定（7つの分かれ道・重なりの割り算・揺れと参考は数えない・同じ晩は新しい組）
const many = (pre: string, k: number, move: EffectPairLite["move"], on: string[]) => Array.from({ length: k }, (_, i) => ({ id: `${pre}${i}`, move, on }));
t("足し上げと判定", () => {
  // A: 2晩で触れた 8・良 2・悪 0 → 効きあり／B: 2晩で触れた 8・悪 3・良 1 → 効きの外れ／W: 全部に立つ → 寄せられない／Z: 1晩だけ → まだ少ない
  const n1 = night("2026-12-23", [...many("a", 3, "同じ", ["A"]), { id: "a8", move: "良くなった", on: ["A"] }, ...many("b", 2, "同じ", ["B"]), { id: "b8", move: "悪くなった", on: ["B"] }, { id: "b9", move: "良くなった", on: ["B"] }, ...many("z", 6, "同じ", ["Z"]), ...many("x", 4, "同じ", [])]);
  const n2 = night("2026-12-24", [...many("c", 3, "同じ", ["A"]), { id: "c8", move: "良くなった", on: ["A"] }, ...many("d", 2, "同じ", ["B"]), { id: "d8", move: "悪くなった", on: ["B"] }, { id: "d9", move: "悪くなった", on: ["B"] }, ...many("x", 4, "同じ", [])]);
  const agg = aggregateSwitchEffect([n1, n2]);
  const v = (sw: string) => agg.rows.find((r) => r.sw === sw)!;
  assert.equal(v("A").verdict, "効きあり", v("A").why);
  assert.equal(v("A").touched, 8);
  assert.equal(v("A").betterW, 1, "良くなった問題に立ったのは A と W の2本＝1問を 1/2 ずつ（2問で 1）");
  assert.equal(v("B").verdict, "効きの外れ", v("B").why);
  assert.equal(v("W").verdict, "寄せられない");
  assert.equal(v("Z").verdict, "まだ少ない", "1晩だけ");
  assert.equal(v("U").verdict, "印なし");
  assert.equal(v("BOTH").verdict, "寄せられない", "main でも立つ");
  assert.equal(agg.counts["効きあり"] + agg.counts["効きの外れ"], 2);
  assert.ok(switchEffectLine(agg).includes("確かめた 2/6本"), switchEffectLine(agg));
  // 揺れる問題は数えない（A の良くなった2問が揺れなら良 0 → 効きありにならない）
  const aggF = aggregateSwitchEffect([n1, n2], { flaky: (id) => id === "a8" || id === "c8" });
  assert.notEqual(aggF.rows.find((r) => r.sw === "A")!.verdict, "効きあり");
  assert.deepEqual(aggF.rows.find((r) => r.sw === "A")!.flaky, ["a8@12-23", "c8@12-24"]);
  // 参考の問題も数えない
  assert.equal(aggregateSwitchEffect([n1, n2], { ref: (id) => id.startsWith("d") }).rows.find((r) => r.sw === "B")!.verdict, "まだ少ない", "B の 12/24 が全部参考＝1晩だけ");
  // 寄せられない晩は使わない・同じ晩は新しい組だけ
  const agg2 = aggregateSwitchEffect([n1, night("2026-12-24", many("e", 9, "良くなった", ["A"]), { ok: false })]);
  assert.equal(agg2.nights.length, 1); assert.equal(agg2.skipped[0].why, "版が違う");
  const older = night("2026-12-24", many("f", 9, "悪くなった", ["A"]), { ranAt: "2026-12-24T13:00:00Z", onLabel: "rt-on-old" });
  const agg3 = aggregateSwitchEffect([n1, older, n2]);
  assert.equal(agg3.nights.length, 2); assert.ok(agg3.skipped.some((s) => s.on === "rt-on-old"));
  assert.equal(agg3.rows.find((r) => r.sw === "A")!.verdict, "効きあり", "古い組の悪化は数えない");
  // 1対1 は割った後の差だけでは外れにしない（私の解釈 (a)）
  const t1 = night("2026-12-23", [...many("g", 4, "同じ", ["B"]), { id: "g8", move: "悪くなった", on: ["B"] }, ...many("y", 8, "同じ", [])]);
  const t2 = night("2026-12-24", [...many("h", 4, "同じ", ["B"]), { id: "h8", move: "良くなった", on: ["B", "A"] }, ...many("y", 8, "同じ", [])]);
  assert.equal(aggregateSwitchEffect([t1, t2]).rows.find((r) => r.sw === "B")!.verdict, "どちらとも");
  assert.ok(SWITCH_EFFECT_MIN_TOUCHED === 5);
});

// ⑥ 合成の組 → 段上げの判定（Claude の確かめは今まで通り別に要る）
t("合成の組", () => {
  const n1 = night("2026-12-23", [...many("a", 3, "同じ", ["A"]), { id: "a8", move: "良くなった", on: ["A"] }, { id: "k1", move: "同じ", on: [] }, ...many("x", 8, "同じ", [])]);
  const n2 = night("2026-12-24", [...many("c", 3, "同じ", ["A"]), { id: "c8", move: "良くなった", on: ["A"] }, ...many("x", 8, "同じ", [])]);
  const agg = aggregateSwitchEffect([n1, n2]);
  const gs = switchEffectGroups(agg, { at: "2026-12-25T00:00:00Z", kindsOf: (id) => (id === "k1" ? ["aix_wrong"] : []) });
  assert.equal(gs.length, 1);
  const g = gs[0];
  assert.deepEqual([g.switch, g.onSwitches, g.claude, g.kind], ["A", ["A"], false, "悪化0"]);
  assert.deepEqual(g.effect, ["a8", "c8"]);
  assert.deepEqual(g.guardKindsSeen, ["aix_wrong"], "候補だった晩の比べた問題の守りの種類");
  const staged = new Set(["A"]);
  assert.equal(autoOnCandidates(gs, { staged, pending: new Set() })[0].code, "no_claude", "束からの効きありでも Claude の確かめが要る");
  const env = { A: "on", LLM_TEST_FINAL_CLAUDE: "1" };
  const cl = readGroup({ label: "cl", switch: "A", env, at: "t", verdict: "確かな悪化0（比べた 2/2問）", only: ["a8"], nowRows: [{ id: "a8", pass: true, marks: { ma: 1 } }], baseRows: [{ id: "a8", pass: false, marks: null }] });
  assert.equal(autoOnCandidates([...gs, cl], { staged, pending: new Set() })[0].ok, true, "Claude の単独の組が悪化0ならそろう");
  assert.equal(autoOnCandidates(gs, { staged: new Set(), pending: new Set() })[0].code, "not_staged", "段階の名簿に無い名は今まで通り断る");
});

// ⑦ 効きの外れの入口（全部 on の組＋本番の影の止める候補・題の頭で重ねない・本番で効いている物を先に）
t("効きの外れの入口", () => {
  const b: SwitchEffectRow = { sw: "B", verdict: "効きの外れ", why: "", nights: [], touchedNights: ["2026-12-23", "2026-12-24"], touched: 8, better: ["b9@12-23"], worse: ["b8@12-23", "d8@12-24"], betterW: 0.5, worseW: 1, same: 4, uncomparable: 0, flaky: [], ref: [], flakyWorse: [], wideShare: 0.3, bothN: 0, ids: [], seen: [] };
  const gaps = effectMissGapsOf({ exam: [b, { ...b, sw: "A", verdict: "効きあり" }], shadow: [{ switch_name: "S1", provider: "deepseek", verdict: "stop", closer: 0, farther: 3, differs: 9, n: 25 }, { switch_name: "S2", provider: "deepseek", verdict: "split", closer: 1, farther: 1, differs: 2, n: 9 }, { switch_name: "B", provider: "deepseek", verdict: "stop", closer: 0, farther: 2, differs: 7, n: 34 }], stageOf: (sw) => (sw === "S1" ? "pct:10" : "off") });
  assert.deepEqual(gaps.map((g) => g.title.split("（")[0]), [`${EFFECT_MISS_TITLE_HEAD}S1`, `${EFFECT_MISS_TITLE_HEAD}B`], "本番で効いている S1 が先・効きありと割れは入れない・B は試験と影を1行に");
  assert.equal(gaps[0].priority, 10); assert.equal(gaps[1].priority, 20);
  assert.ok(gaps[1].title.includes("全部 on の組 悪 2・良 1") && gaps[1].title.includes("影（deepseek）遠 2・近 0"), gaps[1].title);
  assert.ok(gaps[1].next.includes("段上げしない候補") && gaps[1].next.length <= 600);
  assert.ok(gaps.every((g) => g.owner === "統括役" && g.area === "試験"));
  assert.ok(gaps.every((g) => !("switch_name" in g) && !("switchName" in g)), "台帳の行に switch_name を付けない（試験の結果の付け・見込みの自動の付けが同じ名の開いた行を読む）");
});

// ⑧ 流れの点検の判定と quality_daily の行
t("流れの点検と行", () => {
  const n1 = night("2026-12-23", [...many("a", 3, "同じ", ["A"]), { id: "a8", move: "良くなった", on: ["A"] }, ...many("x", 8, "同じ", [])]);
  const n2 = night("2026-12-24", [...many("c", 3, "同じ", ["A"]), { id: "c8", move: "良くなった", on: ["A"] }, ...many("x", 8, "同じ", [])]);
  const agg = aggregateSwitchEffect([n1, n2]);
  const now = Date.parse("2026-12-25T00:00:00Z");
  const f = switchEffectFactOf(agg, "2026-12-24T22:00:00Z");
  assert.equal(f.checked, 1); assert.equal(f.onN, 6);
  assert.equal(switchEffectFlowVerdict(f, now).state, "bad", "1/6＝17%");
  assert.equal(switchEffectFlowVerdict({ ...f, checked: 3 }, now).state, "ok");
  assert.equal(switchEffectFlowVerdict({ ...f, at: "2026-12-23T00:00:00Z" }, now).state, "bad", "古い控え＝止まっている");
  assert.equal(switchEffectFlowVerdict(null, now).state, "unknown");
  assert.equal(switchEffectFlowVerdict(undefined, now).state, "unknown");
  assert.equal(switchEffectFlowVerdict({ ...f, nights: 0 }, now).state, "bad");
  const rows = switchEffectQualityRows("2026-12-25", agg, "x");
  assert.ok(rows.some((r) => r.metric === "switch_effect:A" && r.n === 8 && (r.detail as { verdict: string }).verdict === "効きあり"));
  const sum = rows.find((r) => r.metric === "switch_effect")!;
  assert.deepEqual([sum.value, sum.n], [1, 6]);
  assert.ok(!rows.some((r) => r.metric === "switch_effect:U"), "触れていない印なしは書かない");
});

// ⑤b 測れない（2027-01-02 W1・統括役の決め #2267 決め2）: 候補の一覧の測れない印（親 X が off 等）の付いた晩だけで印が立たない物は「届いていない」（効きなし）に数えず別の欄
t("測れない", () => {
  const onSw = ["A", "P"];
  const dP = (sw: string) => (sw === "P" ? { marks: ["mp"], metaKey: null } : defOf(sw));
  const mk = (day: string, unm: Record<string, string> | null, pOn = false) => nightEffectOf({ night: day, main: note({ label: `rt-main-${day}`, group: "main" }), on: note({ label: `rt-on-${day}`, on: onSw, at: `${day}T14:00:00Z` }),
    pairs: [{ id: "q1", kind: "miss", move: "良くなった" }], mainRows: [row("q1", {})], onRows: [row("q1", pOn ? { ma: 1, mp: 1 } : { ma: 1 })], defOf: dP, at: `${day}T21:00:00Z`, unmeasured: unm });
  const um = { P: "測れない（親 X が off）", NOT_IN_GROUP: "測れない（x）" };
  const n1 = mk("2027-01-01", um), n2 = mk("2027-01-02", um);
  assert.deepEqual(n1.unmeasured, { P: "測れない（親 X が off）" }, "その晩の全部 on の候補の中の測れない印だけ");
  assert.equal(mk("2027-01-01", null).unmeasured, undefined, "候補の一覧を読めない晩は欄を付けない");
  const agg = aggregateSwitchEffect([n1, n2]);
  const p = agg.rows.find((r) => r.sw === "P")!;
  assert.equal(p.verdict, "測れない"); assert.match(p.why, /親 X が off/); assert.match(p.why, /効きなしに数えない/);
  assert.deepEqual([agg.counts["測れない"], agg.counts["届いていない"]], [1, 0]);
  assert.match(switchEffectLine(agg), /届いていない 0・測れない 1/);
  assert.equal(aggregateSwitchEffect([n1, mk("2027-01-02", {})]).rows.find((r) => r.sw === "P")!.verdict, "届いていない", "測れた晩が1つでもあれば今まで通り");
  assert.equal(aggregateSwitchEffect([n1, mk("2027-01-02", null)]).rows.find((r) => r.sw === "P")!.verdict, "測れない", "欄の無い晩（前の控え）は分からない＝数えない");
  assert.equal(aggregateSwitchEffect([mk("2027-01-01", null)]).rows.find((r) => r.sw === "P")!.verdict, "届いていない", "欄の無い晩だけなら今まで通り");
  assert.notEqual(aggregateSwitchEffect([mk("2027-01-01", um, true), mk("2027-01-02", um, true)]).rows.find((r) => r.sw === "P")!.verdict, "測れない", "印が立てば効きの判定のまま（印が証拠）");
  assert.deepEqual(unmeasuredOfRows([{ sw: "P", include: true, measured: false, why: "off・台帳 #1（todo）・測れない（親 X が off）" }, { sw: "Q", include: false, measured: false, why: "測れない（x）" }, { sw: "R", include: true, measured: true, why: "off" }, { sw: "S", include: true, measured: false }]),
    { P: "測れない（親 X が off）", S: "測れない" }, "組に入った測れない物だけ・訳は「測れない」から後ろ");
  assert.deepEqual(unmeasuredOfRows(null), {});
});

// ⑨ 読み書き（一時の置き場で: 結果から晩の控えを作る・窓で読む・判定の控え）
t("読み書き", () => {
  const dir = mkdtempSync(join(tmpdir(), "swef-"));
  try {
    const res = join(dir, "results"), cache = join(dir, "cache");
    mkdirSync(res, { recursive: true });
    const w = (f: string, o: unknown) => writeFileSync(join(res, f), typeof o === "string" ? o : JSON.stringify(o));
    w("rt-main-1224.realmiss.json", { label: "rt-main-1224", group: "main", half: null, on: [], head: "h", dropFp: "fp", endedAt: "2026-12-24T15:00:00Z", at: "2026-12-24T14:00:00Z" });
    const candF = join(dir, "cand-1224.json"); // 2027-01-02 W1（#2267 決め2）: on の控えの candidates の一覧から測れない印を読む
    writeFileSync(candF, JSON.stringify({ rows: [{ sw: "BRAIN_CHECK_PROMISE_FLOW", include: true, measured: false, why: "off・測れない（親 X が off）" }] }));
    w("rt-on-1224.realmiss.json", { label: "rt-on-1224", group: "on", half: null, on: ["BRAIN_CHECK_PROMISE_FLOW"], head: "h", dropFp: "fp", endedAt: "2026-12-24T17:00:00Z", at: "2026-12-24T15:30:00Z", candidates: candF });
    w("rt-on-1224.realmiss-compare.json", { main: "rt-main-1224", at: "2026-12-24T17:00:00Z", all: { stageDiff: [], matMiss: [] }, pairs: [{ id: "q1", kind: "miss", move: "良くなった" }] });
    w("rt-main-1224-m.jsonl", JSON.stringify({ id: "q1", brain: { material_marks: {} } }) + "\n");
    w("rt-on-1224-m.jsonl", JSON.stringify({ id: "q1", brain: { material_marks: { [SWITCH_TARGET_MARK.BRAIN_CHECK_PROMISE_FLOW]: 2 } } }) + "\n");
    w("rt-on-1224r-h1.realmiss.json", { label: "rt-on-1224r-h1", group: "on", half: "a", on: [] });
    w("rt-on-1224r-h1.realmiss-compare.json", { main: "rt-main-1224", pairs: [] });
    const r = buildNightFromResults(res, "rt-on-1224");
    assert.ok("ne" in r && r.ne.night === "2026-12-24" && r.ne.problems[0].sw[0] === "BRAIN_CHECK_PROMISE_FLOW", JSON.stringify(r).slice(0, 200));
    assert.deepEqual("ne" in r ? r.ne.unmeasured : null, { BRAIN_CHECK_PROMISE_FLOW: "測れない（親 X が off）" }, "候補の一覧の測れない印を晩の控えに");
    const b = buildMissingNights(res, cache);
    assert.deepEqual(b.built, ["rt-on-1224"]); assert.equal(b.skipped[0].label, "rt-on-1224r-h1");
    assert.ok(existsSync(nightFileOf(cache, "rt-on-1224")));
    assert.deepEqual(buildMissingNights(res, cache).built, [], "控えのある組は作り直さない");
    assert.equal(readNightEffects(cache, Date.parse("2026-12-25T00:00:00Z")).length, 1);
    assert.equal(readNightEffects(cache, Date.parse("2027-01-30T00:00:00Z")).length, 0, "窓の外の晩は読まない");
    assert.equal(switchEffectFacts(cache), null, "判定の控えがまだ無い");
    const agg = aggregateSwitchEffect(readNightEffects(cache, Date.parse("2026-12-25T00:00:00Z")));
    writeVerdictFile(cache, { ...switchEffectFactOf(agg, "2026-12-25T00:00:00Z"), rows: [] });
    assert.equal(switchEffectFacts(cache)!.onN, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ⑩ つなぎ（ソースの確かめ）: 比べの終わりに晩の控え（表の全部の時だけ）・朝の読みが合成の組を判定に入れる・台帳と行は --apply の時だけ・流れの点検の行
t("つなぎ", () => {
  const rt = readFileSync("scripts/realmiss-table-run.ts", "utf8");
  const ci = rt.indexOf("buildNightFromResults(RESULTS_DIR, onLabel)");
  assert.ok(ci > 0 && rt.lastIndexOf("if (opts.morning) {", ci) > rt.indexOf("function compareAndPrint(") && rt.lastIndexOf("if (opts.morning) {", ci) > rt.indexOf("writeFileSync(compareFile(onLabel)"), "比べの控えを書いた後・表の全部の時だけ");
  const an = readFileSync("scripts/audit-night-results.ts", "utf8");
  assert.match(an, /autoOnCandidates\(\[\.\.\.groups, \.\.\.effectGroups\]/);
  assert.match(an, /flaky: isFlaky/); assert.match(an, /OWNER_IX!\.of\(id\) === "ref"/);
  assert.match(an, /EXAM_SWITCH_EFFECT/);
  const ap = an.indexOf('if (process.argv.includes("--apply"))'), ad = an.indexOf("addFoundGaps(sb, gaps"), aq = an.indexOf("switchEffectQualityRows(day, effectAgg");
  assert.ok(ap > 0 && ad > ap && aq > ap, "台帳と quality_daily は --apply の中");
  assert.ok(an.indexOf("shadowRows = (sr ?? [])") > 0 && an.indexOf("shadowVerdictOf(shadowRows)") > an.indexOf("shadowRows = (sr ?? [])"), "影の止める候補を同じ入口へ");
  const fb = readFileSync("scripts/lib/improve-flow-bottlenecks.ts", "utf8");
  assert.match(fb, /id: "switch_effect_loop"/); assert.match(fb, /ledgerItem: 1704/);
  assert.match(readFileSync("scripts/check-improve-flow.ts", "utf8"), /switchEffect: switchEffectFacts\(examCacheRoot\(\)\)/);
});

console.log(`switch-effect ok ${n}`);
