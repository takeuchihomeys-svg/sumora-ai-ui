// /api/search-audits — 検索の点検（2026-09-25 竹内「ブレインモードで物件自動検索や一括検索した際に、検索がちゃんとされていなかったら原因を見つけられるようにする」）
//   POST  … 拡張（search-audit.js）から。phase=started／finished で1回分を入れる・足す。
//            brain!==true なら何もしない（拡張の歯止めと二重）。finished で決定論の点検 → 怪しい回だけ応答の後（waitUntil）で DeepSeek の見立て。
//   GET   … 画面（AIXツールの「🔍 検索の点検」）。?view=causes|runs|weekly&days=7（runs は &customer_id= で絞れる）
//   PATCH … 原因の状態（未対応 open／直した fixed＋版／無視 ignored）
import { NextRequest, NextResponse } from "next/server";
import { waitUntil } from "@vercel/functions";
import { completeAuthOk } from "@/app/lib/pickup-complete";
import { requireInternalAuth } from "@/app/lib/api-auth";
import {
  validRunId, recordStarted, recordProgress, recordFinished, runDiagnosis, listCauses, listRuns, setCauseStatus, latestWeekly,
} from "@/app/lib/search-audit-server";
import { supabase } from "@/app/lib/supabase-server";
import { buildDailyDigest, digestLines, type DailyAuditRow } from "@/app/lib/search-audit-daily";

export const dynamic = "force-dynamic";
// 見立て（DeepSeek 20秒×最大2回）を応答の後に走らせる
export const maxDuration = 60;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, x-automation-key",
};

const MAX_BODY_CHARS = 64_000;

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

