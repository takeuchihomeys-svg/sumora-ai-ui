// npx tsx scripts/lib/__tests__/map-tree-both-hit.test.ts
// 2026-12-28 作業員W2（台帳 #2025・統括役 12/28 15時台）: 返信＋AIX の枝の組み合わせの当たり（純関数・作り物の番だけ・本番の DB は読まない）
//   見る物（構造）: 型の字（竹内さんの "RAT"・ブレインの tm "three:R>A>T"）を同じ関数で同じ役目の鍵にする／役目の組は位置で決まる（RA と AR は違う）／
//   W1 の map-tree-hit と同じ結び・判断・種類・4段目の鍵（同じ入力で W1 の関数と突き合わせる）／外れの段は1つ（判断→2段→種類→役目の順）／
//   数えない理由（判断の id なし・組なし・道と組の食い違い・型なし・型に AIX なし）／同じ近さの行は W1 と同じ行を選ぶ／札ごと・節ごとの数と直す順／
//   朝の行に会話 id と本文が出ない／入力を書き換えない／本番の道（ブレイン・下書き・判断の記録）はこのファイルを読まない＝材料と meta は1字も変わらない
// 2026-12-29 作業員W2（台帳 #2030）: 同じ番でブレインと組の表を竹内さんの役目と並べる4つ（分かれ道＝重ならず足すと比べた番）／役目を数えた番だけ／
//   表は竹内さんと比べる（ブレインとではない）／比べない理由（字なし・道が違う・読めない）／表の字は表の書く形（sendComboDigestWordOf）で作って読む
//   （AIX の道の行の頭は役目の鍵・ほかの道は route＝表の行が変わったら止まる）／cmb（#2025 ③）と同じ線／@1 の数は1つも変わらない／朝の1行の形／
//   ⓪ の見込み（前の番・ほかの会話・同じ3段目の節で同じ AIX・⓪ と同じ線 5件と 0.8・丸め／外す行9つのどれか1つでも数えると答えが変わる作り物）
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { MapTreeRow } from "../map-tree";
import { mapTreeRowKeysOf } from "../map-tree";
import { MAP_TREE_HIT_WATCH_COLS, mapTreeHitTurnsOf } from "../map-tree-hit";
import { MAP_TREE_TABLE_COLS, mapTreeRowsOf } from "../../map-tree-build";
import { BOTH_HIT_PLAN_CHUNK, BOTH_HIT_PLAN_COLS, BOTH_HIT_TABLE_COLS, BOTH_HIT_WATCH_COLS, bothShapesOf, type BothTableRow } from "../../map-tree-both-hit";
import type { WatchTurn } from "../reply-match-daily";
import { MAP_TREE_BOTH, MAP_TREE_JOIN, MAP_TREE_V } from "../../../app/lib/map-tree-key";
import { SEND_COMBO_ROWS, sendComboDigest, type SendCombo } from "../../../app/lib/send-combo-table";
import { sendComboDigestWordOf } from "../../../app/lib/brain-decision-ledger";
import {
  BOTH_HIT_RULE, BOTH_NO_ACT, BOTH_ROLES, BOTH_STAGES, bothHitLinesOf, bothHitOf, bothHitTurnsOf, bothNearestRowOf, bothPairOf, bothRoleKeyJa, bothRoleKeyOf,
  bothRolesOf, bothRowKeyOf, bothShapeOf, bothComboRoleKeyOf, type BothPlan, type BothWatch,
  BOTH_COMBO_OFF_ROUTE, BOTH_TABLE_NO_ROW, BOTH_TABLE_SKIPS, BOTH_VS, bothComboTableOf, bothVsLineOf, bothVsOf, type BothHitTurn,
  bothNearLineOf, bothNearOf,
} from "../map-tree-both-hit";
import { NEAR_OPINION_MIN_N, NEAR_OPINION_MIN_SHARE } from "../../../app/lib/conductor-near-opinion";
import { DIRECTION_AFTER_APPLY } from "../turn-backdata";

let n = 0;
const t = (name: string, fn: () => void) => { fn(); n++; console.log(`ok ${n} ${name}`); };

// ── 型の字と役目 ─────────────────────────────────────────
t("型の字: 竹内さんの型とブレインの tm を同じ並びに読む・頭は PlanOrder の4つだけ・字は R/A/T だけ", () => {
  assert.equal(bothShapeOf("RAT"), "RAT");
  assert.equal(bothShapeOf(" AT "), "AT");
  assert.equal(bothShapeOf("three:R>A>T"), "RAT");
  assert.equal(bothShapeOf("single:A"), "A");
  assert.equal(bothShapeOf("single:A>T"), "AT");
  assert.equal(bothShapeOf("aix_first:A>R"), "AR");
  assert.equal(bothShapeOf("reply_first:R>A"), "RA");
  for (const bad of ["", "bogus:RAT", "three:", "R>X", "rat", "three:R>A>T>Q", ":RAT", null, undefined, 3, {}]) assert.equal(bothShapeOf(bad), null, String(bad));
});

t("役目の組: AIX との位置で決まる（RA は前・AR は後）・A が無い／A の前のテンプレは決めない", () => {
  const k = (s: string) => bothRoleKeyOf(bothRolesOf(s));
  assert.equal(k("RAT"), "pre+tpl");
  assert.equal(k("AT"), "tpl");
  assert.equal(k("AR"), "post");
  assert.equal(k("RA"), "pre");
  assert.equal(k("RAR"), "pre+post");
  assert.equal(k("ATR"), "tpl+post");
  assert.equal(k("ART"), "tpl+post", "順は BOTH_ROLES の並び（AIX の後の返信とテンプレの前後は分けない）");
  assert.equal(k("RATAT"), "pre+tpl", "2つ目の AIX は1つ目の後ろとして読む");
  assert.equal(k("ARA"), "post");
  assert.equal(k("A"), "none");
  assert.equal(k("AA"), "none");
  assert.notEqual(k("RA"), k("AR"));
  assert.equal(bothRolesOf("R"), null, "AIX の無い型");
  assert.equal(bothRolesOf("TA"), null, "A の前のテンプレ（作られない形）");
  assert.equal(bothRolesOf(null), null);
  assert.equal(bothRoleKeyOf(null), null);
  assert.deepEqual([...BOTH_ROLES], ["pre", "tpl", "post"]);
  assert.equal(bothRoleKeyJa("pre+tpl"), "AIX の前の返信＋AIX の後のテンプレ");
  assert.equal(bothRoleKeyJa("none"), "AIX だけ");
  assert.equal(bothRoleKeyJa(null), "—");
});

t("同じ組はブレインの tm と竹内さんの型で同じ鍵になる（two-message-plan の型と同じ字）", () => {
  const pairs: Array<[string, string]> = [["three:R>A>T", "RAT"], ["single:A>T", "AT"], ["reply_first:R>A", "RA"], ["aix_first:A>R", "AR"], ["three:A>T>R", "ATR"], ["single:A", "A"], ["aix_first:A>A", "A"]];
  for (const [tm, sh] of pairs) assert.equal(bothRoleKeyOf(bothRolesOf(bothShapeOf(tm))), bothRoleKeyOf(bothRolesOf(bothShapeOf(sh))), `${tm} と ${sh}`);
});

