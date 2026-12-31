// scripts/lib/__tests__/loop-joints.test.ts — 改善の輪の8つのつなぎ目の数え（台帳 #1880・柱8・KB 79dca53b・158e9ef0）
// 実行: npx tsx scripts/lib/__tests__/loop-joints.test.ts
import assert from "node:assert/strict";
import {
  LOOP_JOINTS, CURRENT_OWNERS, GROUP_RUN_MIN_SWITCHES, LOOP_MIN_AGE_DAYS, LOOP_JOINTS_METRIC, LOOP_JOINTS_VERSION,
  workLogCommitsOf, itemJointsOf, loopTableOf, leakiestJoint, loopTablesByArea, loopJointsLine, loopAreaLine, loopJointsDetail, startedRows, STAGE_JA,
  type LoopItem, type LoopSources,
} from "../loop-joints";

let ok = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; } catch (e) { console.error(`✗ ${name}`); throw e; } };
const NOW = Date.parse("2026-12-27T06:00:00+09:00");
const daysAgo = (d: number) => new Date(NOW - d * 86_400_000).toISOString();
const SRC = (o: Partial<LoopSources> = {}): LoopSources => ({ workLogCommits: new Map(), runSwitchCount: new Map(), rolloutOn: new Set(), recordOnlySwitches: new Set(), ...o });
const item = (o: Partial<LoopItem> & { id: number }): LoopItem => ({ stage: "todo", owner: "統括役", created_at: daysAgo(10), title: "", area: "", ...o });

t("形: 8つの手が輪の順に並ぶ（見つける→台帳→深く調べる→直す→試験→本番反映→本番で測る→強化）", () => {
  assert.deepEqual(LOOP_JOINTS.map((j) => j.key), ["found", "owner", "dig", "fix", "exam", "prod", "measure", "judge"]);
  assert.equal(new Set(LOOP_JOINTS.map((j) => j.ja)).size, 8);
  assert.ok(CURRENT_OWNERS.includes("統括役") && CURRENT_OWNERS.includes("作業員W1") && CURRENT_OWNERS.includes("作業員W2"));
  assert.equal(LOOP_JOINTS_METRIC, "loop:joints");
  assert.match(LOOP_JOINTS_VERSION, /^2026-12-27/);
});

t("作業の記録の commit は題の #id に付く（束の題は2つの行に・2桁は付けない・同じ commit は1回・空の commit は数えない）", () => {
  const m = workLogCommitsOf([
    { task: "朝の前の束（W1 #1762＋W2 #600）を本番へ", commit_ref: "6d260c0d7" },
    { task: "#1762 地図を軸の点検の表", commit_ref: "0ce672656" },
    { task: "#1762 地図を軸の点検の表", commit_ref: "0ce672656" },
    { task: "#43物件検索ツール", commit_ref: "abc123def" },
    { task: "#1880 輪のつなぎ目", commit_ref: "" },
    { task: "#1881 何か", commit_ref: null },
  ]);
  assert.deepEqual(m.get(1762), ["6d260c0d7", "0ce672656"]);
  assert.deepEqual(m.get(600), ["6d260c0d7"]);
  assert.equal(m.has(43), false);
  assert.equal(m.has(1880), false);
  assert.equal(m.has(1881), false);
});

t("直す: 台帳の commits が空でも、作業の記録の commit があれば着いた（12/27 の数え直しで 15%→32% になった元）", () => {
  const r = itemJointsOf(item({ id: 1762 }), SRC({ workLogCommits: new Map([[1762, ["0ce672656"]]]) }), NOW);
  assert.equal(r.states.fix, "ok");
  assert.equal(itemJointsOf(item({ id: 1, commits: ["a1b2c3d"] }), SRC(), NOW).states.fix, "ok");
  assert.equal(itemJointsOf(item({ id: 2, commits: [""] }), SRC(), NOW).states.fix, "no");
  assert.equal(itemJointsOf(item({ id: 3, stage: "built_off" }), SRC(), NOW).states.fix, "ok", "作った・off の申告は直した証拠");
  assert.equal(itemJointsOf(item({ id: 4, stage: "testing" }), SRC(), NOW).states.fix, "ok");
  assert.equal(itemJointsOf(item({ id: 5, stage: "building" }), SRC(), NOW).states.fix, "no", "作り中はまだ直していない");
  assert.equal(itemJointsOf(item({ id: 6, stage: "waiting_owner" }), SRC(), NOW).states.fix, "no");
});

