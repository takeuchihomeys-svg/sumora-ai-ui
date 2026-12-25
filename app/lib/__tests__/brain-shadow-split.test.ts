// app/lib/brain-shadow-split.ts（台帳 #1592・影の比べの比べられない訳と 進めすぎ／取りこぼし）と brain-shadow.ts の採点1行の試験。
//   本文・お名前は入れない（会話 id は作り物・符号と数だけ）
// 実行: npx tsx app/lib/__tests__/brain-shadow-split.test.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { actionCodeOf, outcomeOf, shadowScoreOf, shadowOnProduced, shadowVerdictOf, SHADOW_SCORE_CLOSE_DAYS, SHADOW_NO_MARK_NAME, type ShadowOutcome } from "../brain-shadow";
import {
  errorKindOf, sideJudgeOf, anchorOf, prodCodeOf, effScoreOf, compareReasonOf, splitVerdictOf, shadowSkewOf, keepOf, shadowSplitOf, checkShadowSplit, shadowSplitLines, shadowSkewLine,
  SPLIT_LINES, COMPARE_REASONS, SIDE_JUDGES, type SplitRun, type SplitTurn, type SplitCounts, type CompareReason,
} from "../brain-shadow-split";
import { STAGED_SWITCHES } from "../switch-stage";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra?: unknown) => { if (cond) pass++; else { fail++; console.error("✕", name, extra !== undefined ? JSON.stringify(extra) : ""); } };
const ROOT = join(__dirname, "..", "..", "..");
const NOW = Date.parse("2026-12-25T12:00:00Z");
const ago = (h: number) => new Date(NOW - h * 3_600_000).toISOString();

