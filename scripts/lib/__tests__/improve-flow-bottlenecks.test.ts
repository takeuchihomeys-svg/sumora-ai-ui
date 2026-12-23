// scripts/lib/__tests__/improve-flow-bottlenecks.test.ts — 改善の流れの詰まりの判定（KB 9e0ef8e5・12/23 の実物の4つが赤になるか）
//   実行: npx tsx scripts/lib/__tests__/improve-flow-bottlenecks.test.ts
import assert from "node:assert/strict";
import { judgeFlow, flowMorningLines, flowLedgerTitle, IMPROVE_FLOW_BOTTLENECKS, type FlowFacts } from "../improve-flow-bottlenecks";

let ok = 0;
const t = (name: string, fn: () => void) => { fn(); ok++; void name; };
const NOW = Date.parse("2026-12-23T02:00:00Z"); // JST 12/23 11:00
const green: FlowFacts = {
  nowMs: NOW,
  watch: { day: "2026-12-23", mode: "dry", names: 32, judged: 9 },
  tablePct: 32,
  exam: { fileLabels: ["a", "b"], dbLabels: ["a", "b"], noKeyLines: 0 },
  yuma: { names: [], turns7d: 0 },
  pctLong: { pct10: [], pct50: [] },
  runners: [{ name: "run.lock", exists: true, beatAgeMin: 0 }, { name: "run-remote-1.lock", exists: true, beatAgeMin: 1 }, { name: "run-remote-2.lock", exists: true, beatAgeMin: 1 }],
  offBacklog: { now: 140, weekAgo: 159 },
  lastBrainExamAt: "2026-12-22T14:00:00Z",
};
const st = (f: FlowFacts, id: string) => judgeFlow(f).find((r) => r.id === id)!;

t("全部そろえば全部緑", () => assert.deepEqual(judgeFlow(green).filter((r) => r.state !== "ok").map((r) => r.id), []));
t("id は重ならない（朝の1枚と台帳の題の鍵）", () => assert.equal(new Set(IMPROVE_FLOW_BOTTLENECKS.map((r) => r.id)).size, IMPROVE_FLOW_BOTTLENECKS.length));
// 12/23 の実物 ①: ROLLOUT_WATCH が env に無く、見張りが一度も判断していなかった（表の pct は32本）
t("実物①: 見張りの記録が無く表に pct がある＝赤", () => assert.equal(st({ ...green, watch: { day: null, mode: null, names: null, judged: null } }, "watch_running").state, "bad"));
t("見張りの記録が2日前＝赤", () => assert.equal(st({ ...green, watch: { ...green.watch, day: "2026-12-21" } }, "watch_running").state, "bad"));
t("見張りが表の pct を見ていない（見た0本）＝赤", () => assert.equal(st({ ...green, watch: { ...green.watch, names: 0 } }, "watch_running").state, "bad"));
t("見張りの形が off＝赤", () => assert.equal(st({ ...green, watch: { ...green.watch, mode: "off" } }, "watch_running").state, "bad"));
t("昨日の夜の記録（JST の前の日）は緑", () => assert.equal(st({ ...green, watch: { ...green.watch, day: "2026-12-22" } }, "watch_running").state, "ok"));
// 12/23 の実物 ②: 鍵の無い係が流した結果が DB に残らなかった
t("実物②: DB に無い結果がある＝赤", () => { const r = st({ ...green, exam: { fileLabels: ["a", "w1-holdnew-tsc1"], dbLabels: ["a"], noKeyLines: 0 } }, "exam_results_in_db"); assert.equal(r.state, "bad"); assert.ok(r.why.includes("w1-holdnew-tsc1")); });
t("係の記録に「DBには残せません」＝赤", () => assert.equal(st({ ...green, exam: { ...green.exam, noKeyLines: 3 } }, "exam_results_in_db").state, "bad"));
// 12/23 の実物 ③: YUMA の会話が 11/10 から0番なのに段 yuma が残っていた
t("実物③: YUMA の会話0で段 yuma がある＝赤", () => assert.equal(st({ ...green, yuma: { names: ["PREF_MAP_BRAIN"], turns7d: 0 } }, "yuma_gate_dead").state, "bad"));
t("YUMA の会話があれば段 yuma は緑", () => assert.equal(st({ ...green, yuma: { names: ["PREF_MAP_BRAIN"], turns7d: 3 } }, "yuma_gate_dead").state, "ok"));
// 12/23 の実物 ④: レーン2の鍵の鼓動が9123分前
t("実物④: 係の鼓動が古い・鍵が無い＝赤", () => {
  const r = st({ ...green, runners: [{ name: "run.lock", exists: true, beatAgeMin: 0 }, { name: "run-remote-1.lock", exists: true, beatAgeMin: 0 }, { name: "run-remote-2.lock", exists: true, beatAgeMin: 9123 }] }, "runners_alive");
  assert.equal(r.state, "bad"); assert.ok(r.why.includes("9123"));
  assert.equal(st({ ...green, runners: [{ name: "run.lock", exists: false, beatAgeMin: null }] }, "runners_alive").state, "bad");
});
t("係の鍵を読めない（このPCでない）は？", () => assert.equal(st({ ...green, runners: [] }, "runners_alive").state, "unknown"));
t("作ったまま off が減っていない＝赤（12/23 は 155→159）", () => assert.equal(st({ ...green, offBacklog: { now: 159, weekAgo: 155 } }, "off_backlog_shrinking").state, "bad"));
t("山の数が無いと？", () => assert.equal(st({ ...green, offBacklog: { now: 159, weekAgo: null } }, "off_backlog_shrinking").state, "unknown"));
t("pct:10・pct:50 の長居＝赤", () => { assert.equal(st({ ...green, pctLong: { pct10: ["X"], pct50: [] } }, "pct10_long").state, "bad"); assert.equal(st({ ...green, pctLong: { pct10: [], pct50: ["Y"] } }, "pct50_long").state, "bad"); });
t("ブレインの試験が36時間より前＝赤", () => assert.equal(st({ ...green, lastBrainExamAt: "2026-12-21T13:00:00Z" }, "brain_exam_nightly").state, "bad"));
t("朝の1枚: 赤の数と次の一手が出る", () => {
  const lines = flowMorningLines(judgeFlow({ ...green, yuma: { names: ["A"], turns7d: 0 } }));
  assert.ok(lines[0].includes("赤 1/"));
  assert.ok(lines.some((l) => l.startsWith("- 赤｜段 yuma") && l.includes("→ 4704e294")));
});
t("台帳の題は毎朝同じ（理由の数で変わらない）", () => { const r = st({ ...green, offBacklog: { now: 159, weekAgo: 155 } }, "off_backlog_shrinking"); assert.equal(flowLedgerTitle(r), "改善の流れの詰まり: 作ったまま off の山が1週間で減っている"); });
console.log(`improve-flow-bottlenecks ok ${ok}`);