// ── 作り物の木と見張りの番 ────────────────────────────────────
const NOW = Date.parse("2026-12-28T00:00:00.000Z");
const T = (days: number, min = 0) => NOW - days * 86_400_000 + min * 60_000;
const R = (o: Partial<MapTreeRow> & { conv: string }): MapTreeRow => ({
  atMs: T(3), station: "pickup", scene: "cost", ck: "question", nck: "thanks", act: "reply:answer", actOwn: true,
  actKind: "reply", aixType: null, later: [], stage: "open", ap30: false, direction: "前進", linked: true, ...o,
});
const BOTH = (conv: string, aix = "estimate_sheet", o: Partial<MapTreeRow> = {}) => R({ conv, act: `aix:${aix}`, actKind: "both", aixType: aix, ...o });
const TK = { staff_writer: "takeuchi" };
const W = (conv: string, atMs: number, o: Partial<BothWatch> = {}): BothWatch => ({
  conversation_id: `${conv}-0000-test`, customer_turn_at: new Date(atMs).toISOString(), verdict: "same", conv_status: "active",
  verdict_detail: { ...TK, reason: "exact", path: "返信" }, brain_reply_mode: "auto_reply", brain_action: null, staff_texts: ["作り文の返信です"], staff_aix: [], draft_last: "作り文の返信です",
  decision_id: `dec-${conv}`, ...o,
});
const AIXW = (conv: string, atMs: number, staffAix: string, brain: string | null, av: string, reason: string, o: Partial<BothWatch> = {}): BothWatch => W(conv, atMs, {
  verdict_detail: { ...TK, reason, path: brain ? "AIX" : "返信", aix_verdict: av }, brain_reply_mode: brain ? "aix" : "auto_reply", brain_action: brain,
  staff_aix: [{ aix_type: staffAix }], staff_texts: ["作り文の一言です"], ...o,
});

const rows: MapTreeRow[] = [
  BOTH("cvboth01"), BOTH("cvboth02"), BOTH("cvboth03"), BOTH("cvboth04"), BOTH("cvboth05", "property_check_result"),
  BOTH("cvboth06"), BOTH("cvboth07"), BOTH("cvboth08"), BOTH("cvboth09"), BOTH("cvboth10"), BOTH("cvboth11"), BOTH("cvboth12"),
  BOTH("cvboth13", "estimate_sheet", { actOwn: false }),
  R({ conv: "cvaix001", act: "aix:estimate_sheet", actKind: "aix", aixType: "estimate_sheet" }),
  R({ conv: "cvrep001" }),
  // 同じ近さの2行（W1 は先の行を選ぶ）
  BOTH("cvtie001", "estimate_sheet", { atMs: T(3, -1) }), BOTH("cvtie001", "estimate_sheet", { atMs: T(3, 1) }),
];
const shapes = new Map<string, string | null>(rows.map((r): [string, string | null] => [bothRowKeyOf(r.conv, r.atMs), "AT"]));
const setShape = (conv: string, s: string | null, at = T(3)) => shapes.set(bothRowKeyOf(conv, at), s);
setShape("cvboth02", "RAT"); setShape("cvboth05", "RA"); setShape("cvboth09", null); setShape("cvboth10", "R"); setShape("cvboth12", "AR");
setShape("cvtie001", "AT", T(3, -1)); setShape("cvtie001", "RAT", T(3, 1));
const plans = new Map<string, BothPlan>([
  ["dec-cvboth01", { tm: "single:A>T", aat: "最大限割引の御見積書", cmb: "ar|-|-#6" }],
  ["dec-cvboth02", { tm: "single:A>T", cmb: "rq|T11|fh#0" }],
  ["dec-cvboth03", { tm: "single:R", cmb: "rq|T11|fh#0" }],
  ["dec-cvboth04", { tm: "single:A" }],
  ["dec-cvboth05", { tm: "single:R" }],
  ["dec-cvboth07", { tm: null }],
  ["dec-cvboth08", { tm: "single:R" }],
  ["dec-cvboth09", { tm: "single:A>T" }],
  ["dec-cvboth10", { tm: "single:A>T" }],
  ["dec-cvboth11", { tm: "single:A>T", cmb: "p2|-|-#8" }],
  ["dec-cvboth12", { tm: "aix_first:A>R", cmb: "ar|-|-#6" }],
  ["dec-cvboth13", { tm: "single:A>T" }],
  ["dec-cvtie001", { tm: "single:A>T" }],
  ["dec-cvaix001", { tm: "single:A" }],
  ["dec-cvrep001", { tm: "single:R" }],
]);
const watch: BothWatch[] = [
  AIXW("cvboth01", T(3), "estimate_sheet", "estimate_sheet", "same", "aix_same"), // 当たり（AT と A>T）
  AIXW("cvboth02", T(3), "estimate_sheet", "estimate_sheet", "same", "aix_same"), // 役目の外れ（RAT と A>T）
  AIXW("cvboth03", T(3), "estimate_sheet", null, "unexpected", "text_but_aix"), // 判断の外れ（ブレインは返信）
  AIXW("cvboth04", T(3), "estimate_sheet", "property_send", "other", "aix_other"), // 種類の外れ
  AIXW("cvboth05", T(3), "property_check_result", null, "same", "two_stage_fulfilled"), // W1 は判断が合う（2段）・ブレインは返信だけ
  AIXW("cvboth06", T(3), "estimate_sheet", "estimate_sheet", "same", "aix_same", { decision_id: null }), // 判断の id なし
  AIXW("cvboth07", T(3), "estimate_sheet", "estimate_sheet", "same", "aix_same"), // 組なし（tm が空）
  AIXW("cvboth08", T(3), "estimate_sheet", "estimate_sheet", "same", "aix_same"), // 道は AIX・組は R だけ＝食い違い
  AIXW("cvboth09", T(3), "estimate_sheet", "estimate_sheet", "same", "aix_same"), // 型なし
  AIXW("cvboth10", T(3), "estimate_sheet", "estimate_sheet", "same", "aix_same"), // 型に AIX なし
  AIXW("cvboth11", T(3), "estimate_sheet", "estimate_sheet", "unexpected", "aix_same"), // 種類が分からない＝種類の外れにしない（W1 と同じ）
  AIXW("cvboth12", T(40), "estimate_sheet", "estimate_sheet", "same", "aix_same", { decision_id: "dec-cvboth12" }), // 28日の窓の外（T(40) の行に結ぶ）
  AIXW("cvboth13", T(3), "estimate_sheet", "estimate_sheet", "same", "aix_same"), // 4段目の鍵なし（一手が本人と確かめられない）
  AIXW("cvtie001", T(3), "estimate_sheet", "estimate_sheet", "same", "aix_same"), // 同じ近さ＝先の行（AT）
  AIXW("cvaix001", T(3), "estimate_sheet", "estimate_sheet", "same", "aix_same"), // AIX だけの番（返信＋AIX ではない）
  W("cvrep001", T(3)), // 返信の番
  W("cvrep001", T(3, 3)), // 結べない
  W("cvzzzz99", T(3)), // 表に無い会話
  W("cvtest01", T(3)), // 試し
];
// cvboth12 は 28日の窓の外の番として結べる行を足す
rows.push(BOTH("cvboth12", "estimate_sheet", { atMs: T(40) }));
setShape("cvboth12", "AR", T(40));
const isTest = (c: string) => c.startsWith("cvtest01");
const snapshot = JSON.stringify({ rows, watch, shapes: [...shapes], plans: [...plans] });
const x = bothHitTurnsOf(rows, shapes, watch, plans, { nowMs: NOW, isTest });
const w1 = mapTreeHitTurnsOf(rows, watch, { nowMs: NOW, isTest });

