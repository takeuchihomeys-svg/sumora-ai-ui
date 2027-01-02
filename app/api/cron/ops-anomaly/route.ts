// app/api/cron/ops-anomaly/route.ts — 本番の異常の知らせ（5分ごと・SQL の件数だけ・LLM は呼ばない）＋版の記録（スイッチの組の指紋）
//   ・版の記録: いつも（OPS_ANOMALY_WATCH が off でも）このデプロイの環境のスイッチの組を brain_switch_versions に upsert（1行・5分に1回）
//     → brain_decision_logs.digest.ver（8字）から、その判断がどのスイッチの組で出たかを引ける（app/lib/switch-fingerprint.ts）
//   ・異常の知らせ: OPS_ANOMALY_WATCH=on の時だけ数えて書く（既定 off）。=dry は数えて決めて Vercel のログに1行出すだけ（最初の確かめ・vercel crons run は query を渡せない）。?dry=1 も同じ（off でも動く）
//   判断は app/lib/ops-anomaly.ts・数えと書き込みは app/lib/ops-anomaly-server.ts
import { NextRequest, NextResponse } from "next/server";
import { opsAnomalyWatchMode, opsAnomalyBalanceLive, lineSilenceMode } from "@/app/lib/ops-anomaly";
import { opsAdminClient, runOpsAnomalyWatch } from "@/app/lib/ops-anomaly-server";
import { switchFingerprint } from "@/app/lib/switch-fingerprint";
import { brainVersionOf } from "@/app/lib/brain-decision-ledger";
import { withCronLog } from "@/app/lib/cron-log-wrap";
import { localStallMode, localStallDue } from "@/app/lib/local-stall";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

async function handleGET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || req.headers.get("authorization") !== `Bearer ${cronSecret}`) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  const mode = opsAnomalyWatchMode();
  // ?dry=1 か OPS_ANOMALY_WATCH=dry は数えて決めるだけ（ops_anomalies に書かない・結果は Vercel のログに1行）
  const dry = req.nextUrl.searchParams.get("dry") === "1" || mode === "dry";
  const db = opsAdminClient();
  if (!db) return NextResponse.json({ ok: false, error: "SUPABASE_SERVICE_ROLE_KEY が無い（ops_anomalies・brain_switch_versions はサーバーの鍵だけで書ける）" }, { status: 500 });
  // 版の記録（失敗しても異常の見張りは止めない）
  const fp = switchFingerprint(process.env);
  let ver: string | null = null;
  if (req.nextUrl.searchParams.get("dry") !== "1") {
    const { error } = await db.from("brain_switch_versions").upsert({ hash: fp.h, switches: fp.text, n: fp.n, commit_sha: brainVersionOf(process.env), last_seen_at: new Date().toISOString() }, { onConflict: "hash" });
    ver = error ? `書けない: ${error.message.slice(0, 80)}` : fp.h;
  }
  // 2026-11-27 作業員L（統括役の決め）: 毎時1回、月の使用額の控えを1行書く（冷えた関数が月の行を全部読まないように・失敗しても見張りは止めない）
  let budgetSnap: string | null = null;
  if (req.nextUrl.searchParams.get("dry") !== "1") {
    try {
      const b = await import("@/app/lib/llm-budget-route-server");
      if (b.budgetSnapshotDue(Date.now())) { const r = await b.writeBudgetSnapshot(db as never); budgetSnap = r.written ? "ok" : r.why; }
    } catch (e) { budgetSnap = `書けない: ${(e instanceof Error ? e.message : String(e)).slice(0, 80)}`; }
  }
  // 2026-12-24 作業員W1（台帳 #1630・竹内さんの決め 22c3d6c9）: 外からの見張り＝手元の仕事の記録（朝晩の台本・夜の試験）が止まったら竹内さんの LINE に1通だけ。
  //   毎時1回（?local_stall=1 で今すぐ）・LOCAL_STALL_WATCH（既定 dry＝ログに1行だけ）・OPS_ANOMALY_WATCH とは別に動く・失敗しても異常の見張りは止めない（app/lib/local-stall.ts）
  let localStall: unknown = null;
  const lsMode = localStallMode();
  if (lsMode !== "off" && (localStallDue(Date.now()) || req.nextUrl.searchParams.get("local_stall") === "1")) {
    try {
      const ls = await import("@/app/lib/local-stall-server");
      const r = await ls.runLocalStallWatch(db, { mode: req.nextUrl.searchParams.get("dry") === "1" ? "dry" : lsMode });
      localStall = { mode: r.mode, stalled: r.verdict.stalled, why: r.verdict.why, action: r.plan?.action ?? null, sent: r.sent, sendWhy: r.sendWhy };
    } catch (e) { localStall = `見られない: ${(e instanceof Error ? e.message : String(e)).slice(0, 80)}`; }
  }
  if (mode === "off" && req.nextUrl.searchParams.get("dry") !== "1") return NextResponse.json({ ok: true, ver, budgetSnap, localStall, skipped: "OPS_ANOMALY_WATCH が on でない" });
  try {
    // 2026-11-05: 残高切れ（402）だけは dry の間も表と竹内さん個人の LINE（YUMA）に出す（?dry=1 の手の確かめでは出さない）
    // 2027-01-02: お客様の LINE の途切れも dry の間に表へ残す（?dry=1 の手の確かめでは残さない・LINE に送るのは OPS_ANOMALY_LINE_SILENCE=on の時だけ）
    const liveNow = mode === "dry" && req.nextUrl.searchParams.get("dry") !== "1";
    const r = await runOpsAnomalyWatch(db, { dry, balanceLive: liveNow && opsAnomalyBalanceLive(), silenceLive: liveNow && lineSilenceMode() !== "off" });
    console.log(JSON.stringify({ tag: "ops-anomaly", mode, dry, ver: ver ?? fp.h, stats: r.stats, anomalies: r.anomalies.map((a) => ({ kind: a.kind, severity: a.severity, why: a.why })), inserted: r.inserted, updated: r.updated, resolved: r.resolved }));
    return NextResponse.json({ ok: true, dry, ver: ver ?? fp.h, localStall, ...r });
  } catch (e) {
    return NextResponse.json({ ok: false, ver, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

// 2026-11-21 作業員N: cron_run_logs に記録を残す（記録だけ・動きは変えない・止める CRON_LOG_WRAP=off）
export const GET = withCronLog("ops-anomaly", handleGET, { hourly: true }); // 高頻度＝失敗の時と毎時0分の回だけ書く
