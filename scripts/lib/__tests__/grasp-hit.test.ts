// scripts/lib/__tests__/grasp-hit.test.ts — 把握の欄ごとの当たり（台帳 #1965 ①）の試験（LLM 0・DB 0・作った番だけ）
// 実行: npx tsx scripts/lib/__tests__/grasp-hit.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  GRASP_HIT_FIELDS, GRASP_HIT_VERSION, GRASP_HIT_SOURCE, HES_NONE, SIG_ORDER, graspHitMetricOf, graspLabelOf, graspMoveOf, moveKeyOf, graspTruthOf,
  stationVerdictOf, stationsOfLabel, orderEffectOf, sigMonotoneOf, graspHitTallyOf, graspHitQualityRows, graspHitLinesOf, mindsetPartsOf, graspTurnInOfRow, GRASP_HIT_TV_COLUMNS,
  NOT_INDEPENDENT_NOTE, OFF_DICT_RECENT_DAYS, dictClassOf, dictSetOf, offDictTextOf, type GraspTurnIn, type OrderSample,
} from "../grasp-hit";
import { tableRowOutcomeOf } from "../grasp-reread";
import { digestFieldOf } from "../../../app/lib/grasp-dictionary";
import { MAIN_ROUTE } from "../../../app/lib/apply-route-map";
import { qualityDailyRowProblems } from "../quality-daily-scope";

let ok = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; } catch (e) { console.error(`NG ${name}`); throw e; } };
const H = 3_600_000, D = 24 * H;
const NOW = Date.parse("2026-12-31T00:00:00.000Z");
const iso = (ms: number) => new Date(ms).toISOString();
const jstDay = (ms: number) => new Date(ms + 9 * H).toISOString().slice(0, 10);
/** 作った番（辞書の name で読みを書く） */
const turn = (x: Partial<GraspTurnIn> & { conv: string; at: number; f?: Record<string, unknown> | null }): GraspTurnIn => ({
  conv: x.conv, turnAt: iso(x.at), routeNode: x.routeNode ?? null, actKind: x.actKind ?? "reply", aixType: x.aixType ?? null, aims: x.aims ?? null,
  outcome: x.outcome ?? { at: iso(x.at) }, nextAt: x.nextAt ?? null, backdataAt: x.backdataAt ?? iso(NOW),
  grasp: x.f === null ? null : { f: x.f ?? {} },
});

t("欄の一覧: 鍵は把握の辞書の把握に入る欄（grasp が out でない）・名は grasp:hit:<鍵>・段は3つとも駅で照らす・買う合図と迷いは並びの効き・意図と気持ちと考え方は表の OK 待ち", () => {
  assert.deepEqual(GRASP_HIT_FIELDS.map((d) => d.key), ["sg", "cp", "ar", "intent", "sig", "hes", "emo", "ms"]);
  for (const d of GRASP_HIT_FIELDS) {
    const f = digestFieldOf(d.key);
    assert.ok(f && f.grasp !== "out", `辞書の把握に入る欄: ${d.key}`);
  }
  assert.deepEqual(GRASP_HIT_FIELDS.filter((d) => d.how === "station").map((d) => d.key), ["sg", "cp", "ar"]);
  assert.deepEqual(GRASP_HIT_FIELDS.filter((d) => d.how === "order").map((d) => d.key), ["sig", "hes"]);
  assert.deepEqual(GRASP_HIT_FIELDS.filter((d) => d.how === "table").map((d) => d.key), ["intent", "emo", "ms"]);
  assert.deepEqual([...new Set(GRASP_HIT_FIELDS.map((d) => d.field))], ["段", "意図", "買う合図", "気持ち", "考え方"], "竹内さんの決めの5つの欄（f8028c8f）");
  assert.equal(graspHitMetricOf("sg"), "grasp:hit:sg");
  for (const d of GRASP_HIT_FIELDS) assert.ok(!graspHitMetricOf(d.key).startsWith("grasp:substate"), "#2081 の物差しと名が重ならない");
  assert.deepEqual(SIG_ORDER, ["none", "soft", "strong", "peak"]);
  assert.deepEqual(GRASP_HIT_FIELDS.filter((d) => d.how === "station").map((d) => [d.key, d.judge]), [["sg", "stage"], ["cp", "checkpoint"], ["ar", "stage"]], "cp だけ語の集まりで照らす（統括役 12/31）");
  assert.deepEqual(GRASP_HIT_FIELDS.filter((d) => !d.independent).map((d) => d.key), ["ar"], "決まりが作る ar だけ独立した正解ではない");
});

t("札の読み: 辞書の name で読む・空と型の違いは null・ar は駅の id だけ・ms は状態だけ（決め手の残りの点は別に分ける）", () => {
  const f = { stage_now: " proposing ", checkpoint_stage: "viewing", route: "proposing|-|proposing_considering|v1", customer_intent: "question", purchase_signal: "soft", hesitancy: "", emotion: 3, mindset: "内覧したい|費用|迷い|b:見積:費用|gl:x" };
  assert.equal(graspLabelOf(f, "sg"), "proposing");
  assert.equal(graspLabelOf(f, "cp"), "viewing");
  assert.equal(graspLabelOf(f, "ar"), "proposing");
  assert.equal(graspLabelOf(f, "intent"), "question");
  assert.equal(graspLabelOf(f, "sig"), "soft");
  assert.equal(graspLabelOf(f, "hes"), null, "空の札");
  assert.equal(graspLabelOf(f, "emo"), null, "文字でない札");
  assert.equal(graspLabelOf(f, "ms"), "内覧したい");
  assert.deepEqual(mindsetPartsOf("内覧したい|費用|迷い|b:見積:費用|gl:x"), { state: "内覧したい", gap: "費用" });
  assert.deepEqual(mindsetPartsOf(""), { state: null, gap: null });
  assert.equal(graspLabelOf({ route: "-|screening_concern|-" }, "ar"), null, "駅の無い ar（分かれ道だけ）は駅の札なし");
  assert.equal(graspLabelOf(null, "sg"), null);
  assert.equal(graspLabelOf({ sg: "proposing" }, "sg"), null, "鍵（sg）でなく辞書の name（stage_now）で読む");
});

