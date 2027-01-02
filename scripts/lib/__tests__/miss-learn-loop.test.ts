// scripts/lib/__tests__/miss-learn-loop.test.ts — 2027-01-02 作業員W1（#2293・#2283 の子・KB 599027c6）外れから学ぶ輪の手ごとの流れの点検
//   実行: npx tsx scripts/lib/__tests__/miss-learn-loop.test.ts
//   値は全部つくり物（会話 id も作った物）。見る事: ①②⑦ と OpenAI の対・まとめの行の 赤・黄・緑／悪い入力（行が無い・0 が続く・候補なし・印なし・全部 on の組）で赤／
//   ⑦ は赤にしない／まとめは切れた手・次の1手・持ち主を出す／流れの点検の正本と絶対に見る物に実在する
import assert from "node:assert/strict";
import {
  missLearnLayerVerdict, missLearnOwnedVerdict, missLearnStageMeasureVerdict, missLearnOaPairVerdict, missLearnLoopOf, missLearnShadowFactOf, missLearnAltMeasure,
  missLearnFlowRows, MISS_LEARN_LOOP_MEMBERS, MISS_LEARN_LAYER_STALE_H, type MissLearnFacts, type MissLearnQdRow, type MissLearnShadowFact,
} from "../miss-learn-loop";
import { IMPROVE_FLOW_BOTTLENECKS, judgeFlow, type FlowResult } from "../improve-flow-bottlenecks";
import { MUST_SEE, MUST_SEE_MAX } from "../must-see";

let ok = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; } catch (e) { console.error(`✗ ${name}`); throw e; } };

const H = 3_600_000;
const NOW = Date.parse("2027-01-02T01:00:00Z"); // JST 01/02 10:00
const q = (metric: string, scope: string, day: string, value: number | null, ageH: number, detail: Record<string, unknown> | null = null): MissLearnQdRow => ({ metric, scope, day, value, n: 40, atMs: NOW - ageH * H, detail });
const top = (metric: string, scope: string, day: string, owned: boolean, key: string | null = "tree|reach") =>
  q(metric, scope, day, 9, 5, key ? { key, layerJa: "木", brk: "届く", item: owned ? { id: 11 } : null } : { key: null });
const QD_GREEN: MissLearnQdRow[] = [
  q("miss_layer:coverage", "takeuchi", "2027-01-01", 90, 5),
  q("miss_layer:exam:coverage", "all", "2027-01-01", 88, 5),
  q("miss_layer:top_owned", "all", "2027-01-01", 1, 5),
  q("miss_layer:top_owned", "all", "2026-12-31", 1, 29),
  top("miss_layer:top", "takeuchi", "2027-01-01", true),
  top("miss_layer:exam:top", "all", "2027-01-01", true),
];
const SHADOW_GREEN: MissLearnShadowFact = {
  midStage: [{ name: "PREF_MAP_BRAIN", stage: "pct:50" }], shadowOn: [{ name: "PREF_MAP_BRAIN", targetMark: "pref_map_material" }],
  scored7d: { PREF_MAP_BRAIN: 3 }, oaStage: "all", rows2d: 21, oaRows2d: 2, candMarks: [{ name: "PREF_MAP_BRAIN", mark: "pref_map_material", onBucket: 1, offBucket: 2 }],
};
const F = (o: Partial<MissLearnFacts> = {}): MissLearnFacts => ({ qd: QD_GREEN, shadow: SHADOW_GREEN, ...o });
const isYellow = (j: { state: string; why: string }) => j.state === "ok" && j.why.startsWith("黄・");

