// app/lib/__tests__/cron-log-wrap.test.ts — 高頻度の cron の記録は毎時0分の回だけ（DB は使わない・cron-logger の読み込みに URL が要るので --env-file=.env.local を付けて回す）
import { hourlySample, cronLogWrapOn, cronTriggerOf, cronTriggerOn, cronResultJson, cronResultExtra } from "../cron-log-wrap";
import { readFileSync } from "node:fs";
import { join } from "node:path";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean) => { if (ok) pass++; else { fail++; console.log(`  NG ${n}`); } };
t("毎時0分は書く", hourlySample(Date.parse("2026-11-21T13:00:20Z")));
t("1分は書かない", !hourlySample(Date.parse("2026-11-21T13:01:00Z")));
t("59分は書かない", !hourlySample(Date.parse("2026-11-21T13:59:59Z")));
t("既定 on", cronLogWrapOn({}));
t("off で止まる", !cronLogWrapOn({ CRON_LOG_WRAP: "off" }));
// 12/24 W1: trigger（schedule＝Vercel の cron が呼んだ回／manual＝手や台本で呼んだ回）
const H = (o: Record<string, string>) => new Headers(o);
t("vercel-cron の user-agent は schedule", cronTriggerOf(H({ "user-agent": "vercel-cron/1.0" })) === "schedule");
t("x-vercel-cron-schedule の頭は schedule", cronTriggerOf(H({ "x-vercel-cron-schedule": "30 17 * * *" })) === "schedule");
t("手の呼び（node の fetch・curl）は manual", cronTriggerOf(H({ "user-agent": "node" })) === "manual" && cronTriggerOf(H({ "user-agent": "curl/8.4.0", authorization: "Bearer x" })) === "manual");
t("頭が無い・読めない時は manual", cronTriggerOf(null) === "manual" && cronTriggerOf(undefined) === "manual" && cronTriggerOf({} as unknown as Headers) === "manual");
t("trigger は既定で書く・CRON_LOG_TRIGGER=off で書かない", cronTriggerOn({}) && !cronTriggerOn({ CRON_LOG_TRIGGER: "off" })
  && JSON.stringify(cronResultJson({ status: 200, via: "withCronLog" }, "schedule", {})) === JSON.stringify({ status: 200, via: "withCronLog", trigger: "schedule" })
  && JSON.stringify(cronResultJson({ via: "withCronLog" }, "manual", { CRON_LOG_TRIGGER: "off" })) === JSON.stringify({ via: "withCronLog" }));
{
  const src = readFileSync(join(__dirname, "..", "cron-log-wrap.ts"), "utf8");
  const calls = src.match(/await finishCronLog\(/g) ?? [];
  const withTrigger = src.match(/await finishCronLog\(id, [^;]*cronResultJson\(\{[^}]*\}, trigger\)/g) ?? [];
  t("withCronLog の記録4つ（成功・失敗×毎回・毎時）は全部 trigger を通す", calls.length === 4 && withTrigger.length === 4);
  t("trigger は呼びの最初の引数（Request）の頭から", src.includes("const trigger = cronTriggerOf(headersOfArgs(args));"));
}
// 12/24 W1: route が選んだ数の欄を result_json に足す口（second-takeuchi-data の import・weekly）
(async () => {
  const res = new Response(JSON.stringify({ ok: true, import: { written: 3 }, weekly: { skipped: "not_monday" }, text: "文" }), { headers: { "content-type": "application/json" } });
  const pick = (b: unknown) => { const o = b as { import?: unknown; weekly?: unknown }; return { import: o.import, weekly: o.weekly }; };
  const extra = await cronResultExtra(res, pick);
  t("要約を渡すと選んだ欄だけ足す（文の欄は入らない）", JSON.stringify(extra) === JSON.stringify({ import: { written: 3 }, weekly: { skipped: "not_monday" } }));
  t("元の返しは読める（写しを読む）", (await res.json() as { text?: string }).text === "文");
  t("要約が無い route は足さない", JSON.stringify(await cronResultExtra(new Response("{}"))) === "{}");
  t("JSON でない返し・要約が投げた時は足さない", JSON.stringify(await cronResultExtra(new Response("not json"), pick)) === "{}" && JSON.stringify(await cronResultExtra(new Response("{}"), () => { throw new Error("x"); })) === "{}");
  console.log(`cron-log-wrap: ${pass} 通過・${fail} 失敗`);
  if (fail) process.exit(1);
})();
