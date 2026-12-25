// scripts/lib/__tests__/rule-vs-brain.test.ts — 古い決め打ちとブレインの毎晩の表（#1644・2026-12-24 作業員W2）
//   構造を見る: 実際の一手の窓（1分前〜次のお客様の発言か12時間）・同じ番は最後の判断だけ・生の一手が無い番は数えない・家族と細かい型の両方・
//   最終の点検は下書きを元に送った番だけ・候補の線（数・比・差・竹内さん本人で逆でない・安全の決定論は外す）・表の自己点検が悪い入力を止める。
//   実行: npx tsx scripts/lib/__tests__/rule-vs-brain.test.ts
import assert from "node:assert/strict";
import {
  actOf, staffMoveOf, lastPerTurn, ruleKeyOf, tallyDecisions, tallyFinalCheck, demoteCandidates, candidateTitle, tableProblems, CAND,
  type DecisionRowLite, type MsgLite, type AixLite, type Tally, type FcTally,
} from "../rule-vs-brain";
import { readFileSync } from "node:fs";
import { join } from "node:path";

let ok = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; } catch (e) { console.error(`✗ ${name}`); throw e; } };
const T0 = Date.parse("2026-12-20T10:00:00Z");
const iso = (ms: number) => new Date(ms).toISOString();

t("一手の名の揃え: 空・reply・null は返信・property_recommendation は property_send", () => {
  assert.equal(actOf(null), "reply"); assert.equal(actOf("reply"), "reply"); assert.equal(actOf("null"), "reply");
  assert.equal(actOf("property_recommendation"), "property_send"); assert.equal(actOf("estimate_sheet"), "estimate_sheet");
});
t("実際の一手の窓: 1分前から・次のお客様の発言まで（12時間より前なら）・押した AIX が先・無ければ手打ち＝返信・竹内さん本人", () => {
  const c = "c1";
  const msgs: MsgLite[] = [
    { conversation_id: c, sender: "staff", created_at: iso(T0 - 30_000), staff_writer: "takeuchi" },
    { conversation_id: c, sender: "customer", created_at: iso(T0 + 3_600_000) },
    { conversation_id: c, sender: "staff", created_at: iso(T0 + 4_000_000), staff_writer: "staff" },
  ];
  const aix: AixLite[] = [{ conversation_id: c, aix_type: "property_recommendation", created_at: iso(T0 + 5_000_000) }];
  const m = staffMoveOf(T0, msgs, aix);
  assert.equal(m.act, "reply", "AIX は次のお客様の発言の後＝窓の外"); assert.equal(m.typed, 1); assert.equal(m.takeuchi, true);
  const m2 = staffMoveOf(T0, msgs.slice(0, 1), [{ conversation_id: c, aix_type: "estimate_sheet", created_at: iso(T0 + 60_000) }]);
  assert.equal(m2.act, "estimate_sheet", "押した AIX が先");
  assert.equal(staffMoveOf(T0, [], [{ conversation_id: c, aix_type: "x", created_at: iso(T0 - 120_000) }]).act, "nothing", "2分前は窓の外");
  assert.equal(staffMoveOf(T0, [], [{ conversation_id: c, aix_type: "x", created_at: iso(T0 + 13 * 3_600_000) }]).act, "nothing", "12時間より後は窓の外");
  assert.equal(staffMoveOf(T0, [{ conversation_id: c, sender: "staff", created_at: iso(T0 + 1000), is_aix_generated: true }], []).act, "nothing", "AIX の送った文は手打ちに数えない");
});
t("同じお客様の番の判断は最後の1つだけ", () => {
  const rows: DecisionRowLite[] = [
    { conversation_id: "c", created_at: iso(T0), analyzed_msg_ts: "m1", decision_source: "rule:a", suggested_action: "x", la: "y" },
    { conversation_id: "c", created_at: iso(T0 + 1000), analyzed_msg_ts: "m1", decision_source: "llm", suggested_action: "y", la: "y" },
    { conversation_id: "c", created_at: iso(T0 + 2000), analyzed_msg_ts: "m2", decision_source: "rule:b", suggested_action: "x", la: "y" },
  ];
  const l = lastPerTurn(rows);
  assert.equal(l.length, 2); assert.deepEqual(l.map((r) => r.decision_source).sort(), ["llm", "rule:b"]);
});
t("勝った決まりの鍵: 頭の no_aix: と最後の印・括弧の中＝細かい型・台帳の行", () => {
  const k = ruleKeyOf("no_aix:signal:x+rule:two_stage_promise(pickup_unless_ack)")!;
  assert.equal(k.family, "rule:two_stage_promise"); assert.equal(k.sub, "pickup_unless_ack"); assert.ok(k.ledger?.startsWith("B21"), String(k.ledger));
  assert.equal(ruleKeyOf("llm"), null); assert.equal(ruleKeyOf(null), null);
});

