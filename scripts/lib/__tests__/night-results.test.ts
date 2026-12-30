// scripts/lib/night-results.ts（前の晩の結果の組ごとの読み・自動で on の条件）
// 実行: npx tsx scripts/lib/__tests__/night-results.test.ts
import assert from "node:assert/strict";
import { kindOfVerdict, readGroup, autoOnCandidates, splitPlanLines, foundationFlakyIds, refusalCounts, refusalRowOf, REFUSAL_METRIC, AUTO_ON_CODES, AUTO_ON_CODE_JA, isSingleGroup, autoOnWriteBlock, type NightGroup } from "../night-results";

assert.equal(kindOfVerdict("確かな悪化0（比べた 5/5問）"), "悪化0");
assert.equal(kindOfVerdict("確かな悪化 1（q065 合格 前 4/4 → 今 1/4）"), "悪化");
assert.equal(kindOfVerdict("比べた問題が少ない（両方で解いた 2/3問）"), "少ない");
assert.equal(kindOfVerdict("比べられない（基準の回が無い）"), "基準なし");

// 11/29 の a-mil の実物の形: q482 だけ印（far_move_in_search_now）が付き、前 0/2 → 今 合格＝効いた・q489 は守りで合格
const mk = (id: string, pass: boolean, mark = false) => ({ id, pass, marks: mark ? { far_move_in_search_now: 1 } : { core_ledger: 1 } });
const mil = readGroup({ label: "a-mil-1129", switch: "ROUTE_MOVE_IN_LATER_SPLIT", env: { ROUTE_MOVE_IN_LATER_SPLIT: "on", EXAM_STOP_EARLY: "off" }, at: "2026-11-28T18:52:31Z", verdict: "確かな悪化0（比べた 5/5問）",
  only: ["q481", "q482", "q489"], nowRows: [mk("q481", true), mk("q482", true, true), mk("q489", true, true)], baseRows: [mk("q481", true), mk("q482", false), mk("q482", false), mk("q489", true), mk("q489", true)] });
assert.equal(mil.kind, "悪化0");
assert.deepEqual(mil.effect, ["q482"], "印が付いて off 不合格→on 合格");
assert.deepEqual(mil.onSwitches, ["ROUTE_MOVE_IN_LATER_SPLIT"], "EXAM_ の env はスイッチに数えない");
assert.ok(mil.guardsPass.includes("q489"));

// 印が1つも届かない悪化0は「届かず」
assert.equal(readGroup({ label: "x", switch: "CHECK_ORDER_GUIDE", env: { CHECK_ORDER_GUIDE: "on" }, at: "t", verdict: "確かな悪化0（比べた 3/3問）", only: ["q1"], nowRows: [mk("q1", true)], baseRows: [mk("q1", true)] }).kind, "届かず");

const staged = new Set(["ROUTE_MOVE_IN_LATER_SPLIT", "AIX_BRAIN_READ_CARD"]);
const cl = { ...mil, label: "a-mil-claude", claude: true, effect: [] };
assert.equal(autoOnCandidates([mil], { staged, pending: new Set() })[0].ok, false, "Claude の確かめがまだ");
const ok = autoOnCandidates([mil, cl], { staged, pending: new Set() })[0];
assert.equal(ok.ok, true, "3つがそろった"); assert.deepEqual(ok.effect, ["q482"]);
assert.equal(autoOnCandidates([mil, cl], { staged, pending: new Set(["ROUTE_MOVE_IN_LATER_SPLIT"]) })[0].ok, false, "竹内さんの確認待ちは対象外");
assert.equal(autoOnCandidates([mil, cl], { staged: new Set(), pending: new Set() })[0].ok, false, "段階で読む名簿に無いスイッチは対象外");
assert.equal(autoOnCandidates([{ ...mil, switch: "AIX_BRAIN_READ_CARD" }, { ...cl, switch: "AIX_BRAIN_READ_CARD" }], { staged, pending: new Set() })[0].ok, false, "AIX の文を変えるスイッチは対象外");

