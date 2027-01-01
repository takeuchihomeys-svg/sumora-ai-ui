// scripts/lib/__tests__/exam-sip-coverage.test.ts — 試験の写しの資料の読みの数え（#2256・作った行だけ・本番の本文は使わない）
import assert from "node:assert/strict";
import {
  copyStateOf, goldAtOf, prodStateOf, isSipGap, sceneOf, builderOf, builtMonthOf, tallySip, gapCausesOf, sipBuildGateOf, rebuildPlanOf, sipCoverageLines,
  type SipRow,
} from "../exam-sip-coverage";

let pass = 0, fail = 0;
const t = (name: string, fn: () => void) => { try { fn(); pass++; } catch (e) { fail++; console.log(`✗ ${name}\n  ${(e as Error).message.split("\n").slice(0, 6).join("\n  ")}`); } };
const T0 = "2026-10-01T00:00:00.000Z";
const at = (min: number) => new Date(Date.parse(T0) + min * 60_000).toISOString();

t("写しの状態: 欄なし（off で作った）・欄はあるが行なし・行あり・台帳なし", () => {
  assert.equal(copyStateOf({ ledger: { aix_usage_logs: [{}] } }), "no_key");
  assert.equal(copyStateOf({ ledger: { sent_image_properties: [] } }), "empty");
  assert.equal(copyStateOf({ ledger: { sent_image_properties: [{ ago: 3, row: {} }] } }), "rows");
  assert.equal(copyStateOf({ ledger: null }), "no_key");
  assert.equal(copyStateOf({}), "no_key");
});

t("正解の時刻: 解き直しの at が先・次に切れ＋返すまでの分・無ければ切れ", () => {
  assert.equal(goldAtOf({ at: T0, staffDelayMin: 30 }, at(90)), Date.parse(at(90)));
  assert.equal(goldAtOf({ at: T0, staffDelayMin: 30 }), Date.parse(at(30)));
  assert.equal(goldAtOf({ at: T0, staffDelayMin: null }), Date.parse(T0));
  assert.equal(goldAtOf({ at: T0, staffDelayMin: -5 }), Date.parse(T0), "負の分は使わない");
  assert.ok(Number.isNaN(goldAtOf({ at: null })));
});

t("本番のその時点: 読みあり／後から読んだだけ／読みなし／行なし・同じ時刻は手前・正解の後に送った行は数えない", () => {
  const g = Date.parse(at(60));
  assert.equal(prodStateOf([], g), "none");
  assert.equal(prodStateOf([{ created_at: at(70), facts_read_at: at(71), has_facts: true }], g), "none", "正解の後に送った資料");
  assert.equal(prodStateOf([{ created_at: at(10), facts_read_at: at(11), has_facts: true }], g), "read");
  assert.equal(prodStateOf([{ created_at: at(10), facts_read_at: at(60), has_facts: true }], g), "read", "同じ時刻は手前");
  assert.equal(prodStateOf([{ created_at: at(10), facts_read_at: at(60 * 24 * 10), has_facts: true }], g), "read_later", "後で埋めた読み");
  assert.equal(prodStateOf([{ created_at: at(10), facts_read_at: null, has_facts: false }], g), "sent_unread");
  assert.equal(prodStateOf([{ created_at: at(10), facts_read_at: null, has_facts: false }, { created_at: at(20), facts_read_at: at(25), has_facts: true }], g), "read", "どれか1つ読みがあれば読みあり");
  assert.equal(prodStateOf([{ created_at: at(10), facts_read_at: at(11), has_facts: true }], NaN), "none");
  const turn = Date.parse(at(30));
  assert.equal(prodStateOf([{ created_at: at(40), facts_read_at: at(45), has_facts: true }], g, turn), "answer_window", "番の後・正解の前に送った資料は答えの一部");
  assert.equal(prodStateOf([{ created_at: at(40), facts_read_at: at(45), has_facts: true }], g), "read", "番の時刻を渡さなければ今まで通り");
  assert.equal(prodStateOf([{ created_at: at(10), facts_read_at: at(45), has_facts: true }, { created_at: at(40), facts_read_at: at(45), has_facts: true }], g, turn), "read", "番の前の読みがあれば読みあり");
  assert.equal(isSipGap("no_key", "answer_window"), false);
});

t("抜け: 写しに行が無く本番で読みあり だけ", () => {
  assert.equal(isSipGap("no_key", "read"), true);
  assert.equal(isSipGap("empty", "read"), true);
  assert.equal(isSipGap("rows", "read"), false);
  assert.equal(isSipGap("no_key", "read_later"), false);
  assert.equal(isSipGap("no_key", "none"), false);
});

