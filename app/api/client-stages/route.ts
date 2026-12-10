// app/api/client-stages/route.ts — 画面で読まれる段のスイッチの今の段（会話なし）を返す（内部認証・読むだけ・LLM なし）
//   2026-12-10 作業員L2（統括役 19:11 の道の点検: 初期費用ゼロの札が画面だけ出ていなかった）。名簿と口は app/lib/client-stages.ts。
//   GET → { ok, stages: { NAME: boolean } }。CLIENT_STAGE_MIRROR（段・既定 off）が off の時は stages={}（画面は今まで通り env だけ）。
//   会話が無いので効くのは表の all と off だけ（yuma・pct は off＝安全側）。
import { NextRequest, NextResponse } from "next/server";
import { requireInternalAuth } from "@/app/lib/api-auth";
import { loadSwitchStageCtx, runWithSwitchStage, stagedOn } from "@/app/lib/switch-stage";
import { CLIENT_STAGE_SWITCHES } from "@/app/lib/client-stages";

export const maxDuration = 10;

export async function GET(req: NextRequest) {
  const authError = requireInternalAuth(req);
  if (authError) return authError;
  try {
    const ctx = await loadSwitchStageCtx(null);
    const stages = runWithSwitchStage(ctx, () => {
      if (!stagedOn("CLIENT_STAGE_MIRROR")) return {} as Record<string, boolean>;
      return Object.fromEntries(CLIENT_STAGE_SWITCHES.map((n) => [n, stagedOn(n)])) as Record<string, boolean>;
    });
    return NextResponse.json({ ok: true, stages }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ ok: true, stages: {} }, { headers: { "Cache-Control": "no-store" } });
  }
}
