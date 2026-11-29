// 2026-11-30 作業員L（台帳 #878 ②信頼・④打った手と効き の数え方）
// 実行: npx tsx app/lib/__tests__/relation-meters.test.ts
import assert from "node:assert/strict";
import type { LedgerEntry } from "../action-ledger";
import { trustMeterOf, actionEffectOf, reactionGroupOf, relationMeterLine, PROMISE_DUE_MS } from "../relation-meters";

const D = (d: number, h = 10) => new Date(Date.UTC(2026, 10, d, h)).toISOString();
const e = (o: Partial<LedgerEntry> & Pick<LedgerEntry, "kind" | "status" | "at">): LedgerEntry => ({ source: "aix_log", confidence: 3, evidence: "", detail: {}, ...o });

// 約束: 0 は1日で果たした（守った）・2 は5日で果たした（遅れ）・4 は果たさず6日（期日過ぎ）・5 は果たさず1日（まだ）
const entries: LedgerEntry[] = [
  e({ kind: "pickup_declared", status: "promised", at: D(1), fulfilledBy: 1 }),
  e({ kind: "properties_sent", status: "done", at: D(2), customerReactionAfter: "positive" }),
  e({ kind: "confirmation_promised", status: "promised", at: D(3), fulfilledBy: 3 }),
  e({ kind: "confirmation_reported", status: "done", at: D(8), customerReactionAfter: "concern" }),
  e({ kind: "estimate_declared", status: "promised", at: D(10), fulfilledBy: null }),
  e({ kind: "pickup_declared", status: "promised", at: D(15), fulfilledBy: null }),
  e({ kind: "properties_sent", status: "done", at: D(15, 12), customerReactionAfter: "none" }),
];
const msgs = [
  { sender: "staff", text: "お送りします", createdAt: D(2) },
  { sender: "customer", text: "ありがとうございます。初期費用はいくらですか？", createdAt: D(2, 11) },
  { sender: "staff", text: "確認します", createdAt: D(3) },
  { sender: "staff", text: "続き", createdAt: D(3, 11) },
  { sender: "customer", text: "審査は厳しいですか", createdAt: D(3, 13) },
  { sender: "customer", text: "初期費用もう一度教えて", createdAt: D(4) },
  { sender: "customer", text: "内覧したいです", createdAt: D(5) }, // 問いではない＝話題に数えない
  { sender: "staff", text: "結果です", createdAt: D(8) },
  { sender: "customer", text: "うーん高いですね", createdAt: D(8, 12) },
];
const now = Date.parse(D(16));
const t = trustMeterOf({ entries, msgs, nowMs: now });
assert.deepEqual(t.promises, { kept: 1, late: 1, overdue: 1, open: 1 });
// こちらの最後の通→お客様: 60分・(3,11)→(3,13)=120分・(8)→(8,12)=120分
assert.equal(t.replyN, 3);
assert.equal(t.replyMedianMin, 120);
assert.deepEqual(t.deepTopics, ["費用", "審査"]);
assert.ok(PROMISE_DUE_MS === 3 * 86_400_000);

// 反応の分け
assert.equal(reactionGroupOf("positive"), "進んだ");
assert.equal(reactionGroupOf("decline"), "止まった");
assert.equal(reactionGroupOf("none"), "返事なし");
assert.equal(reactionGroupOf(undefined), "返事なし");
assert.equal(reactionGroupOf("ack_only"), "その他");

const fx = actionEffectOf({ entries, msgs });
assert.deepEqual(fx.map((r) => [r.kind, r.n, r.moved, r.stopped, r.silent]), [["properties_sent", 2, 1, 0, 1], ["confirmation_reported", 1, 0, 1, 0]]);
assert.equal(fx[0].replyMedianMin, 60);
assert.equal(fx[1].replyMedianMin, 120);

const line = relationMeterLine(t, fx);
assert.ok(line.startsWith("【関係の数（事実だけ）】約束: 守った1・遅れ1・期日過ぎ1・まだ1"), line);
assert.ok(line.includes("返事の速さ: 中央2時間（直近3回）"), line);
assert.ok(line.includes("聞いてきた話題: 費用・審査"), line);
assert.ok(line.includes("物件を送った2回（進んだ1・止まった0・返事なし1）"), line);
assert.ok(!/すべき|しましょう|して下さい|ください/.test(line), "何をするかは書かない");
assert.equal(relationMeterLine({ promises: { kept: 0, late: 0, overdue: 0, open: 0 }, replyMedianMin: null, replyN: 0, deepTopics: [] }, []), "");
console.log("relation-meters ok 5");