// ── brain-shadow.ts: on を作れたか・採点1行 ──
ok("on の判断: 返信は action が空でも reply_mode で作れた", shadowOnProduced({ on_action: null, on_reply_mode: "auto_reply" }));
ok("on の判断: AIX", shadowOnProduced({ on_action: "viewing_invite", on_reply_mode: "aix" }));
ok("on の判断: 両方空・空白は作れていない", !shadowOnProduced({ on_action: null, on_reply_mode: null }) && !shadowOnProduced({ on_action: " ", on_reply_mode: "" }));
const codes = { off_action: "viewing_invite", off_reply_mode: "aix", on_action: null, on_reply_mode: "auto_reply" };
ok("採点1行: 窓が閉じていない・3日以内は待つ（null）", shadowScoreOf({ ...codes, created_at: ago(10) }, { evaluated: false, staff: ["返信"], postApply: false }, NOW) === null);
ok("採点1行: 番が無い・3日以内は待つ", shadowScoreOf({ ...codes, created_at: ago(10) }, null, NOW) === null);
const s3 = shadowScoreOf({ ...codes, created_at: ago(SHADOW_SCORE_CLOSE_DAYS * 24 + 1) }, null, NOW);
ok("採点1行: 番が無いまま3日を過ぎた＝unknown・実際の一手なし", s3?.outcome === "unknown" && s3.staff.length === 0, s3);
const sc = shadowScoreOf({ ...codes, created_at: ago(30) }, { evaluated: true, staff: ["返信"], postApply: false }, NOW);
ok("採点1行: on＝返信・off＝AIX・スタッフ返信＝closer（今の列では採点されない向き）", sc?.outcome === "closer" && sc.onHit === true && sc.offHit === false, sc);
ok("採点1行: 申込以降は unknown", shadowScoreOf({ ...codes, created_at: ago(30) }, { evaluated: true, staff: ["返信"], postApply: true }, NOW)?.outcome === "unknown");
const staffIn = ["返信"];
const sc2 = shadowScoreOf({ ...codes, created_at: ago(30) }, { evaluated: true, staff: staffIn, postApply: false }, NOW);
ok("採点1行: 実際の一手は写しを返す（入れた配列を共有しない）", !!sc2 && sc2.staff !== staffIn && sc2.staff.join() === "返信");
// 前の採点（scoreShadowRuns の中に直に書いてあった形）と同じ答えか（升の全部で）
{
  const oldScore = (r: { created_at: string } & Record<string, string | null>, turn: { evaluated_at: string | null; staff: string[]; post: boolean } | null) => {
    const old = NOW - Date.parse(r.created_at) > 3 * 86_400_000;
    if (!turn?.evaluated_at && !old) return null;
    const staff = turn ? turn.staff : [];
    const off = actionCodeOf({ action: r.off_action, reply_mode: r.off_reply_mode, check_pattern: r.off_check_pattern });
    const on = actionCodeOf({ action: r.on_action, reply_mode: r.on_reply_mode, check_pattern: r.on_check_pattern });
    return outcomeOf(off, on, staff, { postApply: turn ? turn.post : false });
  };
  let same = 0, n = 0;
  const sides = [{ a: "viewing_invite", m: "aix" }, { a: null, m: "auto_reply" }, { a: "property_check_result", m: "aix", c: "mgmt_equipment" }, { a: null, m: "no_reply" }];
  for (const off of sides) for (const on of sides) for (const hours of [5, 80]) for (const tv of [null, { evaluated_at: null, staff: ["返信"], post: false }, { evaluated_at: "x", staff: ["返信"], post: false }, { evaluated_at: "x", staff: ["AIX:viewing_invite", "返信"], post: false }, { evaluated_at: "x", staff: [], post: false }, { evaluated_at: "x", staff: ["返信"], post: true }]) {
    const r = { created_at: ago(hours), off_action: off.a, off_reply_mode: off.m, off_check_pattern: off.c ?? null, on_action: on.a, on_reply_mode: on.m, on_check_pattern: on.c ?? null };
    const a = oldScore(r, tv), b = shadowScoreOf(r, tv ? { evaluated: !!tv.evaluated_at, staff: tv.staff, postApply: tv.post } : null, NOW);
    n++;
    if ((a === null && b === null) || (a && b && a.outcome === b.outcome && a.offHit === b.offHit && a.onHit === b.onHit)) same++;
  }
  ok(`採点1行: 前の採点と同じ答え（${n} 升）`, same === n && n === 192, { same, n });
}
{
  const r = (daysAgo: number) => ({ switch_name: "SW", differs: true, outcome: "closer", created_at: new Date(NOW - daysAgo * 86_400_000).toISOString(), provider: "deepseek" });
  const rows = [r(1), r(2), r(3), r(10), r(12)];
  ok("数の線の窓: 既定は7日（今と同じ）", shadowVerdictOf(rows, NOW)[0].closer === 3);
  ok("数の線の窓: 14日を渡すと14日", shadowVerdictOf(rows, NOW, 14)[0].closer === 5);
}

// ── 失敗の種類（頭の札だけ） ──
ok("失敗: pii_stop", errorKindOf("pii_stop: 何か") === "pii_stop");
ok("失敗: ds_not_routed", errorKindOf("ds_not_routed") === "ds_not_routed");
ok("失敗: 時間切れ", errorKindOf("brain timeout after 45000ms") === "timeout");
ok("失敗: 他", errorKindOf("boom") === "other" && errorKindOf(null) === "none");

// ── 片側の当たりの型 ──
ok("型: 返信 × スタッフ返信＝hit", sideJudgeOf("返信", ["返信"]) === "hit");
ok("型: AIX × スタッフ返信だけ＝over（進めすぎ）", sideJudgeOf("AIX:viewing_invite", ["返信"]) === "over");
ok("型: AIX × スタッフ返信・後で同じ AIX を押した＝early（早すぎ）", sideJudgeOf("AIX:viewing_invite", ["返信"], ["AIX:viewing_invite"]) === "early");
ok("型: AIX × 後で別の AIX＝over のまま", sideJudgeOf("AIX:viewing_invite", ["返信"], ["AIX:estimate"]) === "over");
ok("型: 返信 × スタッフ AIX＋手打ち＝drop（今の採点では返信が当たりで same に隠れる）", sideJudgeOf("返信", ["AIX:viewing_invite", "返信"]) === "drop" && outcomeOf("返信", "AIX:viewing_invite", ["AIX:viewing_invite", "返信"]).outcome === "same");
ok("型: なし × スタッフ AIX＝drop", sideJudgeOf("なし", ["AIX:viewing_invite"]) === "drop");
ok("型: AIX × 別の AIX＝mix（取り違え）", sideJudgeOf("AIX:estimate", ["AIX:viewing_invite", "返信"]) === "mix");
ok("型: 物件確認のピッカー違いも mix", sideJudgeOf("AIX:property_check_result/mgmt_pet", ["AIX:property_check_result/mgmt_equipment"]) === "mix");
ok("型: なし × スタッフ返信＝silent（黙り）", sideJudgeOf("なし", ["返信"]) === "silent");
ok("型: 実際の一手が無い＝null", sideJudgeOf("返信", []) === null);

