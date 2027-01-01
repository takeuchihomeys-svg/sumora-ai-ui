// 試験の判定と本番の影の向きが合う率（台帳 #2184・作業員W2・2027-01-01・LLM 0・DB 0）
// 実行: npx tsx scripts/lib/__tests__/exam-shadow-agree.test.ts
//   ① 向きの読み: 1本ずつの組（悪化／悪化0 と効いた問題）・全部 on の組の効き（#1704 の判定の名の全部を表で止める）・影（増と減）
//   ② 晩の結果の表の時の順（晩の初め D → 朝の回 D → 晩の初め D+1・名の並べ替えのままにしない）
//   ③ 試験の面: 同じ label は後の物・2本以上 on の組／名の無い組／窓の外／読めない時刻は使わない・判定のある一番新しい組（at の順）・全部 on の組へ戻る・試験の中の食い違い
//   ④ 影の面: 窓・数えない名・試験の会話・当たりの無い行を落とす・増／減／両方／どちらも
//   ⑤ 見張りの番との結び: ぴったり → 2分以内の一番近い番（境目を両側から）→ 結べない・同じ時刻が2つの時は近い番
//   ⑥ 合う・食い違う（逆向き・試験は動かず・影は動かず）・片方だけは率に入れない・n が 0 の時は値なし
//   ⑦ 全部の数え（different だけ・入口ごと・影の行の数ごと・verdict ごと・provider ごと・結び）と朝の1行
//   ⑧ quality_daily の1行（scope の CHECK と照らして問題なし・会話の id と時刻を持たない）
//   ⑨ 台本の形（夜だけの門・--write の時だけ書く・照らし→upsert・消さない・読む列は数える列だけ・本文の欄を読まない・試験の会話を除く）と見つけ方の自己点検
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  EXAM_SHADOW_AGREE_METRIC, EXAM_SHADOW_AGREE_VERSION, EXAM_SHADOW_AGREE_WINDOW_DAYS, EXAM_SHADOW_JOIN_MS, EXAM_SHADOW_MIN_SCORED_STEPS, EXAM_SHADOW_NAMES_MAX,
  VERDICT_UNJOINED, VERDICT_EMPTY, VERDICT_DIFFERENT, DISAGREE_KINDS,
  nightDirOf, allOnDirOf, shadowDirOf, nightResultFilesOf, examSidesOf, usableShadowRows, shadowSidesOf, joinWatchVerdicts, disagreeKindOf, agreeOf, examSidesFrom,
  examShadowAgreeOf, examShadowAgreeLineOf, examShadowAgreeRowOf,
  type ExamGroupLite, type ShadowRowLite, type WatchTurnLite, type ExamSide, type ShadowSide,
} from "../exam-shadow-agree";
import { SWITCH_EFFECT_VERDICTS } from "../switch-effect";
import { qualityDailyRowProblems } from "../quality-daily-scope";
import { SHADOW_NO_MARK_NAME, SHADOW_DS_SKIP_NAME } from "../../../app/lib/brain-shadow";
import { YUMA_CONVERSATION_ID } from "../../../app/lib/test-conversations";
import { codeLinesOf } from "../llm-reach";
export {};
let passed = 0, failed = 0;
const t = (name: string, ok: boolean, extra?: unknown) => { if (ok) { passed++; console.log(`  ✓ ${name}`); } else { failed++; console.log(`  ✗ ${name}`, extra ?? ""); } };
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const DAY = 86_400_000;
const NOW = Date.parse("2026-12-31T21:40:00.000Z"); // JST 2027-01-01 06:40（朝の回）
const iso = (ms: number) => new Date(ms).toISOString();
const ago = (d: number) => iso(NOW - d * DAY);