// 11/29 の a-route-next-1129-p1 の形: 3つ on で悪化＝1つずつの組の案
const rn = readGroup({ label: "a-route-next-1129-p1", switch: "APPLY_ROUTE_NEXT_BY_TURN", env: { APPLY_ROUTE_NEXT_BY_TURN: "on", APPLY_ROUTE_ACK_SETUP_NOT_TODAY: "on", APPLY_ROUTE_GREETING_SENT_SKIP: "on" }, at: "t", verdict: "確かな悪化 1（q065 合格 前 4/4 → 今 1/4）", worseSure: ["q065"],
  only: ["q459", "q065"], nowRows: [mk("q459", true), mk("q065", false)], baseRows: [mk("q459", true), mk("q065", true)] });
assert.equal(rn.kind, "悪化");
assert.equal(splitPlanLines(rn, ["q459", "q065"]).length, 3, "スイッチを1つずつ3組");
assert.equal(autoOnCandidates([rn], { staged: new Set(["APPLY_ROUTE_NEXT_BY_TURN"]), pending: new Set() })[0].ok, false, "2つ以上 on の組は対象外");
assert.equal(splitPlanLines(mil, ["q481"]).length, 0, "悪化0の組は案を出さない");
// 2026-11-29: 揺れる問題（q065）の悪化は「揺れ」に分けて判断に使わない＝route-next-p1 は悪化0・効いた q108
const rnF = readGroup({ label: "a-route-next-1129-p1", switch: "APPLY_ROUTE_NEXT_BY_TURN", env: { APPLY_ROUTE_NEXT_BY_TURN: "on" }, at: "t", verdict: "確かな悪化 1（q065 合格 前 4/4 → 今 1/4）", worseSure: ["q065"],
  only: ["q108", "q065"], nowRows: [{ id: "q108", pass: true, marks: { route_next_by_turn: 1 } }, mk("q065", false)], baseRows: [{ id: "q108", pass: false, marks: null }, mk("q065", true)], flaky: new Set(["q065"]) });
assert.equal(rnF.kind, "悪化0", "悪化が全部揺れる問題なら悪化0");
assert.deepEqual(rnF.worse, []); assert.deepEqual(rnF.worseFlaky, ["q065"]); assert.deepEqual(rnF.effect, ["q108"]);
assert.ok(!rnF.guardsFail.includes("q065"), "揺れる問題は守りの不合格にも数えない");
console.log("night-results: PASS");

// 11/29 L の試験の土台の印（exam-foundation.json の flags）: 新しい表だけ使う
{
  const now = Date.parse("2026-11-30T08:00:00+09:00");
  const fj = { at: "2026-11-30T03:10:00+09:00", flags: [{ id: "q065", kind: "いつも割れる", n: 8, why: "x" }, { id: "q999", kind: "いつも落ちる", n: 6, why: "y" }, { id: "q1", kind: "別" }, { kind: "いつも落ちる" }] };
  const r = foundationFlakyIds(fj, now);
  assert.equal(r.fresh, true); assert.deepEqual([...r.ids].sort(), ["q065", "q999"]);
  const old = foundationFlakyIds({ ...fj, at: "2026-11-29T03:10:00+09:00" }, now);
  assert.equal(old.fresh, false); assert.equal(old.ids.size, 0, "昨日の表は使わない");
  assert.equal(foundationFlakyIds(null, now).ids.size, 0);
  assert.equal(foundationFlakyIds({ at: "壊れた", flags: fj.flags }, now).ids.size, 0);
  assert.equal(foundationFlakyIds({ at: fj.at }, now).ids.size, 0, "flags が無い");
  console.log("night-results foundation flags: PASS");
}

// 2026-12-07 作業員L 2代目（統括役の頼み 2）: 段上げの前の関所＝受け持ち表に行が無いスイッチは on にしない（dutyOf を渡した時だけ）
{
  const stop = autoOnCandidates([mil, cl], { staged, pending: new Set(), dutyOf: () => ({ ok: false, why: "材料の印も部品の表の行も無い" }) })[0];
  assert.equal(stop.ok, false, "受け持ち表に行が無い");
  assert.match(stop.why, /受け持ち表に行が無い（材料の印も部品の表の行も無い）/);
  const pass = autoOnCandidates([mil, cl], { staged, pending: new Set(), dutyOf: () => ({ ok: true, why: "受け持ち表 route.path › route_backplan" }) })[0];
  assert.equal(pass.ok, true);
  assert.match(pass.why, /受け持ち表 route\.path/);
  // 前の条件で止まる物は前の理由のまま
  assert.match(autoOnCandidates([mil], { staged, pending: new Set(), dutyOf: () => ({ ok: false, why: "x" }) })[0].why, /Claude の確かめがまだ/);
  console.log("night-results duty gate: PASS");
}

