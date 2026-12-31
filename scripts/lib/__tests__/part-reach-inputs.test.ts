// npx tsx scripts/lib/__tests__/part-reach-inputs.test.ts
// 2026-12-26 作業員W1（台帳 #1770）: 連携の4つに渡す物を本番の記録（part-reach-inputs）と試験の結果（exam-part-reach）から作る部品の試験。
//   値はどれも作った物（本番の文・お客様の言葉・カセットは使わない）。形を見る: 2時間の窓・見張りの番の返信・プロンプトの差の1行を字数で当てる・対の作り方。
//   悪い入力: 壊れた JSON・形の違うスタッフの AIX・字数の合わない印・1＝あった印だけ・対の無い行。
import assert from "node:assert/strict";
import { aixVocab, staticPartLines, staffAixTypesOf, prodReachTurns, REFLECT_WINDOW_MS } from "../part-reach-inputs";
import { examDigestOf, examVerdictOf, examThinkOf, examOutOf, brainCallKeysOf, promptTextOfBody, addedLineIdx, attributeByLength, linesByPartKey, examPairsOf, examRowKey, type ExamRow } from "../exam-part-reach";
import { PART_ROWS, partReachTable } from "../../../app/lib/part-reach";
import { conductorDecisionOf } from "../../../app/lib/conductor-decision";

