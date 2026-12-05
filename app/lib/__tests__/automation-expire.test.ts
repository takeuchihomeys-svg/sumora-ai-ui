// app/lib/__tests__/automation-expire.test.ts
// 2026-12-05 拾われない検索の指示を cron でも閉じる（app/lib/automation-expire.ts）。
//   決まりが pending の口と同じであること・消さずに印を付けるだけであること・dry は書かないこと・たまった分を巡回で片付けることを固定する。
import { idsToExpire, idsPreviousDayAuto, expireCronOn, closeExpiredPending } from "../automation-expire";
import { AIX_EXPIRE_MESSAGE, AUTO_DAY_EXPIRE_MESSAGE, WAIT_FOR_PICKER_MS } from "../automation-sources";
import type { SupabaseClient } from "@supabase/supabase-js";

let passed = 0;
let failed = 0;
function eq(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a === b) { passed++; console.log("  ✓ " + name); }
  else { failed++; console.log("  ✗ " + name + "\n      actual:   " + a + "\n      expected: " + b); }
}

const NOW = Date.parse("2026-12-05T12:00:00+09:00");
const iso = (ms: number) => new Date(ms).toISOString();
const H = 3600 * 1000;

console.log("■ 純関数（口と同じ決まり）");
eq("3時間より前の自動便は閉じる", idsToExpire([{ id: "a", created_at: iso(NOW - 4 * H), payload: { source: "auto_schedule" } }], NOW, null), ["a"]);
eq("3時間たっていない物は閉じない", idsToExpire([{ id: "a", created_at: iso(NOW - 2 * H), payload: {} }], NOW, null), []);
eq("not_before から数える（積んだのは4時間前でも開始が1時間前なら閉じない）",
  idsToExpire([{ id: "a", created_at: iso(NOW - 4 * H), payload: { not_before: iso(NOW - 1 * H) } }], NOW, null), []);
eq("拾い手が30分前に動いていれば閉じない", idsToExpire([{ id: "a", created_at: iso(NOW - 4 * H), payload: {} }], NOW, NOW - 0.5 * H), []);
eq("前の日の自動便", idsPreviousDayAuto([
  { id: "old", payload: { source: "auto_schedule", jst_date: "2026-12-04" } },
  { id: "today", payload: { source: "auto_schedule", jst_date: "2026-12-05" } },
  { id: "nodate", payload: { source: "auto_schedule" } },
  { id: "aix", payload: { source: "aix", jst_date: "2026-12-04" } },
], NOW), ["old"]);

console.log("■ スイッチ（既定 on）");
eq("未設定は on", expireCronOn({}), true);
eq("off で止まる", expireCronOn({ AUTOMATION_EXPIRE_CRON: "off" }), false);
eq("0 で止まる", expireCronOn({ AUTOMATION_EXPIRE_CRON: "0" }), false);
eq("on は on", expireCronOn({ AUTOMATION_EXPIRE_CRON: "on" }), true);

// ── 偽の DB（automation_commands だけ）──
type Row = { id: string; status: string; created_at: string; payload: Record<string, unknown>; picked_up_at: string | null; completed_at: string | null; error_message?: string | null };
function fakeDb(rows: Row[]) {
  const calls = { update: 0, delete: 0 };
  const sb = {
    from(_t: string) {
      const filters: Array<(r: Row) => boolean> = [];
      let lim = Infinity;
      let patch: Record<string, unknown> | null = null;
      const get = (r: Row, col: string): unknown => col.startsWith("payload->>") ? r.payload[col.slice(10)] : (r as Record<string, unknown>)[col];
      const q = {
        select() { return q; },
        update(p: Record<string, unknown>) { patch = p; calls.update++; return q; },
        delete() { calls.delete++; return q; },
        eq(c: string, v: unknown) { filters.push((r) => get(r, c) === v); return q; },
        neq(c: string, v: unknown) { filters.push((r) => get(r, c) != null && get(r, c) !== v); return q; },
        in(c: string, vs: unknown[]) { filters.push((r) => vs.includes(get(r, c))); return q; },
        lt(c: string, v: string) { filters.push((r) => String(get(r, c)) < v); return q; },
        gte(c: string, v: string) { filters.push((r) => String(get(r, c)) >= v); return q; },
        not(c: string, _op: string, _v: unknown) { filters.push((r) => get(r, c) != null); return q; },
        order() { return q; },
        limit(n: number) { lim = n; return q; },
        range(a: number, b: number) { const f0 = filters.slice(); return { then: (res: (v: unknown) => unknown) => Promise.resolve(res({ data: rows.filter((r) => f0.every((f) => f(r))).slice(a, b + 1).map((r) => ({ ...r })), error: null })) }; },
        then(res: (v: { data: unknown; error: null }) => unknown) {
          const hit = rows.filter((r) => filters.every((f) => f(r)));
          if (patch) { for (const r of hit) Object.assign(r, patch); return Promise.resolve(res({ data: null, error: null })); }
          return Promise.resolve(res({ data: hit.slice(0, lim).map((r) => ({ ...r })), error: null }));
        },
      };
      return q;
    },
  };
  return { sb: sb as unknown as SupabaseClient, calls };
}
const mk = (id: string, hoursAgo: number, payload: Record<string, unknown>): Row =>
  ({ id, status: "pending", created_at: iso(NOW - hoursAgo * H), payload, picked_up_at: null, completed_at: null });

