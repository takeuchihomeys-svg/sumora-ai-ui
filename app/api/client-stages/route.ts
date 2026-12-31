// app/api/client-stages/route.ts — 画面で読まれる段のスイッチの今の段（会話なし）を返す（内部認証・読むだけ・LLM なし）
//   2026-12-10 作業員L2（統括役 19:11 の道の点検: 初期費用ゼロの札が画面だけ出ていなかった）。名簿と口は app/lib/client-stages.ts。
//   GET → { ok, stages: { NAME: boolean }, levels: { NAME: "all"|"off"|"yuma"|"pct:N" } }。CLIENT_STAGE_MIRROR（段・既定 off）が off の時は両方 {}（画面は今まで通り env だけ）。
//   stages は会話なしの答え（yuma・pct は off＝安全側）。2026-12-11 作業員D（竹内さんの決め 12/11・YUMA の会話だけで画面で確かめる）:
//   levels（段の文字）も返し、会話のある画面の部品は client-stages.clientStagedOnFor(名前, 今の会話 id) でサーバーと同じ stageOn で読む（yuma＝YUMA 等だけ on）。
import { NextRequest, NextResponse } from "next/server";
import { requireInternalAuth } from "@/app/lib/api-auth";
import { loadSwitchStageCtx, runWithSwitchStage, stagedOn, STAGED_SWITCHES } from "@/app/lib/switch-stage";
import { CLIENT_STAGE_SWITCHES, clientStageBuckets, clientStageLevels } from "@/app/lib/client-stages";

export const maxDuration = 10;

export async function GET(req: NextRequest) {
  const authError = requireInternalAuth(req);
  if (authError) return authError;
  try {
    const ctx = await loadSwitchStageCtx(null);
    const out = runWithSwitchStage(ctx, () => {
      if (!stagedOn("CLIENT_STAGE_MIRROR")) return { stages: {} as Record<string, boolean>, levels: {} as Record<string, string>, buckets: {} as Record<string, string> };
      return {
        stages: Object.fromEntries(CLIENT_STAGE_SWITCHES.map((n) => [n, stagedOn(n)])) as Record<string, boolean>,
        levels: clientStageLevels(CLIENT_STAGE_SWITCHES, process.env, ctx.overrides ?? [], (n) => STAGED_SWITCHES.find((s) => s.name === n)?.defaultStage),
        // 2026-12-26 作業員W2（#1640 ③）: 振り分けの名（束で上げた名だけ・名前と違う鍵の物）。画面の clientStagedOnFor がサーバーと同じ会話の組で読む
        buckets: clientStageBuckets(CLIENT_STAGE_SWITCHES, process.env, ctx.overrides ?? []),
      };
    });
    return NextResponse.json({ ok: true, ...out }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ ok: true, stages: {}, levels: {}, buckets: {} }, { headers: { "Cache-Control": "no-store" } });
  }
}
