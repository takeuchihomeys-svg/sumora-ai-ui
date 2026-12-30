// scripts/lib/__tests__/backdata-check.test.ts — バックデータの毎朝の点検（#1764 ②・LLM 0・DB 0）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { BACKDATA_CHECK_COLS, backdataCheckOf, backdataQualityRows, meterCheckOf, pickerCheckOf, planCheckOf, nowButtonQualityRows, NOW_BUTTON_STALE_DAYS, flowCheckOf, flowKindOf, FLOW_REASONS, SURE_WRITER_SOURCES, flowPathsOf, MAP_PLACES, FINE_PLACES, PATH_ROUND_MARK, type CheckRow, type FlowPaths, type OwnerTurn } from "../backdata-check";
import { DEVICE_WRITER_SOURCES } from "../guide-measure";
import { TURN_BACKPLAN_VERSION } from "../turn-backplan";
import { backdataFlowVerdict, backdataRedOf, BACKDATA_STALE_DAYS } from "../backdata-red";
import { BACKDATA_VERSION, type BdDeal } from "../turn-backdata";
import { ROUTE_BRANCHES, ROUTE_NODES } from "../../../app/lib/apply-route-map";
import { SUBSTATES, SUBSTATE_ALSO_AT } from "../../../app/lib/apply-route-substate";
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
// 2026-12-28 作業員W2（#1966・統括役「送信の時刻±2分で結ぶ」「7日の窓を広げる形にはしないでください」）
t("埋まり・流れ（#1966）: 7日の内に番が無い遅い返事の行は送信の時刻（outcome.at）±2分の番に結ぶ・送信の時刻が無い行・3分離れた番には結ばない", () => {
  const owner = [{ conv: "abcd1234", at: iso(T0 + 9 * D) }]; // お客様の通から9日後の返事の番
  const late = [row({ source_key: "msg:1", turn_at: iso(T0), outcome: { at: iso(T0 + 9 * D) } })];
  const cov = (rows: CheckRow[]) => backdataCheckOf({ rows, ownerTurns: owner, deals: new Map(), nowMs: T0 + 11 * D }).coverage?.inTable;
  assert.equal(cov(late), 1, "送信の時刻の番は表にある");
  assert.equal(cov([row({ source_key: "msg:1", turn_at: iso(T0) })]), 0, "送信の時刻が無ければ7日の外の番には結ばない（窓は広げない）");
  assert.equal(cov([row({ source_key: "msg:1", turn_at: iso(T0), outcome: { at: iso(T0 + 9 * D - 3 * 60_000) } })]), 0, "送信から3分離れた番には結ばない");
  const fOwner: OwnerTurn[] = [{ conv: "abcd1234", at: iso(T0 + 9 * D), scope: "in", joined: "first", writerSrc: "device", end: "止まった" }];
  const f = flowCheckOf(late, fOwner);
  assert.ok(f); assert.deepEqual([f.inScope, f.inTable], [1, 1], "流れの数えも同じ結び方");
  const f0 = flowCheckOf([row({ source_key: "msg:1", turn_at: iso(T0) })], fOwner);
  assert.ok(f0); assert.deepEqual([f0.inScope, f0.inTable], [1, 0]);
});
// 2026-12-28 作業員W2（#1996・統括役 12/28 9時台「残っている本当の穴（結びの正本が2つあり、12/25 の写しで点検と fill が 11行食い違う）を直す」）
t("埋まり・流れ（#1996）: 送信の時刻がある行は送信 ±2分の番だけ＝記録にその行の番が無ければ、お客様の通の後の別の番を表にあると数えない（埋める台本の守りと同じ）", () => {
  // 記録に msg:1 の送信（T0+H）の番が無く、5時間後の別の番だけがある（12/25 の写しの 11行の型）
  const owner = [{ conv: "abcd1234", at: iso(T0 + 5 * H) }];
  const far = [row({ source_key: "msg:1", turn_at: iso(T0), outcome: { at: iso(T0 + H) } })];
  const cov = (rows: CheckRow[]) => backdataCheckOf({ rows, ownerTurns: owner, deals: new Map(), nowMs: T0 + 11 * D }).coverage?.inTable;
  assert.equal(cov(far), 0, "送信から離れた別の番は表にあると数えない");
  assert.equal(cov([row({ source_key: "msg:1", turn_at: iso(T0) })]), 1, "送信の時刻が無い行だけ、今まで通りお客様の通の後の最初の番（7日の内）");
  assert.equal(cov([row({ source_key: "msg:1", turn_at: iso(T0), outcome: { at: iso(T0 + 5 * H + 2 * 60_000) } })]), 1, "送信 ±2分の番は表にある");
  const fOwner: OwnerTurn[] = [{ conv: "abcd1234", at: iso(T0 + 5 * H), scope: "in", joined: "first", writerSrc: "device", end: "止まった" }];
  const f = flowCheckOf(far, fOwner);
  assert.ok(f); assert.deepEqual([f.inScope, f.inTable], [1, 0], "流れの数えも同じ結び方");
  const f1 = flowCheckOf([row({ source_key: "msg:1", turn_at: iso(T0), outcome: { at: iso(T0 + 5 * H) } })], fOwner);
  assert.ok(f1); assert.deepEqual([f1.inScope, f1.inTable], [1, 1]);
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
// 2026-12-31 作業員W2（#1961・統括役 12/31「表の新しい番のうちバックデータが空の番の数は、この直しの線（毎朝 0）…新しい物差しの族は作らず、backdata:* の行か detail に足す形」）
t("#1961: 埋まりの行（backdata:filled）の detail に空の行の数＝表の本線の行のうち backdata_at が無い行（埋めた行と足すと分母）・全部埋まれば 0・新しい名前の行は作らない", () => {
  const rows = [row({ source_key: "msg:1", turn_at: iso(T0) }), row({ source_key: "msg:2", turn_at: iso(T0), backdata_at: null }), row({ source_key: "msg:3", turn_at: iso(T0 + H), backdata_at: null, backdata_src: null })];
  const q = backdataQualityRows(backdataCheckOf({ rows, ownerTurns: null, deals: new Map(), nowMs: T0 + D }), "2026-12-31");
  const f = q.find((r) => r.metric === "backdata:filled");
  assert.equal(f?.detail.empty, 2);
  assert.equal(f?.detail.filled, 1);
  assert.equal(Number(f?.detail.empty) + Number(f?.detail.filled), f?.n);
  const one = backdataQualityRows(backdataCheckOf({ rows: [row({ source_key: "msg:1", turn_at: iso(T0) })], ownerTurns: null, deals: new Map(), nowMs: T0 + D }), "2026-12-31");
  assert.equal(one.find((r) => r.metric === "backdata:filled")?.detail.empty, 0);
  assert.ok(!q.some((r) => /empty/.test(r.metric)), "空の行の数は detail だけ（backdata:* に新しい名前を足さない）");
  assert.deepEqual(q.map((r) => r.metric), one.map((r) => r.metric), "行の名前の並びは空の行があっても同じ");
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
  // 2026-12-28 作業員W2（#1960・統括役 12/28「線を1日に」）: 境＝1日前は緑・2日前は赤（前は 2日前まで緑＝12/27・12/28 の朝が 12/26 の数で緑だった）
  assert.equal(BACKDATA_STALE_DAYS, 1);
  assert.deepEqual(backdataRedOf(ok, [], "2026-12-27"), { red: false, reasons: [] }, "1日前（朝の鎖の前の 0〜4時の点検）は止まりにしない");
  const lag2 = backdataRedOf(ok, [], "2026-12-28");
  assert.equal(lag2.red, true, "2日前＝止まった（12/28 の朝の形）");
  assert.deepEqual(lag2.reasons, ["backdata:* の最後の日が 2026-12-26（2日前・点検が止まった）"]);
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
  // 2026-12-28 作業員W2（#1960）: 流れの点検の1行も同じ境（1日前は緑・2日前は赤）
  assert.equal(backdataFlowVerdict({ today: "2026-12-27", latest, prev: [] }).state, "ok");
  const st = backdataFlowVerdict({ today: "2026-12-28", latest, prev: [] });
  assert.equal(st.state, "bad");
  assert.ok(st.why.includes("点検が止まった"), st.why);
});
t("AIX の番のピッカー（#1736）: 分母は AIX の番から 9/27 より前とボタンの分からない番を除く・つながらない＝列が空・row_missing・type_mismatch・返信の番は数えない", () => {
  const k = (status: string, key: string | null = null) => ({ key, status });
  const rows = [
    { act_kind: "aix", aix_pickers: k("recorded", "estimate/高め") },
    { act_kind: "both", aix_pickers: k("no_picker", "viewing_schedule") },
    { act_kind: "both", aix_pickers: k("unknown_value", "estimate/(一覧に無い値)") },
    { act_kind: "aix", aix_pickers: k("empty") },
    { act_kind: "aix", aix_pickers: null },
    { act_kind: "both", aix_pickers: k("row_missing") },
    { act_kind: "aix", aix_pickers: k("type_mismatch") },
    { act_kind: "aix", aix_pickers: k("none_before") },
    { act_kind: "both", aix_pickers: k("no_row") },
    { act_kind: "reply", aix_pickers: null },
    { act_kind: null, aix_pickers: null },
  ];
  assert.deepEqual(pickerCheckOf(rows), { aixTurns: 9, base: 7, keyed: 3, empty: 1, unjoined: 3, noneBefore: 1, noRow: 1, unknown: 1 });
  assert.deepEqual(pickerCheckOf([]), { aixTurns: 0, base: 0, keyed: 0, empty: 0, unjoined: 0, noneBefore: 0, noRow: 0, unknown: 0 });
  const q = backdataQualityRows(backdataCheckOf({ rows: rows.map((r, i) => row({ source_key: `msg:${i}`, turn_at: iso(T0), ...r })), ownerTurns: null, deals: new Map(), nowMs: T0 + D }), "2026-12-26");
  const g = q.find((r) => r.metric === "backdata:aix_pickers:keyed");
  assert.equal(g?.value, 42.9);
  assert.equal(g?.n, 7);
  assert.deepEqual(g && { unjoined: g.detail.unjoined, empty: g.detail.empty, aix: g.detail.aix_turns }, { unjoined: 3, empty: 1, aix: 9 });
  const names = q.map((r) => r.metric);
  assert.equal(new Set(names).size, names.length, "名前が1つずつ");
  // 写しの表の近い数（12/26 03時の本番: 分母 391・鍵 372・空 13・つながらない 6）は緑・鎖が止まって新しい番 30 がつながらない日は赤
  const base = [{ day: "2026-12-26", metric: "backdata:filled", value: 100, n: 1226 }];
  const live = { day: "2026-12-26", metric: "backdata:aix_pickers:keyed", value: 95.1, n: 391, detail: { unjoined: 6 } };
  assert.deepEqual(backdataRedOf([...base, live], [{ day: "2026-12-25", metric: "backdata:aix_pickers:keyed", value: 95.1 }], "2026-12-26"), { red: false, reasons: [] });
  const stale = backdataRedOf([...base, { ...live, value: 88.3, n: 421, detail: { unjoined: 36 } }], [], "2026-12-26");
  assert.equal(stale.red, true);
  assert.ok(stale.reasons.some((x) => x.includes("つながらない番 36/421")), stale.reasons.join("／"));
  const drop = backdataRedOf([...base, { ...live, value: 89.9 }], [{ day: "2026-12-24", metric: "backdata:aix_pickers:keyed", value: 95.1 }], "2026-12-26");
  assert.equal(drop.red, true, "鍵の割合が前の7日の高い時から 5点以上下がった");
  assert.ok(drop.reasons.some((x) => x.includes("89.9%") && x.includes("95.1%")), drop.reasons.join("／"));
  assert.equal(backdataRedOf([...base, { ...live, value: 0, n: 0, detail: { unjoined: 0 } }], [{ day: "2026-12-25", metric: "backdata:aix_pickers:keyed", value: 95.1 }], "2026-12-26").red, false, "AIX の番が無い日（分母 0）は赤にしない");
  const green = backdataFlowVerdict({ today: "2026-12-26", latest: [...base, live], prev: [] });
  assert.equal(green.state, "ok");
  assert.ok(green.why.includes("AIX の番のピッカー 95.1%"), green.why);
});

t("逆算の計画（#745）: 分母は今の版で駅が申込の手前の本線・分かれ道でない・申込以降でない行／計画のある行と札を数える・当たりは版を問わず全部の行", () => {
  const plan = (outlook: string) => ({ node: "proposing", plan: { v: TURN_BACKPLAN_VERSION, path: "内覧あり", ahead: ["estimate", "viewing_arrange", "viewing_scheduled"], outlook }, later: [{ n: "estimate", d: 1, br: 0 }, { n: "viewing_arrange", d: 2, br: 0 }] });
  const rows = [
    row({ source_key: "msg:1", turn_at: iso(T0), direction_detail: plan("余裕") }),
    row({ source_key: "msg:2", turn_at: iso(T0), direction_detail: plan("期限なし") }),
    row({ source_key: "msg:3", turn_at: iso(T0), direction_detail: { node: "proposing", plan: null, later: [] } }), // 今の版で計画なし＝埋まっていない
    row({ source_key: "msg:4", turn_at: iso(T0), route_branch: "postpone_cancel", direction_detail: { node: "proposing", plan: null } }), // 分かれ道＝分母の外
    row({ source_key: "msg:5", turn_at: iso(T0), route_node: "apply_prep", direction_detail: { node: "apply_prep", plan: null } }), // 申込準備＝分母の外
    row({ source_key: "msg:6", turn_at: iso(T0), route_node: null, direction: "申込以降", direction_detail: { node: null } }), // 駅なし＝分母の外
    row({ source_key: "msg:7", turn_at: iso(T0), direction: "申込以降", direction_detail: { node: "proposing", plan: null } }), // 駅が残る申込以降＝分母の外
    row({ source_key: "msg:8", turn_at: iso(T0), backdata_src: "turn-backdata@4|pin:mtest|sub:v1", direction_detail: plan("急ぐ") }), // 古い版＝分母の外・当たりには入る
    row({ source_key: "msg:9", turn_at: iso(T0), backdata_src: `${BACKDATA_VERSION}0|pin:mtest`, direction_detail: plan("急ぐ") }), // 版の頭だけ似た別の版＝分母の外
  ];
  const c = backdataCheckOf({ rows, ownerTurns: null, deals: new Map(), nowMs: T0 + D });
  assert.equal(c.plan.eligible, 3);
  assert.equal(c.plan.filled, 2);
  assert.deepEqual(c.plan.outlook, { 余裕: 1, 期限なし: 1 });
  assert.equal(c.plan.hits.rows, 4, "当たりは計画と later のある行の全部（版を問わない）");
  assert.deepEqual(c.plan.hits.all, { n1: 4, h1: 4, n2: 4, h2: 4, in3: 4 });
  assert.deepEqual(planCheckOf([]), { eligible: 0, filled: 0, outlook: {}, hits: { rows: 0, all: { n1: 0, h1: 0, n2: 0, h2: 0, in3: 0 }, byPath: {}, byNode: {} } });
  const q = backdataQualityRows(c, "2026-12-26");
  const f = q.find((r) => r.metric === "backdata:plan:filled");
  assert.deepEqual(f && { v: f.value, n: f.n, ver: f.detail.version, filled: f.detail.filled }, { v: 66.7, n: 3, ver: TURN_BACKPLAN_VERSION, filled: 2 });
  const h2 = q.find((r) => r.metric === "backdata:plan:hit2");
  assert.deepEqual(h2 && { v: h2.value, n: h2.n, hit1: h2.detail.hit1, in3: h2.detail.in3 }, { v: 100, n: 4, hit1: 100, in3: 100 });
  const names = q.map((r) => r.metric);
  assert.equal(new Set(names).size, names.length, "名前が1つずつ");
  // 2手先の分母が 0 の日は当たりの行を書かない（0% と読ませない）
  const q0 = backdataQualityRows(backdataCheckOf({ rows: [row({ source_key: "msg:1", turn_at: iso(T0) })], ownerTurns: null, deals: new Map(), nowMs: T0 + D }), "2026-12-26");
  assert.equal(q0.some((r) => r.metric === "backdata:plan:hit2"), false);
  assert.equal(q0.find((r) => r.metric === "backdata:plan:filled")?.value, 0);
});
t("逆算の計画の赤: 今の版の行が 20 以上で計画が 90% より下＝組み直しが止まった・20 より少ない日（埋め直す前）と 90% 以上は赤にしない", () => {
  const base = [{ day: "2026-12-26", metric: "backdata:filled", value: 100, n: 1226 }];
  const pl = { day: "2026-12-26", metric: "backdata:plan:filled", value: 100, n: 709 };
  assert.deepEqual(backdataRedOf([...base, pl], [], "2026-12-26"), { red: false, reasons: [] });
  const stop = backdataRedOf([...base, { ...pl, value: 66.7 }], [], "2026-12-26");
  assert.equal(stop.red, true);
  assert.ok(stop.reasons.some((x) => x.includes("逆算の計画") && x.includes("66.7%") && x.includes("709行")), stop.reasons.join("／"));
  assert.equal(backdataRedOf([...base, { ...pl, value: 0, n: 0 }], [], "2026-12-26").red, false, "今の版の行が無い朝（埋め直す前）は赤にしない");
  assert.equal(backdataRedOf([...base, { ...pl, value: 50, n: 19 }], [], "2026-12-26").red, false, "20 行より少ない日は赤にしない");
  assert.equal(backdataRedOf([...base, { ...pl, value: 90, n: 709 }], [], "2026-12-26").red, false, "90% ちょうどは赤にしない");
  // 流れの点検の1行: 今の版の行がある日だけ緑の1行に逆算の計画の割合を出す・止まった日は赤の理由に出る
  const green = backdataFlowVerdict({ today: "2026-12-26", latest: [...base, pl], prev: [] });
  assert.equal(green.state, "ok");
  assert.ok(green.why.includes("逆算の計画 100%"), green.why);
  assert.ok(!backdataFlowVerdict({ today: "2026-12-26", latest: [...base, { ...pl, value: 0, n: 0 }], prev: [] }).why.includes("逆算の計画"), "埋め直す前の朝は出さない");
  const bad = backdataFlowVerdict({ today: "2026-12-26", latest: [...base, { ...pl, value: 40 }], prev: [] });
  assert.equal(bad.state, "bad");
  assert.ok(bad.why.includes("逆算の計画がある割合が 40%"), bad.why);
});

t("5つのメーター（#878・関係の4本の行に効く数）: ③温度の札と無し・⑤見込みの空き・④手の反応の足し合わせ・メーターの無い行と崩れた値は数えない", () => {
  const mk = (k: string, meters: unknown) => row({ source_key: k, turn_at: iso(T0), direction_detail: meters === undefined ? { plan: null } : { meters } });
  const rows = [
    mk("msg:1", { v: "turn-meters@2", temp: { t: "高", why: [], apply: "hot", flow: [] }, prospect: { tier: "viewed", drop: null }, acts: [{ k: "property_send", n: 2, moved: 1, stopped: 0, silent: 1, other: 0, reply_med_min: 5 }] }),
    mk("msg:2", { v: "turn-meters@2", temp: { t: null, why: [], apply: "low", flow: ["x"] }, prospect: null, acts: [{ k: "viewing_invite", n: 3, moved: 0, stopped: 1, silent: 0, other: 2, reply_med_min: null }] }),
    mk("msg:3", { v: "turn-meters@1", temp: null, prospect: { tier: null, drop: "追客3回無視" }, acts: [{ k: "x", n: 1, moved: "2", stopped: -1, silent: null, other: 1 }, null, "bad"] }),
    mk("msg:4", undefined), // メーターの無い行（申込以降など）
    row({ source_key: "msg:5", turn_at: iso(T0), direction_detail: null }),
  ];
  const mc = meterCheckOf(rows);
  assert.equal(mc.withMeters, 3);
  assert.deepEqual(mc.versions, { "turn-meters@2": 2, "turn-meters@1": 1 });
  assert.deepEqual(mc.temp, { 高: 1 }); assert.equal(mc.tempNone, 2, "温度の札の無い行と temp の無い行は 無し");
  assert.deepEqual(mc.apply, { hot: 1, low: 1 });
  assert.equal(mc.prospectEmpty, 1); assert.deepEqual(mc.prospect, { viewed: 1, 外す: 1 });
  assert.deepEqual(mc.react, { moved: 1, stopped: 1, silent: 1, other: 3, total: 6 }, "数でない・負の値は 0（崩れた手は数えない）");
  const empty = meterCheckOf([]);
  assert.equal(empty.withMeters, 0); assert.equal(empty.react.total, 0);
  // audit-backdata-daily の配線（構造）: 書く前に1行で出す（dry でも出る）・quality_daily の行には入れない
  const src = readFileSync(join(__dirname, "..", "..", "audit-backdata-daily.ts"), "utf8");
  const at = src.indexOf("const mc = meterCheckOf(rows)"), w = src.indexOf("if (!WRITE)");
  assert.ok(at > 0 && w > at, "数えは --write の分かれ道より前（dry でも出る）");
  assert.ok(!/backdata:meter/.test(src) && !/backdata:meter/.test(readFileSync(join(__dirname, "..", "backdata-check.ts"), "utf8")), "quality_daily の行には入れない（数えるだけ）");
  // 赤の有無も dry で出す（流れの点検と同じ判定に、書く前の今の数 q と前の7日を渡す・読めない時は 分からない と書く）
  const vd = src.indexOf("backdataFlowVerdict({ today: day, latest: q, prev:");
  assert.ok(vd > 0 && w > vd, "判定は --write の分かれ道より前（dry でも出る）");
  assert.match(src.slice(vd - 400, vd), /\.like\("metric", "backdata:%"\)\.gte\("day", since7\)\.lt\("day", day\)/);
  assert.ok(src.includes("＝赤の有無は分からない"), "前の7日を読めない時は赤なしと書かない");
});

// ── #1826 今のボタンで読んだ印の数（作り物の数だけ）──
t("今のボタンの行: 印の数・ウ・イ・迷う・押した番での当たり（決まった 0 の日は当たりの行を書かない）・本文の欄が無い", () => {
  const nowMs = Date.parse("2026-12-27T00:00:00.000Z");
  const sum = { version: "now-button@1", turns: 10, byLabel: { ア: 4, イ: 2, ウ: 1, エ: 2, 迷う: 1 }, uKeys: { zenryoku_support: 1 }, iKeys: { estimate_sheet: 2 }, uByPicker: 0, iBeforeRecord: 1, byMonth: {} };
  const check = { n: 40, decided: 35, same: 34, sameStrict: 33, torn: 4, tornHasTruth: 3, missed: 1, byButton: {}, confusions: {} };
  const f = { at: "2026-12-26T14:00:00.000Z", version: "now-button@1", summary: sum, inScope: { ...sum, turns: 8, byLabel: { ア: 3, イ: 2, ウ: 1, エ: 1, 迷う: 1 } }, check, llm: { applied: false } };
  const rows = nowButtonQualityRows(f, "2026-12-27", nowMs);
  const get = (m: string) => rows.find((r) => r.metric === m);
  assert.deepEqual(rows.map((r) => r.metric), ["backdata:now_button:labeled", "backdata:now_button:u", "backdata:now_button:i", "backdata:now_button:torn", "backdata:now_button:press_hit"]);
  assert.equal(get("backdata:now_button:u")?.value, 1);
  assert.equal(get("backdata:now_button:u")?.detail.in_scope, 1);
  assert.equal(get("backdata:now_button:i")?.detail.before_record, 1);
  assert.equal(get("backdata:now_button:press_hit")?.value, 94.3);
  assert.equal(get("backdata:now_button:press_hit")?.n, 35);
  assert.equal(get("backdata:now_button:press_hit")?.detail.gate, true);
  assert.ok(rows.every((r) => r.day === "2026-12-27" && r.scope === "all" && r.metric.startsWith("backdata:now_button:")));
  assert.ok(!/"(?:quote|text|context|body)"/.test(JSON.stringify(rows)), "本文の欄が無い");
  assert.equal(nowButtonQualityRows({ ...f, check: { ...check, decided: 0, same: 0, sameStrict: 0 } }, "2026-12-27", nowMs).some((r) => r.metric === "backdata:now_button:press_hit"), false);
});
t("今のボタンの行: ファイルが無い・崩れた・古い（3日より前）日は書かない＝古い数を今日の数と読ませない", () => {
  const nowMs = Date.parse("2026-12-27T00:00:00.000Z");
  const sum = { version: "now-button@1", turns: 1, byLabel: { ア: 1, イ: 0, ウ: 0, エ: 0, 迷う: 0 }, uKeys: {}, iKeys: {}, uByPicker: 0, iBeforeRecord: 0, byMonth: {} };
  const check = { n: 1, decided: 1, same: 1, sameStrict: 1, torn: 0, tornHasTruth: 0, missed: 0, byButton: {}, confusions: {} };
  assert.equal(nowButtonQualityRows(null, "2026-12-27", nowMs).length, 0);
  assert.equal(nowButtonQualityRows({ at: "2026-12-26T14:00:00.000Z", summary: sum }, "2026-12-27", nowMs).length, 0, "当たりの数が無い");
  assert.equal(nowButtonQualityRows({ at: "not-a-time", summary: sum, check }, "2026-12-27", nowMs).length, 0, "時刻が読めない");
  assert.equal(nowButtonQualityRows({ at: "2026-12-23T00:00:00.000Z", summary: sum, check }, "2026-12-27", nowMs).length, 0, `${NOW_BUTTON_STALE_DAYS}日より古い`);
  assert.ok(nowButtonQualityRows({ at: "2026-12-24T12:00:00.000Z", summary: sum, check }, "2026-12-27", nowMs).length > 0, "3日以内は書く");
});
t("今のボタンの行は流れの点検の赤に入らない（backdata-red は now_button を読まない）", () => {
  const red = readFileSync(join(__dirname, "..", "backdata-red.ts"), "utf8");
  assert.ok(!/now_button/.test(red));
});

// ─── #1941 流れの物差し（backdata:flow:*）───────────────────────────
//   形は3つ: 構造（理由の和＝無い番・切れ目は行どうしの間だけ・会話ごとの全部）／悪い入力（欄の無い古い形・表が空・会話が記録に無い）／mutant（順を入れ替えた分け方・端を数える形は止まる）
const FT = Date.parse("2026-11-10T03:00:00.000Z");
const fid = (k: number) => `flow000${k}-0000-0000-0000-000000000001`;
const ft = (k: number, h: number, o: Partial<OwnerTurn> = {}): OwnerTurn => ({ conv: `flow000${k}`, at: iso(FT + h * H), scope: "in", joined: "first", writerSrc: "device", end: "止まった", ...o });
const frow = (k: number, h: number, o: Partial<CheckRow> = {}): CheckRow => row({ source_key: `msg:f${k}-${h}`, conversation_id: fid(k), turn_at: iso(FT + h * H - 10 * 60_000), route_node: "proposing", ...o });
// 会話1: -30h 癖の書き手（表の始まりより前）・1h 表・2h 追客・3h 癖の書き手・4h ほかの人の後・5h 作り漏れ・6h 表・7h 癖の書き手の追客（最後の行より後＝端）・8h 申込の後
// 会話2: 1h 表・2h 追客・3h 表（結末 申込）／会話3: 1h 表・2h 表（結末 成約）
const fTurns = (): OwnerTurn[] => [
  ft(1, -30, { writerSrc: "style" }), ft(1, 1), ft(1, 2, { joined: "followup" }), ft(1, 3, { writerSrc: "style" }), ft(1, 4, { joined: "after_other" }), ft(1, 5), ft(1, 6),
  ft(1, 7, { joined: "followup", writerSrc: "style" }), ft(1, 8, { scope: "post_apply" }),
  ft(2, 1, { end: "申込" }), ft(2, 2, { joined: "followup", end: "申込" }), ft(2, 3, { end: "申込" }),
  ft(3, 1, { end: "成約" }), ft(3, 2, { end: "成約" }),
];
const fRows = (): CheckRow[] => [frow(1, 1, { route_substate: "viewing_dates" }), frow(1, 6), frow(2, 1, { route_substate: "hearing_many_conditions" }), frow(2, 3), frow(3, 1, { route_node: "interested" }), frow(3, 2, { route_node: "interested", route_substate: "proposing_liked_one" })];
const sumR = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);

t("流れ（構造）: 表に無い番を作る側の門の順（書き手が確か → お客様の発言の直後）で分け、理由の和＝無い番・表の始まりより前と申込の後は数えない", () => {
  const f = flowCheckOf(fRows(), fTurns());
  assert.ok(f);
  assert.equal(f.inScope, 12, "会話1 の 1〜7h・会話2 の3番・会話3 の2番");
  assert.equal(f.inTable, 6);
  assert.equal(f.beforeTable, 1, "-30h の番は表の始まりより前");
  assert.deepEqual(f.missing, { writer_unsure: 2, followup: 2, after_other: 1, docs_gate: 0, no_conv: 0, window_out: 0, writer_label_missing: 0, writer_label_other: 0, build_miss: 1, unknown: 0 }, "7h の癖の書き手の追客は書き手の門で先に落ちる＝writer_unsure");
  assert.equal(sumR(f.missing), f.inScope - f.inTable, "理由の和＝無い番");
  assert.deepEqual(f.rule, { buildable: 7, inTable: 6 }, "作れる番＝first・端末（会話1 の 1・5・6h・会話2 の 1・3h・会話3 の 2番）");
});
t("流れ（構造）: 切れ目は会話の中の表の行どうしの間だけ（最初の行より前・最後の行より後の無い番は端＝数えない）", () => {
  const f = flowCheckOf(fRows(), fTurns());
  assert.ok(f);
  assert.equal(f.breaks.total, 5, "会話1 の 2〜5h の4番＋会話2 の 2h");
  assert.deepEqual(f.breaks.byReason, { writer_unsure: 1, followup: 2, after_other: 1, docs_gate: 0, no_conv: 0, window_out: 0, writer_label_missing: 0, writer_label_other: 0, build_miss: 1, unknown: 0 });
  assert.ok(f.breaks.total <= sumR(f.missing));
});
t("流れ（構造）: 会話ごとの全部・決まりの中で全部（作り漏れ 0）・申込まで（申込の後の番がある・結末が申込か成約）", () => {
  const f = flowCheckOf(fRows(), fTurns());
  assert.ok(f);
  assert.deepEqual(f.convs, { n: 3, complete: 1, completeRule: 2, withBreak: 2, applied: 3, appliedComplete: 1, appliedCompleteRule: 2 });
});
t("流れ（構造）: 鍵＝表にある対象の番の行のうち駅と細かい状態が両方（駅ごと）", () => {
  const f = flowCheckOf(fRows(), fTurns());
  assert.ok(f);
  assert.deepEqual({ rows: f.key.rows, withNode: f.key.withNode, withSub: f.key.withSub }, { rows: 6, withNode: 6, withSub: 3 });
  assert.deepEqual(f.key.byNode, { proposing: { rows: 4, sub: 2 }, interested: { rows: 2, sub: 1 } });
});
t("流れ: 書き手が確かの出所は SURE_WRITER_SOURCES（guide-measure の DEVICE_WRITER_SOURCES と manual）・欄が無い番は unknown（作り漏れにしない）", () => {
  for (const s of DEVICE_WRITER_SOURCES) assert.equal(flowKindOf({ joined: "first", writerSrc: s }), "buildable", s);
  assert.equal(flowKindOf({ joined: "first", writerSrc: "style" }), "writer_unsure");
  assert.equal(flowKindOf({ joined: "first", writerSrc: null }), "writer_unsure", "出所が null＝確かでない");
  assert.equal(flowKindOf({ joined: undefined, writerSrc: "device" }), "unknown");
  assert.equal(flowKindOf({ joined: "first", writerSrc: undefined }), "unknown");
  assert.equal(flowKindOf({ joined: "somewhere", writerSrc: "device" }), "unknown", "知らない joined も作り漏れにしない");
  assert.deepEqual([...FLOW_REASONS], ["writer_unsure", "followup", "after_other", "docs_gate", "no_conv", "window_out", "writer_label_missing", "writer_label_other", "build_miss", "unknown"]);
});
t("流れ（#1966 ⓪-4）: 作り手の門の印＝送信の札の穴（missing・other）→ 申込の書類の門 の順（作り手と同じ）・前の門は今まで通り先・印の無い古い記録は作れる形", () => {
  assert.equal(flowKindOf({ joined: "first", writerSrc: "device", docsGate: true }), "docs_gate");
  assert.equal(flowKindOf({ joined: "first", writerSrc: "device", writerLabel: "missing" }), "writer_label_missing");
  assert.equal(flowKindOf({ joined: "first", writerSrc: "device", writerLabel: "other" }), "writer_label_other");
  assert.equal(flowKindOf({ joined: "first", writerSrc: "device", writerLabel: "missing", docsGate: true }), "writer_label_missing", "作り手は札で選んでから書類の門を見る");
  assert.equal(flowKindOf({ joined: "first", writerSrc: "style", docsGate: true, writerLabel: "missing" }), "writer_unsure", "記録の書き手が確かでない番は今まで通り先に落ちる");
  assert.equal(flowKindOf({ joined: "followup", writerSrc: "device", docsGate: true }), "followup");
  assert.equal(flowKindOf({ joined: "after_other", writerSrc: "manual", writerLabel: "missing" }), "after_other");
  assert.equal(flowKindOf({ joined: "somewhere", writerSrc: "device", docsGate: true }), "unknown");
  for (const o of [{}, { docsGate: null, writerLabel: null }, { docsGate: false, writerLabel: "sure" }, { docsGate: false }]) assert.equal(flowKindOf({ joined: "first", writerSrc: "device", ...o }), "buildable", JSON.stringify(o));
  for (const s of ["Missing", "missing ", "", "none"]) assert.equal(flowKindOf({ joined: "first", writerSrc: "device", writerLabel: s }), "buildable", `札の字の違い ${JSON.stringify(s)} は作れる形のまま（名は writerLabelOf の3つ・隠さず作り漏れに出る）`);
  assert.equal(flowKindOf({ joined: "first", writerSrc: "device", docsGate: 1 as unknown as boolean }), "buildable", "docsGate は true だけ");
});
t("流れ（#1966 ⓪-4）: 表に無い番のうち書類の門は決まりで外す・札の穴は数だけ（作り漏れにも、決まりの中の作れる番にも入れない）", () => {
  const turns = [...fTurns(), ft(1, 5.5, { docsGate: true }), ft(1, 5.7, { writerLabel: "missing" }), ft(1, 5.8, { writerLabel: "other" }), ft(2, 2.5, { docsGate: false, writerLabel: "sure" })];
  const f = flowCheckOf(fRows(), turns)!;
  assert.deepEqual(f.missing, { writer_unsure: 2, followup: 2, after_other: 1, docs_gate: 1, no_conv: 0, window_out: 0, writer_label_missing: 1, writer_label_other: 1, build_miss: 2, unknown: 0 });
  assert.equal(sumR(f.missing), f.inScope - f.inTable, "理由の和＝無い番");
  assert.deepEqual(f.rule, { buildable: 8, inTable: 6 }, "作れる番に書類の門・札の穴は入らない（足した 2.5h の sure の番は作れる番＝作り漏れ）");
});
t("流れ（#1975）: 会話の表に行が無い番・作り手の窓の外の番は決まりで外す・門の順は 番の形 → 会話の表 → 札 → 窓 → 書類の門（作り手と下見の順）・印は false／true だけを見る", () => {
  assert.equal(flowKindOf({ joined: "first", writerSrc: "device", convRow: false }), "no_conv");
  assert.equal(flowKindOf({ joined: "first", writerSrc: "device", windowOut: true }), "window_out");
  assert.equal(flowKindOf({ joined: "first", writerSrc: "device", convRow: false, windowOut: true, writerLabel: "missing", docsGate: true }), "no_conv", "会話の表の門が先（下見は送信を読む前に外す）");
  assert.equal(flowKindOf({ joined: "first", writerSrc: "device", windowOut: true, writerLabel: "missing" }), "writer_label_missing", "札で選んでから窓");
  assert.equal(flowKindOf({ joined: "first", writerSrc: "device", windowOut: true, writerLabel: "other" }), "writer_label_other");
  assert.equal(flowKindOf({ joined: "first", writerSrc: "device", windowOut: true, docsGate: true }), "window_out", "窓（直前の通が読めない）は書類の門より先");
  assert.equal(flowKindOf({ joined: "followup", writerSrc: "device", convRow: false, windowOut: true }), "followup", "番の形が先");
  assert.equal(flowKindOf({ joined: "after_other", writerSrc: "manual", convRow: false }), "after_other");
  assert.equal(flowKindOf({ joined: "first", writerSrc: "style", convRow: false, windowOut: true }), "writer_unsure", "記録の書き手が確かでない番は今まで通り先");
  assert.equal(flowKindOf({ joined: "somewhere", writerSrc: "device", convRow: false }), "unknown");
  for (const o of [{}, { convRow: true }, { convRow: null }, { windowOut: false }, { windowOut: null }, { convRow: true, windowOut: false, docsGate: false, writerLabel: "sure" }]) assert.equal(flowKindOf({ joined: "first", writerSrc: "device", ...o }), "buildable", JSON.stringify(o));
  assert.equal(flowKindOf({ joined: "first", writerSrc: "device", convRow: 0 as unknown as boolean }), "buildable", "convRow は false だけ");
  assert.equal(flowKindOf({ joined: "first", writerSrc: "device", windowOut: 1 as unknown as boolean }), "buildable", "windowOut は true だけ");
});
t("流れ（#1975）: 表に無い番の2つの印は決まりで外すに数える（作り漏れにも作れる番にも入れない・切れ目の訳にも出る）", () => {
  const extra = ft(2, 2.5, { convRow: true, windowOut: false });
  const base = flowCheckOf(fRows(), [...fTurns(), extra])!;
  const f = flowCheckOf(fRows(), [...fTurns(), extra, ft(1, 5.5, { convRow: false }), ft(1, 5.7, { windowOut: true })])!;
  assert.deepEqual([f.missing.no_conv, f.missing.window_out, base.missing.no_conv, base.missing.window_out], [1, 1, 0, 0]);
  assert.equal(f.missing.build_miss, base.missing.build_miss, "作り漏れは増えない");
  assert.deepEqual(f.rule, base.rule, "作れる番に入らない");
  assert.deepEqual([f.breaks.byReason.no_conv, f.breaks.byReason.window_out], [1, 1], "会話の中の切れ目の訳にも出る");
  assert.equal(f.breaks.byReason.build_miss, base.breaks.byReason.build_miss);
  assert.equal(sumR(f.missing), f.inScope - f.inTable, "理由の和＝無い番");
  assert.equal(f.inScope, base.inScope + 2);
});
t("流れ（#1961 A2）: manual の札（竹内さんの答えで付けた札・全部 takeuchi・sure）は確かな出所＝番の形で分ける・境目は字のとおり", () => {
  for (const s of DEVICE_WRITER_SOURCES) assert.ok(SURE_WRITER_SOURCES.has(s), `端末の札 ${s} も確か`);
  assert.ok(SURE_WRITER_SOURCES.has("manual"));
  assert.equal(SURE_WRITER_SOURCES.size, DEVICE_WRITER_SOURCES.length + 1, "足すのは manual だけ");
  assert.equal(flowKindOf({ joined: "first", writerSrc: "manual" }), "buildable");
  assert.equal(flowKindOf({ joined: "followup", writerSrc: "manual" }), "followup");
  assert.equal(flowKindOf({ joined: "after_other", writerSrc: "manual" }), "after_other");
  for (const s of ["Manual", "manual ", " manual", "style", "style_context", ""]) assert.equal(flowKindOf({ joined: "first", writerSrc: s }), "writer_unsure", JSON.stringify(s));
  assert.ok(!DEVICE_WRITER_SOURCES.includes("manual"), "端末だけの測り（guide-measure）には足さない");
});
t("流れ（悪い入力）: 表が空・記録に scope の欄が無い古い形の日は null（行を書かない）・欄の無い番は unknown・会話が記録に無い行と読めない時刻は落ちずに外す", () => {
  assert.equal(flowCheckOf([], fTurns()), null, "表が空");
  assert.equal(flowCheckOf(fRows(), fTurns().map((x) => ({ conv: x.conv, at: x.at }))), null, "scope の欄が無い古い形");
  const old = fTurns().map((x) => ({ conv: x.conv, at: x.at, scope: x.scope }));
  const f = flowCheckOf(fRows(), old);
  assert.ok(f);
  assert.equal(f.missing.unknown, f.inScope - f.inTable, "joined・writerSrc が無い＝無い番は全部 unknown");
  assert.equal(f.missing.build_miss, 0);
  assert.equal(f.rule.buildable, 0, "作れる番として数えない＝決まりの中の割合を作らない");
  const g = flowCheckOf([...fRows(), frow(9, 1)], [...fTurns(), { ...ft(1, 9), at: "not-a-time" }]);
  assert.ok(g);
  assert.equal(g.inScope, 12, "会話が記録に無い行（会話9）・読めない時刻の番は数えない");
  const h = flowCheckOf(fRows(), [...fTurns(), { conv: "flow0001", at: iso(FT + 9 * H) }]);
  assert.ok(h);
  assert.equal(h.noScope, 1, "scope の欄が無い番は noScope に数だけ");
});
t("流れ（mutant）: 分け方の順を入れ替えた形（追客を書き手より先）と、端を切れ目に数える形は、上の数と食い違う＝試験が止める・自己点検はどの組み合わせでも保つ", () => {
  const ts = fTurns(), rs = fRows(), f = flowCheckOf(rs, ts);
  assert.ok(f);
  // 表に無い対象の番（表の始まり以降）を手で拾い、入れ替えた順で分けると 7h（癖の書き手の追客）が followup に数わる＝3（本当は 2）
  const startMs = Date.parse(f.startAt) - 1000;
  const inTab = (x: OwnerTurn) => rs.some((r) => r.conversation_id.slice(0, 8) === x.conv && Date.parse(r.turn_at) + 10 * 60_000 === Date.parse(x.at));
  const missing = ts.filter((x) => x.scope === "in" && Date.parse(x.at) >= startMs && !inTab(x));
  assert.equal(missing.length, sumR(f.missing));
  const swapped = (x: OwnerTurn) => (x.joined === "followup" ? "followup" : flowKindOf(x));
  assert.equal(missing.map(swapped).filter((k) => k === "followup").length, 3);
  assert.notEqual(3, f.missing.followup, "順を入れ替えた分け方はこの試験で止まる");
  // 端を数える形: この形には最後の行より後の無い番（会話1 の 7h）がある＝無い番を全部数えると 6 で、上の 5 で止まる
  assert.notEqual(sumR(f.missing), f.breaks.total);
  // 自己点検: どの組み合わせでも 理由の和＝無い番・切れ目≦無い番・決まりの中の表≦表・会話の全部≦決まりの中で全部
  const joins = ["first", "followup", "after_other"] as const, writers = ["device", "style", null] as const;
  let k = 0;
  for (const j of joins) for (const w of writers) for (const inT of [true, false]) {
    k++;
    const turns = [ft(5, 1), ft(5, 2, { joined: j, writerSrc: w }), ft(5, 3)];
    const rows = [frow(5, 1), ...(inT ? [frow(5, 2)] : []), frow(5, 3)];
    const x = flowCheckOf(rows, turns);
    assert.ok(x);
    const why = `${j}・${w}・${inT}`;
    assert.equal(sumR(x.missing), x.inScope - x.inTable, why);
    assert.ok(x.breaks.total <= sumR(x.missing) && x.rule.inTable <= x.inTable && x.convs.complete <= x.convs.completeRule, why);
    if (!inT) assert.equal(x.breaks.total, 1, `行どうしの間の無い番は必ず切れ目（${why}）`);
  }
  assert.equal(k, 18);
});
t("流れ: quality_daily の7行（名前が重ならない）・記録が無い日と古い形の日は流れの行を書かない", () => {
  const c = backdataCheckOf({ rows: fRows(), ownerTurns: fTurns(), deals: new Map(), nowMs: FT + 10 * D });
  const q = backdataQualityRows(c, "2026-12-27");
  // #1941 ⑧（2026-12-28）: 道のりの4行（backdata:flow:paths:*）は記録の表を読まない＝ここは記録を読む7行だけ（道のりは下の ⑧ の試験）
  const flow = q.filter((r) => r.metric.startsWith("backdata:flow:") && !r.metric.startsWith("backdata:flow:paths:"));
  assert.deepEqual(flow.map((r) => r.metric), ["backdata:flow:turns", "backdata:flow:rule_coverage", "backdata:flow:conv_complete", "backdata:flow:apply_complete", "backdata:flow:breaks", "backdata:flow:breaks:build_miss", "backdata:flow:key_full"]);
  assert.equal(new Set(q.map((r) => r.metric)).size, q.length, "1回の upsert に同じ metric が2行あると quality_daily の書き込みが落ちる");
  const v = (m: string) => flow.find((r) => r.metric === m);
  assert.deepEqual([v("backdata:flow:turns")?.value, v("backdata:flow:turns")?.n], [50, 12]);
  assert.deepEqual([v("backdata:flow:rule_coverage")?.value, v("backdata:flow:rule_coverage")?.n], [85.7, 7]);
  assert.deepEqual([v("backdata:flow:breaks")?.value, v("backdata:flow:breaks:build_miss")?.value, v("backdata:flow:key_full")?.value], [5, 1, 50]);
  assert.equal(backdataQualityRows(backdataCheckOf({ rows: fRows(), ownerTurns: null, deals: new Map(), nowMs: FT }), "2026-12-27").filter((r) => r.metric.startsWith("backdata:flow:") && !r.metric.startsWith("backdata:flow:paths:")).length, 0, "記録の表が無い日");
  assert.equal(backdataQualityRows(backdataCheckOf({ rows: fRows(), ownerTurns: fTurns().map((x) => ({ conv: x.conv, at: x.at })), deals: new Map(), nowMs: FT }), "2026-12-27").filter((r) => r.metric.startsWith("backdata:flow:") && !r.metric.startsWith("backdata:flow:paths:")).length, 0, "古い形");
});
t("流れの赤: 今の決まりで作れる番の表にある割合が 95% 未満（分母 50 以上）・作り漏れの切れ目が前の日より増えた（前の日の行が無い朝は比べない）", () => {
  const day = "2026-12-27";
  const L = (metric: string, value: number, n: number) => ({ day, metric, value, n });
  assert.match(backdataRedOf([L("backdata:flow:rule_coverage", 94, 100)], [], day).reasons.join("／"), /今の決まりで作れる/);
  assert.equal(backdataRedOf([L("backdata:flow:rule_coverage", 96, 100)], [], day).red, false);
  assert.equal(backdataRedOf([L("backdata:flow:rule_coverage", 80, 40)], [], day).red, false, "分母 50 未満は赤にしない");
  const bm = (v: number) => L("backdata:flow:breaks:build_miss", v, 300);
  assert.match(backdataRedOf([bm(3)], [{ day: "2026-12-26", metric: "backdata:flow:breaks:build_miss", value: 2 }], day).reasons.join("／"), /作り漏れが 3（前の日 2026-12-26 の 2 より増えた/);
  assert.equal(backdataRedOf([bm(2)], [{ day: "2026-12-26", metric: "backdata:flow:breaks:build_miss", value: 2 }], day).red, false);
  assert.equal(backdataRedOf([bm(5)], [], day).red, false, "前の日の行が無い");
  assert.equal(backdataRedOf([bm(3)], [{ day: "2026-12-23", metric: "backdata:flow:breaks:build_miss", value: 1 }, { day: "2026-12-26", metric: "backdata:flow:breaks:build_miss", value: 3 }], day).red, false, "比べるのは一番新しい前の日");
  const vd = backdataFlowVerdict({ today: day, latest: [L("backdata:flow:rule_coverage", 98.1, 1166)], prev: [] });
  assert.equal(vd.state, "ok");
  assert.match(vd.why, /流れ（決まりの中）98\.1%/);
});
t("流れ: 毎朝の点検は記録の番の scope・joined・writerSrc・end を渡す（渡さないと流れの行が黙って消える）", () => {
  const audit = readFileSync(join(__dirname, "..", "..", "audit-backdata-daily.ts"), "utf8");
  for (const k of ["scope", "joined", "writerSrc", "end"]) assert.ok(new RegExp(`${k}: o\\.${k}`).test(audit), k);
});

// ─── #1941 ⑧ 道のりの物差し（backdata:flow:paths:*）───────────────────────────
//   形は3つ: 構造（時刻の順・続きの同じ駅は1つ・合流・数え方）／悪い入力（回が2つ・申込が内覧より前・ほかの人の区間・読めない行）／mutant（scratchpad の mutants-8.cjs）
const PT = Date.parse("2026-11-20T03:00:00.000Z");
const pid = (k: number) => `path${String(k).padStart(4, "0")}-0000-0000-0000-000000000001`;
const prow = (k: number, h: number, node: string | null, o: Partial<CheckRow> = {}): CheckRow => row({ source_key: `msg:p${k}-${h}`, conversation_id: pid(k), turn_at: iso(PT + h * H), route_node: node, episode_no: 1, ...o });
const pdeal = (o: Partial<BdDeal> = {}): BdDeal => ({ episode_no: 1, started_at: iso(PT - D), ...o });
const dealsOf = (o: Record<number, BdDeal[]>) => new Map(Object.entries(o).map(([k, v]): [string, BdDeal[]] => [pid(Number(k)), v]));
const PS = (rows: CheckRow[], deals: Map<string, BdDeal[]> = new Map()): FlowPaths => { const p = flowPathsOf(rows, deals); assert.ok(p); return p; };
const stOf = (p: FlowPaths) => p.station.top.map(([k]) => k);

t("道のり（構造）: 会話ごとに時刻の順・続きの同じ駅は1つ・同じ並びの会話は1つの道に合流・分かれ道と細かい状態は fine にだけ・数え方", () => {
  const rows = [
    prow(1, 1, "hearing"), prow(1, 2, "hearing"), prow(1, 3, "proposing", { route_substate: "proposing_detail_question" }), prow(1, 4, "estimate"), prow(1, 5, "viewing_arrange", { route_substate: "viewing_dates" }),
    prow(2, 1, "hearing", { route_substate: "hearing_many_conditions" }), prow(2, 2, "proposing"), prow(2, 3, "estimate", { route_substate: "cost_over_budget" }), prow(2, 4, "viewing_arrange"),
    prow(3, 1, "inquiry"), prow(3, 2, "pickup"), prow(3, 3, "proposing", { route_branch: "considering", route_substate: "proposing_considering" }), prow(3, 4, "pickup"),
    prow(4, 1, "inquiry"), prow(4, 2, "pickup"), prow(4, 3, "proposing", { route_substate: "proposing_considering" }), prow(4, 4, "pickup"),
  ];
  const p = PS(rows);
  assert.deepEqual([p.convs, p.withPath, p.station.distinct, p.fine.distinct, p.fine.nodeSubOnly], [4, 4, 2, 4, 3], "駅は2通り（1・2 と 3・4 が合流）・分かれ道まで見ると 3 と 4 は別・駅:状態だけなら 3 と 4 は同じ");
  assert.deepEqual(p.station.top, [["hearing>proposing>estimate>viewing_arrange", 2], ["inquiry>pickup>proposing>pickup", 2]], "多い順・同じ数は名の順");
  const fine = p.fine.top.map(([k]) => k);
  assert.ok(fine.includes("inquiry>pickup>proposing/considering:proposing_considering>pickup"), "分かれ道は 駅/分かれ道 で入る");
  assert.ok(fine.includes("hearing>proposing:proposing_detail_question>estimate>viewing_arrange:viewing_dates"), "続きの同じ駅（hearing 2つ）は1つ");
  assert.equal(p.station.revisit, 2, "同じ回の中で前の駅に戻る（pickup→proposing→pickup）＝繰り返し");
  assert.equal(p.station.avgLen, 4);
  assert.deepEqual(p.station.ends, { viewing_arrange: 2, pickup: 2 });
  assert.equal(p.station.edges, 6);
  assert.deepEqual(p.station.topEdges.slice(0, 3), [["estimate>viewing_arrange", 2], ["hearing>proposing", 2], ["inquiry>pickup", 2]], "多い順・同じ数は名の順");
  assert.deepEqual(p.rows, { total: 17, onMap: 17, noNode: 0, noNodeAfterApply: 0, offMap: 0, badTime: 0, subWithoutNode: 0, offMapBranch: 0, subOffCatalog: 0 });
  assert.equal(flowPathsOf([], new Map()), null, "表が空の日は null");
});
t("道のり（数え方）: 多い順・同じ数は名の順・同じ時刻の行は鍵の順（毎朝同じ並び）", () => {
  const rows = [prow(16, 1, "proposing", { source_key: "msg:b" }), prow(16, 1, "hearing", { source_key: "msg:a" }), prow(17, 1, "hearing"), prow(17, 2, "proposing"), prow(18, 1, "estimate")];
  assert.deepEqual(PS(rows).station.top, [["hearing>proposing", 2], ["estimate", 1]]);
});
t("道のり（悪い入力: 回が2つ）: 回の境に「|」・境を跨いで縮めない・境の前後は移りにも戻りにも数えない・申込の記録は一番早い回", () => {
  const rows = [
    prow(5, 1, "hearing"), prow(5, 2, "proposing"), prow(5, 3, null, { direction: "申込以降" }),
    prow(5, 10, "proposing", { episode_no: 2 }), prow(5, 11, "viewed", { episode_no: 2 }),
  ];
  const p = PS(rows, dealsOf({ 5: [pdeal({ applied_at: iso(PT + 2.5 * H), result: "switched" }), pdeal({ episode_no: 2, started_at: iso(PT + 9 * H) })] }));
  assert.deepEqual(stOf(p), [`hearing>proposing${PATH_ROUND_MARK}proposing>viewed`]);
  assert.equal(p.multiRound, 1);
  assert.equal(p.station.revisit, 0, "前の回の駅にもう一度来るのは戻りではない");
  assert.deepEqual(p.station.topEdges.map(([k]) => k).sort(), ["hearing>proposing", "proposing>viewed"], "回の境の proposing>proposing は移りにしない");
  assert.equal(p.station.avgLen, 4, "回の印は長さに入れない");
  assert.deepEqual([p.toApply.reached, p.toApply.lastBefore], [1, { proposing: 1 }]);
  assert.deepEqual([p.rows.noNode, p.rows.noNodeAfterApply], [1, 1]);
});
t("道のり（悪い入力: 申込が内覧より前）: 届いたかは記録で数える（地図の順で並べ替えない・内覧の駅を求めない）・申込の時刻ちょうどの番は申込の後", () => {
  const rows = [prow(6, 5, "viewed"), prow(6, 3, "estimate"), prow(6, 2, "proposing"), prow(6, 1, "hearing"), prow(7, 1, "hearing"), prow(7, 2, "viewed")];
  const p = PS(rows, dealsOf({ 6: [pdeal({ applied_at: iso(PT + 3 * H), viewing_at: iso(PT + 4 * H) })], 7: [pdeal({ viewing_held_at: iso(PT + 2 * H) })] }));
  assert.ok(stOf(p).includes("hearing>proposing>estimate>viewed"), "行の順でなく時刻の順");
  const ta = p.toApply;
  assert.deepEqual([ta.convs, ta.reached, ta.won, ta.noRecord, ta.pathExit, ta.pathApplyPrep], [2, 1, 0, 0, 0, 0], "会話7 は内覧まで行っても申込の記録が無い＝届いていない");
  assert.deepEqual(ta.lastBefore, { proposing: 1 }, "申込の時刻ちょうどの estimate は申込の後（⑦ の流れの線と同じ）");
});
t("道のり（悪い入力: ほかの人の区間・ほかの会話・読めない行）: 行の無い区間は道に何も足さない・会話は混ぜない・地図に無い物は入れずに数える", () => {
  const rows = [
    prow(8, 1, "hearing"), prow(8, 21, "hearing"), prow(8, 22, "proposing"), prow(8, 23, "estimate"), prow(8, 24, "proposing"), prow(8, 25, "estimate"),
    prow(9, 2, "estimate"), prow(9, 3, "estimate", { route_branch: "no_such_branch", route_substate: "no_such_state" }),
    prow(9, 4, "nowhere"), prow(9, 5, null, { route_substate: "brought_vacancy" }), prow(9, 6, "pickup", { turn_at: "not-a-date" }),
  ];
  const p = PS(rows, dealsOf({ 8: [pdeal()] }));
  assert.deepEqual(stOf(p).sort(), ["estimate", "hearing>proposing>estimate>proposing>estimate"], "1h と 21h の間（ほかの人の区間）は何も足さない・会話9 の行は会話8 に混ざらない");
  assert.deepEqual([p.convs, p.toApply.noRecord], [2, 1], "台帳の無い会話は届いていない側で数える");
  assert.deepEqual(p.rows, { total: 11, onMap: 8, noNode: 1, noNodeAfterApply: 0, offMap: 1, badTime: 1, subWithoutNode: 1, offMapBranch: 1, subOffCatalog: 1 });
  assert.deepEqual(p.fine.top.map(([k]) => k).sort(), ["estimate", "hearing>proposing>estimate>proposing>estimate"], "地図に無い分かれ道・一覧に無い状態は入れない＝続きの estimate と1つ");
  assert.equal(p.station.edges, 3, "同じ会話の2回の proposing>estimate は1つ");
  assert.equal(p.station.topEdges.find(([k]) => k === "proposing>estimate")?.[1], 1);
  assert.equal(p.station.revisit, 1);
});
t("道のり: 記録は ⑦ の流れの線と同じ取り方（申込が読めなければ審査・成約だけの記録・早い方）・申込・成約の駅に届いた会話（⑦ を on で埋め直した後の形）", () => {
  const rows = [
    prow(10, 1, "proposing"), prow(10, 2, "viewed"), prow(10, 4, "applying"), prow(10, 6, "won"),
    prow(11, 1, "hearing"), prow(11, 2, "apply_prep"),
    prow(12, 1, "pickup"), prow(12, 4, "estimate"),
    prow(13, 1, "inquiry"), prow(13, 4, "viewing_arrange"), prow(13, 6, "viewed"),
  ];
  const deals = dealsOf({
    10: [pdeal({ applied_at: iso(PT + 3 * H), won_at: iso(PT + 5 * H) })],
    11: [pdeal({ applied_at: "読めない", screening_at: iso(PT + 3 * H) })],
    12: [pdeal({ won_at: iso(PT + 3 * H) })],
    13: [pdeal({ applied_at: iso(PT + 5 * H), won_at: iso(PT + 3 * H) })],
  });
  const ta = PS(rows, deals).toApply;
  assert.deepEqual([ta.reached, ta.won, ta.pathExit, ta.pathApplyPrep], [4, 3, 1, 1]);
  assert.deepEqual(ta.lastBefore, { viewed: 1, apply_prep: 1, pickup: 1, inquiry: 1 }, "会話13 は成約の記録（3h）が申込（5h）より前＝早い方の前の最後の駅");
});
t("道のり: 細かい状態の置けない場所＝地図の 29 の場所のうち、状態の置き場と足した駅のどれでもない場所（減るだけ・線は 0）・その場所にいる行", () => {
  const stations = Object.keys(ROUTE_NODES), branches = Object.keys(ROUTE_BRANCHES), places = [...stations, ...branches];
  assert.deepEqual([...MAP_PLACES], places);
  assert.equal(MAP_PLACES.length, 29);
  const fineAt = (pl: string) => SUBSTATES.some((s) => s.at === pl || (SUBSTATE_ALSO_AT[s.id] ?? []).includes(pl));
  const pp = PS([prow(14, 1, "hearing")]).places;
  assert.deepEqual(pp.noFine, places.filter((pl) => !fineAt(pl)));
  assert.equal(pp.withFine + pp.noFine.length, pp.total);
  assert.equal(pp.total, 29);
  assert.ok(pp.noFine.length <= 17, `細かい状態の置けない場所は減るだけ（12/28 に 17・#1957 で 0 へ）: ${pp.noFine.length}`);
  assert.equal(pp.homeWithout, places.filter((pl) => !SUBSTATES.some((s) => s.at === pl)).length, "置き場だけで数えた数");
  assert.ok(pp.homeWithout >= pp.noFine.length);
  const noSt = stations.find((x) => !fineAt(x)), noBr = branches.find((x) => !fineAt(x)), fineSt = stations.find(fineAt), fineBr = branches.find(fineAt);
  if (noSt && noBr && fineSt && fineBr) {
    const rows = [prow(15, 1, noSt), prow(15, 2, fineSt), prow(15, 3, noSt, { route_branch: noBr }), prow(15, 4, noSt, { route_branch: fineBr }), prow(15, 5, fineSt, { route_branch: noBr })];
    const q = PS(rows).places;
    assert.deepEqual([q.rowsAtNoFine, q.rowsAtNoFineByPlace], [2, { [noSt]: 1, [noBr]: 1 }], "駅か分かれ道のどちらかに置ければ数えない（場所は分かれ道があれば分かれ道）");
  }
});
t("道のり: quality_daily の4行（backdata:flow:paths:*・名前が重ならない）・記録の表が無い日も書く（表の行だけで数える）・表が空の日は書かない", () => {
  const rows = [prow(1, 1, "hearing"), prow(1, 2, "proposing"), prow(2, 1, "hearing"), prow(2, 2, "proposing"), prow(3, 1, null, { direction: "申込以降" })];
  const deals = dealsOf({ 1: [pdeal({ applied_at: iso(PT + 3 * H) })], 2: [pdeal()], 3: [pdeal({ applied_at: iso(PT) })] });
  for (const ownerTurns of [null, fTurns()]) {
    const q = backdataQualityRows(backdataCheckOf({ rows, ownerTurns, deals, nowMs: PT + 10 * D }), "2026-12-28");
    const ps = q.filter((r) => r.metric.startsWith("backdata:flow:paths:"));
    assert.deepEqual(ps.map((r) => r.metric), ["backdata:flow:paths:station", "backdata:flow:paths:fine", "backdata:flow:paths:to_apply", "backdata:flow:paths:places_no_fine"]);
    assert.equal(new Set(q.map((r) => r.metric)).size, q.length, "1回の upsert に同じ metric が2行あると quality_daily の書き込みが落ちる");
    const v = (m: string) => ps.find((r) => r.metric === `backdata:flow:paths:${m}`);
    assert.deepEqual([v("station")?.value, v("station")?.n, v("station")?.detail.unit], [1, 2, "通り"], "駅の並び 1通り（2会話が合流）・分母は駅の並びのある会話");
    assert.deepEqual([v("fine")?.value, v("fine")?.n], [1, 2]);
    assert.deepEqual([v("to_apply")?.value, v("to_apply")?.n, v("to_apply")?.detail.reached], [66.7, 3, 2], "分母は表の会話の全部（駅の無い会話3 も入る）");
    assert.deepEqual([v("places_no_fine")?.value, v("places_no_fine")?.n], [MAP_PLACES.filter((pl) => !FINE_PLACES.has(pl)).length, 29]);
  }
  assert.equal(backdataQualityRows(backdataCheckOf({ rows: [], ownerTurns: null, deals: new Map(), nowMs: PT }), "2026-12-28").filter((r) => r.metric.startsWith("backdata:flow:paths:")).length, 0, "表が空の日");
});
t("道のり: 毎朝の点検が読む列に駅・分かれ道・細かい状態・回・向きがある（無いと道のりが黙って縮む）・deal_outcomes を渡す", () => {
  for (const k of ["route_node", "route_branch", "route_substate", "episode_no", "direction"]) assert.ok((BACKDATA_CHECK_COLS as readonly string[]).includes(k), k);
  const audit = readFileSync(join(__dirname, "..", "..", "audit-backdata-daily.ts"), "utf8");
  assert.match(audit, /\.\.\.BACKDATA_CHECK_COLS\.filter/);
  assert.match(audit, /backdataCheckOf\(\{ rows, ownerTurns: owner, recordAt, deals, nowMs \}\)/);
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
