// npx tsx scripts/lib/__tests__/aix-registry.test.ts
// 2026-12-27 作業員W1（台帳 #1771・柱6）: AIX をデータベースで管理する表の行（値は全部作り物・名前と本文なし・一覧はコードの AIX_CATALOG）
import assert from "node:assert/strict";
import { AIX_CATALOG, AIX_MEANING_CONFIRMED, buttonMeaningOf, catalogBlockForBrain } from "../../../app/lib/aix-catalog";
import { AIX_PICKERS } from "../../../app/lib/aix-pickers";
import { AIX_NAME_IN_TEXT } from "../../../app/lib/aix-dict-card";
import { PROPERTY_INFO_BUTTON } from "../../../app/lib/aix-new-pickers";
import { ABOUT_MAIN_CHOICES } from "../../../app/lib/aix-check-about";
import {
  AIX_META_KEYS, AIX_REGISTRY_CATALOG, AIX_REGISTRY_LINES, AIX_REGISTRY_METRIC, AIX_REGISTRY_UPSERT, AIX_REGISTRY_V, REGISTRY_ONLY_CATALOG, RED_CODES, RED_JA,
  MEANING_HEAD, NO_STAFF_INFO, aixMetaOf, aixRegistryWindowOk, brainKeyOf, buildPressWhys, buildRegistryRows, buttonMeaningCols, decisionForTurn, decisionIdsIn, pickerMeaningCols, redCounts, registryQualityRow, withRegistryOnly, writeAixRegistry,
  type BrainDecision, type OwnerTurn, type PressWhy, type RegistryWriteClient, type StaffPress,
} from "../aix-registry";
import { AIX_REGISTRY_DECISIONS, registryDecisionIdsOf, unknownRegistryDecisionKeys } from "../aix-registry-decisions";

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
  for (const e of REGISTRY_ONLY_CATALOG) assert.equal(rowOf(e.key).row_kind, "catalog", `表の行だけの一覧の鍵 ${e.key}`);
});

// ─── #2125 案4 表の行だけの2つ（物件について の 入居日について・設備について・2026-12-30） ─────────────────
t("表の行だけの2つ: 画面の【物件について】のピッカーと同じ値・名札・一覧（ブレインの材料）には足さない・一覧に同じ鍵が入ったら一覧の行だけ", () => {
  const keys = REGISTRY_ONLY_CATALOG.map((e) => e.key);
  assert.deepEqual(keys, ["property_check_result/about_move_in", "property_check_result/sent_equipment"]);
  for (const k of keys) assert.ok(!AIX_CATALOG.some((e) => e.key === k), `一覧には無いまま ${k}`);
  assert.equal(AIX_REGISTRY_CATALOG.length, AIX_CATALOG.length + keys.length);
  assert.deepEqual(AIX_REGISTRY_CATALOG.slice(0, AIX_CATALOG.length).map((e) => e.key), AIX_CATALOG.map((e) => e.key), "一覧の行が先・並びは同じ");
  for (const e of REGISTRY_ONLY_CATALOG) {
    assert.equal(e.button, PROPERTY_INFO_BUTTON, `ボタン ${e.key}`);
    assert.equal(e.aixType, "property_check_result");
    const ch = ABOUT_MAIN_CHOICES.find((c) => c.key === e.picker?.value);
    assert.ok(ch && ch.label === e.picker?.label && e.picker?.field === "check_pattern", `画面のピッカーと同じ値・名札 ${e.key}`);
    assert.ok(e.staffOnly && e.when && e.lines && !e.effect && !e.sibling, `送る情報・使う時・線だけ ${e.key}`);
    assert.deepEqual(decisionIdsIn(e.staffOnly, e.when, e.lines), [], `決めの id は文に書かない（対応表だけ） ${e.key}`);
  }
  // 一覧に同じ鍵があれば一覧の行を使う（上書きしない・2つ目は足さない）
  const dup = { ...REGISTRY_ONLY_CATALOG[0], staffOnly: "作り物の一覧の意味" };
  const merged = withRegistryOnly([...AIX_CATALOG, dup]);
  assert.equal(merged.filter((e) => e.key === keys[0]).length, 1, "同じ鍵は1つ");
  assert.equal(merged.find((e) => e.key === keys[0])!.staffOnly, "作り物の一覧の意味", "一覧の行が勝つ");
  assert.ok(merged.some((e) => e.key === keys[1]), "もう1つは足す");
  assert.equal(merged.length, AIX_CATALOG.length + 2);
  const rd = buildRegistryRows({ staff, owner, whys, nowMs, catalog: merged });
  assert.equal(rd.filter((r) => r.key === keys[0]).length, 1);
  assert.equal(rd.find((r) => r.key === keys[0])!.meaning, "作り物の一覧の意味");
  assert.deepEqual(withRegistryOnly(AIX_CATALOG).map((e) => e.key), AIX_REGISTRY_CATALOG.map((e) => e.key), "既定は withRegistryOnly(AIX_CATALOG)");
});

