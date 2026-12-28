// GET /api/property-search-next — 次の検索を決める所（SEARCH_NEXT_STEP・既定 off・2026-12-27 統括役・竹内さんの決め KB e21c3fdc）
//   拡張（AIX（自動）／AIX（選択））が1人の各手（絞り込み・広げて）の後に聞く。サーバーが次の手を返し、拡張は同じ PC でその手を回すだけ。
//   ?customer_id=<いま回している項目の id（第一希望でも第二希望でもよい）>&cycle=<回のまとまりの id>&mode=auto|select&sites=realpro,itandi[&command_id=][&press=pinpoint|wide]
//   press＝選択の時にスタッフが押したモード（既定 pinpoint）。選択は押したモードの1手だけ（自動で広げない・竹内さん 12/27 KB e31fe3b1）
//   応答: enabled:false（スイッチ off＝今まで通り）／ step（first_narrow・first_widen・second_narrow・second_widen・third_narrow・third_widen・wait・done・hold・2026-12-28 第三希望を足した＝統括役の読み・竹内さんに確かめ中）ほか（search-next-step.ts NextResult）
//   読むだけ（DB に書かない）。認証は検索の点検（/api/search-audits）と同じ（INTERNAL_API_SECRET の Bearer か x-automation-key）
import { NextRequest, NextResponse } from "next/server";
import { completeAuthOk } from "@/app/lib/pickup-complete";
import { nextSearchFor } from "@/app/lib/search-next-step-server";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, x-automation-key",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

export async function GET(req: NextRequest) {
  const ok = completeAuthOk(
    { authorization: req.headers.get("authorization"), automationKey: req.headers.get("x-automation-key") },
    { internalSecret: process.env.INTERNAL_API_SECRET ?? null, automationKey: process.env.AUTOMATION_API_KEY ?? null },
  );
  if (!ok) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401, headers: CORS });
  const sp = req.nextUrl.searchParams;
  const customerId = (sp.get("customer_id") ?? "").trim();
  if (!/^[0-9a-f-]{8,40}$/i.test(customerId)) return NextResponse.json({ ok: false, error: "customer_id が要ります" }, { status: 400, headers: CORS });
  const cycle = (sp.get("cycle") ?? "").trim();
  if (!/^[A-Za-z0-9_.:-]{6,80}$/.test(cycle)) return NextResponse.json({ ok: false, error: "cycle が要ります（自動＝命令の id・選択＝拡張が作る id）" }, { status: 400, headers: CORS });
  const modeRaw = (sp.get("mode") ?? "").trim();
  const mode = modeRaw === "auto" || modeRaw === "select" ? modeRaw : null;
  if (!mode) return NextResponse.json({ ok: false, error: "mode は auto か select" }, { status: 400, headers: CORS });
  const sites = (sp.get("sites") ?? "").split(",").map((s) => s.trim()).filter(Boolean).slice(0, 5);
  const commandRaw = (sp.get("command_id") ?? "").trim();
  const commandId = /^[0-9a-f-]{8,40}$/i.test(commandRaw) ? commandRaw : mode === "auto" && /^[0-9a-f-]{8,40}$/i.test(cycle) ? cycle : null;
  const pressRaw = (sp.get("press") ?? "").trim();
  if (pressRaw && pressRaw !== "pinpoint" && pressRaw !== "wide") return NextResponse.json({ ok: false, error: "press は pinpoint か wide（選択の時に押したモード）" }, { status: 400, headers: CORS });
  const press = pressRaw === "wide" ? "wide" : "pinpoint";
  const r = await nextSearchFor({ customerId, cycle, mode, sites, commandId, press });
  return NextResponse.json(r, { status: r.ok ? 200 : 500, headers: CORS });
}
