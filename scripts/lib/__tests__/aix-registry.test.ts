// npx tsx scripts/lib/__tests__/aix-registry.test.ts
// 2026-12-27 作業員W1（台帳 #1771・柱6）: AIX をデータベースで管理する表の行（値は全部作り物・名前と本文なし・一覧はコードの AIX_CATALOG）
import assert from "node:assert/strict";
import { AIX_CATALOG } from "../../../app/lib/aix-catalog";
import {
  AIX_META_KEYS, AIX_REGISTRY_LINES, AIX_REGISTRY_METRIC, AIX_REGISTRY_UPSERT, AIX_REGISTRY_V, RED_CODES, RED_JA,
  aixMetaOf, aixRegistryWindowOk, brainKeyOf, buildPressWhys, buildRegistryRows, decisionForTurn, decisionIdsIn, redCounts, registryQualityRow, writeAixRegistry,
  type BrainDecision, type OwnerTurn, type PressWhy, type RegistryWriteClient, type StaffPress,
} from "../aix-registry";

let ok = 0;
const t = (name: string, f: () => void) => { f(); ok++; void name; };
const at = (d: string, h: number, m = 0) => new Date(`${d}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00+09:00`).toISOString();
const dec = (id: string, conv: string, created: string, action: string | null, cp: string | null = null, src: string | null = "llm"): BrainDecision =>
  ({ id, conversation_id: conv, created_at: created, suggested_action: action, suggested_check_pattern: cp, decision_source: src });
const turn = (sk: string, conv: string, turnAt: string, key: string | null, o: Partial<OwnerTurn> = {}): OwnerTurn =>
  ({ source_key: sk, conversation_id: conv, turn_at: turnAt, sent_at: new Date(Date.parse(turnAt) + 30 * 60_000).toISOString(), key, route_node: "proposing", route_branch: null, route_substate: null, next_customer_kind: "question", next_at: null, outcome_stage: null, ...o });
const sp = (type: string | null, pc: unknown, created: string, conv: string | null, o: Partial<StaffPress> = {}): StaffPress =>
  ({ aix_type: type, check_pattern: null, send_mode: null, app_sub_mode: null, picker_choices: pc, created_at: created, conversation_id: conv, ...o });
let whyN = 0;
const why = (key: string, o: Partial<PressWhy> = {}): PressWhy => ({
  source_key: `msg:w${++whyN}`, key, conversation_id: "c1", turn_at: at("2026-12-20", 10), station: null, branch: null, substate: null, existed: true,
  decision_id: null, decided_at: null, decision_source: null, aix_meta: null, brain_key: null, brain_type_hit: null, brain_picker_hit: null,
  next_kind: null, next_at: null, outcome_stage: null, v: AIX_REGISTRY_V, ...o,
});

t("決めの id: 8字の16進で字を1つ以上含む物だけ（日付・9字以上は拾わない・日本語の隣でも拾う）", () => {
  assert.deepEqual(decisionIdsIn("決め ab12cd34 と 20261226 と 0f0f0f0f0 と (ffee0011)", null, undefined, "決めab12cd34の"), ["ab12cd34", "ffee0011"]);
  assert.deepEqual(decisionIdsIn("無し"), []);
});

t("ブレインの鍵: 返信・空は null・物件確認した はピッカーまで・他のボタンはボタンだけ（記録にピッカーが無い）", () => {
  assert.equal(brainKeyOf(null), null);
  assert.equal(brainKeyOf({ suggested_action: null, suggested_check_pattern: null }), null);
  assert.equal(brainKeyOf({ suggested_action: "", suggested_check_pattern: null }), null);
  assert.equal(brainKeyOf({ suggested_action: "reply", suggested_check_pattern: null }), null);
  assert.equal(brainKeyOf({ suggested_action: "property_check_result", suggested_check_pattern: "available" }), "property_check_result/available");
  assert.equal(brainKeyOf({ suggested_action: "property_check_result", suggested_check_pattern: null }), "property_check_result");
  assert.equal(brainKeyOf({ suggested_action: "viewing_invite", suggested_check_pattern: null }), "viewing_invite");
});

t("ブレインの読み: 表に写す欄だけ（q は写さない・空は落とす）", () => {
  assert.deepEqual(aixMetaOf({ intent: "viewing", emo: "calm", q: "作り物の問い", hes: "", cond: null, extra: 1 }), { intent: "viewing", emo: "calm" });
  assert.equal(aixMetaOf(null), null);
  assert.equal(aixMetaOf([1]), null);
  assert.equal(aixMetaOf({ q: "x" }), null);
  assert.ok(!(AIX_META_KEYS as readonly string[]).includes("q"));
});