t("W1 と同じ結び・同じ数えた番・同じ判断・種類・4段目の鍵", () => {
  assert.equal(x.link.counted, w1.link.counted, "W1 の数えた番と同じ");
  assert.equal(x.link.counted, 16);
  const w1Both = w1.turns.filter((u) => u.move === "both");
  assert.equal(x.link.both, w1Both.length, "返信＋AIX の番の数も W1 と同じ");
  assert.equal(x.link.both, 14);
  // 番ごとに W1 の関数と突き合わせる（数えた番は W1 も返信＋AIX と数え、判断・種類・4段目の鍵・28日の窓が同じ）
  let compared = 0;
  for (const w of watch) {
    const mine = bothHitTurnsOf(rows, shapes, [w], plans, { nowMs: NOW, isTest }).turns[0];
    const theirs = mapTreeHitTurnsOf(rows, [w], { nowMs: NOW, isTest }).turns[0];
    if (!mine) continue;
    assert.ok(theirs && theirs.move === "both", String(w.conversation_id).slice(0, 8));
    assert.deepEqual([mine.judge, mine.kind, mine.key4, mine.recent], [theirs.judge, theirs.kind, theirs.keys[3], theirs.recent], String(w.conversation_id).slice(0, 8));
    compared++;
  }
  assert.equal(compared, x.turns.length);
});

t("数えない理由（番ごとに1つ）と数えた番", () => {
  assert.deepEqual(x.link.skipped, { no_decision: 1, no_plan: 1, plan_route_mismatch: 1, no_shape: 1, shape_no_aix: 1 }, JSON.stringify(x.link.skipped));
  assert.equal(x.link.measured, x.turns.length);
  assert.equal(x.link.both, x.link.measured + Object.values(x.link.skipped).reduce((s, v) => s + (v ?? 0), 0), "返信＋AIX の番＝数えた番＋数えない理由");
  // 判断の id が plans に無い番も組なし
  const y = bothHitTurnsOf(rows, shapes, [AIXW("cvboth01", T(3), "estimate_sheet", "estimate_sheet", "same", "aix_same", { decision_id: "dec-none" })], plans, { nowMs: NOW });
  assert.deepEqual(y.link.skipped, { no_plan: 1 });
});

const by = (conv: string) => {
  const i = watch.findIndex((w) => String(w.conversation_id).startsWith(conv));
  const one = bothHitTurnsOf(rows, shapes, [watch[i]], plans, { nowMs: NOW, isTest });
  assert.equal(one.turns.length, 1, conv);
  return one.turns[0];
};

t("外れの段は1つ（判断 → 2段 → 種類 → 役目）・当たりは全部が合う番だけ", () => {
  const a = by("cvboth01");
  assert.deepEqual([a.tk, a.br, a.judge, a.kind, a.role, a.hit, a.stage], ["tpl", "tpl", true, true, true, true, null]);
  assert.equal(a.act, `${MAP_TREE_BOTH}estimate_sheet`);
  assert.equal(a.key4, `pickup:cost${MAP_TREE_JOIN}question${MAP_TREE_JOIN}both:estimate_sheet`, "W1 の4段目の鍵と同じ字");
  const b = by("cvboth02");
  assert.deepEqual([b.tk, b.br, b.role, b.hit, b.stage], ["pre+tpl", "tpl", false, false, "role"]);
  assert.equal(bothPairOf(b), "竹内さん AIX の前の返信＋AIX の後のテンプレ→ブレイン AIX の後のテンプレ");
  const c = by("cvboth03");
  assert.deepEqual([c.judge, c.br, c.role, c.stage], [false, null, null, "judge"], "判断が外れた番は役目を数えない");
  const d = by("cvboth04");
  assert.deepEqual([d.judge, d.kind, d.role, d.stage], [true, false, null, "kind"], "種類が外れた番は役目を数えない");
  const e = by("cvboth05");
  assert.deepEqual([e.judge, e.kind, e.br, e.role, e.hit, e.stage], [true, null, null, null, false, "two_stage"], "W1 は判断が合う（2段）がブレインはこの番に AIX を置いていない");
  const f = by("cvboth11");
  assert.deepEqual([f.kind, f.role, f.hit, f.stage], [null, true, true, null], "種類が分からない番は種類の外れにしない（W1 の hit と同じ線）");
  const g = by("cvboth12");
  assert.deepEqual([g.tk, g.br, g.hit, g.recent], ["post", "post", true, false], "AR と aix_first:A>R は同じ役目・28日の窓の外");
  const h = by("cvboth13");
  assert.deepEqual([h.act, h.key4, h.hit], [null, null, true], "4段目の鍵が無い番は札なしの置き場へ");
});

t("同じ近さの行は W1 と同じ（先の行）を選び、その行の型を読む", () => {
  const i = by("cvtie001");
  assert.equal(i.tk, "tpl", "先の行の型 AT（後の行は RAT）");
  const convRows = rows.filter((r) => r.conv === "cvtie001");
  const best = bothNearestRowOf(convRows, T(3));
  assert.equal(best?.atMs, T(3, -1));
  const w = mapTreeHitTurnsOf(convRows, [watch.find((u) => String(u.conversation_id).startsWith("cvtie001"))!], { nowMs: NOW });
  assert.deepEqual(w.turns[0].keys, mapTreeRowKeysOf(best!), "W1 の鍵はこの行の鍵");
  assert.equal(bothNearestRowOf(convRows, T(3, 5)), null, "±2分の外は結ばない");
  assert.equal(bothNearestRowOf([], T(3)), null);
});

t("テンプレの名前（digest.aat）は tpl の席がある番だけ数える", () => {
  assert.equal(by("cvboth01").aat, true);
  assert.equal(by("cvboth02").aat, false);
  assert.equal(by("cvboth04").aat, null, "組に T が無い");
  assert.equal(by("cvboth03").aat, null, "ブレインは返信");
});