// ── 引きずり・本番の一手 ──
const T = (o: Partial<SplitTurn>): SplitTurn => ({ evaluated: true, postApply: false, staff: ["返信"], ...o });
ok("引きずり: 下書きがスタッフより前＝seen", anchorOf(T({ staff_first_at: ago(1), draft_first_at: ago(2) })) === "seen");
ok("引きずり: 判断だけ前でも seen", anchorOf(T({ staff_first_at: ago(1), draft_first_at: ago(0.5), brain_at: ago(3) })) === "seen");
ok("引きずり: 全部後・ブレイン1回＝before（引きずられない）", anchorOf(T({ staff_first_at: ago(3), draft_first_at: ago(2), brain_at: ago(2), brain_versions: 1 })) === "before");
ok("引きずり: 全部後でもブレインが2回以上＝unknown（最初の判断の時刻が分からない）", anchorOf(T({ staff_first_at: ago(3), brain_at: ago(2), brain_versions: 2 })) === "unknown");
ok("引きずり: スタッフの時刻が無い・本番の時刻が無い＝unknown", anchorOf(T({})) === "unknown" && anchorOf(T({ staff_first_at: ago(1) })) === "unknown" && anchorOf(null) === "unknown");
ok("本番の一手の符号", prodCodeOf(T({ prod_action: "viewing_invite", prod_reply_mode: "aix" })) === "AIX:viewing_invite" && prodCodeOf(T({ prod_reply_mode: "auto_reply" })) === "返信" && prodCodeOf(T({})) === null);

// ── 行の見え方と訳 ──
let seq = 0;
const run = (o: Partial<SplitRun>): SplitRun => ({ id: ++seq, switch_name: "SW_A", provider: "deepseek", created_at: ago(30), conversation_id: `conv-secret-${seq}`, analyzed_msg_ts: ago(31), marked: true, error: null, differs: true, outcome: null, scored_at: null, usd: 0.03, off_action: "viewing_invite", off_reply_mode: "aix", on_action: null, on_reply_mode: "auto_reply", staff_actions: null, ...o });
const reasonOf = (r: SplitRun, turn: SplitTurn | null | undefined, replyScored: boolean, isTest = false): CompareReason => {
  const haveTurns = turn !== undefined;
  return compareReasonOf(r, effScoreOf(r, turn, { replyScored, nowMs: NOW, haveTurns }), { isTest, haveTurns, turn });
};
ok("訳: 試しの会話", reasonOf(run({}), undefined, false, true) === "test_conv");
ok("訳: 下見だけの行", reasonOf(run({ switch_name: SHADOW_NO_MARK_NAME }), undefined, false) === "skip_row");
ok("訳: 失敗", reasonOf(run({ error: "ds_error: x" }), undefined, false) === "error");
ok("訳: 印が無い", reasonOf(run({ marked: false }), undefined, false) === "no_mark");
ok("訳: on が作られていない（differs が空でも先に）", reasonOf(run({ on_action: null, on_reply_mode: null, differs: null }), undefined, false) === "no_on");
ok("訳: off の2回が割れた", reasonOf(run({ differs: null }), undefined, false) === "off_split");
ok("訳: 同じ一手", reasonOf(run({ differs: false }), undefined, false) === "same_action");
ok("訳: 今の採点は on＝返信 の違った行を列に入れない（根①）", reasonOf(run({}), undefined, false) === "unscored_reply");
ok("訳: on＝AIX の未採点は待ち", reasonOf(run({ on_action: "viewing_invite", on_reply_mode: "aix", off_action: null, off_reply_mode: "auto_reply" }), undefined, false) === "waiting");
ok("訳: 後の見え方で番が閉じていれば比べられる", reasonOf(run({}), T({ staff: ["返信"] }), true) === "comparable");
ok("訳: 後の見え方でも番の窓が開いていて3日以内は待ち", reasonOf(run({}), T({ evaluated: false }), true) === "waiting");
ok("訳: 番の控えが無いまま3日", reasonOf(run({ created_at: ago(100) }), null, true) === "no_staff_no_turn");
ok("訳: 番の窓が閉じないまま3日", reasonOf(run({ created_at: ago(100) }), T({ evaluated: false, staff: [] }), true) === "no_staff_open");
ok("訳: スタッフが何もしていない", reasonOf(run({}), T({ staff: [] }), true) === "no_staff_none");
ok("訳: 申込以降（実際の一手はある）", reasonOf(run({}), T({ postApply: true }), true) === "no_staff_post_apply");
ok("訳: 採点済みで unknown・番を読んでいない＝no_staff", reasonOf(run({ scored_at: ago(5), outcome: "unknown", staff_actions: [] }), undefined, false) === "no_staff");
ok("訳: 採点済み closer はそのまま比べられた", reasonOf(run({ scored_at: ago(5), outcome: "closer", staff_actions: ["返信"] }), undefined, false) === "comparable");
ok("訳の並びは全部で15・比べられたが最後", COMPARE_REASONS.length === 15 && COMPARE_REASONS[COMPARE_REASONS.length - 1] === "comparable");

