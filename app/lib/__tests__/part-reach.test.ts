// npx tsx app/lib/__tests__/part-reach.test.ts
// 2026-12-26 作業員W1（台帳 #1770・#662）: 連携の4つ（持つ→届く→使う→反映）の1つの純関数。値はどれも作った物（本番の文・お客様の言葉は使わない）。
//   形（構造）を見る: 表の鍵が部品の表にある・型が決まらない部品が一覧に出る・(a) の勧めが今の目印と同じ読み・lift と対の数え方・目印の中身を行に出さない。
//   悪い入力: digest が空・mtk が文字でない・nop が壊れている・伏せ字だけの1行・文が無い番・番が0。
import assert from "node:assert/strict";
import {
  PART_SPEC, PART_ROWS, PART_EXTRA_ROWS, anchorsOf, kindOfAnchors, anchorHit, moveMatches, sentMatches, nearOpinionRecOf, finalMoveOf,
  partReachOf, partReachTable, partGapList, partReachSummary, partMarkerCoverage, partReachLine, partReachLines, liftOf, LIFT_MIN, PART_VIA_JA,
  type ReachTurn, type AixVocab,
} from "../part-reach";
import { OWN_ROWS, decisionSourceUsed } from "../conductor-ownership";
import { USED_MARKERS } from "../material-priority";
import { conductorDecisionOf, conductorDecisionDigest } from "../conductor-decision";