// 2026-12-28 作業員W2（#2025 ③）: 組の表の選び（digest.cmb）の役目を、役目を数えた番だけ竹内さんの役目と比べる
t("組の表の役目（digest.cmb）: 組の字を竹内さんの型と同じ役目の鍵にし、役目を数えた番だけ比べる", () => {
  assert.equal(bothComboRoleKeyOf("rq|T11|fh#0"), "pre", "返信→AIX＝RA");
  assert.equal(bothComboRoleKeyOf("ar|T10|r#2"), "post", "AIX→返信＝AR");
  assert.equal(bothComboRoleKeyOf("a|-|-#11"), "none", "AIX だけ");
  assert.equal(bothComboRoleKeyOf("aa|-|rb#1"), "none", "AIX→AIX は返信の役目なし");
  assert.equal(bothComboRoleKeyOf(" rq|T11|fh#0 "), "pre", "前後の空白は読む");
  for (const k of ["rq", "ar", "a", "aa"]) {
    const sh = ({ rq: "RA", ar: "AR", a: "A", aa: "AA" } as Record<string, string>)[k];
    assert.equal(bothComboRoleKeyOf(`${k}|-|-`), bothRoleKeyOf(bothRolesOf(sh)), `${k} は竹内さんの型 ${sh} と同じ鍵`);
  }
  for (const bad of ["p2|-|-#8", "r|-|-#10", "rr|-|m#9", "", "zz|T1|-", "rq", "RQ|T11|-", null, undefined, 3, {}]) assert.equal(bothComboRoleKeyOf(bad), null, String(bad));
  // 組の表の短い字（send-combo-table の sendComboDigest）と同じ字で読む（表の字を変えたらここが止める）
  const WANT: Record<SendCombo, string | null> = {
    reply_then_aix_quick: "pre", aix_then_reply: "post", aix_then_aix: "none", aix_only: "none", reply_only: null, reply_reply: null, promise_then_aix_later: null,
  };
  for (const [combo, want] of Object.entries(WANT) as Array<[SendCombo, string | null]>) {
    const d = sendComboDigest({ combo, order: "-", gap: "-", why: "-", purpose: "-", missing: "-", keyPoint: "-", count: "-", row: 0 }, "T1_x");
    assert.equal(bothComboRoleKeyOf(`${d}|-#0`), want, `${combo}（${d}）`);
  }
  assert.equal(by("cvboth01").cmb, false, "表は AIX→返信・竹内さんは AIX→テンプレ（表はテンプレを持たない）");
  assert.equal(by("cvboth02").cmb, false, "表は返信→AIX・竹内さんは返信→AIX→テンプレ");
  assert.equal(by("cvboth12").cmb, true, "表も竹内さんも AIX→返信");
  assert.equal(by("cvboth03").cmb, null, "判断が外れた番は比べない（字はある）");
  assert.equal(by("cvboth11").cmb, null, "約束→後で AIX の字はこの番の役目を持たない");
  assert.equal(by("cvtie001").cmb, null, "組の表の字が無い");
  for (const u of x.turns) if (u.role === null) assert.equal(u.cmb, null, "役目を数えない番は組の表も比べない");
  assert.deepEqual(bothHitOf(x, { minN: 1 }).all.cmb, [3, 1]);
  assert.deepEqual(bothHitOf(x, { minN: 1 }).all.role, [6, 5], "役目の数は cmb を足しても同じ");
  // 竹内さんとブレインの役目が違う番で、表は竹内さんと同じ＝表は竹内さんと比べる（ブレインの役目とではない）
  const r1 = [BOTH("cvcmb001")];
  const s1 = new Map<string, string | null>([[bothRowKeyOf("cvcmb001", T(3)), "RA"]]);
  const p1 = new Map<string, BothPlan>([["dec-cvcmb001", { tm: "single:A>T", cmb: "rq|T11|fh#0" }]]);
  const one = bothHitTurnsOf(r1, s1, [AIXW("cvcmb001", T(3), "estimate_sheet", "estimate_sheet", "same", "aix_same")], p1, { nowMs: NOW }).turns[0];
  assert.deepEqual([one?.tk, one?.br, one?.role, one?.cmb], ["pre", "tpl", false, true], "表は竹内さんと比べる（ブレインの役目とではない）");
});

// ── 2026-12-29 作業員W2（#2030）: 同じ番でブレインと組の表を竹内さんの役目と並べる ────────────────
t("組の表の字を読む（bothComboTableOf）: 役目の鍵は bothComboRoleKeyOf と同じ・行の番号・AIX の道に無い字・読めない字・字なし", () => {
  assert.deepEqual(bothComboTableOf("rq|T11|fh#0"), { key: "pre", row: "0" });
  assert.deepEqual(bothComboTableOf("ar|T10|r#2"), { key: "post", row: "2" });
  assert.deepEqual(bothComboTableOf("a|-|-#11"), { key: "none", row: "11" }, "2桁の行");
  assert.deepEqual(bothComboTableOf(" aa|-|rb#1 "), { key: "none", row: "1" }, "前後の空白は読む");
  assert.deepEqual(bothComboTableOf("ar|T10|r"), { key: "post", row: null }, "行の番号が無い字");
  for (const s of ["p2|-|-#8", "r|-|-#10", "rr|-|m#9", " p2|T7|u#7 "]) assert.equal(bothComboTableOf(s), "route", s);
  for (const s of ["zz|T1|-", "rq", "RQ|T11|-", "|T1|-#3", 3, {}, true]) assert.equal(bothComboTableOf(s), "bad", String(s));
  for (const s of [null, undefined, "", "   "]) assert.equal(bothComboTableOf(s), null, String(s));
  for (const s of ["rq|T11|fh#0", "ar|-|-#6", "a|-|-#11", "aa|-|rb#1", "p2|-|-#8", "zz|T1|-", "", null, " rq|T11|fh#0 ", 3]) {
    const r = bothComboTableOf(s);
    assert.equal(r && typeof r === "object" ? r.key : null, bothComboRoleKeyOf(s), `役目の鍵は cmb の数と同じ関数 ${String(s)}`);
  }
});

t("組の表の行から作った字で読む: AIX の道の行の頭は役目の鍵と行の番号・ほかの道の行の頭は route（表の行や書く形が変わったら止まる）", () => {
  const routes = new Set<string>();
  const offHeads = new Set<string>();
  SEND_COMBO_ROWS.forEach((r, idx) => {
    const digest = sendComboDigest({ combo: r.combo, order: r.order, gap: r.gap, why: r.why, purpose: r.purpose, missing: r.missing, keyPoint: r.keyPoint, count: r.count, row: idx }, null);
    const word = sendComboDigestWordOf({ combo: r.combo, row: idx, digest, cues: { hearing: true } });
    assert.ok(word, `行 ${idx} の字（brain-core が meta.send_combo に書く形）`);
    const read = bothComboTableOf(word);
    routes.add(r.route);
    if (r.route === "aix") {
      assert.ok(read && typeof read === "object", `AIX の道の行 ${idx}（${r.combo}）は役目の鍵`);
      assert.equal(read.row, String(idx), `行 ${idx} の番号`);
    } else {
      assert.equal(read, "route", `${r.route} の道の行 ${idx}（${r.combo}）は route`);
      offHeads.add(String(word).split("|")[0]);
    }
  });
  assert.deepEqual([...routes].sort(), ["aix", "reply", "two_stage"]);
  assert.deepEqual([...offHeads].sort(), [...BOTH_COMBO_OFF_ROUTE].sort(), "AIX の道に無い頭は表の AIX 以外の道の行の頭と同じ");
});