// ── 分けた判定 ──
const C = (o: Partial<SplitCounts>): SplitCounts => ({ hit: 0, over: 0, early: 0, drop: 0, mix: 0, silent: 0, ...o });
ok("判定: 取りこぼしが3減り進めすぎは増えない＝promote", splitVerdictOf(C({ drop: 4, over: 1 }), C({ drop: 1, over: 1 })).verdict === "promote");
ok("判定: 取りこぼしが2減っただけ＝few（線は3）", splitVerdictOf(C({ drop: 3 }), C({ drop: 1 })).verdict === "few");
ok("判定: 取りこぼしが減っても取り違えが増える＝promote にしない（trade）", splitVerdictOf(C({ drop: 4 }), C({ drop: 0, mix: 1 })).verdict === "trade");
ok("判定: 取りこぼしが減り進めすぎが増える＝trade（今の本番の型）", splitVerdictOf(C({ over: 3, drop: 4 }), C({ over: 20, drop: 0 })).verdict === "trade");
ok("判定: 進めすぎが3減り取りこぼしは同じ＝over_down（統括役の決まりの外）", splitVerdictOf(C({ over: 5 }), C({ over: 2 })).verdict === "over_down");
ok("判定: 早すぎも進めすぎに数える", splitVerdictOf(C({ over: 1 }), C({ over: 1, early: 2 })).verdict === "stop");
ok("判定: 進めすぎだけ2増える＝stop", splitVerdictOf(C({}), C({ over: 2 })).verdict === "stop");
ok("判定: 1増えるだけ＝few", splitVerdictOf(C({}), C({ over: 1 })).verdict === "few");
ok("判定: 何も変わらない＝few", splitVerdictOf(C({ hit: 5 }), C({ hit: 5 })).verdict === "few");
ok("判定の文は数を持つ", /進めすぎ off 3→on 20・取りこぼし off 4→on 0/.test(splitVerdictOf(C({ over: 3, drop: 4 }), C({ over: 20, drop: 0 })).why));