t("試験: 全部 on の組の印だけでは試したと数えない（組の印だけ＝groupOnly）・狙った試験の印と名の無い前の印は着いた", () => {
  const runs = new Map([["rt-on-1226", 323], ["spco-on-1227", 1], ["pair-3", GROUP_RUN_MIN_SWITCHES - 1], ["grp-4", GROUP_RUN_MIN_SWITCHES]]);
  const sw = { switch_name: "SECOND_PREF_CUSTOMER_ONLY" };
  const g = itemJointsOf(item({ id: 1, ...sw, exam_labels: ["rt-on-1226"] }), SRC({ runSwitchCount: runs }), NOW);
  assert.equal(g.states.exam, "no"); assert.equal(g.groupOnly, true);
  assert.equal(itemJointsOf(item({ id: 2, ...sw, exam_labels: ["rt-on-1226", "spco-on-1227"] }), SRC({ runSwitchCount: runs }), NOW).states.exam, "ok");
  assert.equal(itemJointsOf(item({ id: 3, ...sw, exam_labels: ["pair-3"] }), SRC({ runSwitchCount: runs }), NOW).states.exam, "ok");
  assert.equal(itemJointsOf(item({ id: 4, ...sw, exam_labels: ["grp-4"] }), SRC({ runSwitchCount: runs }), NOW).states.exam, "no");
  const legacy = itemJointsOf(item({ id: 5, ...sw, exam_labels: ["epf-on-1219"] }), SRC({ runSwitchCount: runs }), NOW);
  assert.equal(legacy.states.exam, "ok"); assert.equal(legacy.groupOnly, false);
});

t("試験: スイッチの無い行と記録だけのスイッチは要らない（skip）・前に着いている時だけ通す", () => {
  const noSw = itemJointsOf(item({ id: 1, commits: ["a1b2c3d"] }), SRC(), NOW);
  assert.equal(noSw.states.exam, "skip"); assert.equal(noSw.reach.exam, true);
  const notFixed = itemJointsOf(item({ id: 2 }), SRC(), NOW);
  assert.equal(notFixed.states.exam, "skip"); assert.equal(notFixed.reach.fix, false); assert.equal(notFixed.reach.exam, false, "直していない行は試験を要らないで通さない");
  const rec = itemJointsOf(item({ id: 3, switch_name: "REPLY_MATCH_BURST_ROUTE", commits: ["x1y2z3w"] }), SRC({ recordOnlySwitches: new Set(["REPLY_MATCH_BURST_ROUTE"]) }), NOW);
  assert.equal(rec.states.exam, "skip"); assert.equal(rec.reach.exam, true);
});

t("本番反映: 段 on・done か、段の表で off 以外のスイッチ", () => {
  assert.equal(itemJointsOf(item({ id: 1, stage: "on" }), SRC(), NOW).states.prod, "ok");
  assert.equal(itemJointsOf(item({ id: 2, stage: "done" }), SRC(), NOW).states.prod, "ok");
  assert.equal(itemJointsOf(item({ id: 3, stage: "built_off", switch_name: "X_ONE" }), SRC({ rolloutOn: new Set(["X_ONE"]) }), NOW).states.prod, "ok");
  assert.equal(itemJointsOf(item({ id: 4, stage: "built_off", switch_name: "X_TWO" }), SRC({ rolloutOn: new Set(["X_ONE"]) }), NOW).states.prod, "no");
});