// ① 向きの読み
{
  const KINDS = ["悪化0", "悪化", "少ない", "基準なし", "届かず", "その他"];
  t("①: 1本ずつの組は 悪化＝−1・悪化0 で効いた問題あり＝+1・効いた問題0＝0・ほか（少ない・基準なし・届かず・その他）＝なし",
    eq(KINDS.map((k) => nightDirOf({ kind: k, effect: [] })), [0, -1, null, null, null, null]) && nightDirOf({ kind: "悪化0", effect: ["q1"] }) === 1 && nightDirOf({ kind: "悪化", effect: ["q1"] }) === -1);
  t("①: 1本ずつの組の読めない種類・effect の無い組（null）は 悪化0 で0・知らない種類はなし", nightDirOf({ kind: "悪化0", effect: null }) === 0 && nightDirOf({ kind: "悪化0" }) === 0 && nightDirOf({ kind: "?", effect: ["q1"] }) === null && nightDirOf({ kind: "", effect: [] }) === null);
  // 全部 on の組の判定の名を全部並べて止める（名が増えたら、この表と読み方を一緒に見直す）
  t("①: 全部 on の組の効き（#1704 の判定の名の全部）は 効きあり＝+1・効きの外れ＝−1・どちらとも＝0・ほか＝なし",
    eq(SWITCH_EFFECT_VERDICTS, ["効きあり", "効きの外れ", "どちらとも", "まだ少ない", "寄せられない", "届いていない", "測れない", "印なし"]) && eq(SWITCH_EFFECT_VERDICTS.map((v) => allOnDirOf(v)), [1, -1, 0, null, null, null, null, null]), SWITCH_EFFECT_VERDICTS.map((v) => [v, allOnDirOf(v)]));
  t("①: 全部 on の組の効きの空・知らない名はなし", allOnDirOf(null) === null && allOnDirOf(undefined) === null && allOnDirOf("") === null && allOnDirOf("効きあり ") === null);
  t("①: 影は 増＞減＝+1・増＜減＝−1・同じ（0 と 0 も）＝0", shadowDirOf(2, 1) === 1 && shadowDirOf(1, 2) === -1 && shadowDirOf(3, 3) === 0 && shadowDirOf(0, 0) === 0 && shadowDirOf(1, 0) === 1 && shadowDirOf(0, 1) === -1);
}

// ② 晩の結果の表の時の順
{
  const names = [
    "route-progress-60d-2026-12-30-night-results-morning.json", "route-progress-60d-2026-12-30-night-results.json",
    "route-progress-60d-2026-12-29-night-results.json", "route-progress-60d-2026-12-31-night-results.json", "route-progress-60d-2026-12-29-night-results-morning.json",
    "route-progress-60d-2026-12-30.json", "route-progress-60d-2026-12-30-night-results-x.json", "x-route-progress-60d-2026-12-30-night-results.json", "night-results-morning-last.json",
  ];
  const got = nightResultFilesOf(names);
  t("②: 晩の初め D → 朝の回 D → 晩の初め D+1 の順（名の並べ替えのままだと朝の回が前に来る）", eq(got, [
    "route-progress-60d-2026-12-29-night-results.json", "route-progress-60d-2026-12-29-night-results-morning.json",
    "route-progress-60d-2026-12-30-night-results.json", "route-progress-60d-2026-12-30-night-results-morning.json",
    "route-progress-60d-2026-12-31-night-results.json",
  ]), got);
  t("②: 自己点検（名の並べ替えだけでは朝の回が前＝並べ直しが要る）", [...names].sort().indexOf("route-progress-60d-2026-12-30-night-results-morning.json") < [...names].sort().indexOf("route-progress-60d-2026-12-30-night-results.json"));
  t("②: 表でない名（照らしの表・違う尾・頭に字・控え）は入れない・空は空", got.length === 5 && nightResultFilesOf([]).length === 0);
}