// ── 片寄り ──
ok("片寄り: 0:10 は赤（遠のいた向き）", shadowSkewOf(0, 10).red && shadowSkewOf(0, 10).dir === "farther");
ok("片寄り: 1:10 も赤", shadowSkewOf(1, 10).red);
ok("片寄り: 1:24 も赤（統括役の 0:24 の型）", shadowSkewOf(1, 24).red);
ok("片寄り: 2:15 は緑", !shadowSkewOf(2, 15).red);
ok("片寄り: 0:9 は緑（多い方が10に届かない）", !shadowSkewOf(0, 9).red);
ok("片寄り: 10:0 も赤（近づいた向き＝逆向きの偏り）", shadowSkewOf(10, 0).red && shadowSkewOf(10, 0).dir === "closer");
ok("片寄りの線", SPLIT_LINES.skewMajorityMin === 10 && SPLIT_LINES.skewRatioMax === 0.1);

// ── 影に残すか ──
const R0 = Object.fromEntries(COMPARE_REASONS.map((k) => [k, 0])) as Record<CompareReason, number>;
ok("残す: 比べられた3行以上", keepOf({ rows: 10, comparable: 3, reasons: { ...R0, comparable: 3, same_action: 7 } }).keep === "keep");
ok("残す: 印が出ない＝試験へ", keepOf({ rows: 5, comparable: 0, reasons: { ...R0, no_mark: 5 } }).keep === "exam_no_mark");
ok("残す: 一手を変えない＝試験へ", keepOf({ rows: 6, comparable: 0, reasons: { ...R0, same_action: 6 } }).keep === "exam_same");
ok("残す: 違った行に実際の一手が無い＝試験へ", keepOf({ rows: 6, comparable: 1, reasons: { ...R0, comparable: 1, no_staff_none: 2, same_action: 3 } }).keep === "exam_no_staff");
ok("残す: それ以外はもう少し見る", keepOf({ rows: 6, comparable: 1, reasons: { ...R0, comparable: 1, waiting: 2, same_action: 3 } }).keep === "watch_more");