const vsPick = (u: BothHitTurn | undefined) => [u?.role, u?.tbl, u?.vs, u?.tblRow];
t("同じ番の4つ: 役目を数えた番だけ・表は竹内さんと比べる・4つは重ならず足すと比べた番・cmb と同じ線・@1 の数は同じ", () => {
  assert.deepEqual(vsPick(by("cvboth01")), [true, "diff", "table_miss", "6"], "ブレインは竹内さんと同じ tpl・表は AIX→返信（post）");
  assert.deepEqual(vsPick(by("cvboth02")), [false, "diff", "both_miss", "0"], "竹内さん pre+tpl・ブレイン tpl・表 pre");
  assert.deepEqual(vsPick(by("cvboth03")), [null, null, null, null], "判断が外れた番は表の字があっても並べない");
  assert.deepEqual(vsPick(by("cvboth11")), [true, "route", null, null], "約束→後で AIX の字＝表を引いた時の道が最後の道と違う＝比べない");
  assert.deepEqual(vsPick(by("cvboth12")), [true, "same", "both_hit", "6"]);
  assert.deepEqual(vsPick(by("cvboth13")), [true, "none", null, null], "表の字が無い");
  assert.deepEqual(vsPick(by("cvtie001")), [true, "none", null, null]);
  for (const u of x.turns) {
    if (u.role === null) assert.deepEqual([u.tbl, u.vs, u.tblRow], [null, null, null], "役目を数えない番は並べない");
    else assert.ok(u.tbl !== null, "役目を数えた番は表の側が必ず1つ");
    assert.equal(u.vs !== null, u.tbl === "same" || u.tbl === "diff", "4つに入るのは表が same／diff の番だけ");
    assert.equal(u.cmb, u.tbl === "same" ? true : u.tbl === "diff" ? false : null, "cmb（#2025 ③）と同じ線");
    if (u.vs) {
      assert.equal(u.vs === "both_hit" || u.vs === "table_miss", u.role === true, "ブレインの側は role");
      assert.equal(u.vs === "both_hit" || u.vs === "brain_miss", u.tbl === "same", "表の側は tbl");
    }
  }
  const h = bothHitOf(x, { minN: 1 });
  assert.deepEqual(h.all.vs, { both_hit: 1, brain_miss: 0, table_miss: 1, both_miss: 1 });
  assert.deepEqual(h.all.vsSkip, { none: 2, route: 1, bad: 0 });
  assert.deepEqual(h.all.tblRows, { "0": [1, 0, 0], "6": [2, 1, 0] }, "[比べた番, 表が同じ, 表の外れで ⓪ が拾えそう]（この作り物は前の番が少ない＝拾えそう 0）");
  const vsN = BOTH_VS.reduce((s, k) => s + h.all.vs[k], 0);
  assert.equal(vsN, h.all.cmb[0], "4つを足すと cmb の番");
  assert.equal(h.all.vs.both_hit + h.all.vs.brain_miss, h.all.cmb[1], "表が合った番は cmb の当たり");
  assert.equal(vsN + BOTH_TABLE_SKIPS.reduce((s, k) => s + h.all.vsSkip[k], 0), h.all.role[0], "4つ＋比べない番＝役目を数えた番");
  assert.equal(Object.values(h.all.tblRows).reduce((s, v) => s + v[0], 0), vsN, "表の行を足すと比べた番");
  for (const k of BOTH_VS) assert.equal(Object.values(h.byAct).reduce((s, c) => s + c.vs[k], 0), h.all.vs[k], `札ごとを足すと全体 ${k}`);
  assert.deepEqual([h.all.role, h.all.cmb, h.all.aat, h.all.hit, h.all.n], [[6, 5], [3, 1], [5, 1], 5, 9], "@1 の数は変わらない");
  assert.deepEqual([bothVsOf(true, true), bothVsOf(false, true), bothVsOf(true, false), bothVsOf(false, false)], ["both_hit", "brain_miss", "table_miss", "both_miss"]);
  // ブレインだけ外れ（表は竹内さんと同じ・ブレインは違う）・読めない字・行の番号の無い字
  const r1 = [BOTH("cvcmb001")];
  const s1 = new Map<string, string | null>([[bothRowKeyOf("cvcmb001", T(3)), "RA"]]);
  const one = (cmb: string | null) => bothHitTurnsOf(r1, s1, [AIXW("cvcmb001", T(3), "estimate_sheet", "estimate_sheet", "same", "aix_same")], new Map<string, BothPlan>([["dec-cvcmb001", { tm: "single:A>T", cmb }]]), { nowMs: NOW });
  assert.deepEqual(vsPick(one("rq|T11|fh#0").turns[0]), [false, "same", "brain_miss", "0"], "表は竹内さんと比べる（ブレインの役目とではない）");
  assert.deepEqual(vsPick(one("zz|T1|-#3").turns[0]), [false, "bad", null, null], "読めない字は比べない");
  assert.deepEqual(vsPick(one("ar|T10|r").turns[0]), [false, "diff", "both_miss", null], "行の番号が無い字");
  assert.deepEqual(vsPick(one(null).turns[0]), [false, "none", null, null]);
  assert.deepEqual(bothHitOf(one("ar|T10|r"), { minN: 1 }).all.tblRows, { [BOTH_TABLE_NO_ROW]: [1, 0, 0] }, "番号の無い字は ? の置き場");
  assert.deepEqual(bothHitOf(one("zz|T1|-#3"), { minN: 1 }).all.vsSkip, { none: 0, route: 0, bad: 1 });
});

t("同じ番の1行: 4つの割合と直す先・竹内さんと同じ役目（ブレイン・表）・比べない番・表の外れの多い行（数だけ・字は出さない）", () => {
  const all = bothHitOf(x, { minN: 1 }).all;
  assert.equal(bothVsLineOf(all), "- 同じ番でブレインと組の表（#2030・役目を数えた番で表の字がある番 3）: 両方合う 33.3%・ブレインだけ外れ 0%（直す先＝ブレインの組の判断）・表だけ外れ 33.3%（直す先＝組の表の行）・両方外れ 33.3%（直す先＝材料か場面の読み）・竹内さんと同じ役目 ブレイン 66.7%・表 33.3%・比べない 表の字なし 2・道が違う 1・読めない 0・表の外れの多い行 #0 外れ 1/1（⓪ で拾えそう 0）・#6 外れ 1/2（⓪ で拾えそう 0）");
  // 表の字が1つも無い日（on の前）は割合を出さない
  const empty = bothVsLineOf({ ...all, vs: { both_hit: 0, brain_miss: 0, table_miss: 0, both_miss: 0 }, vsSkip: { none: 6, route: 0, bad: 0 }, tblRows: {} });
  assert.equal(empty, "- 同じ番でブレインと組の表（#2030・役目を数えた番で表の字がある番 0）: 両方合う —・ブレインだけ外れ —（直す先＝ブレインの組の判断）・表だけ外れ —（直す先＝組の表の行）・両方外れ —（直す先＝材料か場面の読み）・竹内さんと同じ役目 ブレイン —・表 —・比べない 表の字なし 6・道が違う 0・読めない 0・表の外れの多い行 —");
  // 外れの多い順・同じ数は行の番号の数の順（字の順ではない）・番号の無い字は最後・外れ0の行は出さない・3つまで
  const many = bothVsLineOf({ ...all, tblRows: { "11": [3, 0, 2], "2": [3, 0, 0], [BOTH_TABLE_NO_ROW]: [5, 2, 1], "6": [9, 9, 0], "0": [1, 0, 0] } });
  assert.ok(many.endsWith("表の外れの多い行 #2 外れ 3/3（⓪ で拾えそう 0）・#11 外れ 3/3（⓪ で拾えそう 2）・#? 外れ 3/5（⓪ で拾えそう 1）"), many);
  const zero = bothVsLineOf({ ...all, tblRows: { "3": [2, 2, 0], "5": [1, 0, 1] } });
  assert.ok(zero.endsWith("表の外れの多い行 #5 外れ 1/1（⓪ で拾えそう 1）"), `外れ0の行（表が全部合った行）は出さない ${zero}`);
});