// ③ 試験の面
const G = (label: string, sw: string, kind: string, atMs: number, effect: string[] = [], on?: string[]): ExamGroupLite => ({ label, switch: sw, onSwitches: on ?? (sw ? [sw] : []), at: iso(atMs), kind, effect });
{
  // 判定のある一番新しい組（at の順・渡した順でない）
  const r = examSidesOf([G("x3", "X", "少ない", NOW - 1 * DAY), G("x1", "X", "悪化", NOW - 5 * DAY), G("x2", "X", "悪化0", NOW - 3 * DAY)], [], { nowMs: NOW });
  const x = r.sides.find((s) => s.sw === "X");
  t("③: 判定のある組のうち一番新しい組（at の順・後の 少ない は判定なしで飛ばす）の向き", !!x && x.dir === 0 && x.src === "single" && x.single.label === "x2" && x.single.groups === 3 && eq(x.single.kinds, { "悪化": 1, "悪化0": 1, "少ない": 1 }), x);
  const r2 = examSidesOf([G("x2", "X", "悪化0", NOW - 3 * DAY), G("x1", "X", "悪化", NOW - 5 * DAY)], [], { nowMs: NOW });
  t("③: 渡す順を入れ替えても同じ（at の順）", r2.sides[0].dir === 0 && r2.sides[0].single.label === "x2");
  // 同じ label は後の物（表の時の順に渡す）
  const d = examSidesOf([G("a1", "A", "少ない", NOW - 2 * DAY), G("a1", "A", "悪化", NOW - 2 * DAY)], [], { nowMs: NOW });
  t("③: 同じ label は後の物が勝つ（数は dupLabel）", d.sides[0].dir === -1 && d.sides[0].single.groups === 1 && d.skipped.dupLabel === 1, d);
  // 使わない組
  const s = examSidesOf([
    G("m", "M", "悪化", NOW - DAY, [], ["M", "N"]), G("n", "", "悪化", NOW - DAY, [], []), G("o", "O", "悪化", NOW - 31 * DAY),
    { label: "b", switch: "B", onSwitches: ["B"], at: "x", kind: "悪化" }, G("on", "", "悪化0", NOW - DAY, ["q1"], ["P"]),
  ], [], { nowMs: NOW });
  t("③: 2本以上 on の組・名の無い組・窓（30日）の外・読めない時刻は使わない（数は skipped）", eq(s.skipped, { bad: 1, multi: 1, noSwitch: 1, outside: 1, dupLabel: 0 }) && eq(s.sides.map((x) => x.sw), ["P"]), s);
  t("③: switch の欄が空でも onSwitches の1本を名にする", s.sides[0].sw === "P" && s.sides[0].dir === 1);
  const w = examSidesOf([G("o", "O", "悪化", NOW - 31 * DAY)], [], { nowMs: NOW, windowDays: 40 });
  t("③: 窓は渡せる（40日なら 31日前の組も入る）", w.sides.length === 1 && w.sides[0].dir === -1 && w.skipped.outside === 0);
  // 全部 on の組へ戻る・1本ずつの組を先に・試験の中の食い違い
  const f = examSidesOf([G("f1", "F", "悪化0", NOW - DAY, ["q2"]), G("e1", "E", "少ない", NOW - DAY)], [{ sw: "F", verdict: "効きの外れ" }, { sw: "E", verdict: "どちらとも" }, { sw: "Z", verdict: "まだ少ない" }], { nowMs: NOW });
  const F = f.sides.find((x) => x.sw === "F")!, E = f.sides.find((x) => x.sw === "E")!, Z = f.sides.find((x) => x.sw === "Z")!;
  t("③: 1本ずつの組の向きを先に（F は 悪化0 と効いた問題＝+1・全部 on の組の 効きの外れ は allOn に残す）", F.dir === 1 && F.src === "single" && F.allOn.dir === -1 && F.allOn.verdict === "効きの外れ");
  t("③: 1本ずつの組に判定が無い時は全部 on の組の向き（E は どちらとも＝0）", E.dir === 0 && E.src === "all_on" && E.single.dir === null && E.single.groups === 1);
  t("③: どちらにも判定が無いスイッチは向きなし（面には並べる）", Z.dir === null && Z.src === null && Z.single.groups === 0);
  t("③: 入口に絞る面（1本ずつの組だけ・全部 on の組だけ）", eq(examSidesFrom(f.sides, "single").map((x) => [x.sw, x.dir, x.src]), [["E", null, null], ["F", 1, "single"], ["Z", null, null]]) && eq(examSidesFrom(f.sides, "all_on").map((x) => [x.sw, x.dir, x.src]), [["E", 0, "all_on"], ["F", -1, "all_on"], ["Z", null, null]]));
  t("③: 全部 on の組の名の空・形の違う行は使わない", examSidesOf([], [{ sw: "", verdict: "効きあり" }, { sw: "Q", verdict: 1 as unknown as string }], { nowMs: NOW }).sides.length === 0);
}

// ④ 影の面
const S = (sw: string, conv: string, atMs: number, off: boolean | null, on: boolean | null, provider: string | null = "deepseek"): ShadowRowLite => ({ switch_name: sw, conversation_id: conv, analyzed_msg_ts: iso(atMs), created_at: iso(atMs + 60_000), off_hit: off, on_hit: on, provider });
{
  const rows = [
    S("A", "c1", NOW - DAY, false, true), S("A", "c2", NOW - DAY, true, false), S("A", "c3", NOW - DAY, true, true), S("A", "c4", NOW - DAY, false, false),
    S("A", "c5", NOW - 31 * DAY, true, false), S(SHADOW_NO_MARK_NAME, "c6", NOW - DAY, true, false), S(SHADOW_DS_SKIP_NAME, "c7", NOW - DAY, true, false),
    S("A", YUMA_CONVERSATION_ID, NOW - DAY, true, false), S("A", "c8", NOW - DAY, null, true), S("A", "c9", NOW - DAY, true, null), S("", "c10", NOW - DAY, true, false),
    { ...S("A", "c11", NOW - DAY, true, false), created_at: "x" },
  ];
  const u = usableShadowRows(rows, { nowMs: NOW, testConvs: new Set([YUMA_CONVERSATION_ID]) });
  t("④: 窓の外・数えない名（2つ）・試験の会話・当たりの片方が無い行・名の無い行・読めない時刻を落とす", u.rows.length === 4 && eq(u.dropped, { bad: 2, outside: 1, notTarget: 2, testConv: 1, noHit: 2 }), u.dropped);
  t("④: 試験の会話は渡した時だけ落とす", usableShadowRows(rows, { nowMs: NOW }).dropped.testConv === 0);
  const sd = shadowSidesOf(u.rows);
  t("④: 増（on だけ当たり）・減（off だけ当たり）・両方当たり・どちらも外れを1つずつ数える・向きは増と減だけで決める", eq(sd, [{ sw: "A", scored: 4, up: 1, down: 1, both: 1, neither: 1, dir: 0 }]), sd);
  const sd2 = shadowSidesOf([S("B", "d1", NOW, true, false), S("B", "d2", NOW, true, false), S("C", "d3", NOW, false, true), S("C", "d4", NOW, null, true)]);
  t("④: スイッチごとに名の順・当たりの片方が無い行は数えない", eq(sd2.map((x) => [x.sw, x.scored, x.dir]), [["B", 2, -1], ["C", 1, 1]]), sd2);
}

