// scripts/lib/__tests__/pillar-rules.test.ts — 柱の今と次の行に作業の前に読む決まりを付ける決まりの試験（台帳 #1881 ③・KB 931ffc7f・07f2cbfa）
import assert from "node:assert/strict";
import { pillarHeads, rulesMarkedAt, rulesFresh, rulesNote, headsWithoutRules, RULES_MARK, type HeadRow } from "../pillar-rules";
import { rulesLine } from "../pillar-rules-run";
import { IMPROVE_FLOW_BOTTLENECKS, MECHANISM_PARTS, type FlowFacts } from "../improve-flow-bottlenecks";

let ok = 0;
const t = (name: string, fn: () => void) => { fn(); ok++; void name; };
const NOW = Date.parse("2026-12-26T10:00:00Z"); // JST 12/26 19:00
const R = (id: number, parent: number, order: number | null, x: Partial<HeadRow> = {}): HeadRow => ({ id, title: `行 ${id}`, stage: "todo", parent_id: parent, pillar_order: order, next_step: null, ...x });

t("今と次: 柱ごとに直下の子を並びの小さい順（無い物は後ろ・同じなら id）・閉じた物は除く・柱ごとに3本まで", () => {
  const rows = [R(5, 1, 2), R(3, 1, 0, { stage: "done" }), R(4, 1, 1), R(9, 1, null), R(6, 1, 2), R(7, 2, 100), R(8, 2, 0, { stage: "on" }), R(10, 3, 0, { parent_id: 99 })];
  const hs = pillarHeads(rows, [1, 2]);
  assert.deepEqual(hs.map((h) => [h.pillar, h.row.id, h.rank]), [[1, 4, 0], [1, 5, 1], [1, 6, 2], [2, 7, 0]]);
});

t("印の時刻: 一番新しい印を今に近い年で読む・印が無ければ null・7日を過ぎたら古い・未来の印は信じない", () => {
  const s = `前の続き\n[12/20 07:10 ${RULES_MARK}] P1 aaaaaaaa 決め\n[12/25 07:05 ${RULES_MARK}] P1 bbbbbbbb 決め`;
  assert.equal(rulesMarkedAt(s, NOW), Date.parse("2026-12-24T22:05:00Z"));
  assert.equal(rulesMarkedAt("印なし", NOW), null);
  assert.ok(rulesFresh(s, NOW));
  assert.ok(!rulesFresh(`[12/18 07:00 ${RULES_MARK}] P1 x`, NOW), "8日前は古い");
  assert.ok(!rulesFresh(`[12/28 07:00 ${RULES_MARK}] P1 x`, NOW), "先の日付は付けた事にしない");
  assert.equal(rulesMarkedAt(`[01/02 07:00 ${RULES_MARK}] P1 x`, Date.parse("2027-01-03T00:00:00Z")), Date.parse("2027-01-01T22:00:00Z"), "年をまたいでも今に近い年");
});

t("付ける1行: P0 の別枠を先・P0/P1 だけ・同じ id は1回・題の【…】を外す・5本まで・何も無ければ付けない", () => {
  const hits = [
    { id: "cccccccc-1", title: "【決定】P1 の決め C", priority: 1 },
    { id: "dddddddd-1", title: "【汎用】P2 の知恵", priority: 2 },
    { id: "aaaaaaaa-1", title: "【絶対・最優先】根本的に考えて強化する", priority: 0, pinned: true },
    { id: "cccccccc-1", title: "【決定】P1 の決め C（重なり）", priority: 1 },
    ...Array.from({ length: 6 }, (_, i) => ({ id: `e${i}eeeeee-1`, title: `決め E${i}`, priority: 1 })),
  ];
  const n = rulesNote(hits, "12/27 07:10")!;
  assert.match(n, /^\[12\/27 07:10 作業の前に読む決まり（RAG・#1881 ③）\] ★P0 aaaaaaaa 根本的に考えて強化する／P1 cccccccc P1 の決め C／/);
  assert.ok(!n.includes("dddddddd"), "P2 は入れない");
  assert.equal((n.match(/cccccccc/g) ?? []).length, 1);
  assert.equal(n.split("／").length, 5);
  assert.equal(rulesNote([{ id: "dddddddd", title: "P2", priority: 2 }], "12/27 07:10"), null);
  assert.ok(rulesFresh(n, Date.parse("2026-12-26T23:00:00Z")), "付けた1行は自分の印として読める");
});

t("流れの点検 pillar_head_rules: 今の行（rank 0）だけを見る・印が無い今は赤・全部ある＝緑・読めない＝？／部品④ に結ぶ", () => {
  const fresh = `[12/26 07:00 ${RULES_MARK}] P1 x`;
  const hs = pillarHeads([R(1, 1, 0, { next_step: fresh }), R(2, 1, 1), R(3, 2, 0)], [1, 2]);
  assert.deepEqual(headsWithoutRules(hs, NOW), [{ pillar: 2, id: 3 }], "次の行（rank 1）の印は見ない");
  const row = IMPROVE_FLOW_BOTTLENECKS.find((r) => r.id === "pillar_head_rules")!;
  const f = (x: Partial<FlowFacts>) => ({ nowMs: NOW, ...x }) as FlowFacts;
  assert.equal(row.ledgerItem, 1881);
  assert.equal(row.judge(f({ headRules: null })).state, "unknown");
  assert.equal(row.judge(f({ headRules: { heads: 9, missing: [] } })).state, "ok");
  const b = row.judge(f({ headRules: { heads: 9, missing: [{ pillar: 1776, id: 1835 }] } }));
  assert.equal(b.state, "bad"); assert.match(b.why, /決まりの無い今の行 1本（#1835（柱 #1776））/);
  assert.ok(MECHANISM_PARTS.find((p) => p.no === "④")!.rows.includes("pillar_head_rules"));
  assert.match(rulesLine({ heads: 27, marked: [1835, 1793], fresh: 20, empty: 5 }), /柱の今と次 27行）: 付けた 2（#1835・#1793）・7日以内に付けてある 20・P0\/P1 が引けなかった 5/);
});

console.log(`pillar-rules（作業の前に読む決まり）: ok ${ok}`);
