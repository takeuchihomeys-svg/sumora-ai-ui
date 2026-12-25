// scripts/lib/__tests__/fit-loop.test.ts — 当てはめの輪（#1721・P0・LLM 0・DB 0）
//   npx tsx scripts/lib/__tests__/fit-loop.test.ts
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  AIX_KEYS, DEFAULT_NIGHT_STEPS, FIT_GRAINS, REPLY_KINDS, blocksOfStep, casesBlockOf, convHash, dictBlockOf, eligibleForFit, estimateRunUsd, fitGrainValue, fitNightKeyOf, fitNightOk,
  fitSetOf, flowLinesOf, flowTextOf, groupOfConv, mapBlockOf, materialsBlockOf, nowLineOf, parseFitAnswer, parseSteps, pickerValueOf, pickerValuesOf, runLineOf, scoreFit, stepStatsOf, summarizeFit,
  systemPromptOf, turnKeyOf, userMessageOf,
  type FitRow, type FitTruth, type FitTurnIn, type FlowItem,
} from "../fit-loop";
import { fitLoopFacts, fitLoopVerdict, FIT_LOOP_STALE_HOURS } from "../fit-loop-files";

let pass = 0, fail = 0;
const t = (name: string, f: () => void) => { try { f(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}: ${(e as Error).message}`); } };
const H = 3_600_000;
const T0 = Date.parse("2026-10-01T01:00:00Z"); // JST 10/01 10:00

t("段の名簿: 段の順に並べる・知らない段とまだ作っていない段（P5・P6）は断る・塊はその段までの回す段（P0 は流れだけ）", () => {
  assert.deepEqual(parseSteps("p4,P0,P2,P1"), { steps: ["P0", "P1", "P2", "P4"], bad: [] });
  assert.deepEqual(parseSteps("P0,P5,P9").bad, ["P5", "P9"]);
  assert.deepEqual(blocksOfStep("P0", DEFAULT_NIGHT_STEPS), []);
  assert.deepEqual(blocksOfStep("P2", DEFAULT_NIGHT_STEPS), ["P1", "P2"]);
  assert.deepEqual(blocksOfStep("P4", DEFAULT_NIGHT_STEPS), ["P1", "P2", "P4"], "P3 を回さない晩の P4 は P3 を持たない");
  assert.deepEqual(blocksOfStep("P4", ["P0", "P1", "P2", "P3", "P4"]), ["P1", "P2", "P3", "P4"]);
});

t("組: 会話の hash で毎回同じ・取っておく組はおよそ5つに1つ", () => {
  assert.equal(convHash("abc"), convHash("abc"));
  assert.notEqual(convHash("abc"), convHash("abd"));
  const ids = Array.from({ length: 2000 }, (_, i) => (i * 2654435761 >>> 0).toString(16).padStart(8, "0").slice(0, 8));
  const hold = ids.filter((x) => groupOfConv(x) === "hold").length / ids.length;
  assert.ok(hold > 0.15 && hold < 0.25, `取っておく割合 ${hold}`);
  assert.equal(groupOfConv(ids[7]), groupOfConv(ids[7]));
});

const mkT = (conv: string, i: number, act: string, o: Partial<FitTurnIn> = {}): FitTurnIn => ({ conv, n: i + 1, at: new Date(T0 + i * 5 * H).toISOString(), act, scope: "in", writerSrc: "device", status: "作り直せる（材料そろう）", station: "proposing", scene: "ack", signal: [], ...o });
t("組の番: 使える番だけ（端末で確か・申込より前・種類が分かる・作り直せる）・比べの行がある番だけ・1会話 perConvMax 番を間を空けて・会話をまたがない組", () => {
  assert.equal(eligibleForFit(mkT("a", 0, "reply:answer")), true);
  assert.equal(eligibleForFit(mkT("a", 0, "reply:answer", { writerSrc: "style" })), false, "文の癖の推定の書き手は使わない");
  assert.equal(eligibleForFit(mkT("a", 0, "aix:unknown")), false);
  assert.equal(eligibleForFit(mkT("a", 0, "reply:answer", { scope: "post_apply" })), false);
  assert.equal(eligibleForFit(mkT("a", 0, "reply:answer", { status: "穴:お客様の通が画像だけ" })), false);
  const convs = Array.from({ length: 40 }, (_, i) => `c${String(i).padStart(7, "0")}`);
  const fitConv = convs.find((c) => groupOfConv(c) === "fit")!;
  const turns = [...convs.flatMap((c) => [0, 1, 2].map((i) => mkT(c, i, i % 2 ? "reply:promise" : "aix:property_send"))), ...Array.from({ length: 9 }, (_, i) => mkT(fitConv, 10 + i, "reply:answer"))];
  const keys = new Set(turns.map(turnKeyOf));
  const all = fitSetOf(turns, keys, { group: "fit", maxTurns: 1000, perConvMax: 4 });
  assert.ok(all.every((e) => groupOfConv(e.conv) === "fit"), "取っておいた組の会話が入らない");
  const many = all.filter((e) => e.conv === fitConv);
  assert.equal(many.length, 4, "1会話 4番まで（12番ある会話）");
  const own = turns.filter((x) => x.conv === fitConv).map((x) => Date.parse(x.at)).sort((a, b) => a - b);
  assert.deepEqual(many.map((e) => Date.parse(e.at)), [own[0], own[4], own[7], own[11]], "多い会話は最初と最後を含めて間を空けて古い順に選ぶ");
  const hold = fitSetOf(turns, keys, { group: "hold", maxTurns: 1000, perConvMax: 4 });
  assert.ok(hold.length > 0 && hold.every((e) => groupOfConv(e.conv) === "hold"), "取っておく組だけ");
  assert.ok(!hold.some((e) => all.some((x) => x.conv === e.conv)), "組どうしで会話が重ならない");
  const capped = fitSetOf(turns, keys, { group: "fit", maxTurns: 30, perConvMax: 4 });
  assert.equal(capped.length, 30, "maxTurns まで埋める");
  const order = capped.map((e) => e.conv).filter((c, i, xs) => i === 0 || xs[i - 1] !== c);
  assert.equal(order.length, new Set(order).size, "同じ会話の番は続けて並ぶ（流れの頭が同じ＝キャッシュ）");
  const none = fitSetOf(turns, new Set(), { group: "fit", maxTurns: 30, perConvMax: 4 });
  assert.equal(none.length, 0, "比べの行（過去の事例と行き先の割合）が無い番は使わない");
  assert.deepEqual(fitSetOf(turns, keys, { group: "fit", maxTurns: 30, perConvMax: 4 }), capped, "毎回同じ番");
});

t("ピッカーの値: 列の物は列（check_pattern・send_mode・app_sub_mode）・ほかは picker_choices の鍵・はい/いいえは true/false・空は null", () => {
  assert.equal(pickerValueOf("property_check_result", { check_pattern: "unavailable", picker_choices: {} }), "unavailable");
  assert.equal(pickerValueOf("property_send", { send_mode: "new_arrival" }), "new_arrival");
  assert.equal(pickerValueOf("property_recommendation", { picker_choices: { pickup_type: "継続ピックアップ" } }), "継続ピックアップ");
  assert.equal(pickerValueOf("property_recommendation", { picker_choices: { pickup_type: "" } }), null, "pickup_type 空は null（ボタン＋ピッカーの粒で数えない）");
  assert.equal(pickerValueOf("meeting_place", { picker_choices: { has_time: true } }), "true");
  assert.equal(pickerValueOf("application_push", { app_sub_mode: "push" }), "push");
  assert.equal(pickerValueOf("estimate_sheet", null), null);
  assert.deepEqual(pickerValuesOf("meeting_place"), ["true", "false"]);
  assert.ok(pickerValuesOf("property_check_result")!.includes("available"));
  assert.equal(pickerValuesOf("cost_breakdown"), null, "数のピッカーは答えに使わない");
});

const it = (min: number, who: FlowItem["who"], text: string, aix: FlowItem["aix"] = null): FlowItem => ({ at: new Date(T0 + min * 60_000).toISOString(), who, text, aix });
t("流れの文: 書き手の札と JST の時刻・同じ押しの AIX の続きの通は1行・長い通は切る・新しい方から残して切った数を頭に・空の通は飛ばす", () => {
  const items = [
    it(0, "customer", "こんにちは\n条件はこちらです"),
    it(5, "takeuchi", "ありがとうございます"),
    it(6, "ours", "  "),
    it(7, "ours", "物件の通1", { type: "property_send", picker: "normal", key: "a1" }),
    it(7, "ours", "物件の通2", { type: "property_send", picker: "normal", key: "a1" }),
    it(9, "staff", "x".repeat(400)),
  ];
  const lines = flowLinesOf(items);
  assert.equal(lines.length, 4);
  assert.equal(lines[0], "[10/01(木) 10:00 お客様] こんにちは / 条件はこちらです");
  assert.ok(lines[2].startsWith("[10/01(木) 10:07 AIX] 物件ピックアップした（") && lines[2].endsWith("×2通"), lines[2]);
  assert.ok(lines[3].endsWith("…") && [...lines[3]].length < 300, "長い通は切る");
  const f = flowTextOf(items, { maxLines: 2 });
  assert.equal(f.shown, 2); assert.equal(f.omitted, 2);
  assert.ok(f.text.includes("（これより前に 2行・略）"));
  const empty = flowTextOf([]);
  assert.ok(empty.text.includes("まだやり取りなし"));
});
t("流れの文は通が増えても前の行の字が変わらない（絶対の時刻・同じ会話の次の番でキャッシュの頭が同じ）", () => {
  const items = [it(0, "customer", "a"), it(3, "takeuchi", "b"), it(60, "customer", "c")];
  const a = flowTextOf(items.slice(0, 2)).text, b = flowTextOf(items).text;
  assert.ok(b.startsWith(a), "前の番の流れの文は次の番の流れの文の頭");
});
t("今の行: お客様の最後の通からの時間・こちらの通が最後ならその後の時間", () => {
  const items = [it(0, "customer", "a"), it(30, "takeuchi", "b")];
  const s = nowLineOf(items, T0 + 2 * H);
  assert.ok(s.startsWith("【今】10/01(木) 12:00"));
  assert.ok(s.includes("お客様の最後の通から 2時間") && s.includes("こちらの最後の通から 1.5時間"), s);
  assert.ok(nowLineOf([], T0).includes("お客様の通はまだ無い"));
});
t("段の塊: 地図（駅・分かれ道・場面・合図・地図の次の AIX）・過去の事例（数・段・割合・その後）・辞書（全部のボタン）・手元の材料（押した AIX・約束・これまでの一手）", () => {
  const m = mapBlockOf({ station: "proposing", stationName: "物件の提案（反応待ち）", branch: "condition_change", branchName: "条件変更", scene: "cost", signal: ["その他", "費用を気にする"], mapNext: ["estimate_sheet"] });
  assert.ok(m.includes("物件の提案（反応待ち）") && m.includes("条件変更") && m.includes("費用") && m.includes("費用を気にする") && !m.includes("その他") && m.includes("見積書送る（estimate_sheet）"), m);
  const c = casesBlockOf({ level: "L2", n: 42, top: [{ act: "reply:promise", share: 0.31 }, { act: "aix:property_send", share: 0.19 }] }, { reply24: 0.82, viewing14: 0.21 });
  assert.ok(c.includes("42番") && c.includes("駅＋分かれ道＋場面") && c.includes("返信 確かめる・探す・送ると約束する 31%") && c.includes("AIX 物件ピックアップした 19%") && c.includes("24時間の内にお客様の返事 82%") && c.includes("14日の内に内覧 21%"), c);
  assert.ok(casesBlockOf(null, {}).includes("事例なし"));
  const d = dictBlockOf();
  for (const k of AIX_KEYS) assert.ok(d.includes(`■ ${k} `), `辞書に ${k}`);
  assert.ok(d.includes("unavailable 物件なかった:"));
  const items = [it(0, "customer", "a"), it(5, "ours", "x", { type: "property_send", picker: "normal", key: "k1" }), it(6, "ours", "y", { type: "property_send", picker: "normal", key: "k1" }), it(9, "takeuchi", "空室状況を確認させて頂きます！"), it(10, "staff", "z")];
  const hist = items.map((x) => ({ sender: x.who === "customer" ? "customer" : "staff", text: x.text, created_at: x.at, aixType: x.aix?.type ?? null }));
  const p4 = materialsBlockOf(items, hist, T0 + 3 * H, ["reply:promise", "aix:property_send"]);
  assert.ok(p4.includes("物件ピックアップした") && p4.includes(" 1回（最後 3時間前）"), `同じ押しの2通は1回: ${p4}`);
  assert.ok(p4.includes("開いている約束: あり（確かめる約束）"), p4);
  assert.ok(p4.includes("返信 確かめる・探す・送ると約束する → AIX 物件ピックアップした") && p4.includes("従業員の通 1通"), p4);
});
t("段の文は前の段の文の続き（同じ番の段どうしでキャッシュの頭が同じ）・P0 は流れと今だけ", () => {
  const parts = { flow: "【流れ】\n[x] y", now: "【今】z", blocks: { P1: "【P1】a", P2: "【P2】b", P4: "【P4】c" } };
  const ms = DEFAULT_NIGHT_STEPS.map((s) => userMessageOf(parts, s, DEFAULT_NIGHT_STEPS));
  assert.equal(ms[0], "【流れ】\n[x] y\n\n【今】z");
  for (let i = 1; i < ms.length; i++) assert.ok(ms[i].startsWith(ms[i - 1]), `${DEFAULT_NIGHT_STEPS[i]} は ${DEFAULT_NIGHT_STEPS[i - 1]} の続き`);
  assert.ok(ms[3].includes("【P4】c") && !ms[2].includes("【P4】"));
});
t("指示文: 全部のボタン・返信の型が載る・中の答えの例がそのまま読めて札の外れが無い（指示文と読みの食い違いを止める）", () => {
  const s = systemPromptOf();
  for (const k of AIX_KEYS) assert.ok(s.includes(`- ${k}: `), `ボタン ${k}`);
  for (const k of REPLY_KINDS) assert.ok(s.includes(`- ${k}: `), `返信の型 ${k}`);
  const ex = s.split("\n").find((l) => l.startsWith('{"now"'))!;
  const a = parseFitAnswer(ex)!;
  assert.deepEqual(a.errors, [], `例の答えの札の外れ: ${a.errors.join(",")}`);
  assert.equal(a.moves.length, 3);
  assert.equal(systemPromptOf(), s, "毎回同じ文（キャッシュ）");
});
t("答えの読み: 囲いと前後の文を外す・札に無い値は落として数える・同じ手は1つ・確からしさは 0〜1・文の欄は残さない", () => {
  const raw = "```json\n" + JSON.stringify({
    now: { station: "proposing", target: "cost", intent: "question", feeling: "nope", open_promise: true, note: "お客様の文の写し" },
    dest: { reply24: 1.4, viewing14: "0.3", apply30: -1, stop7: null, main: "viewing", days: "5" },
    moves: [
      { path: "aix", button: "estimate_sheet", picker: "single", p: 0.6 },
      { path: "aix", button: "estimate_sheet", picker: "single", p: 0.2 },
      { path: "aix", button: "no_such_button", p: 0.1 },
      { path: "aix", button: "property_check_result", picker: "made_up", p: 0.1 },
      { path: "reply", kind: "promise", p: 0.1 },
    ],
    focus: "promise_keep", why: ["customer_asked", "free text", "customer_asked"], reason: "長い説明の文",
  }) + "\n```\nおわり";
  const a = parseFitAnswer(raw)!;
  assert.deepEqual(a.moves.map((m) => `${m.act}|${m.picker}`), ["aix:estimate_sheet|single", "aix:property_check_result|null", "reply:promise|null"]);
  assert.ok(a.errors.includes("button") && a.errors.includes("picker") && a.errors.includes("dest.stop7"));
  assert.equal(a.dest.reply24, 1); assert.equal(a.dest.viewing14, 0.3); assert.equal(a.dest.apply30, 0); assert.equal(a.dest.days, 5); assert.equal(a.dest.main, "viewing");
  assert.equal(a.now.feeling, null); assert.equal(a.now.open_promise, true);
  assert.deepEqual(a.why, ["customer_asked"]);
  const js = JSON.stringify(a);
  assert.ok(!js.includes("お客様の文の写し") && !js.includes("長い説明の文") && !js.includes("free text"), "文は残さない");
  assert.equal(parseFitAnswer("JSON ではない"), null);
  assert.equal(parseFitAnswer("{壊れた"), null);
  assert.ok(parseFitAnswer('{"moves":[]}')!.errors.includes("moves"));
});
const truth = (act: string, picker: string | null = null, o: Partial<FitTruth> = {}): FitTruth => ({
  act, picker, aim: [], near: { next: [], prev: [] }, y: { reply24: true, viewing14: false, apply30: false, stop7: false }, base: { A0: { reply24: 0.7, viewing14: 0.2 }, A1: { reply24: 0.75, viewing14: 0.1 } }, station: "proposing", scene: "cost", ...o,
});
const ans = (moves: Array<[string, string | null]>, dest: Record<string, number> = { reply24: 0.9, viewing14: 0.1, apply30: 0.1, stop7: 0.05 }, station = "proposing") =>
  parseFitAnswer(JSON.stringify({ now: { station }, dest, moves: moves.map(([act, picker]) => (act.startsWith("aix:") ? { path: "aix", button: act.slice(4), picker } : { path: "reply", kind: act.slice(6) })) }))!;