export async function POST(req: NextRequest) {
  const ok = completeAuthOk(
    { authorization: req.headers.get("authorization"), automationKey: req.headers.get("x-automation-key") },
    { internalSecret: process.env.INTERNAL_API_SECRET ?? null, automationKey: process.env.AUTOMATION_API_KEY ?? null },
  );
  if (!ok) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401, headers: CORS });
  const raw = await req.text().catch(() => "");
  if (raw.length > MAX_BODY_CHARS) return NextResponse.json({ ok: false, error: "too large" }, { status: 413, headers: CORS });
  let body: Record<string, unknown>;
  try { body = JSON.parse(raw) as Record<string, unknown>; } catch { return NextResponse.json({ ok: false, error: "bad json" }, { status: 400, headers: CORS }); }
  // ブレインの時だけ（拡張の behavior.searchAudit と同じ線・サーバーでも見る）
  // 2026-11-10 v2.6.19 竹内さん「ここ1ヶ月は実際にスタッフが動かしている。そこ参考にできるかな」:
  //   旧は brain!==true を全部捨てていたため、**案内モード（スタッフが押す）の人の操作が1件も残らなかった**
  //   （90日で filled.human 0件）。人の動きを学ぶ材料が無い状態だった。
  //   直し: brain でなくても **filled.human / filled.ops（by=human）だけ**は記録する（人の動きの学習用）。
  //         その時は点検の判定（原因・見立て・広げての判断）は走らせない＝今までのブレインの回の動きは変えない。
  const humanOnly = body.brain !== true;
  if (humanOnly) {
    const hasHuman = !!(body.filled && typeof body.filled === "object" && (body.filled as Record<string, unknown>).human);
    if (body.phase !== "started" || !hasHuman) return NextResponse.json({ ok: true, skipped: "not_brain" }, { headers: CORS });
  }
  if (!validRunId(body.run_id)) return NextResponse.json({ ok: false, error: "run_id が要ります" }, { status: 400, headers: CORS });

  if (humanOnly) {
    // 人の操作の記録だけを足す（行が無ければ人用の run として作る。status は started のまま＝点検の対象にしない）
    const filled = body.filled as Record<string, unknown>;
    const ins = await supabase.from("search_audits").upsert({
      run_id: String(body.run_id),
      site: typeof body.site === "string" ? body.site : null,
      mode: "human_trace",
      trigger: typeof body.trigger === "string" ? body.trigger : "single",
      property_customer_id: typeof body.property_customer_id === "string" ? body.property_customer_id : null,
      filled,
      ext_version: typeof body.ext_version === "string" ? body.ext_version : null,
    }, { onConflict: "run_id" });
    return NextResponse.json({ ok: !ins.error, human_only: true, error: ins.error?.message }, { headers: CORS });
  }

  if (body.phase === "started") {
    const r = await recordStarted(body);
    // 2026-09-29 見張り: 入れようとした値が届いたら、ブレインの意図と期待を1つの形で残す（応答は待たせない・列が無い間は飛ばす）
    if (r.ok && body.intended && typeof body.intended === "object") {
      const job = import("@/app/lib/screen-watch-server").then(({ writeIntentExpect }) => writeIntentExpect(String(body.run_id))).then((x) => { if (x.error) console.warn("[search-audits] 意図の記録:", x.error); }, () => undefined);
      try { waitUntil(job); } catch { /* ローカル */ }
    }
    // 2026-12-02 作業員D（条件の連携の地図の段3〜5 の届いた印・PROPERTY_CONDITION_TIERS 既定 off）: サーバーの条件の段の要約を intended.condition_tiers に並べる（応答は待たせない）
    if (r.ok && (typeof body.property_customer_id === "string" || typeof body.property_customer_id === "number")) {
      // 2026-12-03 作業員D: 段階の入れ物に入る（PROPERTY_CONDITION_TIERS の all／yuma を届ける・API_SWITCH_STAGE_ENTRY 既定 off）
      {
        const { switchStageCtxForCustomer } = await import("@/app/lib/condition-tiers-server");
        const ctx = await switchStageCtxForCustomer(supabase as never, String(body.property_customer_id));
        if (ctx) (await import("@/app/lib/switch-stage")).enterSwitchStage(ctx);
      }
      const tj = import("@/app/lib/condition-tiers-server").then(({ recordTiersOnAudit }) => recordTiersOnAudit(supabase as never, String(body.run_id), String(body.property_customer_id))).then((x) => { if (x.error) console.warn("[search-audits] 条件の段の印:", x.error); }, () => undefined);
      try { waitUntil(tj); } catch { /* ローカル */ }
    }
    return NextResponse.json(r, { status: r.ok ? 200 : 500, headers: CORS });
  }
  if (body.phase === "progress") {
    const r = await recordProgress(body);
    return NextResponse.json(r, { status: r.ok ? 200 : 500, headers: CORS });
  }
  if (body.phase === "finished") {
    const r = await recordFinished(body);
    if (r.ok && r.needsAi) {
      const runId = body.run_id;
      const job = runDiagnosis(runId).then((d) => { if (d.error) console.warn("[search-audits] 見立て:", d.status, d.error); }, (e) => console.warn("[search-audits] 見立ての例外:", e));
      try { waitUntil(job); } catch { /* Vercel 以外（ローカル）: 待たずに走らせる */ }
    }
    // 2026-09-27 竹内「まずピンポイント検索して、なければ広げて検索する形」: ピンポイントの回で送れる物件が0件だった時は物件が届かない（まとめが来ない）
    //   → ここで決める（送れる物件があった回はまとめの時に決める・decideWiden が rows_coming で待つ）。応答は待たせない
    let chainStarted = false;
    if (r.ok && body.is_wide === false && body.mode !== "brain_staff" && (typeof body.property_customer_id === "string" || typeof body.property_customer_id === "number")
        && (body.site === "realpro" || body.site === "realnetpro" || body.site === "itandi")) {
      chainStarted = true;
      const pcid = String(body.property_customer_id);
      const site = String(body.site);
      // 2026-09-29 見張り（C3）を先に: 条件が入り切っていない・0件の疑いの回は自動の広げてを止める印（watch.block_widen）を書いてから決める
      const chain = (r.counted ? watchDone(String(body.run_id)) : Promise.resolve())
        .then(() => import("@/app/lib/search-widen-chain-server"))
        .then(({ maybeChainWiden }) => maybeChainWiden({ propertyCustomerId: pcid, site, trigger: "audit" }))
        .then(() => undefined, (e) => console.warn("[search-audits] 広げての判断に失敗:", e));
      try { waitUntil(chain); } catch { /* ローカル */ }
    }
    // 見張り（C3 回の終わり）: 広げての判断に回らなかった回もここで1回（広げての判断に回った回は上で先に済ませた）
    if (r.ok && r.counted && !chainStarted) {
      try { waitUntil(watchDone(String(body.run_id))); } catch { /* ローカル */ }
    }
    return NextResponse.json(r, { status: r.ok ? 200 : 500, headers: CORS });
  }
  return NextResponse.json({ ok: false, error: "phase は started / progress / finished" }, { status: 400, headers: CORS });
}