t("後ろの手に着いた行は前の手も着いた（前の記録が無いのは記録の穴）・深く調べるは元なしで前をそのまま通す", () => {
  const r = itemJointsOf(item({ id: 1, stage: "on", owner: "作業員A" }), SRC(), NOW);
  assert.equal(r.states.fix, "no"); assert.equal(r.reach.fix, true);
  assert.equal(r.states.owner, "no"); assert.equal(r.reach.owner, true);
  assert.equal(r.states.dig, "nosrc"); assert.equal(r.reach.dig, true);
  assert.equal(r.reach.measure, false); assert.equal(r.reach.judge, false);
  const tb = loopTableOf([r]);
  const j = (k: string) => tb.joints.find((x) => x.key === k)!;
  assert.equal(j("fix").hole, 1); assert.equal(j("owner").hole, 1); assert.equal(j("dig").nosrc, true);
  assert.equal(j("measure").leak, 1); assert.equal(j("prod").leak, 0);
});

t("悪い入力: 見つけただけの行は2つ目の手から先に着かない・漏れは作って3日を超えた行だけ（作ってすぐは途中）", () => {
  const old = itemJointsOf(item({ id: 1, owner: "" }), SRC(), NOW);
  const young = itemJointsOf(item({ id: 2, owner: "", created_at: daysAgo(LOOP_MIN_AGE_DAYS - 1) }), SRC(), NOW);
  for (const k of ["owner", "dig", "fix", "exam", "prod", "measure", "judge"] as const) { assert.equal(old.reach[k], false, k); assert.equal(young.reach[k], false, k); }
  const tb = loopTableOf([old, young]);
  const owner = tb.joints.find((x) => x.key === "owner")!;
  assert.equal(owner.prev, 2); assert.equal(owner.leak, 1); assert.equal(owner.young, 1); assert.equal(owner.reached, 0);
  assert.equal(tb.joints.find((x) => x.key === "fix")!.prev, 0, "前に着いていない行は次の分母に入らない");
});

t("一番漏れている手: 漏れの数が一番多い手（元なし・前が少ない手は入れない）・同じ数なら通った割合の低い方", () => {
  const rows = [
    ...Array.from({ length: 12 }, (_, i) => itemJointsOf(item({ id: 100 + i, stage: "on", commits: ["c" + i] }), SRC(), NOW)),
    ...Array.from({ length: 5 }, (_, i) => itemJointsOf(item({ id: 200 + i, commits: ["d" + i] }), SRC(), NOW)),
  ];
  const tb = loopTableOf(rows);
  const lk = leakiestJoint(tb)!;
  assert.equal(lk.key, "measure"); assert.equal(lk.leak, 12); assert.equal(lk.prev, 12);
  assert.equal(tb.joints.find((x) => x.key === "prod")!.leak, 5);
  assert.equal(leakiestJoint(tb, 13)?.key, "prod", "前が 13 未満の手は外れて次に漏れの多い本番反映（前 17）");
  assert.equal(leakiestJoint(loopTableOf([])), null);
});

t("朝の1行: 一番漏れている手の名と数・手が輪の順に並ぶ（見つけるは出さない・深く調べるは元なし）・組の印だけの行の数", () => {
  const rows = Array.from({ length: 12 }, (_, i) => itemJointsOf(item({ id: 300 + i, stage: "on", commits: ["e" + i], switch_name: "S" + i, exam_labels: ["rt-on-1226"] }), SRC({ runSwitchCount: new Map([["rt-on-1226", 323]]) }), NOW));
  const line = loopJointsLine(loopTableOf(rows), 30);
  assert.ok(line.includes("一番漏れているのは「本番で測る」"), line);
  assert.ok(line.includes("深く調べる 元なし"), line);
  assert.ok(line.includes("試験の印が全部 on の組だけ 12行"), line);
  assert.ok(line.includes("試験 12/12（記録の穴 12）"), line);
  const order = ["台帳（持ち主）", "深く調べる", "直す", "試験", "本番反映", "本番で測る", "強化（判定）"].map((ja) => line.indexOf(ja, line.indexOf("｜")));
  assert.ok(order.every((v, i) => v > 0 && (i === 0 || v > order[i - 1])), `並び ${order.join(",")}`);
  assert.equal(line.includes("見つける "), false);
});

