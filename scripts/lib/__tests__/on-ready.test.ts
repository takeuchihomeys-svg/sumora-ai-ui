// 実行: npx tsx scripts/lib/__tests__/on-ready.test.ts
// 2027-01-02 作業員W2（#2253）: on にする前の6つの点検（scripts/lib/on-ready.ts）。中身はつくった字だけ（本番の題・会話・物件は使わない）
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  onReadyOf, onReadyBreakdown, onReadyLines, onOutOf, examCheckOf, baseCheckOf, linkCheckOf, doneCheckOf, qualityCheckOf, st2CheckOf, goldShiftOf, whyKindOf, st2ParentFor, ST2_COLLECT_BUNDLE_RE, markGuardOf, MARK_GUARD_JA, effectVerdictOf, pairVerdictOfGroup, pairEffectsOf, mergePairEffect, pairEffectOn, type PairGroupLite,
  ON_CHECKS, ON_CHECK_JA, ON_GATE_MAP, ON_OUT_JA, type OnReadyFacts,
  readyExceptOf, onReadySheetLines, onReadyDailyRow, ON_READY_METRIC, isExamToolExempt,
} from "../on-ready";

let ok = 0;
const t = (name: string, fn: () => void) => { fn(); ok++; void name; };

/** 6つとも通る形（ここから1つずつ崩す） */
const good = (p: Partial<OnReadyFacts> = {}): OnReadyFacts => ({
  id: 1, switchName: "X_SW", offKind: "needs_exam",
  effectIds: ["q1", "q2"], ownerGoldIds: ["q1"], goldShiftIds: [], goldTimedN: 1, effect: "効きあり",
  inCode: true, materialLack: false, inDutyTable: true,
  reachHold: null, reachedN: 3,
  staged: true, ownerPending: false,
  mark: "x_mark", shadowLost: null,
  st2: { action: "keep", certainty: "分かる", basis: "kb_current", target: null },
  ...p,
});

t("6つとも通る形は ready・候補", () => {
  const r = onReadyOf(good());
  assert.equal(r.candidate, true); assert.equal(r.out, null); assert.equal(r.ready, true);
  assert.deepEqual(r.lacks, []); assert.deepEqual(r.unknowns, []);
  for (const c of ON_CHECKS) assert.equal(r.checks[c].state, "ok", c);
});

t("点検は6つ・名前は①〜⑥の順", () => {
  assert.deepEqual(ON_CHECKS, ["exam", "base", "link", "done", "quality", "st2"]);
  assert.deepEqual(ON_CHECKS.map((c) => ON_CHECK_JA[c].slice(0, 1)), ["①", "②", "③", "④", "⑤", "⑥"]);
});

t("① 効く問題が無い・正解が従業員だけ・札が読めない", () => {
  assert.equal(examCheckOf(good({ effectIds: [] })).state, "lack");
  const emp = examCheckOf(good({ ownerGoldIds: [] }));
  assert.equal(emp.state, "lack"); assert.match(emp.why, /従業員の番だけ/);
  assert.equal(examCheckOf(good({ ownerGoldIds: null })).state, "unknown");
});

t("① 正解の時点: 読んでいない＝分からない・全部ずれ＝欠け・一部ずれは通る", () => {
  assert.equal(examCheckOf(good({ goldShiftIds: null })).state, "unknown");
  assert.equal(examCheckOf(good({ ownerGoldIds: ["q1", "q2"], goldShiftIds: ["q1", "q2"], goldTimedN: 2 })).state, "lack");
  assert.equal(examCheckOf(good({ ownerGoldIds: ["q1", "q2"], goldShiftIds: ["q1"], goldTimedN: 2 })).state, "ok");
  assert.equal(examCheckOf(good({ ownerGoldIds: ["q1"], goldShiftIds: [], goldTimedN: 0 })).state, "unknown");
});

t("① off/on の効きの判定ごと（効きありだけ通る・まだ少ない／届いていないは分からない）", () => {
  const st = (e: OnReadyFacts["effect"]) => examCheckOf(good({ effect: e })).state;
  assert.equal(st("効きあり"), "ok");
  for (const e of ["効きの外れ", "どちらとも", "寄せられない", "印なし", null] as const) assert.equal(st(e), "lack", String(e));
  for (const e of ["まだ少ない", "届いていない"] as const) assert.equal(st(e), "unknown", e);
});