// ── ① 外れの層が前の晩に書かれたか ──
t("① 2組とも30時間以内なら緑", () => { const j = missLearnLayerVerdict(F(), NOW); assert.equal(j.state, "ok"); assert.ok(j.why.includes("竹内さんの組") && j.why.includes("試験の組")); });
t("① 行が1行も無い（01/01 の形）と赤・どの組が無いかを出す", () => {
  const j = missLearnLayerVerdict(F({ qd: [] }), NOW);
  assert.equal(j.state, "bad"); assert.ok(j.why.includes("miss_layer:coverage@takeuchi") && j.why.includes("miss_layer:exam:coverage@all") && j.why.includes("1行も無い"));
});
t("① 試験の組だけ無いと赤（竹内さんの組は書けた組として出す）", () => {
  const j = missLearnLayerVerdict(F({ qd: QD_GREEN.filter((r) => r.metric !== "miss_layer:exam:coverage") }), NOW);
  assert.equal(j.state, "bad"); assert.ok(j.why.includes("試験の組") && j.why.includes("書けた組"));
});
t("① 30時間より古いと赤（時刻と線を出す）", () => {
  const j = missLearnLayerVerdict(F({ qd: QD_GREEN.map((r) => (r.metric === "miss_layer:coverage" ? { ...r, atMs: NOW - (MISS_LEARN_LAYER_STALE_H + 2) * H } : r)) }), NOW);
  assert.equal(j.state, "bad"); assert.ok(j.why.includes(`線 ${MISS_LEARN_LAYER_STALE_H}時間`));
});
t("① 集めていない＝？・読めなかった＝？（赤にしない）", () => { assert.equal(missLearnLayerVerdict(undefined, NOW).state, "unknown"); assert.equal(missLearnLayerVerdict(F({ qd: null }), NOW).state, "unknown"); });
t("① 試験の組を古い scope（exam）で書いた行は数えない（案イの形だけ）", () => {
  const j = missLearnLayerVerdict(F({ qd: [...QD_GREEN.filter((r) => r.metric !== "miss_layer:exam:coverage"), q("miss_layer:coverage", "exam", "2027-01-01", 80, 5)] }), NOW);
  assert.equal(j.state, "bad");
});

// ── ② 一番多い型に持ち主 ──
t("② 持ち主あり2朝は緑（本番・試験を分けて型の名と番の数）", () => { const j = missLearnOwnedVerdict(F()); assert.equal(j.state, "ok"); assert.ok(!isYellow(j)); assert.ok(j.why.includes("本番: 木×届く 9番・持ち主あり") && j.why.includes("試験:")); });
t("② 続けて2朝 0 は赤（持ち主なしの組を出す）", () => {
  const qd = QD_GREEN.map((r) => (r.metric === "miss_layer:top_owned" ? { ...r, value: 0 } : r.metric === "miss_layer:exam:top" ? top("miss_layer:exam:top", "all", "2027-01-01", false) : r));
  const j = missLearnOwnedVerdict(F({ qd }));
  assert.equal(j.state, "bad"); assert.ok(j.why.includes("続けて 0") && j.why.includes("持ち主なし: 試験") && j.why.includes("試験: 木×届く 9番・持ち主なし"));
});
t("② 1朝だけ 0 は黄（赤にしない）", () => {
  const qd = QD_GREEN.map((r) => (r.metric === "miss_layer:top_owned" && r.day === "2027-01-01" ? { ...r, value: 0 } : r));
  assert.ok(isYellow(missLearnOwnedVerdict(F({ qd }))));
});
t("② 持ち主の行が無いと赤（悪い入力）", () => { const j = missLearnOwnedVerdict(F({ qd: QD_GREEN.filter((r) => r.metric !== "miss_layer:top_owned") })); assert.equal(j.state, "bad"); assert.ok(j.why.includes("1行も無い")); });
t("② 外れの型が無い組は「型なし」と出す", () => {
  const qd = QD_GREEN.map((r) => (r.metric === "miss_layer:top" ? top("miss_layer:top", "takeuchi", "2027-01-01", false, null) : r));
  assert.ok(missLearnOwnedVerdict(F({ qd })).why.includes("本番: 外れの型なし"));
});

