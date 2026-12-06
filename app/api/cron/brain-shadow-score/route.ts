// GET /api/cron/brain-shadow-score （Vercel Cron・毎朝 JST 6:35）— 影の比べの採点と直しごとの判定（LLM なし・2026-12-06 作業員A）
//   採点・数の線は app/lib/brain-shadow-score-server.ts と brain-shadow.ts。影の比べ（BRAIN_SHADOW_COMPARE）が off でも採点は動く（行が無ければ何もしない）
import { NextRequest, NextResponse } from "next/server";
import { scoreShadowRuns } from "@/app/lib/brain-shadow-score-server";
import { withCronLog } from "@/app/lib/cron-log-wrap";

export const maxDuration = 120;
export const dynamic = "force-dynamic";

async function handleGET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || req.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const r = await scoreShadowRuns();
  return NextResponse.json({ ok: true, ...r });
}

export const GET = withCronLog("brain-shadow-score", handleGET);