// 判断の段の表
const mkRows = (n: number, o: Partial<DecisionRowLite>, startMs: number): DecisionRowLite[] => Array.from({ length: n }, (_, i) => ({ conversation_id: `c${startMs}-${i}`, created_at: iso(startMs + i * 1000), analyzed_msg_ts: `m${startMs}-${i}`, decision_source: "rule:two_stage_promise(brought_both)", suggested_action: null, la: "estimate_sheet", ...o }));
t("判断の段: 生の一手と最後が違う番だけ・家族(細かい型) と 家族 の両方・内訳（決め打ち／ブレイン／どちらでもない／何もせず）", () => {
  const rows = [...mkRows(3, {}, T0), ...mkRows(2, { la: null }, T0 + 1e7), ...mkRows(2, { la: "reply" }, T0 + 2e7)]; // la が無い2・同じ（返信→返信）2 は数えない
  const acts = ["estimate_sheet", "reply", "nothing"];
  let i = 0;
  const tallies = tallyDecisions(rows, () => ({ act: acts[i++ % 3], pressed: [], typed: 1, takeuchi: false }));
  const sub = tallies.find((x) => x.key === "rule:two_stage_promise(brought_both)")!, fam = tallies.find((x) => x.key === "rule:two_stage_promise")!;
  assert.equal(sub.diff, 3); assert.equal(sub.brainOk, 1); assert.equal(sub.ruleOk, 1); assert.equal(sub.nothing, 1);
  assert.equal(fam.diff, 3); assert.equal(fam.sub, null);
  assert.ok(sub.examples[0].includes("estimate_sheet→reply"), sub.examples[0]);
  assert.ok(!sub.examples.join(" ").match(/[ぁ-んァ-ン一-龥]{6,}/), "例に文を入れない（id8・時刻・一手だけ）");
});

// 候補の線
const tally = (o: Partial<Tally>): Tally => ({ key: "rule:x(y)", family: "rule:x", sub: "y", ledger: "B11 rule", safety: false, diff: 20, ruleOk: 2, brainOk: 12, neither: 4, nothing: 2, tk: { diff: 3, ruleOk: 0, brainOk: 2 }, examples: [], ...o });
const fcTally = (o: Partial<FcTally>): FcTally => ({ code: "ESTIMATE_NO_TRIGGER", ledger: "F01 書き直し", safety: false, turns: 30, judged: 20, right: 3, wrong: 14, unsure: 3, examples: [], ...o });
t("候補の線: 決まった番 10以上・ブレイン ≥ 決め打ち×2・差 5以上・竹内さん本人で逆でない・安全の決定論は外す", () => {
  assert.equal(demoteCandidates([tally({})], []).length, 1);
  assert.equal(demoteCandidates([tally({ ruleOk: 1, brainOk: 8 })], []).length, 0, "決まった番 9");
  assert.equal(demoteCandidates([tally({ ruleOk: 6, brainOk: 11 })], []).length, 0, "比が2倍未満");
  assert.equal(demoteCandidates([tally({ ruleOk: 0, brainOk: 4, neither: 10 })], []).length, 0, "差が5未満（数も足りない）");
  assert.equal(demoteCandidates([tally({ tk: { diff: 5, ruleOk: 3, brainOk: 1 } })], []).length, 0, "竹内さん本人の番で決め打ちの方が多い");
  assert.equal(demoteCandidates([tally({ safety: true })], []).length, 0, "安全の決定論は外す");
  assert.equal(CAND.minDecided, 10);
});
t("家族と細かい型の両方が候補なら細かい型だけ・最終の点検の候補（消した文が送った文に残った方が多い）", () => {
  const cs = demoteCandidates([tally({}), tally({ key: "rule:x", sub: null })], [fcTally({}), fcTally({ code: "ENFORCE_NAME", safety: true })]);
  assert.deepEqual(cs.map((c) => c.key).sort(), ["ESTIMATE_NO_TRIGGER", "rule:x(y)"]);
  const fc = cs.find((c) => c.kind === "final_check")!;
  assert.equal(fc.brain, 14); assert.equal(fc.rule, 3);
  assert.ok(candidateTitle(fc).startsWith("古い決め打ちの下げの候補（最終の点検）: ESTIMATE_NO_TRIGGER"));
  assert.ok(candidateTitle(cs.find((c) => c.kind === "decision")!).includes("判断の段"));
});

