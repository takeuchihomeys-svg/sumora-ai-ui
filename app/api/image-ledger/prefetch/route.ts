// app/api/image-ledger/prefetch/route.ts — AIX の画面で画像を選んだ時に、その画像の読み（台帳）を前倒しで始める（応答は待たせない）
//
// 2026-12-03 作業員A（統括役 OK・AIX_IMAGE_LEDGER_PREFETCH 既定 off）:
//   物件の AIX（物件ピックアップした・物件オススメ）の画像だけ読む。自分の storage の画像だけ（外の URL は読まない）。
//   申込中・線より前は readLedger の中で読まない（今の守りのまま）。同じ画像は台帳で1回だけ（押下・送った後の読みは台帳を使う）。
//   off の時は何もしない（画面も off の時は呼ばない）。
// 2026-12-03 作業員A（統括役「YUMA で確かめる段取り」）: 段階のスイッチ（rollout_overrides の yuma／all）を会話ごとに読めるよう、入口で番ごとの入れ物に入る
//   （入らないと env だけの答え＝yuma にしても YUMA で効かない）。GET は「この会話で先読みが on か」だけを返す
//   （画面は on の会話だけ先にアップロードする＝off の会話で Storage に先のアップロードを溜めない）。
import { NextRequest, NextResponse, after } from "next/server";
import { imageLedgerPrefetchOn, PREFETCH_ACTIONS, isOwnImageUrl, markPrefetchStarted, saveLedgerRow } from "@/app/lib/image-ledger-store";

async function enterStage(conversationId: string): Promise<void> {
  if (!conversationId) return;
  try { const ss = await import("@/app/lib/switch-stage"); if (ss.STAGED_SWITCHES.length) ss.enterSwitchStage(await ss.loadSwitchStageCtx(conversationId)); } catch { /* 入れ物なし＝env だけ */ }
}

export async function GET(req: NextRequest) {
  const conversationId = req.nextUrl.searchParams.get("conversationId") ?? "";
  await enterStage(conversationId);
  return NextResponse.json({ on: !!conversationId && imageLedgerPrefetchOn() });
}

export async function POST(req: NextRequest) {
  let body: { url?: unknown; conversationId?: unknown; action?: unknown; pickedAt?: unknown } = {};
  try { body = await req.json(); } catch { return NextResponse.json({ ok: false, error: "bad json" }, { status: 400 }); }
  const url = typeof body.url === "string" ? body.url : "";
  const conversationId = typeof body.conversationId === "string" ? body.conversationId : "";
  await enterStage(conversationId);
  if (!imageLedgerPrefetchOn()) return NextResponse.json({ ok: true, skipped: "off" });
  const action = typeof body.action === "string" ? body.action : "";
  const pickedAt = typeof body.pickedAt === "string" && Number.isFinite(Date.parse(body.pickedAt)) ? body.pickedAt : null;
  if (!url || !conversationId) return NextResponse.json({ ok: false, error: "url と conversationId が要る" }, { status: 400 });
  if (!PREFETCH_ACTIONS.has(action)) return NextResponse.json({ ok: true, skipped: "action" });
  if (!isOwnImageUrl(url)) return NextResponse.json({ ok: true, skipped: "foreign_url" });
  after(async () => {
    const t0 = Date.now();
    try {
      await markPrefetchStarted(url, conversationId, pickedAt);
      const m = await import("@/app/lib/image-read-ledger");
      const l = await m.loadOrReadLedger(url, { conversationId, timeoutMs: 40_000 });
      if (l) await saveLedgerRow(l, conversationId);
      console.log(JSON.stringify({ tag: "image-ledger:prefetch", conversationId, action, ok: !!l, items: l?.items.length ?? 0, ms: Date.now() - t0 }));
    } catch (e) {
      console.warn(JSON.stringify({ tag: "image-ledger:prefetch-failed", conversationId, error: e instanceof Error ? e.message.slice(0, 160) : String(e) }));
    }
  });
  return NextResponse.json({ ok: true, started: true }, { status: 202 });
}