// ⑤ 見張りの番との結び
{
  const T0 = NOW - DAY;
  const W = (conv: string, turnMs: number, brainMs: number | null, verdict: string | null): WatchTurnLite => ({ conversation_id: conv, customer_turn_at: iso(turnMs), brain_analyzed_msg_ts: brainMs === null ? null : iso(brainMs), verdict });
  const rows = [S("A", "c1", T0, true, false), S("A", "c2", T0, true, false), S("A", "c3", T0, true, false), S("A", "c4", T0, true, false), S("A", "c5", T0, true, false), { ...S("A", "c6", T0, true, false), analyzed_msg_ts: null }, S("A", "c7", T0, true, false)];
  const turns = [
    W("c1", T0 + 3 * 3_600_000, T0, "different"),                 // ぴったり（customer_turn_at が遠くてもぴったりが先）
    W("c2", T0 + EXAM_SHADOW_JOIN_MS, null, "same"),              // 2分ちょうど＝結ぶ
    W("c3", T0 + EXAM_SHADOW_JOIN_MS + 1000, null, "same"),       // 2分と1秒＝結ばない
    W("c4", T0 - 30_000, T0, "same"), W("c4", T0 - 90_000, T0, "different"), // ぴったりが2つ＝近い番
    W("c5", T0 + 10_000, null, ""),                               // verdict が空
    W("c6", T0, T0, "same"),                                      // 影の時刻が無い
    W("x7", T0, T0, "same"),                                      // 別の会話
  ];
  const j = joinWatchVerdicts(rows, turns);
  t("⑤: ぴったり（brain_analyzed_msg_ts）が先・customer_turn_at が遠くても", j[0].how === "exact" && j[0].verdict === "different");
  t("⑤: 2分ちょうどは結ぶ・2分と1秒は結ばない（境目を両側から）", j[1].how === "near" && j[1].verdict === "same" && j[2].how === "none" && j[2].verdict === VERDICT_UNJOINED, [j[1], j[2]].map((x) => [x.how, x.verdict]));
  t("⑤: ぴったりが2つの時は customer_turn_at の近い番", j[3].how === "exact" && j[3].verdict === "same");
  t("⑤: 結べた番の verdict が空は「判定なし」・影の時刻が無い行と別の会話は結べない", j[4].how === "near" && j[4].verdict === VERDICT_EMPTY && j[5].how === "none" && j[6].how === "none" && j[6].verdict === VERDICT_UNJOINED);
  t("⑤: 結びの近さは渡せる（10秒なら 2分ちょうどは結ばない）", joinWatchVerdicts([rows[1]], turns, 10_000)[0].how === "none" && joinWatchVerdicts([rows[1]], turns, 10_000)[0].verdict === VERDICT_UNJOINED);
  t("⑤: 結びの名は 結べない・判定なし（verdict の札と重ならない）", new Set<string>([VERDICT_UNJOINED, VERDICT_EMPTY]).size === 2 && !["same", "different", "same_meaning", "partial", "na"].includes(VERDICT_UNJOINED) && !["same", "different", "same_meaning", "partial", "na"].includes(VERDICT_EMPTY) && VERDICT_DIFFERENT === "different");
}

