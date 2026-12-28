// 2026-12-23 W2（台帳 #1481）: 拡張の判定のサーバーの秒・近い番の意見の時間切れの日ごとの数え（ext-speed-daily.ts）
import assert from "node:assert/strict";
import { judgeSrvFromOneSend, judgeSrvFromApiWait, judgeSrvDaily, nearOpinionTimeoutDaily, nearOpinionClockDaily, overdueTimeoutDaily, stationExpectReadDaily, mapTreeReadDaily, extSpeedRows, extSpeedMorningLine } from "../ext-speed-daily";

let n = 0;
// 拡張 bulk-dl.js の実の形: "判定" + judgeMs + "s" + "(srv" + judgeSrvMs + "s)" + " 送り" …
assert.equal(judgeSrvFromOneSend("判定6.2s(srv5.6s) 送り1.0s"), 5600); n++;
assert.equal(judgeSrvFromOneSend("判定6.2s 送り1.0s"), null, "srv の無い古い版・失敗は数えない"); n++;
assert.equal(judgeSrvFromOneSend(null), null); n++;
// background.js の _apiWaitLine の実の形: name + " " + 秒 + "s " + 結果 + (srv ? " srv" + 秒 + "s" : "")・" | " でつなぐ
assert.deepEqual(judgeSrvFromApiWait("judge 6.2s ok srv5.6s | pending 3.1s ok | judge 9.0s timeout"), [5600], "時間切れの judge（srv 無し）と他の API は数えない"); n++;
assert.deepEqual(judgeSrvFromApiWait("customer 2.4s ok"), []); n++;

const rows = [
  { steps: [{ k: "dl:one_send_ms", d: "判定6.2s(srv5.0s) 送り1.0s" }, { k: "dl:one_send_ms", d: "判定7.0s(srv6.0s) 送り1.0s" }, { k: "dl:api_wait", d: "judge 7.1s ok srv6.0s" }] },
  { steps: [{ k: "dl:one_send_ms", d: "判定9.0s(srv8.0s) 送り1.0s" }, { k: "begin", d: "判定(srv99.0s)" }] },
  { steps: null },
];
const j = judgeSrvDaily(rows);
assert.equal(j.n, 3, "dl:one_send_ms の srv だけ（他の手の字は数えない）"); n++;
assert.equal(j.p50, 6000); n++;
assert.equal(j.max, 8000); n++;
assert.ok(j.p90 != null && j.p90 > 6000 && j.p90 <= 8000, "上位1割"); n++;
assert.equal(j.apiWaitN, 1); n++;

const near = nearOpinionTimeoutDaily(["timeout", "返信/promise_make:30:0.93|true", "-", null, undefined, "", "timeout"]);
assert.deepEqual(near, { total: 4, timeout: 2, share: 50 }, "nop の無い番は数えない・'-'（意見なし）は分母に入る"); n++;
assert.deepEqual(nearOpinionTimeoutDaily([]), { total: 0, timeout: 0, share: null }); n++;

const out = extSpeedRows(j, near);
assert.deepEqual(out.map((r) => r.metric), ["ext:judge_srv_ms", "ext:judge_srv_ms_p90", "brain:material_timeout:near_opinion"]); n++;
assert.equal(out[0].value, 6000); assert.equal(out[0].n, 3); assert.equal(out[2].value, 50); n++;
assert.deepEqual(extSpeedRows(judgeSrvDaily([]), nearOpinionTimeoutDaily([])), [], "数が無い日は行を作らない（0 と数えていないを混ぜない）"); n++;

