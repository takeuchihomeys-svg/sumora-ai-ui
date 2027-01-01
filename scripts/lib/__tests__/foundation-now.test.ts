// npx tsx scripts/lib/__tests__/foundation-now.test.ts
// 2027-01-01 作業員W1（台帳 #2248 ②・KB 76e13454）: 今強化している土台の一覧（純関数・作った行だけ・DB 0・LLM 0）
//   見る物（構造）: 「作った・出した」は移り（to_stage）の時刻で決める／移りの無い行は最初からその段で作った時刻で拾う／7日の外・dropped・
//   todo で作った行は入れない／1行に1つ（一番新しい移り）／並びは 頼み → P0/P1 の決め → 段0 → ほか（同じ印は新しい順）／
//   スイッチの段の出どころ（段の表・コードの既定・見えない）／行の形と頭の1行の数・max で切る
import assert from "node:assert/strict";
import { foundationNowLines, foundationNowOf, foundationMarkOf, foundationRowLine, headOfTitle, type FnEvent, type FnItem, type FnSwitchStage } from "../foundation-now";

let n = 0;
const t = (name: string, fn: () => void) => { fn(); n++; console.log(`ok ${n} ${name}`); };

const NOW = Date.parse("2027-01-01T14:00:00Z"); // 23:00 JST
const h = (hoursAgo: number) => new Date(NOW - hoursAgo * 3600_000).toISOString();
const item = (id: number, o: Partial<FnItem> = {}): FnItem => ({ id, title: `土台の題その番号 ${id}（竹内さん 01/01）`, stage: "built_off", origin: "found_gap", priority: 2, owner: "作業員W1", switch_name: null, kb_ids: null, created_at: h(24 * 30), ...o });
const kbP = new Map<string, number | null>([["aaaaaaaa", 1], ["bbbbbbbb", 2], ["cccccccc", 0]]);
const sw = (name: string): FnSwitchStage => (name === "X_ON" ? { stage: "pct:10", src: "override" } : name === "X_CODE" ? { stage: "off", src: "code_default" } : { stage: "?", src: "none" });

const events: FnEvent[] = [
  { item_id: 1, at: h(2), to_stage: "built_off" },
  { item_id: 2, at: h(30), to_stage: "on" },
  { item_id: 3, at: h(5), to_stage: "passed" },
  { item_id: 4, at: h(24 * 8), to_stage: "built_off" }, // 7日の外
  { item_id: 5, at: h(3), to_stage: "built_off" }, // 今 dropped
  { item_id: 6, at: h(50), to_stage: "testing" }, // 段が違う
  { item_id: 7, at: h(40), to_stage: "built_off" },
  { item_id: 7, at: h(1), to_stage: "on" }, // 同じ行の新しい方
  { item_id: 1, at: h(1.5), to_stage: "built_off", from_stage: "built_off", kind: "assign" }, // 持ち主の付け替えは入れない
  { item_id: 12, at: h(7), to_stage: "built_off", from_stage: "built_off", kind: "stage" }, // 同じ段で足した
  { item_id: 13, at: h(7), to_stage: "on", from_stage: "on", kind: "note" }, // 出来事の記録は入れない
];
const items: FnItem[] = [
  item(1), item(2, { origin: "owner_request", stage: "on", switch_name: "X_ON" }), item(3, { kb_ids: ["aaaaaaaa-1234"], stage: "testing" }),
  item(4), item(5, { stage: "dropped" }), item(6, { stage: "testing" }), item(7, { priority: 0, stage: "on", switch_name: "X_CODE" }),
  item(8, { created_at: h(6), stage: "built_off", kb_ids: ["cccccccc"] }), // 移りなし・作った時から
  item(9, { created_at: h(6), stage: "todo" }), // todo で作った
  item(10, { created_at: h(24 * 9), stage: "on" }), // 7日より前に作った
  item(11, { created_at: h(4), stage: "on", switch_name: "X_NONE" }),
  item(12), item(13, { stage: "on" }),
];
const rows = foundationNowOf({ events, items, kbP, switchStageOf: sw, nowMs: NOW });

