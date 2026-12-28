// scripts/lib/__tests__/map-followup.test.ts — 地図の木の追客の枝（#2002 (a)・scripts/lib/map-followup.ts と scripts/map-followup-build.ts）の試験
//   （作り物の番だけ・お客様の文は入れない・DB/LLM なし）。構造を見る: 鍵の形（W1 の mapTreeKeysOf・2〜4段目・1段目は本線の根）・枝の名（W1 の
//   MAP_TREE_FOLLOWUP_SCENE を名前で読む）・黙った段の線・入れない番の数・結末の順と同じ日の節目・申込の時刻・次の駅・返事の窓・読む節（枝の中だけで戻す）・
//   厚さ（番と会話）・json の頭と W1 の読み手（mapTreeFollowupOf・mapTreeNodeOk）・会話 id が出ない・書く門（夜だけ・同じ晩の記録だけ）・晩の鎖の位置は exam-night-jobs.test
// 実行: npx tsx scripts/lib/__tests__/map-followup.test.ts（リポジトリの根から）
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  buildFollowupBranch, followupAppliedAtOf, followupJsonOf, followupLinesOf, followupMilestonesOf, followupOrphansOf, followupQualityRow, followupReplyOf,
  followupRootsOf, followupRowsOf, followupStageOf, followupStepOf, followupStepsOf,
  FOLLOWUP_JSON, FOLLOWUP_METRIC, FOLLOWUP_REPLY_H, FOLLOWUP_REPLY_NO, FOLLOWUP_REPLY_YES, FOLLOWUP_STEPS,
  type FollowupTurn,
} from "../map-followup";
import {
  mapSceneOf, mapTreeActOf, mapTreeBranchOf, mapTreeKeysOf, mapTreeThick, MAP_SCENE_NONE, MAP_TREE_BOTH, MAP_TREE_FOLLOWUP_SCENE, MAP_TREE_NO_SCENE, MAP_TREE_REPLY_OPEN,
  MAP_TREE_V,
  type MapTreeNode,
} from "../../../app/lib/map-tree-key";
import { mapTreeNodeOk } from "../../../app/lib/map-tree-read";
import { mapTreeFollowupOf, mapTreeNodeRecordsOf, mapTreeRowKeysOf, MAP_TREE_FOLLOWUP_MAX_AGE_HOURS } from "../map-tree";
import { ROUTE_NODES } from "../../../app/lib/apply-route-map";
import { REPLY_SCENE_JA } from "../../../app/lib/reply-scene";
import { QUIET_SIGNAL_H } from "../../../app/lib/turn-situation";
import { STALL_MS } from "../turn-backdata";
import { NIGHT_JOBS } from "../quality-chain-health";
import { llmReachOf, LLM_REACH_SAFE } from "../llm-reach";
import type { Milestones } from "../turn-outcomes";
import { followupWriteGateOf } from "../../map-followup-build";

