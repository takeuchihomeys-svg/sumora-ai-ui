// scripts/lib/__tests__/brain-clock-gates.test.ts — 時計の物差しの gate のスイッチの本番の段の読み（scripts/lib/brain-clock-gates.ts）
// 実行: npx tsx scripts/lib/__tests__/brain-clock-gates.test.ts（自己完結・LLM も DB も使わない。全部通れば exit 0）
// 2026-12-29 作業員W1（台帳 #1964 ①）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { stagedDefaultFromSource, gateLiveOf, brainClockGateLive } from "../brain-clock-gates";
import { brainClockGates } from "../../../app/lib/brain-clocks";

let pass = 0, fail = 0;
const t = async (name: string, f: () => void | Promise<void>) => {
  try { await f(); pass++; } catch (e) { fail++; console.error(`FAIL ${name}: ${e instanceof Error ? e.message : String(e)}`); }
};
const ROOT = join(__dirname, "..", "..", "..");
const SRC = [
  '  { name: "A_OFF", defaultStage: { kind: "off" } }, // 既定 off',
  '  { name: "B_ALL", defaultStage: { kind: "all" } },',
  '  { name: "C_PCT", defaultStage: { kind: "pct", pct: 10 } },',
  '  { name: "D_YUMA", defaultStage: { kind: "yuma" } },',
  '  { name: "E_PCT0", defaultStage: { kind: "pct", pct: 0 } },',
].join("\r\n");

void (async () => {
  await t("名簿の文字から既定の段を読む（off・all・pct・yuma・CRLF）", () => {
    assert.deepEqual(stagedDefaultFromSource(SRC, "A_OFF"), { kind: "off" });
    assert.deepEqual(stagedDefaultFromSource(SRC, "B_ALL"), { kind: "all" });
    assert.deepEqual(stagedDefaultFromSource(SRC, "C_PCT"), { kind: "pct", pct: 10 });
    assert.deepEqual(stagedDefaultFromSource(SRC, "D_YUMA"), { kind: "yuma" });
  });
  await t("名簿に無い名・名の形でない名・頭だけ同じ名は読まない", () => {
    assert.equal(stagedDefaultFromSource(SRC, "Z_NONE"), null);
    assert.equal(stagedDefaultFromSource(SRC, "a_off"), null);
    assert.equal(stagedDefaultFromSource(SRC, "A_OF"), null, "A_OFF の頭だけの名");
    assert.equal(stagedDefaultFromSource(SRC, "A_OFF.*"), null, "名に正規表現の字を入れても読まない");
  });
  await t("効いているか: 段の表の行が勝つ・無ければ名簿の既定（all・pct の一部＝効いている／off・yuma・pct:0＝効いていない）", () => {
    const g = ["A_OFF", "B_ALL", "C_PCT", "D_YUMA", "E_PCT0"];
    assert.deepEqual(gateLiveOf(g, [], SRC), { A_OFF: false, B_ALL: true, C_PCT: true, D_YUMA: false, E_PCT0: false });
    assert.deepEqual(gateLiveOf(["A_OFF"], [{ switch_name: "A_OFF", stage: "all" }], SRC), { A_OFF: true }, "段の表で all");
    assert.deepEqual(gateLiveOf(["A_OFF"], [{ switch_name: "A_OFF", stage: "pct:10" }], SRC), { A_OFF: true }, "段の表で pct:10");
    assert.deepEqual(gateLiveOf(["A_OFF"], [{ switch_name: "A_OFF", stage: "on" }], SRC), { A_OFF: true }, "段の表で on（all と同じ）");
    assert.deepEqual(gateLiveOf(["B_ALL"], [{ switch_name: "B_ALL", stage: "off" }], SRC), { B_ALL: false }, "段の表で off（戻した）");
    assert.deepEqual(gateLiveOf(["B_ALL"], [{ switch_name: "B_ALL", stage: "yuma" }], SRC), { B_ALL: false }, "段の表で yuma（YUMA だけ）");
    assert.deepEqual(gateLiveOf(["A_OFF"], [{ switch_name: "A_OFF", stage: "なにか" }], SRC), { A_OFF: false }, "読めない段の字は名簿の既定");
    assert.deepEqual(gateLiveOf(["A_OFF"], [{ switch_name: "B_ALL", stage: "all" }], SRC), { A_OFF: false }, "ほかの名の行は効かない");
  });
  await t("名簿に既定の無い名は入れない（＝段が分からない）・壊れた行は飛ばす", () => {
    assert.deepEqual(gateLiveOf(["Z_NONE", "A_OFF"], [{ switch_name: "Z_NONE", stage: "all" }], SRC), { A_OFF: false });
    assert.deepEqual(gateLiveOf(["A_OFF"], [{ day: "x" } as unknown as { switch_name: string; stage: string }], SRC), { A_OFF: false });
  });
  await t("本物の名簿: 時計の gate は全部既定の段を読める（駅の想定は既定 off）", () => {
    const src = readFileSync(join(ROOT, "app", "lib", "switch-stage.ts"), "utf8");
    const gates = brainClockGates();
    assert.ok(gates.length >= 1, "gate がある");
    const live = gateLiveOf(gates, [], src);
    assert.deepEqual(Object.keys(live).sort(), [...gates].sort(), "どの gate も名簿で読める");
    assert.equal(live.STATION_EXPECT_LINE, false, "STATION_EXPECT_LINE の既定は off");
  });
  // 読み（偽の DB）
  type Call = { table: string; cols: string; in: Array<[string, unknown]>; range: Array<[number, number]> };
  const fake = (o: { rows?: Array<Record<string, unknown>>; err?: boolean }) => {
    const calls: Call[] = [];
    const sb = {
      from(table: string) {
        const c: Call = { table, cols: "", in: [], range: [] };
        calls.push(c);
        const q = {
          select: (cols: string) => { c.cols = cols; return q; },
          in: (k: string, v: unknown) => { c.in.push([k, v]); return q; },
          range: async (a: number, b: number) => { c.range.push([a, b]); return o.err ? { data: null, error: { message: "x" } } : { data: (o.rows ?? []).slice(a, b + 1), error: null }; },
        };
        return q;
      },
    };
    return { sb: sb as unknown as SupabaseClient, calls };
  };
  await t("読み: 段の表の gate の行だけ1回（1000行の頁）・効いているかを返す", async () => {
    const f = fake({ rows: [{ switch_name: "A_OFF", stage: "pct:10" }] });
    assert.deepEqual(await brainClockGateLive(f.sb, ["A_OFF", "B_ALL"], SRC), { A_OFF: true, B_ALL: true });
    assert.equal(f.calls.length, 1);
    assert.deepEqual(f.calls[0], { table: "rollout_overrides", cols: "switch_name, stage", in: [["switch_name", ["A_OFF", "B_ALL"]]], range: [[0, 999]] });
  });
  await t("読み: gate が無い・名簿の文字が無い＝読まずに null・読めない＝null（段が分からない）", async () => {
    const f = fake({});
    assert.equal(await brainClockGateLive(f.sb, [], SRC), null);
    assert.equal(await brainClockGateLive(f.sb, ["A_OFF"], null), null);
    assert.equal(f.calls.length, 0, "読まない");
    assert.equal(await brainClockGateLive(fake({ err: true }).sb, ["A_OFF"], SRC), null);
  });
  console.log(`brain-clock-gates: PASS ${pass} / FAIL ${fail}`);
  process.exitCode = fail ? 1 : 0;
})();