t("次の一手: AIX を押した番（both も）は AIX の家・返信は aims・それ以外は無し", () => {
  assert.deepEqual(graspMoveOf("aix", "viewing_invite/通常", ["x"]), { kind: "aix", family: "内覧", aims: ["x"] });
  assert.deepEqual(graspMoveOf("both", "estimate_sheet", null), { kind: "aix", family: "費用", aims: [] });
  assert.deepEqual(graspMoveOf("aix", "", ["answer"]), { kind: "none", family: null, aims: ["answer"] }, "AIX の名の無い aix は一手が読めない");
  assert.deepEqual(graspMoveOf("reply", "viewing_invite", ["answer", "", 3 as unknown as string]), { kind: "reply", family: null, aims: ["answer"] });
  assert.deepEqual(graspMoveOf(null, null, null), { kind: "none", family: null, aims: [] });
  assert.equal(moveKeyOf(graspMoveOf("aix", "property_check_result", [])), "AIX:確認");
  assert.equal(moveKeyOf(graspMoveOf("reply", null, ["answer", "promise"])), "返信:answer+promise");
  assert.equal(moveKeyOf(graspMoveOf("reply", null, [])), "返信:-");
  assert.equal(moveKeyOf(graspMoveOf(null, null, null)), "無し");
});

t("正解の元: 駅は表の route_node・地図の外（成約など）は分ける・結末は表を埋めた時刻で窓を閉じる・時刻が読めない番は結末なし・第2の竹内の答えは null", () => {
  const at = NOW - 40 * D;
  const a = graspTruthOf(turn({ conv: "c1", at, routeNode: "proposing", outcome: { at: iso(at), days: { viewing: 3 } }, nextAt: iso(at + 2 * H), backdataAt: iso(NOW) }), NOW);
  assert.equal(a.station, "proposing"); assert.equal(a.inMap, true); assert.equal(a.second, null);
  assert.deepEqual(a.outcome, { reply24: true, viewing14: true, apply30: false, stop7: false });
  const open = graspTruthOf(turn({ conv: "c1", at: NOW - 2 * D, routeNode: "estimate", backdataAt: iso(NOW) }), NOW);
  assert.deepEqual(open.outcome, { reply24: false, viewing14: null, apply30: null, stop7: null }, "窓が閉じていない結末は null");
  const snapEarly = graspTruthOf(turn({ conv: "c1", at, routeNode: "estimate", backdataAt: iso(at + 5 * D) }), NOW);
  assert.equal(snapEarly.outcome.apply30, null, "表を埋めた時刻で窓を閉じる（今ではない）");
  const noSnap = graspTruthOf({ ...turn({ conv: "c1", at, routeNode: "estimate" }), backdataAt: null }, NOW);
  assert.equal(noSnap.outcome.apply30, false, "埋めた時刻が無ければ今で閉じる");
  const won = graspTruthOf(turn({ conv: "c1", at, routeNode: "won" }), NOW);
  assert.ok(won.station === "won" && won.inMap === false, "成約は地図の外");
  assert.equal(graspTruthOf(turn({ conv: "c1", at, routeNode: "  " }), NOW).station, null);
  const bad = graspTruthOf({ ...turn({ conv: "c1", at }), turnAt: "壊れた", outcome: null }, NOW);
  assert.ok(bad.sendMs === null && bad.outcome.apply30 === null && bad.outcome.reply24 === null, "時刻が読めない番は結末なし（落ちない）");
  const both = graspTruthOf(turn({ conv: "c1", at, routeNode: "proposing", outcome: { at: iso(at), days: { viewing: 3, applied: 10 } } }), NOW);
  assert.ok(both.outcome.viewing14 === true && both.outcome.apply30 === false, "次の節目は早い方（内覧 3日・申込 10日なら内覧）");
  const late = graspTruthOf(turn({ conv: "c1", at, routeNode: "proposing", outcome: { at: iso(at), days: { viewing: 20 } } }), NOW);
  assert.equal(late.outcome.viewing14, false, "内覧 20日は14日の外（日を時間にして比べる）");
  const slow = graspTruthOf(turn({ conv: "c1", at, routeNode: "proposing", nextAt: iso(at + 30 * H) }), NOW);
  assert.ok(slow.outcome.reply24 === false && slow.outcome.stop7 === false, "次の通が30時間後＝24時間の外・7日の内");
  assert.equal(graspTruthOf({ ...turn({ conv: "c1", at }), turnAt: "壊れた" }, NOW).sendMs, at, "送信の時刻は表の結末の at（番の時刻が壊れていても）");
  const applied = graspTruthOf(turn({ conv: "c1", at, routeNode: "viewed", outcome: { at: iso(at), applied: jstDay(at + 10 * D) } }), NOW);
  assert.equal(applied.outcome.apply30, true, "申込の日（台帳）でも当たり");
  const row = { conv: "c1", turn_at: iso(at), next_at: iso(at + 30 * H), backdata_at: iso(at + 20 * D), outcome: { at: iso(at), viewing: jstDay(at + 3 * D), days: { viewing: 3, applied: 25 }, applied: jstDay(at + 25 * D) } };
  assert.deepEqual(graspTruthOf(turn({ conv: "c1", at, outcome: row.outcome, nextAt: row.next_at, backdataAt: row.backdata_at }), NOW).outcome, tableRowOutcomeOf(row, NOW), "結末は表の行の結末の正本と同じ");
  const own = readFileSync(join(__dirname, "..", "grasp-hit.ts"), "utf8");
  assert.ok(own.includes("tableRowOutcomeOf(") && !own.includes("turnOutcomeOf("), "結末の読みを写さない（正本を呼ぶだけ）");
});