t("表の行だけの2つの行: 押した記録は extra（画面に無い鍵）でなく一覧の行・意味と決めの id を持つ・兄弟との境目はまだ（赤 no_sibling）", () => {
  const keys = REGISTRY_ONLY_CATALOG.map((e) => e.key);
  const presses = [
    sp("property_check_result", null, at("2026-12-20", 11), "c1", { check_pattern: "about_move_in" }),
    sp("property_check_result", null, at("2026-12-21", 11), "c2", { check_pattern: "sent_equipment" }),
    sp("property_check_result", null, at("2026-12-21", 12), "c-test", { check_pattern: "sent_equipment" }),
  ];
  const rs = buildRegistryRows({ staff: [...staff, ...presses], owner, whys, nowMs, isTest: (c) => c === "c-test" });
  for (const k of keys) {
    const r = rs.find((x) => x.key === k);
    assert.ok(r, `行 ${k}`);
    assert.equal(r.row_kind, "catalog");
    assert.equal(r.staff_n, 1, `押した数（試験の会話は外す） ${k}`);
    assert.equal(r.button, PROPERTY_INFO_BUTTON);
    assert.ok(r.meaning && r.when_use && r.boundary, `意味 ${k}`);
    for (const c of ["not_on_screen", "never_pressed", "no_meaning", "no_boundary", "no_decision_id"] as const) assert.ok(!r.red.includes(c), `赤 ${c} が無い ${k}`);
    assert.ok(r.red.includes("no_sibling"), `兄弟との境目はまだ書いていない ${k}`);
    assert.equal(r.brain_selectable, true);
  }
  assert.deepEqual(rs.find((x) => x.key === keys[0])!.decision_ids, ["7b576a28", "b2bcbbe4"]); // 2026-12-31 作業員W1（#2168）: 2331d3a4 は 7b576a28 へ
  assert.deepEqual(rs.find((x) => x.key === keys[1])!.decision_ids, ["379f3ca0", "7aef7138", "cd550b96"]);
  // 前の既定（コードの一覧だけ）なら、同じ押した記録は extra（画面に無い鍵）で意味も決めの id も空だった
  const old = buildRegistryRows({ staff: [...staff, ...presses], owner, whys, nowMs, isTest: (c) => c === "c-test", catalog: AIX_CATALOG });
  for (const k of keys) {
    const r = old.find((x) => x.key === k)!;
    assert.deepEqual([r.row_kind, r.meaning, r.decision_ids.length, r.red.includes("not_on_screen")], ["extra", null, 0, true], `前は extra ${k}`);
  }
  // ほかの行は1つも変わらない（2つを足しただけ）
  for (const r of old.filter((x) => !keys.includes(x.key))) assert.deepEqual(rs.find((x) => x.key === r.key), r, `ほかの行は同じ ${r.key}`);
  assert.equal(rs.length, old.length, "extra だった2行が一覧の行になっただけ（行の数は同じ）");
});

