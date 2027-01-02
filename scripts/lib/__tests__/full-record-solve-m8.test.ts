// scripts/lib/__tests__/full-record-solve-m8.test.ts — 解き直しで本番の見張りの M8（前の約束を果たすだけの押し＝数えない）と同じ条件の番を数えない（台帳 #2247・作り物の文だけ・LLM 0・DB 0）
//   実行: npx tsx scripts/lib/__tests__/full-record-solve-m8.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SOLVE_M8_RESULT_AIX_PROMISE, SOLVE_M8_GROUND_MIN, agreeOfRow, solveM8Of, solveM8On, type SolveRow } from "../full-record-solve";
import { remarkSolveLines } from "../full-record-solve-night";

let ok = 0;
const t = (name: string, f: () => void) => { f(); ok++; console.log(`  ✓ ${name}`); };
const ctx = (...xs: Array<[string, number]>) => xs.map(([t, ago]) => ({ s: "staff", t, aix: false, ago }));
const promise = "空き状況を確認させて頂きます。募集状況を確認させて頂き、確認出来次第ご連絡致します。";

t("3つの条件がそろう番だけ M8（文なし・結果の AIX・約束が会話にある）", () => {
  assert.equal(solveM8Of({ staffText: "【AIX】作り物の結果の文", context: ctx([promise, 90]), customer: "お願いします" }, "property_check_result"), true);
  // この番にスタッフの文がある（AIX の文の後に手打ち）＝本番の staffText がある＝M8 ではない
  assert.equal(solveM8Of({ staffText: "【AIX】作り物の結果の文\n―\n作り物の手打ちの文", context: ctx([promise, 90]), customer: "お願いします" }, "property_check_result"), false);
  // 結果の AIX でない種類
  assert.equal(solveM8Of({ staffText: "【AIX】作り物", context: ctx([promise, 90]), customer: "" }, "viewing_invite"), false);
  // 約束が会話に無い（お礼の後に時間がたってから押しただけ）＝外れのまま
  assert.equal(solveM8Of({ staffText: "【AIX】作り物", context: ctx(["ありがとうございます", 30]), customer: "了解です" }, "property_check_result"), false);
  // 約束が4日より前＝本番の窓の外
  assert.equal(solveM8Of({ staffText: "【AIX】作り物", context: ctx([promise, SOLVE_M8_GROUND_MIN + 1]), customer: "" }, "property_check_result"), false);
  assert.equal(solveM8Of(null, "property_check_result"), false);
  assert.equal(solveM8Of({ staffText: "【AIX】作り物", context: ctx([promise, 10]) }, null), false);
});
t("見積書・ピックアップの約束も本番と同じ字で当たる", () => {
  assert.equal(solveM8Of({ staffText: "【AIX】作り物", context: ctx(["御見積書を作成してお送り致します", 60]) }, "estimate_sheet"), true);
  assert.equal(solveM8Of({ staffText: "【AIX】作り物", context: ctx(["お部屋をピックアップさせて頂きます", 60]) }, "property_send"), true);
  assert.equal(solveM8Of({ staffText: "【AIX】作り物", context: ctx(["お部屋をピックアップさせて頂きます", 60]) }, "property_recommendation"), true);
});
const row = (over: Partial<SolveRow>): SolveRow => ({ v: "frs-v1", key: "abcd1234|2026-12-01T00:00:00.000Z", conv: "abcd1234", night: "2027-01-01", at: "2027-01-02T00:00:00.000Z", ref: "x", scene: "ack",
  gold: { route: "aix", kind: "property_check_result", aims: [], accept: ["AIX:property_check_result"] }, brain: { codes: ["返信"], label: "返信", twoChoice: false }, ...over });
t("数え: 印のある番でブレインが返信の道で外れた時だけ数えない（na）・AIX の道・2段の約束を果たした番・印なしは今まで通り", () => {
  assert.deepEqual(agreeOfRow(row({ m8: true })), { route: null, kind: null, aim: null, text: null });
  assert.equal(agreeOfRow(row({})).route, false);
  const aixRow = agreeOfRow(row({ m8: true, brain: { codes: ["AIX:estimate_sheet", "AIX"], label: "", twoChoice: false } }));
  assert.equal(aixRow.route, true); assert.equal(aixRow.kind, false);
  assert.equal(agreeOfRow(row({ m8: true, brain: { codes: ["2段:check", "2段"], label: "", twoChoice: false } })).route, true);
  assert.equal(solveM8On({}), true); assert.equal(solveM8On({ EXAM_SOLVE_M8: "off" }), false);
});
t("書いた行の印の付け直し: 番の表の番だけ m8 を付け・外し・2回目は 0", () => {
  const run = { night: "2027-01-01", provider: "openai" as const, items: [{ id: "fr-1", key: "k1" }, { id: "fr-2", key: "k2" }] } as never;
  const lines = [JSON.stringify({ key: "k1", night: "2027-01-01", provider: "openai" }), JSON.stringify({ key: "k2", night: "2027-01-01", provider: "openai", m8: true }), JSON.stringify({ key: "k3", night: "2027-01-01", provider: "openai" })].join("\n");
  const a = remarkSolveLines(lines, run, { m8: (id) => id === "fr-1" });
  assert.equal(a.changed, 2); assert.equal(a.seen, 2);
  const out = a.text.split("\n").map((l) => JSON.parse(l) as { m8?: boolean });
  assert.equal(out[0].m8, true); assert.equal("m8" in out[1], false); assert.equal("m8" in out[2], false);
  assert.equal(remarkSolveLines(a.text, run, { m8: (id) => id === "fr-1" }).changed, 0);
});
t("字と条件は本番の見張り（app/lib/line-watch-judge の M8）と同じ", () => {
  const src = readFileSync(join(__dirname, "..", "..", "..", "app", "lib", "line-watch-judge.ts"), "utf8").replace(/\r\n/g, "\n");
  const i = src.indexOf("const RESULT_AIX_PROMISE: Record<string, RegExp> = {"); assert.ok(i > 0, "本番の RESULT_AIX_PROMISE が見つからない");
  const body = src.slice(i, src.indexOf("\n};", i));
  for (const [k, re] of Object.entries(SOLVE_M8_RESULT_AIX_PROMISE)) assert.ok(body.includes(`${k}: ${re.toString()},`), `${k} の字が本番と違う`);
  assert.equal((body.match(/^\s+\w+: \//gm) ?? []).length, Object.keys(SOLVE_M8_RESULT_AIX_PROMISE).length, "本番の種類の数と同じ");
  // 本番の条件の3つ（文なし・押しが全部結果の AIX・約束が会話）と「AI は返信」の中で 2段の約束を果たした番より後
  assert.ok(src.includes("!staffText && burstPress.length && burstPress.every((a) => RESULT_AIX_PROMISE[a]?.test(String(i.staffFactGround ?? \"\")))"));
  assert.ok(src.indexOf('reason: "two_stage_fulfilled"') < src.indexOf('reason: "promise_fulfilment_only"'));
  // 本番の窓は番の4日前から（line-watch-turn-eval の staffFactGround の注）
  const ev = readFileSync(join(__dirname, "..", "..", "..", "app", "lib", "line-watch-turn-eval.ts"), "utf8");
  assert.ok(ev.includes("msgs は番の4日前から"));
});
console.log(`\nfull-record-solve-m8: ok ${ok}`);