// ── 1枚（今の本番の型を写した作り物） ──
{
  seq = 0;
  const turns = new Map<number, SplitTurn | null>();
  const later = new Map<number, string[]>();
  const rows: SplitRun[] = [];
  const add = (o: Partial<SplitRun>, turn?: SplitTurn | null, lat?: string[]) => { const r = run(o); rows.push(r); if (turn !== undefined) turns.set(r.id as number, turn); if (lat) later.set(r.id as number, lat); return r; };
  const seen = { staff_first_at: ago(20), draft_first_at: ago(29), brain_at: ago(29), brain_versions: 1 };
  // SW_A: on＝AIX の向き（採点済み・遠のいた）×4・うち1つは後で押した
  for (let k = 0; k < 4; k++) add({ on_action: "viewing_invite", on_reply_mode: "aix", off_action: null, off_reply_mode: "auto_reply", scored_at: ago(5), outcome: "farther", staff_actions: ["返信"] }, T({ ...seen, prod_reply_mode: "auto_reply" }), k === 0 ? ["AIX:viewing_invite"] : []);
  // SW_A: on＝返信・off＝AIX の向き（未採点）×3・スタッフは返信＝後の見え方では closer
  for (let k = 0; k < 3; k++) add({}, T({ ...seen, prod_action: "viewing_invite", prod_reply_mode: "aix" }));
  // SW_A: スタッフが AIX＋手打ち・off＝返信・on＝AIX（採点済み same）＝off の取りこぼし
  add({ on_action: "viewing_invite", on_reply_mode: "aix", off_action: null, off_reply_mode: "auto_reply", scored_at: ago(5), outcome: "same", staff_actions: ["AIX:viewing_invite", "返信"] }, T({ ...seen, staff: ["AIX:viewing_invite", "返信"] }));
  // SW_A: 同じ一手・印なし・失敗・試し
  add({ differs: false, off_action: null, off_reply_mode: "auto_reply", usd: 0.02 }, T(seen));
  add({ marked: false, usd: 0.005 }, null);
  add({ error: "ds_error: x", usd: 0.01 }, null);
  add({ conversation_id: "test-conv" }, T(seen));
  // SW_B: 引きずられない番（スタッフが先）で on＝返信 が当たる
  add({ switch_name: "SW_B" }, T({ staff_first_at: ago(32), draft_first_at: ago(29), brain_at: ago(29), brain_versions: 1 }));
  // 窓の外（8日前）は数えない
  add({ created_at: new Date(NOW - 8 * 86_400_000).toISOString() }, T(seen));
  const common = { rows, nowMs: NOW, windowDays: 7, turnOf: (r: SplitRun) => turns.get(r.id as number) ?? null, laterOf: (r: SplitRun) => later.get(r.id as number) ?? [], isTest: (c: string | null | undefined) => c === "test-conv" };
  const now = shadowSplitOf({ ...common, replyScored: false });
  const fix = shadowSplitOf({ ...common, replyScored: true });
  ok("1枚: 自己点検 0（今・後）", now.errors.length === 0 && fix.errors.length === 0, [now.errors, fix.errors]);
  ok("1枚: 窓の外は数えない（行 13）", now.total.rows === 13 && fix.total.rows === 13, now.total.rows);
  ok("1枚: 今の訳 unscored_reply 3＋SW_B 1＝4", now.total.reasons.unscored_reply === 4, now.total.reasons);
  ok("1枚: 今の比べられた行は5（on＝AIX の向きだけ）", now.total.comparable === 5 && now.total.closer === 0 && now.total.farther === 4, now.total);
  ok("1枚: 後の比べられた行は9（on＝返信 の向きが入る）", fix.total.comparable === 9 && fix.total.closer === 4 && fix.total.farther === 4, fix.total);
  const a = fix.groups.find((g) => g.switch_name === "SW_A")!;
  ok("1枚: SW_A の分けた数（進めすぎ on 4・うち早すぎ 1・off 3／取りこぼし off 1→on 0）", a.on.over === 3 && a.on.early === 1 && a.off.over === 3 && a.off.drop === 1 && a.on.drop === 0, { on: a.on, off: a.off });
  ok("1枚: SW_A の率の分母（AIX を押していない 7・押した 1）", a.staffNoAix === 7 && a.staffAix === 1 && a.overRate.on === Math.round((4 / 7) * 1000) / 1000 && a.dropRate.off === 1, a);
  ok("1枚: 試しの会話は別の訳", a.reasons.test_conv === 1);
  ok("1枚: 引きずり（SW_A は全部 seen・SW_B は before）", a.anchor.seen === 8 && fix.groups.find((g) => g.switch_name === "SW_B")!.anchor.before === 1);
  ok("1枚: 引きずられない番だけの判定は before の行がある組だけ", a.beforeOnly === null && fix.groups.find((g) => g.switch_name === "SW_B")!.beforeOnly?.rows === 1);
  ok("1枚: 本番の一手（分かる 7・全部 off と同じ・on と同じ 0・スタッフが本番どおり 4）", a.anchor.prodKnown === 7 && a.anchor.prodEqOff === 7 && a.anchor.prodEqOn === 0 && a.anchor.staffFollowProd === 4, a.anchor);
  ok("1枚: 費用の割合（比べに使えた行の費用）", Math.abs(fix.total.usdBy.comparable - 0.27) < 1e-9 && Math.abs(now.total.usdBy.comparable - 0.15) < 1e-9, [fix.total.usdBy.comparable, now.total.usdBy.comparable]);
  const oldA = (v: typeof now) => v.oldVerdicts.find((x) => x.switch_name === "SW_A")!;
  ok("1枚: 今の物差しは SW_A を stop（遠のいた 4・近づいた 0）", oldA(now).verdict === "stop" && oldA(now).farther === 4 && oldA(now).closer === 0, oldA(now));
  ok("1枚: on＝返信 を採点に入れると SW_A は split（近づいた 3＋試しの会話 1 が出る）", oldA(fix).verdict === "split" && oldA(fix).closer === 4 && oldA(fix).farther === 4, oldA(fix));
  ok("1枚: 今の物差しは試しの会話も入れる（本番の読みと同じ）", oldA(fix).n === 10, oldA(fix).n);
  const lines = shadowSplitLines(fix).join("\n");
  ok("1枚の行: 会話 id を出さない", !/conv-secret|test-conv/.test(lines));
  ok("1枚の行: 訳と費用と片寄りと前後の判定", /比べに使えた: 行 9/.test(lines) && /使えなかった訳:/.test(lines) && /片寄り（今の物差し）/.test(lines) && /今の判定 split→分けた判定/.test(lines), lines);
  ok("流れの点検の行の案", shadowSkewLine(now).key === "shadow_skew" && typeof shadowSkewLine(now).red === "boolean");
  // 自己点検が外れを止める
  const bad1 = { total: { ...fix.total, rows: fix.total.rows + 1 }, groups: fix.groups };
  ok("自己点検: 訳の和の外れを止める", checkShadowSplit(bad1).some((e) => /訳の和/.test(e)));
  const g0 = fix.groups[0];
  const bad2 = { total: fix.total, groups: [{ ...g0, verdict: g0.verdict === "stop" ? "promote" as const : "stop" as const }, ...fix.groups.slice(1)] };
  ok("自己点検: 判定が決まりと違うのを止める", checkShadowSplit(bad2).some((e) => /判定が決まりと違う/.test(e)));
  const bad3 = { total: fix.total, groups: [{ ...g0, on: { ...g0.on, drop: g0.on.drop + 50 } }, ...fix.groups.slice(1)] };
  ok("自己点検: 型の和・型の置き場の外れを止める", checkShadowSplit(bad3).some((e) => /型の和/.test(e)) && checkShadowSplit(bad3).some((e) => /取りこぼし＋取り違え/.test(e)));
  ok("自己点検: 片側の型は6つ", SIDE_JUDGES.length === 6);
  ok("1枚: 影の off と本番の一手（判断の欄がある 7・全部同じ）", fix.total.fidelity.known === 7 && fix.total.fidelity.same === 7, fix.total.fidelity);
  // 影の off と本番の違いの向き
  {
    const fr = [run({ off_action: "viewing_invite", off_reply_mode: "aix" }), run({ off_action: "estimate", off_reply_mode: "aix" }), run({ off_action: null, off_reply_mode: "auto_reply" }), run({ off_action: "estimate", off_reply_mode: "aix" }), run({ off_action: "viewing_invite", off_reply_mode: "aix", marked: false })];
    const fp: Array<SplitTurn> = [T({ prod_reply_mode: "auto_reply" }), T({ prod_reply_mode: "auto_reply" }), T({ prod_action: "viewing_invite", prod_reply_mode: "aix" }), T({ prod_action: "viewing_invite", prod_reply_mode: "aix" }), T({ prod_reply_mode: "auto_reply" })];
    const fv = shadowSplitOf({ rows: fr, nowMs: NOW, replyScored: true, turnOf: (r) => fp[fr.indexOf(r)] ?? null });
    ok("本番との違いの向き: 影の off が AIX で本番は返信 2・返信で本番は AIX 1・種類違い 1・印の無い行は数えない", fv.total.fidelity.known === 4 && fv.total.fidelity.offAixProdReply === 2 && fv.total.fidelity.offReplyProdAix === 1 && fv.total.fidelity.kindDiff === 1 && fv.errors.length === 0, fv.total.fidelity);
    ok("本番との違いの行が1枚に出る", /影の off と本番の一手（ブレインまで回った行で本番の判断が分かる 4）: 同じ 0（0%）・影の off が AIX で本番は返信 2・影の off が返信で本番は AIX 1/.test(shadowSplitLines(fv).join("\n")));
    const bad4 = { total: { ...fv.total, fidelity: { ...fv.total.fidelity, known: fv.total.fidelity.known + 1 } }, groups: fv.groups };
    ok("自己点検: 本番との同じの和の外れを止める", checkShadowSplit(bad4).some((e) => /本番との同じの和/.test(e)));
  }
  // 番を読まない見え方（turnOf なし）では未採点は待ち・実際の一手なしは分けない
  const bare = shadowSplitOf({ rows, nowMs: NOW, replyScored: true });
  ok("番を読まない見え方: 未採点は待ち（作り直さない）", bare.total.reasons.waiting >= 4 && bare.total.reasons.unscored_reply === 0 && bare.errors.length === 0, bare.total.reasons);
  const bareOld = shadowSplitOf({ rows: [run({ created_at: ago(100) })], nowMs: NOW, replyScored: true });
  ok("番を読まない見え方: 3日を過ぎた未採点も待ち（番を読まずに unknown にしない）", bareOld.total.reasons.waiting === 1 && bareOld.total.reasons.no_staff === 0, bareOld.total.reasons);
}