// 最終の点検の段
t("最終の点検: 下書きを元に送った番だけ判定・消した文が送った文に残った＝wrong・消えた＝right・コードが無ければ出口の名", () => {
  const removed = "大変恐縮ではございますが、お見積書を本日中にお送り致します";
  const draft = "お問い合わせありがとうございます。物件の空き状況を確認させて頂き、改めてご連絡致します。";
  const kept = `${draft}\n${removed}`;
  const turns = [
    { id: 1, draft, sent: kept, removed: [{ x: "final_check_revision", w: ["ESTIMATE_NO_TRIGGER"], r: [removed] }] },
    { id: 2, draft, sent: draft, removed: [{ x: "final_check_revision", w: ["ESTIMATE_NO_TRIGGER"], r: [removed] }] },
    { id: 3, draft, sent: "全く別の文で返しました。よろしくお願い致します。", removed: [{ x: "final_check_revision", w: ["ESTIMATE_NO_TRIGGER"], r: [removed] }] },
    { id: 4, draft, sent: draft, removed: [{ x: "guardPropertyNames", r: ["サンプル物件名の行を消した文です"] }] },
    { id: 5, draft, sent: draft, removed: [] },
  ];
  const fc = tallyFinalCheck(turns);
  const e = fc.find((f) => f.code === "ESTIMATE_NO_TRIGGER")!;
  assert.equal(e.turns, 3); assert.equal(e.judged, 2, "3 は下書きを元に送っていない"); assert.equal(e.wrong, 1); assert.equal(e.right, 1); assert.deepEqual(e.examples, [1]);
  assert.ok(fc.find((f) => f.code === "guardPropertyNames"), "コードが無ければ出口の名");
});

// 表の自己点検（悪い入力を止める）
t("表の自己点検: 内訳の合計が合わない・判定が番より多い・安全の決定論が候補に入った を止める", () => {
  assert.deepEqual(tableProblems([tally({})], [fcTally({})], []), []);
  assert.ok(tableProblems([tally({ nothing: 9 })], [], [])[0].includes("内訳の合計"));
  assert.ok(tableProblems([], [fcTally({ judged: 31 })], [])[0].includes("判定が番より多い"));
  const bad = [{ kind: "decision" as const, key: "rule:x(y)", ledger: null, brain: 9, rule: 1, tkBrain: 0, tkRule: 0, why: "" }];
  assert.ok(tableProblems([tally({ safety: true })], [], bad).some((p) => p.includes("安全の決定論")));
});

// 夜の台本の形（読むだけの関所・書く口・止める口）
t("夜の台本: 昼は --force が無いと読まない・--write の時だけ書く・台帳は RULE_VS_BRAIN_LEDGER=off で止まる・同じ題の開いた行があれば足さない", () => {
  const src = readFileSync(join(__dirname, "..", "..", "audit-rule-vs-brain.ts"), "utf8");
  assert.ok(/jstHour >= 9 && jstHour < 22 && !flag\("force"\)/.test(src));
  const iw = src.indexOf('if (!flag("write"))'), iq = src.indexOf('from("quality_daily").upsert'), il = src.indexOf('from("work_items").insert');
  assert.ok(iw > 0 && iq > iw && il > iq, "書く口は --write の関所の後だけ");
  assert.ok(/RULE_VS_BRAIN_LEDGER/.test(src) && /\.in\("title", titles\)\.not\("stage", "in", "\(done,dropped\)"\)/.test(src));
  assert.ok(/la:digest->>la/.test(src), "digest は la だけ読む（重い列を全部読まない）");
});

console.log(`rule-vs-brain ok ${ok}`);
