// scripts/lib/__tests__/four-counts-flow.test.ts — 連携の4つの数が毎晩出ているか（部品⑦ four_counts_tool・台帳 #1838・#1770）
// 実行: npx tsx scripts/lib/__tests__/four-counts-flow.test.ts
import assert from "node:assert/strict";
import { fourCountsFactOf, fourCountsVerdict, FOUR_COUNTS_FIRST_DUE, FOUR_COUNTS_METRIC, FOUR_COUNTS_STALE_DAYS } from "../four-counts-flow";
import { IMPROVE_FLOW_BOTTLENECKS, MECHANISM_PARTS } from "../improve-flow-bottlenecks";

let ok = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; } catch (e) { console.error(`✗ ${name}`); throw e; } };
const at = (s: string) => Date.parse(`2026-${s.replace(" ", "T")}:00+09:00`); // "12-26 21:15" JST

// 12/26 21:15 の本番: own:_reach:summary は1行も無い（W1 の直しは 12/26 10:08 に main・最初の晩の回は 12/26 の晩）
t("12/26 21:15 の本番: 行が無い＝最初の晩の回待ち（？・次の回待ち）・12/27 の正午を過ぎても無ければ赤（持ち主が止まっている）", () => {
  const v = fourCountsVerdict({ row: null }, at("12-26 21:15"));
  assert.equal(v.state, "unknown"); assert.equal(v.stall, "wait_next_run");
  assert.ok(v.why.includes("最初の晩の回") && v.why.includes("12/27 の朝に見る"), v.why);
  assert.equal(fourCountsVerdict({ row: null }, at("12-27 11:59")).state, "unknown");
  const late = fourCountsVerdict({ row: null }, at("12-27 12:01"));
  assert.equal(late.state, "bad"); assert.equal(late.stall, "owner_stalled");
  assert.ok(late.why.includes("一度も出ていない"), late.why);
  assert.equal(FOUR_COUNTS_FIRST_DUE, "2026-12-27");
});

// partReachSummary の形（app/lib/part-reach.ts）＝ audit-conductor-ownership.ts --write の detail
const DETAIL = { parts: 152, held: 61, usedCounted: 27, gapUsed: 34, reflectCounted: 22, reflectLiftOnly: 39, liftJudged: 18, liftUp: 7, liftDown: 4, coverage: { parts: 152, usedMarker: 27, reflectTarget: 25 } };

t("行がある: 2日以内で持つ部品が1つ以上なら緑（数を理由の文に）・古い／持つ 0 は赤・読めなければ ？", () => {
  const f = fourCountsFactOf({ day: "2026-12-26", value: 27, n: 61, detail: DETAIL });
  assert.deepEqual(f, { day: "2026-12-26", parts: 152, held: 61, usedCounted: 27, gapUsed: 34, reflectCounted: 22, reflectLiftOnly: 39, liftJudged: 18, liftUp: 7, liftDown: 4 });
  const v = fourCountsVerdict({ row: f }, at("12-27 08:00"));
  assert.equal(v.state, "ok");
  assert.equal(v.why, "4つの数（12/26）: 持つ部品 61/152・使うを番で数えた 27（使うの目印なし 34）・反映を番で数えた 22（差だけ 39）・一致に近づいた 7・遠のいた 4（判定 18）");
  // 2日前までは緑・3日前は止まり
  assert.equal(fourCountsVerdict({ row: f! }, at("12-28 23:00")).state, "ok");
  const stale = fourCountsVerdict({ row: f! }, at("12-29 09:00"));
  assert.equal(stale.state, "bad"); assert.ok(stale.why.includes("3日前") && stale.why.includes("止まっている"), stale.why);
  assert.equal(FOUR_COUNTS_STALE_DAYS, 2);
  // 持つ 0＝読めていない
  const empty = fourCountsVerdict({ row: fourCountsFactOf({ day: "2026-12-27", value: 0, n: 0, detail: { ...DETAIL, held: 0 } }) }, at("12-27 08:00"));
  assert.equal(empty.state, "bad"); assert.ok(empty.why.includes("持つ部品が 0"), empty.why);
  assert.equal(fourCountsVerdict(null, at("12-27 08:00")).state, "unknown");
  // detail が欠けた古い形は value・n から（使う・持つだけ）
  const thin = fourCountsFactOf({ day: "2026-12-27", value: "5", n: "9", detail: null });
  assert.equal(thin?.held, 9); assert.equal(thin?.usedCounted, 5); assert.equal(thin?.reflectCounted, null);
  assert.ok(fourCountsVerdict({ row: thin }, at("12-27 08:00")).why.includes("反映を番で数えた ?"));
  // 判定できる番が無い日の文
  assert.ok(fourCountsVerdict({ row: { ...f!, liftJudged: 0 } }, at("12-27 08:00")).why.endsWith("・一致の差はまだ判定できる番が無い"));
  assert.equal(fourCountsFactOf(null), null);
});

// 12/26 の晩の本番の最初の1行（quality_daily own:_reach:summary・scripts/audit-conductor-ownership.ts --write・22時台に出た）をそのまま
const REAL_1226 = { day: "2026-12-26", value: "9", n: 37, detail: { old: { parts: 151, usedGap: 138, reflectGap: 142 }, held: 37, parts: 152, liftUp: 9, gapUsed: 28, coverage: { via: 19, mech: 37, parts: 152, untyped: 42, liftOnly: 127, usedMarker: 27, reflectTarget: 25 }, liftDown: 17, liftJudged: 26, usedCounted: 9, reflectCounted: 9, reflectLiftOnly: 28 } };
t("本番の最初の行（12/26 の晩）: 形を読み違えない（value は文字・detail に old と coverage がある）・12/27 の朝は緑で数を理由に", () => {
  const f = fourCountsFactOf(REAL_1226);
  assert.deepEqual(f, { day: "2026-12-26", parts: 152, held: 37, usedCounted: 9, gapUsed: 28, reflectCounted: 9, reflectLiftOnly: 28, liftJudged: 26, liftUp: 9, liftDown: 17 });
  const v = fourCountsVerdict({ row: f }, at("12-27 08:00"));
  assert.equal(v.state, "ok");
  assert.equal(v.why, "4つの数（12/26）: 持つ部品 37/152・使うを番で数えた 9（使うの目印なし 28）・反映を番で数えた 9（差だけ 28）・一致に近づいた 9・遠のいた 17（判定 26）");
});

t("流れの点検の行と部品⑦: four_counts_tool の行があり、⑦はこの行と数の無い閉じの2つで決まる・台帳 #1770", () => {
  const row = IMPROVE_FLOW_BOTTLENECKS.find((r) => r.id === "four_counts_tool");
  assert.ok(row, "four_counts_tool の行が無い");
  assert.ok(row!.label.includes(FOUR_COUNTS_METRIC));
  const p7 = MECHANISM_PARTS.find((p) => p.no === "⑦")!;
  assert.deepEqual(p7.rows, ["closed_without_measure", "four_counts_tool", "reach_gaps_linked"]); // 2026-12-27 統括役（#1879）: 切れの輪の行を足した
  const base = { nowMs: at("12-26 21:15") } as Parameters<NonNullable<typeof row>["judge"]>[0];
  assert.equal(row!.judge({ ...base, fourCounts: { row: null } }).state, "unknown");
  assert.equal(row!.judge({ ...base, fourCounts: null }).state, "unknown");
});

console.log(`four-counts-flow ok ${ok}`);