t("① 欠けと分からないが同時なら欠け（訳は全部残す）", () => {
  const c = examCheckOf(good({ ownerGoldIds: [], effect: "まだ少ない" }));
  assert.equal(c.state, "lack"); assert.equal(c.parts.length, 1); assert.match(c.why, /従業員/);
  const d = examCheckOf(good({ effectIds: [], effect: "印なし" }));
  assert.equal(d.parts.length, 2);
});

t("② コードに無い・材料の欠け・受け持ち表に無い", () => {
  assert.equal(baseCheckOf(good({ inCode: false })).state, "lack");
  assert.equal(baseCheckOf(good({ inCode: null })).state, "unknown");
  assert.equal(baseCheckOf(good({ materialLack: true })).state, "lack");
  assert.equal(baseCheckOf(good({ inDutyTable: false })).state, "lack");
  // 2027-01-02 W2（#2253 の3歩目）: 行が無い訳の字を入れる・訳が無ければ前の字
  assert.deepEqual(baseCheckOf(good({ inDutyTable: false, dutyWhy: "材料の印はあるが、部品の表（OWN_ROWS）に行が無い" })).parts, ["受け持ち表に行が無い（材料の印はあるが、部品の表（OWN_ROWS）に行が無い）"]);
  assert.deepEqual(baseCheckOf(good({ inDutyTable: false })).parts, ["受け持ち表に行が無い（統括が数えない部品）"]);
  assert.equal(whyKindOf("受け持ち表に行が無い（材料の印はあるが、部品の表（OWN_ROWS）に行が無い）"), whyKindOf("受け持ち表に行が無い（統括が数えない部品）"));
});

t("③ 段が効かない・印が立たない・届いた0・印が無い", () => {
  assert.equal(linkCheckOf(good({ reachHold: "読み込み時の定数" })).state, "lack");
  assert.equal(linkCheckOf(good({ effect: "届いていない", reachedN: null })).state, "lack");
  assert.equal(linkCheckOf(good({ reachedN: 0 })).state, "lack");
  assert.equal(linkCheckOf(good({ reachedN: null, effect: "印なし" })).state, "unknown");
  assert.equal(linkCheckOf(good({ reachedN: null, effect: null })).state, "unknown");
  assert.equal(linkCheckOf(good({ reachedN: null, effect: "どちらとも" })).state, "ok");
});

t("④ AIX の文・名簿に無い・確認待ち", () => {
  assert.equal(doneCheckOf(good({ switchName: "AIX_SOMETHING" })).state, "lack");
  assert.equal(doneCheckOf(good({ staged: false })).state, "lack");
  assert.equal(doneCheckOf(good({ ownerPending: true })).state, "lack");
});

t("⑤ 影で負け・印が無い", () => {
  assert.equal(qualityCheckOf(good({ shadowLost: "減 3・増 0" })).state, "lack");
  const c = qualityCheckOf(good({ mark: null }));
  assert.equal(c.state, "lack"); assert.equal(c.parts.length, 1, "括弧の中の「・」で割れない");
});

t("⑥ 残す×分かるだけ通す・残す×仮説は欠け（竹内さんの決め dc58925e）・聞くは分からない・やめる／束ねるは欠け", () => {
  const st = (s: OnReadyFacts["st2"]) => st2CheckOf({ st2: s }).state;
  assert.equal(st({ action: "keep", certainty: "分かる", basis: "kb_current", target: null }), "ok");
  assert.equal(st({ action: "keep", certainty: "仮説", basis: "records", target: null }), "lack");
  assert.match(st2CheckOf({ st2: { action: "keep", certainty: "仮説", basis: "records", target: null } }).why, /通さない.*dc58925e.*試験で確かめるか竹内さんに聞いて/);
  assert.equal(st({ action: "keep", certainty: "分からない", basis: "none", target: null }), "unknown");
  assert.equal(st({ action: "ask", certainty: "分からない", basis: "none", target: null }), "unknown");
  assert.equal(st({ action: "drop", certainty: "仮説", basis: "switch_closed", target: 5 }), "lack");
  assert.equal(st({ action: "bundle", certainty: "仮説", basis: "switch_open", target: 6 }), "lack");
  assert.equal(st(null), "unknown");
});

