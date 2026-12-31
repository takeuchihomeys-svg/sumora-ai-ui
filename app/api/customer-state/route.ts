// app/api/customer-state/route.ts
// GET /api/customer-state?conversation_id=… — お客様の今の段階とお部屋ごとの状況（customer-state.ts）を返す（読むだけ・内部認証）。
//   2026-09-26 竹内「LINE のトークの上に今の状況を把握しているステータスのような物が表示されていたら、ズレがあった際にわかりやすい」
//   画面（段2）がトークの上の1行（headline）と「⚠ずれ」の中身（conflicts）を出すのに使う。
import { NextRequest, NextResponse } from "next/server";
import { requireInternalAuth } from "@/app/lib/api-auth";
import { getCustomerState } from "@/app/lib/customer-state-server";
import { compactCustomerStateForView } from "@/app/lib/customer-state";
import { loadSwitchStageCtx, enterSwitchStage } from "@/app/lib/switch-stage"; // 2026-12-23 作業員W1（統括役の決め A・#1473 の続き・station-map bdeab349c／W2 9f8253d59 と同じ型）

export const maxDuration = 20;

export async function GET(req: NextRequest) {
  const authError = requireInternalAuth(req);
  if (authError) return authError;
  const conversationId = (req.nextUrl.searchParams.get("conversation_id") ?? "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(conversationId)) return NextResponse.json({ ok: false, error: "conversation_id required" }, { status: 400 });
  // 2026-10-13 P1 0593a0aa: 画面の1行はブレインの今の物件を主のお部屋に使う（画面の経路だけ・ブレインの入力には戻さない）。戻す: BRAIN_PROPERTY_DISPLAY=off
  // 2026-12-23 作業員W1（統括役の決め A・#1473 の続き・station-map bdeab349c／W2 9f8253d59 と同じ型）: 今の段階の読み（VIEWING_SAME_DAY_ADD_ON・IMAGE_READ_NOT_FORM・LEDGER_* ほか）が入れ物の外だった（本番ログ 12/23: 各 5〜11回 env だけ）。
  //   会話 id つきで入れ物に入ってから読む（表は暖かい実体では控えから即＝待ちは増えない）
  enterSwitchStage(await loadSwitchStageCtx(conversationId));
  const state = await getCustomerState(conversationId, { brainProperty: true });
  if (!state) return NextResponse.json({ ok: false, error: "not found" }, { status: 404 });
  // ?view=compact … 画面のトークの上の表示用（送っただけの候補は件数だけ・出来事は直近だけ。1会話 最大約30KB → 数KB）
  const body = req.nextUrl.searchParams.get("view") === "compact" ? compactCustomerStateForView(state) : state;
  return NextResponse.json({ ok: true, state: body }, { headers: { "Cache-Control": "no-store" } });
}
