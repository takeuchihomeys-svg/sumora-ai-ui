// 2026-12-01 作業員D（台帳 #878・関係の地図を統括へつなぐ配線）
// 実行: npx tsx app/lib/__tests__/relation-wire.test.ts
import assert from "node:assert/strict";
import type { LedgerEntry } from "../action-ledger";
import { relationWireOf, relationOn, relationStationAllowed, RELATION_SWITCHES, RELATION_PARTS, RELATION_STATIONS, type RelationPart } from "../relation-wire";
import { ourSideBlock } from "../conductor-our-side";
import { STAGED_SWITCHES } from "../switch-stage";
import { OWN_ROWS } from "../conductor-ownership";
import { SWITCH_TARGET_MARK } from "../../../scripts/lib/exam-snapshot-need";
import { CONDUCTOR_DUTY } from "../../../scripts/lib/conductor-duty";
import { RELATION_LINKS } from "../../../scripts/relation-subdivide";

const D = (d: number, h = 10) => new Date(Date.UTC(2026, 10, d, h)).toISOString();
const e = (o: Partial<LedgerEntry> & Pick<LedgerEntry, "kind" | "status" | "at">): LedgerEntry => ({ source: "aix_log", confidence: 3, evidence: "", detail: {}, ...o });
const entries: LedgerEntry[] = [
  e({ kind: "pickup_declared", status: "promised", at: D(1), fulfilledBy: 1 }),
  e({ kind: "properties_sent", status: "done", at: D(2), customerReactionAfter: "positive" }),
  e({ kind: "confirmation_promised", status: "promised", at: D(3), fulfilledBy: 3 }),
  e({ kind: "confirmation_reported", status: "done", at: D(8), customerReactionAfter: "concern" }),
  e({ kind: "estimate_declared", status: "promised", at: D(10), fulfilledBy: null }),
];
const msgs = [
  { sender: "staff", text: "お送りします", createdAt: D(2) },
  { sender: "customer", text: "ありがとうございます。初期費用はいくらですか？", createdAt: D(2, 11) },
  { sender: "staff", text: "確認します", createdAt: D(3) },
  { sender: "customer", text: "その後どうなりましたか？", createdAt: D(5) },
  { sender: "staff", text: "結果です", createdAt: D(8) },
  { sender: "customer", text: "審査は厳しいですか", createdAt: D(8, 12) },
];
const nowMs = Date.parse(D(16));
const ON = (ps: RelationPart[]) => Object.fromEntries(RELATION_PARTS.map((p) => [p, ps.includes(p)])) as Record<RelationPart, boolean>;

// 全部 off ＝何も出さない（数えもしない）
const off = relationWireOf({ entries, msgs, nowMs, on: ON([]) });
assert.deepEqual(off, { promiseTally: "", focusLine: "", marks: {} });

// ① 約束だけ: 開いた約束の行に付ける括弧書き・重点の1行は空
const p = relationWireOf({ entries, msgs, nowMs, on: ON(["promise"]) });
assert.equal(p.focusLine, "");
assert.equal(p.promiseTally, "（これまでの約束の数: 守った1・遅れ1・期日過ぎ1・まだ0）");
assert.equal(p.marks.relation_promise, p.promiseTally.length);
assert.equal(Object.keys(p.marks).join(), "relation_promise");

// ② 返事の速さだけ
const s = relationWireOf({ entries, msgs, nowMs, on: ON(["reply_speed"]) });
assert.ok(s.focusLine.startsWith("【関係の数（事実だけ）】返事の速さ: 中央"), s.focusLine);
assert.ok(!s.focusLine.includes("話題") && !s.focusLine.includes("催促") && !s.focusLine.includes("手の後"));
assert.equal(Object.keys(s.marks).join(), "relation_reply_speed");

// ③ 深い質問＋催促
const d = relationWireOf({ entries, msgs, nowMs, on: ON(["deep"]) });
assert.equal(d.focusLine, "【関係の数（事実だけ）】お客様の催促: 1回｜聞いてきた話題: 費用・審査");
assert.equal(Object.keys(d.marks).join(), "relation_deep");

// ④ 打った手と効き
const f = relationWireOf({ entries, msgs, nowMs, on: ON(["effect"]) });
assert.ok(f.focusLine.includes("手の後の反応: 物件を送った1回（進んだ1・止まった0・返事なし0）／確認の結果を伝えた1回（進んだ0・止まった1・返事なし0）"), f.focusLine);
assert.equal(Object.keys(f.marks).join(), "relation_effect");

// 全部 on: 事実だけ（何をせよ・高い低いの語は書かない）
const all = relationWireOf({ entries, msgs, nowMs, on: ON([...RELATION_PARTS]) });
assert.equal(Object.keys(all.marks).sort().join(), "relation_deep,relation_effect,relation_promise,relation_reply_speed");
for (const w of [/すべき|してください|しましょう|優先|高い|低い|良い|悪い/]) assert.ok(!w.test(all.focusLine + all.promiseTally), all.focusLine);

// こちら側の状態の塊: 渡さなければ1字も変わらない・渡せば「開いている約束」の行の後ろだけ
const osMsgs = [{ sender: "staff", text: "確認いたします。", created_at: D(15) }, { sender: "customer", text: "お願いします", created_at: D(15, 11) }];
const base = ourSideBlock({ msgs: osMsgs, aix: [], nowMs });
assert.equal(ourSideBlock({ msgs: osMsgs, aix: [], nowMs, promiseTally: "" }), base);
const withT = ourSideBlock({ msgs: osMsgs, aix: [], nowMs, promiseTally: p.promiseTally });
const bl = base.split("\n"), wl = withT.split("\n");
assert.equal(bl.length, wl.length);
const k = bl.findIndex((l) => l.startsWith("・開いている約束"));
assert.equal(wl[k], bl[k] + p.promiseTally);
assert.deepEqual(wl.filter((_, i) => i !== k), bl.filter((_, i) => i !== k));

// 駅の絞り（今は全部 null＝全部の番）・差し替えの形
for (const q of RELATION_PARTS) assert.equal(RELATION_STATIONS[q], null);
assert.equal(relationStationAllowed("deep", null), true);
const tbl = { promise: null, reply_speed: null, deep: new Set(["proposing"]), effect: null };
assert.equal(relationStationAllowed("deep", "proposing", tbl), true);
assert.equal(relationStationAllowed("deep", "pickup", tbl), false);
assert.equal(relationStationAllowed("deep", null, tbl), false);

// スイッチは既定 off（=on で入る）
for (const q of RELATION_PARTS) {
  assert.equal(relationOn(q, {}), false);
  assert.equal(relationOn(q, { [RELATION_SWITCHES[q].name]: "on" }), true);
}
// 名簿・印・部品の表・受け持ち表・つなぎの表と揃っている
for (const q of RELATION_PARTS) {
  const { name, mark } = RELATION_SWITCHES[q];
  assert.deepEqual(STAGED_SWITCHES.find((r) => r.name === name)?.defaultStage, { kind: "off" }, name);
  assert.equal(SWITCH_TARGET_MARK[name], mark);
  assert.ok(OWN_ROWS.some((r) => r.key === mark && r.mark === mark), mark);
  const link = RELATION_LINKS.find((l) => l.mark === mark);
  assert.ok(link, mark);
  assert.ok(CONDUCTOR_DUTY.find((r) => r.id === link!.foundation)?.partKeys?.includes(mark), `${link!.foundation} ${mark}`);
}
console.log("relation-wire: ok");
