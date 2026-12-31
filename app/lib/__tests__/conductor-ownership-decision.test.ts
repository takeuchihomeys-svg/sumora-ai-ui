// npx tsx app/lib/__tests__/conductor-ownership-decision.test.ts
// 2026-12-25 作業員W2（統括役 12/25 (c)「判断書の欄を、受け持ち表の『使う・反映』の印にする（conductor_todos のような印の無い部品の印も、ここから作る）」）:
//   判断書の短い形 cdv.sg（出所ごとの勧め）と、やる事の一覧 td から、受け持ち表の ② 使う・③ 反映を数える。値はどれも作った物（本番の文・会話ではない）
import assert from "node:assert/strict";
import { ownershipTable, OWN_ROWS, decisionSourceUsed, decisionSourceWant, decisionSuggestOf, todosUsed, todosWant } from "../conductor-ownership";
import { conductorDecisionOf, conductorDecisionDigest } from "../conductor-decision";
import { CONDUCTOR_DUTY, dutyCoverageGaps } from "../../../scripts/lib/conductor-duty";

let pass = 0, fail = 0;
function t(name: string, fn: () => void) { try { fn(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}: ${e instanceof Error ? e.message.slice(0, 300) : String(e)}`); } }
const AT = Date.parse("2026-12-25T03:00:00Z");

// 判断書から作った短い形（本物の関数で作る＝判断書の形がずれたら落ちる）
const cdvOf = (meta: Record<string, unknown>) => conductorDecisionDigest(conductorDecisionOf(meta, { turnText: "", atMs: AT }))!;
const deskMeta = {
  action: "viewing_invite", reply_mode: "aix",
  aix_desk: { pick: "viewing_invite/通常", cands: ["viewing_invite/通常", "meeting_place"] },
  apply_route: { node: "proposing", next_aix: ["property_send"] },
  feeling_conductor: { next: { aix: "viewing_invite" } },
  priorities: [{ kind: "asked", handling: "answer", aix: "estimate_sheet" }],
};
const replyMeta = { action: null, reply_mode: "auto_reply", apply_route: { node: "hearing", next_aix: [] } };
const DECISION_KEYS = ["decision_desk", "decision_map", "decision_feel", "decision_pri"];

t("勧めの読み: 判断書の短い形 sg から出所ごとに（AIX の統括は「/」の前の鍵）・無い番は null", () => {
  const d = { cdv: cdvOf(deskMeta), aix: "viewing_invite" };
  assert.equal(decisionSuggestOf(d, "d"), "viewing_invite");
  assert.equal(decisionSuggestOf(d, "m"), "property_send");
  assert.equal(decisionSuggestOf(d, "f"), "viewing_invite");
  assert.equal(decisionSuggestOf(d, "p"), "estimate_sheet");
  assert.equal(decisionSuggestOf({ cdv: cdvOf(replyMeta) }, "m"), "");
  assert.equal(decisionSuggestOf({}, "d"), null);
  assert.equal(decisionSuggestOf({ cdv: "壊れた" }, "d"), null);
});
t("② 使う: 勧めどおりの AIX＝使った・別の AIX／返信＝使わなかった・返信の勧めに返信＝使った・勧めなし＝決められない", () => {
  const d = { cdv: cdvOf(deskMeta), aix: "viewing_invite" };
  assert.equal(decisionSourceUsed(d, "d"), true);
  assert.equal(decisionSourceUsed(d, "m"), false);
  assert.equal(decisionSourceUsed(d, "f"), true);
  assert.equal(decisionSourceUsed(d, "p"), false);
  assert.equal(decisionSourceUsed({ ...d, aix: "" }, "d"), false);
  const r = { cdv: cdvOf(replyMeta), aix: "" };
  assert.equal(decisionSourceUsed(r, "m"), true);
  assert.equal(decisionSourceUsed({ ...r, aix: "property_send" }, "m"), false);
  assert.equal(decisionSourceUsed(r, "d"), null);
  assert.equal(decisionSourceUsed({ aix: "x" }, "d"), null);
});
t("② 使う: 地図の勧めが2つ以上は、どれかに合えば使った（+ でつないだ形）・③ の目当ては先頭", () => {
  const d = { cdv: { v: "v1", sg: { m: "viewing_invite+meeting_place" } }, aix: "meeting_place" };
  assert.equal(decisionSourceUsed(d, "m"), true);
  assert.equal(decisionSourceWant(d, "m"), "viewing_invite");
});
t("③ 反映の目当て: 勧めの AIX・返信の勧めは返信が目当て（null）・勧めなしは決められない（undefined）", () => {
  const d = { cdv: cdvOf(deskMeta), aix: "viewing_invite" };
  assert.equal(decisionSourceWant(d, "d"), "viewing_invite");
  assert.equal(decisionSourceWant(d, "p"), "estimate_sheet");
  assert.equal(decisionSourceWant({ cdv: cdvOf(replyMeta), aix: "" }, "m"), null);
  assert.equal(decisionSourceWant({ aix: "" }, "f"), undefined);
});
t("やる事の一覧（td）: AIX のやる事がある番は最終が AIX で使った・無い番は返信で使った・一覧なしは決められない", () => {
  assert.equal(todosUsed({ td: "答0/1,A0/1", aix: "estimate_sheet" }), true);
  assert.equal(todosUsed({ td: "答0/1,A0/1", aix: "" }), false);
  assert.equal(todosUsed({ td: "答0/2", aix: "" }), true);
  assert.equal(todosUsed({ td: "答0/2", aix: "property_send" }), false);
  assert.equal(todosUsed({ td: "取0/1,A1/2", aix: "estimate_sheet" }), true);
  assert.equal(todosUsed({ aix: "" }), null);
  assert.equal(todosWant({ td: "A0/1", aix: "estimate_sheet" }), "estimate_sheet");
  assert.equal(todosWant({ td: "答0/1", aix: "" }), null);
  assert.equal(todosWant({ td: "A0/1", aix: "" }), null);
  assert.equal(todosWant({}), undefined);
});
t("受け持ち表: 判断書の行は ① を判断の記録から数え（印なしの欠けにしない・先頭は —）・② ③ を勧めから数える", () => {
  const ds = [
    { conv: "c1", at: "2026-12-25T00:00:00Z", digest: { aix: "viewing_invite", cdv: cdvOf(deskMeta), td: "答0/1,A0/1", mtk: "conductor_todos" } },
    { conv: "c2", at: "2026-12-25T00:00:00Z", digest: { aix: "", cdv: cdvOf(replyMeta), td: "答0/2", mtk: "conductor_todos" } },
    { conv: "c3", at: "2026-12-25T00:00:00Z", digest: { aix: "" } },
  ];
  const ax = [{ conv: "c1", at: "2026-12-25T00:40:00Z", type: "viewing_invite" }];
  const by = Object.fromEntries(ownershipTable(ds, ax).map((c) => [c.key, c]));
  assert.equal(by.decision_desk.hold, 1);
  assert.equal(by.decision_desk.head, null);
  assert.deepEqual([by.decision_desk.usedOk, by.decision_desk.usedOf, by.decision_desk.reflectOk, by.decision_desk.reflectOf], [1, 1, 1, 1]);
  assert.equal(by.decision_map.hold, 2);
  assert.deepEqual([by.decision_map.usedOk, by.decision_map.usedOf, by.decision_map.reflectOk, by.decision_map.reflectOf], [1, 2, 0, 1]);
  assert.equal(by.decision_feel.hold, 1);
  assert.equal(by.decision_pri.hold, 1);
  assert.deepEqual([by.decision_pri.usedOk, by.decision_pri.usedOf], [0, 1]);
  for (const k of DECISION_KEYS) assert.ok(!by[k].gaps.some((g: string) => /^[①②③]/.test(g)), `${k}: ${by[k].gaps.join()}`);
  assert.deepEqual([by.conductor_todos.usedOk, by.conductor_todos.usedOf, by.conductor_todos.reflectOk, by.conductor_todos.reflectOf], [2, 2, 1, 1]);
  assert.ok(!by.conductor_todos.gaps.some((g: string) => /^[②③]/.test(g)), by.conductor_todos.gaps.join());
});
t("判断書が本番に出る前の記録（cdv なし）は判断書の行に数えない", () => {
  const by = Object.fromEntries(ownershipTable([{ conv: "c1", at: "2026-12-25T00:00:00Z", digest: { aix: "estimate_sheet", mtk: "x" } }], []).map((c) => [c.key, c]));
  for (const k of DECISION_KEYS) assert.deepEqual([by[k].hold, by[k].usedOf, by[k].reflectOf], [0, 0, 0], k);
});
t("印の無いままの部品は今まで通り欠け（入口の駅は ①・確かめの順は ②）", () => {
  const by = Object.fromEntries(ownershipTable([], []).map((c) => [c.key, c]));
  assert.ok(by.check_order_guide.gaps.some((g: string) => g.startsWith("②")));
  assert.ok(by.intake_route.gaps.some((g: string) => g.startsWith("①")));
  assert.equal(by.intake_route.hold, null);
});
t("判断書の行はどれか1つの土台の下（受け持ち表は1つ）・行の形（印なし・3つの口あり）", () => {
  for (const k of DECISION_KEYS) {
    assert.ok(OWN_ROWS.some((r) => r.key === k && r.mark === null && !!r.has && !!r.used && !!r.want), k);
    assert.equal(CONDUCTOR_DUTY.filter((d) => (d.partKeys ?? []).includes(k)).length, 1, k);
  }
  const g = dutyCoverageGaps({ foundations: CONDUCTOR_DUTY.map((d) => d.id), duty: CONDUCTOR_DUTY, ownRows: OWN_ROWS, marks: [] });
  for (const k of DECISION_KEYS) assert.ok(!g.orphanParts.includes(k), k);
  assert.ok(OWN_ROWS.some((r) => r.key === "conductor_todos" && r.used === todosUsed && r.want === todosWant));
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
