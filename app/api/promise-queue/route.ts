// app/api/promise-queue/route.ts — 会話画面「約束の続き」（次に送る AIX・残り・果たした物）を返す（内部認証・読むだけ・LLM なし）
//   GET ?conversation_id=… → { next: string | null, rest: string[], done: string[] }
//   2026-10-09 竹内さん「読み込んで約束して、約束した事を記録して、それを AIX で送っていけば完全にできる」。決まりは app/lib/promise-queue.ts。戻す: 戻す PROMISE_QUEUE=off
import { NextRequest, NextResponse } from "next/server";
import { requireInternalAuth } from "@/app/lib/api-auth";
import { promiseQueueEnabled } from "@/app/lib/promise-queue";
import { loadSwitchStageCtx, enterSwitchStage } from "@/app/lib/switch-stage"; // 2026-12-23 作業員W1（統括役の決め A・#1473 の続き・station-map bdeab349c／W2 9f8253d59 と同じ型）

export const maxDuration = 20;
const ID_RE = /^[0-9a-f-]{36}$/i;

export async function GET(req: NextRequest) {
  const authError = requireInternalAuth(req);
  if (authError) return authError;
  const conversationId = (req.nextUrl.searchParams.get("conversation_id") ?? "").trim();
  if (!ID_RE.test(conversationId)) return NextResponse.json({ ok: false, error: "conversation_id required" }, { status: 400 });
  if (!promiseQueueEnabled()) return NextResponse.json({ ok: true, next: null, rest: [], done: [] });
  try {
    // 2026-12-23 作業員W1（統括役の決め A・#1473 の続き・station-map bdeab349c／W2 9f8253d59 と同じ型）:
    //   約束の続きの中で読む段（LEDGER_AWAIT_CUSTOMER_PROMISE・LEDGER_ESTIMATE_DECL_WIDE ほか）が入れ物の外だった（本番ログ 12/23: 35・40回 env だけ）。
    //   中身のモジュールの読み込みと並べて会話 id つきの表を読み、入れ物に入ってから読む（待ちは増えない・pct・yuma も効く）
    const [stageCtx, { promiseQueueView }] = await Promise.all([loadSwitchStageCtx(conversationId), import("@/app/lib/promise-queue-server")]);
    enterSwitchStage(stageCtx);
    const v = await promiseQueueView(conversationId);
    return NextResponse.json({ ok: true, next: v.next, rest: v.rest, done: v.done.slice(-4) });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