async function run() {
  console.log("■ dry は数えるだけ（書かない・同じ行を二重に数えない）");
  {
    const rows = [
      mk("a1", 30, { source: "auto_schedule", jst_date: "2026-12-04" }),
      mk("a2", 5, { source: "auto_schedule", jst_date: "2026-12-05" }),
      mk("a3", 1, { source: "auto_schedule", jst_date: "2026-12-05" }),
      mk("x1", 4, { source: "aix" }),
      mk("w1", 4, { source: "web_brain" }),
      mk("n1", 10, {}),
    ];
    const { sb, calls } = fakeDb(rows);
    const rep = await closeExpiredPending(sb, { nowMs: NOW, dry: true });
    eq("見込み: 3時間 AIX/自動便 3件・web_brain 1件・前の日 0（3時間で数えた分は数えない）", [rep.aix, rep.brain, rep.previous_day], [3, 1, 0]);
    eq("書いていない", calls.update, 0);
    eq("全部 pending のまま", rows.every((r) => r.status === "pending"), true);
  }

  console.log("■ 本番: 印を付けるだけ（消さない）・出どころの無い手の検索は閉じない");
  {
    const rows = [
      mk("a1", 30, { source: "auto_schedule", jst_date: "2026-12-04" }),
      mk("a3", 1, { source: "auto_schedule", jst_date: "2026-12-05" }),
      mk("p1", 1, { source: "auto_schedule", jst_date: "2026-12-04" }),
      mk("n1", 10, {}),
    ];
    const { sb, calls } = fakeDb(rows);
    const rep = await closeExpiredPending(sb, { nowMs: NOW, rounds: 10 });
    const by = Object.fromEntries(rows.map((r) => [r.id, r.status]));
    eq("3時間の自動便は error・前の日（1時間前に積んだ昨日付）は cancelled・今日の新しい物と手の検索は pending", by, { a1: "error", a3: "pending", p1: "cancelled", n1: "pending" });
    eq("文言は口と同じ", [rows[0].error_message, rows[2].error_message], [AIX_EXPIRE_MESSAGE, AUTO_DAY_EXPIRE_MESSAGE]);
    eq("消していない", calls.delete, 0);
    eq("件数", [rep.aix, rep.brain, rep.previous_day], [1, 0, 1]);
  }

  console.log("■ たまった分（1巡200件を超える）を巡回で片付ける");
  {
    const rows: Row[] = [];
    for (let i = 0; i < 450; i++) rows.push(mk("b" + i, 5 + i / 100, { source: "auto_schedule", jst_date: "2026-12-05" }));
    const { sb } = fakeDb(rows);
    const rep = await closeExpiredPending(sb, { nowMs: NOW, rounds: 10 });
    eq("450件全部閉じる", rep.aix, 450);
    eq("3巡", rep.rounds, 3);
    const { sb: sb1 } = fakeDb(rows.map((r) => ({ ...r, status: "pending" })));
    const rep1 = await closeExpiredPending(sb1, { nowMs: NOW, rounds: 1 });
    eq("口（1巡）は200件まで", rep1.aix, 200);
  }

  console.log("■ 拾い手が動いている間は閉じない（口と同じ）");
  {
    const rows = [
      mk("q1", 4, { source: "auto_schedule", jst_date: "2026-12-05" }),
      { ...mk("done", 3.5, { source: "auto_schedule", jst_date: "2026-12-05" }), status: "done", picked_up_at: iso(NOW - 0.2 * H), completed_at: iso(NOW - 0.1 * H) },
    ];
    const { sb } = fakeDb(rows);
    const rep = await closeExpiredPending(sb, { nowMs: NOW, rounds: 10 });
    eq("閉じない", [rep.aix, rows[0].status], [0, "pending"]);
  }
  void WAIT_FOR_PICKER_MS;

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}
run();
