// npx tsx app/lib/__tests__/conductor-decision.test.ts
// 2026-12-25 作業員W2（統括役の決め 12/25 (a)・統括の判断書 v1・記録だけ）: 7つの欄・候補の並び・ブレインの手を必ず入れる・手元の材料・本文を残さない・
//   スイッチ・短い形（digest.cdv）・毎朝の1行・brain-core の呼び出し1行の置き場・移した合図の関数が全部の記録の表と同じ物か。文はどれも作った言い方（本番の文ではない）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { conductorDecisionOf, recordConductorDecision, conductorDecisionDigest, conductorDecisionMorningLine, brainMoveOf, HAND_FIELDS, HAND_METRIC_CANDS, HAND_METRIC_PICK } from "../conductor-decision";
import { customerSignalsOf as csNew, applyIntentOf as aiNew, holdIntentOf, turnSceneOf as tsNew, SIGNALS as SIG_NEW } from "../turn-situation";
import { customerSignalsOf as csOld, applyIntentOf as aiOld, turnSceneOf as tsOld, SIGNALS as SIG_OLD, monthsAheadOf } from "../../../scripts/lib/full-record-turns";
import { brainDecisionDigestExtra } from "../brain-decision-ledger";
import { BRAIN_FIELD_ROUTE } from "../compose-sentence-plan";
import { YUMA_CONVERSATION_ID } from "../test-conversations";