// ⑥ 合う・食い違う
{
  t("⑥: 食い違いの種類（逆向き・試験は動かず・影は動かず・同じは null）", disagreeKindOf(1, -1) === "逆向き" && disagreeKindOf(-1, 1) === "逆向き" && disagreeKindOf(0, -1) === "試験は動かず" && disagreeKindOf(0, 1) === "試験は動かず" && disagreeKindOf(1, 0) === "影は動かず" && disagreeKindOf(-1, 0) === "影は動かず" && disagreeKindOf(-1, -1) === null && disagreeKindOf(0, 0) === null && disagreeKindOf(1, 1) === null);
  t("⑥: 種類の名は3つ", eq(DISAGREE_KINDS, ["逆向き", "試験は動かず", "影は動かず"]));
  const side = (sw: string, dir: -1 | 0 | 1 | null): ExamSide => ({ sw, dir, src: dir === null ? null : "single", single: { groups: 1, kinds: {}, dir, label: null, at: null }, allOn: { verdict: null, dir: null } });
  const sh = (sw: string, up: number, down: number): ShadowSide => ({ sw, scored: up + down, up, down, both: 0, neither: 0, dir: shadowDirOf(up, down) });
  const a = agreeOf([side("A", -1), side("B", 0), side("C", 1), side("G", -1), side("N", null)], [sh("A", 0, 2), sh("B", 0, 1), sh("C", 1, 1), sh("N", 1, 0), sh("S", 2, 0)]);
  t("⑥: 合う（A）・食い違う（B 試験は動かず・C 影は動かず）・率＝合う÷（合う＋食い違う）", a.n === 3 && a.value === 33.3 && eq(a.agree.map((x) => x.sw), ["A"]) && eq(a.disagree.map((x) => [x.sw, x.kind]), [["B", "試験は動かず"], ["C", "影は動かず"]]) && eq(a.kinds, { 逆向き: 0, 試験は動かず: 1, 影は動かず: 1 }), a);
  t("⑥: 片方だけ（試験だけ G・影だけ N と S）は率に入れない・試験の向きの無い N は影だけ", eq(a.examOnly, ["G"]) && eq(a.shadowOnly, ["N", "S"]));
  t("⑥: 両方に向きのあるスイッチが無い時は値なし（0 にしない）", agreeOf([side("A", -1)], [sh("B", 0, 1)]).value === null && agreeOf([], []).n === 0);
  const row = a.disagree[0];
  t("⑥: 食い違いの行は試験の向き・影の向き・入口・影の数を持つ", row.exam === 0 && row.shadow === -1 && row.src === "single" && row.scored === 1 && row.up === 0 && row.down === 1);
}

