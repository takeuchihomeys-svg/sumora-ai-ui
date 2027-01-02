// GET /api/cron/second-takeuchi-data（Vercel Cron・毎日 JST 5:20＝"20 20 * * *"）
//   2026-12-24 作業員W1（統括役の決め 12/24「取り込みの cron は新しく足さない（vercel.json は 99本のまま）・今ある route を毎日にして中で2つに分ける」・台帳 #1613／#1624）:
//     毎日: 第2の竹内の取り込み（①記録 takeuchi_records・③問いの予想 takeuchi_predictions・LLM なし・費用 0・app/lib/second-takeuchi-import-server.ts）。
//       窓は3日（毎日回すので重なる＝origin_ref で重ねない）。問いの予想は14日（統括役の採点 owner_verdict は答えの後から付く）
//     月曜（JST）だけ: 手本と型の作り直し（runSecondTakeuchiData・365日・前からの週の仕事）。
//     2つは別の try（片方が落ちてももう片方は走る）。月曜は取り込みを先に小さく（45秒まで）回し、作り直しは残りの時間（最大200秒・280秒で止める）。
//       12/20 までの作り直しは毎回 201秒（200秒の区切りで止まって next を返す）＝取り込み＋作り直しで 300秒（maxDuration）の手前に収める
//     結果は cron_run_logs.result_json の import・predict・weekly の欄に数だけ（文は残さない・withCronLog の summarize）
//   2026-12-24 夜 W1（#1635・統括役 12/24 20時「11種類すべて・元の数と takeuchi_records の数・2日続けば赤・書き手の分からない送信は別に数える」）:
//     取り込みの後に、閉じた窓（8日前〜1日前）で種類ごとの「元の数＝入った数」を数える（書かない・60秒まで・月曜は作り直しに時間を回すので数えない）。
//     書き手の分からない送信（30日）も数える。result_json.coverage に数と8字の id だけ。cron の成否には入れない（数えは確かめ＝落ちても取り込みは成功のまま）。
//     流れの点検 second_takeuchi_coverage が新しい2回を見る（app/lib/second-takeuchi-coverage.ts の st2CoverageVerdict）
//   元: 竹内さん本人の AIX の2通目（手本）と場面ごとの型の要約を作り直して表に置く（second_takeuchi_examples・second_takeuchi_forms）。
//   2026-10-29 作業員5（竹内さん KB 585ec774「今までの竹内が送っているのを参考に」）。会話由来の文は倉庫に置かず DB に（RLS・サーバーの鍵だけ）。
//   ?dry=1 … 数だけ返す（書かない）。&days=365（作り直しの集める期間）・&importDays=3（取り込みの窓・1〜14）・&only=import|weekly（片方だけ）・&weekly=1（月曜でなくても作り直す）
//   2026-12-26 作業員W1（#1763 (d)・統括役「#1635 の見張りで、種の数＝表に入った数を work の分も数える」）:
//     同じ数えの中で②考えの種（コードの seedThoughts＝お客様の番・workThoughts＝仕事の進め方）＝表 takeuchi_thoughts も数える（id と数だけ・考えの文は読まない）。
//     抜けは coverage.missing の「考え」「考え:work」＝同じ流れの点検が2回続けば赤。読めなかった回は coverage.thoughtsError（記録の数え切れたかには入れない）
import { NextRequest, NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { runSecondTakeuchiData } from "@/app/lib/second-takeuchi-data-server";
import { importSecondTakeuchi, importQuestionPredictions, secondTakeuchiImportOn, secondTakeuchiPredictOn, st2UnknownWriter, fullIdsOf, recordIdsByOrigin, st2ThoughtTableState, type St2ImportReport, type St2PredictReport } from "@/app/lib/second-takeuchi-import-server";
import { st2CoverageRunOf, st2ThoughtCoverageOf, type St2ThoughtCoverage } from "@/app/lib/second-takeuchi-coverage";
import { seedThoughts, workThoughts, thoughtRows } from "../../../../scripts/lib/second-takeuchi-thoughts";
import { decideBatchRunFromEnv } from "@/app/lib/batch-daytime-guard";
import { withCronLog } from "@/app/lib/cron-log-wrap";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

const DAY = 86_400_000;
/** JST の曜日（0＝日・1＝月）。route の外に出さない（Next の route は GET と設定の名前しか書き出せない） */
const jstWeekday = (ms: number) => new Date(ms + 9 * 3_600_000).getUTCDay();
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

/** 取り込みの数（result_json に残す・文は入れない） */
function importSummary(r: St2ImportReport) {
  return {
    ok: r.ok, dry: r.dry, written: r.written, already: r.already, retiredMarked: r.retiredMarked, built: r.built,
    skipped: Object.values(r.skipped).reduce((a, b) => a + b, 0), merges: r.merges, timeBudgetHit: r.timeBudgetHit, ms: r.ms, errors: r.errors.slice(0, 3),
    identityGaps: Object.fromEntries(Object.entries(r.identity ?? {}).filter(([, v]) => v.gap !== 0).map(([k, v]) => [k, v.gap])),
  };
}
function predictSummary(r: St2PredictReport) {
  // 2027-01-02 作業員W1（#2235・統括役の頼み 3）: 考えの根拠の決めの読み替え（切れた＝後継ぎの無い退役だけが直す物）を記録に残す
  const kbHeir = r.kbHeir ? { refs: r.kbHeir.refs, retired: r.kbHeir.retired, inherited: r.kbHeir.inherited, broken: r.kbHeir.broken.slice(0, 6) } : r.kbHeirError ? { error: r.kbHeirError.slice(0, 160) } : null;
  return { ok: r.ok, dry: r.dry, questions: r.questions, built: r.built, written: r.written, keptHumanVerdict: r.keptHumanVerdict, verdicts: r.verdicts, knownThoughts: r.knownThoughts, errors: r.errors.slice(0, 3), kbHeir };
}

/** #1763 (d): ②考えの種＝表（根拠の記録の引き直しは取り込みの台本 scripts/second-takeuchi-import.ts --thoughts と同じ thoughtRows）。書かない */
async function thoughtCoverageNow(sb: SupabaseClient): Promise<St2ThoughtCoverage> {
  const customer = seedThoughts(), work = workThoughts();
  const seeds = [...customer, ...work];
  const kb8 = [...new Set(seeds.flatMap((s) => s.kb8))], q8 = [...new Set(seeds.flatMap((s) => s.q8))];
  const [kbFull, qFull] = await Promise.all([fullIdsOf(sb, "system_design_thinking", kb8), fullIdsOf(sb, "owner_questions", q8)]);
  const recId = await recordIdsByOrigin(sb, [...[...kbFull.values()].map((u) => `kb:${u}`), ...[...qFull.values()].map((u) => `oq:${u}`)]);
  const { noEvidence, badId } = thoughtRows(seeds, { kbFull, qFull, recId });
  const table = await st2ThoughtTableState(sb);
  return st2ThoughtCoverageOf({ customer: customer.map((s) => s.id), work: work.map((s) => s.id), noEvidence, badId, table });
}

async function handleGET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || req.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const sp = req.nextUrl.searchParams;
  // 2026-11-03 作業員6: 押した AIX の前後の窓だけを読む・200秒で止めて next を返す（続きは ?before=<next>）。
  //   営業時間（JST 9〜22時）は ?force=1 が無いと動かさない（11/03 10:31〜10:45 の DB の混雑）
  // 2026-11-03 昼の守り（batch-daytime-guard.ts）: 昼は本番の調子が良い時だけ・量を半分・間を2倍。BATCH_DAYTIME_GUARD=strict で今まで通り（昼は ?force=1 だけ）
  const guard = await decideBatchRunFromEnv(sp.get("force") === "1");
  if (!guard.run) return NextResponse.json({ ok: true, skipped: guard.reason, daytime: guard.daytime });
  const t0 = Date.now();
  const dry = sp.get("dry") === "1";
  const only = sp.get("only");
  const monday = jstWeekday(t0) === 1;
  const runWeekly = only !== "import" && (monday || sp.get("weekly") === "1" || only === "weekly");
  const runImport = only !== "weekly";
  const out: Record<string, unknown> = { ok: true, monday };

  // ① 毎日: 第2の竹内の取り込み（月曜は作り直しの前に小さく）
  if (runImport) {
    try {
      const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
      if (!url || !key) throw new Error("SUPABASE_SERVICE_ROLE_KEY が無い");
      const sb = createClient(url, key, { auth: { persistSession: false } });
      const importDays = Math.min(14, Math.max(1, Number(sp.get("importDays") ?? "3") || 3));
      if (secondTakeuchiImportOn()) {
        const r = await importSecondTakeuchi(sb, { sinceIso: new Date(t0 - importDays * DAY).toISOString(), write: !dry, budgetMs: runWeekly ? 45_000 : 120_000 });
        out.import = importSummary(r);
        // #1635: 閉じた窓（8日前〜1日前）の種類ごとの「元の数＝入った数」（書かない・月曜は数えない）
        if (!runWeekly) {
          try {
            const from = new Date(t0 - 8 * DAY).toISOString(), to = new Date(t0 - DAY).toISOString();
            const c = await importSecondTakeuchi(sb, { sinceIso: from, untilIso: to, write: false, coverage: true, budgetMs: 60_000 });
            const uw = await st2UnknownWriter(sb, t0).catch(() => null);
            let thoughts: St2ThoughtCoverage | null = null, thoughtsError: string | null = null;
            try { thoughts = await thoughtCoverageNow(sb); } catch (e) { thoughtsError = errText(e); }
            out.coverage = st2CoverageRunOf({ from, to, coverage: c.coverage, identity: c.identity, timeBudgetHit: c.timeBudgetHit, errors: c.errors, unknownWriter: uw, ms: c.ms, skipped: c.skipped, thoughts, thoughtsError });
          } catch (e) {
            out.coverage = { ok: false, error: errText(e) };
          }
        } else out.coverage = { skipped: "weekly" };
      } else out.import = { skipped: "SECOND_TAKEUCHI_IMPORT=off" };
      if (secondTakeuchiPredictOn()) {
        const p = await importQuestionPredictions(sb, { sinceIso: new Date(t0 - 14 * DAY).toISOString(), write: !dry });
        out.predict = predictSummary(p);
      } else out.predict = { skipped: "SECOND_TAKEUCHI_PREDICT=off" };
    } catch (e) {
      out.import = { ok: false, error: errText(e) };
    }
  } else out.import = { skipped: "only=weekly" };

  // ② 月曜だけ: 手本と型の作り直し（残りの時間で・280秒で止める）
  if (runWeekly) {
    try {
      const days = Number(sp.get("days") ?? "365");
      const before = sp.get("before");
      const left = 280_000 - (Date.now() - t0);
      const budgetMs = Math.round(Math.min(200_000 * guard.scale, left));
      if (budgetMs < 30_000) out.weekly = { ok: true, skipped: "time", leftMs: left };
      else {
        out.weekly = await runSecondTakeuchiData({
          dry, sinceDays: Number.isFinite(days) && days > 0 ? days : 365,
          beforeIso: before && Number.isFinite(Date.parse(before)) ? new Date(before).toISOString() : null, budgetMs, pauseMs: Math.round(80 * guard.pauseScale),
        });
      }
    } catch (e) {
      out.weekly = { ok: false, error: errText(e) };
    }
  } else out.weekly = { skipped: only === "import" ? "only=import" : "not_monday" };

  const parts = [out.import, out.predict, out.weekly] as Array<{ ok?: boolean } | undefined>;
  out.ok = parts.every((x) => !x || x.ok !== false);
  out.ms = Date.now() - t0;
  return NextResponse.json(out, { status: out.ok ? 200 : 500 });
}

/** result_json に残す欄（数だけ。weekly の stats は数の表・next は時刻） */
function secondTakeuchiCronSummary(body: unknown): Record<string, unknown> | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  return { monday: b.monday ?? null, import: b.import ?? null, coverage: b.coverage ?? null, predict: b.predict ?? null, weekly: b.weekly ?? null, ms: b.ms ?? null };
}

// 2026-11-21 作業員N: cron_run_logs に記録を残す（記録だけ・動きは変えない・止める CRON_LOG_WRAP=off）
export const GET = withCronLog("second-takeuchi-data", handleGET, { summarize: secondTakeuchiCronSummary });