// ── 2026-12-29 作業員W2（#2030・統括役 14時台「その外れが ⓪（近い番の竹内さんの一手）で拾えそうかも1行」）: ⓪ の見込み ───────────
t("⓪ の見込み（bothNearOf）: 前の番・ほかの会話だけ数える・⓪ と同じ線（5件・割合 0.8・小数2桁に丸める）・同じ並びは届かない扱い", () => {
  const at = { conv: "cvme0001", atMs: T(3) };
  const P = (role: string, d: number, conv = `cvp${String(d).padStart(5, "0")}`) => ({ conv, atMs: T(d), role });
  const five = [P("tpl", 10), P("tpl", 9), P("tpl", 8), P("tpl", 7), P("tpl", 6)];
  assert.equal(bothNearOf(five, at, "tpl"), "pick");
  assert.equal(bothNearOf(five.slice(0, 4), at, "tpl"), "few", "4件は ⓪ の線（5件）に届かない");
  assert.equal(bothNearOf([...five.slice(0, 4), P("post", 5)], at, "tpl"), "pick", "4/5＝0.8 は線の上");
  assert.equal(bothNearOf([...five.slice(0, 3), P("post", 5), P("post", 4)], at, "tpl"), "lean", "3/5＝0.6");
  assert.equal(bothNearOf([...five.slice(0, 3), P("post", 5), P("post", 4), P("post", 3.5)], at, "tpl"), "lean", "同じ並び（3 と 3）は届かない扱い");
  assert.equal(bothNearOf([...five.slice(0, 2), P("none", 5), P("none", 4), P("none", 3.5)], at, "tpl"), "wrong", "AIX だけ（none）が多い");
  assert.equal(bothNearOf(five, at, "post"), "wrong", "竹内さんの役目が1つも無い");
  // 今の番より後・同じ時刻・同じ会話の行は数えない（数えると 5件になり拾えそうに変わる）
  const four = five.slice(0, 4);
  assert.equal(bothNearOf([...four, P("tpl", 1)], at, "tpl"), "few", "後の番");
  assert.equal(bothNearOf([...four, P("tpl", 3)], at, "tpl"), "few", "同じ時刻");
  assert.equal(bothNearOf([...four, P("tpl", 20, "cvme0001")], at, "tpl"), "few", "同じ会話");
  // 割合は ⓪ と同じく小数2桁に丸める（159/200＝0.795 → 0.8）
  const many = [...Array.from({ length: 159 }, (_, i) => P("tpl", 10 + i)), ...Array.from({ length: 41 }, (_, i) => P("post", 200 + i))];
  assert.equal(bothNearOf(many, at, "tpl"), "pick", "0.795 は 0.8 に丸める（⓪ の nearOpinion と同じ）");
  assert.equal(bothNearOf(five.slice(0, 2), at, "tpl", { minN: 2, minShare: 1 }), "pick", "線は引数で変えられる");
  assert.equal(bothNearOf([], at, "tpl"), "few");
});

t("⓪ の見込みの元: 同じ3段目の節で同じ AIX を送った竹内さんの行だけ（後の番・同じ会話・ほかの AIX・ほかの場面・試し・一手が本人でない・型なしは外す）", () => {
  const AT = (conv: string, d: number, o: Partial<MapTreeRow> = {}) => BOTH(conv, "estimate_sheet", { atMs: T(d), ...o });
  const target = AT("cvnear01", 3);
  const good = [AT("cvnb0001", 10), AT("cvnb0002", 9), AT("cvnb0003", 8), AT("cvnb0004", 7)];
  // 外す行（どれか1つでも数えると 5件で 4/5＝0.8＝拾えそうに変わる）
  const outs = [
    AT("cvnear01", 20), // 同じ会話
    AT("cvnb0006", 1), // 今の番より後
    AT("cvnb0007", 6, { act: "aix:property_send", aixType: "property_send" }), // ほかの AIX
    AT("cvnb0008", 6, { ck: "worry" }), // ほかのお客様の型（3段目の節が違う）
    AT("cvtest01", 6), // 試しの会話
    AT("cvnb0009", 6, { actOwn: false }), // 一手が本人と確かめられない（4段目の鍵が無い）
    AT("cvnb0010", 6), // 型が無い（下で型を入れない）
    R({ conv: "cvnb0011", atMs: T(6) }), // 返信の行（AIX が無い）
    AT("cvnb0012", 6, { direction: DIRECTION_AFTER_APPLY }), // 申込以降の行（木の外・W1 の mapTreeApplicable）
  ];
  const sh = new Map<string, string | null>();
  for (const r of [target, ...good]) sh.set(bothRowKeyOf(r.conv, r.atMs), "AT");
  for (const r of outs) if (r.conv !== "cvnb0010") sh.set(bothRowKeyOf(r.conv, r.atMs), "AR");
  const wt = [AIXW("cvnear01", T(3), "estimate_sheet", "estimate_sheet", "same", "aix_same"), W("cvtest01", T(6))];
  const pl = new Map<string, BothPlan>([["dec-cvnear01", { tm: "single:A>T", cmb: "ar|-|-#6" }]]);
  // 試しの会話は会話の id でしか分からない（道具の isTestConversation と同じ）＝行の頭8字では分からない→見張りの id から外す所を通す
  const isTestFull = (c: string) => c === "cvtest01-0000-test";
  const run = (rs: MapTreeRow[]) => bothHitTurnsOf(rs, sh, wt, pl, { nowMs: NOW, isTest: isTestFull });
  const a = run([target, ...good, ...outs]);
  assert.equal(a.turns.length, 1);
  assert.deepEqual([a.turns[0].role, a.turns[0].vs, a.turns[0].near], [true, "table_miss", "few"], "数える行は4件だけ");
  const extra = AT("cvnb0005", 6);
  sh.set(bothRowKeyOf(extra.conv, extra.atMs), "AT");
  const b = run([target, ...good, extra, ...outs]);
  assert.equal(b.turns[0].near, "pick", "5件目（同じ節・同じ AIX・前の番・ほかの会話）で拾えそう");
  // AIX だけの行も同じ節・同じ AIX の竹内さんの一手として数える（役目 none の票）
  const solo = [AT("cvnb0021", 6, { act: "aix:estimate_sheet", actKind: "aix" }), AT("cvnb0022", 5.5, { act: "aix:estimate_sheet", actKind: "aix" }), AT("cvnb0023", 5.2, { act: "aix:estimate_sheet", actKind: "aix" })];
  for (const r of solo) sh.set(bothRowKeyOf(r.conv, r.atMs), "A");
  const c = run([target, good[0], good[1], ...solo, ...outs]);
  assert.equal(c.turns[0].near, "wrong", "竹内さんの前の同じ場面は AIX だけが多い");
  // 数えた番の答え（結び・判断・種類・役目・表）は ⓪ の見込みを足しても同じ
  const plain = bothHitTurnsOf([target], sh, wt, pl, { nowMs: NOW, isTest: isTestFull }).turns[0];
  const withoutNear = (u: BothHitTurn): Partial<BothHitTurn> => { const c: Partial<BothHitTurn> = { ...u }; delete c.near; return c; };
  assert.equal(plain.near, "few");
  assert.deepEqual(withoutNear(b.turns[0]), withoutNear(plain), "⓪ の見込みは数えた番のほかの欄を変えない");
  // 数に入る: 表の外れで拾えそう・ブレインの当たりで拾えそう
  const hb = bothHitOf(b, { minN: 1 });
  assert.deepEqual(hb.all.tblRows, { "6": [1, 0, 1] });
  assert.deepEqual(hb.all.nearTable.miss, { pick: 1, lean: 0, wrong: 0, few: 0 });
  assert.deepEqual(hb.all.nearBrain.hit, { pick: 1, lean: 0, wrong: 0, few: 0 });
  assert.deepEqual(hb.all.nearBrain.miss, { pick: 0, lean: 0, wrong: 0, few: 0 });
  assert.deepEqual(hb.all.nearTable.hit, { pick: 0, lean: 0, wrong: 0, few: 0 });
  // 表が合った番の「拾えそう」は表の行の外れの数に入れない（[比べた番, 表が同じ, 表の外れで拾えそう]）
  const sh2 = new Map<string, string | null>([target, ...good, extra].map((r): [string, string | null] => [bothRowKeyOf(r.conv, r.atMs), "AR"]));
  const pl2 = new Map<string, BothPlan>([["dec-cvnear01", { tm: "aix_first:A>R", cmb: "ar|-|-#6" }]]);
  const d = bothHitTurnsOf([target, ...good, extra], sh2, wt, pl2, { nowMs: NOW, isTest: isTestFull });
  assert.deepEqual([d.turns[0].tk, d.turns[0].vs, d.turns[0].near], ["post", "both_hit", "pick"]);
  const hd = bothHitOf(d, { minN: 1 });
  assert.deepEqual(hd.all.tblRows, { "6": [1, 1, 0] }, "表が合った番は外れの拾えそうに数えない");
  assert.deepEqual(hd.all.nearTable.hit, { pick: 1, lean: 0, wrong: 0, few: 0 });
});