const line = extSpeedMorningLine("2026-12-22", j, near, { judgeP50: 7000, nearShare: 20.6 });
assert.ok(line.includes("中央 6.0秒") && line.includes("前の日 7.0秒") && line.includes("50%") && line.includes("前の日 20.6%"), line); n++;
// 2026-12-23 統括役の決め: 期日超えの読みの時間切れ（material_marks.overdue_timeout・分母は digest.ci）
const od = overdueTimeoutDaily([
  { ci: "相談|0.8|-|1", mtk: "core_ledger,overdue_timeout" },
  { ci: "相談|0.8|-|1", mtk: "core_ledger" },
  { ci: "相談|0.8|-|1", mtk: null },
  { ci: null, mtk: "core_ledger" },            // 入口が回っていない番は分母に入れない
  { ci: null, mtk: "overdue_timeout_x,a" },    // 似た名前は数えない
  { ci: null, mtk: "a,overdue_timeout" },      // 印があれば ci が無くても分母に入れる
]);
assert.deepEqual(od, { total: 4, timeout: 2, share: 50 }); n++;
assert.deepEqual(overdueTimeoutDaily([]), { total: 0, timeout: 0, share: null }); n++;
{
  const zero = overdueTimeoutDaily([{ ci: "x", mtk: "a" }, { ci: "x", mtk: null }]);
  assert.ok(!extSpeedRows(null, null, { day: zero, live: false }).length, "印の出る版より前の日（切れた番0・前の日の行なし）は書かない"); n++;
  const r0 = extSpeedRows(null, null, { day: zero, live: true });
  assert.ok(r0.length === 1 && r0[0].metric === "brain:material_timeout:overdue" && r0[0].value === 0 && r0[0].n === 2, "前の日に行があれば 0% も書く"); n++;
  const r1 = extSpeedRows(null, null, { day: od, live: false });
  assert.ok(r1.length === 1 && r1[0].value === 50, "切れた番がある日は前の日が無くても書く"); n++;
  const l0 = extSpeedMorningLine("2026-12-23", null, null, {}, { day: zero, live: false });
  assert.ok(l0.includes("数え無し（印 overdue_timeout がまだ出ていない）"), l0); n++;
  const l1 = extSpeedMorningLine("2026-12-24", null, null, { overdueShare: 10 }, { day: od, live: true });
  assert.ok(l1.includes("期日超えの約束の読みの時間切れ 50%（2/4番・前の日 10%）"), l1); n++;
}
assert.deepEqual(extSpeedRows(j, near).map((r) => r.metric), ["ext:judge_srv_ms", "ext:judge_srv_ms_p90", "brain:material_timeout:near_opinion"], "期日超えを渡さない呼び方は前と同じ"); n++;

