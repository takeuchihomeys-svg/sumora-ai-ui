// app/lib/cron-log-wrap.ts — cron の route を包んで cron_run_logs に1行残す（記録だけ・動きは変えない・作業員N・2026-11-21）
//
// 統括役の決め（11/21）: vercel.json にあるのに cron_run_logs に1度も記録が無い cron 33本のうち31本に記録を足す。
//   check-stale（穴の型①「作ったのに回っていない」）が、止まった cron を見つけられるようにするため。
//   包むだけ: 元の処理の戻り値・例外はそのまま。記録の書き込みに失敗しても握りつぶす（cron-logger と同じ）。止める CRON_LOG_WRAP=off。
//   hourly: 高頻度の cron（毎分・2分・5分）は、失敗の時と、毎時0分の回だけ書く（1日 2,500行は DB に重い・統括役 11/21）。
//   2026-12-24 W1（統括役・KB 9e0ef8e5・記録だけ）: result_json に trigger（schedule＝Vercel の cron が呼んだ回／manual＝手や台本で呼んだ回）を足す。
//     流れの点検の「いつもの間隔」が手の回で縮む（12/23 の self-improve --only の偽の赤と同じ型）のを、trigger のある回は schedule だけで見積もって防ぐ。
//     見分け: Vercel の cron は user-agent が vercel-cron/…（x-vercel-cron-schedule・x-vercel-cron の頭も見る）。DDL なし（jsonb に1つ）・既定で書く・止める CRON_LOG_TRIGGER=off
//   2026-12-24 W1（統括役の決め 12/24「second-takeuchi-data を毎日にして中で2つに分ける・結果は result_json に両方を残す」）: 毎回の記録に、route が選んだ数の欄を足せる口（o.summarize）。
//     渡した route だけ（ほかの route は今まで通り status・via・trigger だけ）。返す JSON を写して読む（元の返しは変えない）・読めない／要約が投げた時は足さない
import { startCronLog, finishCronLog } from "./cron-logger";
import { stagedOnGlobal } from "./staged-global";

export const cronLogWrapOn = (env: Record<string, string | undefined> = process.env) => (env.CRON_LOG_WRAP ?? "").trim().toLowerCase() !== "off";

// 2026-12-24 W1: 段で読む（既定 all＝今まで通り書く・=off で止まる・stage-coverage の関所 gate-tests が env だけの読みで落ちていた）
export const cronTriggerOn = (env: Record<string, string | undefined> = process.env) => stagedOnGlobal("CRON_LOG_TRIGGER", env, { kind: "all" });

export type CronTrigger = "schedule" | "manual";
type HeaderLike = { get(name: string): string | null };
/** 呼びの頭から、Vercel の cron が呼んだ回か（純関数）。頭が読めない時は manual */
export function cronTriggerOf(headers: HeaderLike | null | undefined): CronTrigger {
  if (!headers || typeof headers.get !== "function") return "manual";
  const ua = (headers.get("user-agent") ?? "").toLowerCase();
  return ua.includes("vercel-cron") || headers.get("x-vercel-cron-schedule") != null || headers.get("x-vercel-cron") != null ? "schedule" : "manual";
}
/** route の最初の引数（Request）から頭を読む（無ければ null） */
function headersOfArgs(args: ReadonlyArray<unknown>): HeaderLike | null {
  const h = (args[0] as { headers?: unknown } | undefined)?.headers as HeaderLike | undefined;
  return h && typeof h.get === "function" ? h : null;
}
/** cron_run_logs.result_json（純関数・trigger は CRON_LOG_TRIGGER=off で書かない） */
export function cronResultJson(base: Record<string, unknown>, trigger: CronTrigger, env: Record<string, string | undefined> = process.env): Record<string, unknown> {
  return cronTriggerOn(env) ? { ...base, trigger } : base;
}

/** route の返す JSON から result_json に足す欄（o.summarize を渡した route だけ・読めない時は空＝今まで通り） */
export async function cronResultExtra(res: Response, summarize?: ((body: unknown) => Record<string, unknown> | null) | null): Promise<Record<string, unknown>> {
  if (!summarize) return {};
  try {
    return summarize(await res.clone().json()) ?? {};
  } catch {
    return {};
  }
}

/** hourly の時、成功の回を書くか（純関数・毎時0分の回だけ） */
export function hourlySample(nowMs: number): boolean {
  return new Date(nowMs).getUTCMinutes() === 0;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function withCronLog<A extends any[], R extends Response>(cronName: string, handler: (...args: A) => Promise<R>, o: { hourly?: boolean; summarize?: (body: unknown) => Record<string, unknown> | null } = {}): (...args: A) => Promise<R> {
  return async (...args: A) => {
    if (!cronLogWrapOn()) return handler(...args);
    const t0 = Date.now();
    const trigger = cronTriggerOf(headersOfArgs(args));
    if (o.hourly) {
      // 先に書かない＝終わってから「失敗か、毎時0分の回」だけ1行
      try {
        const res = await handler(...args);
        if (res.status >= 400 || hourlySample(t0)) { const id = await startCronLog(cronName); await finishCronLog(id, res.status < 400, cronResultJson({ status: res.status, via: "withCronLog:hourly" }, trigger)); }
        return res;
      } catch (e) {
        const id = await startCronLog(cronName);
        await finishCronLog(id, false, cronResultJson({ via: "withCronLog:hourly" }, trigger), e instanceof Error ? e.message : String(e));
        throw e;
      }
    }
    const id = await startCronLog(cronName);
    try {
      const res = await handler(...args);
      const extra = await cronResultExtra(res, o.summarize);
      await finishCronLog(id, res.status < 400, cronResultJson({ status: res.status, via: "withCronLog", ...extra }, trigger));
      return res;
    } catch (e) {
      await finishCronLog(id, false, cronResultJson({ via: "withCronLog" }, trigger), e instanceof Error ? e.message : String(e));
      throw e;
    }
  };
}