t("入る行: 移りの 1・2・3・7 と作った時からの 8・11（7日の外・dropped・testing への移り・todo で作った・古く作った は入れない）", () => {
  assert.deepEqual(rows.map((r) => r.id).sort((a, b) => a - b), [1, 2, 3, 7, 8, 11, 12]);
  assert.equal(rows.find((r) => r.id === 1)!.movedAt, h(2), "持ち主の付け替え（assign）は移りにしない");
  assert.equal(rows.find((r) => r.id === 12)!.how, "again");
  assert.ok(foundationRowLine(rows.find((r) => r.id === 12)!).includes("作った（off）（同じ段で足した）"));
  assert.deepEqual(rows.filter((r) => r.how === "created").map((r) => r.id).sort(), [11, 8].sort());
});

t("1行に1つ・一番新しい移り（7 は on）", () => {
  const r7 = rows.find((r) => r.id === 7)!;
  assert.equal(r7.moved, "on");
  assert.equal(r7.movedAt, h(1));
});

t("並び: 頼み → P0/P1 の決め → 段0 → ほか・同じ印は新しい順", () => {
  assert.deepEqual(rows.map((r) => [r.id, r.mark]), [[2, "owner_request"], [3, "decision"], [8, "decision"], [7, "p0"], [1, "other"], [11, "other"], [12, "other"]]);
});

t("印の決まり: 頼みが先・KB の P0/P1 は決め・P2 だけは決めにしない", () => {
  assert.equal(foundationMarkOf({ origin: "owner_request", priority: 3, kb_ids: null }, kbP), "owner_request");
  assert.equal(foundationMarkOf({ origin: "found_gap", priority: 2, kb_ids: ["bbbbbbbb"] }, kbP), "other");
  assert.equal(foundationMarkOf({ origin: "found_gap", priority: 0, kb_ids: ["bbbbbbbb"] }, kbP), "p0");
  assert.equal(foundationMarkOf({ origin: null, priority: null, kb_ids: ["cccccccc-x"] }, kbP), "decision");
});

t("スイッチの段の出どころと行の形（今の段が移りと違えば「今」）", () => {
  const l2 = foundationRowLine(rows.find((r) => r.id === 2)!);
  assert.ok(l2.startsWith("- #2 [頼み] 出した（on） 12/31 17:00・作業員W1｜土台の題その番号 2｜X_ON＝pct:10（段の表）"), l2);
  const l3 = foundationRowLine(rows.find((r) => r.id === 3)!);
  assert.ok(l3.includes("試験を通った") && l3.includes("・今 testing") && l3.includes("KB aaaaaaaa P1"), l3);
  assert.ok(foundationRowLine(rows.find((r) => r.id === 7)!).includes("X_CODE＝off（コードの既定）"));
  assert.ok(foundationRowLine(rows.find((r) => r.id === 11)!).includes("X_NONE＝?（env だけ・本番の段は見えない）"));
  assert.ok(foundationRowLine(rows.find((r) => r.id === 8)!).includes("作った（off）（作った時から）"));
});

t("頭の1行の数・max で切る・空の時の1行", () => {
  const ls = foundationNowLines(rows, { max: 2 });
  assert.ok(ls[0].includes("作った・出した 7本＝作った（off） 3・出した（on） 3・試験を通った 1・頼み 1・決め 2・段0 1"), ls[0]);
  assert.ok(ls[0].includes("移り work_item_events の to_stage 4・同じ段で足した 1・最初からその段で作った行 2"), ls[0]);
  assert.equal(ls.length, 4);
  assert.ok(ls[3].includes("ほか 5本"));
  const empty = foundationNowLines([]);
  assert.equal(empty.length, 2);
  assert.ok(empty[1].includes("行なし"));
});

t("題の一言: 「（」の前・長ければ切る・短い頭は切らない", () => {
  assert.equal(headOfTitle("記憶違いを防ぐ土台: 報告に使う印（竹内さん 01/01）"), "記憶違いを防ぐ土台: 報告に使う印");
  assert.equal(headOfTitle("短い（a）の題"), "短い（a）の題");
  assert.equal(headOfTitle("あ".repeat(80)).length, 60);
});

t("入力を書き換えない", () => {
  const ev = JSON.stringify(events), it = JSON.stringify(items);
  foundationNowOf({ events, items, kbP, switchStageOf: sw, nowMs: NOW });
  assert.equal(JSON.stringify(events), ev);
  assert.equal(JSON.stringify(items), it);
});

console.log(`foundation-now: ${n} 件 OK`);