// 2026-12-26 作業員W1（台帳 #1789）: 時計だけの数（digest.noe）。今の brain:material_timeout:near_opinion の数は変わらない
{
  // 同じ1日の判断の記録を、#1789 の前（noe なし）と後（noe あり）の2通りで持つ。nop は同じ（brain-core は nop を変えない）
  const after = [
    { nop: "timeout", noe: "clock" }, { nop: "timeout", noe: "clock" }, { nop: "timeout", noe: "cut" }, { nop: "timeout", noe: "emb" }, { nop: "timeout", noe: "rpc" },
    { nop: "-|12", noe: null }, { nop: "返信/promise_make:30:0.93|30", noe: null }, { nop: "T2/A:property_send=40;R:relation=20|40", noe: null },
    { nop: null, noe: null }, { nop: "-|3", noe: "clock" }, // 意見を読まない番（数えない）・答えの番に紛れた noe（悪い入力＝数えない）
  ];
  const before = after.map((r) => ({ nop: r.nop, noe: null }));
  const nearBefore = nearOpinionTimeoutDaily(before.map((r) => r.nop)), nearAfter = nearOpinionTimeoutDaily(after.map((r) => r.nop));
  assert.deepEqual(nearAfter, nearBefore, "near_opinion の数は nop だけ＝noe があっても同じ"); n++;
  assert.deepEqual(nearAfter, { total: 9, timeout: 5, share: 55.6 }); n++;
  const clock = nearOpinionClockDaily(after);
  assert.equal(clock.total, nearAfter.total, "分母は near_opinion と同じ"); n++;
  assert.deepEqual({ timeout: clock.ends.timeout, clock: clock.ends.clock, noMark: clock.ends.noMark, nullBy: clock.ends.nullBy, share: clock.share, live: clock.live },
    { timeout: 5, clock: 2, noMark: 0, nullBy: { cut: 1, sit: 0, emb: 1, rpc: 1, err: 0, unk: 0 }, share: 22.2, live: true }, "時計 2/9・空 3（cut・emb・rpc）"); n++;
  const oldRows = extSpeedRows(j, nearBefore, null);
  const newRows = extSpeedRows(j, nearAfter, null, clock);
  assert.deepEqual(newRows.filter((r) => r.metric !== "brain:material_timeout:near_opinion_clock"), oldRows, "時計の行を足しても、今までの行は1字も同じ（near_opinion の値・n・detail）"); n++;
  const cr = newRows.find((r) => r.metric === "brain:material_timeout:near_opinion_clock");
  assert.ok(cr && cr.value === 22.2 && cr.n === 9 && (cr.detail as { clock: number }).clock === 2 && (cr.detail as { timeout: number }).timeout === 5, JSON.stringify(cr)); n++;
  assert.deepEqual(newRows.map((r) => r.metric), ["ext:judge_srv_ms", "ext:judge_srv_ms_p90", "brain:material_timeout:near_opinion", "brain:material_timeout:near_opinion_clock"]); n++;
  // 前の記録だけの日（noe 0）: 時計の行は書かない・朝の1行は今までと1字も同じ
  const pre = nearOpinionClockDaily(before);
  assert.ok(pre.share === null && !pre.live && pre.ends.noMark === 5, "印の無い時間切れが残る日は数えない"); n++;
  assert.deepEqual(extSpeedRows(j, nearBefore, null, pre), oldRows, "前の記録だけの日は行が増えない"); n++;
  assert.equal(extSpeedMorningLine("2026-12-25", j, nearBefore, { nearShare: 60 }, null, pre), extSpeedMorningLine("2026-12-25", j, nearBefore, { nearShare: 60 }), "前の記録だけの日の朝の1行は今までと同じ"); n++;
  // 出しの日（前の記録と後の記録が混ざる）: 時計の行は書かない（"0" と「数えていない」を混ぜない）・朝の1行に印なしの数
  const mixed = nearOpinionClockDaily([...after, { nop: "timeout", noe: null }]);
  assert.ok(mixed.share === null && mixed.live && mixed.ends.noMark === 1, JSON.stringify(mixed)); n++;
  assert.ok(!extSpeedRows(null, nearOpinionTimeoutDaily([...after.map((r) => r.nop), "timeout"]), null, mixed).some((r) => r.metric === "brain:material_timeout:near_opinion_clock"), "混ざった日は時計の行なし"); n++;
  const lm = extSpeedMorningLine("2026-12-26", null, nearOpinionTimeoutDaily([...after.map((r) => r.nop), "timeout"]), {}, null, mixed);
  assert.ok(lm.includes("うち時計 数え無し（印 noe の無い時間切れ 1番）"), lm); n++;
  // 時間切れ 0 の日は時計も 0%（本当の 0）
  const none = nearOpinionClockDaily([{ nop: "-|12" }, { nop: "返信:5:1|5" }]);
  assert.ok(none.share === 0 && extSpeedRows(null, null, null, none).some((r) => r.metric === "brain:material_timeout:near_opinion_clock" && r.value === 0), JSON.stringify(none)); n++;
  // 朝の1行（時計と空の理由・前の日）・知らない語は「印の付け忘れ」
  const l2 = extSpeedMorningLine("2026-12-27", null, nearAfter, { nearShare: 50, nearClockShare: 30 }, null, clock);
  assert.ok(l2.includes("近い番の意見の時間切れ 55.6%（5/9番・前の日 50%）・うち時計 22.2%（2番・前の日 30%）・読みが空 3番（申込の線 1・状況の文 0・埋め込み 1・近さの引き 1・例外 0）"), l2); n++;
  const odd = nearOpinionClockDaily([{ nop: "timeout", noe: "zzz" }, { nop: "-|1" }]);
  assert.ok(odd.ends.nullBy.unk === 1 && extSpeedMorningLine("d", null, nearOpinionTimeoutDaily(["timeout", "-|1"]), {}, null, odd).includes("印の付け忘れ 1"), JSON.stringify(odd)); n++;
}
// 2026-12-28 作業員W1（#1964・STATION_EXPECT_LINE 既定 off）: 駅の想定の表の読み（digest.sxt＝"<ms か c>|<1|0>"・時間切れは mtk の station_expect_timeout）
{
  const sx = stationExpectReadDaily([
    { sxt: "120|1", mtk: "route_strategy,station_expect" }, { sxt: "80|1" }, { sxt: "c|1" }, { sxt: "c|0" },
    { sxt: "1500|0", mtk: "x,station_expect_timeout" }, { sxt: "" }, { sxt: null }, { sxt: "x|1" }, { mtk: "station_expect_timeout" },
  ]);
  assert.deepEqual(sx, { total: 5, timeout: 1, share: 20, fresh: 3, cached: 2, ok: 3, p50: sx.p50, max: 1500 }, JSON.stringify(sx)); n++;
  assert.ok(sx.p50 != null && sx.p50 >= 80 && sx.p50 <= 1500, "中央は DB を読んだ番だけ（置いていた答え c は数えない）"); n++;
  const none = stationExpectReadDaily([{ mtk: "a" }, { sxt: "" }]);
  assert.deepEqual([none.total, none.share, none.p50, none.max], [0, null, null, null], "sxt の無い日は数え無し"); n++;
  // 行と朝の1行: sxt の無い日は今までと1字も同じ・ある日だけ足す
  const jd = judgeSrvDaily([]), nd = nearOpinionTimeoutDaily([]);
  assert.deepEqual(extSpeedRows(jd, nd, null, null, none), extSpeedRows(jd, nd, null, null), "数え無しの日は行を足さない"); n++;
  const rows = extSpeedRows(jd, nd, null, null, sx);
  assert.deepEqual(rows.map((r) => [r.metric, r.value, r.n]), [["brain:material_timeout:station_expect", 20, 5]]); n++;
  assert.ok(!JSON.stringify(rows).includes("|"), "行に digest の欄の生の値を入れない"); n++;
  assert.equal(extSpeedMorningLine("d", jd, nd, {}, null, null, none), extSpeedMorningLine("d", jd, nd, {}, null, null), "数え無しの日の朝の1行は今までと同じ"); n++;
  const ml = extSpeedMorningLine("d", jd, nd, { stationExpectShare: 10 }, null, null, sx);
  assert.ok(ml.endsWith(`／駅の想定の表の読みの時間切れ 20%（1/5番・前の日 10%・DB を読んだ 3番の中央 ${sx.p50}ms・最長 1500ms・置いた答え 2番）`), ml); n++;
}
// 2026-12-28 作業員W1（#2004 ④・MAP_TREE_LINE 既定 off）: 地図の木の読み（digest.mtt・時間切れは mtk の map_tree_timeout）＝駅の想定と同じ数え方・印は別
{
  const mt = mapTreeReadDaily([
    { mtt: "300|1", mtk: "map_tree" }, { mtt: "c|1" }, { mtt: "1500|0", mtk: "map_tree_timeout" }, { mtt: "1500|0", mtk: "station_expect_timeout" }, { mtt: "" }, { mtk: "map_tree_timeout" },
  ]);
  assert.deepEqual([mt.total, mt.timeout, mt.share, mt.fresh, mt.cached, mt.ok, mt.max], [4, 1, 25, 3, 1, 2, 1500], JSON.stringify(mt)); n++;
  assert.equal(stationExpectReadDaily([{ sxt: "1500|0", mtk: "map_tree_timeout" }]).timeout, 0, "駅の想定は木の節の時間切れを数えない"); n++;
  const jd = judgeSrvDaily([]), nd = nearOpinionTimeoutDaily([]);
  const none = mapTreeReadDaily([{ mtk: "a" }]);
  assert.deepEqual(extSpeedRows(jd, nd, null, null, null, none), extSpeedRows(jd, nd, null, null), "数え無しの日は行を足さない"); n++;
  assert.deepEqual(extSpeedRows(jd, nd, null, null, null, mt).map((r) => [r.metric, r.value, r.n]), [["brain:material_timeout:map_tree", 25, 4]]); n++;
  assert.equal(extSpeedMorningLine("d", jd, nd, {}, null, null, null, none), extSpeedMorningLine("d", jd, nd, {}, null, null), "数え無しの日の朝の1行は今までと同じ"); n++;
  const ml = extSpeedMorningLine("d", jd, nd, { mapTreeShare: 5 }, null, null, null, mt);
  assert.ok(ml.endsWith(`／地図の木の読みの時間切れ 25%（1/4番・前の日 5%・DB を読んだ 3番の中央 ${mt.p50}ms・最長 1500ms・置いた答え 1番）`), ml); n++;
}
console.log(`ext-speed-daily: ${n} 通り OK`);
