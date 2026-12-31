// 場面ごとの切り替えの表の DB の読み（scripts/lib/provider-scene-reads.ts）— 作り物の表・DB なし・LLM なし
// 2026-12-26 作業員W1（統括役の頼み・台帳 #356）: 本番と同じく1回 1,000行で切る作り物の表で、1,000 を超えても切れないことを見る
// 実行: npx tsx scripts/lib/__tests__/provider-scene-reads.test.ts（全 PASS で exit 0）
import { readShadowRows, readRowsInConvs, type SceneDb, type SceneQuery, type SceneRes } from "../provider-scene-reads";

let passed = 0, failed = 0;
async function it(name: string, fn: () => Promise<void> | void) {
  try { await fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { failed++; console.log(`  ✗ ${name}\n      ${e instanceof Error ? e.message : String(e)}`); }
}
function eq<T>(a: T, b: T) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`expected ${JSON.stringify(b)} but got ${JSON.stringify(a)}`); }

type Row = Record<string, unknown> & { id: number };
/** 並びの比べ（数は数で・ほかは文字で） */
const cmp = (a: unknown, b: unknown): number => (typeof a === "number" && typeof b === "number" ? a - b : String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0);
/** 作り物の DB: in・eq・gte を当て、order を順に並べ、range を本番と同じく1回 1,000行で切る。呼ばれ方を残す */
function fakeDb(tables: Record<string, Row[]>, failTable?: string) {
  const calls: Array<{ table: string; inLen: number; range: [number, number]; orders: string[] }> = [];
  const db: SceneDb = {
    from(table: string) {
      return {
        select(_cols: string) {
          const f: { ins: Array<[string, readonly string[]]>; eqs: Array<[string, unknown]>; gtes: Array<[string, string]>; orders: Array<[string, boolean]>; range: [number, number] } = { ins: [], eqs: [], gtes: [], orders: [], range: [0, 999] };
          const q: SceneQuery = {
            in(col: string, vals: readonly string[]) { f.ins.push([col, vals]); return q; },
            eq(col: string, v: unknown) { f.eqs.push([col, v]); return q; },
            gte(col: string, v: string) { f.gtes.push([col, v]); return q; },
            order(col: string, o: { ascending: boolean }) { f.orders.push([col, o.ascending]); return q; },
            range(a: number, b: number) { f.range = [a, b]; return q; },
            then<A = SceneRes, B = never>(ok?: ((v: SceneRes) => A | PromiseLike<A>) | null, ng?: ((e: unknown) => B | PromiseLike<B>) | null): PromiseLike<A | B> {
              calls.push({ table, inLen: f.ins[0]?.[1].length ?? 0, range: f.range, orders: f.orders.map(([c]) => c) });
              if (table === failTable) return Promise.resolve<SceneRes>({ data: null, error: { message: "作り物の失敗" } }).then(ok, ng);
              let rows = (tables[table] ?? []).filter((r) => f.ins.every(([c, vs]) => vs.includes(String(r[c]))) && f.eqs.every(([c, v]) => r[c] === v) && f.gtes.every(([c, v]) => String(r[c]) >= v));
              rows = [...rows].sort((x, y) => { for (const [c, asc] of f.orders) { const d = cmp(x[c], y[c]); if (d) return asc ? d : -d; } return 0; });
              const [a, b] = f.range;
              const data = rows.slice(a, Math.min(b, a + 999) + 1); // 本番の max-rows 1000
              return Promise.resolve<SceneRes>({ data, error: null }).then(ok, ng);
            },
          };
          return q;
        },
      };
    },
  };
  return { db, calls };
}

const SINCE = "2026-12-12T00:00:00.000Z";
const ts = (i: number) => new Date(Date.parse("2026-12-13T00:00:00.000Z") + Math.floor(i / 3) * 60_000).toISOString(); // 3行ずつ同じ時刻（ページの境目で並びが割れないか）
/** 影の行: 合う行 n と、数えない行（ok でない・古い・別の action） */
function shadowTable(n: number): Row[] {
  const rows: Row[] = [];
  for (let i = 0; i < n; i++) rows.push({ id: 10_000 + ((i * 7919) % 100_000), conversation_id: `c${i % 69}`, action: i % 2 ? "brain_full" : "reply_generate", ok: true, created_at: ts(i), turn_at: null, output: "{}" });
  rows.push({ id: 1, conversation_id: "c1", action: "brain_full", ok: false, created_at: ts(5), output: "{}" });
  rows.push({ id: 2, conversation_id: "c1", action: "brain_full", ok: true, created_at: "2026-12-01T00:00:00.000Z", output: "{}" });
  rows.push({ id: 3, conversation_id: "c1", action: "judge", ok: true, created_at: ts(5), output: "{}" });
  return rows;
}
const ACTIONS = ["brain_full", "brain_fresh", "reply_generate", "reply_generate_claude"];