t("⓪ の見込みは役目を数えた番だけ・数の ⇔（ブレインの側は役目を数えた番・表の側は表と比べた番）", () => {
  for (const u of x.turns) assert.equal(u.near !== null, u.role !== null, "役目を数えた番だけ");
  const h = bothHitOf(x, { minN: 1 });
  const sum = (m: Record<string, number>) => Object.values(m).reduce((s, v) => s + v, 0);
  assert.equal(sum(h.all.nearBrain.hit) + sum(h.all.nearBrain.miss), h.all.role[0], "ブレインの側＝役目を数えた番");
  assert.equal(sum(h.all.nearBrain.hit), h.all.role[1]);
  assert.equal(sum(h.all.nearTable.hit) + sum(h.all.nearTable.miss), BOTH_VS.reduce((s, k) => s + h.all.vs[k], 0), "表の側＝表と比べた番");
  assert.equal(sum(h.all.nearTable.miss), h.all.vs.table_miss + h.all.vs.both_miss);
  assert.equal(h.all.nearBrain.miss.few + h.all.nearBrain.hit.few, h.all.role[0], "この作り物は前の番が少ない＝全部 few");
});

t("⓪ の1行: 表の外れ・ブレインの外れ・ブレインの当たりごとの見込み（数だけ）・⓪ の線は ⓪ の定数から", () => {
  const all = bothHitOf(x, { minN: 1 }).all;
  assert.equal(bothNearLineOf(all), "- ⓪ で拾えそうか（#2030・見込み: 近い番の代わりに同じ駅・場面・お客様の型で同じ AIX を送った竹内さんの前の番・ほかの会話・⓪ の線 5件・割合 0.8）: 表の外れ 2 のうち 拾えそう 0・多いが割合が届かない 0・違う役目が多い 0・近い番が少ない 2／ブレインの外れ 1 のうち 拾えそう 0・多いが割合が届かない 0・違う役目が多い 0・近い番が少ない 1／ブレインの当たり 5 のうち 拾えそう 0・多いが割合が届かない 0・違う役目が多い 0・近い番が少ない 5・今の ⓪ の近い番の行は組の型（actual.shape）を持たない＝届く口が無い");
  assert.equal(NEAR_OPINION_MIN_N, 5);
  assert.equal(NEAR_OPINION_MIN_SHARE, 0.8);
});

t("入力を書き換えない", () => {
  assert.equal(JSON.stringify({ rows, watch, shapes: [...shapes], plans: [...plans] }), snapshot);
  bothHitOf(x);
  assert.equal(JSON.stringify({ rows, watch, shapes: [...shapes], plans: [...plans] }), snapshot);
});

// ── 数と直す順 ───────────────────────────────────────────
t("札ごと・節ごとの数と直す順（外れの多い順・下限）", () => {
  const h = bothHitOf(x, { minN: 1 });
  assert.equal(h.v, MAP_TREE_V); assert.equal(h.rule, BOTH_HIT_RULE); assert.equal(h.minN, 1);
  assert.equal(h.all.n, x.turns.length);
  assert.equal(h.all.hit, x.turns.filter((u) => u.hit).length);
  const st = h.all.stage;
  assert.deepEqual(Object.keys(st), [...BOTH_STAGES]);
  assert.equal(st.judge + st.two_stage + st.kind + st.role, h.all.n - h.all.hit, "外れの段を足すと外れの数");
  assert.deepEqual(st, { judge: 1, two_stage: 1, kind: 1, role: 1 });
  assert.deepEqual(h.all.role, [6, 5], "役目を数えた番（判断・AIX・種類が通った番）");
  assert.deepEqual(h.all.kind, [6, 5], "種類の分かる番");
  assert.deepEqual(h.all.aat, [5, 1]);
  assert.deepEqual(h.all.recent, [8, 4]);
  const es = h.byAct[`${MAP_TREE_BOTH}estimate_sheet`];
  assert.ok(es && es.n === 7, JSON.stringify(es));
  assert.equal(h.byAct[`${MAP_TREE_BOTH}property_check_result`].n, 1);
  assert.equal(h.byAct[BOTH_NO_ACT].n, 1);
  for (const k of Object.keys(h.byKey)) assert.ok(k.endsWith(`${MAP_TREE_JOIN}both:estimate_sheet`) || k.endsWith(`${MAP_TREE_JOIN}both:property_check_result`), k);
  assert.equal(h.all.pairs[bothPairOf({ tk: "pre+tpl", br: "tpl" })], 1, "役目の外れの組だけ");
  assert.equal(Object.values(h.all.pairs).reduce((s, v) => s + v, 0), st.role);
  assert.deepEqual(h.order.map((o) => o.act), [`${MAP_TREE_BOTH}estimate_sheet`, `${MAP_TREE_BOTH}property_check_result`]);
  assert.ok(h.order[0].miss >= h.order[1].miss);
  assert.deepEqual(bothHitOf(x).order.map((o) => o.act), [`${MAP_TREE_BOTH}estimate_sheet`], "既定の下限 5 は数えた番の少ない札を外す");
  const allHit = bothHitOf({ turns: x.turns.filter((u) => u.hit), link: x.link }, { minN: 1 });
  assert.deepEqual(allHit.order, [], "外れの無い札は直す順に入れない");
});

t("朝の行に会話 id と本文が出ない・数が出る", () => {
  const lines = bothHitLinesOf(bothHitOf(x, { minN: 1 }));
  const s = lines.join("\n");
  assert.ok(!/cv[a-z]+\d/.test(s), "会話 id の頭が出ない");
  assert.ok(!s.includes("作り文") && !s.includes("最大限割引の御見積書"), "本文・テンプレの名前が出ない");
  assert.ok(s.includes(`数えた番 ${x.link.measured}`));
  // 2027-01-01 作業員W1（#2248 ④）: 数えない理由は札の字だけでなく定義を並べる（01/01 22時台に no_plan を「地図の木の計画が無い」と読み違えた）
  assert.ok(s.includes("no_plan＝判断の記録（brain_decision_logs.digest）に返信と AIX の組（tm）が無い・11/17 まで（古い判断） 1"), "no_plan の定義が朝の行に出る");
  assert.ok(!/(^|・|（)no_plan \d/.test(s), "札の字だけの no_plan N を出さない");
  assert.ok(s.includes("返信＋AIX estimate_sheet"));
  assert.ok(s.includes("AIX は後（2段） 1"));
  assert.ok(s.includes("組の表の役目が竹内さんと同じ（digest.cmb）33.3%（3）"), "組の表の役目の数（字は出さない）");
  assert.ok(!s.includes("rq|") && !s.includes("ar|"), "組の表の字そのものは出さない");
  // 2026-12-29 作業員W2（#2030）: 同じ番の1行を組の表の行の後・直す順の前に足した（6行）
  assert.equal(lines.length, 7);
  assert.ok(lines[0].includes("both-hit@2"), "版は @2（@1 の数は変わらない）");
  assert.equal(lines[4], bothVsLineOf(bothHitOf(x, { minN: 1 }).all));
  assert.equal(lines[5], bothNearLineOf(bothHitOf(x, { minN: 1 }).all));
  assert.ok(lines[6].startsWith("- 直す順"));
});