// ⑦ 全部の数え（12/31 の下見の形: 試験は動かずが多い）
const T1 = NOW - 2 * DAY;
let n = 0;
const rowsFx: ShadowRowLite[] = [], turnsFx: WatchTurnLite[] = [];
const add = (sw: string, off: boolean | null, on: boolean | null, verdict: string | null, how: "exact" | "near" | "none" = "exact", provider: string | null = "deepseek") => {
  n++;
  const at = T1 + n * 600_000, conv = `conv-${n}`;
  rowsFx.push({ switch_name: sw, conversation_id: conv, analyzed_msg_ts: iso(at), created_at: iso(at + 30_000), off_hit: off, on_hit: on, provider });
  if (how === "exact") turnsFx.push({ conversation_id: conv, customer_turn_at: iso(at - 30_000), brain_analyzed_msg_ts: iso(at), verdict });
  if (how === "near") turnsFx.push({ conversation_id: conv, customer_turn_at: iso(at + 60_000), brain_analyzed_msg_ts: null, verdict });
};
add("A", true, false, "different"); add("A", true, false, "different"); add("A", true, true, "same");
add("B", true, false, "different"); add("B", false, false, "same");
add("C", true, true, "same", "near");
add("D", true, false, "same", "exact", "claude");
add("E", false, true, "same");
add("F", true, true, "same");
add("S", false, true, "same", "none", null);
add(SHADOW_NO_MARK_NAME, true, false, "same"); add("A", true, false, "same"); add("B", null, true, "same"); add("", true, false, "same");
rowsFx[11] = { ...rowsFx[11], conversation_id: YUMA_CONVERSATION_ID };
rowsFx.push({ switch_name: "A", conversation_id: "conv-old", analyzed_msg_ts: ago(40), created_at: ago(40), off_hit: true, on_hit: false, provider: "deepseek" });
const groupsFx: ExamGroupLite[] = [
  G("a1", "A", "少ない", NOW - 3 * DAY), G("a1", "A", "悪化", NOW - 3 * DAY),
  G("b1", "B", "悪化0", NOW - 3 * DAY), G("c1", "C", "悪化0", NOW - 3 * DAY), G("d1", "D", "悪化0", NOW - 3 * DAY, ["q1"]),
  G("e1", "E", "少ない", NOW - 3 * DAY), G("f1", "F", "悪化0", NOW - 3 * DAY, ["q2"]), G("g1", "G", "悪化", NOW - 3 * DAY),
  G("h1", "H", "悪化", NOW - 3 * DAY, [], ["H", "I"]), G("n1", "", "悪化", NOW - 3 * DAY, [], []), G("g0", "G", "悪化0", NOW - 40 * DAY, ["q3"]),
  { label: "bad", switch: "A", onSwitches: ["A"], at: "x", kind: "悪化" },
];
const allOnFx = [{ sw: "E", verdict: "どちらとも" }, { sw: "F", verdict: "効きの外れ" }];
const R = examShadowAgreeOf({ groups: groupsFx, allOn: allOnFx, shadow: rowsFx, turns: turnsFx, nowMs: NOW, testConvs: new Set([YUMA_CONVERSATION_ID]) });
{
  t("⑦: 合う 2（A 悪／悪・C 変わらず／変わらず）・食い違う 4・率 33.3%・n 6", R.all.n === 6 && R.all.value === 33.3 && eq(R.all.agree.map((x) => x.sw), ["A", "C"]) && eq(R.all.disagree.map((x) => [x.sw, x.kind]), [["B", "試験は動かず"], ["D", "逆向き"], ["E", "試験は動かず"], ["F", "影は動かず"]]), R.all);
  t("⑦: 食い違いの種類の数（逆向き 1・試験は動かず 2・影は動かず 1）・試験だけ G・影だけ S", eq(R.all.kinds, { 逆向き: 1, 試験は動かず: 2, 影は動かず: 1 }) && eq(R.all.examOnly, ["G"]) && eq(R.all.shadowOnly, ["S"]));
  t("⑦: different の行だけの影の向き（A 減 2・B 減 1）で 合う 1・食い違う 1（B）＝50%", R.different.n === 2 && R.different.value === 50 && eq(R.different.agree.map((x) => x.sw), ["A"]) && eq(R.different.disagree.map((x) => x.sw), ["B"]) && R.shadow.differentRows === 3, R.different);
  t("⑦: 入口ごと（1本ずつの組だけ 2/5＝40%・全部 on の組だけ 0/2＝0%）", R.bySource.single.n === 5 && R.bySource.single.value === 40 && R.bySource.all_on.n === 2 && R.bySource.all_on.value === 0 && eq(R.bySource.single.examOnly, ["G"]) && eq(R.bySource.all_on.disagree.map((x) => [x.sw, x.exam, x.shadow]), [["E", 0, 1], ["F", -1, 0]]), R.bySource);
  t("⑦: 影の行の数ごと（1 以上 6本で 33.3%・3 以上は A の1本で 100%・5 以上と 10 以上は無い＝値なし）・段は線ではなく参考", eq(R.byMinScored, [{ min: 1, n: 6, agree: 2, value: 33.3 }, { min: 3, n: 1, agree: 1, value: 100 }, { min: 5, n: 0, agree: 0, value: null }, { min: 10, n: 0, agree: 0, value: null }]) && eq(EXAM_SHADOW_MIN_SCORED_STEPS, [1, 3, 5, 10]), R.byMinScored);
  t("⑦: 試験の中の食い違い（F は 1本ずつの組 +1・全部 on の組 −1）", eq(R.examSplit, [{ sw: "F", single: 1, allOn: -1 }]));
  t("⑦: verdict ごと（different 3＝減 3・same 6・結べない 1）とスイッチの数", eq(R.byVerdict.different, { rows: 3, up: 0, down: 3, both: 0, neither: 0, switches: 2 }) && eq(R.byVerdict.same, { rows: 6, up: 1, down: 1, both: 3, neither: 1, switches: 6 }) && eq(R.byVerdict[VERDICT_UNJOINED], { rows: 1, up: 1, down: 0, both: 0, neither: 0, switches: 1 }) && Object.keys(R.byVerdict).length === 3, R.byVerdict);
  t("⑦: provider ごと（読み方は brain-shadow.providerOfRow＝空は claude）", eq(R.byProvider, { deepseek: { rows: 8, up: 1, down: 3 }, claude: { rows: 2, up: 1, down: 1 } }), R.byProvider);
  t("⑦: 結び（ぴったり 8・2分 1・結べない 1）・影の行 10（増 2・減 4・7本）", eq(R.join, { exact: 8, near: 1, none: 1 }) && R.shadow.rows === 10 && R.shadow.up === 2 && R.shadow.down === 4 && R.shadow.switches === 7, [R.join, R.shadow]);
  t("⑦: 落とした影の行（数えない名 1・試験の会話 1・当たりの片方なし 1・名なし 1・窓の外 1）", eq(R.shadow.dropped, { bad: 1, outside: 1, notTarget: 1, testConv: 1, noHit: 1 }), R.shadow.dropped);
  t("⑦: 試験の面（7本・向きあり 7・1本ずつの組 6・全部 on の組 1・使わない組 bad 1・multi 1・noSwitch 1・outside 1・dupLabel 1）", R.exam.switches === 7 && R.exam.withDir === 7 && R.exam.single === 6 && R.exam.allOn === 1 && eq(R.exam.skipped, { bad: 1, multi: 1, noSwitch: 1, outside: 1, dupLabel: 1 }), R.exam);
  t("⑦: 版と窓", R.v === EXAM_SHADOW_AGREE_VERSION && R.windowDays === EXAM_SHADOW_AGREE_WINDOW_DAYS && EXAM_SHADOW_AGREE_WINDOW_DAYS === 30 && EXAM_SHADOW_JOIN_MS === 120_000);
  const line = examShadowAgreeLineOf(R);
  t("⑦: 朝の1行（率・食い違いの種類・片方だけ・影の行・結び・verdict ごと・different だけ・入口ごと・食い違うスイッチ）", [
    "合う 2／比べた 6（33.3%）", "食い違う 4（逆向き 1・試験は動かず 2・影は動かず 1）", "試験だけ 1・影だけ 1", "影の行 10（増 2・減 4・7本）", "ぴったり 8・2分 1・結べない 1",
    "same 6（増 1・減 1）", "different 3（増 0・減 3）", "different だけ 合う 1／比べた 2（50%）", "1本ずつの組だけ 合う 2／比べた 5（40%）", "全部 on の組だけ 合う 0／比べた 2（0%）",
    "B（試験 変わらず／影 悪・増 0 減 1）", "D（試験 良／影 悪・増 0 減 1）",
  ].every((x) => line.includes(x)), line);
  const R0 = examShadowAgreeOf({ groups: [], allOn: [], shadow: [], turns: [], nowMs: NOW });
  t("⑦: 何も無い時も落ちない（値なし・n 0・1行は出る・食い違いの段は出さない）", R0.all.value === null && R0.all.n === 0 && examShadowAgreeLineOf(R0).includes("合う 0／比べた 0") && !examShadowAgreeLineOf(R0).includes("食い違う: "));
}