let pass = 0, fail = 0;
const t = (name: string, f: () => void) => { try { f(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}: ${(e as Error).message}`); } };
const H = 3_600_000, D = 86_400_000;
const T0 = Date.parse("2026-11-01T03:00:00.000Z"); // JST 11/01 12:00
const iso = (ms: number) => new Date(ms).toISOString();
const SNAP = T0 + 40 * D; // 窓は全部閉じている
let seq = 0;
const ft = (o: Partial<FollowupTurn> = {}): FollowupTurn => {
  seq++;
  return {
    conv: "cv000001", n: seq, at: iso(T0 + seq * 60_000), joined: "followup", scope: "in", writerSrc: "device", station: "proposing", branch: null,
    act: "aix:property_recommendation", moves: { sent_line: 0, pressed_aix: 1, edited_draft: 0 }, quietH: 100, nextCustH: null, next: null, ...o,
  };
};
const NO_MS = new Map<string, Milestones>();
const build = (turns: FollowupTurn[], ms: Map<string, Milestones> = NO_MS, snap = SNAP) => buildFollowupBranch(turns, { milestones: ms, snapshotMs: snap, mapVersion: "mtest", mapFp: "ftest" });
const nodeOf = (b: ReturnType<typeof build>, key: string): MapTreeNode | undefined => b.nodes.find((x) => x.key === key);
const K2 = `proposing:${MAP_TREE_FOLLOWUP_SCENE}`;
const K3 = (step: string) => `${K2} > ${step}`;
const K4 = (step: string, act: string) => `${K3(step)} > ${act}`;
const SRC_LIB = readFileSync(join(__dirname, "..", "map-followup.ts"), "utf8").replace(/\r\n/g, "\n");
const SRC_BUILD = readFileSync(join(__dirname, "..", "..", "map-followup-build.ts"), "utf8").replace(/\r\n/g, "\n");

// ─── 枝の名と鍵の形（W1 と合わせた形） ───────────────────────────
t("枝の名は W1 の MAP_TREE_FOLLOWUP_SCENE を名前で読む（自分で同じ字を書かない）・返信の場面の名とも場面なしともぶつからない", () => {
  assert.equal(MAP_TREE_FOLLOWUP_SCENE, "（黙った時）");
  assert.ok(!/["'`]（黙った時）["'`]/.test(SRC_LIB), "台本の中に同じ字の文字列を書かない");
  assert.ok(/MAP_TREE_FOLLOWUP_SCENE/.test(SRC_LIB));
  assert.ok(!Object.keys(REPLY_SCENE_JA).includes(MAP_TREE_FOLLOWUP_SCENE) && !Object.values(REPLY_SCENE_JA).includes(MAP_TREE_FOLLOWUP_SCENE));
  assert.ok((MAP_TREE_FOLLOWUP_SCENE as string) !== MAP_TREE_NO_SCENE && (MAP_TREE_FOLLOWUP_SCENE as string) !== MAP_SCENE_NONE);
  assert.equal(mapSceneOf(MAP_TREE_FOLLOWUP_SCENE), MAP_TREE_FOLLOWUP_SCENE, "場面として読める（other や空にならない）");
});
t("黙った段の線（お客様の最後の通から・3日・7日・14日・30日で切る）と読めない値", () => {
  const cases: Array<[unknown, string | null]> = [
    [0, "黙って3日まで"], [71.9, "黙って3日まで"], [72, "黙って3〜7日"], [167.9, "黙って3〜7日"], [168, "黙って7〜14日"], [335.9, "黙って7〜14日"],
    [336, "黙って14〜30日"], [719.9, "黙って14〜30日"], [720, "黙って30日超"], [50_000, "黙って30日超"],
    [-0.1, null], [null, null], [undefined, null], [Number.NaN, null], ["72", null], [Infinity, null],
  ];
  for (const [h, want] of cases) assert.equal(followupStepOf(h), want, String(h));
  assert.deepEqual(FOLLOWUP_STEPS.map(([n]) => n), ["黙って3日まで", "黙って3〜7日", "黙って7〜14日", "黙って14〜30日", "黙って30日超"]);
  assert.ok(/followupStepOf\(t\.quietH\)/.test(SRC_LIB) && !/followupStepOf\(t\.silentH\)/.test(SRC_LIB), "段は quietH（お客様が黙っている長さ）で切る");
});
t("鍵: 2〜4段目だけ・字は W1 の mapTreeKeysOf と同じ・2段目の親は本線の駅の根・1段目は作らない・全部の節が追客の枝", () => {
  const b = build([ft({ quietH: 100 })]);
  const keys = mapTreeKeysOf({ station: "proposing", scene: MAP_TREE_FOLLOWUP_SCENE, ck: "黙って3〜7日", act: "aix:property_recommendation", actOwn: true }, ROUTE_NODES)!;
  assert.deepEqual(b.nodes.map((x) => x.key), keys.slice(1));
  assert.deepEqual(keys.slice(1), [K2, K3("黙って3〜7日"), K4("黙って3〜7日", "aix:property_recommendation")]);
  assert.deepEqual(b.nodes.map((x) => [x.depth, x.parent]), [[2, "proposing"], [3, K2], [4, K3("黙って3〜7日")]]);
  assert.ok(b.nodes.every((x) => x.depth >= 2 && x.scene === MAP_TREE_FOLLOWUP_SCENE && x.origin === "takeuchi" && x.station === "proposing" && mapTreeBranchOf(x) === "followup"));
  assert.deepEqual(b.nodes.map((x) => [x.ck, x.act]), [[null, null], ["黙って3〜7日", null], ["黙って3〜7日", "aix:property_recommendation"]]);
});