t("段の照らし: 駅の正本 sameStation（searching は条件ヒアリング・ピックアップ・提案中のどれでも同じ駅）・照らせない訳は札が空・駅が無い・地図の外", () => {
  const at = (s: string | null) => ({ station: s, inMap: !!s && (MAIN_ROUTE as readonly string[]).includes(s) });
  for (const s of ["hearing", "pickup", "proposing"]) assert.deepEqual(stationVerdictOf("searching", at(s)), { ok: true, why: "" });
  assert.deepEqual(stationVerdictOf("searching", at("estimate")), { ok: false, why: "" });
  assert.deepEqual(stationVerdictOf("viewing_arranging", at("viewing_arrange")), { ok: true, why: "" }, "customer-state の語も駅に寄せる");
  assert.deepEqual(stationVerdictOf("viewing", at("viewing_scheduled")), { ok: false, why: "" }, "段の点検の viewing は内覧調整の駅（12/29 の重なり 24番はここで外れ）");
  assert.deepEqual(stationVerdictOf("estimate_sent", at("estimate")), { ok: true, why: "" });
  assert.deepEqual(stationVerdictOf("first", at("inquiry")), { ok: true, why: "" });
  assert.deepEqual(stationVerdictOf("proposing", at("proposing")), { ok: true, why: "" }, "駅の id そのもの（ar）");
  assert.deepEqual(stationVerdictOf(null, at("proposing")), { ok: null, why: "札が空" });
  assert.deepEqual(stationVerdictOf("proposing", at(null)), { ok: null, why: "駅が無い" });
  assert.deepEqual(stationVerdictOf("applying", at("won")), { ok: null, why: "地図の外の駅" });
  assert.deepEqual(stationVerdictOf(null, at(null)), { ok: null, why: "札が空" }, "札も駅も無い番は札が空（読みの欄を先に見る）");
  assert.deepEqual(stationsOfLabel("searching"), ["hearing", "pickup", "proposing"], "札→駅は正本から（表を写さない）");
  assert.deepEqual(stationsOfLabel("viewing"), ["viewing_arrange"]);
  assert.deepEqual(stationsOfLabel("contract"), [], "成約の札は地図の駅に寄らない（地図の外）");
  assert.deepEqual(stationsOfLabel("なにか"), [], "知らない札はどの駅にも寄らない（いつも外れ＝札の表で見せる）");
  // 段の点検 cp は語の集まり（route-record.CP_NODES_OF）で照らす（駅1つの照らしは上のまま）
  assert.deepEqual(stationVerdictOf("proposing", at("pickup"), "checkpoint"), { ok: true, why: "" }, "pickup は proposing（統括役 12/31）");
  assert.deepEqual(stationVerdictOf("proposing", at("estimate"), "checkpoint"), { ok: true, why: "" });
  assert.deepEqual(stationVerdictOf("hearing", at("pickup"), "checkpoint"), { ok: false, why: "" });
  assert.deepEqual(stationVerdictOf("viewing", at("viewing_scheduled"), "checkpoint"), { ok: true, why: "" }, "集まりでは内覧の3駅");
  assert.deepEqual(stationVerdictOf("contract", at("proposing"), "checkpoint"), { ok: null, why: "駅に寄せられない" }, "contract は照らさない（対象外）");
  assert.deepEqual(stationVerdictOf("proposing", at("pickup")), { ok: false, why: "" }, "照らし方を言わない時は駅1つ");
  assert.deepEqual(stationsOfLabel("proposing", "checkpoint"), ["pickup", "proposing", "interested", "estimate"], "札→駅の表も同じ正本から");
  assert.deepEqual(stationsOfLabel("viewing", "checkpoint"), ["viewing_arrange", "viewing_scheduled", "viewed"]);
});

t("札の並びの効き: 札ごとの割合・会話で前と後に分けて前の割合で後を当てた Brier と札の無い全体の割合の Brier・改善の割合・数の少ない札は全体の割合・並び", () => {
  const xs: OrderSample[] = [];
  // 前の期間（会話 a*）と後の期間（会話 b*）に同じ形: peak は申込あり・none は無し
  for (let i = 0; i < 20; i++) {
    const conv = `${i < 10 ? "a" : "b"}${i}`, at = NOW - (40 - i) * D;
    xs.push({ conv, at, label: i % 2 ? "peak" : "none", v14: null, a30: i % 2 === 1, s7: false });
  }
  const e = orderEffectOf(xs, "a30");
  assert.deepEqual(e.rate.peak, { n: 10, closed: 10, yes: 10, pct: 100 });
  assert.deepEqual(e.rate.none, { n: 10, closed: 10, yes: 0, pct: 0 });
  assert.equal(e.train + e.test, 20);
  assert.equal(e.brierLabel, 0, "札が結末を分ける時は札の Brier が 0");
  assert.ok(e.brierBase !== null && e.brierBase > 0.2, "全体の割合で当てると外れる");
  assert.equal(e.gainPct, 100);
  const v = orderEffectOf(xs, "v14");
  assert.ok(v.test === 0 && v.brierBase === null && v.gainPct === null, "結末の無い key は数えない");
  assert.ok(v.rate.peak.n === 10 && v.rate.peak.closed === 0 && v.rate.peak.pct === null, "窓の閉じていない番は割合の分母に入れない");
  const odd = orderEffectOf([...xs, { conv: "a99", at: NOW - 50 * D, label: "none", v14: null, a30: false, s7: false }], "a30");
  assert.deepEqual([odd.train, odd.test], [11, 10], "前は古い会話・後は新しい会話（逆にしない）");
  const rare: OrderSample[] = [];
  for (let i = 0; i < 20; i++) rare.push({ conv: `r${String(i).padStart(2, "0")}`, at: NOW - (40 - i) * D, label: i % 10 < 4 ? "rare" : "none", v14: null, a30: i < 10 && i % 10 < 4, s7: null });
  const re = orderEffectOf(rare, "a30", 5);
  assert.ok(re.brierLabel === 0.064 && re.brierBase === 0.16 && re.gainPct === 60, `前に5番より少ない札は全体の割合で当てる（${re.brierLabel}・${re.brierBase}・${re.gainPct}）`);
  const worse = orderEffectOf(rare.map((x) => ({ ...x, a30: x.conv < "r10" ? x.label === "none" : x.label === "rare" })), "a30", 1);
  assert.ok(worse.gainPct !== null && worse.gainPct < 0, "札が外れる向きの時は改善が負");
  const few = orderEffectOf(xs.map((x, i) => ({ ...x, label: i < 4 ? "rare" : x.label })), "a30", 5);
  assert.ok(few.rate.rare.n === 4, "数の少ない札も割合には出す");
  assert.equal(sigMonotoneOf({ none: { n: 9, closed: 9, yes: 1, pct: 11.1 }, soft: { n: 9, closed: 9, yes: 2, pct: 22.2 }, peak: { n: 9, closed: 9, yes: 5, pct: 55.6 } }), true);
  assert.equal(sigMonotoneOf({ none: { n: 9, closed: 9, yes: 5, pct: 55.6 }, peak: { n: 9, closed: 9, yes: 1, pct: 11.1 } }), false);
  assert.equal(sigMonotoneOf({ none: { n: 9, closed: 9, yes: 1, pct: 11.1 }, peak: { n: 2, closed: 2, yes: 2, pct: 100 } }), null, "数の少ない札は並びに入れない");
  assert.equal(sigMonotoneOf({ none: { n: 9, closed: 9, yes: 1, pct: 11.1 }, soft: { n: 9, closed: 9, yes: 1, pct: 11.1 } }), true, "同じ割合は並びを崩さない");
});