// ⑧ quality_daily の1行
{
  const q = examShadowAgreeRowOf("2027-01-01", R, { inputs: { groups_read: groupsFx.length } });
  t("⑧: metric・scope all・value＝合う率・n＝両方に向きのあるスイッチの数・source", q.metric === EXAM_SHADOW_AGREE_METRIC && EXAM_SHADOW_AGREE_METRIC === "exam_shadow_agree" && q.scope === "all" && q.value === 33.3 && q.n === 6 && q.day === "2027-01-01" && q.source.startsWith("scripts/exam-shadow-agree.ts"));
  const bad = qualityDailyRowProblems([q]);
  t("⑧: scope の CHECK と照らして問題なし", bad.badScope.length === 0 && bad.dupKeys.length === 0, bad);
  t("⑧: 列は表にある物だけ（day・metric・scope・value・n・source・detail）", eq(Object.keys(q).sort(), ["day", "detail", "metric", "n", "scope", "source", "value"]));
  const dt = q.detail as Record<string, unknown>;
  t("⑧: detail に食い違うスイッチの名簿（名・向き・種類・入口・影の数）と合う名簿", eq((dt.disagree as Array<{ sw: string }>).map((x) => x.sw), ["B", "D", "E", "F"]) && eq((dt.disagree as Array<Record<string, unknown>>)[0], { sw: "B", exam: 0, shadow: -1, kind: "試験は動かず", src: "single", scored: 2, up: 0, down: 1 }) && eq((dt.agree as Array<{ sw: string }>).map((x) => x.sw), ["A", "C"]));
  t("⑧: detail に different だけ・入口ごと・影の行の数ごと・verdict ごと・試験の中の食い違い・朝の1行・渡した足し", ["different", "by_source", "by_min_scored", "by_verdict", "by_provider", "join", "exam_split", "shadow", "exam", "line", "inputs", "exam_only", "shadow_only", "kinds", "v", "window_days", "join_ms", "unit"].every((k) => k in dt) && dt.v === EXAM_SHADOW_AGREE_VERSION && dt.line === examShadowAgreeLineOf(R));
  const s = JSON.stringify(q);
  t("⑧: 行は会話の id・番の時刻を持たない（数とスイッチの名と verdict だけ）", !s.includes("conv-") && !s.includes(YUMA_CONVERSATION_ID) && !rowsFx.some((r) => r.analyzed_msg_ts && s.includes(r.analyzed_msg_ts)));
  const many = examShadowAgreeOf({ groups: Array.from({ length: 50 }, (_, k) => G(`g${k}`, `SW${String(k).padStart(2, "0")}`, "悪化", NOW - DAY)), allOn: [], shadow: [], turns: [], nowMs: NOW });
  const mq = examShadowAgreeRowOf("2027-01-01", many).detail as { exam_only: { n: number; names: string[] } };
  t("⑧: 片方だけの名は上限まで（数は全部）", mq.exam_only.n === 50 && mq.exam_only.names.length === EXAM_SHADOW_NAMES_MAX && EXAM_SHADOW_NAMES_MAX === 40);
}