t("候補の外: スイッチ名なし・もう on・段上げの途中・止める・やめる・束ねる（この順）", () => {
  assert.equal(onOutOf(good({ switchName: null })), "no_switch");
  assert.equal(onOutOf(good({ switchName: "  " })), "no_switch");
  assert.equal(onOutOf(good({ offKind: "no_switch" })), "no_switch");
  assert.equal(onOutOf(good({ offKind: "already_on" })), "already_on");
  assert.equal(onOutOf(good({ offKind: "rolling" })), "rolling");
  assert.equal(onOutOf(good({ offKind: "stop" })), "stop");
  assert.equal(onOutOf(good({ st2: { action: "drop", certainty: "仮説", basis: "switch_closed", target: 2 } })), "st2_drop");
  assert.equal(onOutOf(good({ st2: { action: "bundle", certainty: "仮説", basis: "switch_open", target: 2 } })), "st2_bundle");
  assert.equal(onOutOf(good({ offKind: "rolling", st2: { action: "drop", certainty: "仮説", basis: "x", target: 2 } })), "rolling");
  assert.equal(onOutOf(good({ offKind: "shadow" })), null);
  assert.equal(onOutOf(good({ offKind: "record_only" })), null);
  // 2027-01-02（問B＝ア）: 試験の道具は候補の外・止める理由が先・第2の竹内の見立てより先
  assert.equal(onOutOf(good({ examTool: true })), "exam_tool");
  assert.equal(onOutOf(good({ examTool: true, offKind: "stop" })), "stop");
  assert.equal(onOutOf(good({ examTool: true, st2: { action: "drop", certainty: "仮説", basis: "x", target: 2 } })), "exam_tool");
  assert.equal(onOutOf(good({ examTool: false })), null);
  assert.ok(isExamToolExempt("試験の道具だけ（scripts/x.ts・app に読む所なし）"));
  assert.ok(!isExamToolExempt("台帳・点検だけ（app に読む所なし）"));
  assert.ok(!isExamToolExempt(undefined));
});

t("候補の外の行は 6つ通っても ready にしない", () => {
  const r = onReadyOf(good({ offKind: "already_on" }));
  assert.equal(r.candidate, false); assert.equal(r.ready, false); assert.deepEqual(r.lacks, []);
});

t("分からないが1つでもあれば ready にしない（通った扱いにしない）", () => {
  const r = onReadyOf(good({ goldShiftIds: null }));
  assert.equal(r.ready, false); assert.deepEqual(r.lacks, []); assert.deepEqual(r.unknowns, ["exam"]);
});

