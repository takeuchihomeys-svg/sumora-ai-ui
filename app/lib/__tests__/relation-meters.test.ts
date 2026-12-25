// 2026-11-30 作業員L（台帳 #878 ②信頼・④打った手と効き の数え方）
// 実行: npx tsx app/lib/__tests__/relation-meters.test.ts
import assert from "node:assert/strict";
import { buildActionLedger, type LedgerEntry, type LedgerMessage } from "../action-ledger";
import { trustMeterOf, actionEffectOf, actionSendsOf, reactionGroupOf, relationMeterLine, PROMISE_DUE_MS } from "../relation-meters";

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
assert.equal(relationMeterLine({ promises: { kept: 0, late: 0, overdue: 0, open: 0 }, watch: { kept: 0, open: 0 }, chases: 0, replyMedianMin: null, replyN: 0, deepTopics: [] }, []), "");

// 2026-11-30 本物の会話で照らした直し
// ① 同じ種類の約束を30分以内に言い直した（72dd34a6）＝1つ・② 新着の見張りの約束は期日なし（bfde8950）
const e2: LedgerEntry[] = [
  e({ kind: "pickup_declared", status: "promised", at: D(1, 9), fulfilledBy: 3 }),
  e({ kind: "pickup_declared", status: "promised", at: D(1, 9, ), fulfilledBy: 3 }),
  e({ kind: "pickup_declared", status: "promised", at: D(2), fulfilledBy: null, detail: { watch: true } }),
  e({ kind: "properties_sent", status: "done", at: D(9), customerReactionAfter: "none" }),
  e({ kind: "properties_sent", status: "done", at: D(9, 11), customerReactionAfter: "ack_only" }),
];
const m2 = [{ sender: "customer", text: "ご返答まだでしょうか❓", createdAt: D(5) }, { sender: "customer", text: "おそらく現状申し込み中の所はダメですか？", createdAt: D(6) }, { sender: "customer", text: "ありがとうございます", createdAt: D(9, 12) }];
const t2 = trustMeterOf({ entries: e2, msgs: m2, nowMs: Date.parse(D(10)) });
assert.deepEqual(t2.promises, { kept: 0, late: 1, overdue: 0, open: 0 }, "言い直しは1つ・8日で遅れ");
assert.deepEqual(t2.watch, { kept: 0, open: 1 });
assert.equal(t2.chases, 1, "催促を数える");
assert.deepEqual(t2.deepTopics, [], "申し込み中（物件の状態）は申込の問いではない");
// ③ 間にお客様の通が無い同じ種類の手は1回（反応は後の方）・その他も出す
const f2 = actionEffectOf({ entries: e2, msgs: m2 });
assert.deepEqual(f2.map((r) => [r.kind, r.n, r.moved, r.silent, r.other]), [["properties_sent", 1, 0, 0, 1]]);
const l2 = relationMeterLine(t2, f2);
assert.ok(l2.includes("新着の見張りの約束: 送った0・待っている1") && l2.includes("お客様の催促: 1回") && l2.includes("物件を送った1回（進んだ0・止まった0・返事なし0・その他1）"), l2);

// 2026-12-26 作業員W2（台帳 #878 ④・統括役の決め②「返事なしの誤りだけ消す・台帳 ⑦ の決まりは変えない」）:
//   本番の番の形をそのまま使う（RELATION_EFFECT_LINE で本番のブレインに届いた番の1つ・時刻の間と通の並びと手の種類と反応の種類だけ写し、文は作った物＝個人情報なし）:
//   AIX で物件を送った → 同じ AIX の続きの通が4分後に3通（台帳の窓 3分の外）→ 5分後にお客様の問い（本番は14字の問い・分け直すと question）。
{
  const J = (hm: string) => new Date(`2026-12-24T${hm}:00+09:00`).toISOString();
  const body = "🌟テスト荘A 101号室\n家賃7.0万円\n🌟テスト荘B 202号室\n家賃7.5万円\nお手隙の際にご査収ください😌！！";
  const lm: LedgerMessage[] = [
    { sender: "staff", text: body, createdAt: J("15:00"), isAix: true },
    { sender: "staff", text: "こちらもご確認ください", createdAt: J("15:04"), isAix: true },
    { sender: "staff", text: "よろしくお願いいたします🙇", createdAt: J("15:04"), isAix: true },
    { sender: "staff", text: "ご不明点があればお気軽にどうぞ", createdAt: J("15:04"), isAix: true },
    { sender: "customer", text: "2件目の初期費用はいくらですか？", createdAt: J("15:05") },
  ];
  const led = buildActionLedger({ recentAixRows: [{ aix_type: "property_send", created_at: J("15:00"), sent_at: J("15:00"), generated_text: body }], messages: lm, lastCustomerAt: J("15:05"), now: Date.parse(J("15:06")) });
  const mm = lm.map((m) => ({ sender: m.sender, text: m.text, createdAt: m.createdAt }));
  const sends = actionSendsOf({ entries: led.entries, msgs: mm, kind: "properties_sent" });
  assert.equal(sends.length, 1, JSON.stringify(led.entries.map((x) => [x.kind, x.status, x.at, x.customerReactionAfter])));
  // 前: 台帳 ⑦ は「お客様の通の前にスタッフの別の通（手から3分より後）」で none＝④は返事なしに数えていた
  assert.equal(sends[0].e.customerReactionAfter, "none");
  assert.equal(reactionGroupOf(sends[0].e.customerReactionAfter), "返事なし");
  // 後: 手の後の最初のお客様の通をこの手への反応に（台帳 ⑦ と同じ分け方）＝問い＝進んだ。台帳の反応はそのまま（書き換えない）
  assert.equal(sends[0].reaction, "question");
  assert.equal(sends[0].group, "進んだ");
  const fx3 = actionEffectOf({ entries: led.entries, msgs: mm });
  assert.deepEqual(fx3.map((r) => [r.kind, r.n, r.moved, r.stopped, r.silent, r.other, r.replyMedianMin]), [["properties_sent", 1, 1, 0, 0, 0, 5]]);
  assert.equal(led.entries.find((x) => x.kind === "properties_sent")?.customerReactionAfter, "none", "台帳 ⑦ の反応は書き換えない");
  // お客様の通がまだ無い時（送信の番が 15:04 の時点）は返事なしのまま
  const early = buildActionLedger({ recentAixRows: [{ aix_type: "property_send", created_at: J("15:00"), sent_at: J("15:00"), generated_text: body }], messages: lm.slice(0, 4), now: Date.parse(J("15:04")) });
  assert.deepEqual(actionEffectOf({ entries: early.entries, msgs: mm.slice(0, 4) }).map((r) => [r.kind, r.n, r.moved, r.silent]), [["properties_sent", 1, 0, 1]]);
  // 台帳が反応を付けた手はそのまま（前の組の止まった・進んだは変わらない）
  assert.deepEqual(actionSendsOf({ entries, msgs, kind: "confirmation_reported" }).map((s) => [s.reaction, s.group]), [["concern", "止まった"]]);
}
console.log("relation-meters ok 13");