t("数え: 欄×駅・照らせない訳・読み無し・札×一手の重なり・札→駅の表と札×表の駅（足し④）・使い回しの疑い（足し②）・入力の並びに依らない", () => {
  const at0 = NOW - 60 * D;
  const xs: GraspTurnIn[] = [
    turn({ conv: "c1", at: at0, routeNode: "hearing", actKind: "reply", aims: ["promise"], f: { stage_now: "searching", checkpoint_stage: "hearing", route: "hearing|-|-", customer_intent: "question", purchase_signal: "none" } }),
    // 同じ札のまま駅が提案中へ: sg searching は当たり（3駅）・cp hearing は外れ＝使い回しの疑い・ar hearing も外れ＝疑い
    turn({ conv: "c1", at: at0 + D, routeNode: "proposing", actKind: "aix", aixType: "property_send", f: { stage_now: "searching", checkpoint_stage: "hearing", route: "hearing|-|-", customer_intent: "question", purchase_signal: "soft" } }),
    turn({ conv: "c1", at: at0 + 2 * D, routeNode: "estimate", actKind: "aix", aixType: "estimate_sheet", f: { stage_now: "estimate_sent", checkpoint_stage: "proposing", route: "estimate|-|-", customer_intent: "decision", purchase_signal: "strong" } }),
    turn({ conv: "c2", at: at0, routeNode: null, f: { stage_now: "proposing" } }),
    turn({ conv: "c2", at: at0 + D, routeNode: "won", f: { stage_now: "applying" } }),
    turn({ conv: "c3", at: at0, routeNode: "proposing", f: null }),
    turn({ conv: "c3", at: at0 + D, routeNode: "proposing", f: {} }),
  ];
  const g = graspHitTallyOf(xs, NOW);
  assert.equal(g.version, GRASP_HIT_VERSION);
  assert.deepEqual(g.cover, { turns: 7, withGrasp: 6, noGrasp: 1, noStation: 1, outOfMap: 1, badTime: 0 });
  const sg = g.keys.sg, cp = g.keys.cp, ar = g.keys.ar;
  assert.deepEqual([sg.judged, sg.hit, sg.miss, sg.suspectReuse], [3, 3, 0, 0]);
  assert.deepEqual(sg.unjudged, { 駅が無い: 1, 地図の外の駅: 1, 札が空: 1 });
  // cp は語の集まりで照らす: proposing の札は見積の駅でも当たり（駅ぴったりでは外れ＝exact に残す）
  assert.deepEqual([cp.judged, cp.hit, cp.miss, cp.suspectReuse], [3, 2, 1, 1]);
  assert.deepEqual(cp.byStation, { hearing: { n: 1, hit: 1, miss: 0, suspectReuse: 0, exactHit: 1 }, proposing: { n: 1, hit: 0, miss: 1, suspectReuse: 1, exactHit: 0 }, estimate: { n: 1, hit: 1, miss: 0, suspectReuse: 0, exactHit: 0 } });
  assert.deepEqual(cp.exact, { judged: 3, hit: 1 }, "駅がぴったり合った数（分母は集まりの当たりと同じ照らせた番）");
  assert.deepEqual(cp.stationMap, { hearing: ["inquiry", "hearing"], proposing: ["pickup", "proposing", "interested", "estimate"] });
  assert.equal(sg.exact, undefined, "駅1つで照らす欄に exact は無い");
  assert.equal(sg.byStation.hearing?.exactHit, undefined);
  assert.deepEqual([sg.independent, cp.independent, ar.independent], [true, true, false]);
  assert.deepEqual([ar.judged, ar.hit, ar.miss, ar.suspectReuse], [3, 2, 1, 1]);
  assert.deepEqual(cp.unjudged, { 札が空: 3 }, "札の無い番は駅が無くても札が空");
  const lone = graspHitTallyOf([turn({ conv: "e1", at: at0, routeNode: null, f: { stage_now: "proposing" } })], NOW);
  assert.deepEqual(lone.cover, { turns: 1, withGrasp: 1, noGrasp: 0, noStation: 1, outOfMap: 0, badTime: 0 }, "駅の無い番と地図の外の番は分けて数える");
  assert.deepEqual(sg.stationMap, { searching: ["hearing", "pickup", "proposing"], estimate_sent: ["estimate"], proposing: ["proposing"], applying: ["applying"] });
  assert.deepEqual(sg.stationCross?.searching, { hearing: 1, proposing: 1 });
  assert.deepEqual(sg.stationCross?.proposing, { 駅なし: 1 });
  assert.deepEqual(g.keys.intent.cross, { question: { "返信:promise": 1, "AIX:物件": 1 }, decision: { "AIX:費用": 1 } });
  assert.equal(g.keys.intent.stationMap, undefined, "表の欄に駅の表は無い");
  assert.deepEqual(g.keys.sig.labels, { none: 1, soft: 1, strong: 1 });
  assert.equal(g.order.sig.a30.rate.none.n, 1, "買う合図の札の無い番は並びに入れない（none に数えない）");
  assert.equal(g.order.hes.a30.rate[HES_NONE].n, 6, "迷いの無い番も並びの効きに入る");
  const same = graspHitTallyOf([
    turn({ conv: "d1", at: at0, routeNode: "estimate", f: { checkpoint_stage: "viewing" } }),
    turn({ conv: "d1", at: at0 + D, routeNode: "estimate", f: { checkpoint_stage: "viewing" } }),
  ], NOW);
  assert.deepEqual([same.keys.cp.miss, same.keys.cp.suspectReuse], [2, 0], "同じ駅で同じ札の外れは使い回しの疑いにしない（駅が変わった時だけ）");
  const shuffled = graspHitTallyOf([xs[4], xs[1], xs[6], xs[0], xs[3], xs[2], xs[5]], NOW);
  assert.deepEqual(shuffled, g, "入力の並びに依らない");
});