// 2026-12-24 作業員W2（台帳 #1640 ①③）: 単独の組があれば単独の組だけで判定する・束の組は判定に使わない・断った訳の短い名と数
{
  const bundle: NightGroup = { ...mil, label: "a-mil-bundle", onSwitches: ["ROUTE_MOVE_IN_LATER_SPLIT", "MOVE_IN_LATER_STATE_LINE"], kind: "悪化", worse: ["q489"], effect: ["q999"] };
  assert.ok(isSingleGroup(mil) && !isSingleGroup(bundle));
  // 前は束の組が1つでもあると断っていた → 単独の DeepSeek と単独の Claude がそろえば上がる（束の悪化・効いた問題は数えない）
  const one = autoOnCandidates([mil, bundle, cl], { staged, pending: new Set() })[0];
  assert.equal(one.ok, true, one.why); assert.equal(one.code, "ok");
  assert.deepEqual(one.effect, ["q482"], "効いた問題は単独の組から");
  assert.deepEqual(one.groups, ["a-mil-1129", "a-mil-claude"], "判定に使った組だけ");
  assert.match(one.why, /束の組 1 は判定に使わない/);
  // 束の組しか無い時は今まで通り断る（束の段上げで見る）
  const onlyB = autoOnCandidates([bundle, cl], { staged, pending: new Set() })[0];
  assert.equal(onlyB.ok, false); assert.equal(onlyB.code, "bundle_only"); assert.match(onlyB.why, /2つ以上の組だけ/);
  // Claude の確かめが束の組だけ＝単独の確かめにならない
  const clB = { ...cl, label: "a-mil-claude-bundle", onSwitches: bundle.onSwitches };
  const cb = autoOnCandidates([mil, clB], { staged, pending: new Set() })[0];
  assert.equal(cb.ok, false); assert.equal(cb.code, "claude_bundle_only");
  // 単独の組でも条件が欠ければ前と同じ訳で断る（効いた問題0）
  const noEff = autoOnCandidates([{ ...mil, effect: [] }, bundle, cl], { staged, pending: new Set() })[0];
  assert.equal(noEff.code, "no_effect");
  // 訳の短い名は全部に日本語がある・数え
  for (const c of AUTO_ON_CODES) assert.ok(AUTO_ON_CODE_JA[c], c);
  const ds = [one, onlyB, cb, noEff, ...autoOnCandidates([mil], { staged, pending: new Set() }), ...autoOnCandidates([rn], { staged: new Set(["APPLY_ROUTE_NEXT_BY_TURN"]), pending: new Set() })];
  const rc = refusalCounts(ds);
  assert.equal(rc.total, 6); assert.equal(rc.refused, 5);
  assert.equal(rc.byCode.ok, 1); assert.equal(rc.byCode.bundle_only, 2); assert.equal(rc.byCode.no_claude, 1); assert.equal(rc.byCode.claude_bundle_only, 1); assert.equal(rc.byCode.no_effect, 1);
  assert.equal(Object.values(rc.byCode).reduce((a, b) => a + b, 0), rc.total, "訳の数の合計＝判定の数");
  assert.deepEqual(rc.names.bundle_only, ["ROUTE_MOVE_IN_LATER_SPLIT", "APPLY_ROUTE_NEXT_BY_TURN"]);
  // 毎晩の1行（quality_daily）: 訳の数と上位の1行・段上げの書いた物と書かなかった物
  const row = refusalRowOf("2026-12-24", ds, { hours: 24, groups: 4, autoOn: false, applied: [], applySkip: { have: [], hold: [], error: [] } });
  assert.equal(row.metric, REFUSAL_METRIC); assert.equal(row.scope, "all"); assert.equal(row.value, 5); assert.equal(row.n, 6);
  assert.equal(row.detail.top, "束の組だけ 2・効いた問題0 1・Claude の確かめがまだ 1・Claude の確かめが束だけ 1");
  assert.equal(refusalRowOf("d", [], { hours: 24, groups: 0, autoOn: false, applied: [], applySkip: {} }).detail.top, "判定の組が無い");
  assert.equal(refusalRowOf("d", [one], { hours: 24, groups: 2, autoOn: true, applied: ["ROUTE_MOVE_IN_LATER_SPLIT"], applySkip: {} }).detail.top, "断った物なし");
  // 2026-12-31 #2059 (a): 作業員の対の読みの数は渡した時だけ detail.cmdPairs に（渡さなければ今まで通り無い）
  assert.equal("cmdPairs" in row.detail, false);
  const cpIn = { read: 2, names: ["nfe1227", "nmk1890"], skipped: { "片方だけ": 1, "main の写しでない作業ツリー＝未合流のコードの効きで本番の段を上げない": 3 } };
  const rowCp = refusalRowOf("d", [one], { hours: 24, groups: 2, autoOn: false, applied: [], applySkip: {}, cmdPairs: cpIn });
  assert.deepEqual((rowCp.detail as { cmdPairs?: unknown }).cmdPairs, cpIn);
  cpIn.names.push("x"); assert.equal(((rowCp.detail as { cmdPairs?: { names: string[] } }).cmdPairs)!.names.length, 2, "写しで持つ（後で渡した物を変えても行は変わらない）");
  { const { readFileSync } = require("node:fs") as typeof import("node:fs"); const src = readFileSync("scripts/audit-night-results.ts", "utf8");
    assert.match(src, /cmdPairsOf\(cmdJobs, \{ root: process\.cwd\(\), sinceMs: since \}\)/, "対は main の写し（台本の作業ツリー）で回した物だけ");
    assert.match(src, /cmdPairs: cmdPairStat/, "毎晩の1行に対の数");
    assert.match(src, /job\.runner === "cmd" && cmdPairsOn\(\)/, "止めれば今まで通り cmd は読まない組"); }
  // 2026-12-31 #2059 (a) の守り: 今の段（本番の env → コードの既定）が最初の段と同じか上なら書かない（下げない）
  const B = (o: Parameters<typeof autoOnWriteBlock>[1]) => autoOnWriteBlock("X_SW", o);
  assert.equal(B({ first: "pct:10", defaultStage: { kind: "all" }, prodEnv: {} }), "今の段がもう all（コードの既定）＝pct:10 を書くと下がる＝書かない", "既定 all（ESTIMATE_PROMISE_FIRST の形）");
  assert.equal(B({ first: "pct:10", defaultStage: { kind: "off" }, prodEnv: {} }), null, "既定 off・本番の env に無い＝書く");
  assert.equal(B({ first: "pct:10", defaultStage: undefined, prodEnv: {} }), null);
  assert.match(B({ first: "pct:10", defaultStage: { kind: "off" }, prodEnv: { X_SW: "on" } })!, /^今の段がもう all（本番の env）＝pct:10 を書くと下がる/);
  assert.match(B({ first: "pct:10", defaultStage: { kind: "off" }, prodEnv: { X_SW_STAGE: "pct:10" } })!, /同じ＝書かない$/);
  assert.equal(B({ first: "pct:10", defaultStage: { kind: "off" }, prodEnv: { X_SW_STAGE: "pct:5" } }), null, "今より上げる時は書く");
  assert.equal(B({ first: "pct:10", defaultStage: { kind: "yuma" }, prodEnv: {} }), null, "YUMA だけ→一部は上げ");
  assert.equal(B({ first: "pct:10", defaultStage: { kind: "off" }, prodEnv: { X_SW: "off" } }), null);
  assert.match(B({ first: "pct:10", defaultStage: { kind: "off" }, prodEnv: null })!, /^本番の env の控えが読めない/, "今の段が分からない＝書かない");
  assert.match(B({ first: "half", defaultStage: { kind: "off" }, prodEnv: {} })!, /^最初の段（half）が読めない/);
  { const { readFileSync } = require("node:fs") as typeof import("node:fs"); const src = readFileSync("scripts/audit-night-results.ts", "utf8");
    assert.match(src, /autoOnWriteBlock\(d\.switch, \{ first, defaultStage: defOf\.get\(d\.switch\), prodEnv \}\)/, "--apply が書く前に今の段を見る");
    assert.match(src, /readProdEnvCache\(join\(Q, "prod-env\.json"\)\)/);
    assert.ok(src.indexOf("autoOnWriteBlock(d.switch") < src.indexOf("from(\"rollout_overrides\").upsert("), "書く前に見る"); }
  console.log("night-results single-first (#1640): PASS");
}