t("内訳: 外の訳・候補の欠けと分からない・組み合わせ・欠けの数の和＝候補", () => {
  const rs = [
    onReadyOf(good({ id: 1 })),
    onReadyOf(good({ id: 2, effectIds: [], mark: null })),
    onReadyOf(good({ id: 3, inDutyTable: false })),
    onReadyOf(good({ id: 4, st2: null })),
    onReadyOf(good({ id: 5, switchName: null })),
    onReadyOf(good({ id: 6, st2: { action: "drop", certainty: "仮説", basis: "switch_closed", target: 9 } })),
  ];
  const b = onReadyBreakdown(rs);
  assert.equal(b.total, 6); assert.equal(b.candidates, 4); assert.equal(b.ready, 1);
  assert.equal(b.out.no_switch, 1); assert.equal(b.out.st2_drop, 1);
  assert.equal(b.lackBy.exam, 1); assert.equal(b.lackBy.quality, 1); assert.equal(b.lackBy.base, 1); assert.equal(b.unknownBy.st2, 1);
  assert.equal(b.lackCount.reduce((s, n) => s + n, 0), b.candidates);
  assert.deepEqual(b.lackCount.slice(0, 3), [2, 1, 1]);
  assert.deepEqual(new Map(b.lackSets.map((s) => [s.key, s.n])), new Map([["欠けなし", 2], ["①⑤", 1], ["②", 1]]));
  assert.equal(b.whyTop.st2[0].why, "分からない: 見立てが無い");
  const lines = onReadyLines(b);
  assert.match(lines[0], /作ったまま off 6・候補 4（外 2: スイッチの名前が無い 1・第2の竹内の見立て: やめる 1）・6つとも通った 1/);
  assert.ok(lines.every((l) => !/#\d+/.test(l)), "行に台帳の番号を出さない（数と訳の型だけ）");
});

t("訳の型: 数と括弧（入れ子も）を外す", () => {
  assert.equal(whyKindOf("効く問題 12 の正解が竹内さんの送信・決めでない（従業員の番だけ）"), "効く問題 N の正解が竹内さんの送信・決めでない");
  assert.equal(whyKindOf("段が本番の道で効かない（上げる／戻すは env（Vercel）で）"), "段が本番の道で効かない");
  assert.equal(whyKindOf("届いた 3 問"), "届いた N 問");
});

t("正解の時点のずれ: スタッフの通の前のお客様の通の数・スタッフが窓に無ければ null", () => {
  const m = (sender: string, min: number) => ({ sender, created_at: new Date(Date.UTC(2027, 0, 1, 0, min)).toISOString() });
  assert.equal(goldShiftOf([m("staff", 5)]), 0);
  assert.equal(goldShiftOf([m("customer", 2), m("customer", 3), m("staff", 5), m("customer", 6)]), 2);
  assert.equal(goldShiftOf([m("staff", 5), m("customer", 2)]), 1, "並べ直してから数える");
  assert.equal(goldShiftOf([m("customer", 2)]), null);
  assert.equal(goldShiftOf([]), null);
});

t("門の地図: 6つの点検の名前だけ・ファイルと関数が実在する・見る／一部が重ならない", () => {
  const root = join(__dirname, "..", "..", "..");
  const ids = new Set<string>();
  for (const g of ON_GATE_MAP) {
    assert.ok(!ids.has(g.id), `id の重なり ${g.id}`); ids.add(g.id);
    for (const c of [...g.sees, ...g.partial]) assert.ok(ON_CHECKS.includes(c), `${g.id}: ${c}`);
    assert.equal(g.sees.filter((c) => g.partial.includes(c)).length, 0, `${g.id}: 見ると一部が重なる`);
    const p = join(root, g.file);
    assert.ok(existsSync(p), `${g.id}: ${g.file} が無い`);
    assert.ok(new RegExp(`\\b${g.fn}\\b`).test(readFileSync(p, "utf8")), `${g.id}: ${g.file} に ${g.fn} が無い`);
  }
  // 今の門は ⑥ をどれも見ていない（この関所を足した訳）・⑤ を全部見る門は無い（下がった時・影の負けだけ）
  assert.equal(ON_GATE_MAP.some((g) => g.sees.includes("st2") || g.partial.includes("st2")), false);
  assert.equal(ON_GATE_MAP.some((g) => g.sees.includes("quality")), false);
});

t("⑥ の前の親の付け替え: 作ったまま off を集めただけの束は柱に付け替える・ほかの束や親はそのまま", () => {
  const byId = new Map<number, { title: string | null; parent_id: number | null }>([
    [10, { title: "束: 作ったまま off 93 本（柱 #9 の分）— 試験→on か", parent_id: 9 }],
    [11, { title: "束: 同じ型の直し 3 本", parent_id: 9 }],
    [12, { title: "ふつうの行", parent_id: null }],
  ]);
  const a = st2ParentFor({ id: 1, parent_id: 10 }, byId);
  assert.equal(a.row.parent_id, 9); assert.equal(a.collected, 10); assert.equal(a.row.id, 1);
  assert.equal(st2ParentFor({ id: 2, parent_id: 11 }, byId).row.parent_id, 11);
  assert.equal(st2ParentFor({ id: 3, parent_id: 12 }, byId).collected, null);
  assert.equal(st2ParentFor({ id: 4, parent_id: null }, byId).row.parent_id, null);
  assert.equal(st2ParentFor({ id: 5, parent_id: 99 }, byId).row.parent_id, 99, "親が読めない時はそのまま");
  assert.ok(!ST2_COLLECT_BUNDLE_RE.test("束: 作ったまま off の見直し"), "本数の無い題は集めた束でない");
});

t("印が無い訳: 許し → env の点検 → 段で読む → app に無い → ほか の順", () => {
  const o = { allow: new Set(["A_SW", "B_SW"]), envChecked: new Set(["B_SW", "C_SW"]), stagedRead: new Set(["C_SW", "D_SW"]), inApp: new Set(["A_SW", "B_SW", "C_SW", "D_SW", "E_SW"]) };
  assert.equal(markGuardOf("A_SW", o), "allowlist");
  assert.equal(markGuardOf("B_SW", o), "allowlist");
  assert.equal(markGuardOf("C_SW", o), "env_checked");
  assert.equal(markGuardOf("D_SW", o), "staged_outside");
  assert.equal(markGuardOf("E_SW", o), "other");
  assert.equal(markGuardOf("F_SW", o), "not_in_app");
  for (const k of ["allowlist", "covered_other", "staged_outside", "env_checked", "not_in_app", "other"] as const) assert.ok(MARK_GUARD_JA[k], k);
  // 2027-01-02: 印の点検で印あり（書き手の表など）の物は「段で読む・印も許しも無い」と読まない・app に無ければ app に無い
  const o2 = { ...o, covered: new Set(["D_SW", "G_SW"]) };
  assert.equal(markGuardOf("D_SW", o2), "covered_other");
  assert.equal(markGuardOf("G_SW", o2), "not_in_app");
  assert.equal(markGuardOf("A_SW", o2), "allowlist", "許しが先");
});

t("外の訳の名簿と onOutOf の返す字がそろう", () => {
  for (const k of ["no_switch", "already_on", "rolling", "stop", "exam_tool", "st2_drop", "st2_bundle"]) assert.ok(k in ON_OUT_JA, k);
});

// 2027-01-02 作業員W2（#2253 の2歩目）: 朝の控えに無いスイッチの効きは、晩の組を寄せた行で補う（届いていない が「判定が無い」に見えていた）
t("効きの判定: 控えにあれば控えのまま（寄せた行より先）", () => {
  assert.equal(effectVerdictOf({ fromFile: "どちらとも", agg: { verdict: "届いていない", touched: 0 }, mark: "m" }), "どちらとも");
});
t("効きの判定: 控えに無く寄せた行が 届いていない・寄せられない → そのまま", () => {
  assert.equal(effectVerdictOf({ fromFile: null, agg: { verdict: "届いていない", touched: 0 }, mark: "m" }), "届いていない");
  assert.equal(effectVerdictOf({ fromFile: undefined, agg: { verdict: "寄せられない", touched: 3 }, mark: "m" }), "寄せられない");
});
t("効きの判定: 寄せた行が 印なし → 今の印があれば判定なし（印を足した後の晩がまだ無い）・無ければ 印なし", () => {
  assert.equal(effectVerdictOf({ fromFile: null, agg: { verdict: "印なし", touched: 0 }, mark: "m" }), null);
  assert.equal(effectVerdictOf({ fromFile: null, agg: { verdict: "印なし", touched: 0 }, mark: null }), "印なし");
});
t("効きの判定: 寄せた行で触れた番があるのに控えに無い → まだ少ない（揺れを除くと0・控えの後の晩）", () => {
  assert.equal(effectVerdictOf({ fromFile: null, agg: { verdict: "効きあり", touched: 9 }, mark: "m" }), "まだ少ない");
  assert.equal(effectVerdictOf({ fromFile: null, agg: { verdict: "まだ少ない", touched: 2 }, mark: "m" }), "まだ少ない");
});
t("効きの判定: 寄せた行も無い → 今まで通り（印があれば判定なし・無ければ 印なし）", () => {
  assert.equal(effectVerdictOf({ fromFile: null, agg: null, mark: "m" }), null);
  assert.equal(effectVerdictOf({ fromFile: null, agg: undefined, mark: null }), "印なし");
});
t("③: 全部 on の組で 届いていない でも、1本ずつの試験で届いていれば欠けにしない", () => {
  assert.equal(linkCheckOf({ reachHold: null, reachedN: 2, effect: "届いていない" }).state, "ok");
  assert.equal(linkCheckOf({ reachHold: null, reachedN: 0, effect: "届いていない" }).state, "lack");
  assert.equal(linkCheckOf({ reachHold: null, reachedN: null, effect: "届いていない" }).state, "lack");
});
// 2027-01-02 作業員W1（統括役の決め #2267 決め2）: 測れない（候補の一覧の測れない印の晩だけで印が立たない）は効きなしに数えない＝①③とも 分からない
t("効きの判定: 測れない は寄せた行のまま・①と③で 分からない（欠けにしない）", () => {
  const v = effectVerdictOf({ fromFile: null, agg: { verdict: "測れない", touched: 0 }, mark: "m" });
  assert.equal(v, "測れない");
  const e = examCheckOf(good({ effect: v }));
  assert.equal(e.state, "unknown"); assert.match(e.why, /測れない/);
  assert.equal(linkCheckOf({ reachHold: null, reachedN: null, effect: v }).state, "unknown");
  assert.equal(linkCheckOf({ reachHold: null, reachedN: 0, effect: v }).state, "lack", "1本ずつの試験で一度も出ないのは今まで通り欠け");
  assert.equal(linkCheckOf({ reachHold: null, reachedN: 3, effect: v }).state, "ok");
});
t("効きの判定の補いは①で 分からない・③で 欠け になる（届いていないを③へ寄せる）", () => {
  const v = effectVerdictOf({ fromFile: null, agg: { verdict: "届いていない", touched: 0 }, mark: "m" });
  assert.equal(examCheckOf({ effectIds: ["q100"], ownerGoldIds: ["q100"], goldShiftIds: [], goldTimedN: 1, effect: v }).state, "unknown");
  assert.equal(linkCheckOf({ reachHold: null, reachedN: null, effect: v }).state, "lack");
});

// 2027-01-02 作業員W2（#2253 の4歩目・問3＝ア）: 朝の1枚の節と quality_daily core:on_ready の1行
t("⑥ を除く数・朝の1枚の行・quality_daily の1行", () => {
  const rs = [onReadyOf(good()), onReadyOf(good({ id: 2, st2: null })), onReadyOf(good({ id: 3, st2: null, inDutyTable: false })), onReadyOf(good({ id: 4, switchName: null }))];
  const b = onReadyBreakdown(rs);
  assert.equal(b.ready, 1, "6つとも通るのは1つ");
  assert.equal(readyExceptOf(rs, "st2"), 2, "⑥ を除けば 2（② が欠けた行と候補の外は数えない）");
  const row = onReadyDailyRow(b, { day: "2027-01-02", readyExceptSt2: 2, st2Source: null, timing: true });
  assert.equal(row.metric, ON_READY_METRIC); assert.equal(row.metric, "core:on_ready");
  assert.equal(row.scope, "all"); assert.equal(row.value, null, "⑥ の元が無い朝は value を空（0 と読み違えない・問A）"); assert.equal(row.n, b.candidates, "n＝候補の数");
  assert.equal(row.detail.readyExceptSt2, 2); assert.equal(row.detail.st2Source, null); assert.ok(row.detail.valueNull);
  const row2 = onReadyDailyRow(b, { day: "2027-01-02", readyExceptSt2: 2, st2Source: "exam-cache/on-ready-st2.json", timing: true });
  assert.equal(row2.value, b.ready, "⑥ の元がある朝は value＝6つ全部通った数"); assert.equal(row2.detail.valueNull, null);
  assert.ok(!/[A-Z]:[\\/]|Users/.test(JSON.stringify(row)), "DB の行にパスを入れない");
  const ls = onReadySheetLines(b, { readyExceptSt2: 2, st2Source: null, timing: false });
  assert.match(ls[0], /^### 芯: on にする前の関所/, "見出しは芯（朝の1枚の並べ直しで統括の受け持ちへ）");
  assert.ok(ls.some((l) => /6つとも通った 1/.test(l)));
  assert.ok(ls.some((l) => /⑥ を除く5つが通った 2（⑥ 第2の竹内の見立ての元が無い/.test(l) && /数えていない/.test(l) && /正解の時点は読んでいない/.test(l)));
  assert.ok(onReadySheetLines(b, { readyExceptSt2: 2, st2Source: "exam-cache/on-ready-st2.json", timing: true }).some((l) => /⑥ の元: exam-cache/.test(l)));
});
// 朝の1枚と台本が同じ数える道（runOnReady）を通る・書くのは --write の時だけ（構造の点検）
t("self-improve の節と on-ready の台本", () => {
  const si = readFileSync(join(__dirname, "..", "..", "self-improve.ts"), "utf8");
  const orp = readFileSync(join(__dirname, "..", "..", "on-ready.ts"), "utf8");
  assert.match(orp, /export async function runOnReady\(/);
  assert.match(orp, /async function main\(\)[\s\S]*await runOnReady\(sb,/, "台本の main も runOnReady を通る");
  const at = si.indexOf('import("./on-ready")');
  assert.ok(at > 0, "self-improve が on-ready を読む");
  const sec = si.slice(si.lastIndexOf("SELF_IMPROVE_ON_READY", at) - 200, at + 1400);
  assert.match(sec, /runOnReady\(sb, \{ off: offBl\.r/, "off の棚卸しを使い回す");
  assert.match(sec, /if \(flag\("write"\)\) \{\s*const \{ error \} = await sb\.from\("quality_daily"\)\.upsert\(onReadyDailyRow\(/, "quality_daily は --write の時だけ");
  assert.match(sec, /onConflict: "day,metric,scope"/);
  assert.match(sec, /sectionFail\("on にする前の関所"/, "落ちたら節の失敗の1行");
  assert.ok(si.indexOf('import("./on-ready")') > si.indexOf('metric: "core:off_backlog"'), "off の棚卸しの節の後");
});

// 2027-01-02 作業員W2（#2253 Q6・統括役の決め）: 判断に使わない悪化だけの行（offKind unmeasured）は候補に戻すが、①は「分からない」（通したにしない）
t("① 測れない（判断に使わない結果だけ）は分からない・候補の外にしない", () => {
  const c = examCheckOf({ ...good({}), offKind: "unmeasured" });
  assert.equal(c.state, "unknown", c.why); assert.ok(c.parts.some((p) => p.startsWith("測れない")), c.why);
  assert.equal(examCheckOf(good({})).state, "ok", "今までの形は変えない");
  assert.equal(onOutOf({ switchName: "X_SW", offKind: "unmeasured", st2: null, examTool: false } as Parameters<typeof onOutOf>[0]), null);
});

// 2027-01-02 作業員W2（#2253 Q1 の前の連携の穴）: 作業員の対（X-off／X-on）と係の1本ずつの組の判定を ① の効きに入れる（今までは全部 on の組だけ＝対を積んでも ① が動かない）
const pg = (p: Partial<PairGroupLite> = {}): PairGroupLite => ({ label: "xx-pair", switch: "X_SW", onSwitches: ["X_SW"], claude: false, at: "2027-01-01T05:00:00.000Z", kind: "悪化0", effect: ["q1"], guardWorse: [], ...p });
t("① 対の組の判定の字（段上げの関所と同じ読み）", () => {
  assert.equal(pairVerdictOfGroup(pg()), "効きあり");
  assert.equal(pairVerdictOfGroup(pg({ effect: [] })), "どちらとも", "悪化0で効いた問題0＝no_effect と同じ");
  assert.equal(pairVerdictOfGroup(pg({ kind: "悪化" })), "効きの外れ");
  assert.equal(pairVerdictOfGroup(pg({ guardWorse: ["q9"] })), "効きの外れ", "守りが悪くなった組は効いた問題があっても外れ");
  assert.equal(pairVerdictOfGroup(pg({ kind: "届かず", effect: [] })), "届いていない");
  for (const k of ["少ない", "基準なし", "その他"]) assert.equal(pairVerdictOfGroup(pg({ kind: k, effect: [] })), "まだ少ない", k);
});
t("① 対の組の選び: 束・最後の確かめ・合成の組は数えない・一番新しい組", () => {
  const m = pairEffectsOf([
    pg({ label: "old-pair", at: "2026-12-30T05:00:00.000Z", kind: "悪化" }),
    pg({ label: "new-pair", at: "2027-01-01T05:00:00.000Z" }),
    pg({ label: "new-pair", at: "2027-01-01T05:00:00.000Z" }),
    pg({ label: "fin-x", switch: "Y_SW", onSwitches: ["Y_SW"], claude: true }),
    pg({ label: "bundle-pair", switch: "Z_SW", onSwitches: ["Z_SW", "W_SW"] }),
    pg({ label: "switch-effect:V_SW", switch: "V_SW", onSwitches: ["V_SW"] }),
  ]);
  assert.deepEqual([...m.keys()], ["X_SW"]);
  assert.equal(m.get("X_SW")!.verdict, "効きあり"); assert.equal(m.get("X_SW")!.label, "new-pair");
});
t("① 全部 on の組と対の組の合わせ方", () => {
  assert.equal(mergePairEffect(null, "効きあり"), "効きあり", "全部 on の判定が無い＝対");
  assert.equal(mergePairEffect("寄せられない", "どちらとも"), "どちらとも", "寄せられない（1本ずつの組が要る）は対で決める");
  assert.equal(mergePairEffect("まだ少ない", "効きあり"), "効きあり");
  assert.equal(mergePairEffect("効きの外れ", "効きあり"), "効きの外れ", "外れはどちらかが言えば外れ");
  assert.equal(mergePairEffect("効きあり", "効きの外れ"), "効きの外れ");
  assert.equal(mergePairEffect("効きあり", "まだ少ない"), "効きあり", "全部 on の効きあり（2晩・5超）は弱い対で下げない");
  assert.equal(mergePairEffect("印なし", undefined), "印なし", "対が無ければ今まで通り");
  assert.equal(examCheckOf(good({ effect: mergePairEffect(null, "効きあり") })).state, "ok");
  assert.equal(pairEffectOn({}), true); assert.equal(pairEffectOn({ ON_READY_PAIR_EFFECT: "off" }), false);
});
t("① 台本が前の晩の結果の読みの json を読み、effectVerdictOf の後に対を合わせる", () => {
  const orp = readFileSync(join(__dirname, "..", "..", "on-ready.ts"), "utf8");
  // 01/02 Q3 の後: 対の後に AIX の文の試験の効きも合わせる（scripts/lib/__tests__/aix-text-effect.test.ts）
  assert.match(orp, /effect: sw \? mergePairEffect\(mergePairEffect\(effectVerdictOf\(\{ fromFile: eff\.get\(sw\), agg: aggRows\.get\(sw\), mark \}\), pairEff\.get\(sw\)\?\.verdict\), ax\?\.verdict\) : null/);
  assert.match(orp, /pairEffectOn\(process\.env\) \? readPairEffects\(cache, now\)/);
  const re = /PAIR_EFFECT_FILE_RE = (\/.+\/);/.exec(orp);
  assert.ok(re, "ファイル名の決まり");
  const rx = new Function(`return ${re![1]}`)() as RegExp;
  // 書く側（係の朝の回・晩の初めの回）の名と合う（exam-conductor の nightResultsMorningArgs の渡し方・exam-shadow-agree の読みと同じ）
  const ec = readFileSync(join(__dirname, "..", "..", "exam-conductor.ts"), "utf8");
  assert.match(ec, /nightResultsMorningArgs\(join\(MARKS, `route-progress-60d-\$\{nr\.key\}-night-results-morning\.json`\)\)/);
  assert.ok(rx.test("route-progress-60d-2027-01-01-night-results-morning.json"));
  assert.ok(rx.test("route-progress-60d-2027-01-01-night-results.json"));
  assert.ok(!rx.test("route-progress-60d-2027-01-01.json"), "照らしの json は読まない");
  const ja = readFileSync(join(__dirname, "..", "..", "audit-night-results.ts"), "utf8");
  assert.match(ja, /JSON\.stringify\(\{ hours, groups, decisions,/, "書く側の json に groups がある");
});

console.log(`on-ready ok ${ok}`);
