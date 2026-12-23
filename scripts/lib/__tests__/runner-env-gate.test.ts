/**
 * 係の鍵の関所の試験（2026-12-24 作業員W1・KB 9e0ef8e5）
 *   npx tsx scripts/lib/__tests__/runner-env-gate.test.ts
 * 値は偽の文字（FAKE…）だけを使う。出す文・DB の行に値が入らないことも見る
 */
import { envFileHasName, envHasName, missingJobEnvNames, envGateStopLine, envGateAnomalyRow, RUNNER_JOB_ENV_NAMES, ENV_GATE_ANOMALY_KIND } from "../runner-env-gate";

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

console.log(`runner-env-gate: ${pass} ok / ${fail} NG`);
if (fail) process.exit(1);
