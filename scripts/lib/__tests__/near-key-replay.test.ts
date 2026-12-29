// scripts/lib/__tests__/near-key-replay.test.ts — ⓪ の鍵の当てはめ（#2064・LLM 0・DB 0・作りの行と小さな埋め込みで）
import assert from "node:assert/strict";
import {
  B1_W, FAMILIES, agreeOf, b2TextOf, buttonLabelOf, buttonOfKey, chooseOnFit, chosenMd, diffCI, eligible, evalIndexOf, fillTo, graspLineOf, graspLiteOfNames,
  inBandFidelityOf, k3KeyOf, kindLabelOf, mapHitsOf, nearList, prevGraspOf, prodInBandOf, prodRowsOf, rankBy, replayAll, slowSetOf, statsOf, tableMd, visibleFromMs, TABLE_ORDER,
  type GraspLite, type ReplayTurn, type TurnScore,
} from "../near-key-replay";

let pass = 0, fail = 0;
const t = (name: string, f: () => void) => { try { f(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}: ${(e as Error).message}`); } };
const H = 3_600_000, D = 86_400_000, MIN = 60_000;
const jst = (iso: string) => Date.parse(`${iso}+09:00`);

// ─── 前の番の読み ─────────────────────────────────────────────
t("前の番の読み: その番の通より前に作られ・読んだ通が2分より前の一番新しい判断", () => {
  const at = jst("2026-12-10T12:00:00");
  const ds = [
    { createdMs: at - 3 * H, msgMs: at - 3 * H, g: { cp: "viewing" } },
    { createdMs: at - 1 * H, msgMs: at - 1 * H - MIN, g: { cp: "applying", sig: "strong" } },
    { createdMs: at + MIN, msgMs: at - 30_000, g: { cp: "late" } }, // その番の後に作られた＝⓪ の時には無い
    { createdMs: at - 30_000, msgMs: at - 60_000, g: { cp: "same_burst" } }, // 読んだ通が2分の内＝その番の読み
  ];
  const p = prevGraspOf(ds, at);
  assert.deepEqual(p?.g, { cp: "applying", sig: "strong" });
  assert.equal(p?.ageH, 1);
});
t("前の番の読み: 14日より前は使わない・一番新しい判断に欄が無ければ古い物で埋めない", () => {
  const at = jst("2026-12-20T12:00:00");
  assert.equal(prevGraspOf([{ createdMs: at - 15 * D, msgMs: null, g: { cp: "viewing" } }], at), null);
  assert.equal(prevGraspOf([{ createdMs: at - 3 * H, msgMs: null, g: { cp: "viewing" } }, { createdMs: at - 1 * H, msgMs: null, g: null }], at), null);
  assert.equal(prevGraspOf([], at), null);
});
t("grasp.f の名前の形から札だけ（字でない・空は入れない）", () => {
  assert.deepEqual(graspLiteOfNames({ checkpoint_stage: "viewing", purchase_signal: "soft", emotion: " ", customer_intent: 3, brief: "x" }), { cp: "viewing", sig: "soft" });
  assert.equal(graspLiteOfNames({ brief: "x" }), null);
  assert.equal(graspLiteOfNames(null), null);
});
t("B2 の1行は段階・温度感の札だけ（意図は入れない）・無ければ v2 のまま", () => {
  const g: GraspLite = { cp: "viewing", sig: "strong", emo: "前向き", intent: "question" };
  assert.equal(graspLineOf(g), "前の番の読み: 段の点検=viewing・買う気=strong・気持ち=前向き");
  assert.equal(b2TextOf("場面: ack", g), "場面: ack\n前の番の読み: 段の点検=viewing・買う気=strong・気持ち=前向き");
  assert.equal(b2TextOf("場面: ack", { intent: "question" }), "場面: ack");
  assert.equal(b2TextOf("場面: ack", null), "場面: ack");
});
t("一致の数・K3 の鍵（把握か駅が無ければ null）", () => {
  assert.equal(agreeOf({ cp: "a", sig: "b", emo: "c" }, { cp: "a", sig: "x", emo: "c" }), 2);
  assert.equal(agreeOf({ cp: "a" }, null), 0);
  assert.equal(agreeOf({ sig: "b" }, { cp: "a", sig: "b" }), 1);
  assert.equal(k3KeyOf({ cp: "v", sig: "s" }, "interested", null), "v|-|s|interested|-");
  assert.equal(k3KeyOf({ cp: "v" }, null, "s1"), null);
  assert.equal(k3KeyOf(null, "interested", "s1"), null);
});

// ─── 表が引ける時刻・候補の条件 ─────────────────────────────────
t("表は毎晩 01:50（JST）に作る＝送信の後の最初の 01:50 から引ける", () => {
  assert.equal(visibleFromMs({ atMs: jst("2026-12-28T09:55:00"), sendMs: jst("2026-12-28T10:00:00") }, "nightly"), jst("2026-12-29T01:50:00"));
  assert.equal(visibleFromMs({ atMs: jst("2026-12-28T00:55:00"), sendMs: jst("2026-12-28T01:00:00") }, "nightly"), jst("2026-12-28T01:50:00"));
  assert.equal(visibleFromMs({ atMs: jst("2026-12-28T00:55:00"), sendMs: jst("2026-12-28T01:50:00") }, "nightly"), jst("2026-12-28T01:50:00"));
  assert.equal(visibleFromMs({ atMs: jst("2026-12-28T09:55:00"), sendMs: jst("2026-12-28T10:00:00") }, "none"), jst("2026-12-28T10:00:00"));
  assert.equal(visibleFromMs({ atMs: jst("2026-12-28T09:55:00"), sendMs: Number.NaN }, "none"), jst("2026-12-28T09:55:00"));
});

const V = (c: number): Float32Array => new Float32Array([c, Math.sqrt(Math.max(0, 1 - c * c)), 0, 0]);
const base = (o: Partial<ReplayTurn> & { conv: string; atMs: number }): ReplayTurn => ({
  pc: null, sendMs: o.atMs + 5 * MIN, focus: "answer", promise: false, route: "reply", aix: null, picker: null, shape: "R", turn: "reply",
  node: null, sub: null, gNow: null, gPrev: null, gPrevAgeH: null, frAct: "reply:answer", frScope: "in", frWriter: "sure", ...o,
});

t("候補の条件: 同じ会話・同じお客様・後の番・まだ表に無い番は引かない", () => {
  const q = base({ conv: "q0000000", pc: "p0000001", atMs: jst("2026-12-28T15:00:00") });
  const rows: ReplayTurn[] = [
    q,
    base({ conv: "q0000000", atMs: jst("2026-12-20T12:00:00") }), // 同じ会話
    base({ conv: "c0000002", pc: "p0000001", atMs: jst("2026-12-20T12:00:00") }), // 同じお客様
    base({ conv: "c0000003", atMs: jst("2026-12-29T12:00:00") }), // 後の番
    base({ conv: "c0000004", atMs: jst("2026-12-28T10:00:00") }), // 今日の送信＝今夜の表まで無い
    base({ conv: "c0000005", atMs: jst("2026-12-27T10:00:00") }), // 引ける
  ];
  const ok = rows.map((_, j) => eligible(rows, 0, j, "nightly"));
  assert.deepEqual(ok, [false, false, false, false, false, true]);
  assert.equal(eligible(rows, 0, 4, "none"), true); // 送信の時刻だけなら引ける
});
t("近い番は距離の近い順・線の外は入れない・埋め込みの無い行は飛ばす", () => {
  const vecs = [V(1), V(0.9), V(0.75), null, V(0.95)];
  const xs = nearList(V(1), [1, 2, 3, 4], vecs, 0.2);
  assert.deepEqual(xs.map((x) => x.j), [4, 1]);
  assert.ok(Math.abs(xs[0].d - 0.05) < 1e-6);
});
t("票の並び: 重みの多い順・同じ重みは先に出た方・null の札は数えない", () => {
  const lab = ["a", "b", null, "b", "a", "c"];
  assert.deepEqual(rankBy([0, 1, 2, 3, 4, 5].map((j) => ({ j, w: 1 })), (j) => lab[j]), ["a", "b", "c"]);
  assert.deepEqual(rankBy([{ j: 5, w: 0.6 }, { j: 0, w: 0.3 }, { j: 1, w: 0.3 }], (j) => lab[j]), ["c", "a", "b"]);
  assert.deepEqual(fillTo(["x"], ["y", "x", "z", "w"], 3), ["x", "y", "z"]);
});
t("票の鍵 → ボタンの粒・札の決まり", () => {
  assert.equal(buttonOfKey("AIX:property_send/second"), "aix:property_send");
  assert.equal(buttonOfKey("AIX:estimate_sheet"), "aix:estimate_sheet");
  assert.equal(buttonOfKey("返信:promise_make"), "reply");
  assert.equal(buttonOfKey(null), null);
  const r = base({ conv: "c1", atMs: 0 });
  assert.equal(kindLabelOf({ ...r, frAct: null, route: "aix", aix: "property_send" }), "aix:property_send");
  assert.equal(kindLabelOf({ ...r, frAct: null }), null); // 記録に無い返信の行は返信の型を数えない
  assert.equal(buttonLabelOf({ ...r, frAct: null }), "reply");
  assert.equal(buttonLabelOf({ ...r, frAct: "aix:estimate_sheet" }), "aix:estimate_sheet");
});
t("比べる番: 本線・v2・記録に結んだ竹内さんの番（scope in・sure）だけ", () => {
  const rows: ReplayTurn[] = [
    base({ conv: "c1", atMs: 1 }), base({ conv: "c2", atMs: 2, turn: "followup" }), base({ conv: "c3", atMs: 3 }),
    base({ conv: "c4", atMs: 4, frAct: null }), base({ conv: "c5", atMs: 5, frScope: "post_apply" }), base({ conv: "c6", atMs: 6, frWriter: "other" }),
  ];
  const e = evalIndexOf(rows, [V(1), V(1), null, V(1), V(1), V(1)]);
  assert.deepEqual(e.idx, [0]);
  assert.deepEqual(e.pick.skipped, { notMain: 1, noV2: 1, noLink: 1, outScope: 1, notSure: 1 });
});

// ─── 当てはめの通し（作りの 51番）───────────────────────────────
// 問いの番は c=1 の向き。返信の番 30（距離 0.01〜0.05・駅 proposing）と AIX の番 20（距離 0.21〜0.25・前の番の読みが問いと同じ・駅 interested）
const T0 = jst("2026-10-01T12:00:00");
const G: GraspLite = { cp: "viewing", sig: "strong", emo: "前向き" };
const GN: GraspLite = { cp: "viewing", sig: "strong", intent: "question" };
function scenario(): { rows: ReplayTurn[]; vecs: Float32Array[] } {
  const rows: ReplayTurn[] = [], vecs: Float32Array[] = [];
  for (let k = 0; k < 30; k++) {
    rows.push(base({ conv: `r${String(k).padStart(7, "0")}`, pc: `pr${k}`, atMs: T0 + k * D, node: "proposing", gPrev: { cp: "hearing", sig: "soft", emo: "普通" }, gNow: { cp: "hearing", sig: "soft", intent: "chat" } }));
    vecs.push(V(0.99 - k * (0.04 / 29)));
  }
  for (let k = 0; k < 20; k++) {
    rows.push(base({
      conv: `a${String(k).padStart(7, "0")}`, pc: `pa${k}`, atMs: T0 + (30 + k) * D, route: "aix", aix: "property_send", picker: null, focus: "propose", shape: "A",
      frAct: "aix:property_send", node: "interested", sub: "s1", gPrev: G, gNow: GN,
    }));
    vecs.push(V(0.79 - k * (0.04 / 19)));
  }
  rows.push(base({ conv: "qqqqqqqq", pc: "pq", atMs: T0 + 60 * D, route: "aix", aix: "property_send", focus: "propose", shape: "A", frAct: "aix:property_send", node: "interested", sub: "s1", gPrev: G, gNow: GN }));
  vecs.push(V(1));
  return { rows, vecs };
}
const lastOf = (scores: TurnScore[]) => scores.filter((s) => s.conv === "qqqqqqqq");
t("通し: A（線 0.2）は近い返信の番だけ＝返信・B1 は w が大きいと前の番の読みが同じ AIX の番が上へ", () => {
  const { rows, vecs } = scenario();
  const r = replayAll(rows, { v2: vecs });
  const [q] = lastOf(r.scores);
  assert.ok(q, "問いの番がある");
  assert.equal(q.truth.button, "aix:property_send");
  assert.equal(q.pred.A.covered, true);
  assert.equal(q.pred.A.button, "reply");
  assert.equal(q.pred.W0.button, "reply"); // 線 0.3 の頭 40（距離の順）＝返信 30・AIX 10
  assert.equal(q.pred[`B1@${B1_W[2]}`].button, "aix:property_send"); // 0.1×一致3 で AIX の 20番が先頭へ＝20 対 20 の同数は先に出た AIX
  assert.equal(q.pred[`B1@${B1_W[0]}`].button, "reply"); // 0.02×3 では返信の番の方が近い
  assert.equal(q.pred.M.button, "reply"); // 駅＋細かい状態 0.15 でも返信の番の方が点が高い
  assert.equal(q.pred.C.node, "proposing"); // 近い番の多数の駅
  assert.equal(q.pred.A.node, "proposing");
  assert.equal(q.pred.M.node, undefined); // M は今の番の駅を使う＝⓪ の駅として数えない
  assert.equal(q.pred.K3now.covered, true); // 今の番の把握＋駅＋細かい状態が同じ AIX の番 20
  assert.equal(q.pred.K3now.button, "aix:property_send");
  assert.equal(q.pred.K3prev.covered, true);
  assert.equal(q.pred.K3prev.button, "aix:property_send");
  assert.equal(q.pred.A0.button, "reply"); // 前の番の多さ（返信 30・AIX 20）
  assert.equal(q.pred.always_reply.button, "reply");
  assert.equal(q.pred.A.shape, "R");
  assert.equal(q.pred[`B1@${B1_W[2]}`].shape, "A");
  // 返信の型の上位3 は返信の番でだけ数える（この番は AIX）
  const s = statsOf([q], `B1@${B1_W[2]}`);
  assert.equal(s.m1, 100); assert.equal(s.m2, 100); assert.equal(s.m3, null); assert.equal(s.m5, null);
  const sa = statsOf([q], "A");
  assert.equal(sa.m1, 0); assert.equal(sa.m2, 0); assert.equal(sa.m5, 0); assert.equal(sa.m5n, 1);
});
t("通し: B3 は文の票と遅い鍵の票を β で混ぜる（同じ重みは文の票が先）", () => {
  const { rows, vecs } = scenario();
  const [q] = lastOf(replayAll(rows, { v2: vecs }).scores);
  const slow = slowSetOf(rows, rows.length - 1, rows.map((_, j) => j).filter((j) => j < rows.length - 1).reverse(), 5);
  assert.equal(slow?.length, 20); // 段の点検|買う気|気持ち が同じ AIX の番
  assert.equal(q.pred["B3@0.5"].button, "reply"); // 0.5 対 0.5 の同数＝文の票（返信）が先
  assert.equal(q.pred["B3@0.2"].button, "reply");
});
t("通し: 意見が出ない番（5件より少ない）は A0 で埋め・出た番に数えない", () => {
  const { rows, vecs } = scenario();
  const r = replayAll(rows, { v2: vecs });
  const first = r.scores[0];
  assert.equal(first.pred.A.covered, false);
  assert.equal(first.pred.A.button, first.pred.A0.button);
  assert.equal(r.pick.n, 51);
  assert.ok(r.methods.includes("K3prev") && r.methods.includes("C") && r.methods.includes("B3@0.3"));
  assert.ok(!r.methods.includes("B2")); // B2 の埋め込みが無い晩は出さない
});
t("通し: B2・Are は渡した埋め込みで A と同じ形に引く", () => {
  const { rows, vecs } = scenario();
  // B2 の埋め込み: AIX の番を問いに近く（前の番の読みの1行が同じ＝近くなる想定）
  const b2 = vecs.map((v, j) => (rows[j].route === "aix" ? V(0.97) : V(0.5)));
  const r = replayAll(rows, { v2: vecs, re: vecs, b2 });
  const [q] = lastOf(r.scores);
  assert.equal(q.pred.Are.button, q.pred.A.button);
  assert.equal(q.pred.B2.button, "aix:property_send");
});
t("lag: 今日の送信の番は nightly では引けず none では引ける", () => {
  const { rows, vecs } = scenario();
  const qAt = rows[rows.length - 1].atMs;
  // 問いの1時間前に送った AIX の番を 35 足す（距離 0.001＝線 0.2 の頭 40 は この 35 と返信の 5）
  for (let k = 0; k < 35; k++) { rows.splice(rows.length - 1, 0, base({ conv: `t${String(k).padStart(7, "0")}`, pc: `pt${k}`, atMs: qAt - 2 * H, sendMs: qAt - H, route: "aix", aix: "estimate_sheet", focus: "propose", frAct: "aix:estimate_sheet", shape: "A" })); vecs.splice(vecs.length - 1, 0, V(0.999)); }
  const night = lastOf(replayAll(rows, { v2: vecs }, { lag: "nightly", minN: 5, boot: 10, seed: 1 }).scores)[0];
  const none = lastOf(replayAll(rows, { v2: vecs }, { lag: "none", minN: 5, boot: 10, seed: 1 }).scores)[0];
  assert.equal(night.pred.A.button, "reply");
  assert.equal(none.pred.A.button, "aix:estimate_sheet");
});

// ─── 数える・選ぶ ─────────────────────────────────────────────
const sc = (conv: string, group: "fit" | "hold", truth: string, preds: Record<string, { button: string; kind3?: string[] }>): TurnScore => ({
  conv, group, atMs: 0,
  truth: { button: truth.startsWith("aix:") ? truth : "reply", path: truth.startsWith("aix:") ? "aix" : "reply", kind: truth, shape: null, node: null },
  pred: Object.fromEntries(Object.entries(preds).map(([id, p]) => [id, { covered: true, button: p.button, path: p.button.startsWith("aix:") ? "aix" : "reply", kind3: p.kind3 ?? [], shape: null }])),
});
t("数える: 一手の一致・AIX の拾い・返信の型の上位3（返信の番だけ）", () => {
  const xs = [
    sc("c1", "fit", "aix:property_send", { A: { button: "reply" }, X: { button: "aix:estimate_sheet" } }),
    sc("c2", "fit", "reply:promise", { A: { button: "reply", kind3: ["reply:promise"] }, X: { button: "reply", kind3: ["aix:property_send"] } }),
  ];
  const a = statsOf(xs, "A"), x = statsOf(xs, "X");
  assert.deepEqual([a.m1, a.m2, a.m2x, a.m3], [50, 0, 0, 100]);
  assert.deepEqual([x.m1, x.m2, x.m2x, x.m3], [50, 100, 0, 0]);
  const d = diffCI(xs, "X", "A", "m3", 50, 1);
  assert.equal(d.diff, -100); assert.equal(d.worse, 1);
});
t("選ぶ: 返信の型の上位3 が A より下がる物は一手の一致が高くても選ばない", () => {
  const ids = FAMILIES.B1;
  const mk = (kHit: boolean, bHit: boolean) => ({ button: bHit ? "aix:property_send" : "reply", kind3: kHit ? ["reply:promise"] : [] });
  const xs: TurnScore[] = [];
  for (let k = 0; k < 4; k++) {
    xs.push(sc(`f${k}`, "fit", "aix:property_send", { A: mk(true, false), [ids[0]]: mk(true, false), [ids[1]]: mk(true, true), [ids[2]]: mk(true, true) }));
    xs.push(sc(`g${k}`, "fit", "reply:promise", { A: mk(true, false), [ids[0]]: mk(true, false), [ids[1]]: mk(true, false), [ids[2]]: mk(false, false) }));
  }
  assert.equal(chooseOnFit(xs, ids).id, ids[1]); // ids[2] は一手の一致が同じでも上位3 が下がる
  const md = chosenMd(xs);
  assert.ok(md.includes(ids[1]));
});
t("表: 方法の名前と数だけ（会話 id を出さない）", () => {
  const { rows, vecs } = scenario();
  const r = replayAll(rows, { v2: vecs });
  const md = tableMd(r.scores, TABLE_ORDER, { title: "作り", boot: 20, seed: 1 });
  assert.ok(md.includes("| A："));
  assert.ok(md.includes("返信の型の上位3"));
  assert.ok(!/qqqqqqqq|r0000000|a0000000/.test(md));
  assert.ok(!md.includes("B2：")); // 埋め込みの無い方法は行を出さない
});

t("本番の digest の束の数と当てはめの束の数の比べ", () => {
  assert.equal(prodInBandOf("返信/promise_make:40:0.98|40"), 40);
  assert.equal(prodInBandOf("-|12"), 12);
  assert.equal(prodInBandOf("timeout"), null);
  assert.equal(prodInBandOf(null), null);
  assert.deepEqual(inBandFidelityOf([{ prod: 40, replay: 40 }, { prod: 10, replay: 13 }, { prod: 5, replay: 4 }]), { n: 3, same: 1, more: 1, less: 1, medianDiff: 0 });
  const { rows, vecs } = scenario();
  const [q] = lastOf(replayAll(rows, { v2: vecs }).scores);
  assert.equal(q.aIn, 30); // 線 0.2 の内は返信の番 30
});

// ─── 重点の上書きの範囲（本番 conductor-near-opinion-server と同じ: 文の側は線 0.2 の頭 40件・その内の返信の頭 30件だけ）─────
// 2026-12-29 作業員W1: 地図の段の行（線 0.3・頭 80件）も、上書きは文の側の 40件の内だけ（本番の withMap は textRows の重点を写し、外の行は元の重点）
t("重点の上書き: 線 0.2 の頭 40件の内の返信の頭 30件だけ promise_make・地図の段の 41件目より先と線 0.2 の外は元の重点", () => {
  const rows: ReplayTurn[] = [], near: Array<{ j: number; d: number }> = [];
  // 0〜4: AIX（30件に数えない）・5〜44: 返信（約束の形・線 0.2 の内）・45〜49: 返信（線 0.2 の外・0.3 の内）・50〜51: 線 0.3 の外
  for (let j = 0; j < 52; j++) {
    const aixRow = j < 5;
    rows.push(base({ conv: `c${String(j).padStart(7, "0")}`, atMs: jst("2026-12-20T12:00:00") + j * MIN, route: aixRow ? "aix" : "reply", aix: aixRow ? "property_send" : null, focus: aixRow ? "send_property" : "answer", promise: !aixRow }));
    near.push({ j, d: j < 45 ? 0.001 * (j + 1) : j < 50 ? 0.25 : 0.31 });
  }
  const p = prodRowsOf(rows, near);
  assert.equal(p.rows.length, 40);
  for (let k = 0; k < 5; k++) assert.equal(p.rows[k].focus, "send_property");
  for (let k = 5; k < 35; k++) assert.equal(p.rows[k].focus, "promise_make");
  for (let k = 35; k < 40; k++) assert.equal(p.rows[k].focus, "answer");
  const m = mapHitsOf(rows, near, p.focusOf);
  assert.equal(m.length, 50);
  for (let k = 0; k < 5; k++) assert.equal(m[k].focus, "send_property");
  for (let k = 5; k < 35; k++) assert.equal(m[k].focus, "promise_make");
  for (let k = 35; k < 50; k++) assert.equal(m[k].focus, "answer");
  assert.deepEqual(m.map((h) => Number(h.key)), Array.from({ length: 50 }, (_, k) => k));
  // 地図の段は頭 80件まで
  const far = Array.from({ length: 90 }, (_, j) => ({ j: j % 52, d: 0.25 }));
  assert.equal(mapHitsOf(rows, far, new Map()).length, 80);
});

console.log(`\nnear-key-replay: ${pass} ok / ${fail} ng`);
process.exitCode = fail ? 1 : 0;