// ── 構造の点検（本番の採点と台本の読み） ──
{
  const srv = readFileSync(join(ROOT, "app/lib/brain-shadow-score-server.ts"), "utf8");
  ok("採点: 1行の決まりは shadowScoreOf（3日・符号・当たりを直に書かない）", /shadowScoreOf\(r, turn \?/.test(srv) && !/3 \* 86_400_000/.test(srv) && !/outcomeOf\(/.test(srv));
  ok("採点: off の列は前と同じ（on_action がある行だけ）", /: q0\.not\("on_action", "is", null\)\)/.test(srv));
  ok("採点: on の列は on_reply_mode でも入れて error の行は入れない", /replyOn \? q0\.is\("error", null\)\.or\("on_action\.not\.is\.null,on_reply_mode\.not\.is\.null"\)/.test(srv));
  ok("採点: スイッチは入れ物の中で読む（表の all が効く）", /runWithSwitchStage\(await loadSwitchStageCtx\(null\), \(\) => shadowScoreReplyOn\(\)\)/.test(srv) && /stagedOn\("SHADOW_SCORE_REPLY_ON", process\.env, STAGE_OFF\)/.test(srv));
  const reg = STAGED_SWITCHES.find((s) => s.name === "SHADOW_SCORE_REPLY_ON");
  ok("名簿: SHADOW_SCORE_REPLY_ON は既定 off", !!reg && reg.defaultStage.kind === "off");
  const aud = readFileSync(join(ROOT, "scripts/audit-shadow-split.ts"), "utf8");
  const cols = [...aud.matchAll(/export const (TURN|RUN|PRESS)_COLS = "([^"]+)"/g)].map((m) => m[2]).join(",");
  ok("台本: 読む欄の名簿が3つ", [...aud.matchAll(/export const (TURN|RUN|PRESS)_COLS = /g)].length === 3);
  ok("台本: 文の欄を読まない（staff_texts は最初の通の時刻だけ・下書きの本文・判定の中身・物件名・送った文は読まない）",
    !/(^|[ ,])(staff_texts|draft_first|draft_last|verdict_detail|text|property_names|generated_text|suggested_next_steps)([ ,]|$)/.test(cols) && /t0:staff_texts->0->>at/.test(cols), cols);
  ok("台本: select は名簿の欄だけ（その場で書いた欄が無い）", [...aud.matchAll(/\.select\(([^)]*)\)/g)].every((m) => /^(TURN|RUN|PRESS)_COLS$/.test(m[1].trim())));
  ok("台本: 読みは頁読み（order id と range・fetchAllRowsResult）", (aud.match(/fetchAllRowsResult</g) ?? []).length === 3 && (aud.match(/\.order\("id"\)\.range\(f, t\)/g) ?? []).length === 3);
  ok("台本: 昼は読まない（--force-day は統括役の OK）", /if \(h >= 8 && h < 22 && !has\("force-day"\)\)/.test(aud));
  ok("台本: DB に書かない", !/\.(update|insert|upsert|delete)\(/.test(aud));
  ok("台本: 採点の結びは採点と同じ（brain_analyzed_msg_ts か customer_last_at）", /P\(t\.brain_analyzed_msg_ts\) === ts \|\| P\(t\.customer_last_at\) === ts/.test(aud) && /eq\.\$\{r\.analyzed_msg_ts\},customer_last_at\.eq\.\$\{r\.analyzed_msg_ts\}/.test(srv));
  ok("台本: 申込以降は採点と同じ読み（loadPostApplyTimelines＋shadowTurnPostApply）", /loadPostApplyTimelines\(sb, convs\)/.test(aud) && /shadowTurnPostApply\(/.test(aud) && /loadPostApplyTimelines\(supabase,/.test(srv));
}

// 作り物の結果の形（型の名前）
const _o: ShadowOutcome = "same"; void _o;
console.log(`brain-shadow-split: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