// 2026-12-24 作業員W2（台帳 #1587 の足し・統括役 12/24 20時「一致が上がっても守りが悪くなったら上げない」）: 種類の付いた守りの関所
{
  const kinds: Record<string, Array<"aix_wrong" | "pii" | "promise_drop">> = { q489: ["aix_wrong", "promise_drop"], q500: ["aix_wrong"], q501: ["promise_drop"] };
  const kindsOf = (id: string) => kinds[id] ?? [];
  const env = { ROUTE_MOVE_IN_LATER_SPLIT: "on" };
  // 12/02 の d-condtiers-dig の形: 効いた問題あり・悪化が揺れる問題だけ＝悪化0 に読み替え。揺れる問題が種類の付いた守り（q500）なら守りの悪化に入れる
  const g = readGroup({ label: "w2-guard", switch: "ROUTE_MOVE_IN_LATER_SPLIT", env, at: "t", verdict: "確かな悪化 1（q500 合格 前 2/2 → 今 1/2）", worseSure: ["q500"], flaky: new Set(["q500"]), kindsOf,
    only: ["q482", "q489", "q500", "q501", "q502"],
    nowRows: [mk("q482", true, true), mk("q489", true), mk("q500", true), mk("q500", false), { id: "q501", pass: false, marks: null, err: true }, mk("q502", false)],
    baseRows: [mk("q482", false), mk("q489", true), mk("q500", true), mk("q500", true), mk("q501", true), mk("q502", true)] });
  assert.equal(g.kind, "悪化0", "揺れる問題だけの悪化は今まで通り悪化0（11/29 の決め）");
  assert.deepEqual(g.effect, ["q482"]);
  assert.deepEqual(g.guardWorse, ["q500"], "種類の付いた守りは揺れる問題でも 前 合格→今 不合格 を入れる・種類の無い q502 は入れない・失敗の回だけの q501 は入れない");
  assert.deepEqual(g.guardKindsSeen, ["aix_wrong", "promise_drop"], "q489 で両方の種類を前と今で比べた（q501 は今の回が失敗だけ＝比べていない）");
  // kindsOf を渡さなければ欄を出さない（今まで通り）
  const g0 = readGroup({ label: "w2-guard0", switch: "ROUTE_MOVE_IN_LATER_SPLIT", env, at: "t", verdict: "確かな悪化0（比べた 2/2問）", only: ["q482"], nowRows: [mk("q482", true, true)], baseRows: [mk("q482", false)] });
  assert.equal(g0.guardWorse, undefined); assert.equal(g0.guardKindsSeen, undefined);
  const gcl = { ...g, label: "w2-guard-claude", claude: true, effect: [], guardWorse: [] as string[] };
  const req = ["aix_wrong", "promise_drop"] as const;
  // 関所を渡さない（既定）＝今まで通り上がる
  assert.equal(autoOnCandidates([g, gcl], { staged, pending: new Set() })[0].ok, true, "guardGate を渡さなければ今まで通り");
  // on: 守りが悪くなった（揺れる問題でも）＝上げない
  const w = autoOnCandidates([g, gcl], { staged, pending: new Set(), guardGate: "on", guardKindsRequired: req })[0];
  assert.equal(w.ok, false); assert.equal(w.code, "guard_worse"); assert.match(w.why, /守りが悪くなった（q500 が 前 合格→今 不合格）＝一致が上がっても上げない/);
  // Claude の組で守りが悪くなっても上げない
  const wc = autoOnCandidates([{ ...g, guardWorse: [] }, { ...gcl, guardWorse: ["q489"] }], { staged, pending: new Set(), guardGate: "worse" })[0];
  assert.equal(wc.code, "guard_worse");
  // 悪化の組は今まで通り worse が先
  assert.equal(autoOnCandidates([{ ...g, kind: "悪化" }, gcl], { staged, pending: new Set(), guardGate: "on", guardKindsRequired: req })[0].code, "worse");
  // on: 求める種類を比べていない＝上げない（約束の取りこぼしが無い組）
  const un = autoOnCandidates([{ ...g, guardWorse: [], guardKindsSeen: ["aix_wrong"] }, gcl], { staged, pending: new Set(), guardGate: "on", guardKindsRequired: req })[0];
  assert.equal(un.ok, false); assert.equal(un.code, "guard_unseen"); assert.match(un.why, /守りの問題（約束の取りこぼし）を前と今で比べていない/);
  // worse の時は比べていない種類では止めない・種類がそろえば上がる
  assert.equal(autoOnCandidates([{ ...g, guardWorse: [], guardKindsSeen: ["aix_wrong"] }, gcl], { staged, pending: new Set(), guardGate: "worse", guardKindsRequired: req })[0].ok, true);
  const okG = autoOnCandidates([{ ...g, guardWorse: [] }, gcl], { staged, pending: new Set(), guardGate: "on", guardKindsRequired: req })[0];
  assert.equal(okG.ok, true, okG.why);
  // 効いた問題0 は今まで通り no_effect が先（守りの種類は効いた問題がある時だけ見る）
  assert.equal(autoOnCandidates([{ ...g, effect: [], guardWorse: [], guardKindsSeen: [] }, gcl], { staged, pending: new Set(), guardGate: "on", guardKindsRequired: req })[0].code, "no_effect");
  // 求める種類が空（問題の札が読めない・0問）なら比べていない種類では止めない
  assert.equal(autoOnCandidates([{ ...g, guardWorse: [], guardKindsSeen: [] }, gcl], { staged, pending: new Set(), guardGate: "on", guardKindsRequired: [] })[0].ok, true);
  for (const c of ["guard_worse", "guard_unseen"] as const) assert.ok(AUTO_ON_CODES.includes(c) && AUTO_ON_CODE_JA[c], c);
  console.log("night-results guard gate (#1587): PASS");
}

