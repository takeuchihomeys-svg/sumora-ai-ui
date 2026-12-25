// scripts/lib/__tests__/fit-focus-gold.test.ts — 当てはめの輪 (b) 重点の正解＝竹内さんの送信の読み解き（#1721・LLM 0・DB 0）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { FOCUS_KINDS } from "../../../app/lib/conductor-focus";
import { profileFor, profileRoleOf } from "../../../app/lib/provider-profile";
import {
  FOCUS_GOLD_ROUTE, FOCUS_GOLD_VERSION, GOLD_EXAMPLE, GOLD_LIMITS, HANDLED, focusLineOf, focusMatchOf, focusStatsOf, goldInputOf, goldMapOf, goldSystemPromptOf, goldUserOf,
  parseFocusGold, type FocusGold, type GoldRow,
} from "../fit-focus-gold";
import { runLineOf, summarizeFit, type FitRow, type FlowItem } from "../fit-loop";

let pass = 0, fail = 0;
const t = (name: string, f: () => void) => { try { f(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}: ${(e as Error).message}`); } };

const it = (who: FlowItem["who"], text: string, aix: string | null = null): FlowItem => ({ at: "2026-11-10T03:00:00.000Z", who, text, aix: aix ? { type: aix, picker: null, key: "k" } : null });

t("goldInputOf: お客様の塊はこの番の直前に続くお客様の通だけ・送信は竹内さんと書き手の分からないこちらの通（ほかの従業員は入れない）", () => {
  const items = [it("customer", "前の話"), it("takeuchi", "前の返事"), it("customer", "A"), it("customer", "B"), it("takeuchi", "答え"), it("ours", "案内", "property_check_result"), it("staff", "従業員の通"), it("customer", "次の発言"), it("takeuchi", "次の番")];
  const g = goldInputOf(items, 4, 7);
  assert.deepEqual(g.customer, ["A", "B"]);
  assert.deepEqual(g.sends, [{ aix: null, text: "答え" }, { aix: "property_check_result", text: "案内" }]);
  assert.deepEqual(goldInputOf(items, 8, -1).sends, [{ aix: null, text: "次の番" }], "次のお客様の通が無ければ最後まで");
  assert.deepEqual(goldInputOf([it("takeuchi", "こちらから")], 0, -1).customer, [], "こちらから送った番はお客様の塊が空");
  const many = Array.from({ length: 12 }, (_, i) => it("customer", `c${i}`));
  assert.equal(goldInputOf([...many, it("takeuchi", "x")], 12, -1).customer.length, GOLD_LIMITS.custLines, "お客様の通は直近の上限まで");
});
t("goldUserOf: 見出し・AIX はボタンの名・文なし・長い文は切る・お客様の塊が無い番の印", () => {
  const u = goldUserOf({ customer: ["空いてますか？\n初期費用も知りたいです"], sends: [{ aix: null, text: "確認致します" }, { aix: "estimate_sheet", text: "" }] });
  assert.match(u, /【お客様の直前の発言（古い順）】\n- 空いてますか？ \/ 初期費用も知りたいです/);
  assert.match(u, /【竹内さんの送信（送った順）】\n1\. 文: 確認致します\n2\. AIX【[^】]+】: （文なし）/);
  assert.match(goldUserOf({ customer: [], sends: [{ aix: null, text: "x" }] }), /（無し＝こちらから送った番）/);
  const long = goldUserOf({ customer: ["あ".repeat(400)], sends: [] });
  assert.ok(long.includes(`${"あ".repeat(GOLD_LIMITS.custChars)}…`) && !long.includes("あ".repeat(GOLD_LIMITS.custChars + 1)), "上限で切る");
  assert.match(long, /（無し）$/);
});
t("指示文: 版・重点の種類と扱いを全部持つ・例の JSON がそのまま読める（指示文と読みが食い違わない）", () => {
  const s = goldSystemPromptOf();
  assert.ok(s.includes(FOCUS_GOLD_VERSION));
  for (const k of FOCUS_KINDS) assert.ok(s.includes(`${k}=`), k);
  for (const h of HANDLED) assert.ok(s.includes(`${h}=`), h);
  assert.ok(s.includes(GOLD_EXAMPLE));
  const g = parseFocusGold(GOLD_EXAMPLE)!;
  assert.deepEqual(g.errors, []);
  assert.equal(g.lead, "promise_make"); assert.deepEqual(g.order, ["promise_make", "answer", "propose"]);
  assert.deepEqual(g.points.map((p) => p.handled), ["deferred", "answered", "omitted"]);
  assert.ok(!/"label"/.test(JSON.stringify(g)), "言い換え（label）は残さない");
});
t("使い方の表: 名札 judge_fit_focus は judge の係・openai の版がある", () => {
  assert.equal(profileRoleOf(FOCUS_GOLD_ROUTE), "judge");
  assert.ok(profileFor("openai", FOCUS_GOLD_ROUTE, {}), "openai:judge の版");
});
t("parseFocusGold: 囲みの文・知らない扱いは捨てる・omitted は順なし・順の重なりは1回・一番先は order→順の一番→足した事", () => {
  const g = parseFocusGold('```json\n{"points":[{"label":"x","focus":"answer","handled":"answered","rank":2},{"focus":"promise_make","handled":"deferred","rank":1},{"focus":"ease","handled":"weird","rank":3},{"focus":"answer","handled":"omitted","rank":4}],"added":["close","close","bogus"],"order":[]}\n```')!;
  assert.deepEqual(g.points, [{ focus: "answer", handled: "answered", rank: 2 }, { focus: "promise_make", handled: "deferred", rank: 1 }, { focus: "answer", handled: "omitted", rank: null }]);
  assert.deepEqual(g.added, ["close"]);
  assert.equal(g.lead, "promise_make", "order が空なら順の一番の重点");
  assert.ok(g.errors.includes("handled"));
  assert.equal(parseFocusGold('{"points":[],"added":["relation"],"order":[]}')!.lead, "relation", "お客様の発言が無い番は足した事の一番");
  assert.equal(parseFocusGold('{"points":[],"added":[],"order":["close","close","answer"]}')!.order.join(","), "close,answer");
  assert.equal(parseFocusGold("読めない"), null);
  assert.equal(parseFocusGold("{壊れた"), null);
  const bad = parseFocusGold('{"points":[{"focus":"nope","handled":"answered"}],"order":["nope"]}')!;
  assert.deepEqual(bad.points, [{ focus: null, handled: "answered", rank: null }]);
  assert.ok(bad.errors.includes("order") && bad.errors.includes("rank") && bad.errors.includes("point_focus"));
  assert.equal(bad.lead, null);
});
const gold = (lead: string, order: string[], pts: Array<[string, string]> = []): FocusGold =>
  ({ v: FOCUS_GOLD_VERSION, points: pts.map(([f, h], i) => ({ focus: f as FocusGold["lead"], handled: h as "answered", rank: h === "omitted" ? null : i + 1 })), added: [], order: order as FocusGold["order"], lead: lead as FocusGold["lead"], errors: [] });
t("focusMatchOf: 一番先と同じ・2つ目まで・外れ・正解なし・予測なし", () => {
  const g = gold("promise_make", ["promise_make", "answer", "propose"]);
  assert.equal(focusMatchOf("promise_make", g), "hit");
  assert.equal(focusMatchOf("answer", g), "in2");
  assert.equal(focusMatchOf("propose", g), "miss", "3つ目は外れ");
  assert.equal(focusMatchOf("answer", null), "no_gold");
  assert.equal(focusMatchOf("answer", { ...g, lead: null }), "no_gold");
  assert.equal(focusMatchOf(null, g), "no_pred");
});
const row = (conv: string, step: "P0" | "P1", focus: string | null, o: { ok?: boolean; group?: "fit" | "hold" } = {}): FitRow => ({
  v: "fit-v1", sys: "sys-v1", night: "2026-12-25", group: o.group ?? "fit", conv, n: 1, at: "2026-11-10T03:00:00.000Z", step, blocks: [], model: "m",
  ok: o.ok ?? true, err: null, ms: 1, usage: { in: 1, cached: 0, out: 1, reasoning: 0 }, usd: 0.001,
  ans: o.ok === false ? null : ({ moves: [], dest: null, now: null, focus, why: [], errors: [] } as unknown as FitRow["ans"]),
  truth: { act: "reply:answer", picker: null, aim: [], scene: null, station: null }, score: null,
});
t("focusStatsOf: 段ごと・当てはめる組だけ・読めない行は予測なし・外れの組・後に回した／触れなかった番", () => {
  const gm = new Map<string, FocusGold>([
    ["c1|2026-11-10T03:00:00.000Z", gold("promise_make", ["promise_make", "answer"], [["promise_make", "deferred"], ["answer", "answered"]])],
    ["c2|2026-11-10T03:00:00.000Z", gold("answer", ["answer"], [["answer", "answered"], ["ease", "omitted"]])],
    ["c3|2026-11-10T03:00:00.000Z", gold("close", ["close", "relation"])],
  ]);
  const rows = [
    row("c1", "P0", "promise_make"), row("c2", "P0", "promise_make"), row("c3", "P0", "relation"), row("c4", "P0", "answer"),
    row("c1", "P1", "answer"), row("c2", "P1", null, { ok: false }), row("c3", "P1", "close"),
    row("c1", "P0", "answer", { group: "hold" }),
  ];
  const fb = focusStatsOf(rows, gm);
  assert.deepEqual(Object.keys(fb).sort(), ["P0", "P1"]);
  const p0 = fb.P0!;
  assert.deepEqual({ n: p0.n, hit: p0.hit, in2: p0.in2, miss: p0.miss, noGold: p0.noGold, noPred: p0.noPred }, { n: 4, hit: 1, in2: 1, miss: 1, noGold: 1, noPred: 0 }, "取っておいた組は数えない");
  assert.equal(p0.lead1, 33.3); assert.equal(p0.top2, 66.7);
  assert.deepEqual(p0.pairs, [{ gold: "answer", pred: "promise_make", n: 1 }, { gold: "close", pred: "relation", n: 1 }]);
  assert.deepEqual({ d: p0.deferredTurns, o: p0.omittedTurns }, { d: 1, o: 1 });
  const p1 = fb.P1!;
  assert.deepEqual({ hit: p1.hit, in2: p1.in2, noPred: p1.noPred }, { hit: 1, in2: 1, noPred: 1 }, "読めない行は予測なし");
  const line = focusLineOf(fb, ["P0", "P1"]);
  assert.match(line, /P0 33\.3%／66\.7%（n 3）・P1 50%／100%（n 2）/);
  assert.match(focusLineOf(null, ["P0"]), /測れない/);
});
t("goldMapOf: 読めた行だけ・同じ番は新しい行・版の違う行は使わない", () => {
  const base = { v: FOCUS_GOLD_VERSION, night: "n", conv: "c1", n: 1, at: "a", model: "m", ms: 1, usage: { in: 0, cached: 0, out: 0, reasoning: 0 }, usd: 0, sizes: { cust: 1, sends: 1, chars: 10 } };
  const g1 = gold("answer", ["answer"]), g2 = gold("close", ["close"]);
  const rows: GoldRow[] = [
    { ...base, ok: true, err: null, gold: g1 }, { ...base, ok: false, err: "parse", gold: null }, { ...base, ok: true, err: null, gold: g2 },
    { ...base, conv: "c2", ok: true, err: null, gold: { ...g1, v: "focus-gold-v0" } },
  ];
  const m = goldMapOf(rows);
  assert.equal(m.get("c1|a")?.lead, "close"); assert.equal(m.has("c2|a"), false);
});
t("表と晩の1行: (b) の欄は正解の読みがある晩だけ（無い晩の形は前と同じ）", () => {
  const rows = [row("c1", "P0", "answer")].map((r) => ({ ...r, score: { rank: { path: 1, button: "na", button_picker: "na", kind: 1, meaning: 1 }, miss: null, brier: {}, stationAgree: null } as unknown as FitRow["score"] }));
  const s = summarizeFit(rows, { night: "2026-12-25", at: "x" });
  assert.equal("focus1" in (runLineOf(s).head.P0 ?? {}), false, "正解の読みが無い晩は欄なし");
  s.focusB = focusStatsOf(rows, new Map([["c1|2026-11-10T03:00:00.000Z", gold("answer", ["answer"])]]));
  assert.equal(runLineOf(s).head.P0?.focus1, 100);
});

// 台本の形（写しは CRLF のことがある＝\r?\n で切る）
const src = readFileSync(join(__dirname, "..", "..", "fit-loop.ts"), "utf8");
const code = src.replace(/\/\*[\s\S]*?\*\//g, "").split(/\r?\n/).filter((l) => !/^\s*\/\//.test(l)).join("\n");
t("台本: --gold-b の時だけ・別の名札と別の上限・予測の後に別の呼び出し・札と大きさだけを残す・申込の書類と個人の値の門", () => {
  assert.ok(code.includes('const GOLD_B = has("gold-b");'), "既定 off（印がある時だけ）");
  assert.ok(code.includes('profileFor("openai", FOCUS_GOLD_ROUTE)') && code.includes("openaiRequestOf(profG"), "使い方の表を通す");
  assert.ok(/Math\.min\(3, Math\.max\(0\.2, Number\(arg\("gold-max-usd", "2"\)\)/.test(code), "(b) の上限は別（既定 2・3 まで）");
  assert.ok(code.indexOf("appendFileSync(rowsFile") < code.indexOf("appendFileSync(goldFile"), "予測の行を書いてから正解を読む");
  const gw = code.slice(code.indexOf("const grow: GoldRow"), code.indexOf("appendFileSync(goldFile"));
  assert.ok(!/user|text/.test(gw.replace(/g\.user\.length/g, "")), "正解の行に文を入れない（字数だけ）");
  assert.ok(/pp\.firstDocIdx < end\) gold = \{ skip: "docs" \}/.test(code) && /piiValueSignal\(gu\) \? \{ skip: "pii" \}/.test(code), "申込の書類・個人の値の門");
  assert.ok(code.includes('recordAltUsage({ model, action: o.route, conversationId: null'), "使用量の記録に名札を分けて残す・会話 id は渡さない");
  assert.ok(/if \(existsSync\(gf\)\) s\.focusB = focusStatsOf/.test(code) && /if \(existsSync\(goldFile\)\) s\.focusB = focusStatsOf/.test(code), "--summarize と --run の両方で (b) を数える");
});

console.log(`\nfit-focus-gold: ${pass} ok / ${fail} ng`);
if (fail) process.exitCode = 1;