t("行: scope takeuchi・名は grasp:hit:<鍵>・段は当たりの割合・買う合図と迷いは Brier の改善・表の欄と照らせた 0 の欄は出さない・CHECK と重なりの照らしを通る", () => {
  const xs: GraspTurnIn[] = [];
  for (let i = 0; i < 24; i++) {
    const at = NOW - (80 - i) * D;
    xs.push(turn({ conv: `c${i}`, at, routeNode: i % 3 ? "proposing" : "estimate", outcome: { at: iso(at), ...(i % 2 ? { applied: jstDay(at + 5 * D) } : {}) },
      f: { stage_now: "proposing", purchase_signal: i % 2 ? "peak" : "none", customer_intent: "question" } }));
  }
  const g = graspHitTallyOf(xs, NOW);
  const rows = graspHitQualityRows(g, "2026-12-31");
  assert.deepEqual(rows.map((r) => r.metric), ["grasp:hit:sg", "grasp:hit:sig", "grasp:hit:hes"], "cp・ar は札が無い＝照らせた 0 で出さない・意図は表の OK 待ち");
  for (const r of rows) { assert.equal(r.scope, "takeuchi"); assert.equal(r.source, GRASP_HIT_SOURCE); assert.equal(r.day, "2026-12-31"); }
  const sg = rows[0];
  assert.equal(sg.value, Math.round((16 / 24) * 1000) / 10); assert.equal(sg.n, 24);
  assert.deepEqual(Object.keys(sg.detail.by_station as object), ["estimate", "proposing"], "外れの多い駅から");
  assert.equal(rows[1].value, 100, "買う合図が申込を分ける時の改善");
  assert.deepEqual(qualityDailyRowProblems(rows), { badScope: [], dupKeys: [] });
  const lines = graspHitLinesOf(g);
  assert.match(lines[0], /^把握の欄ごとの当たり（grasp-hit@2・竹内さんの本線の番 24・読みあり 24/);
  assert.ok(lines.some((l) => l.startsWith("  段 sg: 当たり 16/24（66.7%）・使い回しの疑い 0")), "見出しの数は当たり/照らせた の形");
  assert.equal(sg.detail.independent, true);
  assert.equal(sg.detail.exact, undefined);
  // cp（語の集まり）と ar（参考）の行
  const ys: GraspTurnIn[] = [
    turn({ conv: "p1", at: NOW - 50 * D, routeNode: "pickup", f: { checkpoint_stage: "proposing", route: "pickup|-|-" } }),
    turn({ conv: "p2", at: NOW - 49 * D, routeNode: "estimate", f: { checkpoint_stage: "proposing", route: "estimate|-|-" } }),
    turn({ conv: "p3", at: NOW - 48 * D, routeNode: "proposing", f: { checkpoint_stage: "proposing", route: "proposing|-|-" } }),
  ];
  const gy = graspHitTallyOf(ys, NOW);
  const ry = graspHitQualityRows(gy, "2026-12-31");
  const cpRow = ry.find((r) => r.metric === "grasp:hit:cp"), arRow = ry.find((r) => r.metric === "grasp:hit:ar");
  assert.equal(cpRow?.value, 100, "見出しは語の集まりの当たり");
  assert.deepEqual(cpRow?.detail.exact, { hit: 1, judged: 3, pct: 33.3, how: "駅がぴったり合った数（route-record.sameStation）" }, "駅ぴったりの数も detail に残す");
  assert.equal(cpRow?.detail.independent, true);
  assert.deepEqual((cpRow?.detail.by_station as Record<string, unknown>).pickup, { n: 1, hit: 1, miss: 0, suspectReuse: 0, exactHit: 0, hit_pct: 100, exact_pct: 0 });
  assert.match(String(cpRow?.detail.how), /CP_NODES_OF/);
  assert.equal(arRow?.detail.independent, false, "ar は独立した正解ではない印");
  assert.equal(arRow?.detail.independent_note, NOT_INDEPENDENT_NOTE);
  const ly = graspHitLinesOf(gy);
  assert.ok(ly.some((l) => l.startsWith("  段 cp: 当たり 3/3（100%・語の集まりで照らす）・駅ぴったり 1/3（33.3%）")), ly.join("\n"));
  const arLine = ly.find((l) => l.startsWith("  段 ar"));
  assert.ok(arLine && arLine.startsWith("  段 ar（参考・") && arLine.includes("一致 3/3") && !arLine.includes("当たり 3/3"), "ar の行は参考で、当たりと書かない");
  assert.ok(lines.some((l) => l.startsWith("  意図 intent: 読み 24（question 24）・次の一手と合う表は OK 待ち")));
  assert.ok(!lines.join("\n").includes("c1"), "会話の id は行に出さない");
  assert.deepEqual(graspHitQualityRows(graspHitTallyOf([], NOW), "2026-12-31"), [], "番の無い朝は行なし（推測で 0 にしない）");
});

