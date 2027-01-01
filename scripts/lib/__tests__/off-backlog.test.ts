// 実行: npx tsx scripts/lib/__tests__/off-backlog.test.ts
import assert from "node:assert/strict";
import { classifyOff, leafKeyOf, leafMissOf, leafOfTurn, worthOrderOff, hasName, nightProposal, offHeadline, proposalToNightPlan, recordOnlyFor, recordOnlyLine, recordOnlyOwners, shadowStageLine, stopReasonOf, materialLackLine, rollingStageOf, OFF_KIND_JA, worseCountsOf, unjudgedOnlyOf, UNJUDGED_ONLY, type OffCtx, type OffRow } from "../off-backlog";

let ok = 0;
const t = (name: string, fn: () => void) => { fn(); ok++; void name; };

const row = (p: Partial<OffRow>): OffRow => ({ id: 1, title: "t", switch_name: "X_SW", stage: "built_off", exam_result: null, blocker: null, next_step: null, priority: 0, ...p });
const off = new Map([["q1", { pass: 0, n: 3 }], ["q2", { pass: 3, n: 3 }]]) as unknown as OffCtx["off"];
const ctx = (p: Partial<OffCtx> = {}): OffCtx => ({ isOn: () => false, recordOnlyInCode: () => false, markOf: () => null, effOf: () => ["q1", "q2"], off, spec: [{ id: "q1", type: "a", source: "竹内さんの番" }, { id: "q2", type: "a", source: "竹内さんの番" }], ...p });