// ── ⑦ 段の途中の効き（赤にしない） ──
t("⑦ 影で測れた段の途中だけなら緑（黄でない）", () => { const j = missLearnStageMeasureVerdict(F()); assert.equal(j.state, "ok"); assert.ok(!isYellow(j)); });
t("⑦ 影の名簿に無い物は黄「影で測れない」＋代わりの物差し（書き手の印・材料の印・物差しなし）", () => {
  const shadow = { ...SHADOW_GREEN, midStage: [...SHADOW_GREEN.midStage, { name: "AIX_CM_UNAVAIL_NAME_FIRST", stage: "pct:50" }, { name: "AIMS_AFTER_AIX_TOO", stage: "pct:50" }, { name: "MADE_UP_SWITCH_X", stage: "yuma" }] };
  const j = missLearnStageMeasureVerdict(F({ shadow }));
  assert.ok(isYellow(j)); assert.notEqual(j.state, "bad");
  assert.ok(j.why.includes("影で測れない 3") && j.why.includes("書き手の印 aix_cm_unavail_name_first") && j.why.includes("材料の印 aims_after_aix") && j.why.includes("MADE_UP_SWITCH_X（yuma・代わり: 物差しなし）"));
});
t("⑦ 影の名簿にあるのに採点済み 0 は黄「測っていない」", () => { const j = missLearnStageMeasureVerdict(F({ shadow: { ...SHADOW_GREEN, scored7d: {} } })); assert.ok(isYellow(j)); assert.ok(j.why.includes("測っていない 1")); });
t("⑦ 道具のスイッチ（BRAIN_SHADOW_*）と all・off は段の途中に数えない", () => {
  const j = missLearnStageMeasureVerdict(F({ shadow: { ...SHADOW_GREEN, midStage: [{ name: "BRAIN_SHADOW_OPENAI_STAGE_UP", stage: "pct:50" }, { name: "X_ALL", stage: "all" }] } }));
  assert.equal(j.state, "ok"); assert.ok(j.why.includes("段の途中のスイッチ 0"));
});
t("⑦ 代わりの物差しの引き方（書き手の印が先）", () => { assert.ok(missLearnAltMeasure("AIX_CM_UNAVAIL_NAME_FIRST").startsWith("書き手の印")); assert.ok(missLearnAltMeasure("PREF_MAP_BRAIN").startsWith("材料の印")); assert.equal(missLearnAltMeasure("NO_SUCH_SWITCH_Q"), "物差しなし"); });

// ── OpenAI の対 ──
t("対: 行があれば緑（中身は #2185 の朝の1行に任せる＝重ねない）", () => { const j = missLearnOaPairVerdict(F()); assert.equal(j.state, "ok"); assert.ok(j.why.includes("#2185")); });
t("対: スイッチ off なら見ない（緑）", () => { assert.equal(missLearnOaPairVerdict(F({ shadow: { ...SHADOW_GREEN, oaStage: "off", oaRows2d: 0 } })).state, "ok"); assert.equal(missLearnOaPairVerdict(F({ shadow: { ...SHADOW_GREEN, oaStage: null, oaRows2d: 0 } })).state, "ok"); });
const oa0 = (o: Partial<MissLearnShadowFact>) => missLearnOaPairVerdict(F({ shadow: { ...SHADOW_GREEN, oaRows2d: 0, ...o } }));
t("対: on で 0・影の番そのものが 0 は赤（訳: 影が回っていない）", () => { const j = oa0({ rows2d: 0 }); assert.equal(j.state, "bad"); assert.ok(j.why.includes("影の番そのものが")); });
t("対: on で 0・候補なしは赤（訳: 候補が無い）", () => { const j = oa0({ candMarks: [] }); assert.equal(j.state, "bad"); assert.ok(j.why.includes("対に回す候補が無い")); });
t("対: on で 0・候補の印が来ないは赤（訳: 印が来ない）", () => { const j = oa0({ candMarks: [{ name: "PREF_MAP_BRAIN", mark: "pref_map_material", onBucket: 0, offBucket: 0 }] }); assert.equal(j.state, "bad"); assert.ok(j.why.includes("印が来ない")); });
t("対: on で 0・印の出た番が全部 on の組は赤（訳: 候補から外れる）", () => { const j = oa0({ candMarks: [{ name: "PREF_MAP_BRAIN", mark: "pref_map_material", onBucket: 3, offBucket: 0 }] }); assert.equal(j.state, "bad"); assert.ok(j.why.includes("全部 本番がもう on の組")); });
t("対: on で 0・off の組で印が出たのに対が 0 は赤（訳: 候補と印はある）", () => { const j = oa0({}); assert.equal(j.state, "bad"); assert.ok(j.why.includes("候補と印はあるのに対が 0（off の組で印の出た番 2）")); });