t("悪い入力: grasp が文字や配列・f が null・札が数や物・時刻が壊れた番でも落ちず、読み無しか札が空に数える", () => {
  const junk: GraspTurnIn[] = [
    { ...turn({ conv: "x", at: NOW - D }), grasp: "壊れた" as unknown as GraspTurnIn["grasp"] },
    { ...turn({ conv: "x", at: NOW - D }), grasp: { f: null } },
    { ...turn({ conv: "x", at: NOW - D, routeNode: "proposing" }), grasp: { f: { stage_now: { a: 1 }, route: 5, purchase_signal: ["peak"] } } },
    { ...turn({ conv: "y", at: NOW - D, routeNode: "proposing", f: { stage_now: "proposing" } }), turnAt: "壊れた", outcome: { at: "壊れた" } },
  ];
  const g = graspHitTallyOf(junk, NOW);
  assert.equal(g.cover.noGrasp, 2); assert.equal(g.cover.withGrasp, 2); assert.equal(g.cover.badTime, 1);
  assert.equal(g.keys.sg.unjudged["札が空"], 1); assert.equal(g.keys.sg.hit, 1, "時刻が壊れても駅の照らしはする");
  assert.equal(g.keys.sig.read, 0);
  assert.equal(g.order.hes.a30.rate[HES_NONE]?.n, 1, "時刻の壊れた番は結末の並びに入れない");
});

t("表の行の読み: 札と駅と時刻と結末の列だけ（文の列 situation・situation_v2・focus は読まない）・型の違う列は null・aims は文字だけ", () => {
  assert.deepEqual(GRASP_HIT_TV_COLUMNS, ["conversation_id", "turn_at", "route_node", "act_kind", "aix_type", "aims", "outcome", "next_at", "backdata_at", "grasp"]);
  for (const c of ["situation", "situation_v2", "focus"]) assert.ok(!GRASP_HIT_TV_COLUMNS.includes(c), `文の列は読まない: ${c}`);
  const r = graspTurnInOfRow({ conversation_id: "c1", turn_at: "2026-12-01T00:00:00.000Z", route_node: "proposing", act_kind: "aix", aix_type: "viewing_invite", aims: ["answer", 3, null], outcome: { at: "2026-12-01T00:00:00.000Z", applied: "2026-12-05" }, next_at: "2026-12-01T03:00:00.000Z", backdata_at: "2026-12-30T00:00:00.000Z", grasp: { f: { stage_now: "proposing" }, id: "x" } });
  assert.deepEqual(r, { conv: "c1", turnAt: "2026-12-01T00:00:00.000Z", routeNode: "proposing", actKind: "aix", aixType: "viewing_invite", aims: ["answer"], outcome: { at: "2026-12-01T00:00:00.000Z", applied: "2026-12-05" }, nextAt: "2026-12-01T03:00:00.000Z", backdataAt: "2026-12-30T00:00:00.000Z", grasp: { f: { stage_now: "proposing" } } });
  const bad = graspTurnInOfRow({ conversation_id: "c2", turn_at: "x", route_node: 5 as unknown as string, act_kind: null, aix_type: [] as unknown as string, aims: "answer", outcome: [1], next_at: 7 as unknown as string, backdata_at: null, grasp: ["f"] });
  assert.deepEqual(bad, { conv: "c2", turnAt: "x", routeNode: null, actKind: null, aixType: null, aims: null, outcome: null, nextAt: null, backdataAt: null, grasp: null });
  assert.deepEqual(graspTurnInOfRow({ conversation_id: "c3", turn_at: "x", grasp: { f: "壊れた" } }).grasp, { f: null }, "f が物でない grasp は読み無しに数える");
  assert.equal(graspHitTallyOf([graspTurnInOfRow({ conversation_id: "c3", turn_at: "x", grasp: { f: "壊れた" } })], NOW).cover.noGrasp, 1);
});

t("台本の配線: 朝の数え（grasp-hit-daily.ts）は --hit の時だけ数え、書くのは --write と --hit の両方の時だけ（今の朝の鎖の --write の動きは変えない）", () => {
  const src = readFileSync(join(__dirname, "..", "..", "grasp-hit-daily.ts"), "utf8");
  assert.ok(src.includes("const HIT = process.argv.includes(\"--hit\");"));
  assert.ok(src.includes("if (HIT) {") && src.includes("graspHitTallyOf(") && src.includes("graspHitQualityRows("));
  assert.ok(src.includes("...(WRITE && HIT ? hitRows : [])") && src.indexOf("if (!WRITE) {") > src.indexOf("if (HIT) {"), "書くのは両方の時だけ（数えるのは書かない時も）");
  assert.ok(src.includes(".eq(\"writer\", \"takeuchi\")") && src.includes("splitTurnRows("), "竹内さんの本線の番だけ");
  assert.ok(src.includes("const head = hitRows.filter((r) => r.detail.independent !== false), ref = hitRows.filter((r) => r.detail.independent === false);") && src.includes("参考（独立した正解ではない）"), "独立した正解でない欄（ar）は行の案の見出しに混ぜず参考に分ける");
});

