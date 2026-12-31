// scripts/lib/__tests__/turn-table-gaps.test.ts — 表に無い竹内さんの番の分け方（scripts/lib/turn-table-gaps.ts）と台本の形（scripts/fill-turn-table-gaps.ts）
//   実行: npx tsx scripts/lib/__tests__/turn-table-gaps.test.ts（全部通れば exit 0）
// 2026-12-26 作業員W2（台帳 #1764・竹内さんの決め c20fd104）。会話の id・時刻は作った物（本番の値は使わない）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { GAP_REASON_JA, convIndexOf, embedUsdOf, gapKey, gapPlanOf, gapPositionOf, missingTurnsOf, sendLookupsOf, tallyOf, type GapTurn, type SendLite } from "../turn-table-gaps";
import { altUsageUsd } from "../../../app/lib/llm-price";

let pass = 0, fail = 0;
const t = (name: string, f: () => void) => { try { f(); pass++; } catch (e) { fail++; console.error(`FAIL ${name}: ${e instanceof Error ? e.message : String(e)}`); } };

const A = "aaaaaaaa-0000-4000-8000-000000000001", B = "bbbbbbbb-0000-4000-8000-000000000002", C2 = "cccccccc-0000-4000-8000-000000000003", C3 = "cccccccc-0000-4000-8000-000000000004";
const send = (id: string, conv: string, at: string, o: Partial<SendLite> = {}): SendLite => ({ id, conversation_id: conv, created_at: at, sender: "staff", staff_writer: "takeuchi", staff_writer_confidence: "sure", ...o });