// ── 事実を作る純関数 ──
t("事実: 段の途中・影の名簿・採点7日・対の行2日・番ごとの印と on/off の組", () => {
  const iso = (h: number) => new Date(NOW - h * H).toISOString();
  const runs = [
    { switch_name: "STRATEGY_TABLE_LINE", provider: "deepseek", created_at: iso(3), on_marks: ["pref_map_material", "out:pref_map"], conversation_id: "c-on-0001", scored_at: null },
    { switch_name: "MAP_TREE_LINE", provider: "deepseek", created_at: iso(3), on_marks: ["pref_map_material"], conversation_id: "c-on-0001", scored_at: null }, // 同じ番の2行目＝1番
    { switch_name: "STATION_EXPECT_LINE", provider: "deepseek", created_at: iso(5), on_marks: ["pref_map_material"], conversation_id: "c-off-0002", scored_at: null },
    { switch_name: "PREF_MAP_BRAIN", provider: "deepseek", created_at: iso(60), on_marks: ["pref_map_material"], conversation_id: "c-off-0003", scored_at: iso(50) }, // 2日より前＝印は数えず採点だけ
    { switch_name: "PREF_MAP_BRAIN", provider: "openai", created_at: iso(200), on_marks: [], conversation_id: "c-off-0004", scored_at: null }, // 7日の外
  ];
  const s = missLearnShadowFactOf({
    overrides: [{ switch_name: "PREF_MAP_BRAIN", stage: "pct:50" }, { switch_name: "BRAIN_SHADOW_OPENAI_STAGE_UP", stage: "all" }, { switch_name: "DONE_X", stage: "all" }],
    targets: [{ switch_name: "PREF_MAP_BRAIN", stage: "on", target_mark: "pref_map_material" }, { switch_name: "OLD_Y", stage: "done", target_mark: null }],
    runs, nowMs: NOW, isOnFor: (_n, cid) => cid.startsWith("c-on-"),
  });
  assert.deepEqual(s.midStage, [{ name: "PREF_MAP_BRAIN", stage: "pct:50" }]);
  assert.deepEqual(s.shadowOn, [{ name: "PREF_MAP_BRAIN", targetMark: "pref_map_material" }]);
  assert.equal(s.scored7d.PREF_MAP_BRAIN, 1); assert.equal(s.oaStage, "all"); assert.equal(s.rows2d, 3); assert.equal(s.oaRows2d, 0);
  assert.deepEqual(s.candMarks, [{ name: "PREF_MAP_BRAIN", mark: "pref_map_material", onBucket: 1, offBucket: 1 }]);
  assert.equal(missLearnOaPairVerdict({ qd: QD_GREEN, shadow: s }).state, "bad");
});
t("事実: target_mark の無い候補は札の無い印が1つでもあれば出た（out:・off:・oa_pair: だけは数えない）", () => {
  const iso = new Date(NOW - H).toISOString();
  const s = missLearnShadowFactOf({
    overrides: [{ switch_name: "Z_SW", stage: "yuma" }], targets: [{ switch_name: "Z_SW", stage: "on", target_mark: null }],
    runs: [{ switch_name: "A", provider: "deepseek", created_at: iso, on_marks: ["out:x", "off:y", "oa_pair:Z_SW"], conversation_id: "c-1" }, { switch_name: "A", provider: "deepseek", created_at: new Date(NOW - 2 * H).toISOString(), on_marks: ["bare_mark"], conversation_id: "c-2" }],
    nowMs: NOW, isOnFor: () => false,
  });
  assert.deepEqual(s.candMarks, [{ name: "Z_SW", mark: null, onBucket: 0, offBucket: 1 }]);
});

// ── まとめの行 ──
const res = (id: string, state: FlowResult["state"], why = "w", next = "n", owner = "作業員W1", ledgerItem?: number): FlowResult => ({ id, label: id, state, why, owner, next, ...(ledgerItem != null ? { ledgerItem } : {}) });
t("まとめ: 全部緑なら緑（④ realmiss_nightly を含む4つの手）", () => {
  const m = new Map(MISS_LEARN_LOOP_MEMBERS.map((id) => [id, res(id, "ok")] as const));
  assert.equal(missLearnLoopOf((id) => m.get(id)).state, "ok"); assert.ok(MISS_LEARN_LOOP_MEMBERS.includes("realmiss_nightly"));
});
t("まとめ: 赤の手を 切れた手・次の1手・持ち主 で出す", () => {
  const m = new Map(MISS_LEARN_LOOP_MEMBERS.map((id) => [id, res(id, "ok")] as const));
  m.set("miss_learn_layer_written", res("miss_learn_layer_written", "bad", "① 層を数える手が切れた: 試験の組", "night-out を読む", "作業員W1", 2217));
  const j = missLearnLoopOf((id) => m.get(id));
  assert.equal(j.state, "bad"); assert.ok(j.why.includes("切れた手 1/4") && j.why.includes("①層を数える") && j.why.includes("次の1手: night-out を読む") && j.why.includes("作業員W1・#2217"));
});
t("まとめ: 赤が無く読めない手があれば ？・行の無い手も ？", () => { const j = missLearnLoopOf(() => undefined); assert.equal(j.state, "unknown"); assert.ok(j.why.includes("点検に行が無い")); });