t("台本の配線 v7（#1965・朝の鎖に --hit）: 当たりの数えが落ちても grasp:substate は書く・落ちた朝は書いた後に終わりの番号 1", () => {
  const src = readFileSync(join(__dirname, "..", "..", "grasp-hit-daily.ts"), "utf8").replace(/\r\n/g, "\n");
  const hitAt = src.indexOf("  if (HIT) {\n    try {"), catchAt = src.indexOf("    } catch (e) {", hitAt), noWrite = src.indexOf("  if (!WRITE) {"), up = src.indexOf('sb.from("quality_daily").upsert(q');
  assert.ok(src.includes("let hitFailed: string | null = null;"), "落ちた訳の置き場");
  assert.ok(hitAt > 0 && catchAt > hitAt && noWrite > catchAt && up > noWrite, "数えは try の中・catch は書く前・書くのは後");
  const catchBody = src.slice(catchAt, noWrite);
  assert.ok(catchBody.includes("hitFailed = ") && catchBody.includes("hitRows = [];"), "落ちた時は grasp:hit の行を書かない（推測で 0 にしない）");
  assert.ok(!/process\.exit|throw /.test(catchBody), "catch の中で止めない＝grasp:substate は書く");
  assert.ok(/if \(!WRITE\) \{[^\n]*if \(hitFailed\) process\.exit\(1\); return; \}/.test(src), "書かない回も落ちた事は終わりの番号 1");
  assert.ok(/\n  if \(hitFailed\) process\.exit\(1\);\n\}/.test(src.slice(up)), "書いた後に終わりの番号 1");
});

// 2026-12-31 作業員W2（台帳 #2148 案B）: 辞書に無い札。辞書の値の組（set・#2148 案A）がある欄だけ数え、組の無い欄（値の例だけ）は数えない
t("辞書に無い札（#2148 案B）: 組のある欄だけ数える・組の中の札（consultation も）は数えない・組の外の札と数・組の無い欄は持たない・行（quality_daily）は変えない・朝の行に出す", () => {
  assert.deepEqual(GRASP_HIT_FIELDS.filter((d) => dictSetOf(d.key)).map((d) => d.key), ["intent", "emo"], "組があるのは意図と気持ち（#2147）");
  assert.ok(dictSetOf("intent")!.includes("consultation"));
  assert.equal(dictSetOf("ms"), null, "組の無い欄（値の例 values は組ではない）");
  const at0 = Date.parse("2026-11-01T01:00:00.000Z");
  const xs = ["question", "consultation", "desire", "other_intent", "other_intent", "chat"].map((l, i) => turn({ conv: `k${i % 2}`, at: at0 + i * D, routeNode: "proposing", f: { customer_intent: l, emotion: "前向き", stage_now: "proposing" } }));
  const g = graspHitTallyOf(xs, NOW);
  assert.deepEqual(g.keys.intent.offDict, { n: 2, recent: 0, labels: { other_intent: 2 } }, "意図は切れも旧の札も持たない・11月の番は直近の外");
  assert.equal(g.keys.intent.read, 6, "読みの数は今まで通り");
  assert.equal(g.keys.ms.offDict, undefined, "組の無い欄は数えない");
  assert.equal(g.keys.sg.offDict, undefined);
  // 本番の形: consultation は組の中＝0（案A の前は辞書の値の例に無かった）
  const prod = graspHitTallyOf([turn({ conv: "p", at: at0, f: { customer_intent: "consultation" } })], NOW);
  assert.deepEqual(prod.keys.intent.offDict, { n: 0, recent: 0, labels: {} });
  // 行は変えない（組の数えは quality_daily に入れない＝新しい名前を作らない・意図は表の欄で行を出さない）
  const rows = graspHitQualityRows(g, "2026-12-31");
  assert.ok(rows.every((r) => !JSON.stringify(r.detail).includes("offDict") && !JSON.stringify(r.detail).includes("辞書に無い")));
  assert.ok(!rows.some((r) => r.metric === graspHitMetricOf("intent")));
  // 朝の行: 組のある欄は 0 も出す・組の無い欄には出さない
  const lines = graspHitLinesOf(g);
  assert.ok(lines.some((l) => l.startsWith("  意図 intent: 読み 6（") && l.endsWith("・辞書に無い札 2（other_intent 2）・うち直近14日 0")), lines.join("\n"));
  assert.ok(graspHitLinesOf(prod).some((l) => l.startsWith("  意図 intent: 読み 1（consultation 1）") && l.endsWith("・辞書に無い札 0")));
  assert.deepEqual(lines.filter((l) => l.includes("辞書に無い札")).map((l) => l.trim().split(" ")[1].replace(/:$/, "")), ["intent", "emo"], "組の無い欄の行には出さない");
  // 悪い入力: 札が空・数・物の番は読み無しのまま数えない
  const bad = graspHitTallyOf([turn({ conv: "b", at: at0, f: { customer_intent: "" } }), turn({ conv: "b", at: at0 + D, f: { customer_intent: 3 } }), turn({ conv: "b", at: at0 + 2 * D, f: { customer_intent: { x: 1 } } })], NOW);
  assert.deepEqual(bad.keys.intent.offDict, { n: 0, recent: 0, labels: {} });
  assert.equal(bad.keys.intent.read, 0);
});

