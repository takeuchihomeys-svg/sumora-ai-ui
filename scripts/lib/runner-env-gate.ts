/**
 * 係が晩と朝の仕事を流す前の「鍵の関所」（純関数・値は持たない）
 *
 * 2026-12-24 作業員W1（統括役の頼み・KB 9e0ef8e5「流れの詰まりは質より先」）:
 *   12/16 17:13 に .env.local（元の場所と exam-night）が Vercel CLI で作り直されて SUPABASE_SERVICE_ROLE_KEY の行が消え、
 *   12/16〜12/22 の晩は費用0の仕事が毎晩75本前後「落ちた」、朝の自己改善は毎朝4秒で落ちた。どれも同じ1つの原因なのに、
 *   ログには「落ちた（終わりの番号 1）」が何十行も並び、鍵が無いことは誰にも見えなかった。
 *   ここでは仕事が使う名前（RUNNER_JOB_ENV_NAMES）が、係の env か .env.local の行にあるかを「名前だけ」で確かめる。
 *   値は取り出さない・返さない・ログにも DB にも書かない（行の頭が「名前=」で、= の後ろが空でなく、置き場の文字 invalid でないかを真偽で見るだけ）。
 *   無ければ流さずに「鍵が無いので止めた（無い名前: …）」と1行出す（全部を「落ちた」にしない）。
 */
import type { SupabaseClient } from "@supabase/supabase-js";

/** 係の晩の費用0の仕事と朝の自己改善が使う名前（DB の口。LLM は使わない仕事なので LLM の鍵は入れない） */
export const RUNNER_JOB_ENV_NAMES = ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"] as const;

const NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** .env.local の文にその名前の行（値のある行）があるか。値は取り出さない（真偽だけ） */
export function envFileHasName(envFileText: string | null | undefined, name: string): boolean {
  if (!envFileText || !NAME_RE.test(name)) return false;
  const line = new RegExp(`^[ \\t]*(?:export[ \\t]+)?${escapeRe(name)}[ \\t]*=[ \\t]*(?!["']?[ \\t]*["']?[ \\t]*$)(?!["']?invalid["']?[ \\t]*$)\\S`, "m");
  return line.test(envFileText.replace(/\r/g, ""));
}

/** 係の env にその名前があるか（空・invalid は無い扱い）。値は返さない */
export function envHasName(env: Record<string, string | undefined>, name: string): boolean {
  const v = env[name];
  return typeof v === "string" && v.trim() !== "" && v.trim() !== "invalid";
}

/** 無い名前（係の env にも .env.local にも無い物）。子の台本は係の env を受け継ぎ、無い名前は --env-file=.env.local から読むので、どちらかにあれば流せる */
export function missingJobEnvNames(envFileText: string | null | undefined, env: Record<string, string | undefined>, names: ReadonlyArray<string> = RUNNER_JOB_ENV_NAMES): string[] {
  return names.filter((n) => !envHasName(env, n) && !envFileHasName(envFileText, n));
}

/** 止めた時の1行（名前だけ・値は入れない） */
export function envGateStopLine(where: string, missing: ReadonlyArray<string>): string {
  return `${where}: 鍵が無いので止めた（無い名前: ${missing.join("・")}・.env.local にその行を戻せば同じ窓のうちに流す・値は表示しない）`;
}

/** ops_anomalies の1行（kind・label・why・detail に名前だけ） */
export const ENV_GATE_ANOMALY_KIND = "runner_env_missing";
export function envGateAnomalyRow(where: string, runner: string, missing: ReadonlyArray<string>): { kind: string; label: string; severity: string; value: number; why: string; detail: { names: string[]; where: string; runner: string } } {
  return {
    kind: ENV_GATE_ANOMALY_KIND,
    label: "係の .env.local に仕事の鍵の名前が無い（流さずに止めた）",
    severity: "warn",
    value: missing.length,
    why: `${where}（係 ${runner}）: 無い名前 ${missing.join("・")}`,
    detail: { names: [...missing], where, runner },
  };
}

/**
 * ops_anomalies への書き口（app/lib/ops-anomaly-server.ts と同じ形: SupabaseClient を受け取る・first_seen_at と last_seen_at を書く）。
 *   開いている同じ kind の行があれば last_seen_at・why・value・detail を更新し、無ければ1行足す。書く物は名前だけ（値は持っていない）
 */
export async function writeEnvGateAnomaly(db: SupabaseClient, row: ReturnType<typeof envGateAnomalyRow>, nowIso = new Date().toISOString()): Promise<void> {
  const { data: open, error: re } = await db.from("ops_anomalies").select("id").eq("kind", row.kind).is("resolved_at", null).limit(1);
  if (re) throw new Error(re.message);
  const id = ((open ?? []) as Array<{ id: string }>)[0]?.id;
  if (id) {
    const { error } = await db.from("ops_anomalies").update({ last_seen_at: nowIso, why: row.why, value: row.value, detail: row.detail }).eq("id", id);
    if (error) throw new Error(error.message);
    return;
  }
  const { error } = await db.from("ops_anomalies").insert({ ...row, first_seen_at: nowIso, last_seen_at: nowIso });
  if (error) throw new Error(error.message);
}

/** 名前が戻った時に、開いている runner_env_missing の行を閉じる（ops-anomaly-server の resolve と同じ形） */
export async function resolveEnvGateAnomalies(db: SupabaseClient, nowIso = new Date().toISOString()): Promise<void> {
  const { error } = await db.from("ops_anomalies").update({ resolved_at: nowIso }).eq("kind", ENV_GATE_ANOMALY_KIND).is("resolved_at", null);
  if (error) throw new Error(error.message);
}