let pass = 0, fail = 0;
function t(name: string, fn: () => void) { try { fn(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}: ${e instanceof Error ? e.message.slice(0, 400) : String(e)}`); } }

t("AIX の名前: 鍵と画面の名前・括弧と！の前の短い名前", () => {
  const v = aixVocab({ property_check_result: "物件確認した（募集状況）", application_push: "申込へ！", x: "あ" });
  assert.deepEqual(v.find((x) => x.key === "property_check_result")?.labels, ["物件確認した（募集状況）", "物件確認した"]);
  assert.deepEqual(v.find((x) => x.key === "application_push")?.labels, ["申込へ！", "申込へ"]);
  assert.deepEqual(v.find((x) => x.key === "x")?.labels, []);
  assert.ok(aixVocab().some((x) => x.key === "estimate_sheet"));
});
t("固定の1行: 会社の事実の印（company_fact:<id>・residential_only）は事実の文・お振込は決まりの文・無い id は入れない", () => {
  const facts = [{ id: "brokerage_fee_sumora", fact: "**手数料は 2,980円**" }, { id: "residential_only", fact: "住まいだけ" }];
  const l = staticPartLines(PART_ROWS, facts, "お振込での一括が基本");
  assert.deepEqual(l.brokerage_fee_sumora, ["**手数料は 2,980円**"]);
  assert.deepEqual(l.residential_only, ["住まいだけ"]);
  assert.deepEqual(l.payment_transfer_first, ["お振込での一括が基本"]);
  assert.equal(l.viewing_area, undefined);
  const real = staticPartLines();
  for (const k of ["brokerage_fee_sumora", "viewing_area", "payment_transfer_first", "residential_only"]) assert.ok((real[k]?.[0] ?? "").length > 10, k);
});
t("スタッフの AIX: 並びの aix_type だけ・形の違う物は落とす", () => {
  assert.deepEqual(staffAixTypesOf([{ aix_type: "estimate_sheet", at: "x" }, { aix_type: "" }, null, 3, { at: "y" }]), ["estimate_sheet"]);
  assert.deepEqual(staffAixTypesOf(null), []); assert.deepEqual(staffAixTypesOf("x"), []); assert.deepEqual(staffAixTypesOf({}), []);
});
t("本番の番: 2時間の内の同じ会話の AIX＋見張りのスタッフの AIX・返信は見張りの判定済みの番だけ・考えは方向・出した文は下書き", () => {
  const at = "2026-12-26T01:00:00.000Z", ms = Date.parse(at);
  const iso = (dt: number) => new Date(ms + dt).toISOString();
  const ds = [
    { id: "d1", conv: "c1", at, digest: { aix: "", dir: "見積を案内" } },
    { id: "d2", conv: "c2", at, digest: { aix: "x" } },
    { id: "d3", conv: "c3", at, digest: {} },
  ];
  const ax = [
    { conv: "c1", at: iso(60_000), type: "estimate_sheet" }, { conv: "c1", at: iso(REFLECT_WINDOW_MS + 1), type: "late_one" }, { conv: "c1", at: iso(-60_000), type: "before" },
    { conv: "c9", at: iso(1000), type: "other_conv" },
  ];
  const wt = [{ decisionId: "d2", verdict: "same", staffAix: [], draft: "下書き" }, { decisionId: "d3", verdict: "na", staffAix: ["meeting_place"], draft: null }];
  const [a, b, c] = prodReachTurns(ds, wt, ax, { k: ["x"] });
  assert.deepEqual(a.sent, { aix: ["estimate_sheet"], reply: null });
  assert.equal(a.think, "見積を案内"); assert.equal(a.out, null); assert.equal(a.verdict, null);
  assert.deepEqual(b.sent, { aix: [], reply: true }); assert.equal(b.out, "下書き"); assert.equal(b.verdict, "same"); assert.equal(b.think, null);
  assert.deepEqual(c.sent, { aix: ["meeting_place"], reply: null }); // 判定が na＝送ったか分からない
  assert.deepEqual(a.lines, { k: ["x"] });
});

t("試験の答案 → digest: 材料の印の鍵・最終の AIX（返信は \"\"）・判断書の短い形", () => {
  const cd = conductorDecisionOf({ action: "viewing_invite", reply_mode: "aix", aix_desk: { pick: "viewing_invite/通常", cands: ["viewing_invite/通常"] } }, { turnText: "", atMs: Date.parse("2026-12-25T03:00:00Z") });
  const aixRow: ExamRow = { id: "q1", brain: { reply_mode: "aix", action: "viewing_invite", material_marks: { a_mark: 12, b_mark: 1 }, conductor_decision: cd } };
  const d = examDigestOf(aixRow);
  assert.equal(d.mtk, "a_mark,b_mark"); assert.equal(d.aix, "viewing_invite");
  assert.equal(((d.cdv as Record<string, unknown>).sg as Record<string, unknown>).d, "viewing_invite");
  const rep: ExamRow = { id: "q2", brain: { reply_mode: "reply", action: "estimate_sheet" }, raw: { action: "estimate_sheet" } };
  assert.equal(examDigestOf(rep).aix, ""); assert.equal(examDigestOf(rep).cdv, undefined);
  assert.deepEqual(examDigestOf({ id: "q3" }), { mtk: "", aix: "" });
});
t("試験の判定・文: 合否を same/different・考え＝理由と避ける話題・出した文＝方向・話題・次の一手・脳の呼び出しの鍵", () => {
  assert.equal(examVerdictOf({ id: "a", score: { pass: true } }), "same");
  assert.equal(examVerdictOf({ id: "a", score: { pass: false } }), "different");
  assert.equal(examVerdictOf({ id: "a" }), null);
  const r: ExamRow = { id: "a", raw: { reason: "理由" }, brain: { avoid_topics: ["避ける"], reply_direction: "方向", key_topics: ["話題"], next_steps: [{ step: "次" }] }, llmCalls: [{ key: "k1", action: "brain_full" }, { key: "k2", action: "conductor_intake" }, { key: "k3", action: "brain_fresh" }, { key: "k4", action: null }] };
  assert.equal(examThinkOf(r), "理由\n避ける");
  assert.equal(examOutOf(r), "方向\n話題\n{\"step\":\"次\"}");
  assert.equal(examThinkOf({ id: "b" }), null); assert.equal(examOutOf({ id: "b" }), null);
  assert.deepEqual(brainCallKeysOf(r), ["k1", "k3"]);
});
t("プロンプトの文: system と messages の text を並べる・壊れた JSON は \"\"", () => {
  const body = JSON.stringify({ system: [{ type: "text", text: "S1" }, { type: "text", text: "S2" }], messages: [{ role: "user", content: [{ type: "text", text: "U1" }, { type: "image" }] }, { role: "user", content: "U2" }] });
  assert.equal(promptTextOfBody(body), "S1\nS2\nU1\nU2");
  assert.equal(promptTextOfBody("{bad"), ""); assert.equal(promptTextOfBody("null"), ""); assert.equal(promptTextOfBody(JSON.stringify({ system: "S" })), "S");
});
t("差の行: off のどこかにある行・空行は差にしない", () => {
  assert.deepEqual(addedLineIdx(["a", "", "b", "c", "a"], ["a", "c", "x"]), [2]);
  assert.deepEqual(addedLineIdx([], ["a"]), []);
});
t("1行を字数で当てる: 新しい印の字数＝改行でつないだ塊の長さ・大きい印から・使った行は二度使わない・伏せ字の分は許す・1＝あった印は当てない", () => {
  const L1 = "【見積の決まり】早めに送る", L2a = "事実の1行目です", L2b = "2行目は 3,500円", L3 = "日付は <md> まで";
  const on = ["共通", L1, "", L2a, L2b, "共通2", L3, "別の新しい行"];
  const added = addedLineIdx(on, ["共通", "共通2"]);
  const marks = { m1: L1.length, m2: `${L2a}\n${L2b}`.length, m3: L3.length + 2, flag: 1, nomatch: 999 };
  const got = attributeByLength(on, added, marks, ["m1", "m2", "m3", "flag", "nomatch"]);
  assert.deepEqual(got.m1, [L1]);
  assert.deepEqual(got.m2, [L2a, L2b]);
  assert.deepEqual(got.m3, [L3]);
  assert.equal(got.flag, undefined); assert.equal(got.nomatch, undefined);
  const twice = attributeByLength(["新しい行X12345"], [0], { a: 10, b: 10 }, ["a", "b"]);
  assert.equal(Object.keys(twice).length, 1); // 同じ行を2つの印に当てない
  assert.deepEqual(attributeByLength(["短い1行"], [0], { s: 4 }, ["s"]), {}); // 8字より短い印は当てない
  assert.deepEqual(linesByPartKey({ fast_slow: ["x"] }), { fast_slow: ["x"] });
});
t("対: 同じ問題・同じ回で off と対にする・on にだけ出た印だけ1行を探す・対の無い行は1行なし・数", () => {
  const L = "**新しい事実は 3,500円**";
  const on: ExamRow[] = [
    { id: "q1", rep: 0, brain: { reply_mode: "reply", material_marks: { brokerage_fee_sumora_mark_unused: 1, d1103_n20: L.length, fast_slow: 1 }, reply_direction: "3,500円 を伝える" }, score: { pass: true } },
    { id: "q2", rep: 0, brain: { material_marks: {} } },
  ];
  const off: ExamRow[] = [{ id: "q1", rep: 0, brain: { reply_mode: "reply", material_marks: { fast_slow: 1 }, reply_direction: "確かめる" }, score: { pass: false } }];
  const prompts: Record<string, string> = { "q1#0#on": `共通\n${L}\n共通2`, "q1#0#off": "共通\n共通2" };
  const promptOf = (r: ExamRow) => prompts[`${examRowKey(r)}#${r === on[0] ? "on" : "off"}`] ?? null;
  const { turns, pairs, stats } = examPairsOf(on, off, promptOf);
  assert.deepEqual(stats, { onRows: 2, offRows: 1, pairs: 1, withPrompt: 1, newMarks: 2, attributed: 1, headAttributed: 0, headSplit: 0 });
  assert.equal(turns.length, 2); assert.equal(pairs.length, 1);
  assert.deepEqual(turns[0].lines, { d1103_n20: [L] });
  assert.deepEqual(turns[1].lines, {});
  const cs = partReachTable(turns, { rows: PART_ROWS.filter((r) => r.key === "d1103_n20"), pairs });
  assert.deepEqual([cs[0].hold, cs[0].used.ok, cs[0].used.of, cs[0].pair?.of, cs[0].pair?.toward, cs[0].pair?.better], [1, 1, 1, 1, 1, 1]);
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