let pass = 0, fail = 0;
function t(name: string, fn: () => void) { try { fn(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}: ${e instanceof Error ? e.message.slice(0, 300) : String(e)}`); } }
const ON = { CONDUCTOR_DECISION_RECORD: "on" };
const OFF = { CONDUCTOR_DECISION_RECORD: "off" };
const AT = Date.parse("2026-12-25T03:00:00Z");

const aixMeta = () => ({
  action: "property_check_result", reply_mode: "aix", source: "brain", decision_source: "llm",
  aix_desk: { mode: "on", brain: "property_check_result", cands: ["property_check_result", "estimate_sheet"], pick: "property_check_result", also: [], sb: null, why: "x", changed: false },
  apply_route: { node: "check", branch: null, next: "確かめた結果を送る", next_aix: ["property_check_result"], substate: null },
  conductor_focus: { focus: "promise_keep", why: null },
  priorities: [{ rank: 1, kind: "asked", item: "x", quote: "x", handling: "confirm", aix: "property_check_result", reason: "x" }],
  priority_step: { n: 1, asked: 1, convey: 0, h: {}, dropped: 0, asks: 1, toConfirm: 1, mismatch: 0, noItem: false },
  action_ledger: { summary: "x", facts: { propertiesSentCount: 3, estimateSent: false, pickupPromisedUnfulfilled: false, lastStaffEntry: null, confirmationPromisedUnfulfilled: true } },
  pickup_ready: true, conductor_brief: { main: {} }, feeling_conductor: { next: { dest: null, aix: "viewing_invite", what: "x" } }, two_message_plan: null,
  material_marks: { topic_state_checked: 1 },
});

console.log("■ 7つの欄");
t("AIX の番: 3つの出所（ブレイン・AIX の統括・地図）が合う手が1番・順位1・地図とも統括とも合う", () => {
  const d = conductorDecisionOf(aixMeta(), { turnText: "確認の結果はどうでしたか", atMs: AT })!;
  assert.equal(d.v, "v1");
  assert.equal(d.cands[0].m, "aix:property_check_result");
  assert.deepEqual(d.cands[0].from, ["brain", "desk", "map", "pri"]);
  assert.equal(d.pick.m, "aix:property_check_result");
  assert.equal(d.pick.rank, 1);
  assert.equal(d.pick.map, true);
  assert.equal(d.pick.desk, true);
  assert.equal(d.pick.src, "llm");
  assert.ok(d.cands.length >= 2 && d.cands.length <= 4, String(d.cands.length));
  assert.ok(d.cands.some((c) => c.m === "aix:viewing_invite" && c.from.includes("feel")));
  assert.equal(d.pred, null);
});
t("① 状況: 駅・分かれ道・細かい状態と、場面・合図は全部の記録の表と同じ関数（turnSceneOf・customerSignalsOf）", () => {
  const text = "来週の土曜に内覧したいです。家族と相談します";
  const d = conductorDecisionOf(aixMeta(), { turnText: text, atMs: AT })!;
  assert.equal(d.at.node, "check");
  assert.equal(d.at.scene, tsOld(text));
  assert.deepEqual(d.at.sig, csOld(text, { atMs: AT, silentH: null }).filter((x) => x !== "その他"));
  assert.ok(d.at.sig.includes("部屋を見たい") && d.at.sig.includes("家族と相談"));
});
t("AIX の統括の選びの「鍵/形」（本番の形 viewing_invite/通常）は「/」の前を鍵に読む", () => {
  const m = aixMeta() as Record<string, unknown>;
  m.action = "viewing_invite";
  m.aix_desk = { mode: "on", brain: "viewing_invite/通常", cands: ["viewing_invite/通常", "meeting_place"], pick: "viewing_invite/通常", also: [], sb: null, why: "x", changed: false };
  const d = conductorDecisionOf(m, { turnText: "", atMs: AT })!;
  assert.equal(d.pick.m, "aix:viewing_invite");
  assert.equal(d.pick.desk, true);
  assert.ok(d.cands.find((c) => c.m === "aix:viewing_invite")!.from.includes("desk"));
  assert.ok(d.cands.some((c) => c.m === "aix:meeting_place" && c.from.includes("desk")));
  assert.equal(d.by.desk, "viewing_invite");
  const e = conductorDecisionOf({ ...m, aix_desk: { pick: "estimate_sheet/single", cands: ["estimate_sheet/single"] } }, { turnText: "", atMs: AT })!;
  assert.equal(e.by.desk, "estimate_sheet");
  assert.equal(e.pick.desk, false);
});
t("③ の続き 出所ごとの勧め by: AIX の統括・地図・気持ちの表・優先（鍵だけ）・欄が無ければ null／空", () => {
  const d = conductorDecisionOf(aixMeta(), { turnText: "", atMs: AT })!;
  assert.deepEqual(d.by, { desk: "property_check_result", map: ["property_check_result"], feel: "viewing_invite", pri: ["property_check_result"] });
  const r = conductorDecisionOf({ action: null, reply_mode: "auto_reply", apply_route: { node: "hearing", next_aix: [] } }, { turnText: "", atMs: AT })!;
  assert.deepEqual(r.by, { desk: null, map: [], feel: null, pri: [] });
  const n = conductorDecisionOf({ action: null, reply_mode: "auto_reply" }, { turnText: "", atMs: AT })!;
  assert.equal(n.by.map, null);
});
t("文が無い番: 場面 null・合図は空（その他は残さない）", () => {
  const d = conductorDecisionOf(aixMeta(), { turnText: "", atMs: AT })!;
  assert.equal(d.at.scene, null);
  assert.deepEqual(d.at.sig, []);
});
t("② 重点と優先: 重点の種類と優先の型（依頼／伝える×扱い×AIX）だけ・数", () => {
  const d = conductorDecisionOf(aixMeta(), { turnText: "x", atMs: AT })!;
  assert.equal(d.focus.f, "promise_keep");
  assert.deepEqual(d.focus.pri, ["asked:confirm:property_check_result"]);
  assert.equal(d.focus.n, 1);
  assert.equal(d.focus.toConfirm, 1);
});
t("返信の番で地図の次が AIX: 選んだ手は reply・地図と合わない（false）・地図の手は候補に残る", () => {
  const m = { ...aixMeta(), reply_mode: "auto_reply", action: "", aix_desk: undefined, priorities: [], feeling_conductor: undefined };
  const d = conductorDecisionOf(m, { turnText: "x", atMs: AT })!;
  assert.equal(d.pick.m, "reply");
  assert.equal(d.pick.map, false);
  assert.equal(d.pick.desk, null);
  assert.deepEqual(d.cands.map((c) => c.m), ["reply", "aix:property_check_result"]);
});
t("地図の次に AIX が無い駅は地図の手＝reply（返信の番と合う）", () => {
  const m = { ...aixMeta(), reply_mode: "auto_reply", action: "", aix_desk: undefined, priorities: [], feeling_conductor: undefined, apply_route: { node: "hearing", branch: null, next: "条件を聞く", next_aix: [] } };
  const d = conductorDecisionOf(m, { turnText: "x", atMs: AT })!;
  assert.equal(d.pick.map, true);
  assert.deepEqual(d.cands[0], { m: "reply", from: ["brain", "map"] });
});
t("地図の記録が無い番: 地図と合うかは null（測れない）", () => {
  const m = { ...aixMeta(), apply_route: undefined };
  const d = conductorDecisionOf(m, { turnText: "x", atMs: AT })!;
  assert.equal(d.pick.map, null);
  assert.equal(d.at.node, null);
});
t("③ 候補の並び: 出所の数が多い順（同じ数は出所の重み順）", () => {
  const m = { ...aixMeta(), action: "meeting_place", aix_desk: { pick: "estimate_sheet", cands: ["estimate_sheet", "viewing_invite", "property_send"] }, alt_actions: ["viewing_invite", "property_send"],
    apply_route: { node: "x", branch: null, next_aix: ["estimate_sheet", "viewing_invite", "property_send"] }, priorities: [{ kind: "asked", handling: "now", aix: "estimate_sheet" }] };
  const d = conductorDecisionOf(m, { turnText: "x", atMs: AT })!;
  assert.deepEqual(d.cands.map((c) => c.m), ["aix:viewing_invite", "aix:estimate_sheet", "aix:property_send", "aix:meeting_place"]);
  assert.deepEqual(d.cands[0].from, ["desk", "map", "feel", "alt"]);
  assert.equal(d.pick.rank, 4);
  assert.equal(d.pick.desk, false);
  assert.equal(d.pick.map, false);
});
t("③ 候補は4つまで・ブレインの手は出所が1つでも必ず入れる（5つ目から4つ目に入れ替える）", () => {
  const m = { ...aixMeta(), action: "meeting_place", feeling_conductor: undefined, alt_actions: [],
    aix_desk: { pick: "estimate_sheet", cands: ["estimate_sheet", "viewing_invite", "property_send", "invite_apply"] },
    apply_route: { node: "x", branch: null, next_aix: ["estimate_sheet", "viewing_invite", "property_send"] }, priorities: [{ kind: "asked", handling: "now", aix: "invite_apply" }] };
  const d = conductorDecisionOf(m, { turnText: "x", atMs: AT })!;
  assert.equal(d.cands.length, 4);
  assert.deepEqual(d.cands.map((c) => c.m), ["aix:estimate_sheet", "aix:viewing_invite", "aix:property_send", "aix:meeting_place"]);
  assert.equal(d.pick.rank, 4);
});
t("⑥ 渡した物: あった欄の名前だけ（中身は残さない）", () => {
  const d = conductorDecisionOf(aixMeta(), { turnText: "x", atMs: AT })!;
  assert.deepEqual(d.hand, ["aix_desk", "conductor_brief", "feeling_conductor"]);
  assert.ok(d.hand.every((h) => (HAND_FIELDS as readonly string[]).includes(h)));
});
t("⑦ 手元の材料: 物件が揃った・送った物件の数・開いている約束・確かめの結果の見え方", () => {
  const d = conductorDecisionOf(aixMeta(), { turnText: "x", atMs: AT })!;
  assert.equal(d.mat.ready, true);
  assert.equal(d.mat.sent, 3);
  assert.deepEqual(d.mat.open, ["check"]);
  assert.equal(d.mat.res, "open");
  const r = conductorDecisionOf({ ...aixMeta(), material_marks: { result_now_ready: 40 } }, { turnText: "x", atMs: AT })!;
  assert.equal(r.mat.res, "ready");
  const l = conductorDecisionOf({ ...aixMeta(), material_marks: { check_result_state: 30 } }, { turnText: "x", atMs: AT })!;
  assert.equal(l.mat.res, "line");
  const none = conductorDecisionOf({ ...aixMeta(), action_ledger: null, pending_check: undefined }, { turnText: "x", atMs: AT })!;
  assert.deepEqual(none.mat.open, []);
  assert.equal(none.mat.res, null);
  const pp = conductorDecisionOf({ ...aixMeta(), action_ledger: null, pending_pickup: true }, { turnText: "x", atMs: AT })!;
  assert.deepEqual(pp.mat.open, ["pickup"]);
});
t("⑦ 見積を頼まれた: 頼む形は当てる・お礼は当てない・優先に依頼×見積書があれば当てる", () => {
  const base = { ...aixMeta(), priorities: [] };
  assert.equal(conductorDecisionOf(base, { turnText: "この物件の見積もりをお願いできますか", atMs: AT })!.mat.est_ask, true);
  assert.equal(conductorDecisionOf(base, { turnText: "初期費用いくらになりますか", atMs: AT })!.mat.est_ask, true);
  assert.equal(conductorDecisionOf(base, { turnText: "見積ありがとうございます", atMs: AT })!.mat.est_ask, false);
  assert.equal(conductorDecisionOf({ ...base, priorities: [{ kind: "asked", handling: "now", aix: "estimate_sheet" }] }, { turnText: "x", atMs: AT })!.mat.est_ask, true);
});
t("⑦ 押さえたい: 部屋を押さえる頼みは当てる・費用を抑えたいは当てない", () => {
  assert.equal(conductorDecisionOf(aixMeta(), { turnText: "この部屋押さえてもらえますか", atMs: AT })!.mat.hold, true);
  assert.equal(conductorDecisionOf(aixMeta(), { turnText: "初期費用はなるべく抑えたいです", atMs: AT })!.mat.hold, false);
});
t("本文を残さない（お客様の文の切れ端が1枚の中に無い）", () => {
  const text = "この部屋押さえてもらえますか。内覧したいです";
  const j = JSON.stringify(conductorDecisionOf(aixMeta(), { turnText: text, atMs: AT }));
  for (const frag of ["押さえて", "内覧したい", "この部屋"]) assert.ok(!j.includes(frag), frag);
});
t("壊れた欄でも投げない（無い物として読む）・meta が無ければ null", () => {
  assert.equal(conductorDecisionOf(null), null);
  const d = conductorDecisionOf({ action: 5, reply_mode: "aix", aix_desk: "x", apply_route: [1], priorities: "x", alt_actions: { a: 1 }, material_marks: null, action_ledger: { facts: 1 } } as never, { turnText: null })!;
  assert.equal(d.pick.m, "reply");
  assert.deepEqual(d.cands.map((c) => c.m), ["reply"]);
});
t("YUMA の番は試しの印（test）・ほかは付けない", () => {
  assert.equal(conductorDecisionOf(aixMeta(), { conversationId: YUMA_CONVERSATION_ID })!.test, true);
  assert.equal(conductorDecisionOf(aixMeta(), { conversationId: "conv-x" })!.test, undefined);
});
t("ブレインの手: AIX と決めた番だけ aix:<鍵>", () => {
  assert.equal(brainMoveOf({ reply_mode: "aix", action: "estimate_sheet" }), "aix:estimate_sheet");
  assert.equal(brainMoveOf({ reply_mode: "aix", action: "" }), "reply");
  assert.equal(brainMoveOf({ reply_mode: "auto_reply", action: "estimate_sheet" }), "reply");
});

console.log("■ スイッチ・短い形・毎朝の1行");
t("off は何も足さない・on は足す・meta が無ければ false", () => {
  const a = aixMeta() as Record<string, unknown>;
  assert.equal(recordConductorDecision(a, { turnText: "x", atMs: AT }, OFF), false);
  assert.equal("conductor_decision" in a, false);
  assert.equal(recordConductorDecision(a, { turnText: "x", atMs: AT }, ON), true);
  assert.equal((a.conductor_decision as { v: string }).v, "v1");
  assert.equal(recordConductorDecision(null, {}, ON), false);
});
t("既定（env なし・空）は足す（記録だけ・既定 all）", () => {
  const a = aixMeta() as Record<string, unknown>;
  assert.equal(recordConductorDecision(a, { turnText: "x", atMs: AT }, {}), true);
});
t("短い形 cdv: 選んだ手・順位・候補・地図／統括と合うか・駅・場面・開いている約束（本文なし）", () => {
  const d = conductorDecisionOf(aixMeta(), { turnText: "x", atMs: AT });
  const g = conductorDecisionDigest(d)!;
  assert.equal(g.p, "aix:property_check_result");
  assert.equal(g.r, 1);
  assert.equal(g.mp, 1);
  assert.equal(g.dk, 1);
  assert.equal(g.n, "check");
  assert.deepEqual(g.o, ["check"]);
  assert.deepEqual(g.sg, { d: "property_check_result", m: "property_check_result", f: "viewing_invite", p: "property_check_result" });
  const r = conductorDecisionDigest(conductorDecisionOf({ action: null, reply_mode: "auto_reply", apply_route: { node: "hearing", next_aix: [] } }, { turnText: "", atMs: AT }))!;
  assert.deepEqual(r.sg, { m: "" });
  const n = conductorDecisionDigest(conductorDecisionOf({ action: null, reply_mode: "auto_reply" }, { turnText: "", atMs: AT }))!;
  assert.equal("sg" in n, false);
  assert.equal(conductorDecisionDigest({ v: "v0" }), null);
  assert.equal(conductorDecisionDigest(null), null);
});
t("判断の記録の digest に cdv が入る（brainDecisionDigestExtra）", () => {
  const a = aixMeta() as Record<string, unknown>;
  recordConductorDecision(a, { turnText: "x", atMs: AT }, ON);
  const out = brainDecisionDigestExtra(a, {}) as Record<string, unknown>;
  assert.equal((out.cdv as { p: string }).p, "aix:property_check_result");
  const none = brainDecisionDigestExtra(aixMeta() as Record<string, unknown>, {}) as Record<string, unknown>;
  assert.equal("cdv" in none, false);
});
t("毎朝の1行: 記録の数・地図／統括と合う割合・物差し（前の日と遅れ／別の道／先・読み違い）。試しの番は数えない", () => {
  const rows = [{ cdv: { v: "v1", mp: 1, dk: 1 } }, { cdv: { v: "v1", mp: 0, dk: null } }, { cdv: { v: "v1", mp: 1, dk: 0, t: 1 } }, {}];
  const yard = [
    { day: "2026-12-25", metric: "route:station_misread_move", value: "35.4", n: 127 }, { day: "2026-12-24", metric: "route:station_misread_move", value: "40.9", n: 127 },
    { day: "2026-12-25", metric: "route:station_misread_move:behind", value: "14.2", n: 127 }, { day: "2026-12-25", metric: "route:station_misread_move:other_path", value: "15", n: 127 },
    { day: "2026-12-25", metric: "route:station_misread_move:ahead", value: "6.3", n: 127 }, { day: "2026-12-25", metric: "route:station_misread", value: "6.1", n: 33 },
  ];
  const line = conductorDecisionMorningLine(rows, 4, yard);
  assert.ok(line.includes("記録 2/4 番"), line);
  assert.ok(line.includes("地図の次の手と合う 50%（2）"), line);
  assert.ok(line.includes("AIX の統括の選びと合う 100%（1）"), line);
  assert.ok(line.includes("35.4%（n127・前の日 40.9%・遅れ 14.2%・別の道 15%・先 6.3%）"), line);
  assert.ok(line.includes("今どこの読み違い 6.1%（n33）"), line);
  assert.ok(conductorDecisionMorningLine([], 0, []).includes("記録 0/0 番"));
});
t("毎朝の1行 ③ 手の一致: 一番新しい日の竹内さん・全体（scope で分ける）・候補にあったのに選ばない・まだ無い日は「まだ」", () => {
  const yard = [
    { day: "2026-12-25", metric: HAND_METRIC_CANDS, scope: "takeuchi", value: "100", n: 2 }, { day: "2026-12-25", metric: HAND_METRIC_PICK, scope: "takeuchi", value: "50", n: 2 },
    { day: "2026-12-25", metric: HAND_METRIC_CANDS, scope: "all", value: "66.7", n: 30 }, { day: "2026-12-25", metric: HAND_METRIC_PICK, scope: "all", value: "40", n: 30 },
    { day: "2026-12-24", metric: HAND_METRIC_CANDS, scope: "all", value: "10", n: 5 },
    { day: "2026-12-25", metric: "route:station_misread_move", value: "35.4", n: 127 },
  ];
  const line = conductorDecisionMorningLine([], 0, yard);
  assert.ok(line.includes("手の一致（スタッフの最初の一手・2026-12-25）: 竹内さん 候補に入る 100%・選んだ手と合う 50%（n2）／全体 66.7%・40%（n30・候補にあったのに選ばない 26.7%）"), line);
  assert.ok(line.includes("重点と予測は v1 では測れない"), line);
  assert.ok(line.includes("不一致 35.4%（n127"), "物差しの数は scope の無い行のまま");
  assert.ok(conductorDecisionMorningLine([], 0, []).includes("手の一致: まだ"));
  assert.equal(HAND_METRIC_CANDS, "conductor_decision:hand_cands");
  assert.equal(HAND_METRIC_PICK, "conductor_decision:hand_pick");
});

console.log("■ 置き場と受け口");
t("brain-core: 呼び出しは書く所の1行（metaToWrite の後・書き込みの関所の前・if／try の塊なし）", () => {
  const src = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8").split(/\r?\n/);
  const i = src.findIndex((l) => l.includes("recordConductorDecision(metaToWrite"));
  assert.ok(i > 0, "呼び出しが無い");
  assert.equal(src.filter((l) => l.includes("recordConductorDecision(")).length, 1);
  const def = src.findIndex((l) => l.includes("const metaToWrite: NonNullable<SuggestedAixMeta>"));
  const blk = src.findIndex((l) => l.includes("await brainWriteBlock(conversationId, metaToWrite.analyzed_msg_ts"));
  assert.ok(def >= 0 && def < i && i < blk, `${def} ${i} ${blk}`);
  assert.ok(/^\s*recordConductorDecision\(/.test(src[i]) && !/\bif\s*\(|\btry\b/.test(src[i].split("//")[0]));
});
t("書き手の受け口: conductor_decision は文に関係しない欄（none）", () => {
  assert.equal(BRAIN_FIELD_ROUTE.conductor_decision, "none");
});
t("合図・場面の関数は全部の記録の表と同じ物（移しただけ）", () => {
  assert.equal(csNew, csOld);
  assert.equal(aiNew, aiOld);
  assert.equal(tsNew, tsOld);
  assert.equal(SIG_NEW, SIG_OLD);
  assert.equal(typeof monthsAheadOf, "function");
});
t("押さえたい（holdIntentOf）は申込の意思（applyIntentOf）の中だけ", () => {
  for (const x of ["この部屋押さえてもらえますか", "仮押さえできますか", "費用を抑えたい", "申込したいです", "キープしてもらえますか", "日程を決めたいです", ""]) {
    if (holdIntentOf(x)) assert.equal(aiNew(x), true, x);
  }
  assert.equal(holdIntentOf("申込したいです"), false);
  assert.equal(holdIntentOf("仮押さえできますか"), true);
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