t("押した番の判断: お客様の発言から竹内さんの送信までの間で一番新しい物（前の番の判断・送信の後の判断は使わない）", () => {
  const ds = [dec("d1", "c1", at("2026-12-01", 9), "viewing_invite"), dec("d2", "c1", at("2026-12-01", 10), "estimate_sheet"), dec("d3", "c1", at("2026-12-01", 10, 20), "property_send"), dec("d4", "c1", at("2026-12-01", 12), "meeting_place")];
  assert.equal(decisionForTurn(at("2026-12-01", 10), at("2026-12-01", 11), ds)?.id, "d3", "間の一番新しい判断");
  assert.equal(decisionForTurn(at("2026-12-01", 9, 30), at("2026-12-01", 9, 50), ds), null, "前の番の判断（d1）は使わない");
  assert.equal(decisionForTurn(at("2026-12-01", 10), at("2026-12-01", 10), ds)?.id, "d2", "端は含む");
  assert.equal(decisionForTurn(at("2026-12-01", 10), null, ds), null, "送信の時刻が無い番は読みを空に");
  assert.equal(decisionForTurn(at("2026-12-01", 11), at("2026-12-01", 10), ds), null);
  assert.equal(decisionForTurn("bad", at("2026-12-01", 10), ds), null);
  assert.equal(AIX_REGISTRY_LINES.brainMinN, 5);
});

t("番ごとの なぜ: ボタンの当たり・物件確認した はピッカーの話題で当てる・他のボタンのピッカーは比べない", () => {
  const ds = new Map<string, BrainDecision[]>([
    ["c1", [dec("d1", "c1", at("2026-12-01", 10, 10), "property_check_result", null, "llm")]],
    ["c2", [dec("d2", "c2", at("2026-12-01", 10, 10), "viewing_invite", null, "rule:x")]],
    ["c3", [dec("d3", "c3", at("2026-12-01", 10, 10), null, null, "no_aix:rule:two_stage_promise(pickup)")]],
    ["c5", [dec("d5", "c5", at("2026-12-01", 10, 10), "property_check_result", "mgmt_pet")]],
    ["c6", [dec("d6", "c6", at("2026-12-01", 10, 10), "estimate_sheet")]],
    ["c4", [dec("d4", "c4", at("2026-12-01", 9), "meeting_place")]],
  ]);
  const digest = new Map<string, unknown>([["d1", { intent: "check", q: "x" }]]);
  const ws = buildPressWhys([
    turn("msg:1", "c1", at("2026-12-01", 10), "property_check_result/available", { route_node: "checking" }),
    turn("msg:2", "c2", at("2026-12-01", 10), "viewing_invite/通常"),
    turn("msg:3", "c3", at("2026-12-01", 10), "estimate_sheet/single"),
    turn("msg:4", "c4", at("2026-12-01", 10), "meeting_place"),
    turn("msg:5", "c1", at("2026-12-01", 11), null),
    turn("msg:6", "c5", at("2026-12-01", 10), "property_check_result/available"),
    turn("msg:7", "c6", at("2026-12-01", 10), "property_check_result/unavailable"),
  ], ds, digest);
  assert.equal(ws.length, 6, "鍵の無い番は作らない");
  const by = new Map(ws.map((w) => [w.source_key, w]));
  const a = by.get("msg:1")!, b = by.get("msg:2")!, c = by.get("msg:3")!, d = by.get("msg:4")!, e = by.get("msg:6")!, f = by.get("msg:7")!;
  assert.deepEqual([a.brain_key, a.brain_type_hit, a.brain_picker_hit, a.decision_source, a.station], ["property_check_result", true, true, "llm", "checking"]);
  assert.deepEqual(a.aix_meta, { intent: "check" });
  assert.deepEqual([b.brain_key, b.brain_type_hit, b.brain_picker_hit], ["viewing_invite", true, null]);
  assert.deepEqual([c.brain_key, c.brain_type_hit, c.brain_picker_hit, c.decision_source], [null, false, null, "no_aix:rule:two_stage_promise(pickup)"]);
  assert.deepEqual([d.decision_id, d.brain_type_hit, d.brain_picker_hit, d.aix_meta, d.decision_source], [null, null, null, null, null]);
  assert.deepEqual([e.brain_key, e.brain_type_hit, e.brain_picker_hit], ["property_check_result/mgmt_pet", true, false], "条件の確認と募集状況は別の話題");
  assert.deepEqual([f.brain_type_hit, f.brain_picker_hit], [false, false], "物件確認した の番でボタンが違えばピッカーも外れ");
  assert.equal(a.existed, true);
  assert.equal(a.v, AIX_REGISTRY_V);
});