// ─── 入れない番と数（分母は追客の番） ───────────────────────────
t("入れない番を数えて外す: 追客でない・当てはまらない・書き手が確かでない・時刻・駅なし・地図に無い駅・黙った長さなし", () => {
  const turns: FollowupTurn[] = [
    ft({ joined: "first" }), ft({ joined: "after_other" }),
    ft({ scope: "post_apply" }), ft({ scope: "timed_greeting" }),
    ft({ writerSrc: "style" }), ft({ writerSrc: null }), ft({ writerSrc: "group_speaker" }),
    ft({ at: "not-a-date" }), ft({ station: null }), ft({ station: "nowhere_station" }), ft({ quietH: null }), ft({ quietH: -1 }),
    ft({ writerSrc: "manual" }), ft(),
  ];
  const { rows, fill } = followupRowsOf(turns, { milestones: NO_MS, snapshotMs: SNAP });
  assert.deepEqual(fill, { turns: 14, followup: 12, outScope: 2, writerNotSure: 2, badAt: 1, noStation: 1, unknownStation: 1, noQuiet: 2, placed: 3, noAct: 0, actNoise: 2, noMilestones: 3, both: 0 });
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.map((r) => r.actOwn), [false, false, true], "group_speaker と manual は書き手が確か（表の門 SURE_WRITER_SOURCES と同じ）だが端末の札でない＝札の揺れ（style_writer）で4段目に入れない");
});
t("一手: 札の揺れ（aix:unknown・押した記録の無い AIX）は4段目に入れず 2〜3段目は数える・一手なしも数える", () => {
  const b = build([ft({ act: "aix:unknown", moves: { sent_line: 0, pressed_aix: 0, edited_draft: 0 } }), ft({ act: "aix:property_send", moves: { sent_line: 0, pressed_aix: 0, edited_draft: 0 } }), ft({ act: null })]);
  assert.equal(b.fill.actNoise, 2);
  assert.equal(b.fill.noAct, 1);
  assert.equal(b.nodes.filter((x) => x.depth === 4).length, 0);
  assert.equal(nodeOf(b, K3("黙って3〜7日"))?.n, 3);
});
t("4段目の札: 返信＋AIX（手の文か直した下書きと押した AIX＝actKindOf の both）は W1 の mapTreeActOf で both:<種類>・本線の木の鍵（mapTreeRowKeysOf）と同じ字・押しただけ／一手が返信の番はそのまま", () => {
  const step = "黙って3〜7日", BOTH_REC = `${MAP_TREE_BOTH}property_recommendation`;
  const turns = [
    ft({ moves: { sent_line: 1, pressed_aix: 1, edited_draft: 0 } }),
    ft({ moves: { sent_line: 0, pressed_aix: 1, edited_draft: 1 } }),
    ft({ moves: { sent_line: 0, pressed_aix: 1, edited_draft: 0 } }),
    ft({ act: "reply:answer", moves: { sent_line: 1, pressed_aix: 1, edited_draft: 0 } }),
  ];
  const { rows, fill } = followupRowsOf(turns, { milestones: NO_MS, snapshotMs: SNAP });
  assert.deepEqual(rows.map((r) => r.act), [BOTH_REC, BOTH_REC, "aix:property_recommendation", "reply:answer"]);
  assert.deepEqual(rows.map((r) => r.actOwn), [true, true, true, true], "返信＋AIX は札の揺れでない（4段目に入れる）");
  assert.equal(fill.both, 2);
  const b = build(turns);
  assert.equal(b.fill.both, 2);
  assert.deepEqual(b.nodes.filter((x) => x.depth === 4).map((x) => `${x.key}=${x.n}`).sort(), [`${K4(step, "aix:property_recommendation")}=1`, `${K4(step, BOTH_REC)}=2`, `${K4(step, "reply:answer")}=1`].sort());
  assert.equal(nodeOf(b, K4(step, BOTH_REC))?.act, BOTH_REC);
  assert.equal(nodeOf(b, K3(step))?.n, 4, "3段目は札に依らず全部");
  const w1 = mapTreeRowKeysOf({ station: "proposing", scene: MAP_TREE_FOLLOWUP_SCENE, ck: step, act: "aix:property_recommendation", actOwn: true, actKind: "both" });
  assert.deepEqual(w1?.slice(1), [K2, K3(step), K4(step, BOTH_REC)], "本線の木の鍵の関数（表の act_kind both・記録の一手 aix）と同じ字");
  assert.equal(mapTreeActOf(BOTH_REC, "both"), BOTH_REC, "2度通しても同じ（本線の mapTreeRowKeysOf がもう1度通す）");
  assert.ok(/mapTreeActOf\(/.test(SRC_LIB) && /actKindOf\(t\)/.test(SRC_LIB), "札は W1 の mapTreeActOf と turn-backdata の actKindOf で作る（自分で both: を組まない）");
  assert.ok(!/["'`]both:/.test(SRC_LIB), "台本の中に both: の字を書かない");
});

// ─── 結末・申込の時刻・次の駅 ─────────────────────────────────
t("結末の順（成約 > 申込 > 内覧 > 失注 > 止まり > まだ）・同じ日の節目は next が言う時だけ・止まりは表の STALL_MS と同じ線", () => {
  const at = T0;
  const day = (k: number) => new Date(at + 9 * H + k * D).toISOString().slice(0, 10);
  const x = (o: Partial<FollowupTurn> = {}) => ft({ at: iso(at), ...o });
  assert.equal(followupStageOf(x({ next: { kind: "成約", h: 10 } }), null, SNAP), "won");
  assert.equal(followupStageOf(x(), { won: day(3), applied: day(1), lost: day(2) }, SNAP), "won", "成約が先");
  assert.equal(followupStageOf(x(), { applied: day(1), lost: day(2) }, SNAP), "applied");
  assert.equal(followupStageOf(x({ next: { kind: "申込", h: 5 } }), { applied: day(0) }, SNAP), "applied", "同じ日でも next が申込なら申込");
  assert.equal(followupStageOf(x(), { applied: day(0) }, SNAP), "stalled", "同じ日の節目は時刻が分からない＝数えない（返事なし・7日たった＝止まり）");
  assert.equal(followupStageOf(x(), { applied: day(-1), won: day(-1) }, SNAP), "stalled", "番より前の節目は数えない");
  assert.equal(followupStageOf(x(), { viewing: day(2) }, SNAP), "viewed");
  assert.equal(followupStageOf(x(), { lost: day(5) }, SNAP), "lost");
  assert.equal(followupStageOf(x({ nextCustH: 100 }), null, SNAP), "open", "7日の内に返事");
  assert.equal(followupStageOf(x({ nextCustH: STALL_MS / H + 0.1 }), null, SNAP), "stalled", "7日を超えてから返事");
  assert.equal(followupStageOf(x({ nextCustH: STALL_MS / H }), null, SNAP), "open", "ちょうど7日は止まりでない（表と同じ >）");
  assert.equal(followupStageOf(x(), null, at + STALL_MS - 1), "open", "7日たっていない");
  assert.equal(followupStageOf(x(), null, at + STALL_MS), "stalled");
  assert.equal(followupStageOf(x({ next: { kind: "申込", h: Number.NaN } }), null, SNAP), "stalled", "next の時間が読めない時は next を使わない");
});
t("申込の時刻: next が申込ならその時刻・ほかは節目の申込の日（番の日より後）の終わり・同じ日と前の日と読めない時刻は null", () => {
  const at = T0; // JST 11/01 12:00
  assert.equal(followupAppliedAtOf(ft({ at: iso(at), next: { kind: "申込", h: 30 } }), null), at + 30 * H);
  assert.equal(followupAppliedAtOf(ft({ at: iso(at) }), { applied: "2026-11-03" }), Date.parse("2026-11-04T00:00:00+09:00") - 1);
  assert.equal(followupAppliedAtOf(ft({ at: iso(at) }), { applied: "2026-11-01" }), null);
  assert.equal(followupAppliedAtOf(ft({ at: iso(at) }), { applied: "2026-10-30" }), null);
  assert.equal(followupAppliedAtOf(ft({ at: "x" }), { applied: "2026-11-03" }), null);
  assert.equal(followupAppliedAtOf(ft({ at: iso(at), next: { kind: "内覧", h: 3 } }), { applied: "2026-11-05" }), Date.parse("2026-11-06T00:00:00+09:00") - 1);
});
t("次の駅: 同じ会話の後の番（追客でない番・申込以降の番も）から・申込の日の申込の前の番の駅は数える・前に進んだ・申込まで", () => {
  const c = "cv000010";
  const T = ft({ conv: c, at: iso(T0) });
  const U = ft({ conv: c, at: iso(T0 + 2 * D + H), joined: "first", station: "viewing_arrange" }); // 後の番（本線の番）
  const b1 = build([T, U]);
  const n2 = nodeOf(b1, K2)!;
  assert.deepEqual(n2.next, { viewing_arrange: [1, 0, 1] });
  assert.equal(n2.advanced, 1, "proposing → viewing_arrange は主の道で前");
  // 申込以降の番が後にある＝申込
  const P = ft({ conv: c, at: iso(T0 + 3 * D), joined: "first", scope: "post_apply", station: null });
  const b2 = build([T, P], new Map<string, Milestones>([[c, { applied: "2026-11-04" }]]));
  assert.deepEqual(nodeOf(b2, K2)!.next, { applying: [1, 1, 1] });
  assert.equal(nodeOf(b2, K2)!.reached, 1);
  // 申込の日（11/04）の朝の番の駅は申込より先に数える（日の終わりを申込の時刻にする）
  const M = ft({ conv: c, at: "2026-11-04T01:00:00.000Z", joined: "first", station: "estimate" }); // JST 11/04 10:00
  const b3 = build([T, M], new Map<string, Milestones>([[c, { applied: "2026-11-04" }]]));
  assert.deepEqual(Object.keys(nodeOf(b3, K2)!.next), ["estimate"]);
  // 後の番が無い: 申込なら申込・止まり・失注・まだ
  assert.deepEqual(Object.keys(nodeOf(build([ft({ conv: "cv000011" })], new Map<string, Milestones>([["cv000011", { applied: "2026-11-09" }]])), K2)!.next), ["applying"]);
  const st = nodeOf(build([ft({ conv: "cv000012" })]), K2)!;
  assert.deepEqual([Object.keys(st.next), st.advanced, st.finished, st.reached], [["end:stalled"], 0, 1, 0], "止まりは前に進んでいない・結末は分かる");
  assert.deepEqual(Object.keys(nodeOf(build([ft({ conv: "cv000013" })], new Map<string, Milestones>([["cv000013", { lost: "2026-11-09" }]])), K2)!.next), ["end:lost"]);
  assert.deepEqual(Object.keys(nodeOf(build([ft({ conv: "cv000014", nextCustH: 3 })]), K2)!.next), ["end:open"]);
});

// ─── 返事の窓・節の数 ─────────────────────────────────────
t(`返事: ${FOLLOWUP_REPLY_H}時間（「返事が止まった」の線 QUIET_SIGNAL_H）の内に返した・返さない・窓が開いている`, () => {
  assert.equal(FOLLOWUP_REPLY_H, QUIET_SIGNAL_H);
  const at = iso(T0);
  assert.equal(followupReplyOf({ at, nextCustH: 10 }, SNAP), FOLLOWUP_REPLY_YES);
  assert.equal(followupReplyOf({ at, nextCustH: FOLLOWUP_REPLY_H }, SNAP), FOLLOWUP_REPLY_YES, "ちょうどは内");
  assert.equal(followupReplyOf({ at, nextCustH: FOLLOWUP_REPLY_H + 0.1 }, SNAP), FOLLOWUP_REPLY_NO);
  assert.equal(followupReplyOf({ at, nextCustH: null }, T0 + FOLLOWUP_REPLY_H * H - 1), MAP_TREE_REPLY_OPEN);
  assert.equal(followupReplyOf({ at, nextCustH: null }, T0 + FOLLOWUP_REPLY_H * H), FOLLOWUP_REPLY_NO);
  assert.equal(followupReplyOf({ at: "x", nextCustH: null }, SNAP), MAP_TREE_REPLY_OPEN, "時刻が読めない時は分からない");
});
// 厚い場面: proposing の 3〜7日に 3会話 6番の物件オススメ（2つは申込まで）＋ 1番の待つ返信 ＋ 14〜30日に 1番
const thickSet = (): { turns: FollowupTurn[]; ms: Map<string, Milestones> } => {
  const turns: FollowupTurn[] = [];
  const convs = ["cv000101", "cv000102", "cv000103"];
  convs.forEach((c, i) => {
    for (let k = 0; k < 2; k++) turns.push(ft({ conv: c, at: iso(T0 + (i * 2 + k) * D), quietH: 90 + k, nextCustH: k === 0 ? 20 : null }));
  });
  turns.push(ft({ conv: "cv000104", at: iso(T0 + 8 * D), act: "reply:wait", moves: { sent_line: 1, pressed_aix: 0, edited_draft: 0 }, quietH: 120, nextCustH: 5 }));
  turns.push(ft({ conv: "cv000105", at: iso(T0 + 9 * D), quietH: 400 }));
  const ms = new Map<string, Milestones>([["cv000101", { applied: "2026-11-20" }], ["cv000102", { applied: "2026-11-20" }]]);
  return { turns, ms };
};
t("節の数: 番・会話・申込まで・結末の分かる番・申込30日・次の駅 [番, 申込まで, 会話]・返事は2〜4段目の全部に入り番と同じ数", () => {
  const { turns, ms } = thickSet();
  const b = build(turns, ms);
  const n2 = nodeOf(b, K2)!, n3 = nodeOf(b, K3("黙って3〜7日"))!, n4 = nodeOf(b, K4("黙って3〜7日", "aix:property_recommendation"))!;
  assert.deepEqual([n2.n, n2.convs, n3.n, n3.convs, n4.n, n4.convs], [8, 5, 7, 4, 6, 3]);
  assert.equal(n4.reached, 4, "申込まで行った会話の4番");
  assert.equal(n4.finished, 5, "申込4＋止まり1（返事が20時間で来た番は止まりでない＝まだ）");
  assert.deepEqual(n4.next, { applying: [4, 4, 2], "end:open": [1, 0, 1], "end:stalled": [1, 0, 1] });
  assert.deepEqual([n4.ap30, n4.ap30N], [4, 6]);
  for (const x of b.nodes) assert.equal(Object.values(x.nextReply).reduce((s, v) => s + v, 0), x.n, `${x.key} の返事の数`);
  assert.deepEqual(n4.nextReply, { [FOLLOWUP_REPLY_YES]: 3, [FOLLOWUP_REPLY_NO]: 3 });
  assert.equal(n2.nextReply[FOLLOWUP_REPLY_YES], 4);
  const young = build([ft({ conv: "cv000501", at: iso(T0) })], NO_MS, T0 + 10 * D);
  assert.deepEqual([nodeOf(young, K2)!.ap30, nodeOf(young, K2)!.ap30N], [0, 0], "申込30日の窓が閉じていない番は分母に入れない");
});
t("ゴールへの一手: 2〜3段目は申込まで行った番の本人の一手の一番多い物・4段目は null・札の揺れのある一手は選ばない", () => {
  const { turns, ms } = thickSet();
  // 申込まで行った会話に manual の番（札の揺れ）の別の一手を5つ足しても選ばない（本人の一手 4 より多い）
  for (let k = 0; k < 5; k++) turns.push(ft({ conv: "cv000101", at: iso(T0 + (12 + k) * D), quietH: 95, act: "aix:property_send", writerSrc: "manual" }));
  const b = build(turns, ms);
  assert.equal(nodeOf(b, K2)!.goalAct, "aix:property_recommendation");
  assert.equal(nodeOf(b, K3("黙って3〜7日"))!.goalAct, "aix:property_recommendation");
  assert.ok(b.nodes.filter((x) => x.depth === 4).every((x) => x.goalAct === null));
  assert.equal(nodeOf(b, K3("黙って14〜30日"))!.goalAct, null, "申込まで行った番が無い");
});
t("読む節: 厚い節は自分・薄い4段目は厚い3段目へ・薄い3段目は2段目へ・2段目は薄くても本線の駅の根へ戻さない", () => {
  const { turns, ms } = thickSet();
  const b = build(turns, ms);
  const thick = (k: string) => { const x = nodeOf(b, k)!; return mapTreeThick(x.n, x.convs, b.thinN, b.thinConvs); };
  assert.ok(thick(K2) && thick(K3("黙って3〜7日")) && thick(K4("黙って3〜7日", "aix:property_recommendation")));
  assert.equal(nodeOf(b, K4("黙って3〜7日", "aix:property_recommendation"))!.readKey, K4("黙って3〜7日", "aix:property_recommendation"));
  assert.equal(nodeOf(b, K4("黙って3〜7日", "reply:wait"))!.readKey, K3("黙って3〜7日"));
  assert.equal(nodeOf(b, K3("黙って14〜30日"))!.readKey, K2);
  assert.equal(nodeOf(b, K4("黙って14〜30日", "aix:property_recommendation"))!.readKey, K2, "3段目も薄い＝2段目まで");
  const thin = build([ft({ conv: "cv000201" })]);
  assert.ok(thin.nodes.every((x) => x.readKey === K2), "全部薄い枝は 2段目（駅:（黙った時））を読む");
  assert.ok(b.nodes.concat(thin.nodes).every((x) => x.readKey.includes(MAP_TREE_FOLLOWUP_SCENE)), "読む節はいつも枝の中（本線の駅の根の鍵にならない）");
});
t("厚さは番と会話の両方: 1つの会話の6番は薄い（会話が足りない）・段ごとの埋まりの数", () => {
  const one = build(Array.from({ length: 6 }, (_, k) => ft({ conv: "cv000301", at: iso(T0 + k * D) })));
  const n2 = nodeOf(one, K2)!;
  assert.equal(n2.n, 6);
  assert.equal(mapTreeThick(n2.n, n2.convs, one.thinN, one.thinConvs), false);
  assert.deepEqual(one.depth.map((x) => [x.depth, x.nodes, x.thick, x.thinByConvs, x.backoff]), [[2, 1, 0, 1, 0], [3, 1, 0, 1, 1], [4, 1, 0, 1, 1]], "番が足りても会話が足りない節は上の段へ戻す");
  const { turns, ms } = thickSet();
  const b = build(turns, ms);
  assert.deepEqual(b.depth.map((x) => [x.depth, x.nodes, x.thick, x.turns, x.backoff]), [[2, 1, 1, 8, 0], [3, 2, 1, 8, 1], [4, 3, 1, 8, 2]]);
});
t("段ごとのまとめ: 段の並び・返した（窓の閉じた番）・申込まで・次の駅・本人と確かめた一手", () => {
  const { turns, ms } = thickSet();
  const b = build(turns, ms);
  assert.deepEqual(b.steps.map((s) => [s.step, s.n]), [["黙って3日まで", 0], ["黙って3〜7日", 7], ["黙って7〜14日", 0], ["黙って14〜30日", 1], ["黙って30日超", 0]]);
  const s = b.steps[1];
  assert.deepEqual([s.replied, s.noReply, s.open, s.reached, s.convs], [4, 3, 0, 4, 4]);
  assert.deepEqual(s.next, [["applying", 4], ["end:open", 2], ["end:stalled", 1]]);
  assert.deepEqual(s.acts, [{ act: "aix:property_recommendation", n: 6, replied: 3, closed: 6 }, { act: "reply:wait", n: 1, replied: 1, closed: 1 }]);
  assert.deepEqual(followupStepsOf([]).map((x) => x.n), [0, 0, 0, 0, 0]);
  const open = followupStepsOf(followupRowsOf([ft({ at: iso(T0), quietH: 10 })], { milestones: NO_MS, snapshotMs: T0 + 10 * H }).rows)[0];
  assert.deepEqual([open.open, open.replied, open.noReply, open.acts[0].n, open.acts[0].closed], [1, 0, 0, 1, 0], "窓が開いている番は返したの分母に入れない");
});

// ─── json・W1 の読み手・quality_daily の1行 ─────────────────────────
t("json: 頭は v・built_at・mapFp・thinN・thinConvs・nodes の順（W1 の tree.json と同じ頭）・会話 id が入らない", () => {
  const { turns, ms } = thickSet();
  const b = build(turns, ms);
  const builtAt = iso(SNAP + H);
  const text = followupJsonOf(b, builtAt, { record_at: iso(SNAP), turns: turns.length });
  const d = JSON.parse(text) as Record<string, unknown>;
  assert.deepEqual(Object.keys(d).slice(0, 6), ["v", "built_at", "mapFp", "thinN", "thinConvs", "nodes"]);
  assert.equal(d.v, MAP_TREE_V);
  assert.equal(d.built_at, builtAt);
  assert.equal(d.mapFp, "ftest");
  assert.ok(!/cv000\d{3}/.test(text) && !/"conv"/.test(text), "会話 id も conv の欄も出さない");
});
t("W1 の読み手: 全部の節が mapTreeNodeOk・追客の枝・mapTreeFollowupOf が同じ晩・同じ指紋で全部読む・違う指紋と古い json は読まない・表の行は branch followup", () => {
  const { turns, ms } = thickSet();
  const b = build(turns, ms);
  const builtAt = iso(SNAP);
  const text = followupJsonOf(b, builtAt, {});
  assert.ok(b.nodes.every((x) => mapTreeNodeOk(x) && mapTreeBranchOf(x) === "followup"));
  const fu = mapTreeFollowupOf(text, { nowMs: SNAP + H, mapFp: "ftest" });
  assert.ok("nodes" in fu && fu.nodes.length === b.nodes.length && fu.thinN === b.thinN && fu.thinConvs === b.thinConvs);
  const bad = mapTreeFollowupOf(text, { nowMs: SNAP + H, mapFp: "other" });
  assert.ok("why" in bad);
  const old = mapTreeFollowupOf(text, { nowMs: SNAP + (MAP_TREE_FOLLOWUP_MAX_AGE_HOURS + 1) * H, mapFp: "ftest" });
  assert.ok("why" in old);
  const recs = mapTreeNodeRecordsOf({ v: MAP_TREE_V, nodes: [], thinN: 5, thinConvs: 3, mapFp: "ftest" }, { day: "2026-12-10", builtAt, followup: "nodes" in fu ? fu : null });
  assert.deepEqual([recs.followup, recs.dropped, [...new Set(recs.rows.map((x) => x.branch))].join()], [b.nodes.length, 0, "followup"]);
});
t("quality_daily の1行: route:map_followup・scope all・値は厚い節の割合・n は枝に入った番・detail は厚い節だけ・会話 id が入らない", () => {
  const { turns, ms } = thickSet();
  const b = build(turns, ms);
  const row = followupQualityRow(b, "2026-12-10", iso(SNAP));
  assert.deepEqual([row.metric, row.scope, row.source, row.n], [FOLLOWUP_METRIC, "all", "map-followup-build", b.fill.placed]);
  assert.equal(FOLLOWUP_METRIC, "route:map_followup");
  const all = b.nodes.length, thick = b.nodes.filter((x) => mapTreeThick(x.n, x.convs, b.thinN, b.thinConvs)).length;
  assert.equal(row.value, Math.round((thick / all) * 1000) / 10);
  const dn = row.detail.nodes as MapTreeNode[];
  assert.ok(dn.length === thick && dn.every((x) => mapTreeThick(x.n, x.convs, b.thinN, b.thinConvs)));
  assert.equal(row.detail.built_at, iso(SNAP));
  assert.ok(!/cv000\d{3}/.test(JSON.stringify(row)));
});
t("悪い入力: 記録の時刻が読めない時は投げる・節目の行の形が違う時は外す・本線の木の json が読めない時は根が分からない", () => {
  assert.throws(() => build([ft()], NO_MS, Number.NaN), /読めない/);
  const m = followupMilestonesOf([{ conv: "cv000401", milestones: { applied: "2026-11-02" } }, { conv: "", milestones: {} }, { conv: 5, milestones: {} }, { conv: "cv000402", milestones: null }, { conv: "cv000403" }]);
  assert.deepEqual([...m.keys()], ["cv000401"]);
  assert.equal(followupRootsOf(null), null);
  assert.equal(followupRootsOf("{not json"), null);
  assert.equal(followupRootsOf(JSON.stringify({ nodes: "x" })), null);
  const roots = followupRootsOf(JSON.stringify({ nodes: [{ key: "proposing", depth: 1, origin: "takeuchi" }, { key: "pickup", depth: 1, origin: "polished_staff" }, { key: "proposing:cost", depth: 2, origin: "takeuchi" }] }));
  assert.deepEqual(roots && [...roots], ["proposing"]);
  const b = build([ft(), ft({ conv: "cv000402", station: "pickup" }), ft({ conv: "cv000403", station: "estimate" })]);
  assert.equal(followupOrphansOf(b.nodes, roots), 2, "pickup と estimate の根が本線に無い（proposing はある）");
  assert.equal(followupOrphansOf(b.nodes, null), null);
});
t("朝の1枚の行: 数と段だけ・会話 id が出ない・tree.json が無い時は —", () => {
  const { turns, ms } = thickSet();
  const b = build(turns, ms);
  const ls = followupLinesOf(b, { orphans: null });
  assert.ok(ls.length === 6 && ls[0].startsWith("### 地図の追客の枝（#2002 (a)"));
  assert.ok(ls[1].includes(`枝に入った番 ${b.fill.placed}`));
  assert.ok(ls[3].includes("—（tree.json なし）"));
  assert.ok(ls.every((l) => !/cv000\d{3}/.test(l)));
});

// ─── 台本（書く門・読む物・書く物） ─────────────────────────────
t("書く門: 夜（JST 22〜8時）だけ・全部の記録の表が同じ晩の物（W1 が読む線と同じ12時間）の時だけ", () => {
  const night = Date.parse("2026-12-28T14:30:00.000Z"); // JST 23:30
  const day = Date.parse("2026-12-28T05:00:00.000Z"); // JST 14:00
  assert.equal(followupWriteGateOf(day, iso(day - H)).ok, false);
  assert.equal(followupWriteGateOf(night, iso(night - H)).ok, true);
  assert.equal(followupWriteGateOf(night, iso(night - (MAP_TREE_FOLLOWUP_MAX_AGE_HOURS + 1) * H)).ok, false, "前の晩の記録に今の時刻を付けない");
  assert.equal(followupWriteGateOf(night, null).ok, false);
  assert.equal(followupWriteGateOf(night, "x").ok, false);
});
t("台本: DB は読まない・表 map_tree_nodes に書かない・書くのは置き場の followup.json と日付の写しと quality_daily の upsert だけ・門は DB の口より前", () => {
  assert.ok(!/\.select\(/.test(SRC_BUILD) && !/conductor_turn_vectors/.test(SRC_BUILD.replace(/^\/\/.*$/gm, "")) && !/map_tree_nodes"/.test(SRC_BUILD));
  assert.ok(/writeFileSync\(join\(dir, FOLLOWUP_JSON\), json\)/.test(SRC_BUILD) && /followup-\$\{day\.replace/.test(SRC_BUILD));
  assert.ok(/\.from\("quality_daily"\)\.upsert\(row, \{ onConflict: "day,metric,scope" \}\)/.test(SRC_BUILD));
  assert.equal((SRC_BUILD.match(/\.upsert\(/g) ?? []).length, 1);
  const g = SRC_BUILD.indexOf("followupWriteGateOf(nowMs, summary.at)"), c = SRC_BUILD.indexOf("createClient(url, key");
  assert.ok(g > 0 && c > g, "門を見てから DB の口を作る");
  assert.ok(/join\(examCacheRoot\(\), "map-tree"\)/.test(SRC_BUILD) && FOLLOWUP_JSON === "followup.json", "W1 の map-tree-build が読む置き場と同じ");
  assert.ok(/stationExpectMapFpOf\(ROUTE_NODES, MAIN_ROUTE\)/.test(SRC_BUILD), "地図の指紋は W1 の木と同じ関数");
  const ROOT = join(__dirname, "..", "..", "..");
  const read = (p: string) => { try { return readFileSync(join(ROOT, p), "utf8"); } catch { return null; } };
  const has = (p: string) => existsSync(join(ROOT, p));
  const r = llmReachOf("scripts/map-followup-build.ts", read, has, LLM_REACH_SAFE);
  assert.ok(r.files > 1 && r.hits.length === 0, `LLM 0: ${JSON.stringify(r.hits)}`);
});
t("見張り: 昨夜書いたかを quality-chain-health の NIGHT_JOBS が route:map_followup で見る（持ち主 W2・12/29 の晩から）", () => {
  const js = NIGHT_JOBS.filter((j) => j.re.test(FOLLOWUP_METRIC));
  assert.equal(js.length, 1);
  assert.deepEqual([js[0].owner, js[0].from], ["W2", "2026-12-29"]);
  assert.ok(!js[0].re.test("route:map_tree") && !js[0].re.test("route:map_followup_x"));
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
