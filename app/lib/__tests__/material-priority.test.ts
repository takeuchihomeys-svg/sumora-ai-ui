// 台帳 #747 MATERIAL_PRIORITY（作業員L 11/26）
import assert from "node:assert/strict";
import { materialPriorityMode, pickFirstKeys, applyMaterialPriority, materialPriorityDigest, materialPriorityMeasures, USED_MARKERS } from "../material-priority";

assert.equal(materialPriorityMode({}), "shadow", "既定 shadow（11/26 統括役の決め・記録だけ）");
assert.equal(materialPriorityMode({ MATERIAL_PRIORITY: "off" }), "off");
assert.equal(materialPriorityMode({ MATERIAL_PRIORITY: "shadow" }), "shadow");
assert.equal(materialPriorityMode({ MATERIAL_PRIORITY: "on" }), "on");

// 入口の答えが無い番は選ばない（今の並び）
assert.deepEqual(pickFirstKeys({ focus: null, saysAix: false, hasStation: true, available: ["station_state"] }).keys, []);
// AIX の番と見た・約束を果たす重点 → 確認の約束の流れが先
assert.deepEqual(pickFirstKeys({ focus: "promise_keep", saysAix: true, hasStation: false, available: ["now_fulfillable", "check_promise_flow", "topic_state"] }).keys, ["check_promise_flow", "now_fulfillable"]);
// 締めの重点・駅あり → 駅の今の状態と逆算の計画（無い行は飛ばす・3つまで）
assert.deepEqual(pickFirstKeys({ focus: "close", saysAix: false, hasStation: true, available: ["station_state", "now_fulfillable", "ack_confirm"] }).keys, ["station_state", "now_fulfillable"]);
assert.equal(pickFirstKeys({ focus: "answer", saysAix: true, hasStation: true, available: ["check_promise_flow", "now_fulfillable", "info_fill", "station_state"] }).keys.length, 3);

// 並べ替え: 選んだ行を先頭の塊へ（中身は変えない・残りは今の順）
const cs = "【状況】A\n\n今果たせる: X\n\n【話題】T";
const route = "地図の文\n【この駅の今の状態】S";
const blocks = [{ key: "now_fulfillable", text: "今果たせる: X", from: "cs" as const }, { key: "station_state", text: "【この駅の今の状態】S", from: "route" as const }, { key: "topic_state", text: "【話題】T", from: "cs" as const }];
const r = applyMaterialPriority({ cs, route, blocks, keys: ["station_state", "now_fulfillable"], why: "重点 close・駅あり" });
assert.deepEqual(r.moved, ["station_state", "now_fulfillable"]);
assert.ok(r.cs.startsWith("【まず見る（統括の入口の読み: 重点 close・駅あり）】\n【この駅の今の状態】S\n今果たせる: X\n\n"));
assert.ok(r.cs.includes("【状況】A") && r.cs.includes("【話題】T") && r.cs.indexOf("【状況】A") < r.cs.indexOf("【話題】T"));
assert.equal((r.cs.match(/今果たせる: X/g) ?? []).length, 1);
assert.ok(!r.route.includes("【この駅の今の状態】S") && r.route.includes("地図の文"));
// 見つからない行は動かさない・何も動かなければ元のまま
const r2 = applyMaterialPriority({ cs, route, blocks: [{ key: "ack_confirm", text: "無い行", from: "cs" }], keys: ["ack_confirm"], why: "" });
assert.equal(r2.cs, cs); assert.equal(r2.route, route); assert.deepEqual(r2.moved, []);
// 「この順で決めよ」とは書かない（道を引っぱらない）
assert.ok(!/決め|判断せよ|従/.test(r.cs.split("\n")[0]));

