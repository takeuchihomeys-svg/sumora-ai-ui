// 2026-12-25 作業員W1（台帳 #1719・切れ目の物差し）: AIX のボタン・ピッカーが竹内さんと違う番の内訳（matchMisses）と一致率（matchRate）の足し算・scripts/lib/aix-root-layer.ts
// 実行: npx tsx scripts/lib/__tests__/aix-root-layer.test.ts（自己完結・LLM も DB も使わない・中身は作り物）
import { matchMisses, matchRate, judgeAixTurn, groupsOf, AIX_ROOT_DEF, AIX_ROOT_V1_KEEP_UNTIL, type AixTurn, type AixVerdict, type Writer, type OldCtx, type AixRootDef } from "../aix-root-layer";
import { aixRootLines, type AixQd } from "../aix-root-block";
import { readFileSync } from "node:fs";
import { join } from "node:path";

let passed = 0, failed = 0;
const t = (name: string, c: boolean, d?: unknown) => { if (c) passed++; else { failed++; console.log("  NG  " + name + (d !== undefined ? "  " + JSON.stringify(d) : "")); } };

const row = (writer: Writer, v: Partial<AixVerdict>) => ({ t: { writer } as unknown as AixTurn, v: { inScope: true, match: true, pickerMatch: null, layer: null, key: null, old: [], ...v } as AixVerdict });
const rows = [
  row("takeuchi", { match: true, pickerMatch: null }), // 合った（ピッカーなし）
  row("takeuchi", { match: true, pickerMatch: true }), // 合った
  row("takeuchi", { match: true, pickerMatch: false }), // ボタンは合いピッカーが違う
  row("takeuchi", { match: false }), // ボタンが違う
  row("takeuchi", { match: false }), // ボタンが違う
  row("takeuchi", { inScope: false, match: false }), // 数えの外
  row("employee", { match: false }), // ほかのスタッフ
];
{
  const m = matchMisses(rows, "takeuchi"), r = matchRate(rows, "takeuchi");
  t("竹内さん本人: ボタンが違う 2・ピッカーが違う 1", m.buttonMiss === 2 && m.pickerMiss === 1, m);
  t("自己点検: 内訳を足すと 番 − 合った番（matchRate の hit の外）", m.buttonMiss + m.pickerMiss === r.n - r.hit && r.n === 5 && r.hit === 2, { m, r });
  t("数えの外（inScope でない）とほかのスタッフは入れない", matchMisses(rows, "employee").buttonMiss === 1 && matchMisses(rows, "all").buttonMiss === 3);
  const a = matchMisses(rows, "all"), ra = matchRate(rows, "all");
  t("全体でも足し算が合う", a.buttonMiss + a.pickerMiss === ra.n - ra.hit);
  t("空は0", matchMisses([], "takeuchi").buttonMiss === 0 && matchMisses([], "takeuchi").pickerMiss === 0);
}
// 2026-12-30 作業員W1（台帳 #598 (1)・統括役 12/30 13時台「物差しを見張りに揃える」「試験は悪い入力（check_pattern が無い・two_stage_fulfilled でない番は今まで通り数える）と壊しを入れて」）:
//   物差しの版 v2（judgeAixTurn の def・既定 AIX_ROOT_DEF）と古い数え方 v1・朝の行（aixRootLines）・晩の台本が書く名前
const ctx: OldCtx = { feedback: [], transTop: new Map() };
const base: AixTurn = {
  id: 1, conv: "c0ffee00-test", at: "2026-12-20T03:00:00.000Z", writer: "takeuchi", av: "same", reason: "aix_same", staffRaw: "property_check_result", staffSub: "available",
  brainRaw: null, brainCp: null, read: true, ds: null, mx: [], ackLate: false, prevAix: null, scene: null, picked: [],
};
const J = (p: Partial<AixTurn>, def?: AixRootDef) => judgeAixTurn({ ...base, ...p }, ctx, def);
const eq = (a: AixVerdict, b: AixVerdict) => JSON.stringify(a) === JSON.stringify(b);
const RULE = "no_aix:rule:two_stage_promise(brought_both)";
// 直す番: 2段を同じまとまりで果たした押し（見張りの two_stage_fulfilled・aix_verdict same）・ブレインは約束の返信＝check_pattern が無い
const tsf: Partial<AixTurn> = { reason: "two_stage_fulfilled", ds: RULE };
const pfo: Partial<AixTurn> = { av: "unexpected", reason: "promise_fulfilment_only" };
{
  const a2 = J(tsf, "v2"), a1 = J(tsf, "v1");
  t("v2: two_stage_fulfilled・check_pattern なし＝ピッカーは分からない（null）・合う・層も鍵も無い", a2.inScope && a2.match === true && a2.pickerMatch === null && a2.layer === null && a2.key === null, a2);
  t("v1: 同じ番はピッカー外れで ③ 台帳 B21 に数えていた", a1.inScope && a1.match === true && a1.pickerMatch === false && a1.layer === "override" && a1.key === "B21", a1);
  const s2 = J({ ...tsf, ds: null }, "v2"), s1 = J({ ...tsf, ds: null }, "v1");
  t("決め打ちの無い番（ds なし）でも同じ: v2 は合う・v1 は ⑤ 画面（screen）", s2.match === true && s2.pickerMatch === null && s2.layer === null && s1.layer === "screen" && s1.key === "screen:property_check_result:available", { s2, s1 });
  t("既定の物差しは v2（def を渡さない＝v2）", AIX_ROOT_DEF === "v2" && eq(J(tsf), a2) && eq(judgeAixTurn({ ...base, ...tsf }, ctx), a2));
  // 悪い入力①: two_stage_fulfilled でない番は check_pattern が無くても今まで通りピッカー外れ（v1 と同じ）
  for (const reason of ["aix_same", "aix_same_family_v2", "same_via_mapping", "two_stage_fulfilled_x", "Two_stage_fulfilled", null]) {
    const b2 = J({ reason, ds: RULE }, "v2"), b1 = J({ reason, ds: RULE }, "v1");
    t(`悪い入力: reason=${reason}・check_pattern なし は v2 でもピッカー外れ・B21（v1 と同じ）`, b2.inScope && b2.pickerMatch === false && b2.key === "B21" && eq(b2, b1), { b2, b1 });
  }
  // 悪い入力②: two_stage_fulfilled でも比べる相手がある番は今まで通り比べる
  const cpOther = { ...tsf, brainCp: "interior_photo" }, cpSame = { ...tsf, brainCp: "unavailable" };
  t("悪い入力: two_stage_fulfilled でもブレインに check_pattern があり話題が違えばピッカー外れ（v1 と同じ）", J(cpOther, "v2").pickerMatch === false && J(cpOther, "v2").key === "B21" && eq(J(cpOther, "v2"), J(cpOther, "v1")), J(cpOther, "v2"));
  t("two_stage_fulfilled でブレインの check_pattern と同じ話題は合う（v1 と同じ）", J(cpSame, "v2").pickerMatch === true && eq(J(cpSame, "v2"), J(cpSame, "v1")));
  const logF = { ...tsf, pickerLog: [{ picker: "property_check", key: "k", chosen: "x", hit: false }] }, logT = { ...tsf, pickerLog: [{ picker: "property_check", key: "k", chosen: "x", hit: true }] };
  t("悪い入力: two_stage_fulfilled でもおすすめの記録（hit=false）があれば外れ（記録が先・v1 と同じ）", J(logF, "v2").pickerMatch === false && J(logF, "v2").key === "B21" && eq(J(logF, "v2"), J(logF, "v1")), J(logF, "v2"));
  t("おすすめの記録 hit=true は合う（v1 と同じ）", J(logT, "v2").pickerMatch === true && eq(J(logT, "v2"), J(logT, "v1")));
  t("hit が null だけの記録は記録なし扱い＝v2 は分からない（null）・v1 は外れ", J({ ...tsf, pickerLog: [{ picker: "p", key: null, chosen: null, hit: null }] }, "v2").pickerMatch === null && J({ ...tsf, pickerLog: [{ picker: "p", key: null, chosen: null, hit: null }] }, "v1").pickerMatch === false);
  t("物件確認した 以外のボタン・ピッカーの値なしはピッカーを見ない（v1 も v2 も同じ）", J({ ...tsf, staffRaw: "estimate_sheet" }, "v2").pickerMatch === null && eq(J({ ...tsf, staffRaw: "estimate_sheet" }, "v2"), J({ ...tsf, staffRaw: "estimate_sheet" }, "v1")) && eq(J({ ...tsf, staffSub: null }, "v2"), J({ ...tsf, staffSub: null }, "v1")));
  const bm = { ...tsf, av: "other", brainRaw: "estimate_sheet" };
  t("ボタンが違う two_stage_fulfilled（av other）は v2 でも外れ（v1 と同じ）", J(bm, "v2").match === false && eq(J(bm, "v2"), J(bm, "v1")), J(bm, "v2"));
  // 前の約束を果たすだけの押し（見張りの M8 promise_fulfilment_only・verdict na）は v2 で分母の外
  t("v2: promise_fulfilment_only は分母の外（out_of_scope と同じ・層も無い）", !J(pfo, "v2").inScope && J(pfo, "v2").layer === null && J(pfo, "v2").match === null, J(pfo, "v2"));
  t("v1: 同じ番は分母の内でボタン外れに数えていた", J(pfo, "v1").inScope && J(pfo, "v1").match === false, J(pfo, "v1"));
  // ほかの理由・形の番は v1 と v2 が同じ（変えたのは2つの理由だけ）
  const reasons = ["aix_same", "aix_other", "aix_but_text", "text_but_aix", "same_via_mapping", "staff_only_turn", "after_viewing_greeting", "out_of_scope", "duplicate_turn", "aix_same_family_v2", null];
  const avs = ["same", "by_text", "other", "unexpected", "not_pressed", "na", null];
  const shapes: Array<Partial<AixTurn>> = [{}, { brainCp: "available" }, { brainCp: "interior_photo" }, { staffRaw: null, staffSub: null }, { read: false }, { mx: ["m1"] }, { ds: RULE }, { ackLate: true },
    { staffRaw: "estimate_sheet", staffSub: null, brainRaw: "estimate_sheet" }, { pickerLog: [{ picker: "p", key: "k", chosen: "c", hit: false }] }];
  let diff = 0, cells = 0;
  for (const reason of reasons) for (const av of avs) for (const sh of shapes) { cells++; if (!eq(J({ ...sh, reason, av }, "v1"), J({ ...sh, reason, av }, "v2"))) diff++; }
  t(`ほかの理由の番は v1 と v2 が全部同じ（${cells} 通り）`, diff === 0 && cells === reasons.length * avs.length * shapes.length, { diff, cells });
  // 分母・一致・ピッカーの数（同じ番を v1 と v2 で）
  const turns: AixTurn[] = [
    { ...base, id: 11, ...tsf }, { ...base, id: 12, ...tsf, ds: null }, { ...base, id: 13, ...pfo }, { ...base, id: 14, reason: "aix_same", brainCp: "available" },
    { ...base, id: 15, reason: "aix_same" }, { ...base, id: 16, av: "other", reason: "aix_other", brainRaw: "estimate_sheet" }, { ...base, id: 17, writer: "employee", ...tsf },
  ];
  const R = (def: AixRootDef) => turns.map((x) => ({ t: x, v: judgeAixTurn(x, ctx, def) }));
  const m2 = matchRate(R("v2"), "takeuchi"), m1 = matchRate(R("v1"), "takeuchi"), mm2 = matchMisses(R("v2"), "takeuchi"), mm1 = matchMisses(R("v1"), "takeuchi");
  t("竹内さんの番の数: v1 は分母 6・一致 1・ピッカー 4番／v2 は分母 5（約束を果たすだけ 1 を外す）・一致 3（2段を果たした 2 を合う）・ピッカー 2番", m1.n === 6 && m1.hit === 1 && m1.pickerN === 4 && m2.n === 5 && m2.hit === 3 && m2.pickerN === 2, { m1, m2 });
  t("内訳の足し算はどちらの物差しでも 番 − 合った番（v1 ボタン 2・ピッカー 3／v2 ボタン 1・ピッカー 1）", mm1.buttonMiss === 2 && mm1.pickerMiss === 3 && mm2.buttonMiss === 1 && mm2.pickerMiss === 1 && mm1.buttonMiss + mm1.pickerMiss === m1.n - m1.hit && mm2.buttonMiss + mm2.pickerMiss === m2.n - m2.hit, { mm1, mm2 });
  t("全体（ほかのスタッフも）: v1 分母 7・一致 1／v2 分母 6・一致 4", matchRate(R("v1"), "all").n === 7 && matchRate(R("v1"), "all").hit === 1 && matchRate(R("v2"), "all").n === 6 && matchRate(R("v2"), "all").hit === 4);
  const g2 = groupsOf(R("v2"), "takeuchi"), g1 = groupsOf(R("v1"), "takeuchi");
  t("v2 の鍵は v1 の鍵の内で数は v1 以下（物差しの直しは外れを減らすだけ）・B21 は v2 で 0", g2.every((x) => (g1.find((y) => y.layer === x.layer && y.key === x.key)?.n ?? -1) >= x.n) && g1.some((x) => x.key === "B21") && !g2.some((x) => x.key === "B21"), { g1, g2 });
}
{ // 朝の行（aixRootLines）: v2 の晩は「物差しを見張りに揃えた（中身の改善ではない）」と v1・v2 の両方・前日比は同じ物差しどうし
  const qd = (day: string, metric: string, scope: string, value: number | null, n: number | null, detail: Record<string, unknown> | null): AixQd => ({ day, metric, scope, value, n, detail });
  const D = "2026-12-30", P = "2026-12-29", N = "2026-12-31";
  const v1Night = [
    qd(P, "aix_match:all", "takeuchi", 49, 270, { hit: 132, picker_rate: 78, picker_n: 30, button_miss: 90, picker_miss: 48 }),
    qd(P, "aix_match:all", "employee", 45, 100, { hit: 45 }),
    qd(P, "aix_match:all", "all", 48, 370, { hit: 177 }),
    qd(P, "aix_root:override", "takeuchi", 75, 270, { days: 30 }),
    qd(P, "aix_root:override:B21", "takeuchi", 24, 270, { layer: "override", key: "B21", examples: "e1", ledger: "B21", total: null }),
  ];
  const v2Night = [
    qd(D, "aix_match:all", "takeuchi", 56.2, 265, { hit: 149, picker_rate: 85, picker_n: 25, button_miss: 90, picker_miss: 26, def: "v2", v1: { n: 273, value: 49.8, hit: 136, button_miss: 95, picker_miss: 42 } }),
    qd(D, "aix_match:all", "employee", 50, 100, { hit: 50, def: "v2", v1: { n: 104, value: 45.2, hit: 47, button_miss: 40, picker_miss: 17 } }),
    qd(D, "aix_match:all", "all", 54.5, 365, { hit: 199, def: "v2", v1: { n: 377, value: 48.5, hit: 183, button_miss: 135, picker_miss: 59 } }),
    qd(D, "aix_root:override", "takeuchi", 60, 265, { days: 30, def: "v2", v1: { n: 273, value: 76 } }),
    qd(D, "aix_root:override:B21", "takeuchi", 15, 265, { layer: "override", key: "B21", examples: "e2", ledger: "B21", total: null, def: "v2", v1: { n: 273, value: 25 } }),
    qd(D, "aix_root:screen:screen:property_check_result:available", "takeuchi", 0, 265, { layer: "screen", key: "screen:property_check_result:available", examples: "", ledger: null, total: null, def: "v2", v1: { n: 273, value: 1 } }),
  ];
  const L = aixRootLines([...v1Night, ...v2Night]);
  t("朝の行（v2 の最初の晩）: 一致は v2・前日比は v1 どうし（49.8 − 49 ＝ +0.8pt・v2 との差 +7.2 は出さない）", L[0].includes("一致 56.2%（265番）（前日比 +0.8pt）・ピッカー 85%（25）") && !L[0].includes("+7.2"), L[0]);
  t("朝の行: 「物差しを見張りに揃えた v2（中身の改善ではない）」と v2・v1 の両方の数（竹内さん・他のスタッフ・全体）", L[0].endsWith("［物差しを見張りに揃えた v2（中身の改善ではない）: v2 竹内さん 56.2%（265番）・他のスタッフ 50%（100番）・全体 54.5%（365番）／古い数え方 v1 竹内さん 49.8%（273番）・他のスタッフ 45.2%（104番）・全体 48.5%（377番）・前日比は v1 どうし］"), L[0]);
  t("層の行: 値は v2・前日比は v1 どうし（76 − 75 ＝ +1）", L.includes("  - 層（竹内さんの番）: override 60（前日比 +1）"), L);
  t("鍵の行: 値は v2・前日比は v1 どうし（25 − 24 ＝ +1）・v2 で 0 の鍵（v1 の数を残す行）は出さない", L.some((l) => l.startsWith("  - override B21  15（前日比 +1）・全期間 —・例 e2")) && !L.some((l) => l.includes("screen:property_check_result:available")), L);
  // 2晩目（前の晩も v2）: 前日比は v2 どうし・注は出すが「v1 どうし」は付けない
  const n2 = [
    qd(N, "aix_match:all", "takeuchi", 57, 266, { hit: 152, def: "v2", v1: { n: 274, value: 50.4, hit: 138 } }),
    qd(N, "aix_match:all", "employee", 51, 100, { hit: 51, def: "v2", v1: { n: 104, value: 46.2, hit: 48 } }),
    qd(N, "aix_match:all", "all", 55.4, 366, { hit: 203, def: "v2", v1: { n: 378, value: 49.2, hit: 186 } }),
    qd(N, "aix_root:override:B21", "takeuchi", 14, 266, { layer: "override", key: "B21", examples: "e3", def: "v2", v1: { n: 274, value: 24 } }),
  ];
  const L2 = aixRootLines([...v1Night, ...v2Night, ...n2]);
  t("2晩目（前の晩も v2）: 前日比は v2 どうし（57 − 56.2 ＝ +0.8pt）・注は出すが「v1 どうし」は付けない", L2[0].includes("一致 57%（266番）（前日比 +0.8pt）") && L2[0].includes("物差しを見張りに揃えた v2（中身の改善ではない）: v2 竹内さん 57%（266番）") && L2[0].includes("古い数え方 v1 竹内さん 50.4%（274番）") && !L2[0].includes("v1 どうし"), L2[0]);
  t("2晩目の鍵の行: 前日比は v2 どうし（14 − 15 ＝ −1）", L2.some((l) => l.startsWith("  - override B21  14（前日比 -1）")), L2);
  // 古い数え方の晩だけ（12/30 より前）: 注は無く、今までと同じ行
  const L0 = aixRootLines(v1Night);
  t("v1 の晩だけ: 注は無く今までと同じ行", L0[0] === "- AIX のボタン・ピッカー（2026-12-29・直近30日・お手本は竹内さん）: 一致 49%（270番）・ピッカー 78%（30）／他のスタッフ（参考）45%（100番）" && L0.includes("  - 層（竹内さんの番）: override 75") && L0.some((l) => l.startsWith("  - override B21  24・全期間 —・例 e1")), L0);
  const pv = [qd(P, "aix_match:all", "takeuchi", 49, 270, { hit: 132 }), qd("2026-12-28", "aix_match:all", "takeuchi", 48, 268, { hit: 129 })];
  t("v1 の晩どうしの前日比は今まで通り（49 − 48 ＝ +1pt）", aixRootLines(pv)[0].includes("一致 49%（270番）（前日比 +1pt）") && !aixRootLines(pv)[0].includes("物差し"), aixRootLines(pv)[0]);
  // v1 を並べる晩が過ぎた後（v2 だけ）: 注は無い・前日比は v2 どうし
  const late = [qd("2027-01-20", "aix_match:all", "takeuchi", 60, 280, { hit: 168, def: "v2" }), qd("2027-01-19", "aix_match:all", "takeuchi", 59, 280, { hit: 165, def: "v2" })];
  t("v1 を並べる晩の後（detail.v1 なし・前の晩も v2）: 注は出さず前日比は v2 どうし", aixRootLines(late)[0].includes("一致 60%（280番）（前日比 +1pt）") && !aixRootLines(late)[0].includes("物差し"), aixRootLines(late)[0]);
  // 悪い入力: v2 の晩に v1 が並ばず前の晩が v1 → 前日比を出さない（物差しをまたいで比べない）
  const L3 = aixRootLines([qd(D, "aix_match:all", "takeuchi", 56.2, 265, { hit: 149, def: "v2" }), qd(D, "aix_root:override:B21", "takeuchi", 15, 265, { layer: "override", key: "B21", examples: "e2", def: "v2" }), ...v1Night]);
  t("悪い入力: v2 の晩に v1 が並ばず前の晩が v1＝前日比を出さない（物差しをまたいで比べない）", L3[0] === "- AIX のボタン・ピッカー（2026-12-30・直近30日・お手本は竹内さん）: 一致 56.2%（265番）／他のスタッフ（参考）—（0番）" && L3.some((l) => l.startsWith("  - override B21  15・全期間")), L3);
  // 悪い入力: detail.v1 の形が壊れている（文字・数でない値）→ 数を作らない（—）・前日比も出さない
  const L4 = aixRootLines([qd(D, "aix_match:all", "takeuchi", 56.2, 265, { hit: 149, def: "v2", v1: "49.8" }), qd(D, "aix_match:all", "employee", 50, 100, { def: "v2", v1: { n: "104", value: "45.2" } }), ...v1Night]);
  t("悪い入力: detail.v1 が文字・数でない値は数にしない（—・0番）・前日比も出さない", L4[0].includes("古い数え方 v1 竹内さん —（0番）・他のスタッフ —（0番）・全体 —（0番）") && !L4[0].includes("（前日比 "), L4[0]);
  t("行が無い晩は今まで通り", aixRootLines([])[0].endsWith("まだ夜の数えが無い"));
}
{ // 晩の台本（scripts/audit-aix-takeuchi-root.ts）: 同じ番を v2 と v1 で採点し、同じ名前の行の detail に def と v1 を並べる（朝の読む名前と同じ）
  const aSrc = readFileSync(join(__dirname, "..", "..", "audit-aix-takeuchi-root.ts"), "utf8");
  t("晩の台本: 同じ番を v2（既定）と v1 で採点", /out\.push\(\{ t, v: judgeAixTurn\(t, ctx\), v1: judgeAixTurn\(t, ctx, "v1"\) \}\)/.test(aSrc));
  t("晩の台本: aix_match:all の detail に def と v1（n・value・hit・button_miss・picker_miss＝朝の読む名前）", /picker_miss: mm\.pickerMiss, def: AIX_ROOT_DEF, \.\.\.v1\(\{ n: m1\.n, value: m1\.rate, hit: m1\.hit, button_miss: mm1\.buttonMiss, picker_miss: mm1\.pickerMiss \}\)/.test(aSrc));
  t("晩の台本: 層と鍵の行にも def と v1（n・value）・v1 は KEEP_UNTIL の晩まで・名前は増やさない",
    /detail: \{ days, def: AIX_ROOT_DEF, \.\.\.v1\(\{ n: m1\.n, value: g1\.filter/.test(aSrc) && /total: [^\n]*def: AIX_ROOT_DEF, \.\.\.v1\(\{ n: m1\.n, value: g1\.find/.test(aSrc)
    && /const keepV1 = day <= AIX_ROOT_V1_KEEP_UNTIL;/.test(aSrc) && /const v1 = \(o: Record<string, unknown>\) => \(keepV1 \? \{ v1: o \} : \{\}\);/.test(aSrc) && !/metric: ["`]aix_(?:match|root)[^"`]*v1/.test(aSrc));
  t("v1 を並べるのは少なくとも7日（12/30 の晩から 2027-01-06 以後まで）・日の形", /^\d{4}-\d{2}-\d{2}$/.test(AIX_ROOT_V1_KEEP_UNTIL) && AIX_ROOT_V1_KEEP_UNTIL >= "2027-01-06");
}
console.log(`aix-root-layer: ${passed} OK / ${failed} NG`);
if (failed) process.exit(1);
