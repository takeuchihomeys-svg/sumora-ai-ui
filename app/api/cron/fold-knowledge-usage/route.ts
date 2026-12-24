import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/app/lib/supabase-server";
import { withCronLog } from "@/app/lib/cron-log-wrap";
import { foldKnowledgeUsage, FOLD_PLAN } from "@/app/lib/knowledge-usage";

// 2026-12-24 統括役（竹内さんの決め KB b072a32c・owner_questions 5780f8a0「はい」）: ナレッジの使用回数の書き戻しだけの回（毎晩 02:15 JST）。
//   02:30 の毎晩の仕事（/api/cron/update-knowledge）は、ほかの仕事だけで 50秒前後かかり 60秒で切れる晩もある＝書き戻しを長く回す余地が無い。
//   ここで 45秒まで回し（1回 50行・8秒の上限の中）、02:30 の仕事の中の書き戻しは残りの安全網（5秒まで）にする。数は app/lib/knowledge-usage.ts の FOLD_PLAN。
//   止める時は vercel.json の crons からこの1行を外す（02:30 の仕事の中の書き戻しは残る）。
export const maxDuration = 60;

async function handleGET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = req.headers.get("authorization");
  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const t0 = Date.now();
  const f = await foldKnowledgeUsage((fn, args) => supabase.rpc(fn, args), FOLD_PLAN.own);
  const elapsedMs = Date.now() - t0;
  console.log(JSON.stringify({ tag: "fold-knowledge-usage", folded: f.folded, rounds: f.rounds, elapsed_ms: elapsedMs, error: f.error }));
  // 畳んだ数は 02:30 の仕事と同じ名前（update-knowledge:fold-usage）でも残す（朝の確かめが1か所で数えられる）。書けなくても本筋は止めない
  try {
    const at = new Date().toISOString();
    await supabase.from("cron_run_logs").insert({
      cron_name: "update-knowledge:fold-usage", started_at: new Date(t0).toISOString(), finished_at: at, ok: !f.error,
      result_json: { folded: f.folded, rounds: f.rounds, elapsed_ms: elapsedMs, via: "fold-knowledge-usage" },
      ...(f.error ? { error_message: String(f.error).slice(0, 500) } : {}),
    });
  } catch { /* 記録だけ */ }
  return NextResponse.json(
    { ok: !f.error, folded: f.folded, rounds: f.rounds, elapsed_ms: elapsedMs, ...(f.error ? { error: f.error } : {}) },
    { status: f.error ? 500 : 200 },
  );
}

export const GET = withCronLog("fold-knowledge-usage", handleGET);
