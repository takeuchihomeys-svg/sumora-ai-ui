// GET /api/cron/property-search-knowledge  （Vercel Cron・毎週月曜 JST 4:20＝日曜 19:20 UTC）
//   ?dry=1 … 数えるだけ（DB に書かない）
// 物件検索の整理済みの知識（property_search_knowledge）を作り直して整理する（決定論・LLM なし・費用0）:
//   希望の駅・区 → スタッフが実際にお客様へ届けた駅・区（人数・申込に進んだ人）／エリアの言い直し／区のまとめ（相場・電車の最短・届け先）
//   → 統合・退役（消さない）・食い違い（届け先の1番の駅の入れ替わり）・読まれない物の報告
// 2026-10-02 竹内「物件検索のところちゃんと知識積み重なるようになっているのか」「知識溜まってもちゃんと整理するような環境もつくる」（⑯ 手順5）
import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/app/lib/supabase-server";
import { runKnowledgeCycle } from "@/app/lib/property-search-knowledge-server";
import { startCronLog, finishCronLog } from "@/app/lib/cron-logger";

// 2026-12-31 統括役（流れの点検で見つけた同じ型「上限の手前で走る cron」・台帳 #2165 の続き）: 300 → 600。
//   週の推移（成功した回）: 11/16 225.8秒 → 11/23 225.6 → 11/30 226.9 → 12/07 235.7 → 12/14 264.2 → 12/21 275.8 → 12/28 287.5（上限の 96%）。
//   時間の枠は部品の中にも無い（runKnowledgeCycle）＝毎週伸びて 1/4 か 1/11 に 300 秒の壁に当たる見込み
//   月曜の朝の週の仕事（04:20〜05:40）は 12/28 に design-knowledge・kb-eval の2つが止められた。上限は成功した一番長い回の2倍以上・800 以下（試験 cron-time-budget）
export const maxDuration = 600;
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || req.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const dry = req.nextUrl.searchParams.get("dry") === "1";
  const logId = dry ? null : await startCronLog("property-search-knowledge");
  try {
    const r = await runKnowledgeCycle(supabase, { dry });
    await finishCronLog(logId, true, r);
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await finishCronLog(logId, false, undefined, msg);
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