// ⑨ 台本の形
{
  const ROOT = join(__dirname, "..", "..", "..");
  const src = readFileSync(join(ROOT, "scripts/exam-shadow-agree.ts"), "utf8").replace(/\r\n/g, "\n");
  const code = codeLinesOf(src).join("\n");
  t("⑨: 台本の中の門（JST 9〜22時は終わりの番号 1）", /if \(!writeHourOk\(nowMs\)\) \{[^\n]*process\.exit\(1\)/.test(code));
  const wr = code.indexOf("if (!WRITE)"), chk = code.indexOf("qualityDailyRowProblems([q])"), up = code.indexOf('sb.from("quality_daily").upsert([q], { onConflict: "day,metric,scope" })');
  t("⑨: --write の時だけ書く（門→照らし→upsert の順・合わない時は投げる・day・metric・scope で上書き）", /const WRITE = process\.argv\.includes\("--write"\)/.test(code) && wr > 0 && chk > wr && up > chk && /if \(bad\.badScope\.length \|\| bad\.dupKeys\.length\) throw/.test(code), [wr, chk, up]);
  t("⑨: 書くのは quality_daily の upsert の1つだけ（消さない・ほかの表に書かない）", (code.match(/\.upsert\(/g) ?? []).length === 1 && !/\.(delete|insert|update)\(/.test(code) && !/\.rpc\(/.test(code));
  t("⑨: 影の行は数える列だけ読む（30日・error なし・scored_at あり）", code.includes('sb.from("shadow_brain_runs").select("switch_name, conversation_id, analyzed_msg_ts, created_at, off_hit, on_hit, provider")') && code.includes('.gte("created_at", since).is("error", null).not("scored_at", "is", null)'));
  t("⑨: 見張りの番は時刻と verdict だけ読む（その会話だけ・50ずつ）", code.includes('sb.from("line_watch_turns").select("conversation_id, customer_turn_at, brain_analyzed_msg_ts, verdict")') && code.includes('.in("conversation_id", convs.slice(i, i + 50))'));
  const FORBID = ["staff_texts", "draft_first", "draft_last", "draft_sentinel", "scene_evidence", "materials", "verdict_detail", "situation", "focus", "digest", "staff_aix", "on_marks", "staff_actions"];
  const hitForbid = (c: string) => FORBID.filter((w) => c.includes(w));
  t("⑨: 本文の欄（文・下書き・場面の証拠・材料・判定の中身・状況・判断書）を読まない", hitForbid(code).length === 0, hitForbid(code));
  t("⑨: 見つけ方の自己点検（本文の欄を書いた台本は見つかる）", eq(hitForbid('sb.from("line_watch_turns").select("verdict, verdict_detail")'), ["verdict_detail"]) && hitForbid("const x = 1;").length === 0);
  t("⑨: 読む表は2つだけ（影の行と見張りの番）＋書く表は quality_daily だけ", eq([...new Set((code.match(/sb\.from\("([a-z_]+)"\)/g) ?? []))].sort(), ['sb.from("line_watch_turns")', 'sb.from("quality_daily")', 'sb.from("shadow_brain_runs")']));
  t("⑨: 試験の会話（YUMA ほか）を除く・試験の判定は手元の晩の結果の表と全部 on の組の判定の控え", code.includes("new Set<string>(TEST_ONLY_CONVERSATION_IDS)") && code.includes("testConvs.has(c)") && code.includes('readGroups(join(root, "conductor-marks"))') && code.includes("readAllOn(join(root, SWITCH_EFFECT_VERDICT_FILE))") && code.includes("examShadowAgreeOf({ groups: nr.groups, allOn: ao.rows, shadow, turns, nowMs, testConvs })"));
  t("⑨: 晩の結果の表は時の順（nightResultFilesOf）で読む", code.includes("const files = nightResultFilesOf(names);"));
}

console.log(`\nexam-shadow-agree: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