// 2026-12-31 作業員W2（台帳 #2147・統括役 12/31 14時台の OK）: 気持ちの札の分け。切れは組の札に寄せ、旧の札は辞書に無い札に入れず分け、揺れは辞書に無い札。直近14日も並べる
t("気持ちの札の分け（#2147）: 組の中・切れ（組の札に寄せる）・旧の札・辞書に無い札・直近14日の境目・朝の行は全部の期間と直近を並べる・意図の行は今のまま・行（quality_daily）は変えない", () => {
  assert.equal(OFF_DICT_RECENT_DAYS, 14);
  const fe = digestFieldOf("emo")!;
  assert.deepEqual(dictClassOf(fe, "審査の不安(前向き)"), { kind: "in", label: "審査の不安(前向き)" });
  assert.deepEqual(dictClassOf(fe, "迷い"), { kind: "in", label: "迷い" });
  assert.deepEqual(dictClassOf(fe, "先に取られる不安(前"), { kind: "cut", label: "先に取られる不安(前向き)" });
  assert.deepEqual(dictClassOf(fe, "前向き"), { kind: "old", label: "前向き" });
  assert.deepEqual(dictClassOf(fe, "冷めかけ"), { kind: "old", label: "冷めかけ" });
  assert.deepEqual(dictClassOf(fe, "刺さってる"), { kind: "off", label: "刺さってる" });
  assert.deepEqual(dictClassOf(fe, "先に取られる"), { kind: "off", label: "先に取られる" }, "字数より短い頭は切れでない");
  assert.deepEqual(dictClassOf(digestFieldOf("intent"), "consultation"), { kind: "in", label: "consultation" });
  assert.equal(dictClassOf(digestFieldOf("ms"), "迷い"), null, "組の無い欄は分けない");
  assert.equal(dictClassOf(null, "迷い"), null);
  // 悪い入力: 組の札2つが同じ頭（切れの元が1つに決まらない）・字数 0・小数は切れにしない
  assert.deepEqual(dictClassOf({ set: ["あいうえおかきくけこさ", "あいうえおかきくけこし"], setCap: 10 }, "あいうえおかきくけこ"), { kind: "off", label: "あいうえおかきくけこ" });
  assert.deepEqual(dictClassOf({ set: ["あいうえおかきくけこさ"], setCap: 0 }, "あいうえおかきくけこ"), { kind: "off", label: "あいうえおかきくけこ" });
  assert.deepEqual(dictClassOf({ set: ["あいうえおかきくけこさ"], setCap: 9.5 }, "あいうえおかきくけこ"), { kind: "off", label: "あいうえおかきくけこ" });
  assert.deepEqual(dictClassOf({ set: ["あいうえおかきくけこさ"], setCap: 10 }, "あいうえおかきくけこ"), { kind: "cut", label: "あいうえおかきくけこさ" });
  // 数え: 10月の番（直近の外）と今の番（直近14日の中）
  const old0 = Date.parse("2026-10-01T01:00:00.000Z"), new0 = NOW - 5 * D;
  const emos: Array<[string, number]> = [
    ["前向き", old0], ["普通", old0 + D], ["刺さってる", old0 + 2 * D], ["先に取られる不安(前", old0 + 3 * D],
    ["先に取られる不安(前", new0], ["審査の不安(前向き)", new0 + D], ["迷い", new0 + 2 * D], ["前向き", new0 + 3 * D], ["刺さってる", new0 + 4 * D],
  ];
  const xs = emos.map(([e, at], i) => turn({ conv: `e${i % 3}`, at, routeNode: "proposing", f: { emotion: e, customer_intent: "question", stage_now: "proposing" } }));
  const g = graspHitTallyOf(xs, NOW);
  assert.deepEqual(g.keys.emo.offDict, { n: 2, recent: 1, labels: { 刺さってる: 2 }, cut: { n: 2, recent: 1, labels: { "先に取られる不安(前": 2 } }, old: { n: 3, recent: 1 } });
  assert.equal(g.keys.emo.read, 9, "読みの数は分けても同じ");
  assert.equal(g.keys.emo.labels["先に取られる不安(前向き)"], 2, "切れは組の札に寄せて数える");
  assert.equal(g.keys.emo.labels["先に取られる不安(前"], undefined);
  assert.ok(!!g.keys.emo.cross["先に取られる不安(前向き)"] && !g.keys.emo.cross["先に取られる不安(前"], "札×一手も寄せた札で数える");
  assert.deepEqual(g.keys.intent.offDict, { n: 0, recent: 0, labels: {} }, "意図は切れも旧の札も持たない");
  // 直近14日の境目: 13日前は中・15日前は外・時刻の読めない番は外
  const edge = graspHitTallyOf([turn({ conv: "x", at: NOW - 13 * D, f: { emotion: "刺さってる" } }), turn({ conv: "x", at: NOW - 15 * D, f: { emotion: "刺さってる" } }), { ...turn({ conv: "y", at: NOW, f: { emotion: "刺さってる" } }), turnAt: "x" }], NOW);
  assert.deepEqual([edge.keys.emo.offDict!.n, edge.keys.emo.offDict!.recent], [3, 1]);
  // 朝の行: 全部の期間の数と直近14日を並べる（窓は本番の見張りだけ・12/24 の決め）・意図の行の字は今のまま
  const lines = graspHitLinesOf(g);
  const emoLine = lines.find((l) => l.startsWith("  気持ち emo: 読み 9（")) ?? "";
  assert.ok(emoLine.endsWith("・辞書に無い札 2（刺さってる 2）・うち直近14日 1・切れ 2（組の札に寄せた: 先に取られる不安(前 2・うち直近14日 1）・旧の札 3（うち直近14日 1）"), emoLine);
  assert.ok(lines.some((l) => l.startsWith("  意図 intent: 読み 9（question 9）") && l.endsWith("・辞書に無い札 0")), "意図の行の字は今のまま");
  assert.equal(offDictTextOf({ n: 0, recent: 0, labels: {}, cut: { n: 0, recent: 0, labels: {} }, old: { n: 0, recent: 0 } }), "・辞書に無い札 0", "切れと旧の札は1つ以上の時だけ出す");
  // 行（quality_daily）は変えない（気持ちも意図も表の欄で行を出さない）
  const rows = graspHitQualityRows(g, "2026-12-31");
  assert.ok(rows.every((r) => !/offDict|辞書に無い札|旧の札|組の札に寄せた/.test(JSON.stringify(r.detail))));
  assert.ok(!rows.some((r) => r.metric === graspHitMetricOf("emo") || r.metric === graspHitMetricOf("intent")));
});

console.log(`grasp-hit ok ${ok}`);
