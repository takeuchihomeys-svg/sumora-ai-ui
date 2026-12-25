// scripts/lib/__tests__/backdata-check.test.ts — バックデータの毎朝の点検（#1764 ②・LLM 0・DB 0）
import assert from "node:assert/strict";
import { BACKDATA_CHECK_COLS, backdataCheckOf, backdataQualityRows, type CheckRow } from "../backdata-check";
import { backdataFlowVerdict, backdataRedOf } from "../backdata-red";
import { BACKDATA_VERSION } from "../turn-backdata";
import { GRASP_DICT_VERSION } from "../../../app/lib/grasp-dictionary";

let pass = 0, fail = 0;
const t = (name: string, f: () => void) => { try { f(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}: ${(e as Error).message}`); } };
const H = 3_600_000, D = 86_400_000;
const T0 = Date.parse("2026-11-01T03:00:00.000Z");
const iso = (ms: number) => new Date(ms).toISOString();
const SRC = `${BACKDATA_VERSION}|pin:mtest-20261226|sub:v1`;
const conv = "abcd1234-0000-0000-0000-000000000001";
const row = (o: Partial<CheckRow> & { source_key: string; turn_at: string }): CheckRow => ({ conversation_id: conv, backdata_at: iso(T0 + 10 * D), backdata_src: SRC, outcome_stage: "open", route_node: "proposing", ...o });

t("埋まり: 竹内さんの番のうち表にある番（行の時刻の後の最初の番）・無い番を前・後・間に分ける", () => {
  const rows = [row({ source_key: "msg:1", turn_at: iso(T0) }), row({ source_key: "msg:2", turn_at: iso(T0 + 2 * D) })];
  const owner = [
    { conv: "abcd1234", at: iso(T0 - 5 * D) }, // 表の最初より前
    { conv: "abcd1234", at: iso(T0 + 10 * 60_000) }, // msg:1 の番
    { conv: "abcd1234", at: iso(T0 + D) }, // 間（表に無い）
    { conv: "abcd1234", at: iso(T0 + 2 * D + 5 * 60_000) }, // msg:2 の番
    { conv: "abcd1234", at: iso(T0 + 9 * D) }, // 表の最後より後
  ];
  const c = backdataCheckOf({ rows, ownerTurns: owner, deals: new Map(), nowMs: T0 + 11 * D });
  assert.deepEqual(c.coverage && { owner: c.coverage.owner, inTable: c.coverage.inTable, before: c.coverage.before, after: c.coverage.after, inside: c.coverage.inside }, { owner: 5, inTable: 2, before: 1, after: 1, inside: 1 });
  assert.equal(c.freshDays, 1);
  assert.equal(c.tableLagDays, 9);
  const none = backdataCheckOf({ rows, ownerTurns: null, deals: new Map(), nowMs: T0 });
  assert.equal(none.coverage, null, "記録の表が無い日は分母を書かない");
});
t("列ごとの埋まりと古い版（版の頭が違う行）", () => {
  const rows = [row({ source_key: "msg:1", turn_at: iso(T0), route_node: null, staff_at_hand: [] }), row({ source_key: "msg:2", turn_at: iso(T0), backdata_src: "old@0", aims: ["内覧"] }), row({ source_key: "msg:3", turn_at: iso(T0), backdata_at: null, backdata_src: null })];
  const c = backdataCheckOf({ rows, ownerTurns: null, deals: new Map(), nowMs: T0 });
  assert.equal(c.filled, 2);
  assert.equal(c.oldVersion, 1);
  assert.equal(c.fill.route_node, 2);
  assert.equal(c.fill.staff_at_hand, 1);
  assert.equal(c.fill.aims, 1);
  assert.ok(BACKDATA_CHECK_COLS.includes("grasp"));
});
t("食い違い: 結末が今の台帳と違う・駅が申込の前なのに申込済み・駅が内覧の後なのに内覧なし・段が申込以降なのに駅が申込の前", () => {
  const deals = new Map([[conv, [{ episode_no: 1, started_at: iso(T0 - 30 * D), applied_at: iso(T0 - 3 * D), won_at: iso(T0 + 5 * D) }]]]);
  const rows = [
    row({ source_key: "msg:1", turn_at: iso(T0), outcome_stage: "applied", route_node: "proposing" }), // 今の台帳では won＝結末の食い違い・申込済みなのに申込の前の駅
    row({ source_key: "msg:2", turn_at: iso(T0), outcome_stage: "won", route_node: "viewed" }), // 内覧の記録なし
    row({ source_key: "msg:3", turn_at: iso(T0), outcome_stage: "won", route_node: "hearing", stage: "applying" }),
  ];
  const c = backdataCheckOf({ rows, ownerTurns: null, deals, nowMs: T0 + 60 * D });
  assert.equal(c.mismatch.checked, 3);
  assert.equal(c.mismatch.outcomeDrift, 1);
  assert.equal(c.mismatch.afterApply, 3, "内覧の後（viewed）も申込の前の駅");
  assert.equal(c.mismatch.viewedNoViewing, 1);
  assert.equal(c.mismatch.stageAfterApply, 1);
  const noLedger = backdataCheckOf({ rows, ownerTurns: null, deals: new Map(), nowMs: T0 + 60 * D });
  assert.equal(noLedger.mismatch.checked, 0, "台帳の無い会話は結末と駅の食い違いを数えない");
  assert.equal(noLedger.mismatch.stageAfterApply, 1, "段の食い違いは台帳が無くても数える");
});
t("止まりと開いているの入れ替わりは食い違いに数えない（返事の窓の時刻の差）", () => {
  const deals = new Map([[conv, [{ episode_no: 1, started_at: iso(T0 - 30 * D) }]]]);
  const c = backdataCheckOf({ rows: [row({ source_key: "msg:1", turn_at: iso(T0), outcome_stage: "stalled", next_at: iso(T0 + H) })], ownerTurns: null, deals, nowMs: T0 + 60 * D });
  assert.equal(c.mismatch.outcomeDrift, 0);
});
t("quality_daily の行: backdata:* の名前・割合は 0〜100・数は数・分母 n", () => {
  const rows = [row({ source_key: "msg:1", turn_at: iso(T0) }), row({ source_key: "msg:2", turn_at: iso(T0), backdata_at: null })];
  const q = backdataQualityRows(backdataCheckOf({ rows, ownerTurns: [{ conv: "abcd1234", at: iso(T0 + 60_000) }, { conv: "abcd1234", at: iso(T0 + 3 * D) }], deals: new Map(), nowMs: T0 + D }), "2026-12-26");
  const g = (k: string) => q.find((r) => r.metric === k);
  assert.equal(g("backdata:rows")?.value, 2);
  assert.equal(g("backdata:filled")?.value, 50);
  assert.equal(g("backdata:coverage")?.value, 50);
  assert.equal(g("backdata:missing_turns")?.value, 1);
  assert.equal(g("backdata:fill:route_node")?.value, 100);
  assert.ok(q.every((r) => r.metric.startsWith("backdata:") && r.scope === "all" && r.source === "audit-backdata-daily" && r.day === "2026-12-26"));
  assert.ok(q.some((r) => r.metric === "backdata:fill:grasp"));
});
t("quality_daily の行は名前が1つずつ（同じ名前が2行だと upsert が落ちる）・把握は digest が入り始めた後の番だけが分母", () => {
  const rows = [
    row({ source_key: "msg:1", turn_at: "2026-09-01T00:00:00.000Z" }), // digest の前＝分母に入れない
    row({ source_key: "msg:2", turn_at: iso(T0), grasp: { v: GRASP_DICT_VERSION, f: {} } }),
    row({ source_key: "msg:3", turn_at: iso(T0), grasp: { v: "grasp-dict@0", f: {} } }),
    row({ source_key: "msg:4", turn_at: iso(T0), grasp: null }),
  ];
  const c = backdataCheckOf({ rows, ownerTurns: [{ conv: "abcd1234", at: iso(T0 + 60_000) }], deals: new Map(), nowMs: T0 + D });
  assert.deepEqual(c.grasp, { eligible: 3, filled: 2, current: 1 });
  const q = backdataQualityRows(c, "2026-12-26");
  const names = q.map((r) => r.metric);
  assert.equal(new Set(names).size, names.length, `重なった名前: ${names.filter((n, i) => names.indexOf(n) !== i).join(",")}`);
  const g = q.find((r) => r.metric === "backdata:grasp:since_digest");
  assert.equal(g?.value, 66.7);
  assert.equal(g?.n, 3);
  assert.equal(new Set(BACKDATA_CHECK_COLS).size, BACKDATA_CHECK_COLS.length, "点検の列が重なっていない");
});
t("赤: 行が無い・点検が止まった・埋まり 95% より下・埋まりが 5点下がった・表の後の番がある・結末の食い違いが 5% より多い", () => {
  assert.equal(backdataRedOf([], [], "2026-12-26").red, true);
  const ok = [{ day: "2026-12-26", metric: "backdata:filled", value: 100, n: 1226 }, { day: "2026-12-26", metric: "backdata:coverage", value: 56, n: 2179 }, { day: "2026-12-26", metric: "backdata:missing_turns", value: 959, n: 2179, detail: { after: 0 } }, { day: "2026-12-26", metric: "backdata:mismatch:outcome_drift", value: 3, n: 1226 }];
  assert.deepEqual(backdataRedOf(ok, [{ day: "2026-12-25", metric: "backdata:coverage", value: 57 }], "2026-12-26"), { red: false, reasons: [] });
  assert.equal(backdataRedOf(ok, [], "2026-12-29").red, true, "3日前の行＝止まった");
  assert.equal(backdataRedOf([{ ...ok[0], value: 90 }, ...ok.slice(1)], [], "2026-12-26").red, true);
  assert.equal(backdataRedOf(ok, [{ day: "2026-12-20", metric: "backdata:coverage", value: 62 }], "2026-12-26").red, true);
  assert.equal(backdataRedOf([...ok.slice(0, 2), { ...ok[2], detail: { after: 12 } }, ok[3]], [], "2026-12-26").red, true);
  assert.equal(backdataRedOf([...ok.slice(0, 3), { ...ok[3], value: 100 }], [], "2026-12-26").red, true);
});
t("流れの点検の1行: 集めていない・読めないは？・赤は理由を並べる・緑は数の1行", () => {
  assert.equal(backdataFlowVerdict(undefined).state, "unknown");
  assert.equal(backdataFlowVerdict(null).state, "unknown");
  const latest = [{ day: "2026-12-26", metric: "backdata:rows", value: 1226, n: 1226 }, { day: "2026-12-26", metric: "backdata:filled", value: 100, n: 1226 }, { day: "2026-12-26", metric: "backdata:coverage", value: 56, n: 2179 }];
  const ok = backdataFlowVerdict({ today: "2026-12-26", latest, prev: [] });
  assert.equal(ok.state, "ok");
  assert.ok(ok.why.includes("1226") && ok.why.includes("56%"), ok.why);
  const bad = backdataFlowVerdict({ today: "2026-12-26", latest: [{ ...latest[1], value: 80 }], prev: [] });
  assert.equal(bad.state, "bad");
  assert.ok(bad.why.includes("95%"), bad.why);
  assert.equal(backdataFlowVerdict({ today: "2026-12-26", latest: [], prev: [] }).state, "bad", "行が無い＝点検が回っていない");
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