t("鍵: 頭8字（小文字）｜ms の ISO・同じ時刻の書き方の揺れは同じ鍵・読めない会話と時刻は null", () => {
  assert.equal(gapKey("AAAAAAAA", "2026-09-04T08:06:23.908+00:00"), "aaaaaaaa|2026-09-04T08:06:23.908Z");
  assert.equal(gapKey(A, "2026-09-04T17:06:23.908+09:00"), "aaaaaaaa|2026-09-04T08:06:23.908Z", "全部の id でも頭8字・時差の書き方でも同じ");
  assert.equal(gapKey("aaaa", "2026-09-04T08:06:23Z"), null, "8字に足りない");
  assert.equal(gapKey("zzzzzzzz", "2026-09-04T08:06:23Z"), null, "16進でない");
  assert.equal(gapKey("aaaaaaaa", "x"), null);
  assert.equal(gapKey(null, null), null);
});
t("表に無い番: 鍵が表にある番は外す・鍵の読めない番は無いに入れる（訳で出す）", () => {
  const turns: GapTurn[] = [{ conv: "aaaaaaaa", at: "2026-09-04T08:06:23.908Z" }, { conv: "aaaaaaaa", at: "2026-09-05T08:00:00Z" }, { conv: "bad", at: "2026-09-05T08:00:00Z" }];
  const keys = new Set([gapKey("aaaaaaaa", "2026-09-04T08:06:23.908+00:00")!]);
  assert.deepEqual(missingTurnsOf(turns, keys).map((x) => x.at), ["2026-09-05T08:00:00Z", "2026-09-05T08:00:00Z"]);
});
t("位置: 表の最初より前・中・最後より後・表が無い", () => {
  const f = "2026-07-30T03:27:36Z", l = "2026-12-20T09:28:54Z";
  assert.equal(gapPositionOf("2026-06-01T00:00:00Z", f, l), "前");
  assert.equal(gapPositionOf("2026-09-01T00:00:00Z", f, l), "中");
  assert.equal(gapPositionOf("2026-12-21T00:00:00Z", f, l), "後");
  assert.equal(gapPositionOf("2026-09-01T00:00:00Z", null, null), "表なし");
});
t("会話の頭8字の索引: 1つなら本当の id・同じ id の重なりは1つ・別の会話が同じ頭なら null（取り違えない）・形の悪い id は入れない", () => {
  const m = convIndexOf([A, A, B, C2, C3, "x", ""]);
  assert.equal(m.get("aaaaaaaa"), A); assert.equal(m.get("bbbbbbbb"), B);
  assert.equal(m.get("cccccccc"), null); assert.ok(m.has("cccccccc"));
  assert.equal(m.size, 3);
});
t("分け方: 入れられる送信と入らない訳（追客・ほかのスタッフの後・会話が無い・頭が2つ・送信が無い・お客様の通・書き手が sure でない・番が読めない）", () => {
  const idx = convIndexOf([A, B, C2, C3]);
  const T = (conv: string, at: string, joined = "first"): GapTurn => ({ conv, at, joined });
  const turns = [
    T("aaaaaaaa", "2026-06-01T01:00:00Z"), // 入れる
    T("aaaaaaaa", "2026-06-02T01:00:00Z", "followup"),
    T("aaaaaaaa", "2026-06-03T01:00:00Z", "after_other"),
    T("dddddddd", "2026-06-04T01:00:00Z"), // 会話の表に無い
    T("cccccccc", "2026-06-05T01:00:00Z"), // 頭が2つ
    T("bbbbbbbb", "2026-06-06T01:00:00Z"), // 送信が無い
    T("bbbbbbbb", "2026-06-07T01:00:00Z"), // お客様の通
    T("bbbbbbbb", "2026-06-08T01:00:00Z"), // 書き手が従業員
    T("bbbbbbbb", "2026-06-09T01:00:00Z"), // 書き手は竹内さんだが likely
    T("bbbbbbbb", "2026-06-10T01:00:00Z"), // 入れる
    T("bad", "2026-06-10T01:00:00Z"),
  ];
  const sends = new Map<string, SendLite>([
    [gapKey(A, "2026-06-01T01:00:00Z")!, send("s1", A, "2026-06-01T01:00:00.000+00:00")],
    [gapKey(B, "2026-06-07T01:00:00Z")!, send("s2", B, "2026-06-07T01:00:00Z", { sender: "customer" })],
    [gapKey(B, "2026-06-08T01:00:00Z")!, send("s3", B, "2026-06-08T01:00:00Z", { staff_writer: "employee" })],
    [gapKey(B, "2026-06-09T01:00:00Z")!, send("s4", B, "2026-06-09T01:00:00Z", { staff_writer_confidence: "likely" })],
    [gapKey(B, "2026-06-10T01:00:00Z")!, send("s5", B, "2026-06-10T01:00:00Z")],
  ]);
  const p = gapPlanOf(turns, idx, sends);
  assert.deepEqual(p.insert.map((x) => x.sendId), ["s1", "s5"]);
  assert.deepEqual(p.skip.map((x) => x.reason), ["followup", "after_other", "no_conv", "conv_ambiguous", "no_send", "customer_send", "not_sure_writer", "not_sure_writer", "bad_turn"]);
  for (const r of p.skip) assert.ok(GAP_REASON_JA[r.reason], `訳の言葉が無い ${r.reason}`);
  // 同じ送信を2回入れない
  const twice = gapPlanOf([T("aaaaaaaa", "2026-06-01T01:00:00Z"), T("aaaaaaaa", "2026-06-01T01:00:00.000+00:00")], idx, sends);
  assert.deepEqual(twice.insert.map((x) => x.sendId), ["s1"]);
});
t("送信を読む会話と時刻: 追客・ほかのスタッフの後・会話が分からない番は読まない・会話ごとに時刻の順", () => {
  const idx = convIndexOf([A, B, C2, C3]);
  const m = sendLookupsOf([
    { conv: "bbbbbbbb", at: "2026-06-10T01:00:00Z", joined: "first" },
    { conv: "bbbbbbbb", at: "2026-06-01T01:00:00Z" },
    { conv: "aaaaaaaa", at: "2026-06-02T01:00:00Z", joined: "followup" },
    { conv: "aaaaaaaa", at: "2026-06-03T01:00:00Z", joined: "after_other" },
    { conv: "cccccccc", at: "2026-06-03T01:00:00Z" },
    { conv: "dddddddd", at: "2026-06-03T01:00:00Z" },
  ], idx);
  assert.deepEqual([...m.entries()], [[B, ["2026-06-01T01:00:00.000Z", "2026-06-10T01:00:00.000Z"]]]);
});
t("数え: 多い順・同じ数は名前の順", () => assert.deepEqual(tallyOf(["b", "a", "b", "c", "a"], (x) => x), [["a", 2], ["b", 2], ["c", 1]]));
t("埋め込みの額: 100万トークン $0.02（app/lib/llm-price.ts と同じ）・0 や読めない数は 0", () => {
  assert.equal(embedUsdOf(1e6), 0.02);
  assert.equal(embedUsdOf(1e6), Math.round(altUsageUsd({ model: "text-embedding-3-small", input_uncached: 1e6, created_at: "2026-12-26T13:00:00Z" }) * 1e6) / 1e6, "値の正本と食い違う");
  assert.equal(embedUsdOf(0), 0); assert.equal(embedUsdOf(-5), 0); assert.equal(embedUsdOf(Number.NaN), 0);
  assert.ok(embedUsdOf(3_000_000) < 0.1, "959番×2つの埋め込みでも数円の桁");
});
t("台本の形: --apply は夜だけ・作りは今の送信 id の道・束は 400 まで・1回で切れる .limit を使わない・数だけを出す", () => {
  const src = readFileSync(join(__dirname, "..", "..", "fill-turn-table-gaps.ts"), "utf8").replace(/\r\n/g, "\n");
  assert.match(src, /if \(apply && !writeHourOk\(now\)\) throw/);
  assert.match(src, /fillConductorTurnVectors\(sb, \{ sendIds: ids, apply: true, limit: BATCH/);
  assert.match(src, /const BATCH = 400;/);
  assert.doesNotMatch(src, /\.limit\(/, "読みは頁で全部（fetchAllRows）");
  assert.match(src, /conductorTurnVectorsOn\(\)\) throw/, "表の切り替えが off なら書かない");
  assert.match(src, /const grew = count == null \? null : count - tableAll\.length;/, "入れた数の正本は表の行の数の増え（A3 の行も含めた全部の行の数から）");
  assert.match(src, /\} catch \(e\) \{\n\s+sum\.failedBatches\+\+;/, "1つの束が書けなくてもほかの束は進める");
  assert.match(src, /!apply && !sample && !writeHourOk\(now\) && !flag\("force-day"\)\) throw/, "昼の全部の下見は止める");
  assert.doesNotMatch(src, /console\.log\([^)]*conversation_id/, "会話の id を出さない");
});

console.log(`turn-table-gaps: PASS ${pass} / FAIL ${fail}`);
if (fail) process.exit(1);