t("数え: 粒ごとの順位（道・ボタン・ボタン＋ピッカー・返信の型・意味）・正解のピッカーが空ならボタン＋ピッカーは数えない・外れの型・行き先の Brier の材料・駅の読み", () => {
  const a = ans([["reply:promise", null], ["aix:property_send", "normal"], ["aix:property_send", "widen"]]);
  const s = scoreFit(a, truth("aix:property_send", "widen"));
  assert.deepEqual(s.rank, { path: 2, button: 2, button_picker: 3, kind: 2, meaning: 2 });
  assert.equal(s.miss, "promise_but_onhand", "確かめる約束と出たが竹内さんは物件を送った");
  const na = scoreFit(a, truth("aix:property_send", null));
  assert.equal(na.rank.button_picker, "na");
  const r = scoreFit(a, truth("reply:answer"));
  assert.equal(r.rank.path, 1); assert.equal(r.rank.button, 1); assert.equal(r.rank.button_picker, 1); assert.equal(r.rank.kind, null);
  assert.equal(r.rank.meaning, null);
  assert.deepEqual(s.brier.reply24, { p: 0.9, y: 1, a0: 0.7, a1: 0.75 });
  assert.equal(s.brier.stop7?.y, 0);
  assert.equal(s.stationAgree, true);
  assert.equal(scoreFit(ans([["reply:answer", null]], undefined, "hearing"), truth("reply:answer")).stationAgree, false);
  assert.equal(fitGrainValue("meaning", "aix:property_recommendation", null), fitGrainValue("meaning", "aix:property_send", null), "物件を送る2つのボタンは同じ意味");
  for (const g of FIT_GRAINS) assert.ok(g in s.rank);
});
const row = (conv: string, step: FitRow["step"], act: string, picker: string | null, moves: Array<[string, string | null]>, o: Partial<FitRow> = {}): FitRow => {
  const a = ans(moves);
  const tr = truth(act, picker);
  return { v: "fit-v1", sys: "sys-v1", night: "2026-12-25", group: "fit", conv, n: 1, at: "2026-10-01T00:00:00.000Z", step, blocks: [], model: "gpt-6.2-sol", ok: true, err: null, ms: 10, usage: { in: 100, cached: 50, out: 20, reasoning: 5 }, usd: 0.01, ans: a, truth: { act, picker, aim: [], scene: "cost", station: "proposing" }, score: scoreFit(a, tr), ...o };
};
t("表: 段ごとの当たり（粒×1〜3つ目）・Brier と A0／A1 比の技量・(d) 意味ごとのボタンとピッカー・読めない答え・費用・晩の1行", () => {
  const rows: FitRow[] = [
    row("a", "P0", "aix:estimate_sheet", "single", [["reply:promise", null], ["aix:estimate_sheet", "multi"]], { at: "2026-10-01T00:00:00.000Z" }),
    row("a", "P2", "aix:estimate_sheet", "single", [["aix:estimate_sheet", "single"]], { at: "2026-10-01T00:00:00.000Z" }),
    row("b", "P0", "reply:answer", null, [["reply:answer", null]], { at: "2026-10-02T00:00:00.000Z" }),
    row("b", "P2", "reply:answer", null, [["reply:answer", null]], { at: "2026-10-02T00:00:00.000Z" }),
    { ...row("c", "P0", "reply:wait", null, [["reply:answer", null]], { at: "2026-10-03T00:00:00.000Z" }), ok: false, err: "parse", ans: null, score: null },
  ];
  const p0 = stepStatsOf(rows.filter((r) => r.step === "P0"));
  assert.equal(p0.n, 3); assert.equal(p0.parseFail, 1);
  assert.deepEqual(p0.hit.kind.at, [50, 100, 100]);
  assert.deepEqual(p0.hit.button_picker.at, [50, 50, 50], "見積の番は single を当てていない");
  const p2 = stepStatsOf(rows.filter((r) => r.step === "P2"));
  assert.deepEqual(p2.hit.kind.at, [100, 100, 100]);
  assert.deepEqual(p2.byButton, [{ meaning: "見積", n: 1, button1: 100, pickerGivenButton: 100, pickerN: 1 }]);
  assert.ok(p0.brier.reply24 && p0.brier.reply24.n === 2 && p0.brier.reply24.skillA0 !== null);
  const s = summarizeFit(rows, { night: "2026-12-25", at: "2026-12-25T15:00:00.000Z" });
  assert.deepEqual(s.steps, ["P0", "P2"]);
  assert.equal(s.groups.fit!.turns, 3);
  assert.equal(s.calls, 5); assert.equal(s.usd, 0.05);
  const inf = s.informative.find((x) => x.scene === "費用")!;
  assert.equal(inf.differ, 1, "見積の番は P0 で外れ P2 で当たった＝段で変わった");
  const line = runLineOf(s);
  assert.equal(line.turns, 3); assert.equal(line.parseFail, 1); assert.equal(line.head.P2!.kind1, 100);
});
t("流れの点検の行: 読んでいない／まだ回っていない＝？・36時間より古い／番が少ない／読めない答えが多い＝赤・ほかは緑（一番良い段と P0 を出す）", () => {
  const NOW = Date.parse("2026-12-26T03:00:00Z");
  const last = { at: new Date(NOW - 5 * H).toISOString(), night: "2026-12-25", v: "fit-v1", sys: "sys-v1", model: "gpt-6.2-sol", steps: ["P0", "P4"] as FitRow["step"][], turns: 120, calls: 480, usd: 5.1, parseFail: 4, head: { P0: { kind1: 30, kind3: 60, button1: 50, bp1: 20, path1: 60 }, P4: { kind1: 41, kind3: 70, button1: 60, bp1: 30, path1: 70 } } };
  assert.equal(fitLoopVerdict(undefined, NOW).state, "unknown");
  assert.equal(fitLoopVerdict(null, NOW).state, "unknown");
  const ok = fitLoopVerdict({ last, runs: 1 }, NOW);
  assert.equal(ok.state, "ok"); assert.ok(ok.why.includes("P4 41%") && ok.why.includes("P0 30%"), ok.why);
  assert.equal(fitLoopVerdict({ last: { ...last, at: new Date(NOW - (FIT_LOOP_STALE_HOURS + 1) * H).toISOString() }, runs: 1 }, NOW).state, "bad");
  assert.equal(fitLoopVerdict({ last: { ...last, turns: 10 }, runs: 1 }, NOW).state, "bad");
  assert.equal(fitLoopVerdict({ last: { ...last, parseFail: 200 }, runs: 1 }, NOW).state, "bad");
  const noHead = { ...last } as Partial<typeof last>; delete noHead.head;
  const nh = fitLoopVerdict({ last: noHead as typeof last, runs: 1 }, NOW);
  assert.equal(nh.state, "bad", "head の無い行は投げずに赤（投げると流れの点検で ？ のまま＝赤にならない）"); assert.ok(nh.why.includes("head）が無い"), nh.why);
  // 欄の欠けた行（古い版・途中で切れた行）: 緑と言わない・投げない（12/25 の点検で at だけの行が「undefined番」の緑になっていた）
  const atOnly = fitLoopVerdict({ last: { at: last.at } as unknown as typeof last, runs: 1 }, NOW);
  assert.equal(atOnly.state, "bad"); assert.ok(atOnly.why.startsWith("数えた番が少ない（0番") && !atOnly.why.includes("undefined"), atOnly.why);
  assert.equal(fitLoopVerdict({ last: { ...last, turns: "120" as unknown as number }, runs: 1 }, NOW).state, "ok", "数の欄が文字でも数として読む");
  assert.equal(fitLoopVerdict({ last: { ...last, at: "壊れた時刻" }, runs: 1 }, NOW).state, "bad", "時刻が読めない行は古いのと同じ赤");
  const s = summarizeFit([], { night: "2026-12-25", at: new Date(NOW).toISOString() });
  assert.ok(runLineOf(s).head && typeof runLineOf(s).head === "object", "晩の1行は必ず head を持つ（無いと流れの点検が読めない）");
  const filesSrc = readFileSync(join(__dirname, "..", "fit-loop-files.ts"), "utf8");
  // 2026-12-25 統括役（合流 tmp-merge-1225m）: 写しは autocrlf で CRLF＝split("\n") だと行末に \r が残り「;$」が当たらず落ちていた（W2 の写しは LF で通っていた）→ \r?\n で切る
  const imps = filesSrc.split(/\r?\n/).filter((l) => /^import /.test(l));
  assert.ok(imps.every((l) => /from "node:(fs|path)"/.test(l) || /^import type .* from "\.\/fit-loop";$/.test(l)), `流れの点検の読む口は node と型だけを読む（輪の部品を読み込まない）: ${imps.join(" | ")}`);
  const dir = mkdtempSync(join(tmpdir(), "fitloop-"));
  try {
    assert.equal(fitLoopFacts(dir), null, "置き場が無ければ null");
    mkdirSync(join(dir, "fit-loop"), { recursive: true });
    writeFileSync(join(dir, "fit-loop", "runs.jsonl"), [JSON.stringify(last), "{壊れた", JSON.stringify({ ...last, at: new Date(NOW - 30 * H).toISOString(), turns: 7 })].join("\n") + "\n");
    const f = fitLoopFacts(dir)!;
    assert.equal(f.runs, 2); assert.equal(f.last!.turns, 120, "時刻の一番新しい行");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
t("費用の見込み・晩の鍵・夜の窓（JST 22時〜翌8時半）", () => {
  const price = { in: 2, read: 0.1, out: 10 };
  const a = estimateRunUsd({ turns: 100, steps: 4, sysChars: 5000, flowChars: 4000, blockChars: [200, 250, 400], outTok: 800, price });
  const b = estimateRunUsd({ turns: 100, steps: 4, sysChars: 5000, flowChars: 4000, blockChars: [200, 250, 400], outTok: 1600, price });
  assert.ok(a.usd > 2 && a.usd < 8, `${a.usd}`); assert.ok(b.usd > a.usd);
  const j = (s: string) => Date.parse(`${s}+09:00`);
  assert.equal(fitNightKeyOf(j("2026-12-25T22:10:00")), "2026-12-25");
  assert.equal(fitNightKeyOf(j("2026-12-26T05:00:00")), "2026-12-25", "22時と翌5時は同じ晩");
  assert.equal(fitNightOk(j("2026-12-25T22:00:00")), true);
  assert.equal(fitNightOk(j("2026-12-25T21:59:00")), false);
  assert.equal(fitNightOk(j("2026-12-26T08:29:00")), true);
  assert.equal(fitNightOk(j("2026-12-26T08:30:00")), false);
  assert.equal(fitNightOk(j("2026-12-26T12:00:00")), false);
});
t("台本の形: テストの入口の後に LLM の口を読む・使い方の表（profileFor openai conductor_fit）を通す・夜の窓で止める・会話 id は渡さない・頁で読む・名前の残りを数える", () => {
  const src = readFileSync(join(__dirname, "..", "..", "fit-loop.ts"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const iH = src.indexOf("await setupLlmTest(\"fit-loop\")"), iP = src.indexOf("await import(\"../app/lib/provider-profile\")"), iR = src.indexOf("await import(\"../app/lib/llm-usage-recorder\")"), iA = src.indexOf("await import(\"../app/lib/llm-alt-provider\")");
  assert.ok(iH > 0 && iP > iH && iR > iH && iA > iH, "LLM の口はテストの入口の後に読む");
  assert.ok(!/^import[^\n]*(llm-alt-provider|llm-usage-recorder|provider-profile|llm-test-harness)/m.test(src), "LLM の口を頭で読まない");
  assert.ok(src.includes("profileFor(\"openai\", ROUTE)") && src.includes("const ROUTE = \"conductor_fit\"") && src.includes("openaiRequestOf(prof"), "使い方の表を通す");
  assert.ok(/if \(!fitNightOk\(Date\.now\(\)\)\) \{ console\.error/.test(src) && src.includes("stopWhy = \"夜の窓の終わり"), "夜の窓で断る・止める");
  assert.ok(src.includes("conversationId: null"), "会話 id は使用量の記録にも渡さない");
  const froms = [...src.matchAll(/(?<!\b(?:Array|Buffer))\.from\([^)]*\)[^;]*;/g)].map((m) => m[0]);
  assert.ok(froms.length >= 2 && froms.every((s) => /\.range\(|\.limit\(/.test(s)), `DB の読みは全部 頁（range）か上限（limit）つき: ${froms.filter((s) => !/\.range\(|\.limit\(/.test(s)).length}本 外れ`);
  assert.ok(src.includes(".range(i, i + 999)") && src.includes("keepDates: true") && src.includes("piiValueSignal(longest)"), "頁・伏せ・出口の網");
  assert.ok(src.includes("Math.min(10,") && src.includes("h.finish()"), "上限は $10 まで・終わりに入口の数え");
});

console.log(`\nfit-loop: ${pass} ok / ${fail} ng`);
if (fail) process.exitCode = 1;
