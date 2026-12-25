// scripts/lib/__tests__/conductor-decision-load.test.ts — 統括の判断書 v1 の毎朝の1行の読み（偽の DB・LLM 0・DB 0）
// 2026-12-25 作業員W2（統括役の決め 12/25 (a)「判断書でもこの数を毎日見て、減るかを物差しにしてください」）:
//   読む形（digest の cdv だけ・source=brain_core・YUMA を外す・件数の上限）と、読めない時の1行・試しの番を数えない事を止める
import assert from "node:assert/strict";
import { conductorDecisionMorningLineLoad, DECISION_YARD_METRICS } from "../conductor-decision-load";
import { CONDUCTOR_DECISION_VERSION, HAND_METRIC_CANDS, HAND_METRIC_PICK } from "../../../app/lib/conductor-decision";
import { YUMA_CONVERSATION_ID } from "../../../app/lib/test-conversations";

type Op = [string, unknown[]];
type Res = { data: unknown; count?: number | null; error?: { message: string } | null };
function fakeSb(res: Record<string, Res>) {
  const calls: Array<{ table: string; ops: Op[] }> = [];
  const sb = {
    from(table: string) {
      const c = { table, ops: [] as Op[] };
      calls.push(c);
      const q: Record<string, unknown> = {};
      for (const op of ["select", "gte", "eq", "neq", "in", "limit", "order", "range"]) q[op] = (...a: unknown[]) => { c.ops.push([op, a]); return q; };
      q.then = (ok: (v: unknown) => unknown, ng?: (e: unknown) => unknown) =>
        Promise.resolve({ data: res[table]?.data ?? null, count: res[table]?.count ?? null, error: res[table]?.error ?? null }).then(ok, ng);
      return q;
    },
  };
  return { sb, calls };
}
const opsOf = (calls: Array<{ table: string; ops: Op[] }>, table: string) => calls.find((c) => c.table === table)?.ops ?? [];

let pass = 0, fail = 0;
async function t(name: string, fn: () => Promise<void>) {
  try { await fn(); pass++; console.log(`  OK  ${name}`); } catch (e) { fail++; console.log(`  NG  ${name}: ${(e as Error).message}`); }
}

(async () => {
  await t("読む形: digest の cdv だけ・source=brain_core・YUMA を外す・上限つき／物差しは決めた5つと手の一致の2本だけ（scope も読む）", async () => {
    const { sb, calls } = fakeSb({ brain_decision_logs: { data: [], count: 0 }, quality_daily: { data: [] } });
    await conductorDecisionMorningLineLoad(sb as never, Date.parse("2026-12-25T00:00:00Z"));
    const bd = opsOf(calls, "brain_decision_logs");
    // 2026-12-25 統括役（合流 tmp-merge-1225i）: 判断の記録は頁読み（id の順・range）＝1,000行で静かに切れない。件数は読んだ行の数
    assert.deepEqual(bd.find(([o]) => o === "select")?.[1], ["cdv:digest->cdv"]);
    assert.ok(bd.some(([o, a]) => o === "eq" && a[0] === "source" && a[1] === "brain_core"));
    assert.ok(bd.some(([o, a]) => o === "neq" && a[0] === "conversation_id" && a[1] === YUMA_CONVERSATION_ID), "YUMA を外す");
    assert.ok(bd.some(([o, a]) => o === "gte" && a[0] === "created_at" && a[1] === "2026-12-22T00:00:00.000Z"), "3日");
    assert.ok(bd.some(([o, a]) => o === "order" && a[0] === "id"), "id の順");
    assert.ok(bd.some(([o, a]) => o === "range" && a[0] === 0 && typeof a[1] === "number"), "頁読み（0 から）");
    assert.ok(!bd.some(([o]) => o === "limit"), "1回の limit で切らない");
    const qd = opsOf(calls, "quality_daily");
    assert.deepEqual(qd.find(([o]) => o === "in")?.[1], ["metric", [...DECISION_YARD_METRICS]]);
    assert.ok(qd.some(([o, a]) => o === "limit" && typeof a[0] === "number" && a[0] >= 4 * 11 && a[0] <= 1000), "4日×11組が入り・1,000行以下");
    // 2026-12-25 W2（#1720 ③）: 手の一致の2本は scope つき（竹内さん・全体）＝scope も読む
    assert.ok(DECISION_YARD_METRICS.includes(HAND_METRIC_CANDS) && DECISION_YARD_METRICS.includes(HAND_METRIC_PICK));
    assert.ok(String(qd.find(([o]) => o === "select")?.[1]?.[0]).split(",").map((x) => x.trim()).includes("scope"));
  });

  await t("③ 手の一致: quality_daily の scope つきの行が毎朝の1行に（竹内さん・全体）", async () => {
    const { sb } = fakeSb({
      brain_decision_logs: { data: [] },
      quality_daily: { data: [
        { day: "2026-12-25", metric: HAND_METRIC_CANDS, scope: "takeuchi", value: 50, n: 2 }, { day: "2026-12-25", metric: HAND_METRIC_PICK, scope: "takeuchi", value: 50, n: 2 },
        { day: "2026-12-25", metric: HAND_METRIC_CANDS, scope: "all", value: 70, n: 20 }, { day: "2026-12-25", metric: HAND_METRIC_PICK, scope: "all", value: 45, n: 20 },
      ] },
    });
    const line = await conductorDecisionMorningLineLoad(sb as never);
    assert.ok(line.includes("竹内さん 候補に入る 50%・選んだ手と合う 50%（n2）／全体 70%・45%（n20・候補にあったのに選ばない 25%）"), line);
  });

  await t("読めない時は理由の1行（会話 id を出さない）", async () => {
    const { sb } = fakeSb({ brain_decision_logs: { data: null, error: { message: "timeout" } } });
    const line = await conductorDecisionMorningLineLoad(sb as never);
    assert.ok(line.startsWith("- 統括の判断書: 判断の記録を読めなかった"), line);
    assert.ok(!line.includes(YUMA_CONVERSATION_ID));
  });

  await t("数え: 試しの番（t=1）は数えない・物差しは一番新しい日と前の日", async () => {
    const v = CONDUCTOR_DECISION_VERSION;
    const { sb } = fakeSb({
      brain_decision_logs: { data: [{ cdv: { v, mp: 1, dk: 1 } }, { cdv: { v, mp: 0, dk: null } }, { cdv: { v, mp: 1, t: 1 } }, { cdv: null }], count: 4 },
      quality_daily: { data: [
        { day: "2026-12-25", metric: "route:station_misread_move", value: 35.4, n: 127 },
        { day: "2026-12-24", metric: "route:station_misread_move", value: 36.1, n: 120 },
        { day: "2026-12-25", metric: "route:station_misread", value: 6.1, n: 33 },
      ] },
    });
    const line = await conductorDecisionMorningLineLoad(sb as never);
    assert.ok(line.includes("記録 2/4 番"), line);
    assert.ok(line.includes("地図の次の手と合う 50%（2）"), line);
    assert.ok(line.includes("不一致 35.4%（n127・前の日 36.1%"), line);
    assert.ok(line.includes("今どこの読み違い 6.1%（n33）"), line);
  });

  console.log(`conductor-decision-load: ${pass} pass / ${fail} fail`);
  if (fail) process.exit(1);
})();
