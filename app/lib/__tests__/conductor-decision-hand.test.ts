// app/lib/__tests__/conductor-decision-hand.test.ts — 統括の判断書 v1 の手の一致（#1720 ③・純関数・LLM 0・DB 0）
// 実行: npx tsx app/lib/__tests__/conductor-decision-hand.test.ts
// 2026-12-25 作業員W2: 実際の手は見張りと同じ物差し（firstMoveOf）・見張りの欄が無い番も控えの列から同じ答え・候補／選んだ手／順位／出所の数え・
//   書き手で分ける・数えない番の分け・行の形（本文と会話 id を入れない）を構造で止める。わざと壊した入力（版違い・試し・種類なし・壊れた欄）も止める
import assert from "node:assert/strict";
import { actualFirstMoveOf, decisionHandOf, handAggregate, handDailyRows, HAND_METRIC_CANDS, HAND_METRIC_PICK, HAND_SCOPES, HAND_FROM_DAY, type HandTurn } from "../conductor-decision-hand";
import { firstMoveOf } from "../watch-first-move";
import { CONDUCTOR_DECISION_VERSION, HAND_METRIC_CANDS as HC2, HAND_METRIC_PICK as HP2 } from "../conductor-decision";

let pass = 0, fail = 0;
function t(name: string, fn: () => void) { try { fn(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}: ${e instanceof Error ? e.message.slice(0, 300) : String(e)}`); } }
const v = CONDUCTOR_DECISION_VERSION;
const W = (o: Partial<Parameters<typeof actualFirstMoveOf>[0]>) => ({ verdict: "same", writer: "takeuchi", fm: null, t0: null, staff_aix: null, brain_action: null, ...o });

console.log("■ 実際の手（スタッフの最初の一手）");
t("見張りの欄 first_move があればそれ（文→返信・AIX→鍵・AIX の文だけ→種類なし・何もしない→null）", () => {
  assert.deepEqual(actualFirstMoveOf(W({ fm: { v: "fm1", kind: "text", aix_type: null } })), { m: "reply", src: "stored" });
  assert.deepEqual(actualFirstMoveOf(W({ fm: { v: "fm1", kind: "aix", aix_type: "estimate_sheet" } })), { m: "aix:estimate_sheet", src: "stored" });
  assert.deepEqual(actualFirstMoveOf(W({ fm: { v: "fm1", kind: "aix", aix_type: null } })), { m: "aix:?", src: "stored" });
  assert.deepEqual(actualFirstMoveOf(W({ fm: { v: "fm1", kind: "none" } })), { m: null, src: "stored" });
});
t("欄が無い・壊れた欄は控えの列から作る（約束の文が先・AIX が60秒以内なら AIX・押しただけ・何も無い）", () => {
  assert.deepEqual(actualFirstMoveOf(W({ t0: "2026-12-25T01:00:00Z", staff_aix: [{ at: "2026-12-25T02:00:00Z", aix_type: "property_check_result" }] })), { m: "reply", src: "computed" });
  assert.equal(actualFirstMoveOf(W({ t0: "2026-12-25T01:00:00Z", staff_aix: [{ at: "2026-12-25T01:00:40Z", aix_type: "estimate_sheet" }] })).m, "aix:estimate_sheet");
  assert.equal(actualFirstMoveOf(W({ staff_aix: [{ at: "2026-12-25T01:00:00Z", aix_type: "viewing_invite" }] })).m, "aix:viewing_invite");
  assert.deepEqual(actualFirstMoveOf(W({})), { m: null, src: "computed" });
  assert.equal(actualFirstMoveOf(W({ fm: { kind: "text" } })).src, "computed", "版の無い欄は使わない");
  assert.equal(actualFirstMoveOf(W({ fm: "壊れた", staff_aix: "壊れた", t0: "日付でない" })).m, null);
  assert.equal(actualFirstMoveOf(W({ staff_aix: [{ at: "x", aix_type: "estimate_sheet" }, { aix_type: "viewing_invite" }, null] })).m, null, "時刻の無い押下は読まない");
});
t("控えの列からの答えは見張りの firstMoveOf と同じ（同じ物差し・押下が複数・ピッカーつきの鍵は / の前）", () => {
  const cases: Array<{ t0: string | null; aix: Array<{ at: string; aix_type: string }> }> = [
    { t0: "2026-12-25T01:00:00Z", aix: [] },
    { t0: null, aix: [{ at: "2026-12-25T03:00:00Z", aix_type: "meeting_place" }, { at: "2026-12-25T02:00:00Z", aix_type: "viewing_invite" }] },
    { t0: "2026-12-25T02:00:30Z", aix: [{ at: "2026-12-25T02:00:00Z", aix_type: "property_send" }] },
    { t0: "2026-12-25T02:00:00Z", aix: [{ at: "2026-12-25T02:01:30Z", aix_type: "property_send" }] },
  ];
  for (const c of cases) {
    const f = firstMoveOf({ texts: c.t0 ? [{ at: c.t0, text: "", burst: false }] : [], presses: c.aix.map((p) => ({ ...p, check_pattern: null, burst: false })) }, null);
    const want = f.kind === "text" ? "reply" : f.kind === "aix" ? `aix:${f.aix_type}` : null;
    assert.equal(actualFirstMoveOf(W({ t0: c.t0, staff_aix: c.aix })).m, want, JSON.stringify(c));
  }
  assert.equal(actualFirstMoveOf(W({ fm: { v: "fm1", kind: "aix", aix_type: "property_check_result/空室" } })).m, "aix:property_check_result");
});

console.log("■ 1番の手の一致");
const cdv = (o: Record<string, unknown> = {}) => ({ v, p: "reply", r: 1, c: ["reply", "aix:property_check_result", "aix:estimate_sheet"], sg: { d: "property_check_result", m: "", f: "estimate_sheet", p: "estimate_sheet+viewing_invite" }, ...o });
t("候補に入る・選んだ手・順位・道・出所（AIX の統括・地図〔空は返信〕・気持ちの表・優先〔+ でつなぐ〕）", () => {
  const a = decisionHandOf(cdv(), "reply")!;
  assert.deepEqual(a, { inCands: true, pick: true, path: true, famIn: true, rank: 1, src: { desk: false, map: true, feel: false, pri: false } });
  const b = decisionHandOf(cdv(), "aix:estimate_sheet")!;
  assert.equal(b.inCands, true); assert.equal(b.pick, false); assert.equal(b.rank, 3); assert.equal(b.path, false);
  assert.deepEqual(b.src, { desk: false, map: false, feel: true, pri: true });
  const c = decisionHandOf(cdv({ sg: { m: "viewing_invite+meeting_place" } }), "aix:meeting_place")!;
  assert.equal(c.inCands, false); assert.equal(c.rank, null); assert.deepEqual(c.src, { map: true });
});
t("系統（物件の束の名の違い）は参考の famIn だけ・候補に入るは鍵の一致", () => {
  const a = decisionHandOf(cdv({ p: "aix:property_send", c: ["aix:property_send", "reply"] }), "aix:property_recommendation")!;
  assert.equal(a.inCands, false); assert.equal(a.famIn, true); assert.equal(a.path, true); assert.equal(a.pick, false);
});
t("数えない: 試しの番（t=1）・版の違う形・選んだ手が無い・実際の手が無い／種類なし・壊れた候補でも投げない", () => {
  assert.equal(decisionHandOf(cdv({ t: 1 }), "reply"), null);
  assert.equal(decisionHandOf(cdv({ v: "v0" }), "reply"), null);
  assert.equal(decisionHandOf(cdv({ p: null }), "reply"), null);
  assert.equal(decisionHandOf(cdv(), null), null);
  assert.equal(decisionHandOf(cdv(), "aix:?"), null);
  assert.equal(decisionHandOf(null, "reply"), null);
  const x = decisionHandOf(cdv({ c: "壊れた", sg: "壊れた" }), "reply")!;
  assert.equal(x.inCands, false); assert.deepEqual(x.src, {});
});

console.log("■ 日の数え（書き手で分ける）");
const turns: HandTurn[] = [
  { writer: "takeuchi", actual: { m: "reply", src: "stored" }, cdv: cdv() },                                   // 候補1・選んだ手
  { writer: "takeuchi", actual: { m: "aix:estimate_sheet", src: "computed" }, cdv: cdv() },                    // 候補3・選ばない
  { writer: "employee", actual: { m: "aix:meeting_place", src: "stored" }, cdv: cdv() },                       // 候補の外
  { writer: "employee", actual: { m: "reply", src: "stored" }, cdv: { ...cdv(), t: 1 } },                      // 試し→判断書なし
  { writer: null, actual: { m: null, src: "computed" }, cdv: cdv() },                                           // 手なし
  { writer: null, actual: { m: "aix:?", src: "stored" }, cdv: cdv() },                                          // 種類なし
  { writer: "employee", actual: { m: "reply", src: "stored" }, cdv: null },                                    // 判断書なし
];
t("全体・竹内さん・従業員の数と割合（四捨五入 0.1）・順位・出所・数えない番・手の元", () => {
  const g = handAggregate(turns);
  assert.equal(g.all.n, 3);
  assert.equal(g.all.cands, 66.7); assert.equal(g.all.pick, 33.3); assert.equal(g.all.notPicked, 33.3); assert.equal(g.all.path, 33.3);
  assert.deepEqual(g.all.rank, { "1": 1, "2": 0, "3": 1, "4": 0, out: 1 });
  assert.deepEqual(g.all.skip, { no_cdv: 2, no_move: 1, untyped: 1 });
  assert.deepEqual(g.all.fm, { stored: 2, computed: 1 });
  assert.deepEqual(g.all.src.desk, { n: 3, hit: 0, rate: 0 });
  assert.deepEqual(g.all.src.feel, { n: 3, hit: 1, rate: 33.3 });
  assert.equal(g.takeuchi.n, 2); assert.equal(g.takeuchi.cands, 100); assert.equal(g.takeuchi.pick, 50);
  assert.equal(g.employee.n, 1); assert.equal(g.employee.cands, 0); assert.deepEqual(g.employee.skip, { no_cdv: 2, no_move: 0, untyped: 0 });
  const z = handAggregate([]);
  assert.equal(z.all.n, 0); assert.equal(z.all.cands, null); assert.equal(z.takeuchi.pick, null);
});
t("行の形: 1日 × 3つの scope × 2本・名前は判断書の側と同じ・detail は数だけ（会話 id・本文・判断の id を入れない）", () => {
  assert.equal(HAND_METRIC_CANDS, HC2); assert.equal(HAND_METRIC_PICK, HP2);
  const rows = handDailyRows("2026-12-25", handAggregate(turns));
  assert.equal(rows.length, HAND_SCOPES.length * 2);
  for (const s of HAND_SCOPES) {
    assert.ok(rows.some((r) => r.scope === s && r.metric === HAND_METRIC_CANDS));
    assert.ok(rows.some((r) => r.scope === s && r.metric === HAND_METRIC_PICK));
  }
  const tk = rows.find((r) => r.scope === "takeuchi" && r.metric === HAND_METRIC_CANDS)!;
  assert.equal(tk.value, 100); assert.equal(tk.n, 2); assert.equal(tk.source, "line-watch-eval");
  const json = JSON.stringify(rows);
  assert.ok(!/[0-9a-f]{8}-[0-9a-f]{4}-/.test(json), "id の形が無い");
  for (const r of rows) for (const k of Object.keys(r.detail)) assert.ok(["v", "fam", "not_picked", "rank", "src", "skip", "fm", "path"].includes(k), k);
  assert.ok(HAND_FROM_DAY === "2026-12-25");
});

(async () => {
  // 見張りの1行（#1601 ④）: 毎日の数が止まったら「作ったのに回っていない」（scripts/check-stale.ts）が持ち主つきで台帳に出す
  try {
    const { expectedMetrics } = await import("../../../scripts/check-stale");
    const e = expectedMetrics().find((x) => x.metric === HAND_METRIC_CANDS);
    assert.ok(e && e.owner === "作業員W2", "check-stale が手の一致の行を見ていない");
    pass++; console.log("  ✓ 見張りの1行: check-stale の毎日の数に conductor_decision:hand_cands（持ち主 作業員W2）");
  } catch (err) { fail++; console.log(`  ✗ 見張りの1行: ${err instanceof Error ? err.message.slice(0, 200) : String(err)}`); }
  console.log(`\nconductor-decision-hand: ${pass} pass / ${fail} fail`);
  if (fail) process.exit(1);
})();