const nowMs = Date.parse(at("2026-12-27", 6));
const staff: StaffPress[] = [
  sp("viewing_invite", { viewing_mode: "通常" }, at("2026-12-20", 10), "c1"),
  sp("viewing_invite", { viewing_mode: "通常" }, at("2026-10-01", 10), "c2"),
  sp("viewing_invite", { viewing_mode: "通常" }, at("2026-12-20", 10), "c-test"),
  sp("foo_button", null, at("2026-12-20", 10), "c1"),
  sp(null, null, at("2026-12-20", 10), "c1"),
];
const owner: OwnerTurn[] = [
  turn("msg:o1", "c1", at("2026-12-20", 10), "viewing_invite/通常"),
  turn("msg:o2", "c2", at("2026-09-30", 10), "viewing_invite/通常"),
  turn("msg:o3", "c3", at("2026-12-20", 10), "property_check_result/available"),
];
const whys: PressWhy[] = [
  why("viewing_invite/通常", { decision_id: "d1", brain_key: "viewing_invite", brain_type_hit: true, next_kind: "date_reply", outcome_stage: "viewing" }),
  why("viewing_invite/通常", { decision_id: "d2", brain_key: null, brain_type_hit: false, decision_source: "no_aix:rule:a", next_kind: "date_reply" }),
  why("viewing_invite/通常", { decision_id: "d3", brain_key: null, brain_type_hit: false, decision_source: "no_aix:rule:a" }),
  why("viewing_invite/通常", { decision_id: "d4", brain_key: "estimate_sheet", brain_type_hit: false, decision_source: "llm" }),
  why("viewing_invite/通常", { decision_id: "d5", brain_key: null, brain_type_hit: false, decision_source: null }),
  why("viewing_invite/通常", { decision_id: null }),
  why("property_check_result/available", { decision_id: "d6", brain_key: "property_check_result", brain_type_hit: true, brain_picker_hit: true }),
];
const rows = buildRegistryRows({ staff, owner, whys, nowMs, isTest: (c) => c === "c-test" });
const rowOf = (k: string) => { const r = rows.find((x) => x.key === k); assert.ok(r, `行 ${k}`); return r; };

t("ボタン×ピッカーの行: 一覧の全部の鍵＋ピッカーのあるボタンのボタンだけの行＋押した記録だけの鍵", () => {
  for (const e of AIX_CATALOG) assert.equal(rowOf(e.key).row_kind, "catalog");
  const pickerTypes = [...new Set(AIX_CATALOG.filter((e) => e.picker).map((e) => e.aixType))];
  for (const ty of pickerTypes) assert.equal(rowOf(ty).row_kind, "button_only");
  assert.equal(rows.filter((r) => r.row_kind === "button_only").length, pickerTypes.length);
  assert.equal(rowOf("meeting_place").row_kind, "catalog", "ピッカーの無いボタンは一覧の行のまま");
  assert.equal(rowOf("foo_button").row_kind, "extra");
  assert.equal(new Set(rows.map((r) => r.key)).size, rows.length, "鍵は1つずつ");
  assert.ok(!rows.some((r) => r.key === ""), "種類の無い押した記録は行にしない");
});

t("数: 竹内さんの番と全スタッフ（試験の会話は外す）・30日・初めて押した日", () => {
  const r = rowOf("viewing_invite/通常");
  assert.deepEqual([r.owner_n, r.owner_n30, r.staff_n, r.staff_n30], [2, 1, 2, 1]);
  assert.equal(r.first_press_on, "2026-09-30");
  assert.equal(r.picker_field, "viewing_mode");
  assert.equal(r.picker_value, "通常");
  assert.ok(r.meaning || r.when_use, "一覧の意味が入る");
});

t("ブレインの当たり: 判断のある番だけ数える・外れの番でブレインが言った事と出所の上位・半分未満は赤", () => {
  const r = rowOf("viewing_invite/通常");
  assert.deepEqual([r.brain_n, r.brain_type_hit, r.brain_picker_n, r.brain_picker_hit], [5, 1, 0, 0]);
  assert.deepEqual(r.miss_brain_top, { "返信": 3, estimate_sheet: 1 });
  assert.deepEqual(r.miss_source_top, { "no_aix:rule:a": 2, "-": 1, llm: 1 });
  assert.deepEqual(r.next_top, { date_reply: 2, "-": 4 });
  assert.ok(r.red.includes("brain_low"));
  const p = rowOf("property_check_result/available");
  assert.deepEqual([p.brain_n, p.brain_type_hit, p.brain_picker_n, p.brain_picker_hit], [1, 1, 1, 1]);
  assert.ok(!p.red.includes("brain_low"), "5番に届かない行は赤にしない");
});

