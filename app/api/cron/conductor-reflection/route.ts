// GET /api/cron/conductor-reflection（Vercel Cron・毎週月曜 JST 4:10）— 統括の毎週の振り返り（#10・#14・弱い所 277・作業員5・11/07）
//   1週間の見張りの番（line_watch_turns・スタッフが返した番）から、場面ごとにブレインの道とスタッフの一手の当たりを数え、
//   当たりの低い場面（5番以上・6割未満・外れの多い順に3つ）を brain_weaknesses と owner_questions（推奨付き）に足す。LLM なし＝費用 0。
//   11/07: 返信の番だけの文の質（reply-quality-weekly）も終わった週と前の週で比べて返す（0.6未満が上がった時だけ弱い所に1行・確認事項には出さない）。
//   既定で書く（11/07 から既定 on・CONDUCTOR_REFLECTION=off か ?dry=1 は数えて返すだけ）。営業時間（JST 9〜22時）は動かない。読みは 1000行ずつ・最大 5000行
//   2026-12-25 作業員W1（#1700・統括役 12/25 4時・KB 8b4e8c53「書いた件数0のまま ok」）: 中身は app/lib/conductor-reflection-server.ts の runConductorReflection に移した
//     （試験で DB の制約ごと確かめるため・読みと書きと数えは同じ）。書く回で弱い場面があるのに確認事項か弱い所の台帳に書けなければ ok=false・status 500。
//     元は owner_questions の upsert が制約 owner_questions_kind_chk で落ちても ok:true（status 200）＝11/09〜12/21 の7回とも問い 16行が1行も届かず、cron_run_logs は毎週 ok だった
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { conductorReflectionOn, reflectionCronSummary } from "@/app/lib/conductor-reflection";
import { runConductorReflection } from "@/app/lib/conductor-reflection-server";
import { withCronLog } from "@/app/lib/cron-log-wrap";

export const maxDuration = 120;
export const dynamic = "force-dynamic";

async function handleGET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || req.headers.get("authorization") !== `Bearer ${cronSecret}`) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  const h = new Date(Date.now() + 9 * 3600_000).getUTCHours();
  if (h >= 9 && h < 22) return NextResponse.json({ ok: true, skipped: "営業時間（JST 9〜22）は動かない" });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return NextResponse.json({ ok: false, error: "SUPABASE_SERVICE_ROLE_KEY が無い" }, { status: 500 });
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const write = conductorReflectionOn() && req.nextUrl.searchParams.get("dry") !== "1";
  const r = await runConductorReflection(sb, { write });
  return NextResponse.json(r.body, { status: r.status });
}

// 2026-11-21 作業員N: cron_run_logs に記録を残す（記録だけ・動きは変えない・止める CRON_LOG_WRAP=off）
// 2026-12-25 作業員W1（#1700）: result_json に書くべき数と書いた数とエラー（弱い場面・問い・台帳・qError・wError）を残す＝流れの点検 reflection_questions_week が読む
export const GET = withCronLog("conductor-reflection", handleGET, { summarize: reflectionCronSummary });