// ── 本番の道に入らない（材料・meta・判断の記録は1字も変わらない） ──────────────
// 2026-12-28 作業員W2（#2025 ② digest.aat）: 字があるかではなく import（from・import()・require）で見る。digest.aat の書く所と辞書が
//   「読む所＝この道具」と名前を書くようになった（コメントと辞書の files）＝字で見ると読まないのに止まる。読み込めば止まるのは同じ
const IMPORTS_BOTH_HIT = /(?:\bfrom\s+|\bimport\(\s*|\brequire\(\s*)["'][^"']*map-tree-both-hit(?:\.ts)?["']/;
t("本番の道（app/ の下）はこのファイルを読み込まない（import の形で見る・名前を書いただけの所は数えない）", () => {
  assert.ok(IMPORTS_BOTH_HIT.test('import { bothHitOf } from "../../scripts/lib/map-tree-both-hit";'), "from の形");
  assert.ok(IMPORTS_BOTH_HIT.test('const m = await import("@/scripts/lib/map-tree-both-hit");'), "import() の形");
  assert.ok(IMPORTS_BOTH_HIT.test("const m = require('../scripts/lib/map-tree-both-hit.ts');"), "require の形");
  assert.ok(!IMPORTS_BOTH_HIT.test('// 返信＋AIX の当たりの数え（scripts/map-tree-both-hit.ts）が digest->>aat で読む'), "コメントの名前は数えない");
  assert.ok(!IMPORTS_BOTH_HIT.test('files: "s:map-tree-both-hit"'), "辞書の files は数えない");
  const root = process.cwd();
  const hits: string[] = [];
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      if (name === "node_modules" || name.startsWith(".")) continue;
      const p = join(d, name);
      const s = statSync(p);
      if (s.isDirectory()) walk(p);
      else if (/\.(?:ts|tsx)$/.test(name) && IMPORTS_BOTH_HIT.test(readFileSync(p, "utf8"))) hits.push(p);
    }
  };
  walk(join(root, "app"));
  assert.deepEqual(hits, [], "app/ から読み込むとブレイン・下書き・判断の記録に入る");
});

// ── 数える道具（scripts/map-tree-both-hit.ts・読むだけ・夜だけ） ────────────────────
t("道具の列: W1 の列をそのまま含み、判断の id・竹内さんの型・組の字だけを足す", () => {
  for (const c of MAP_TREE_HIT_WATCH_COLS) assert.ok((BOTH_HIT_WATCH_COLS as readonly string[]).includes(c), c);
  assert.deepEqual(BOTH_HIT_WATCH_COLS.slice(MAP_TREE_HIT_WATCH_COLS.length), ["decision_id"]);
  for (const c of MAP_TREE_TABLE_COLS) assert.ok((BOTH_HIT_TABLE_COLS as readonly string[]).includes(c), c);
  assert.deepEqual(BOTH_HIT_TABLE_COLS.slice(MAP_TREE_TABLE_COLS.length), ["shape:actual->>shape", "turn:actual->>turn"], "#1963 A3 で番の型（actual.turn）を足した＝本線だけ数える");
  assert.equal(BOTH_HIT_PLAN_COLS, "id, tm:digest->>tm, aat:digest->>aat, cmb:digest->>cmb", "digest を丸ごと読まない（#2025 ③ で組の表の選び cmb を足した）");
  assert.equal(BOTH_HIT_PLAN_CHUNK, 100);
});

t("道具の型の鍵は W1 の木の行（mapTreeRowsOf）と同じ・同じ鍵は先の行・従業員の行と時刻の無い行は外す", () => {
  const tb: BothTableRow[] = [
    { conversation_id: "cvshape1-aaaa", turn_at: new Date(T(3)).toISOString(), route_node: "pickup", scene: "cost", customer_kind: "question", next_customer_kind: null, act_kind: "both", aix_type: "estimate_sheet", outcome_stage: null, outcome: null, direction: null, later: null, shape: "AT" },
    { conversation_id: "cvshape1-bbbb", turn_at: new Date(T(3)).toISOString(), route_node: "pickup", scene: "cost", customer_kind: "question", next_customer_kind: null, act_kind: "both", aix_type: "estimate_sheet", outcome_stage: null, outcome: null, direction: null, later: null, shape: "RAT" },
    { conversation_id: "cvshape2-aaaa", turn_at: new Date(T(2)).toISOString(), route_node: "pickup", scene: null, customer_kind: null, next_customer_kind: null, act_kind: "aix", aix_type: "estimate_sheet", outcome_stage: null, outcome: null, direction: null, later: null, shape: null },
    { conversation_id: "cvshape3-aaaa", writer: "employee", turn_at: new Date(T(2)).toISOString(), route_node: "pickup", scene: null, customer_kind: null, next_customer_kind: null, act_kind: "both", aix_type: null, outcome_stage: null, outcome: null, direction: null, later: null, shape: "AT" },
    { conversation_id: "cvshape4-aaaa", turn_at: null, route_node: "pickup", scene: null, customer_kind: null, next_customer_kind: null, act_kind: "both", aix_type: null, outcome_stage: null, outcome: null, direction: null, later: null, shape: "AT" },
  ];
  const m = bothShapesOf(tb);
  assert.equal(m.get(bothRowKeyOf("cvshape1", T(3))), "AT", "同じ鍵は先の行（W1 の結びは同じ近さなら先の行）");
  assert.equal(m.get(bothRowKeyOf("cvshape2", T(2))), null);
  assert.equal(m.size, 2, "従業員の行・時刻の無い行は入れない");
  const { rows: tr } = mapTreeRowsOf(tb, []);
  for (const r of tr) if (Number.isFinite(r.atMs)) assert.ok(m.has(bothRowKeyOf(r.conv, r.atMs)), `木の行の鍵が型の鍵にある ${r.conv}`);
});

t("道具は読むだけ・夜だけ・判断は束で読む（書く呼び出しが無い）", () => {
  const src = readFileSync(join(process.cwd(), "scripts", "map-tree-both-hit.ts"), "utf8");
  for (const w of [".insert(", ".update(", ".upsert(", ".delete(", ".rpc("]) assert.ok(!src.includes(w), `書く呼び出し ${w}`);
  const gate = src.indexOf("if (!nightWriteOk(nowMs))");
  assert.ok(gate > 0 && gate < src.indexOf("createClient(url"), "夜の門は DB に繋ぐ前");
  assert.ok(src.includes(".in(\"id\", ids.slice(i, i + BOTH_HIT_PLAN_CHUNK)).limit(BOTH_HIT_PLAN_CHUNK)"), "判断は100件ずつ・上限つき");
  assert.ok(src.includes("fetchAllRows<BothTableRow>") && src.includes("fetchAllRows<BothWatch>"), "表と見張りは1000行で切れない読み");
  assert.ok(/process\.argv\[1\] && \/map-tree-both-hit\\\.ts\$\//.test(src), "読み込んだだけでは動かない");
});

console.log(`map-tree-both-hit: ${n} 件 OK`);