/** 見張りの C3（回の終わり）。決定論の印を書き、LLM の段は後ろで待つ。失敗しても投げない */
async function watchDone(runId: string): Promise<void> {
  try {
    const { runCheckpoint } = await import("@/app/lib/screen-watch-server");
    const { followUp } = await runCheckpoint({ checkpoint: "done", runId });
    await followUp;
  } catch (e) { console.warn("[search-audits] 見張り（回の終わり）に失敗:", e instanceof Error ? e.message : String(e)); }
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const view = sp.get("view") ?? "causes";
  const days = Math.min(Math.max(Number(sp.get("days") ?? 7) || 7, 1), 90);
  if (view === "runs") {
    const cid = sp.get("customer_id");
    const r = await listRuns(days, { customerId: cid && /^[A-Za-z0-9-]{1,64}$/.test(cid) ? cid : null, limit: Number(sp.get("limit") ?? 200) || 200 });
    return NextResponse.json({ ok: !r.error, ...r }, { status: r.error ? 500 : 200, headers: CORS });
  }
  if (view === "daily") {
    // 2026-09-30 今日のまとめ（その場で数える・LLM なし）。?date=2026-09-30 でその日の分
    const dp = sp.get("date");
    const jstDate = dp && /^\d{4}-\d{2}-\d{2}$/.test(dp) ? dp : new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
    const from = new Date(`${jstDate}T00:00:00+09:00`).toISOString();
    const to = new Date(Date.parse(from) + 86400_000).toISOString();
    const rows: DailyAuditRow[] = [];
    for (let i = 0; i < 10_000; i += 1000) {
      const r = await supabase.from("search_audits")
        .select("created_at, finished_at, site, area_mode, trigger, status, error, error_kind, checks, ext_version")
        .gte("created_at", from).lt("created_at", to).order("created_at").range(i, i + 999);
      if (r.error) return NextResponse.json({ ok: false, error: r.error.message }, { status: 500, headers: CORS });
      rows.push(...((r.data ?? []) as DailyAuditRow[]));
      if (!r.data || r.data.length < 1000) break;
    }
    const digest = buildDailyDigest(rows);
    return NextResponse.json({ ok: true, date: jstDate, alerts: digest.alerts, lines: digestLines(digest), digest }, { headers: CORS });
  }
  if (view === "weekly") {
    const w = await latestWeekly();
    return NextResponse.json({ ok: !w.error, ...w }, { status: w.error ? 500 : 200, headers: CORS });
  }
  const c = await listCauses(days);
  return NextResponse.json({ ok: !c.error, days, ...c }, { status: c.error ? 500 : 200, headers: CORS });
}

export async function PATCH(req: NextRequest) {
  // 2026-09-25 反証: 書き込み（原因の状態）は画面の内部認証だけ（CORS * のままだと誰でも「直した・無視」に変えられた）
  const authError = requireInternalAuth(req);
  if (authError) return authError;
  const body = await req.json().catch(() => ({})) as { cause_key?: unknown; status?: unknown; fixed_in_version?: unknown; note?: unknown };
  const key = typeof body.cause_key === "string" ? body.cause_key.slice(0, 200) : "";
  const status = body.status === "open" || body.status === "fixed" || body.status === "ignored" ? body.status : null;
  if (!key || !status) return NextResponse.json({ ok: false, error: "cause_key と status（open/fixed/ignored）が要ります" }, { status: 400, headers: CORS });
  const ver = typeof body.fixed_in_version === "string" && /^\d+\.\d+\.\d+$/.test(body.fixed_in_version.trim()) ? body.fixed_in_version.trim() : null;
  const r = await setCauseStatus(key, status, ver, typeof body.note === "string" ? body.note : null);
  return NextResponse.json(r, { status: r.ok ? 200 : 400, headers: CORS });
}