t("表の行だけの2つの意味はブレインの一覧（catalogBlockForBrain）に出ない（ブレインの材料は1文字も変わらない）", () => {
  for (const sc of [null, "question", "property_share", "cost", "viewing"] as const) {
    for (const env of [{}, { BRAIN_CATALOG_ALL_BUTTONS: "off" }, { AIX_MOVEIN_ABOUT_PICKER: "on", AIX_NEW_PICKERS_1020: "on" }] as Array<Record<string, string>>) {
      const b = catalogBlockForBrain(sc as never, { env, includeAll: sc === null });
      for (const e of REGISTRY_ONLY_CATALOG) for (const x of [e.staffOnly, e.when, e.lines ?? ""]) assert.ok(!b.includes(x), `一覧に出た ${e.key}`);
    }
  }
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

// ─── #1771 ② 意味の欄（ボタンの意味・ピッカーの意味・出所の id・ブレインの一覧は変わらない） ─────────────────
/** まず書いた5つのボタンの主のピッカー（竹内さんの押した数の多い順） */
const TOP5 = (k: string) => /^property_check_result\/(available|alternative|unavailable|exclusive|move_in_date|interior_photo|other_room_check)$/.test(k)
  || /^(property_send|estimate_sheet|property_recommendation|viewing_invite)\//.test(k);

t("ボタンの意味: ボタン全体の行は 目的・送る情報／使う時（＋押す条件）／境目（線・竹内さんの決め・隣）を持つ・意味の赤が無い", () => {
  const whole = rows.filter((r) => r.row_kind === "button_only" || (r.row_kind === "catalog" && r.picker_value === null));
  assert.ok(whole.length >= 17, "ボタン全体の行");
  for (const r of whole) {
    assert.ok(r.meaning?.startsWith(MEANING_HEAD.purpose), `目的 ${r.key}`);
    assert.ok(r.meaning!.includes(MEANING_HEAD.info), `送る情報 ${r.key}`);
    assert.ok(r.when_use?.startsWith(MEANING_HEAD.when), `使う時 ${r.key}`);
    assert.ok(!r.red.includes("no_meaning") && !r.red.includes("no_sibling"), `意味の赤 ${r.key}`);
  }
  const ps = rowOf("property_send");
  assert.ok(ps.when_use!.includes(MEANING_HEAD.have) && ps.boundary!.includes(MEANING_HEAD.near) && ps.boundary!.startsWith(MEANING_HEAD.lines), "押す条件・隣・線");
  assert.ok(rowOf("condition_hearing").meaning!.includes(NO_STAFF_INFO), "スタッフだけが知る情報の無いボタンはそう書く");
  assert.ok(ps.meaning!.includes(`${MEANING_HEAD.template}${AIX_PICKERS.property_send.textType}`), "文の作り（テンプレートの出所＝画面の実物の textType）");
  assert.ok(!rowOf("property_search").meaning!.includes(MEANING_HEAD.template), "文を送らないボタンは文の作りなし");
  const est = rowOf("estimate_sheet");
  assert.ok(est.boundary!.includes(MEANING_HEAD.decided) && est.decision_ids.includes("56d334a6"), "竹内さんの答えの境目（aix-dict-card）と出所の id");
  const pcr = rowOf("property_check_result");
  assert.ok(pcr.when_use!.includes("【物件確認した（募集状況）】") && pcr.when_use!.includes("【確認した（条件・交渉）】"), "物件確認した は画面のボタン2つの押す条件");
  assert.ok(pcr.decision_ids.includes("a95995dd"));
  assert.ok(rowOf("followup_revive").decision_ids.includes("7ea3753e"), "目的の文の中の決めの id");
  for (const t2 of [...new Set(AIX_CATALOG.map((e) => e.aixType))]) assert.ok(buttonMeaningOf(t2)?.purpose, `コードの目的 ${t2}`);
  assert.equal(buttonMeaningOf("no_such_button"), null);
  assert.deepEqual(buttonMeaningCols("no_such_button"), { meaning: null, when_use: null, boundary: null, ids: [] });
});

t("ピッカーの意味: 5つのボタンの主のピッカーは 変わる事・兄弟との境目 を持つ／ほかは今まで通りで赤 no_sibling", () => {
  const pick = rows.filter((r) => r.row_kind === "catalog" && r.picker_value !== null);
  const top = pick.filter((r) => TOP5(r.key)), rest = pick.filter((r) => !TOP5(r.key));
  assert.equal(top.length, 23, "物件確認した（募集状況）7・物件ピックアップした 4・見積書送る 2・物件オススメ 6・内覧日調整 4");
  for (const r of top) {
    assert.ok(r.meaning?.startsWith(MEANING_HEAD.effect) && r.meaning.includes(MEANING_HEAD.info), `変わる事 ${r.key}`);
    assert.ok(r.boundary?.startsWith(MEANING_HEAD.sibling), `兄弟との境目 ${r.key}`);
    assert.ok(!r.red.includes("no_sibling"), `赤なし ${r.key}`);
  }
  for (const r of rest) {
    const e = AIX_REGISTRY_CATALOG.find((x) => x.key === r.key)!;
    assert.equal(r.meaning, e.staffOnly.trim() || null, `今まで通り ${r.key}`);
    assert.ok(r.red.includes("no_sibling"), `境目の無いピッカーは赤 ${r.key}`);
  }
  assert.deepEqual(pickerMeaningCols({ staffOnly: "", when: "使う時", lines: "線" }), { meaning: null, when_use: "使う時", boundary: "線", ids: [] }, "無い物は今まで通り");
});

t("兄弟との境目の形: 「〜＝こちら」が先・ほかの選び先が1つ以上・選び先の名前は兄弟のピッカー／別のボタン（→）／返信 に実在する（分かれ道が1列にならない）", () => {
  const names = new Set<string>([...Object.values(AIX_NAME_IN_TEXT).flat(), PROPERTY_INFO_BUTTON, "待ち合わせ"]);
  for (const e of AIX_CATALOG.filter((x) => x.picker && TOP5(x.key))) {
    const sib = e.sibling!;
    const sibs = AIX_CATALOG.filter((x) => x.aixType === e.aixType && x.picker && x.key !== e.key).flatMap((x) => [x.picker!.label, x.picker!.value]);
    const opts = (AIX_PICKERS[e.aixType]?.pickers ?? []).flatMap((p) => (p.options ?? []).flatMap((o) => [o.label, o.value]));
    const clauses = sib.split(/。/).flatMap((c) => c.split("／")).filter((c) => c.includes("＝"));
    const rhs = clauses.map((c) => c.slice(c.lastIndexOf("＝") + 1).replace(/（[^）]*）$/, "").replace(/ が先$/, "").trim());
    assert.ok(rhs[0]?.startsWith("こちら"), `先に こちら ${e.key}: ${rhs[0]}`);
    const others = rhs.filter((x) => !x.startsWith("こちら"));
    assert.ok(others.length >= 1, `ほかの選び先 ${e.key}`);
    for (const x of others) {
      const ok = x.includes("→") || x.includes("返信") || [...sibs, ...opts].some((n) => n === x || n.includes(x)) || [...names].some((n) => x.startsWith(n));
      assert.ok(ok, `選び先が実在しない ${e.key}: 「${x}」`);
    }
    assert.ok(e.effect && e.effect.length >= 10, `変わる事 ${e.key}`);
  }
});

t("竹内さんが確かめた印: 鍵ごとの KB の id が決めの id に入る（差し替えの口・空なら印なし）", () => {
  const rs = buildRegistryRows({ staff, owner, whys, nowMs, confirmed: { "estimate_sheet/single": { kb: "abcd1234", on: "2026-12-28" }, "property_recommendation/条件広げピックアップ": { kb: "abcd5678", on: "2026-12-28" } } });
  const none = buildRegistryRows({ staff, owner, whys, nowMs, confirmed: {} });
  const noneOf = (k: string) => { const r = none.find((x) => x.key === k); assert.ok(r, `行 ${k}`); return r; };
  const c1 = rs.find((r) => r.key === "estimate_sheet/single")!, c2 = rs.find((r) => r.key === "property_recommendation/条件広げピックアップ")!;
  assert.ok(c1.decision_ids.includes("abcd1234"));
  assert.ok(c1.meaning!.endsWith(`${MEANING_HEAD.confirmed}竹内さん 2026-12-28（abcd1234）`), "意味の欄に確かめた印（日と KB の id）");
  assert.equal(noneOf("property_recommendation/条件広げピックアップ").needs_owner_gold, true, "前提: お手本が足りない鍵");
  assert.equal(c2.needs_owner_gold, false, "確かめた鍵はお手本の不足を外す");
  assert.ok(!noneOf("estimate_sheet/single").decision_ids.includes("abcd1234"));
  assert.ok(!noneOf("estimate_sheet/single").meaning!.includes(MEANING_HEAD.confirmed));
});

t("竹内さんが確かめた印（2026-12-30・#1771 ④）: 問い5本の答えが既定の表に入る・ボタンごとに答えは1つ・答えで直した境目", () => {
  const keys = Object.keys(AIX_MEANING_CONFIRMED);
  assert.equal(keys.length, 27, "問い5本の鍵 27（ボタンの頭の行 4・ピッカー 23）");
  const rowKeys = new Set(rows.map((r) => r.key));
  for (const k of keys) {
    const c = AIX_MEANING_CONFIRMED[k];
    assert.ok(rowKeys.has(k), `表の行に無い鍵 ${k}`);
    assert.match(c.kb, /^[0-9a-f]{8}$/, `KB の id ${k}`);
    assert.match(c.on, /^2026-12-2[78]$/, `答えの日 ${k}`);
    const r = rowOf(k);
    assert.ok(r.decision_ids.includes(c.kb), `決めの id に入る ${k}`);
    assert.ok(r.meaning!.includes(`${MEANING_HEAD.confirmed}竹内さん ${c.on}（${c.kb}）`), `意味の欄に確かめた印 ${k}`);
    assert.equal(r.needs_owner_gold, false, `お手本の不足を外す ${k}`);
  }
  // 物件確認した の頭の行は 確認した（条件・交渉）と同じ1行＝付けない（問い 9fb916c5 は 物件確認した（募集状況）だけ）・問いに無い鍵は印なし
  assert.ok(!("property_check_result" in AIX_MEANING_CONFIRMED));
  assert.ok(!rowOf("property_check_result/mgmt_pet").meaning!.includes(MEANING_HEAD.confirmed), "問いに無い鍵は印なし");
  const byType = new Map<string, Set<string>>();
  for (const k of keys) { const t0 = k.split("/")[0]; byType.set(t0, (byType.get(t0) ?? new Set<string>()).add(AIX_MEANING_CONFIRMED[k].kb)); }
  assert.deepEqual([...byType.keys()].sort(), ["estimate_sheet", "property_check_result", "property_recommendation", "property_send", "viewing_invite"]);
  for (const [t0, ids] of byType) assert.equal(ids.size, 1, `ボタンごとに答えは1つ ${t0}`);
  // 答えで直した境目: 物件ピックアップした はお客様が自分で広げた後は 初回／新着（852ab37e）・物件確認した は満室と「他の部屋は？」の重なりで 別の部屋について確認した を使わない（3e5abad5）
  const widen = rowOf("property_send/widen").boundary!;
  assert.ok(widen.includes("お客様が自分で条件を広げた") && widen.includes("852ab37e"), "広げた時の分かれ目");
  assert.ok(!/お客様が条件を広げた＝こちら/.test(widen), "お客様が広げた時を こちら にしない");
  assert.ok(rowOf("property_send/normal").boundary!.includes("852ab37e"));
  assert.ok(rowOf("property_check_result/other_room_check").boundary!.includes("この重なりではこちらを使わない 3e5abad5"));
  assert.ok(rowOf("property_check_result/alternative").boundary!.includes("3e5abad5") && rowOf("property_check_result/unavailable").boundary!.includes("3e5abad5"));
});

// ─── #1771 ① 竹内さんの決めの対応表（aix-registry-decisions・2026-12-30・決めの id を「持つ」まで） ─────────────────
t("決めの対応表: 表の id がその行の決めの id に入る・差し替えの口・ほかの行と押した記録だけの鍵（extra）には付けない", () => {
  const rs = buildRegistryRows({ staff, owner, whys, nowMs, decisions: { "condition_hearing/generate": { kb: ["abcd1234"], on: "2026-12-30" }, foo_button: { kb: ["abcd5678"], on: "2026-12-30" } } });
  const none = buildRegistryRows({ staff, owner, whys, nowMs, decisions: {} });
  const of = (xs: ReadonlyArray<(typeof rows)[number]>, k: string) => { const r = xs.find((x) => x.key === k); assert.ok(r, `行 ${k}`); return r; };
  assert.ok(of(rs, "condition_hearing/generate").decision_ids.includes("abcd1234"));
  assert.ok(!rs.some((r) => r.key !== "condition_hearing/generate" && r.decision_ids.includes("abcd1234")), "ほかの行には入らない");
  assert.equal(of(rs, "foo_button").row_kind, "extra");
  assert.ok(!of(rs, "foo_button").decision_ids.includes("abcd5678"), "押した記録だけの鍵には付けない");
  assert.ok(!of(none, "condition_hearing/generate").decision_ids.includes("abcd1234"), "表が空なら入らない");
  // 既定の表: 全部の鍵の id がその行に入り、その行の赤 no_decision_id が外れる
  for (const [k, f] of Object.entries(AIX_REGISTRY_DECISIONS)) {
    const r = rowOf(k);
    for (const id of f.kb) assert.ok(r.decision_ids.includes(id), `決めの id に入る ${k} ${id}`);
    assert.ok(!r.red.includes("no_decision_id"), `赤が外れる ${k}`);
  }
});

t("決めの対応表の id の形: 8字の16進でない物は落とす・表に無い鍵と Object の名前の鍵は空", () => {
  const bad = { k: { kb: ["abcd123", "ABCD1234", "abcd12345", "zzzz1234", "", "0f0f0f0f"], on: "2026-12-30" } };
  assert.deepEqual(registryDecisionIdsOf("k", bad), ["0f0f0f0f"]);
  assert.deepEqual(registryDecisionIdsOf("no_such_key", bad), []);
  assert.deepEqual(registryDecisionIdsOf("toString", bad), [], "Object の名前の鍵で落ちない");
  const ids = buildRegistryRows({ staff, owner, whys, nowMs, decisions: { "condition_hearing/generate": bad.k } }).find((r) => r.key === "condition_hearing/generate")!.decision_ids;
  assert.ok(ids.includes("0f0f0f0f") && ids.every((x) => /^[0-9a-f]{8}$/.test(x)), "表の行にも形の悪い id は入らない");
  for (const [k, f] of Object.entries(AIX_REGISTRY_DECISIONS)) {
    assert.ok(f.kb.length >= 1, `空の並び ${k}`);
    for (const id of f.kb) assert.match(id, /^[0-9a-f]{8}$/, `id の形 ${k}`);
    assert.equal(new Set(f.kb).size, f.kb.length, `同じ id を2回書かない ${k}`);
    assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(f.on) && !Number.isNaN(Date.parse(f.on)), `見つけた日 ${k}`);
  }
});

t("決めの対応表の鍵: 一覧の鍵とボタンだけの行の鍵だけ（打ち間違い・消えたピッカーを止める）", () => {
  const real = rows.filter((r) => r.row_kind !== "extra").map((r) => r.key);
  assert.deepEqual(unknownRegistryDecisionKeys(real), []);
  assert.deepEqual(unknownRegistryDecisionKeys(real, { ...AIX_REGISTRY_DECISIONS, "nope/x": { kb: ["abcd1234"], on: "2026-12-30" } }), ["nope/x"]);
  assert.deepEqual(unknownRegistryDecisionKeys(real.filter((k) => k !== "phone_followup")), ["phone_followup"], "行が消えた鍵も止める");
});

t("決めの対応表で変わるのは決めの id と赤 no_decision_id だけ（意味の欄・数・ほかの赤は同じ＝判断は変えない）", () => {
  const none = buildRegistryRows({ staff, owner, whys, nowMs, isTest: (c) => c === "c-test", decisions: {} });
  assert.equal(none.length, rows.length);
  const strip = (x: (typeof rows)[number]) => ({ ...x, decision_ids: [], red: x.red.filter((c) => c !== "no_decision_id") });
  for (const r of rows) {
    const n = none.find((x) => x.key === r.key);
    assert.ok(n, `行 ${r.key}`);
    assert.deepEqual(strip(r), strip(n), `変わってはいけない欄 ${r.key}`);
  }
  assert.ok(Object.keys(AIX_REGISTRY_DECISIONS).some((k) => none.find((x) => x.key === k)!.red.includes("no_decision_id")), "表が無いと赤の行がある（表が効いている）");
});

t("ブレインの一覧（catalogBlockForBrain）は目的・変わる事・兄弟との境目を読まない（材料は1文字も変わらない）", () => {
  const scenes = [null, "property_share", "question", "cost", "viewing", "ack", "other", "conditions", "considering", "apply"] as const;
  const texts = AIX_CATALOG.flatMap((e) => [e.purpose, e.effect, e.sibling]).filter((x): x is string => !!x && x.length >= 12);
  assert.ok(texts.length >= 40);
  for (const sc of scenes) for (const env of [{}, { BRAIN_CATALOG_ALL_BUTTONS: "off" }, { BRAIN_AIX_CATALOG_MAP: "on", AIX_CATALOG_BOUNDARY_NOTES: "on", AIX_CATALOG_LEARNED: "on", AIX_NEW_PICKERS_1020: "on" }] as Array<Record<string, string>>) {
    const b = catalogBlockForBrain(sc as never, { env, includeAll: sc === null });
    for (const x of texts) assert.ok(!b.includes(x), `一覧に出た: ${x.slice(0, 20)}`);
  }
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