// ── 正本と絶対に見る物に実在する ──
t("流れの点検の正本に5行とも入り、id が重ならない", () => {
  const ids = IMPROVE_FLOW_BOTTLENECKS.map((r) => r.id);
  for (const r of missLearnFlowRows()) assert.equal(ids.filter((x) => x === r.id).length, 1, r.id);
  for (const id of MISS_LEARN_LOOP_MEMBERS) assert.ok(ids.includes(id), id);
});
t("どの行の next にも 切れた手・次の1手・持ち主 の語がある（まとめは手ごとの next に任せる）", () => {
  for (const r of missLearnFlowRows().filter((x) => ["miss_learn_layer_written", "miss_learn_top_owned"].includes(x.id))) assert.ok(r.next.includes("どの手が切れたか") && r.next.includes("次の1手") && r.next.includes("持ち主"), r.id);
  const oa = missLearnFlowRows().find((x) => x.id === "miss_learn_oa_pair")!; assert.ok(oa.next.includes("作業員W1") && oa.next.includes("統括役"));
});
t("絶対に見る物に まとめの1行 が「9 外れから学ぶ」で入り、上限を超えない", () => {
  const m = MUST_SEE.find((x) => x.id === "miss_learn_loop"); assert.ok(m); assert.equal(m!.rule, "9 外れから学ぶ"); assert.ok(MUST_SEE.length <= MUST_SEE_MAX);
});
t("judgeFlow を通すと、事実が無い時はまとめも ？（赤にしない）・01/01 の形（行 0）ではまとめが赤", () => {
  const base = { nowMs: NOW } as Parameters<typeof judgeFlow>[0];
  const rows = [...missLearnFlowRows(), { id: "realmiss_nightly", label: "r", must: "", owner: "作業員W2", next: "", judge: () => ({ state: "ok" as const, why: "流れた" }) }];
  const a = judgeFlow(base, rows).find((r) => r.id === "miss_learn_loop")!; assert.equal(a.state, "unknown");
  const b = judgeFlow({ ...base, missLearn: F({ qd: [] }) }, rows).find((r) => r.id === "miss_learn_loop")!; assert.equal(b.state, "bad"); assert.ok(b.why.includes("①層を数える") && b.why.includes("②多い型に持ち主"));
});

// ── 案A の期限（統括役 01/02: 01/06（火）の朝の点検でまだ 0 なら案B） ──
t("対: 期限の前は待ち・期限の朝（JST 01/06）からは「案B に切り替える」を赤の訳に出す・next に期限", () => {
  const sh = { ...SHADOW_GREEN, oaRows2d: 0, candMarks: [{ name: "PREF_MAP_BRAIN", mark: "pref_map_material", onBucket: 3, offBucket: 0 }] };
  assert.ok(!missLearnOaPairVerdict(F({ shadow: sh }), NOW).why.includes("案B"));
  const at = Date.parse("2027-01-05T22:00:00Z"); // JST 01/06 07:00
  const j = missLearnOaPairVerdict(F({ shadow: sh }), at); assert.equal(j.state, "bad"); assert.ok(j.why.includes("期限 01-06 を過ぎた＝案B に切り替える"));
  assert.ok(missLearnOaPairVerdict(F({ shadow: { ...SHADOW_GREEN, oaRows2d: 3 } }), at).state === "ok"); // 行が来ていれば期限は関係ない
  const oa = missLearnFlowRows().find((x) => x.id === "miss_learn_oa_pair")!; assert.ok(oa.next.startsWith("期限: 案A") && oa.next.includes("01/06（火）の朝") && oa.next.includes("案B"));
});

console.log(`miss-learn-loop ok ${ok}`);
