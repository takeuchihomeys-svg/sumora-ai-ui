/**
 * 係の鍵の関所の試験（2026-12-24 作業員W1・KB 9e0ef8e5）
 *   npx tsx scripts/lib/__tests__/runner-env-gate.test.ts
 * 値は偽の文字（FAKE…）だけを使う。出す文・DB の行に値が入らないことも見る
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { envFileHasName, envHasName, missingJobEnvNames, envGateStopLine, envGateAnomalyRow, writeEnvGateAnomaly, resolveEnvGateAnomalies, RUNNER_JOB_ENV_NAMES, ENV_GATE_ANOMALY_KIND } from "../runner-env-gate";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, info = "") => { if (ok) pass++; else { fail++; console.log(`✗ ${name}${info ? ` ${info}` : ""}`); } };
const FAKE = "FAKE-VALUE-not-a-key-0123456789";

const full = [`# Created by Vercel CLI`, `NEXT_PUBLIC_SUPABASE_URL="https://example.invalid"`, `SUPABASE_SERVICE_ROLE_KEY=${FAKE}`, `OTHER=1`].join("\r\n");
const noKey = [`# Created by Vercel CLI`, `NEXT_PUBLIC_SUPABASE_URL="https://example.invalid"`, `OTHER=1`].join("\n");

t("名前は DB の2つ", RUNNER_JOB_ENV_NAMES.join(",") === "NEXT_PUBLIC_SUPABASE_URL,SUPABASE_SERVICE_ROLE_KEY");
t("行がある（CRLF）", envFileHasName(full, "SUPABASE_SERVICE_ROLE_KEY") && envFileHasName(full, "NEXT_PUBLIC_SUPABASE_URL"));
t("行が無い（12/16 の作り直しの形）", !envFileHasName(noKey, "SUPABASE_SERVICE_ROLE_KEY"));
t("export 付き・前の空白も読む", envFileHasName(`  export SUPABASE_SERVICE_ROLE_KEY=${FAKE}`, "SUPABASE_SERVICE_ROLE_KEY"));
t("値が空・空の引用符・invalid は無い扱い", ["SUPABASE_SERVICE_ROLE_KEY=", "SUPABASE_SERVICE_ROLE_KEY=\"\"", "SUPABASE_SERVICE_ROLE_KEY=  ", "SUPABASE_SERVICE_ROLE_KEY=invalid", "SUPABASE_SERVICE_ROLE_KEY=\"invalid\""].every((x) => !envFileHasName(x, "SUPABASE_SERVICE_ROLE_KEY")));
t("コメントの行・別の名前の頭は数えない", !envFileHasName(`# SUPABASE_SERVICE_ROLE_KEY=${FAKE}\nX_SUPABASE_SERVICE_ROLE_KEY=${FAKE}\nSUPABASE_SERVICE_ROLE_KEY_OLD=${FAKE}`, "SUPABASE_SERVICE_ROLE_KEY"));
t("ファイルが無い（null）", !envFileHasName(null, "SUPABASE_SERVICE_ROLE_KEY"));
t("env: 空・invalid は無い", !envHasName({ SUPABASE_SERVICE_ROLE_KEY: "" }, "SUPABASE_SERVICE_ROLE_KEY") && !envHasName({ SUPABASE_SERVICE_ROLE_KEY: "invalid" }, "SUPABASE_SERVICE_ROLE_KEY") && envHasName({ SUPABASE_SERVICE_ROLE_KEY: FAKE }, "SUPABASE_SERVICE_ROLE_KEY"));
t("無い名前: ファイルにも env にも無い時だけ", (() => { const m = missingJobEnvNames(noKey, {}); return m.length === 1 && m[0] === "SUPABASE_SERVICE_ROLE_KEY"; })());
t("無い名前: env にあれば流せる（子は係の env を受け継ぐ）", missingJobEnvNames(noKey, { SUPABASE_SERVICE_ROLE_KEY: FAKE }).length === 0);
t("無い名前: ファイルにあれば流せる（子は --env-file で読む）", missingJobEnvNames(full, {}).length === 0);
t("無い名前: ファイルが無く env も空なら両方", missingJobEnvNames(null, {}).length === 2);
const line = envGateStopLine("毎朝の1枚（self-improve --write）", ["SUPABASE_SERVICE_ROLE_KEY"]);
t("止めた1行は「鍵が無いので止めた」で、名前を出す", line.includes("鍵が無いので止めた") && line.includes("SUPABASE_SERVICE_ROLE_KEY") && !line.includes("落ちた"));
const row = envGateAnomalyRow("晩の費用0の仕事", "run", ["SUPABASE_SERVICE_ROLE_KEY"]);
t("ops_anomalies の行（kind・名前だけ）", row.kind === ENV_GATE_ANOMALY_KIND && row.value === 1 && row.detail.names[0] === "SUPABASE_SERVICE_ROLE_KEY");
t("出す文と DB の行に値は入らない", !JSON.stringify(row).includes(FAKE) && !line.includes(FAKE) && !JSON.stringify(missingJobEnvNames(full, { X: FAKE })).includes(FAKE));
t("関所の部品は値を返さない（真偽と名前だけ）", typeof envFileHasName(full, "SUPABASE_SERVICE_ROLE_KEY") === "boolean" && typeof envHasName({ A: FAKE }, "A") === "boolean");

// 書き口（12/24 型の点検で ReturnType<typeof createClient> の never に当たった・ops-anomaly-server と同じ SupabaseClient を受け取る形にした）
type Call = { table: string; op: string; arg?: unknown; filters: string[] };
function fakeDb(openIds: string[], fail: { select?: string; write?: string } = {}) {
  const calls: Call[] = [];
  const chain = (c: Call, result: () => unknown) => {
    const q: Record<string, unknown> = {
      eq: (k: string, v: unknown) => { c.filters.push(`eq:${k}=${String(v)}`); return q; },
      is: (k: string, v: unknown) => { c.filters.push(`is:${k}=${String(v)}`); return q; },
      limit: (n: number) => { c.filters.push(`limit:${n}`); return q; },
      then: (ok: (v: unknown) => unknown, ng?: (e: unknown) => unknown) => Promise.resolve(result()).then(ok, ng),
    };
    return q;
  };
  const sb = {
    from: (table: string) => ({
      select: (cols: string) => { const c: Call = { table, op: "select", arg: cols, filters: [] }; calls.push(c); return chain(c, () => (fail.select ? { data: null, error: { message: fail.select } } : { data: openIds.map((id) => ({ id })), error: null })); },
      update: (arg: unknown) => { const c: Call = { table, op: "update", arg, filters: [] }; calls.push(c); return chain(c, () => ({ data: null, error: fail.write ? { message: fail.write } : null })); },
      insert: (arg: unknown) => { const c: Call = { table, op: "insert", arg, filters: [] }; calls.push(c); return chain(c, () => ({ data: null, error: fail.write ? { message: fail.write } : null })); },
    }),
  };
  return { sb: sb as unknown as SupabaseClient, calls };
}
const NOW = "2026-12-24T04:00:00.000Z";
const gateRow = envGateAnomalyRow("毎朝の1枚", "run.lock", ["SUPABASE_SERVICE_ROLE_KEY"]);
const asyncTests = (async () => {
  { const { sb, calls } = fakeDb([]); await writeEnvGateAnomaly(sb, gateRow, NOW);
    const ins = calls.find((c) => c.op === "insert");
    t("書き口: 開いている行が無ければ1行足す（first_seen_at・last_seen_at も書く）", calls.length === 2 && calls[0].op === "select" && calls[0].filters.includes(`eq:kind=${ENV_GATE_ANOMALY_KIND}`) && calls[0].filters.includes("is:resolved_at=null")
      && !!ins && (ins.arg as { first_seen_at?: string; last_seen_at?: string; kind?: string }).first_seen_at === NOW && (ins.arg as { kind?: string }).kind === ENV_GATE_ANOMALY_KIND, JSON.stringify(calls)); }
  { const { sb, calls } = fakeDb(["a1"]); await writeEnvGateAnomaly(sb, gateRow, NOW);
    const up = calls.find((c) => c.op === "update");
    t("書き口: 開いている行があればその行を更新（足さない）", !calls.some((c) => c.op === "insert") && !!up && up.filters.includes("eq:id=a1") && (up.arg as { last_seen_at?: string }).last_seen_at === NOW, JSON.stringify(calls)); }
  { const { sb } = fakeDb([], { select: "permission denied" }); let msg = ""; try { await writeEnvGateAnomaly(sb, gateRow, NOW); } catch (e) { msg = String((e as Error).message); }
    t("書き口: 読めない時は投げる（係は記録と notify.jsonl だけにする）", msg === "permission denied"); }
  { const { sb } = fakeDb([], { write: "rls" }); let msg = ""; try { await writeEnvGateAnomaly(sb, gateRow, NOW); } catch (e) { msg = String((e as Error).message); }
    t("書き口: 書けない時も投げる", msg === "rls"); }
  { const { sb, calls } = fakeDb([]); await resolveEnvGateAnomalies(sb, NOW);
    t("閉じる: 開いている runner_env_missing だけ resolved_at を今に", calls.length === 1 && calls[0].op === "update" && (calls[0].arg as { resolved_at?: string }).resolved_at === NOW && calls[0].filters.includes(`eq:kind=${ENV_GATE_ANOMALY_KIND}`) && calls[0].filters.includes("is:resolved_at=null"), JSON.stringify(calls)); }
  { const { sb, calls } = fakeDb([]); await writeEnvGateAnomaly(sb, envGateAnomalyRow("晩", "run.lock", missingJobEnvNames(`SUPABASE_SERVICE_ROLE_KEY=`, { NEXT_PUBLIC_SUPABASE_URL: FAKE })), NOW);
    t("書き口: DB に渡す物に値は入らない", !JSON.stringify(calls).includes(FAKE)); }
})();

void asyncTests.then(() => {
  console.log(`runner-env-gate: ${pass} ok / ${fail} NG`);
  if (fail) process.exit(1);
}, (e) => { console.log("✗ 試験が投げた", e); process.exit(1); });
