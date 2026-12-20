// GET /api/cron/learn-db-retention … 拡張の学びの DB の古い行（60日より前）を片付ける（毎日 JST 4:20）
//   既定は数えるだけ（dry）。実際に消すのは env LEARN_DB_RETENTION_MODE=apply の時だけ（かつ JST 22時〜翌8時）。
//   ?dry=1 … env が apply でも数えるだけ
// 決まりの中身は app/lib/learn-db-retention.ts（2026-12-20 竹内さん「大丈夫なら６０日等にする」）
import { NextRequest, NextResponse } from "next/server";
import { runLearnDbRetention } from "@/app/lib/learn-db-retention-server";
import { retentionModeFromEnv } from "@/app/lib/learn-db-retention";
import { startCronLog, finishCronLog } from "@/app/lib/cron-logger";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || req.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const forceDry = req.nextUrl.searchParams.get("dry") === "1";
  const mode = forceDry ? "dry" : retentionModeFromEnv(process.env.LEARN_DB_RETENTION_MODE);
  const logId = await startCronLog("learn-db-retention");
  const r = await runLearnDbRetention({ mode, budgetMs: 45_000 });
  const ok = !r.error;
  await finishCronLog(logId, ok, r as unknown as Record<string, unknown>, r.error ?? undefined);
  console.log(JSON.stringify({ tag: "learn-db-retention", mode: r.mode, applied: r.applied, motion: r.motion, supervisor_log: r.supervisor_log, more: r.more, error: r.error }));
  return NextResponse.json({ ok, ...r }, { status: ok ? 200 : 500 });
}