let pass = 0, fail = 0;
function t(name: string, fn: () => void) { try { fn(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}: ${e instanceof Error ? e.message.slice(0, 400) : String(e)}`); } }
const rowOf = (key: string) => { const r = PART_ROWS.find((x) => x.key === key); if (!r) throw new Error(`no row ${key}`); return r; };
const reachOf = (key: string, turn: ReachTurn, vocab: AixVocab = []) => { const r = partReachOf(turn, { rows: [rowOf(key)], vocab })[0]; return r; };
const VOCAB: AixVocab = [{ key: "property_send", labels: ["物件ピックアップした"] }, { key: "estimate_sheet", labels: ["見積書送る", "見積書"] }];

t("構造: 型の表の鍵は全部 部品の表にある（古い鍵が残らない）・部品の鍵は重ならない", () => {
  const keys = new Set(PART_ROWS.map((r) => r.key));
  assert.equal(keys.size, PART_ROWS.length);
  for (const k of Object.keys(PART_SPEC)) assert.ok(keys.has(k), `表に無い鍵 ${k}`);
});
t("構造: 足した部品（近い番の意見）は OWN_ROWS の後ろ・名前にスイッチ名（大文字の_）を入れない（brain-reach の名前の読みに当たらない）", () => {
  assert.deepEqual(PART_ROWS.slice(0, OWN_ROWS.length).map((r) => r.key), OWN_ROWS.map((r) => r.key));
  for (const r of PART_EXTRA_ROWS) { assert.ok(!/[A-Z][A-Z0-9]*_[A-Z0-9_]+/.test(r.name), r.name); assert.ok(!OWN_ROWS.some((o) => o.key === r.key)); }
});
t("構造: 表に型が無い部品は partMarkerCoverage の untyped に全部出る（一覧の元）", () => {
  const cov = partMarkerCoverage();
  const untyped = PART_ROWS.filter((r) => !PART_SPEC[r.key]).map((r) => r.key);
  assert.deepEqual(cov.untyped, untyped);
  assert.equal(cov.parts, PART_ROWS.length);
});
t("構造: 仕組みの印・外へ渡す部品は (a)(b)(c) の型を持たない（型と仕組みの両方は矛盾）", () => {
  for (const [k, s] of Object.entries(PART_SPEC)) {
    if (s.mech) assert.equal(s.kind, undefined, k);
    if (s.rec) assert.equal(s.kind, "move", k);
  }
});

t("(a) 使う: USED_MARKERS のある部品は今の目印と同じ値（今の数が変わらない）", () => {
  const ds: Array<Record<string, unknown>> = [
    { cpf: "a", aix: "property_check_result" }, { cpf: "a", aix: "" }, { cpf: "q", aix: "" }, { cpf: "q", aix: "estimate_sheet" }, { aix: "property_check_result" },
    { ppf: "r", aix: "property_send" }, { ppf: "n", aix: "property_send" }, { bpn: "estimate", aix: "estimate_sheet" }, { bpn: "estimate", aix: "", la: "estimate_sheet" },
    { dct: "viewing_invite+meeting_place", aix: "meeting_place" }, { dct: "viewing_invite", aix: "" }, { msm: "a:viewing_invite", aix: "viewing_invite" }, { msm: "r:ack", aix: "" },
    { aix: "" }, { aix: "application_push" },
  ];
  for (const [key, f] of Object.entries(USED_MARKERS)) {
    const r = PART_ROWS.find((x) => x.key === key);
    if (!r || !r.mark) continue;
    for (const d0 of ds) {
      const d: Record<string, unknown> = { ...d0, mtk: r.mark };
      assert.equal(partReachOf({ d }, { rows: [r] })[0].used, f(d), `${key} ${JSON.stringify(d0)}`);
    }
  }
});
t("(a) 勧めの読みは今の目印と食い違わない（目印が決めた番は 一手が勧めどおり＝目印の値）", () => {
  const cases: Array<[string, Record<string, unknown>]> = [
    ["check_promise_flow", { cpf: "a", aix: "property_check_result" }], ["check_promise_flow", { cpf: "a", aix: "" }], ["check_promise_flow", { cpf: "b", aix: "" }], ["check_promise_flow", { cpf: "p", aix: "estimate_sheet" }],
    ["pickup_promise_flow", { ppf: "r", aix: "property_recommendation" }], ["pickup_promise_flow", { ppf: "n", aix: "" }], ["pickup_promise_flow", { ppf: "n", aix: "property_send" }],
    ["route_backplan", { bpn: "viewing_arrange", aix: "viewing_invite" }], ["route_backplan", { bpn: "viewing_arrange", aix: "estimate_sheet" }],
    ["aix_dictionary", { dct: "a_x+b_y", aix: "b_y" }], ["aix_dictionary", { dct: "a_x", aix: "c_z" }],
    ["mindset_station", { msm: "a:viewing_invite", aix: "viewing_invite" }], ["mindset_station", { msm: "r:ack", aix: "estimate_sheet" }],
    ["now_fulfillable", { aix: "x_y" }], ["now_fulfillable", { aix: "" }], ["deal_flow_pre_apply", { aix: "" }], ["deal_flow_pre_apply", { aix: "estimate_sheet" }],
  ];
  for (const [key, d] of cases) {
    const u = USED_MARKERS[key](d);
    const rec = PART_SPEC[key].rec!(d);
    assert.ok(rec != null, key);
    if (u != null) assert.equal(moveMatches(finalMoveOf(d), rec), u, `${key} ${JSON.stringify(d)}`);
  }
});
t("(a) 判断書の出所: 使うは decisionSourceUsed と同じ・届くは記録だけ（null・理由）・勧めの無い番は数えない", () => {
  const meta = { action: "viewing_invite", reply_mode: "aix", aix_desk: { pick: "viewing_invite/通常", cands: ["viewing_invite/通常"] }, apply_route: { node: "proposing", next_aix: ["property_send"] } };
  const cdv = conductorDecisionDigest(conductorDecisionOf(meta, { turnText: "", atMs: Date.parse("2026-12-25T03:00:00Z") }))!;
  for (const [key, k] of [["decision_desk", "d"], ["decision_map", "m"]] as const) {
    const d = { cdv, aix: "viewing_invite" };
    const r = reachOf(key, { d });
    assert.equal(r.has, true, key);
    assert.equal(r.used, decisionSourceUsed(d, k), key);
    assert.equal(r.delivered, null);
    assert.ok(r.why.some((w) => w.includes("記録だけ")));
  }
  assert.equal(reachOf("decision_feel", { d: { cdv, aix: "viewing_invite" } }).has, false); // 気持ちの表の勧めが無い番＝持たない
});
t("(a) 近い番の意見: 上位1つの一手（AIX の鍵・返信）・意見なし・時間切れ・壊れた形は勧めなし", () => {
  assert.equal(nearOpinionRecOf({ nop: "T2/A:property_send/x=38;R:promise_make=25|40" }), "property_send");
  assert.equal(nearOpinionRecOf({ nop: "T2/R:promise_make=60;A:estimate_sheet=30|40" }), "");
  assert.equal(nearOpinionRecOf({ nop: "AIX:estimate_sheet:6:0.83|6" }), "estimate_sheet");
  assert.equal(nearOpinionRecOf({ nop: "返信/promise_make:40:0.98|40" }), "");
  assert.equal(nearOpinionRecOf({ nop: "AIX:aix_unknown:3:0.5" }), "aix:*");
  for (const nop of ["-|12", "timeout", "", "???", null, 12]) assert.equal(nearOpinionRecOf({ nop }), null, String(nop));
  const r = reachOf("near_opinion", { d: { nop: "AIX:estimate_sheet:6:0.83|6", aix: "estimate_sheet" }, sent: { aix: [], reply: true } });
  assert.deepEqual([r.has, r.used, r.reflected, r.rec], [true, true, false, "estimate_sheet"]);
  assert.equal(reachOf("near_opinion", { d: { nop: "timeout" } }).has, false);
});

t("目印: 【】・「」・太字・数と単位・日付・AIX の名前を作る・同じ物は1つ・小さな数と伏せ字は作らない", () => {
  const as = anchorsOf("【見積の決まり】「早めに」**基本 0円** 家賃 2,980円・12月26日・1件・<md>まで・見積書送る を押す・見積書送る", VOCAB);
  const by = (t0: string) => as.filter((a) => a.t === t0).map((a) => a.s);
  assert.deepEqual(by("head"), ["見積の決まり"]);
  assert.deepEqual(by("quote"), ["早めに"]);
  assert.deepEqual(by("bold"), ["基本 0円"]);
  assert.ok(by("num").includes("2,980円") && !by("num").includes("1件"));
  assert.deepEqual(by("date"), ["12月26日"]);
  assert.deepEqual(by("aix"), ["estimate_sheet"]);
  assert.ok(!as.some((a) => a.s.includes("<")));
  assert.deepEqual(anchorsOf("", VOCAB), []); assert.deepEqual(anchorsOf(null), []); assert.deepEqual(anchorsOf("<md> <hm>"), []);
});
t("目印 → 型: AIX＝(a)・数/日付/「」/太字＝(b)・【】だけ＝(c)・無い＝null", () => {
  assert.equal(kindOfAnchors(anchorsOf("物件ピックアップした を送る", VOCAB)), "move");
  assert.equal(kindOfAnchors(anchorsOf("仲介手数料 2,980円")), "fact");
  assert.equal(kindOfAnchors(anchorsOf("【催促の番の決まり】")), "rule");
  assert.equal(kindOfAnchors(anchorsOf("ふつうの文")), null);
});
t("照らし: 全角半角・桁の区切り・空白を落として照らす・AIX だけの目印と文の無い番は null", () => {
  const as = anchorsOf("手数料 2,980円");
  assert.equal(anchorHit(as, "手数料は２９８０円です"), true);
  assert.equal(anchorHit(as, "手数料は無料です"), false);
  assert.equal(anchorHit(as, null), null);
  assert.equal(anchorHit(anchorsOf("見積書送る", VOCAB), "見積書送る"), null);
});
t("一手の照らし: 返信・どれかの AIX・+ の鍵のどれか（前方一致）／送った一手は無い＝null", () => {
  assert.equal(moveMatches("", ""), true); assert.equal(moveMatches("x_y", ""), false);
  assert.equal(moveMatches("x_y", "aix:*"), true); assert.equal(moveMatches("", "aix:*"), false);
  assert.equal(moveMatches("property_send/pick", "estimate_sheet+property_send"), true); assert.equal(moveMatches("", "property_send"), false);
  assert.equal(sentMatches(null, "x"), null); assert.equal(sentMatches({ aix: [], reply: null }, ""), null);
  assert.equal(sentMatches({ aix: [], reply: true }, ""), true); assert.equal(sentMatches({ aix: ["estimate_sheet"], reply: false }, "estimate_sheet"), true);
  assert.equal(sentMatches({ aix: ["meeting_place"], reply: false }, "aix:*"), true); assert.equal(sentMatches({ aix: [], reply: true }, "aix:*"), false);
});

t("(b) 事実: 1行の目印がブレインの文に出た＝使う・出した文に出た＝反映・文が無い番は null（理由）", () => {
  const lines = { brokerage_fee_sumora: ["**仲介手数料は 2,980円**（決まり）"] };
  const mark = rowOf("brokerage_fee_sumora").mark!;
  const a = reachOf("brokerage_fee_sumora", { d: { mtk: mark }, think: "手数料を答える", out: "仲介手数料は2,980円です", lines });
  assert.deepEqual([a.kind, a.has, a.delivered, a.used, a.reflected], ["fact", true, true, true, true]);
  const b = reachOf("brokerage_fee_sumora", { d: { mtk: mark }, think: "別の話", out: "別の文", lines });
  assert.deepEqual([b.used, b.reflected], [false, false]);
  const c = reachOf("brokerage_fee_sumora", { d: { mtk: mark }, lines });
  assert.deepEqual([c.used, c.reflected], [null, null]);
  assert.ok(c.why.includes("使う: ブレインの文が記録に無い"));
  const e = reachOf("brokerage_fee_sumora", { d: { mtk: mark }, out: "x" });
  assert.ok(e.why.includes("使う: 1行の目印が作れない（1行の文が記録に無い）"));
});
t("(c) 決まり: 見出しが考えの文に出た＝使う・反映は番で決めない（lift）・固定の語の部品は1行が無くても照らせる", () => {
  const r = reachOf("overdue_nudge_rule", { d: { mtk: rowOf("overdue_nudge_rule").mark! }, think: "【催促の決まり】に従って返信", lines: { overdue_nudge_rule: ["【催促の決まり】お詫びから"] } });
  assert.deepEqual([r.kind, r.used, r.reflected], ["rule", true, null]);
  assert.ok(r.why.includes("反映: 決まりは番でなく lift で見る"));
  const p = reachOf("payment_transfer_first", { d: { mtk: "payment_transfer_first" }, out: "お振込での一括が基本です" });
  assert.deepEqual([p.used, p.reflected], [true, true]);
});
t("仕組み・外へ渡す・型が決まらない部品: 型 null・理由が残る／持たない番は全部 null で理由なし", () => {
  const m = reachOf("fast_slow", { d: { mtk: "fast_slow" } });
  assert.deepEqual([m.kind, m.used, m.reflected, m.delivered], [null, null, null, null]); // 2026-12-30 統括役（#1770 (2)）: 仕組みの印は1行を渡さない＝届くも数えない（旧 true）
  assert.ok(m.why.some((w) => w.startsWith("型: 仕組みの印")));
  const v = reachOf("intake_estimate", { d: { mtk: "intake_estimate" } });
  assert.equal(v.delivered, null); assert.ok(v.why.includes("届く: 入口の統括へ渡す"));
  const untypedKey = PART_ROWS.find((r) => !PART_SPEC[r.key] && r.mark)!.key;
  const u = reachOf(untypedKey, { d: { mtk: rowOf(untypedKey).mark! } });
  assert.equal(u.kind, null); assert.ok(u.why.some((w) => w.startsWith("型: (a)(b)(c) が決まらない")));
  const n = reachOf("fast_slow", { d: { mtk: "other" } });
  assert.deepEqual([n.has, n.used, n.why.length], [false, null, 0]);
});
t("悪い入力: digest が空・mtk が文字でない・行が空でも落ちない（持つ 0）", () => {
  for (const d of [{}, { mtk: 5 }, { mtk: "" }, { mtk: null }] as Array<Record<string, unknown>>) {
    const rs = partReachOf({ d, lines: { x: [] } });
    assert.equal(rs.length, PART_ROWS.length);
    assert.ok(rs.every((r) => !r.has || PART_ROWS.find((x) => x.key === r.key)!.mark == null));
  }
  const cs = partReachTable([]);
  assert.ok(cs.every((c) => c.hold === 0 && c.lift.verdict === "—" && c.gaps.length === 0));
});

t("lift: 届いた番と届かなかった番の一致率の差（same/same_meaning ÷ 判定済み）・どちらかが3番より少なければ「少ない」", () => {
  const mark = rowOf("fast_slow").mark!;
  const on = (v: string): ReachTurn => ({ d: { mtk: mark }, verdict: v }), off = (v: string): ReachTurn => ({ d: { mtk: "" }, verdict: v });
  const c = partReachTable([on("same"), on("same_meaning"), on("same"), on("different"), on("na"), off("same"), off("partial"), off("different"), off(null as unknown as string)], { rows: [rowOf("fast_slow")] })[0];
  assert.deepEqual([c.hold, c.lift.closeOn, c.lift.judgedOn, c.lift.closeOff, c.lift.judgedOff], [5, 3, 4, 1, 3]);
  assert.equal(c.lift.pts, 41.7); assert.equal(c.lift.verdict, "近づいた");
  const few = partReachTable([on("same"), on("same"), off("different"), off("different"), off("same")], { rows: [rowOf("fast_slow")] })[0];
  assert.equal(few.lift.verdict, "少ない"); assert.equal(few.lift.pts, null);
  assert.equal(LIFT_MIN, 3);
  assert.equal(liftOf({ closeOn: 1, judgedOn: 3, closeOff: 2, judgedOff: 3 }, 3).verdict, "遠のいた");
  assert.equal(liftOf({ closeOn: 0, judgedOn: 0, closeOff: 0, judgedOff: 0 }, 0).verdict, "—");
});
t("試験の対: on だけに届いた対で 勧めへ動いた／離れた・事実の目印が新しく出た・合否の良し悪し（off にもある部品の対は数えない）", () => {
  const nr = rowOf("near_opinion");
  const pOn = (aix: string, v: string): ReachTurn => ({ d: { nop: "AIX:property_send:6:0.83|6", aix }, verdict: v });
  const pOff = (aix: string, v: string, nop = ""): ReachTurn => ({ d: { nop, aix }, verdict: v });
  const pairs = [
    { off: pOff("", "different"), on: pOn("property_send", "same") },
    { off: pOff("property_send", "same"), on: pOn("", "different") },
    { off: pOff("estimate_sheet", "same"), on: pOn("estimate_sheet", "same") },
    { off: pOff("", "same", "AIX:property_send:6:0.83|6"), on: pOn("property_send", "same") },
  ];
  const c = partReachTable(pairs.map((p) => p.on), { rows: [nr], pairs })[0];
  assert.deepEqual(c.pair, { of: 3, toward: 1, away: 1, judged: 3, better: 1, worse: 1 });
  const fr = rowOf("brokerage_fee_sumora");
  const lines = { brokerage_fee_sumora: ["**仲介手数料は 2,980円**"] };
  const fp = [{ off: { d: { mtk: "" }, out: "手数料はお見積で" } as ReachTurn, on: { d: { mtk: fr.mark! }, out: "仲介手数料は 2,980円", lines } as ReachTurn }];
  const f = partReachTable(fp.map((p) => p.on), { rows: [fr], pairs: fp })[0];
  assert.deepEqual([f.pair?.of, f.pair?.toward, f.pair?.away], [1, 1, 0]);
});
t("一覧と全体の数: 理由ごとに部品と持ち主を数える・使うが数えられた部品／lift だけの部品", () => {
  const turns: ReachTurn[] = [
    { d: { mtk: "fast_slow,intake_estimate,check_promise_flow", cpf: "a", aix: "property_check_result" }, sent: { aix: ["property_check_result"], reply: false }, verdict: "same" },
  ];
  const cs = partReachTable(turns);
  const s = partReachSummary(cs);
  assert.equal(s.held, 3);
  assert.equal(s.usedCounted, 1);
  assert.equal(s.reflectCounted, 1);
  assert.equal(s.reflectLiftOnly, 2);
  const gl = partGapList(cs);
  assert.ok(gl.some((g) => g.reason.startsWith("型: 仕組みの印") && g.keys.includes("fast_slow") && g.owners["作業員A"] === 1));
  assert.ok(gl.some((g) => g.reason === "届く: 入口の統括へ渡す" && g.keys.includes("intake_estimate")));
  assert.ok(!gl.some((g) => g.keys.includes("check_promise_flow")));
});
t("行: 数だけ（1行の目印の中身・文は出さない）", () => {
  const secret = "ひみつの語";
  const cs = partReachTable([{ d: { mtk: rowOf("brokerage_fee_sumora").mark! }, think: secret, out: `「${secret}」`, lines: { brokerage_fee_sumora: [`「${secret}」 9,999円`] }, verdict: "same" }]);
  const out = [...partReachLines(cs, "試し"), ...cs.filter((c) => c.hold).map(partReachLine)].join("\n");
  assert.ok(!out.includes(secret) && !out.includes("9,999"));
  assert.ok(out.includes("持つ 1"));
});
t("表の目印の数: 今の目印（USED_MARKERS・used）より少なくならない・固定の1行（lineKeys）で (b)(c) の目印が増える", () => {
  const base = partMarkerCoverage();
  const usedNow = PART_ROWS.filter((r) => USED_MARKERS[r.key] ?? r.used).length;
  const wantNow = PART_ROWS.filter((r) => r.want).length;
  assert.ok(base.usedMarker >= usedNow && base.reflectTarget >= wantNow);
  const more = partMarkerCoverage(PART_ROWS, PART_SPEC, new Set(["brokerage_fee_sumora", "overdue_nudge_rule"]));
  assert.equal(more.usedMarker, base.usedMarker + 2);
  assert.equal(more.reflectTarget, base.reflectTarget + 1); // 決まり（c）は番で反映を数えない
  assert.equal(base.liftOnly, base.parts - base.reflectTarget);
});

t("12/26 足した型（本番の持つの多い順の22部品）: 決めた型のとおり・(a) は勧めの関数を持たず1行の AIX の語から・外へ渡すは型なし・表の外へ渡すだけの部品の訳は「表に無く」と言わない", () => {
  const want: Record<string, string> = {
    chain_insight: "move", station_ours_split: "move", branch_split: "move",
    condition_tiers: "fact", move_in_line: "fact", unanswered: "fact", check_now_possible: "fact", topic_state: "fact", viewed_state: "fact",
    check_order_guide: "rule", ack_confirm: "rule",
    relation_effect: "via:intake", relation_reply_speed: "via:intake", relation_promise: "via:intake", relation_deep: "via:intake",
    application_line_docs_only: "mech", estimate_keep_alt: "mech", substate_also_at: "mech", overdue_pickup_strict: "mech", overdue_check_strict: "mech", our_parts_wide: "mech", tiers_keep_pickup_aix: "mech",
  };
  for (const [k, w] of Object.entries(want)) {
    const s = PART_SPEC[k];
    assert.ok(s, `表に無い ${k}`);
    rowOf(k);
    const got = s.mech ? "mech" : s.via ? `via:${s.via}` : s.kind ?? "-";
    assert.equal(got, w, k);
    if (s.kind === "move") assert.equal(s.rec, undefined, `${k}: 勧めは1行の AIX の語から`);
  }
  assert.equal(Object.keys(want).length, 22);
  // (a) 1行の AIX の語から勧めが決まる（試験はプロンプトの差の1行）・本番の1行の文が無い番は勧めの印が無い
  const a = reachOf("chain_insight", { d: { mtk: "chain_insight", aix: "property_send" }, lines: { chain_insight: ["【連鎖の見立て】竹内さん本人は AIX【物件ピックアップした】（60%）"] } }, VOCAB);
  assert.deepEqual([a.kind, a.rec, a.used], ["move", "property_send", true]);
  const a0 = reachOf("chain_insight", { d: { mtk: "chain_insight", aix: "property_send" } }, VOCAB);
  assert.deepEqual([a0.kind, a0.used], ["move", null]);
  assert.ok(a0.why.includes("使う: 勧めの一手の印が無い"));
  // (b) 事実: 1行が無い番は目印が作れない（型の欠けではない）
  const b = reachOf("move_in_line", { d: { mtk: "move_in_line" } });
  assert.equal(b.kind, "fact"); assert.ok(!b.why.some((w) => w.startsWith("型:")));
  // 外へ渡す（型なし）: 届くは数えない・訳は「表は外へ渡すだけ」
  const v = reachOf("relation_effect", { d: { mtk: "relation_effect" } });
  assert.equal(v.delivered, null); assert.ok(v.why.includes("届く: 入口の統括へ渡す"));
  assert.ok(v.why.some((w) => w.startsWith("型: (a)(b)(c) が決まらない（表は外へ渡すだけ")), "表にある部品は「表に無く」と言わない");
  // 表に無い部品は今まで通り
  const untypedKey = PART_ROWS.find((r) => !PART_SPEC[r.key] && r.mark)!.key;
  assert.ok(reachOf(untypedKey, { d: { mtk: rowOf(untypedKey).mark! } }).why.some((w) => w.startsWith("型: (a)(b)(c) が決まらない（表に無く")));
});

// 2026-12-26 作業員W1（台帳 #1828）: 試験では持つのに型が表に無かった 21部品
t("12/26 #1828 の型（試験の持つのある21部品）: 決めた型のとおり・見積の駅の次の一手は返信の勧め・書き手へ渡すは届くを数えない", () => {
  const want: Record<string, string> = {
    ack_soft_next: "move", backplan_next_stone: "move", route_next_by_turn: "move", brought_check_pending: "move", route_estimate_next: "move",
    station_state: "fact", pickup_why: "fact", customer_karte: "fact", estimate_reaction: "fact", fulfil_turn: "fact", info_fill: "fact",
    move_in_past_line: "fact", move_in_later_state: "fact", unscored_wish_line: "fact", pickup_fit_now: "fact", substate_multi_station: "fact", substate_fact: "fact", area_plan_line: "fact",
    backplan_to_writer: "via:writer", aims_after_aix: "via:record",
    substate_context: "mech",
  };
  assert.equal(Object.keys(want).length, 21);
  for (const [k, w] of Object.entries(want)) {
    const s = PART_SPEC[k];
    assert.ok(s, `表に無い ${k}`);
    rowOf(k);
    const got = s.mech ? "mech" : s.via ? `via:${s.via}` : s.kind ?? "-";
    assert.equal(got, w, k);
    if (s.kind === "move" && k !== "route_estimate_next") assert.equal(s.rec, undefined, `${k}: 勧めは1行の AIX の語から`);
  }
  // 見積の駅の次の一手（route-estimate-next の ESTIMATE_NEXT_REPLY.aix は空＝返信）: 勧めは返信
  const e = reachOf("route_estimate_next", { d: { mtk: rowOf("route_estimate_next").mark ?? "route_estimate_next", aix: "" } });
  assert.deepEqual([e.kind, e.rec], ["move", ""]);
  // 書き手へ渡す: 届くは数えない・訳は書き手
  const w = reachOf("backplan_to_writer", { d: { mtk: rowOf("backplan_to_writer").mark ?? "backplan_to_writer" } });
  assert.equal(w.delivered, null); assert.ok(w.why.includes("届く: 書き手へ渡す（ブレインへは入らない）"));
  // 外へ渡すの語の表は型の全部に名がある（足した writer の訳の抜けを止める）
  for (const v of ["intake", "desk", "record", "writer"] as const) assert.ok(PART_VIA_JA[v], v);
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