t("赤: 誰も押していない・竹内さんが押していない・画面に無い鍵・子のピッカーの材料（ボタン全体の行だけ）・並びは RED_CODES の順", () => {
  const never = rows.find((r) => r.row_kind === "catalog" && r.owner_n === 0 && r.staff_n === 0);
  assert.ok(never && never.red.includes("never_pressed") && !never.red.includes("owner_zero"));
  const foo = rowOf("foo_button");
  assert.ok(foo.red.includes("not_on_screen") && foo.red.includes("owner_zero"));
  const pcrAll = rowOf("property_check_result");
  assert.ok(pcrAll.sub_not_in_material.length > 0 && pcrAll.red.includes("sub_result_not_in_material"));
  assert.deepEqual(rowOf("property_check_result/available").sub_not_in_material, [], "ピッカーの値の行には子のピッカーを付けない");
  assert.ok(pcrAll.red.includes("brain_regex"), "物件確認した の主のピッカーのおすすめは画面の札（ボタン全体の行に赤）");
  const pAvail = rowOf("property_check_result/available");
  assert.ok(pAvail.brain_recommend && !pAvail.red.includes("brain_regex"), "値の行はおすすめを見せるが赤にしない（欄の穴を値の数だけ数えない）");
  for (const r of rows) {
    const idx = r.red.map((c) => RED_CODES.indexOf(c));
    assert.deepEqual(idx, [...idx].sort((x, y) => x - y), `並び ${r.key}`);
  }
  for (const c of RED_CODES) assert.ok(RED_JA[c]);
  assert.ok(rows.every((r) => r.decision_ids.every((x) => /^[0-9a-f]{8}$/.test(x))));
});

t("毎朝の1行: quality_daily の aix_registry:red（竹内さんの番が基準）・value＝赤の行の数", () => {
  const q = registryQualityRow(rows, whys, "2026-12-27");
  assert.equal(q.metric, AIX_REGISTRY_METRIC);
  assert.equal(q.scope, "takeuchi");
  assert.equal(q.value, rows.filter((r) => r.red.length).length);
  assert.equal(q.n, rows.length);
  assert.deepEqual(q.detail.red, redCounts(rows));
  assert.deepEqual([q.detail.whys, q.detail.whysWithDecision, q.detail.whysTypeHit, q.detail.whysPickerN, q.detail.whysPickerHit], [7, 6, 2, 1, 1]);
});

t("回してよい時: 22時〜翌9時の前（営業時間は全件の読みをしない）", () => {
  assert.equal(aixRegistryWindowOk(Date.parse(at("2026-12-27", 5))), true);
  assert.equal(aixRegistryWindowOk(Date.parse(at("2026-12-27", 8, 59))), true);
  assert.equal(aixRegistryWindowOk(Date.parse(at("2026-12-27", 9))), false);
  assert.equal(aixRegistryWindowOk(Date.parse(at("2026-12-27", 21, 59))), false);
  assert.equal(aixRegistryWindowOk(Date.parse(at("2026-12-27", 22))), true);
});

(async () => {
  const calls: string[] = [];
  const upserted: Record<string, unknown[]> = {};
  const mk = (fail?: string): RegistryWriteClient => ({
    from: (table: string) => ({
      upsert: async (xs: unknown[], o: { onConflict: string }) => {
        calls.push(`upsert|${table}|${xs.length}|${o.onConflict}`);
        (upserted[table] ??= []).push(...xs);
        return { error: fail === table ? { message: "x" } : null };
      },
      update: (v: Record<string, unknown>) => ({
        lt: async (col: string, val: string) => { calls.push(`update|${table}|${JSON.stringify(v)}|${col}<${val}`); return { error: null }; },
      }),
    }),
  });
  const three = rows.slice(0, 3);
  const q = registryQualityRow(three, whys.slice(0, 1), "2026-12-27");
  const builtAt = at("2026-12-27", 6);
  const r = await writeAixRegistry(mk(), three, whys.slice(0, 1), q, builtAt, 2);
  assert.deepEqual(r, { registry: 3, whys: 1 });
  assert.deepEqual(calls, [
    "upsert|aix_registry|2|key", "upsert|aix_registry|1|key", "upsert|aix_press_whys|1|source_key",
    `update|aix_registry|{"is_current":false}|built_at<${builtAt}`, `update|aix_press_whys|{"is_current":false}|built_at<${builtAt}`,
    "upsert|quality_daily|1|day,metric,scope",
  ]);
  assert.ok((upserted.aix_registry as Array<Record<string, unknown>>).every((x) => x.is_current === true && x.built_at === builtAt), "今回の行は is_current と built_at を付けて書く");
  assert.ok(!("is_current" in (upserted.quality_daily[0] as Record<string, unknown>)), "quality_daily には付けない");
  assert.equal(AIX_REGISTRY_UPSERT.quality_daily, "day,metric,scope");
  await assert.rejects(() => writeAixRegistry(mk("aix_press_whys"), three, whys.slice(0, 1), q, builtAt), /aix_press_whys/, "書けない時は投げる（黙って0にしない）");
  ok++;
  console.log(`aix-registry: ${ok} ok`);
})().catch((e) => { console.error(e); process.exit(1); });