t("場面: 入居日と設備は型・札・細かい場面の字で先に・残りは sub の頭", () => {
  assert.equal(sceneOf({ type: "入居日の確認", sub: "property_share:1件・問いつき" }), "movein");
  assert.equal(sceneOf({ type: "返信かAIXか", sub: "question:物件の設備・中身" }), "equipment");
  assert.equal(sceneOf({ type: "x", sub: "property_share:複数・費用も" }), "property");
  assert.equal(sceneOf({ type: "x", sub: "question:空きの確認" }), "property");
  assert.equal(sceneOf({ type: "x", sub: "cost:見積の後の質問" }), "cost");
  assert.equal(sceneOf({ type: "x", sub: "viewing:内覧の希望・日時あり" }), "viewing");
  assert.equal(sceneOf({ type: "x", sub: "ack:約束の後" }), "ack");
  assert.equal(sceneOf({ type: "x", sub: "question:その他", tags: ["入居の時期"] }), "movein", "札でも入居日");
  assert.equal(sceneOf({}), "other");
});

t("作った台本と月: 字から・人の名は出さない・分からなければ その他／不明", () => {
  assert.equal(builderOf({ addedBy: "brain-exam-add --add-batch" }), "brain-exam-add --add-batch");
  assert.equal(builderOf({ addedBy: "brain-exam ①（初版）" }), "brain-exam ①（初版）");
  assert.equal(builderOf({ source: "表から:x" }), "exam-pick-turns");
  assert.equal(builderOf({ addedBy: "作業員Z" }), "その他（作業員が手で足した等）");
  assert.equal(builtMonthOf({ builtAt: "2026-10-09T01:02:03Z" }), "2026-10");
  assert.equal(builtMonthOf({ addedAt: "2026-11-12" }), "2026-11");
  assert.equal(builtMonthOf({}), "不明");
});

const row = (o: Partial<SipRow>): SipRow => ({ set: "A", id: "q1", copy: "no_key", prod: "read", scene: "property", builder: "b", month: "2026-10", ...o });
t("組ごとの数と訳: 抜け・後から読んだだけ・場面・作った時の off/on", () => {
  const rows = [
    row({ id: "q1" }), row({ id: "q2", scene: "movein" }), row({ id: "q3", copy: "rows" }), row({ id: "q4", prod: "read_later" }),
    row({ id: "q5", copy: "empty", scene: "movein", month: "2026-12" }), row({ set: "B", id: "f1", prod: "none" }),
    row({ set: "C", id: "q1" }),
  ];
  const ts = tallySip(rows);
  assert.deepEqual(ts.map((s) => [s.set, s.n, s.gap, s.readLater]), [["A", 5, 3, 1], ["B", 1, 0, 0], ["C", 1, 1, 0]]);
  assert.deepEqual(ts[0].gapByScene, { property: 1, movein: 2 });
  assert.deepEqual(ts[0].gapIds, ["q1", "q2", "q5"]);
  assert.deepEqual(ts[0].copy, { no_key: 3, empty: 1, rows: 1 });
  const c = gapCausesOf(rows);
  assert.deepEqual(c.month, { "2026-10": 2, "2026-12": 1 }, "C の q1 は A と同じ問題＝1回");
  assert.equal(c.sipAtBuild["off（欄なし）"], 2);
  assert.equal(Object.values(c.sipAtBuild).reduce((a, b) => a + b, 0), 3);
  const plan = rebuildPlanOf(ts, 6);
  assert.deepEqual(plan, { problems: 3, dupIds: 1, dbReads: 42, minutes: 1 }, "組をまたいだ同じ id は1回");
});

t("作る所の関所: off で本番に読みあり＝抜け・後から読んだだけは印・on と読みなしは通す", () => {
  assert.equal(sipBuildGateOf({ sipOn: false, prod: "read" }), "missing");
  assert.equal(sipBuildGateOf({ sipOn: true, prod: "read" }), "ok");
  assert.equal(sipBuildGateOf({ sipOn: false, prod: "none" }), "ok");
  assert.equal(sipBuildGateOf({ sipOn: true, prod: "read_later" }), "mark_read_later");
});

t("行: 組・本番のその時点・抜けの場面（資料が効く場面に ◎）・訳・本文を出さない", () => {
  const rows = [row({ id: "q1", scene: "movein" }), row({ id: "q2", scene: "ack" })];
  const ls = sipCoverageLines(tallySip(rows), gapCausesOf(rows));
  assert.match(ls[1], /■ A: 2問・写し 欄なし（作った時に EXAM_LEDGER_SIP が off） 2/);
  assert.ok(ls.some((l) => /抜け 2（別に 後から読んだだけ 0＝写しに入れない）・場面: ◎入居日 1・お礼・了承 1/.test(l)), ls.join("\n"));
  assert.ok(ls.some((l) => /作った時の EXAM_LEDGER_SIP off（欄なし） 2/.test(l)));
  assert.ok(!ls.join("\n").includes("q1"), "id は行に出さない（--json だけ）");
});

console.log(`exam-sip-coverage: ${pass} 件 OK${fail ? `・${fail} 件 NG` : ""}`);
if (fail) process.exitCode = 1;
