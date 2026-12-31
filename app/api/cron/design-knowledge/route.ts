// GET /api/cron/design-knowledge  （Vercel Cron・毎週月曜 JST 4:40＝日曜 19:40 UTC）
//   ?dry=1 … 数えるだけ（DB に書かない・DeepSeek も呼ばない）
// 設計知見（system_design_thinking）の整理（2026-10-06 竹内「設計知見の更新や成長はツールを完成させるにあたってかなり重要」・⑯）:
//   ① 重複・② 竹内さんの決定で古くなった行（決定論で言い切れる物だけ）を退役（消さない・理由と上書きした行を残す）
//   ③ この1週間に入った行を含む似ている組を DeepSeek に聞いて要確認の一覧へ（自動では退役しない・個人情報は伏せる）
//   ④ 分野ごとの「今の決まり」（design_rules_digest）を作り直す。手元の memory/rules_digest_*.md は scripts/kb-digest.ts --write で写す
//   2026-10-07（段）同じ場面の P0/P1 の決まり同士の食い違い・確かな同じ（近さ 0.95 以上）の退役・札の正規化・段の見張り（design-knowledge-priority.ts）
import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/app/lib/supabase-server";
import { runDesignKnowledgeCycle } from "@/app/lib/design-knowledge-curation-server";
import { startCronLog, finishCronLog } from "@/app/lib/cron-logger";

const reviewRank = (k: string) => ({ conflict: 0, decision: 1, similar: 2, priority: 3, tags: 4, mojibake: 5 } as Record<string, number>)[k] ?? 9;

// 2026-12-31 統括役（#2161）: 300 → 800。cron_run_logs で 11/30〜12/21 の4回は 157〜261秒、12/28 04:40 の回は終わりの記録が無い
//   （finished・ok が空＝300秒で切れたと見る・私の見立て）。行が毎週増え（12/21 に 3,211 行・DeepSeek 114回）、切れると分野の今の決まりの
//   まとめ（design_rules_digest）が作り直されず、流れの点検 kb_digest_fresh が赤になる。Pro は route に 800 まで書ける（超える時だけ関数ごとの設定）
export const maxDuration = 800;
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || req.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const dry = req.nextUrl.searchParams.get("dry") === "1";
  const logId = dry ? null : await startCronLog("design-knowledge");
  try {
    const r = await runDesignKnowledgeCycle(supabase, { dry, llm: !dry, sinceDays: 8, by: "cron:design-knowledge" });
    const summary = {
      rows: r.rows, current: r.current, retiredDuplicates: r.retiredDuplicates, retiredDecisions: r.retiredDecisions,
      review: r.review.length, missingDecisionRows: r.missingDecisionRows, llm: r.llm, digests: r.digests, embed: r.embed, candidates: r.candidates,
      // 2026-10-07 段と札の整理（確かな同じの退役・札の正規化・段の見張り）
      retiredSame: r.retiredSame, tags: r.tags ? { planned: r.tags.planned, applied: r.tags.applied } : undefined, priority: r.priority,
      // 2026-11-07 竹内さん（P0 の木・統括役の頼み④）: 要確認の上位を毎週閉じる番（担当は統括役）。上書き・食い違い → 似ている → 段 の順に5件
      reviewTop: { owner: "統括役", items: [...r.review].sort((a, b) => reviewRank(a.kind) - reviewRank(b.kind)).slice(0, 5).map((x) => ({ kind: x.kind, ids: x.ids.map((i) => i.slice(0, 8)), note: x.note.slice(0, 200) })) },
    };
    await finishCronLog(logId, true, summary);
    return NextResponse.json({ ok: true, ...summary, plannedDuplicates: r.plannedDuplicates, plannedDecisions: r.plannedDecisions });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await finishCronLog(logId, false, undefined, msg);
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