(async () => {
  console.log("provider-scene-reads");
  await it("影の行が 1,000 を超えても切れない（2,345行・3回に分けて最後まで・数えない行は入らない）", async () => {
    delete process.env.READ_ALL_ROWS;
    const t = fakeDb({ provider_shadow_logs: shadowTable(2345) });
    const r = await readShadowRows<Row>(t.db, { since: SINCE, actions: ACTIONS });
    eq(r.rows.length, 2345); eq(r.pages, 3); eq(r.truncated, false); eq(r.error, null);
    eq(new Set(r.rows.map((x) => x.id)).size, 2345); // 同じ時刻の行がページの境目で重ならない・落ちない
    eq(r.rows.every((x) => x.ok === true && x.action !== "judge" && String(x.created_at) >= SINCE), true);
    eq(t.calls.map((c) => c.range), [[0, 999], [1000, 1999], [2000, 2999]]);
    eq(t.calls[0].orders, ["created_at", "id"]); // 回して読む時は id で並びを決める
  });
  await it("並びは古い順（新しい行が最後まで入る＝前の読みで落ちていた行）", async () => {
    const t = fakeDb({ provider_shadow_logs: shadowTable(1062) });
    const r = await readShadowRows<Row>(t.db, { since: SINCE, actions: ACTIONS });
    eq(r.rows.length, 1062);
    eq(r.rows[r.rows.length - 1].created_at, ts(1061));
  });
  await it("READ_ALL_ROWS=off は1回だけ（前の読みと同じく 1,000行で切れる）", async () => {
    process.env.READ_ALL_ROWS = "off";
    try {
      const t = fakeDb({ provider_shadow_logs: shadowTable(1062) });
      const r = await readShadowRows<Row>(t.db, { since: SINCE, actions: ACTIONS });
      eq(r.rows.length, 1000); eq(t.calls.length, 1); eq(t.calls[0].orders, ["created_at"]);
    } finally { delete process.env.READ_ALL_ROWS; }
  });
  await it("会話100件ずつの組が 1,000行を超えても切れない（判断の記録 28日の形: 会話 69件で 1,091行）", async () => {
    const convs = Array.from({ length: 69 }, (_, i) => `c${i}`);
    const logs: Row[] = Array.from({ length: 1091 }, (_, i) => ({ id: i + 1, conversation_id: `c${i % 69}`, created_at: ts(i) }));
    const t = fakeDb({ brain_decision_logs: logs });
    const r = await readRowsInConvs<Row>(t.db, { table: "brain_decision_logs", cols: "conversation_id, created_at", timeCol: "created_at", convs, since: SINCE });
    eq(r.rows.length, 1091); eq(r.errors, 0); eq(r.truncated, 0);
    eq(t.calls.map((c) => c.inLen), [69, 69]); // 1つの組を2回に分けて読む
  });
  await it("会話が 100件を超える時は 100件ずつ（in の長さを抑える）・組ごとに最後まで", async () => {
    const convs = Array.from({ length: 250 }, (_, i) => `c${i}`);
    const turns: Row[] = Array.from({ length: 2600 }, (_, i) => ({ id: i + 1, conversation_id: `c${i % 250}`, customer_turn_at: ts(i) }));
    const t = fakeDb({ line_watch_turns: turns });
    const r = await readRowsInConvs<Row>(t.db, { table: "line_watch_turns", cols: "conversation_id, customer_turn_at", timeCol: "customer_turn_at", convs, since: SINCE });
    eq(r.rows.length, 2600);
    eq(t.calls.map((c) => c.inLen), [100, 100, 100, 100, 50]);
  });
  await it("悪い入力: 上限で止めた組・読めなかった組は数で返す（黙って少なくしない）", async () => {
    const convs = ["c0", "c1"];
    const logs: Row[] = Array.from({ length: 1800 }, (_, i) => ({ id: i + 1, conversation_id: `c${i % 2}`, created_at: ts(i) }));
    const capped = await readRowsInConvs<Row>(fakeDb({ brain_decision_logs: logs }).db, { table: "brain_decision_logs", cols: "*", timeCol: "created_at", convs, since: SINCE, max: 1500 });
    eq(capped.rows.length, 1500); eq(capped.truncated, 1);
    const broken = await readRowsInConvs<Row>(fakeDb({}, "brain_decision_logs").db, { table: "brain_decision_logs", cols: "*", timeCol: "created_at", convs, since: SINCE });
    eq(broken.rows.length, 0); eq(broken.errors, 1);
  });
  await it("会話が無ければ読まない", async () => {
    const t = fakeDb({});
    const r = await readRowsInConvs<Row>(t.db, { table: "line_watch_turns", cols: "*", timeCol: "customer_turn_at", convs: [], since: SINCE });
    eq(r.rows.length, 0); eq(t.calls.length, 0);
  });
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