t("名前の境目", () => { assert.equal(hasName("env.PROMISE_KIND_WIDE2 ?? ''", "PROMISE_KIND_WIDE"), false); assert.equal(hasName("PROMISE_KIND_WIDE=on", "PROMISE_KIND_WIDE"), true); });
// 実物の行（12/07 の初回で取り違えた形）
t("shadow＝記録だけ は記録だけではない", () => {
  assert.equal(recordOnlyLine("//   BRAIN_RECHECK: off／shadow（既定・読み直すはずの番と回数の上限を記録だけ・呼ばない＝費用0）／on（呼ぶ）"), false);
  assert.equal(shadowStageLine("//   BRAIN_RECHECK: off／shadow（既定・読み直すはずの番と回数の上限を記録だけ・呼ばない＝費用0）／on（呼ぶ）"), true);
  assert.equal(recordOnlyLine("// 要否の判定（既定は影の運用＝記録だけ・FINAL_CHECK_GATE=on で省く）"), false);
  assert.equal(shadowStageLine("// 要否の判定（既定は影の運用＝記録だけ・FINAL_CHECK_GATE=on で省く）"), true);
  assert.equal(shadowStageLine("//   記録だけ（判断は変えない）。TURN_READ=log|on（既定 off）"), true);
  assert.equal(recordOnlyLine("/** ブレインに渡した確かめる順番の型（CHECK_ORDER_GUIDE=on の時だけ・記録だけ） */"), true);
  // 12/11: 12/10 夜の一括の台帳の行の次の一手（問いの形）は記録だけではない（97件の取り違え）
  assert.equal(recordOnlyLine("UNSCORED_WISH_LINE: … 【12/10 夜の一括で足した・振り分け前（試験が要るか・記録だけかを持ち主が決める）】"), false);
});
// 2026-12-24 W1（統括役 12/24「記録だけ」の取り違え）: 今朝の自己改善が「記録だけ（試験なしで on 可）」に出した6本の、当たったコードの行そのまま。
//   5本は印の注・印の入れ物の行・別のスイッチの事で、on にすると材料・プロンプト・ブレインの出力が変わる＝記録だけに入れない。REPLY_MATCH_BURST_ROUTE（物差しだけ）は入る
t("記録だけの行の持ち主（今朝の6本の実物の行）", () => {
  const leaf = "  // 2026-12-11 作業員C（統括役・switch-mark-coverage）: 葉で選び直した番に材料の印 interest_leaf（APPLY_ROUTE_INTEREST_LEAF=on の時だけ「葉:」の根拠が付く・記録だけ・答えは変えない）";
  const flow = "  if (pickupFlowMarkLen) materialMarks.pickup_promise_flow = pickupFlowMarkLen; // 2026-11-26 作業員A（BRAIN_PICKUP_PROMISE_FLOW=on の番だけ） // 2026-11-25 作業員A（BRAIN_CHECK_PROMISE_FLOW=on の番だけ・記録だけ） // 2026-11-25 作業員A（#688・AIX_STATE_CARD=on の番だけ・記録だけ）";
  const tmRoster = "  { name: \"TIME_MAP_RECORD\", defaultStage: { kind: \"off\" } }, // 2026-12-09 作業員C（#808・統括役の頼み）: 時間の地図（入居・内覧・約束・営業日の予定の並び）を見張りの番 materials.brain.time_map に残すだけ（記録だけ・ブレインの材料に入らない・1行 TIME_MAP_LINE は次の段）";
  const tmRec = "// スイッチ TIME_MAP_RECORD（既定 off・記録だけ）: on の時、見張りの番（line_watch_turns.materials.brain.time_map）に予定の並びを残す。ブレインへの1行（TIME_MAP_LINE）は次の段。";
  const mind = "    if (ctx.marks) ctx.marks.mindset_gap_leaf = 1; // 2026-12-11 作業員C（switch-mark-coverage）: 葉を作った番に材料の印（MINDSET_GAP_NEAR_ONLY=on の時だけ・記録だけ）";
  const burst = "  { name: \"REPLY_MATCH_BURST_ROUTE\", defaultStage: { kind: \"off\" } }, // 2026-12-23 W1（統括役の頼み・竹内さんの決め 9e0ef8e5）: 返信の一致の物差しで、スタッフの道を番の返事のまとまり（burst）で決める（本物の外れの表の作り realmiss-table と同じ3つの決め・記録だけ・scripts/lib/reply-match-burst-route.ts）";
  const burst2 = "//   既定 off（段の表 REPLY_MATCH_BURST_ROUTE）。記録だけの物差し（ブレインの判断・文は変えない）。on にする時は古い数え方と新しい数え方を並べて竹内さんに見せる。";
  // 前の数え方（名前と「記録だけ」が同じ行）では全部当たっていた＝取り違えの形
  for (const [l, sw] of [[leaf, "APPLY_ROUTE_INTEREST_LEAF"], [flow, "BRAIN_CHECK_PROMISE_FLOW"], [flow, "BRAIN_PICKUP_PROMISE_FLOW"], [tmRoster, "TIME_MAP_LINE"], [tmRec, "TIME_MAP_LINE"], [mind, "MINDSET_GAP_NEAR_ONLY"]] as const) {
    assert.equal(hasName(l, sw) && recordOnlyLine(l), true, `前の数え方では当たる: ${sw}`);
    assert.equal(recordOnlyFor(l, sw), false, `記録だけに入れない: ${sw}`);
  }
  assert.equal(recordOnlyFor(burst, "REPLY_MATCH_BURST_ROUTE"), true, "名簿の行の持ち主の記録だけは入る");
  assert.equal(recordOnlyFor(burst2, "REPLY_MATCH_BURST_ROUTE"), true, "すぐ前の名前の記録だけは入る");
  // 形ごと: ① 印の注 ② 印の入れ物の行 ③ 別のスイッチの事（名簿の行・すぐ前の名前）
  assert.deepEqual(recordOnlyOwners(leaf), [], "① 印の注");
  assert.deepEqual(recordOnlyOwners(flow), [], "② 印の入れ物に足す行の注");
  assert.deepEqual(recordOnlyOwners(tmRoster), ["TIME_MAP_RECORD"], "③ 名簿の行は X の事");
  assert.deepEqual(recordOnlyOwners(tmRec), ["TIME_MAP_RECORD"], "③ すぐ前の名前");
  assert.equal(recordOnlyFor(tmRoster, "TIME_MAP_RECORD") && recordOnlyFor(tmRec, "TIME_MAP_RECORD"), true, "兄弟の TIME_MAP_RECORD は記録だけのまま");
  // 前からの形は変わらない
  assert.equal(recordOnlyFor("/** ブレインに渡した確かめる順番の型（CHECK_ORDER_GUIDE=on の時だけ・記録だけ） */", "CHECK_ORDER_GUIDE"), true);
  assert.equal(recordOnlyFor("//   BRAIN_RECHECK: off／shadow（既定・読み直すはずの番と回数の上限を記録だけ・呼ばない＝費用0）／on（呼ぶ）", "BRAIN_RECHECK"), false);
  // 1行に2つのスイッチ: 記録だけの持ち主だけ
  const two = "// A_ONE_SW（既定 off・記録だけ）と B_TWO_SW（材料に1行）";
  assert.equal(recordOnlyFor(two, "A_ONE_SW"), true);
  assert.equal(recordOnlyFor(two, "B_TWO_SW"), false);
  // 比べ（==）は印の入れ物に足す行ではない
  assert.equal(recordOnlyFor("  if (marks.x === 1) return; // C_THREE_SW（既定 off・記録だけ）", "C_THREE_SW"), true);
});
t("止める理由", () => {
  assert.equal(stopReasonOf({ stage: "built_off", exam_result: "悪化 2・効いた 1", blocker: null, next_step: null }), "試験で悪化あり");
  assert.equal(stopReasonOf({ stage: "built_off", exam_result: "悪化 0", blocker: "竹内さんの決め待ち", next_step: null }), "竹内さん待ち");
  assert.equal(stopReasonOf({ stage: "built_off", exam_result: "悪化 0・効いた 2", blocker: null, next_step: null }), null);
});
t("止める理由: 影の比べで止める（#1330 の形・12/24）", () => {
  // #1330 UNSCORED_WISH_LINE の blocker の形（本番 30日の影の比べで近づく0・遠ざかる2）
  const b1330 = "止める（作業員W1 12/24・影の比べ 本番30日 shadow_brain_runs）: 40回（個人情報で止めた12）・答えが変わった6番で、スタッフに近づく0・遠ざかる2（2番ともスタッフは返信・on は AIX）・分からない4（スタッフの一手の記録なし）。夜の試験に積まない。影の比べは続ける（近づく番が出たら見直す）";
  const n1330 = "影の比べ（shadow_targets on）を続け、近づく番が出たら夜の試験の候補に戻す。注意: 影はスタッフが off の答えを見て打つので off に寄る（近づく0は偏りの恐れ）";
  assert.equal(stopReasonOf({ stage: "built_off", exam_result: null, blocker: b1330, next_step: n1330 }), "影の比べで止める");
  // 印があって shadow だった行が stop に移る
  assert.equal(classifyOff(row({ blocker: b1330, next_step: n1330 }), ctx({ markOf: () => "unscored_wish" })).kind, "stop");
  assert.equal(classifyOff(row({ blocker: b1330, next_step: n1330 }), ctx({ markOf: () => "unscored_wish" })).why, "影の比べで止める");
  // next_step だけに書いた形・「影の比べで止めた」も当たる
  assert.equal(stopReasonOf({ stage: "built_off", exam_result: null, blocker: null, next_step: "12/24 影の比べで止めた（近づく番が無い）" }), "影の比べで止める");
  assert.equal(stopReasonOf({ stage: "built_off", exam_result: null, blocker: "影の比べ 30日: 近づく 0・遠ざかる 3", next_step: null }), "影の比べで止める");
  // 当てない: これから影の比べで見る予定・測り方の案・続けるだけ・遠ざかる0
  for (const nx of ["12/10 統括役が pct:50 にした → 朝の影の比べで悪化を見て all/off", "効き目は影の比べか問題の追加で", "影の比べは続ける", "影の比べ 30日: 近づく 0・遠ざかる 0・同じ 9"]) {
    assert.equal(stopReasonOf({ stage: "built_off", exam_result: null, blocker: null, next_step: nx }), null, nx);
    assert.equal(classifyOff(row({ next_step: nx }), ctx({ markOf: () => "m" })).kind, "shadow", nx);
  }
  // 試験の悪化が先（理由の名前は試験の方）
  assert.equal(stopReasonOf({ stage: "built_off", exam_result: "悪化 1", blocker: b1330, next_step: null }), "試験で悪化あり");
});
t("分けの順", () => {
  assert.equal(classifyOff(row({ switch_name: null }), ctx()).kind, "no_switch");
  assert.equal(classifyOff(row({}), ctx({ isOn: () => true })).kind, "already_on");
  assert.equal(classifyOff(row({ exam_result: "悪化 1" }), ctx({ recordOnlyInCode: () => true })).kind, "stop");
  assert.equal(classifyOff(row({}), ctx({ recordOnlyInCode: () => true, markOf: () => "m" })).kind, "record_only");
  assert.equal(classifyOff(row({}), ctx({ markOf: () => "m" })).kind, "shadow");
  assert.equal(classifyOff(row({}), ctx({ shadowStageInCode: () => true })).kind, "shadow");
  assert.equal(classifyOff(row({ next_step: "shadow で記録だけ見る" }), ctx()).kind, "needs_exam");
  const v = classifyOff(row({}), ctx());
  assert.equal(v.kind, "needs_exam"); assert.equal(v.room, 1); assert.ok(v.worth > 0);
});
t("晩の口: 余地0・当て先なしは積まない・上限で止める・on にしない", () => {
  const vs = [
    classifyOff(row({ id: 1, switch_name: "A_SW" }), ctx()),
    classifyOff(row({ id: 2, switch_name: "B_SW" }), ctx({ effOf: () => ["q2"] })),
    classifyOff(row({ id: 3, switch_name: "C_SW" }), ctx({ effOf: () => [] })),
    classifyOff(row({ id: 4, switch_name: "D_SW" }), ctx({ recordOnlyInCode: () => true })),
    classifyOff(row({ id: 5, switch_name: "E_SW" }), ctx({ markOf: () => "e" })),
  ];
  const p = nightProposal(vs, { day: "2026-12-07", capUsd: 8 });
  assert.deepEqual(p.exams.map((e) => e.switch), ["A_SW"]);
  assert.deepEqual(p.shadow.map((s) => [s.switch, s.stage]), [["D_SW", "yuma"], ["E_SW", "shadow"]]);
  assert.equal(p.skipped.length, 2);
  const zero = nightProposal(vs, { day: "2026-12-07", capUsd: 0.0001 });
  assert.equal(zero.exams.length, 0);
  const plan = proposalToNightPlan(p, "2026-12-07");
  assert.ok(plan.items[0].args.includes("--switch=A_SW"));
  assert.ok(!plan.items[0].args.some((a) => /force|WORTH_GATE/.test(a)));
});
t("先頭の1行", () => {
  assert.match(offHeadline({ remaining: 190, yesterday: 194, onLastNight: 3, queuedTonight: 5 }), /off 残り 190（前日 -4）・昨夜 on にした 3・今夜積んだ 5/);
  assert.match(offHeadline({ remaining: 194, yesterday: null, onLastNight: 0, queuedTonight: 0 }), /前日の数なし/);
});
t("葉と本番の外れ・受け持ち表", () => {
  assert.equal(leafKeyOf({ node: "estimate", branch: "considering", sub1: null }), "estimate > considering");
  const rp = [{ conv: "abcdefgh-1", at: "2026-12-01T10:30:00Z", node: "viewing_scheduled" }, { conv: "abcdefgh-1", at: "2026-12-03T10:30:00Z", node: "estimate" }];
  assert.equal(leafOfTurn("abcdefgh", "2026-12-01T10:00:00Z", rp), "viewing_scheduled");
  assert.equal(leafOfTurn("abcdefgh", "2026-12-01T11:00:00Z", rp), null);
  const m = leafMissOf([{ source: "line_watch_miss", what: "本番の外れ estimate", count: 4 }, { source: "line_watch_miss", what: "細かくできる葉 estimate", count: 1 }, { source: "shadow_farther", what: "x", count: 9 }]);
  assert.equal(m.get("estimate"), 5); assert.equal(m.size, 1);
  const a = classifyOff(row({ id: 1, switch_name: "A_SW" }), ctx({ leavesOf: () => ["estimate"], leafMiss: m }));
  const b = classifyOff(row({ id: 2, switch_name: "B_SW" }), ctx({ leavesOf: () => ["pickup"], leafMiss: m, effOf: () => ["q1", "q1b"] }));
  assert.equal(a.prodMiss, 5); assert.equal(b.prodMiss, 0);
  assert.deepEqual([b, a].sort(worthOrderOff).map((v) => v.row.id), [1, 2]);
  const c = classifyOff(row({ id: 3, switch_name: "C_SW" }), ctx({ markOf: () => "c", inTable: () => false }));
  const p = nightProposal([c], { day: "2026-12-07" });
  assert.equal(p.shadow.length, 0); assert.deepEqual(p.tableFirst.map((x) => x.switch), ["C_SW"]);
});
t("目で確かめた分けが先", () => {
  assert.equal(classifyOff(row({ switch_name: "L_SW" }), ctx({ recordOnlyInCode: () => true, verified: { L_SW: { kind: "shadow", why: "文が変わる" } } })).kind, "shadow");
});
// 2026-12-24 W1（統括役の頼み・12/24 の振り分けで見つけた穴2つ）
t("材料・土台が足りない: 直しの種類の書き方には当てない（12/24 の7行の形・id は伏せた作り物）", () => {
  const kindOfFix = [
    "（12/09 作業員C の振り分け: (b) 試験が要る・材料に1行足す）今の main で: --env=X_SW=on --only=q1,q2 --repeat=3",
    "（12/09 作業員C の振り分け: (b) 試験が要る・材料を変える）単独で: --env=X_SW=on --only=q1",
    "ブレインの方向の手を消す型（30日 5件）。型を材料に下げる直し（既定 off）→夜の試験→悪化0で段上げ",
    "種類: ブレインの判断を変える（材料）。段上げに試験 f-x（q1,q2・22時〜）で悪化0＋Claude の確かめ",
    "種類: ブレインの判断を変える（材料の言い方）。段上げに試験 f-x で悪化0＋Claude の確かめ",
    "内覧のやることが減るのを確かめる。brain-core の材料（プロンプト）は変えていない＝試験は is_hot を使う所",
    "次の一手: 届かない理由を1つ付け（場面の決まりの段／材料）、理由の束の直しで決めがブレインに届くようにする",
    "材料の行は足さない・指定なしは今のまま",
  ];
  for (const nx of kindOfFix) {
    assert.equal(materialLackLine(nx), false, nx);
    assert.equal(stopReasonOf({ stage: "built_off", exam_result: null, blocker: null, next_step: nx }), null, nx);
    assert.equal(classifyOff(row({ next_step: nx }), ctx()).kind, "needs_exam", nx);
  }
  // 足りない形は前のまま止める
  for (const nx of ["材料が足りない（入居の時期が digest に無い）", "土台が無いので先に作る", "材料に届かない所（入口・条件）を確かめる", "材料が届いていない", "土台が先", "材料不足", "印の材料はまだ無い", "使用額の欄が無い", "配線が無い（上げても効かない）", "記録が無い", "データが無い", "n が足りない"]) {
    assert.equal(materialLackLine(nx), true, nx);
    assert.equal(stopReasonOf({ stage: "built_off", exam_result: null, blocker: null, next_step: nx }), "材料・土台が足りない", nx);
  }
  assert.equal(stopReasonOf({ stage: "built_off", exam_result: null, blocker: "材料が足りない", next_step: null }), "材料・土台が足りない", "blocker でも");
  assert.equal(stopReasonOf({ stage: "built_off", exam_result: "悪化 0・効いた 2", blocker: "材料が足りない", next_step: null }), null, "悪化0 の結果がある時は止めない（前のまま）");
});
t("段上げの途中（pct）は off 残りに数えない・別の分け", () => {
  assert.equal(rollingStageOf("pct:10"), "pct:10"); assert.equal(rollingStageOf(" PCT:50 "), "PCT:50");
  for (const st of ["all", "on", "off", "yuma", "shadow", "", null, undefined, "pct:", "pct:x"]) assert.equal(rollingStageOf(st), null, String(st));
  const roll = (sw: string) => (sw === "R_SW" ? "pct:10" : null);
  const v = classifyOff(row({ switch_name: "R_SW" }), ctx({ rollingOf: roll, markOf: () => "m" }));
  assert.equal(v.kind, "rolling"); assert.match(v.why, /pct:10/);
  assert.equal(classifyOff(row({ switch_name: "R_SW" }), ctx({ rollingOf: roll })).kind, "rolling", "試験が要るに混ぜない");
  assert.equal(classifyOff(row({ switch_name: "S_SW" }), ctx({ rollingOf: roll })).kind, "needs_exam", "途中でない行は今まで通り");
  assert.equal(classifyOff(row({ switch_name: "R_SW" }), ctx({ rollingOf: roll, isOn: () => true })).kind, "already_on", "on が先");
  const vs = classifyOff(row({ switch_name: "R_SW", exam_result: "悪化 1" }), ctx({ rollingOf: roll }));
  assert.equal(vs.kind, "rolling"); assert.match(vs.why, /止める理由も: 試験で悪化あり/);
  assert.ok(OFF_KIND_JA.rolling.includes("off 残りに数えない"));
  // 晩の口に出さない（yuma／shadow にも試験にも）
  const p = nightProposal([v, classifyOff(row({ id: 2, switch_name: "A_SW" }), ctx())], { day: "2026-12-24" });
  assert.deepEqual(p.exams.map((e) => e.switch), ["A_SW"]); assert.equal(p.shadow.length, 0);
});
// 2027-01-02 作業員W2（#2253 Q6・統括役の決め「ア」）: 係が「判断に使わない」と書いた悪化は止めに数えない・通したにもしない（unmeasured）。文は #1110 の形の作り物
t("判断に使わない悪化: 止めにしない・測れないで別に出す", () => {
  const r1110 = "係: fin-x-1231-r（01/01）単独: 比べた問題が少ない（両方で解いた 3/4問・悪化0とは言わない・既定 on の判断に使わない）・使い回し: LLM 8/26回は録音・道の悪化 1（q999 AIX:property_check_result/mgmt_contract_terms→返信（1/1→0/1）・既定 on の判断に使わない）・本質 前1/4 → 今1/3";
  assert.deepEqual(worseCountsOf(r1110), { judged: [], unjudged: [0, 1] });
  assert.equal(stopReasonOf({ stage: "built_off", exam_result: r1110, blocker: null, next_step: null }), null);
  const v = classifyOff(row({ exam_result: r1110 }), ctx({}));
  assert.equal(v.kind, "unmeasured", v.why); assert.ok(v.why.startsWith(UNJUDGED_ONLY), v.why);
  const p = nightProposal([v], { day: "2027-01-02" });
  assert.equal(p.exams.length + p.skipped.length, 1, "測れない行は測り直しの候補（積むか訳つきで外す）");
  const mixed = `${r1110}・外れた問題の前と比べた 悪化 2（q998）`;
  assert.deepEqual(worseCountsOf(mixed).judged, [2], "判断に数える悪化が1つでもあれば今まで通り");
  assert.equal(stopReasonOf({ stage: "built_off", exam_result: mixed, blocker: null, next_step: null }), "試験で悪化あり");
  assert.equal(unjudgedOnlyOf(mixed), null);
  assert.deepEqual(worseCountsOf("悪化 2・効いた 1"), { judged: [2], unjudged: [] }, "今までの形は変えない");
  assert.equal(unjudgedOnlyOf("悪化 0・効いた 2"), null);
  assert.equal(unjudgedOnlyOf("比べた問題が少ない（悪化0とは言わない・既定 on の判断に使わない）"), null, "悪化0だけは測れないにもしない（今まで通り）");
  assert.equal(classifyOff(row({ exam_result: "悪化 0・効いた 2" }), ctx({})).kind, "needs_exam");
  assert.ok(OFF_KIND_JA.unmeasured.startsWith("測れない"));
});
console.log(`off-backlog ok ${ok}`);