// 記録と物差し
assert.equal(materialPriorityDigest({ mode: "off", ready: true, keys: ["a"], moved: [] }), null);
const dg = materialPriorityDigest({ mode: "on", ready: true, keys: ["check_promise_flow", "now_fulfillable"], moved: ["check_promise_flow"] });
assert.equal(dg, "mp-v2|o|r|check_promise_flow,now_fulfillable|check_promise_flow");
const ms = materialPriorityMeasures([{ mpr: dg, aix: "property_check_result" }, { mpr: "mp-v2|s|-||" }, { ci: "x" }]);
assert.deepEqual(ms, { picked: 2, ready: 1, headShare: 50, used: 2, usedOf: 2 });
// 2026-11-26 作業員A: 使った目印（場面で分ける・探す約束の後のお礼・逆算の計画）
assert.equal(USED_MARKERS.check_promise_flow({ cpf: "a", aix: "property_check_result" }), true);
assert.equal(USED_MARKERS.check_promise_flow({ cpf: "q", aix: "" }), true);
assert.equal(USED_MARKERS.check_promise_flow({ cpf: "q", aix: "property_check_result" }), false);
assert.equal(USED_MARKERS.pickup_promise_flow({ ppf: "r", aix: "property_send" }), true);
assert.equal(USED_MARKERS.pickup_promise_flow({ ppf: "n", aix: "property_send" }), true); // 2027-01-02 統括役: 候補の記録が無い番も物件の AIX（竹内さん 12/31・4caa9324）
assert.equal(USED_MARKERS.pickup_promise_flow({ ppf: "n", aix: "" }), false);
assert.equal(USED_MARKERS.pickup_promise_flow({ aix: "" }), null);
assert.equal(USED_MARKERS.route_backplan({ bpn: "estimate", aix: "estimate_sheet" }), true);
assert.equal(USED_MARKERS.route_backplan({ bpn: "estimate", aix: "viewing_invite" }), false);
assert.equal(USED_MARKERS.route_backplan({ bpn: "estimate", aix: "" }), null);
assert.equal(USED_MARKERS.station_state({}), null);
assert.deepEqual(pickFirstKeys({ focus: "promise_keep", saysAix: true, hasStation: false, available: ["now_fulfillable", "pickup_promise_flow", "check_promise_flow"] }).keys, ["check_promise_flow", "pickup_promise_flow", "now_fulfillable"]);
console.log("material-priority ok 21+11");
// 配線（brain-core・brain-layers）: 行を控える・off は控えるだけ・記録の欄
import { readFileSync } from "node:fs";
import { join } from "node:path";
const core = readFileSync(join(__dirname, "../brain-core.ts"), "utf8"), layers = readFileSync(join(__dirname, "../brain-layers.ts"), "utf8");
for (const k of ["check_promise_flow", "ack_confirm", "pickup_why", "now_fulfillable", "topic_state", "info_fill", "station_state"]) assert.ok(core.includes(`materialBlocks.push({ key: "${k}"`), `控えが無い: ${k}`);
assert.ok(/if \(mpMode !== "off" && intakeP && materialBlocks\.length\)/.test(core), "off の時は何もしない");
assert.ok(/mpMode === "on" && pick\.keys\.length\) \{ const r = mp\.applyMaterialPriority/.test(core), "並べ替えは on の時だけ");
assert.ok(/materialPriorityDigest\(meta\.material_priority/.test(layers), "digest.mpr");
console.log("material-priority wiring ok 10");

// 2026-12-16 作業員W3（#747・MATERIAL_PRIORITY_SHADOW_LATE 既定 off）: shadow の後追いの選び（記録だけ）
{
  const { fillLatePick, materialPriorityShadowLateOn, materialPriorityDigest: dig, priorityHitsOf } = require("../material-priority") as typeof import("../material-priority");
  assert.equal(materialPriorityShadowLateOn({}), false, "既定 off");
  assert.equal(materialPriorityShadowLateOn({ MATERIAL_PRIORITY_SHADOW_LATE: "on" }), true);
  const avail = ["check_promise_flow", "now_fulfillable", "station_state", "topic_state"];
  const mk = (): { mode: "shadow" | "on"; ready: boolean; late?: boolean; keys: string[]; moved: string[]; why: string } => ({ mode: "shadow", ready: false, keys: [], moved: [], why: "入口の答えが無い" });
  // 本番の形「mp-v2|s|-||」（30日 602 のうち 600）→ 後から答えが来れば選ぶ
  const r = mk();
  assert.equal(dig(r), "mp-v2|s|-||");
  assert.equal(fillLatePick(r, "promise_keep", { saysAix: false, hasStation: true, available: avail }), true);
  assert.deepEqual(r.keys, ["check_promise_flow", "now_fulfillable", "station_state"]);
  assert.deepEqual(r.moved, [], "後追いは動かさない（材料は変えない）");
  assert.equal(dig(r), "mp-v2|s|l|check_promise_flow,now_fulfillable,station_state|");
  // 同じ選び方: 間に合った時の pickFirstKeys と同じキー
  assert.deepEqual(r.keys, pickFirstKeys({ focus: "promise_keep", saysAix: false, hasStation: true, available: avail }).keys);
  // 何もしない場合: on の行・間に合った行・選び済み・答えが無い
  const on = { ...mk(), mode: "on" as const }; assert.equal(fillLatePick(on, "answer", { saysAix: false, hasStation: false, available: avail }), false);
  const rd = { ...mk(), ready: true }; assert.equal(fillLatePick(rd, "answer", { saysAix: false, hasStation: false, available: avail }), false);
  const none = mk(); assert.equal(fillLatePick(none, null, { saysAix: false, hasStation: false, available: avail }), false); assert.equal(dig(none), "mp-v2|s|-||");
  assert.equal(fillLatePick(null, "answer", { saysAix: false, hasStation: false, available: avail }), false);
  // 物差し: 後追いの行は shadow の当たりの数えに入る（l でも keys があれば番に数える）
  const h = priorityHitsOf([{ conv: "c", at: "2026-12-16T00:00:00Z", digest: { mpr: dig(r) }, takeuchiAix: "property_check_result" }]);
  assert.equal(h.turns, 1, "後追いの行も番に数える");
  // 配線: brain-core は既存の行の末尾につなぐ（行を足さない）・shadow で入口が間に合わない時だけ・材料の文は触らない
  assert.ok(/ mp\.shadowLatePick\(materialPriorityRec, intakeP, materialBlocks, !!applyRouteText\.trim\(\)\);/.test(core), "brain-core は1呼び出しだけ（TS2563）");
  assert.ok(!/fillLatePick[^\n]*(customerStateBlockText|applyRouteText) =/.test(core), "後追いは材料の文を書き換えない");
  // 1呼び出しの関数: off は何もしない・on は答えが来たら選ぶ（非同期）
  void (async () => {
    const { shadowLatePick } = require("../material-priority") as typeof import("../material-priority");
    const blocks = avail.map((key) => ({ key, text: "x", from: "cs" as const }));
    const ans = Promise.resolve({ answer: { focus_read: { focus: "answer" }, roles: [], todos: [] } });
    const a = mk(); shadowLatePick(a, ans, blocks, false, {}); await ans; await new Promise((r) => setTimeout(r, 50)); assert.deepEqual(a.keys, [], "off は何もしない");
    const b = mk(); shadowLatePick(b, ans, blocks, false, { MATERIAL_PRIORITY_SHADOW_LATE: "on" }); await new Promise((r) => setTimeout(r, 200)); assert.ok(b.keys.length > 0 && b.late === true, "on は後追いで選ぶ");
    const c = mk(); shadowLatePick(c, Promise.reject(new Error("x")), blocks, false, { MATERIAL_PRIORITY_SHADOW_LATE: "on" }); await new Promise((r) => setTimeout(r, 20)); assert.deepEqual(c.keys, [], "入口の失敗は投げない");
    console.log("material-priority shadow-late ok 18");
  })().catch((e) => { console.error(e); process.exit(1); });
}