// 2026-12-24 作業員W2（台帳 #1640・竹内さんの決め c6366918「止める理由にしない（おすすめ）」・KB 2cea51db）: 正解の元が従業員の送信・分からない問題は
//   良くなった・悪くなったに数えない（参考の欄に並べる）。札なし（none）と竹内さんの基準（owner）は今まで通り数える
{
  const own: Record<string, "owner" | "ref" | "none"> = { q10: "owner", q11: "ref", q12: "ref", q13: "none", q14: "ref", q15: "owner", q16: "ref" };
  const ownerOf = (id: string) => own[id] ?? "none";
  const kinds: Record<string, Array<"aix_wrong" | "pii" | "promise_drop">> = { q15: ["aix_wrong"], q16: ["promise_drop"] };
  const kindsOf = (id: string) => kinds[id] ?? [];
  const env = { ROUTE_MOVE_IN_LATER_SPLIT: "on" };
  const only = ["q10", "q11", "q12", "q13", "q14", "q15", "q16"];
  const base = [mk("q10", false), mk("q11", true), mk("q12", true), mk("q13", false), mk("q14", false), mk("q15", true), mk("q16", true)];
  // 12/23 の rt-on の形: 確かな悪化が全部 参考の問題（従業員・分からない）＝判定は悪化0・参考の欄に並ぶ
  const now1 = [mk("q10", true, true), mk("q11", false), mk("q12", false), mk("q13", true, true), mk("q14", true, true), mk("q15", true), mk("q16", false)];
  const g = readGroup({ label: "w2-own", switch: "ROUTE_MOVE_IN_LATER_SPLIT", env, at: "t", verdict: "確かな悪化 2（q11・q12）", worseSure: ["q11", "q12"], only, nowRows: now1, baseRows: base, ownerOf, kindsOf });
  assert.equal(g.kind, "悪化0", "悪化が全部 参考の問題なら判定は悪化0（止める理由にしない）");
  assert.deepEqual(g.worse, []); assert.deepEqual(g.worseRef, ["q11", "q12"]);
  assert.deepEqual(g.effect, ["q10", "q13"], "竹内さんの基準（q10）と札なし（q13・今まで通り）は効いた問題に数える");
  assert.deepEqual(g.effectRef, ["q14"], "参考の問題の効きは数えず並べる");
  assert.deepEqual(g.guardWorse, [], "参考の問題（q16）の守りの悪化は数えない");
  assert.deepEqual(g.guardWorseRef, ["q16"]);
  assert.deepEqual(g.guardKindsSeen, ["aix_wrong"], "守りの種類の比べも竹内さんの基準の問題で（q16 の約束の取りこぼしは入れない）");
  // 竹内さんの基準の問題が悪くなれば今まで通り悪化（参考の問題は欄に分ける）
  const g2 = readGroup({ label: "w2-own2", switch: "ROUTE_MOVE_IN_LATER_SPLIT", env, at: "t", verdict: "確かな悪化 2（q10・q11）", worseSure: ["q10", "q11"], only, nowRows: now1, baseRows: base, ownerOf });
  assert.equal(g2.kind, "悪化"); assert.deepEqual(g2.worse, ["q10"]); assert.deepEqual(g2.worseRef, ["q11"]);
  // 札なし（none）の悪化は今まで通り数える（札が付くまでの安全側）
  const g3 = readGroup({ label: "w2-own3", switch: "ROUTE_MOVE_IN_LATER_SPLIT", env, at: "t", verdict: "確かな悪化 1（q13）", worseSure: ["q13"], only, nowRows: now1, baseRows: base, ownerOf });
  assert.equal(g3.kind, "悪化"); assert.deepEqual(g3.worse, ["q13"]); assert.deepEqual(g3.worseRef, []);
  // 揺れる問題と参考の問題が重なれば揺れの欄（今までの読み）
  const g4 = readGroup({ label: "w2-own4", switch: "ROUTE_MOVE_IN_LATER_SPLIT", env, at: "t", verdict: "確かな悪化 1（q11）", worseSure: ["q11"], flaky: new Set(["q11"]), only, nowRows: now1, baseRows: base, ownerOf });
  assert.deepEqual(g4.worseFlaky, ["q11"]); assert.deepEqual(g4.worseRef, []); assert.equal(g4.kind, "悪化0");
  // ownerOf を渡さなければ今まで通り（参考の欄を出さない・参考の問題も数える）
  const g5 = readGroup({ label: "w2-own5", switch: "ROUTE_MOVE_IN_LATER_SPLIT", env, at: "t", verdict: "確かな悪化 2（q11・q12）", worseSure: ["q11", "q12"], only, nowRows: now1, baseRows: base, kindsOf });
  assert.equal(g5.kind, "悪化"); assert.deepEqual(g5.worse, ["q11", "q12"]); assert.equal(g5.worseRef, undefined); assert.equal(g5.effectRef, undefined);
  assert.deepEqual(g5.effect, ["q10", "q13", "q14"]); assert.deepEqual(g5.guardWorse, ["q16"]);
  // 自動の段上げ: 参考の問題だけの悪化では断らない・効きが参考の問題だけなら no_effect
  const gcl = { ...g, label: "w2-own-claude", claude: true, effect: [] as string[] };
  const d = autoOnCandidates([g, gcl], { staged, pending: new Set(), guardGate: "on", guardKindsRequired: ["aix_wrong"] })[0];
  assert.equal(d.ok, true, d.why);
  const onlyRefEffect = readGroup({ label: "w2-own6", switch: "ROUTE_MOVE_IN_LATER_SPLIT", env, at: "t", verdict: "確かな悪化0（比べた 2/2問）", only: ["q14"], nowRows: [mk("q14", true, true)], baseRows: [mk("q14", false)], ownerOf });
  assert.deepEqual(onlyRefEffect.effect, []); assert.deepEqual(onlyRefEffect.effectRef, ["q14"]);
  assert.equal(autoOnCandidates([onlyRefEffect, { ...onlyRefEffect, label: "c", claude: true }], { staged, pending: new Set() })[0].code, "no_effect", "効きが参考の問題だけ＝竹内さんの基準で効いていない");
  // 読み口の配線（ソースの確かめ）
  const { readFileSync } = require("node:fs") as typeof import("node:fs");
  const src = readFileSync("scripts/audit-night-results.ts", "utf8");
  assert.match(src, /ownerStandardIndex\(/); assert.match(src, /ownerOf: \(id: string\) => OWNER_IX!\.of\(id\)/); assert.match(src, /writer-labels\.json/); assert.match(src, /2cea51db/);
  assert.match(readFileSync("scripts/lib/night-results.ts", "utf8"), /2cea51db/);
  console.log("night-results owner standard (#1640・2cea51db): PASS");
}