t("分野ごと: 辞書の分野で割る（brain と ブレインは同じ分野・空は題から推す）・表の1行と detail の形", () => {
  const rows = [
    itemJointsOf(item({ id: 1, area: "brain" }), SRC(), NOW),
    itemJointsOf(item({ id: 2, area: "ブレイン" }), SRC(), NOW),
    itemJointsOf(item({ id: 3, area: "", title: "物件検索の第二希望" }), SRC(), NOW),
    itemJointsOf(item({ id: 4, area: "", title: "あいうえお" }), SRC(), NOW),
  ];
  const by = loopTablesByArea(rows);
  assert.equal(by.get("brain")?.n, 2);
  assert.equal(by.get("search")?.n, 1);
  assert.equal(by.get(null)?.n, 1);
  assert.ok(loopAreaLine("brain", by.get("brain")!).startsWith("- ブレイン 2行｜"));
  assert.ok(loopAreaLine(null, by.get(null)!).startsWith("- 分野なし 1行｜"));
  const d = loopJointsDetail(loopTableOf(rows), by, 30) as { version: string; n: number; joints: Record<string, { prev: number }>; areas: Record<string, { n: number }> };
  assert.equal(d.version, LOOP_JOINTS_VERSION); assert.equal(d.n, 4);
  assert.equal(d.joints.owner.prev, 4); assert.equal(d.areas.brain.n, 2); assert.equal(d.areas.none.n, 1);
});

t("本番で測る: 数（measured_after）がある時だけ着いた・measured_at だけの行（12/27 本番 79行＝数が無かった回）は着いていない", () => {
  assert.equal(itemJointsOf(item({ id: 1, stage: "on", measured_after: 71.1 }), SRC(), NOW).states.measure, "ok");
  assert.equal(itemJointsOf(item({ id: 2, stage: "on", measured_after: 0 }), SRC(), NOW).states.measure, "ok", "0 は数");
  assert.equal(itemJointsOf(item({ id: 3, stage: "on", measured_at: daysAgo(1) }), SRC(), NOW).states.measure, "no");
});

t("漏れの段の内訳: 未着手（順番待ち）と着手して止まった物を分ける・着手した行だけの表で一番を並べて出す", () => {
  const rows = [
    ...Array.from({ length: 20 }, (_, i) => itemJointsOf(item({ id: 400 + i, stage: "todo" }), SRC(), NOW)),
    ...Array.from({ length: 11 }, (_, i) => itemJointsOf(item({ id: 500 + i, stage: "on", commits: ["f" + i] }), SRC(), NOW)),
    ...Array.from({ length: 2 }, (_, i) => itemJointsOf(item({ id: 600 + i, stage: "building" }), SRC(), NOW)),
  ];
  const all = loopTableOf(rows);
  const fix = all.joints.find((x) => x.key === "fix")!;
  assert.equal(fix.leak, 22); assert.deepEqual(fix.leakByStage, { todo: 20, building: 2 });
  assert.equal(leakiestJoint(all)!.key, "fix");
  const started = loopTableOf(startedRows(rows));
  assert.equal(started.n, 13);
  assert.equal(leakiestJoint(started)!.key, "measure", "着手した行だけなら本番で測るが一番（11）");
  const line = loopJointsLine(all, 30, started);
  assert.ok(line.includes("漏れ 22（未着手 20・作り中 2）"), line);
  assert.ok(line.includes("着手した行（13）だけでは「本番で測る」（11 のうち 0＝0%・漏れ 11）"), line);
  assert.equal(STAGE_JA.todo, "未着手");
  const d = loopJointsDetail(all, loopTablesByArea(rows), 30, started) as { started: { n: number; leakiest: { key: string } } };
  assert.equal(d.started.n, 13); assert.equal(d.started.leakiest.key, "measure");
});

console.log(`loop-joints: ${ok} ok`);
