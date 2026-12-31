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
  NO_STATION, STATION_TABLE_VERSION, runStationOf, stationActTableOf, stationTableLinesOf,
  FIT_DB_RETRY_WAIT_MS, FIT_DB_STREAK_STOP, dbStreakOf, readWithRetry,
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
// 2026-12-30 作業員W2（台帳 #2107・柱4）: 駅×竹内さんの一手の表（P0→P1・当てはめる組・組がそろった番だけ・粒は道・ボタン・型の1つ目・会話の id は出さない）
const sr = (conv: string, step: FitRow["step"], act: string, station: string | null, h: [boolean, boolean, boolean], o: Partial<FitRow> = {}): FitRow => ({
  v: "fit-v1", sys: "sys-v1", night: "2026-12-29", group: "fit", conv, n: 1, at: "2026-12-01T00:00:00.000Z", step, blocks: [], model: "m", ok: true, err: null, ms: 1,
  usage: { in: 1, cached: 0, out: 1, reasoning: 0 }, usd: 0.001, ans: null, truth: { act, picker: null, aim: [], scene: null, station },
  score: { rank: { path: h[0] ? 1 : 2, button: h[1] ? 1 : null, button_picker: "na", kind: h[2] ? 1 : 3, meaning: null }, miss: null, brier: {}, stationAgree: null },
  ...o,
});
const Y = true, N = false;
const stRows: FitRow[] = [
  sr("conv-aaaa1111", "P0", "reply:promise", "proposing", [Y, Y, N]), sr("conv-aaaa1111", "P1", "reply:promise", "proposing", [Y, Y, Y]),
  sr("conv-aaaa1111", "P2", "reply:promise", "proposing", [N, N, N]),
  sr("conv-bbbb2222", "P0", "aix:estimate_sheet", "proposing", [Y, N, Y]), sr("conv-bbbb2222", "P1", "aix:estimate_sheet", "proposing", [Y, Y, N]),
  sr("conv-iiii9999", "P0", "reply:promise", "proposing", [N, N, N]), sr("conv-iiii9999", "P1", "reply:promise", "proposing", [N, N, N]),
  sr("conv-cccc3333", "P0", "reply:promise", "pickup", [Y, Y, Y]), sr("conv-cccc3333", "P1", "reply:promise", "pickup", [N, N, N]),
  sr("conv-hhhh8888", "P0", "reply:promise", "pickup", [Y, Y, Y]), sr("conv-hhhh8888", "P1", "reply:promise", "pickup", [Y, Y, Y]),
  { ...sr("conv-hhhh8888", "P1", "reply:promise", "pickup", [N, N, N]), ok: false, err: "parse", score: null }, // 同じ番・同じ段の2つ目（晩の続き）＝ok の行を残す
  sr("conv-gggg7777", "P0", "reply:wait", null, [N, N, N]), sr("conv-gggg7777", "P1", "reply:wait", null, [Y, N, N]),
  // 数えない番: P1 が読めない・P1 が無い・取っておいた組
  sr("conv-dddd4444", "P0", "reply:answer", "pickup", [Y, Y, Y]), { ...sr("conv-dddd4444", "P1", "reply:answer", "pickup", [N, N, N]), ok: false, err: "parse", score: null },
  sr("conv-eeee5555", "P0", "reply:answer", "hearing", [Y, Y, Y]),
  sr("conv-ffff6666", "P0", "reply:answer", "proposing", [Y, Y, Y], { group: "hold" }), sr("conv-ffff6666", "P1", "reply:answer", "proposing", [N, N, N], { group: "hold" }),
];
const gc = (n: number, a: number, b: number, up: number, down: number) => ({ n, a, b, up, down });
t("#2107 駅×一手の表: 組がそろった番だけ（当てはめる組・P0 と P1 がどちらも ok・P2 と取っておいた組は外）・駅は番の多い順・粒ごとに 1つ目の当たりの前→後と ✕→○／○→✕・下げた駅と効いた駅・升の同じ印", () => {
  const tb = stationActTableOf(stRows)!;
  assert.equal(tb.v, STATION_TABLE_VERSION); assert.equal(tb.a, "P0"); assert.equal(tb.b, "P1");
  assert.equal(tb.pairs, 6, "読めない P1・P1 の無い番・取っておいた組は数えない");
  assert.deepEqual(tb.stations.map((s) => [s.station, s.n]), [["proposing", 3], ["pickup", 2], [NO_STATION, 1]]);
  assert.deepEqual(tb.stations[0].grains, { path: gc(3, 2, 2, 0, 0), button: gc(3, 1, 2, 1, 0), kind: gc(3, 1, 1, 1, 1) }, "駅では差し引き 0 の型も ✕→○ と ○→✕ を残す");
  assert.deepEqual(tb.stations[1].grains, { path: gc(2, 2, 1, 0, 1), button: gc(2, 2, 1, 0, 1), kind: gc(2, 2, 1, 0, 1) }, "同じ番の P1 の2つ目（読めない）は ok の行を残す");
  assert.deepEqual(tb.stations[2].grains, { path: gc(1, 0, 1, 1, 0), button: gc(1, 0, 0, 0, 0), kind: gc(1, 0, 0, 0, 0) });
  assert.deepEqual(tb.cells.map((c) => [c.station, c.act, c.n]), [["proposing", "reply:promise", 2], ["proposing", "aix:estimate_sheet", 1], ["pickup", "reply:promise", 2], [NO_STATION, "reply:wait", 1]]);
  assert.deepEqual(tb.cells[0].grains.kind, gc(2, 0, 1, 1, 0));
  assert.deepEqual(tb.cells[1].grains, { path: gc(1, 1, 1, 0, 0), button: gc(1, 0, 1, 1, 0), kind: gc(1, 1, 0, 0, 1) });
  const ids = (xs: ReadonlyArray<{ station: string; act: string | null; grain: string; net: number }>) => xs.map((m) => `${m.station}|${m.act ?? "-"}|${m.grain}|${m.net}`);
  assert.deepEqual(ids(tb.down), ["pickup|-|path|-1", "pickup|-|button|-1", "pickup|-|kind|-1"], "下げた駅＝○→✕ の多い粒（駅の並び→粒の順）");
  assert.deepEqual(ids(tb.up), ["proposing|-|button|1", `${NO_STATION}|-|path|1`], "効いた駅（差し引き 0 の proposing の型はどちらにも入らない）");
  assert.deepEqual(ids(tb.downCells), ["proposing|aix:estimate_sheet|kind|-1", "pickup|reply:promise|path|-1", "pickup|reply:promise|button|-1", "pickup|reply:promise|kind|-1"], "駅では差し引き 0 でも升で下げた所を見落とさない");
  assert.deepEqual(ids(tb.upCells), ["proposing|reply:promise|kind|1", "proposing|aix:estimate_sheet|button|1", `${NO_STATION}|reply:wait|path|1`]);
});
t("#2107 駅×一手の表: P0 か P1 を回さない晩・同じ段どうしは null（欠けではない）・P1 が全部読めない晩は組 0 の表・取っておいた組だけの P1 は null", () => {
  assert.equal(stationActTableOf(stRows.filter((r) => r.step !== "P1")), null);
  assert.equal(stationActTableOf(stRows.filter((r) => r.step !== "P0")), null);
  assert.equal(stationActTableOf(stRows, "P1", "P1"), null);
  assert.equal(stationActTableOf(stRows.filter((r) => r.step !== "P1" || r.group === "hold")), null, "当てはめる組に P1 が無い");
  const none = stationActTableOf(stRows.map((r) => (r.step === "P1" ? { ...r, ok: false, score: null } : r)))!;
  assert.equal(none.pairs, 0); assert.deepEqual([none.stations, none.cells, none.down, none.up, none.downCells, none.upCells], [[], [], [], [], [], []]);
  const p2 = stationActTableOf(stRows, "P0", "P2")!;
  assert.equal(p2.pairs, 1, "比べる段は引数で選べる（P0→P2 は conv-aaaa1111 だけ）"); assert.deepEqual(p2.stations[0].grains.path, gc(1, 1, 0, 0, 1));
});
t("#2107 表と晩の1行: summarizeFit が表を持つ（P1 の無い晩は null）・晩の1行の st は小さい形（駅|粒・駅|一手|粒）", () => {
  const s = summarizeFit(stRows, { night: "2026-12-29", at: "2026-12-29T15:00:00.000Z" });
  assert.deepEqual(s.stationTable, stationActTableOf(stRows));
  assert.deepEqual(runLineOf(s).st, {
    v: STATION_TABLE_VERSION, a: "P0", b: "P1", pairs: 6, stations: 3, down: ["pickup|path", "pickup|button", "pickup|kind"], up: ["proposing|button", `${NO_STATION}|path`],
    downCells: ["proposing|aix:estimate_sheet|kind", "pickup|reply:promise|path", "pickup|reply:promise|button", "pickup|reply:promise|kind"],
    upCells: ["proposing|reply:promise|kind", "proposing|aix:estimate_sheet|button", `${NO_STATION}|reply:wait|path`],
  });
  const s0 = summarizeFit(stRows.filter((r) => r.step !== "P1"), { night: "2026-12-29", at: "x" });
  assert.equal(s0.stationTable, null); assert.equal(runLineOf(s0).st, null); assert.equal(runStationOf(undefined), null);
});
t("#2107 印字: 下げた駅・効いた駅・升の行・駅ごとの粒（前→後/n・✕→○・○→✕）・一手は上から maxActs まで・会話の id は出さない・無い時の文", () => {
  const L = stationTableLinesOf(stationActTableOf(stRows), { maxActs: 1 });
  assert.ok(L[0].includes("P0→P1") && L[0].includes("組がそろった番 6"), L[0]);
  assert.ok(L[0].includes("下げた駅 pickup の道（✕→○ 0・○→✕ 1・2番）・pickup のボタン（✕→○ 0・○→✕ 1・2番）・pickup の型（✕→○ 0・○→✕ 1・2番）"), L[0]);
  assert.ok(L[0].includes(`効いた駅 proposing のボタン（✕→○ 1・○→✕ 0・3番）・${NO_STATION} の道（✕→○ 1・○→✕ 0・1番）`), L[0]);
  assert.ok(L[1].includes("升で下げた所 proposing×aix:estimate_sheet の型（✕→○ 0・○→✕ 1・1番）"), L[1]);
  assert.ok(L.includes("     proposing 3番: 道 2→2/3（✕→○ 0・○→✕ 0）｜ボタン 1→2/3（✕→○ 1・○→✕ 0）｜型 1→1/3（✕→○ 1・○→✕ 1）"), L.join("\n"));
  assert.ok(L.includes("       reply:promise 2番: 道 1→1/2（✕→○ 0・○→✕ 0）｜ボタン 1→1/2（✕→○ 0・○→✕ 0）｜型 0→1/2（✕→○ 1・○→✕ 0）"), L.join("\n"));
  assert.ok(L.includes("       ほか 1 の一手（1番）"), "proposing の2つ目の一手は maxActs 1 で畳む");
  assert.ok(!L.some((l) => l.includes("aix:estimate_sheet 1番:")), "maxActs 1 の時は2つ目の一手の行を出さない");
  assert.ok(!L.some((l) => l.includes("conv-")), "会話の id を出さない");
  assert.ok(stationTableLinesOf(null)[0].includes("表なし（欠けではない）"));
  assert.ok(stationTableLinesOf(undefined)[0].includes("欄が無い"));
  const src = readFileSync(join(__dirname, "..", "..", "fit-loop.ts"), "utf8");
  assert.ok(/\n\s+for \(const l of stationTableLinesOf\(s\.stationTable\)\) L\.push\(l\);/.test(src), "printSummary（--run と --summarize の両方）が表を出す");
});
t("#2107 流れの点検 fit_loop_nightly: P0 と P1 を回した晩なのに表（st）が無い＝赤・表がある晩は1行の終わりに数・P1 を回さない晩は今までの1行・古さの赤が先", () => {
  const NOW = Date.parse("2026-12-30T03:00:00Z");
  const base = runLineOf(summarizeFit(stRows, { night: "2026-12-29", at: new Date(NOW - 5 * H).toISOString() }));
  const last = { ...base, turns: 60, calls: 120, head: { P0: { kind1: 30, kind3: 60, button1: 50, bp1: 20, path1: 60 }, P1: { kind1: 38, kind3: 70, button1: 58, bp1: 22, path1: 75 } } };
  const ok = fitLoopVerdict({ last, runs: 1 }, NOW);
  assert.equal(ok.state, "ok", ok.why);
  assert.ok(ok.why.endsWith("・駅×一手の表 下げた駅 3（pickup|path・pickup|button・pickup|kind）・効いた駅 2・升で下げた 4"), ok.why);
  const { st: _st, ...noSt } = last;
  const miss = fitLoopVerdict({ last: noSt, runs: 1 }, NOW);
  assert.equal(miss.state, "bad"); assert.ok(miss.why.startsWith("P0 と P1 を回した晩なのに駅×竹内さんの一手の表（#2107・st）が晩の1行に無い") && miss.why.endsWith("・駅×一手の表 欄なし"), miss.why);
  const nul = fitLoopVerdict({ last: { ...last, st: null }, runs: 1 }, NOW);
  assert.equal(nul.state, "ok"); assert.ok(nul.why.endsWith("・駅×一手の表 表なし"), nul.why);
  const p4 = fitLoopVerdict({ last: { ...noSt, steps: ["P0", "P4"] as FitRow["step"][] }, runs: 1 }, NOW);
  assert.equal(p4.state, "ok"); assert.ok(!p4.why.includes("駅×一手"), "P1 を回さない晩は表を待たない＝今までの1行のまま");
  const stale = fitLoopVerdict({ last: { ...noSt, at: new Date(NOW - 40 * H).toISOString() }, runs: 1 }, NOW);
  assert.equal(stale.state, "bad"); assert.ok(stale.why.startsWith("当てはめの輪が 40時間 回っていない"), stale.why);
  const weird = fitLoopVerdict({ last: { ...last, st: { down: "壊れた" } as unknown as typeof last.st }, runs: 1 }, NOW);
  assert.equal(weird.state, "ok"); assert.ok(weird.why.endsWith("・駅×一手の表 下げた駅 0・効いた駅 0・升で下げた 0"), "欄の形が崩れていても投げない");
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

// 2026-12-30 作業員W2（台帳 #1721 (3)・統括役 12/30 15時台の OK）: 12/29 の晩 -r1 は DB の切れ（conversations: TypeError: fetch failed）で作業の輪ごと落ち、
//   晩の表と晩の1行を書かずに終わりの番号 1。読み直し1回・読めない会話は飛ばす・3会話続けて止める・飛ばしても止めても晩の1行を書く
t("#1721 (3) 台本の形（DB の切れ）: 会話の読みを readWithRetry で包む・読めない会話は db で飛ばす・3会話で止める・途中の投げは error で飛ばす・晩の表と晩の1行は必ず書く", () => {
  const src = readFileSync(join(__dirname, "..", "..", "fit-loop.ts"), "utf8").replace(/\r\n/g, "\n").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const w0 = src.indexOf("const worker = async () => {"), w1 = src.indexOf("await Promise.all(Array.from({ length: concurrency }, () => worker()));");
  assert.ok(w0 > 0 && w1 > w0, "作業の輪");
  const w = src.slice(w0, w1);
  assert.ok(w.includes("await readWithRetry(() => readConv(sb, c))") && !/await readConv\(/.test(w), "作業の輪の中で会話を裸で読まない（投げると輪ごと落ちる）");
  const iDb = w.indexOf("skip(\"db\", es.length)"), iF = w.indexOf("dbStreak.fail()"), iStop = w.indexOf("stopWhy = st"), iOk = w.indexOf("dbStreak.ok()"), iTry = w.indexOf("try {"), iCatch = w.indexOf("} catch (err) {"), iErr = w.indexOf("skip(\"error\"");
  const idx = [iDb, iF, iStop, iOk, iTry, iCatch, iErr];
  assert.ok(idx.every((i) => i > 0) && idx.every((i, k) => k === 0 || i > idx[k - 1]), `並び（飛ばす→数える→止める→読めたら 0→会話の中→投げを受ける→error で飛ばす）: ${idx.join(",")}`);
  assert.ok(w.slice(iDb, iOk).includes("continue;"), "読めない会話は次の会話へ");
  const after = src.slice(w1, src.indexOf("printSummary(s, L);", w1));
  assert.ok(after.includes("existsSync(rowsFile) ? readJsonl<FitRow>(rowsFile)"), "行が1つも無い晩も投げずに 0番");
  assert.ok(after.includes("writeFileSync(join(outDir, \"summary.json\")") && after.includes("runLineOf(s, { stop: stopWhy, skip: Object.fromEntries(skips) })"), "晩の表と晩の1行（止めた訳と飛ばした番つき）");
  assert.ok(after.indexOf("summary.json") < after.indexOf("runs.jsonl"), "表の後に1行");
});
t("#1721 (3) 晩の1行の stop・skip: --run の晩だけ（前の版の行と run を渡さない行は欄なし）・0 と数でない訳は書かない・0番の晩も1行", () => {
  const s = summarizeFit([], { night: "2026-12-30", at: "2026-12-30T15:00:00.000Z" });
  const plain = runLineOf(s);
  assert.ok(!("stop" in plain) && !("skip" in plain), "run を渡さない行は今までの形");
  const run = runLineOf(s, { stop: "DB が続けて読めない（3会話・線 3）", skip: { db: 9, error: 0, pos: 2, x: Number.NaN } });
  assert.equal(run.stop, "DB が続けて読めない（3会話・線 3）"); assert.deepEqual(run.skip, { db: 9, pos: 2 });
  assert.equal(run.turns, 0, "1行も無い晩も 0番の1行");
  assert.deepEqual(runLineOf(s, { stop: null, skip: {} }), { ...plain, stop: null, skip: {} });
});
t("#1721 (3) 流れの点検 fit_loop_nightly: 止めた訳・飛ばした番・係の印（赤は一番新しい晩の印を訳と・緑は1行より新しい晩の印だけ）", () => {
  const NOW = Date.parse("2026-12-31T00:00:00Z"); // JST 12/31 9時
  const last = { at: new Date(NOW - 3 * H).toISOString(), night: "2026-12-30", v: "fit-v1", sys: "sys-v1", model: "gpt-6.2-sol", steps: ["P0", "P4"] as FitRow["step"][], turns: 60, calls: 240, usd: 1.3, parseFail: 2, head: { P0: { kind1: 30, kind3: 60, button1: 50, bp1: 20, path1: 60 } } };
  const base = fitLoopVerdict({ last, runs: 1 }, NOW);
  assert.equal(base.state, "ok", base.why);
  const stopped = fitLoopVerdict({ last: { ...last, stop: "上限 $0.84 の手前", skip: { db: 4, pos: 0 } }, runs: 1 }, NOW);
  assert.equal(stopped.state, "ok"); assert.equal(stopped.why, `${base.why}・止めた（上限 $0.84 の手前）・飛ばした番 db 4`);
  assert.equal(fitLoopVerdict({ last: { ...last, stop: null, skip: {} }, runs: 1 }, NOW).why, base.why, "止めず飛ばさない晩は今までの1行");
  // DB が切れて 0番の晩（12/29 の -r1 の形を直した後）: 晩の1行はある・数えた番が少ない赤に止めた訳と飛ばした番
  const zero = runLineOf(summarizeFit([], { night: "2026-12-30", at: new Date(NOW - 3 * H).toISOString() }), { stop: "DB が続けて読めない（3会話・線 3）", skip: { db: 23 } });
  const z = fitLoopVerdict({ last: zero, runs: 1 }, NOW);
  assert.equal(z.state, "bad"); assert.ok(z.why.startsWith("数えた番が少ない（0番") && z.why.includes("・止めた（DB が続けて読めない（3会話・線 3））・飛ばした番 db 23"), z.why);
  const held = { key: "2026-12-31", at: "2026-12-31T13:00:00.000Z", status: "held" as const, why: "試験の OpenAI の晩の残り $0.20 が当てはめの輪の最低の分 $0.84 に届かない" };
  const newer = fitLoopVerdict({ last, runs: 1, auto: held }, NOW);
  assert.equal(newer.state, "ok"); assert.equal(newer.why, `${base.why}・係の印 2026-12-31 held（${held.why}）`, "1行より新しい晩の印（行の無い晩に積まなかった訳）");
  assert.equal(fitLoopVerdict({ last, runs: 1, auto: { ...held, key: "2026-12-30", status: "stacked" } }, NOW).why, base.why, "同じ晩の印は緑の1行に出さない");
  const stale = fitLoopVerdict({ last: { ...last, at: new Date(NOW - 40 * H).toISOString() }, runs: 1, auto: { ...held, key: "2026-12-29" } }, NOW);
  assert.equal(stale.state, "bad"); assert.ok(stale.why.startsWith("当てはめの輪が 40時間 回っていない") && stale.why.endsWith(`・係の印 2026-12-29 held（${held.why}）`), stale.why);
  assert.ok(fitLoopVerdict({ last, runs: 1, auto: { ...held, why: "あ".repeat(300) } }, NOW).why.endsWith(`（${"あ".repeat(200)}）`), "訳は200字まで");
  assert.equal(fitLoopVerdict({ last, runs: 1, auto: "壊れた" as unknown as null }, NOW).why, base.why, "印の形が崩れていても投げない");
  assert.equal(fitLoopVerdict({ last, runs: 1, auto: null }, NOW).why, base.why);
});

const ta = async (name: string, f: () => Promise<void>) => { try { await f(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}: ${(e as Error).message}`); } };
void (async () => {
  await ta("#1721 (3) 会話の読み: 投げたら5秒おいて1回だけ読み直す・2回とも投げたら ok=false と2回目の訳・skip の値はそのまま", async () => {
    const waits: number[] = [];
    const sleep = async (ms: number) => { waits.push(ms); };
    let n = 0;
    assert.deepEqual(await readWithRetry(async () => { n++; return 7; }, { sleep }), { ok: true, value: 7, retried: false });
    assert.equal(n, 1); assert.deepEqual(waits, [], "読めた時は待たない");
    n = 0;
    const b = await readWithRetry(async () => { n++; if (n === 1) throw new Error("conversations: TypeError: fetch failed"); return "ok"; }, { sleep });
    assert.deepEqual(b, { ok: true, value: "ok", retried: true }); assert.equal(n, 2); assert.deepEqual(waits, [FIT_DB_RETRY_WAIT_MS]); assert.equal(FIT_DB_RETRY_WAIT_MS, 5000);
    n = 0; waits.length = 0;
    const c = await readWithRetry(async () => { n++; throw new TypeError(n === 1 ? "first" : "fetch failed"); }, { sleep });
    assert.deepEqual(c, { ok: false, err: "TypeError: fetch failed" }); assert.equal(n, 2, "読み直しは1回だけ"); assert.deepEqual(waits, [5000]);
    assert.deepEqual(await readWithRetry(async () => { throw "文字の投げ"; }, { sleep, waitMs: 1 }), { ok: false, err: "文字の投げ" });
    assert.deepEqual(await readWithRetry(async () => ({ skip: "id" }), { sleep }), { ok: true, value: { skip: "id" }, retried: false }, "会話が引けない等の skip は投げない＝値で返る");
  });
  await ta("#1721 (3) 続けて読めない会話の数え: 3会話続けて止める・読めた会話で 0 に戻る", async () => {
    assert.equal(FIT_DB_STREAK_STOP, 3);
    const s = dbStreakOf();
    assert.equal(s.fail(), null); assert.equal(s.fail(), null); assert.equal(s.count(), 2);
    s.ok(); assert.equal(s.count(), 0, "読めた会話で 0 に戻る");
    assert.equal(s.fail(), null); assert.equal(s.fail(), null); assert.equal(s.fail(), "DB が続けて読めない（3会話・線 3）");
    assert.equal(dbStreakOf(1).fail(), "DB が続けて読めない（1会話・線 1）");
  });
  console.log(`\nfit-loop: ${pass} ok / ${fail} ng`);
  if (fail) process.exitCode = 1;
})();
