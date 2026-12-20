import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/app/lib/supabase-server";
import { startCronLog, finishCronLog } from "@/app/lib/cron-logger";

export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = req.headers.get("authorization");
  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const runLogId = await startCronLog("viewing-status-update");

  try {
    // JST で「今日」の日付文字列を取得（UTC+9）
    const nowJst = new Date(Date.now() + 9 * 3600 * 1000);
    const todayJst = `${nowJst.getUTCFullYear()}-${String(nowJst.getUTCMonth() + 1).padStart(2, "0")}-${String(nowJst.getUTCDate()).padStart(2, "0")}`;

    // viewing_date が今日より前の scheduled レコードを done に更新
    const { data, error } = await supabase
      .from("viewings")
      .update({ status: "done" })
      .eq("status", "scheduled")
      .lt("viewing_date", todayJst)
      .select("id");

    if (error) {
      await finishCronLog(runLogId, false, undefined, error.message);
      return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    }

    const updated = (data ?? []).length;
    // 2026-09-14: 内覧の記録（viewing_history・ブレインが読む）も、日付が過ぎた「予定」を閉じる。
    //   実施したかは分からないので done（ブレインは「対面済み」と扱う）ではなく lapsed（日付経過・実施は未確認）。
    //   旧: 閉じる経路が無く「予定」24件中23件が日付を過ぎたまま残り、ブレインに古い予定が「予定」として渡っていた
    // 2026-12-09 作業員D: lapsed にする前に実施の手がかり（スタッフのお礼・AIX の内覧後の挨拶）を見て done にする
    //   （VIEWING_LAPSE_DONE_CHECK・既定 off・判定は app/lib/viewing-lapse-done.ts）。失敗しても今まで通り lapsed にする
    let doneByClue: Record<string, unknown> | null = null;
    try {
      const ss = await import("@/app/lib/switch-stage");
      const on = ss.runWithSwitchStage(await ss.loadSwitchStageCtx(null), () => ss.stagedOn("VIEWING_LAPSE_DONE_CHECK"));
      if (on) doneByClue = await markDoneByClues(todayJst);
    } catch (e) {
      doneByClue = { ok: false, error: String((e as Error)?.message ?? e).slice(0, 200) };
    }
    const { data: lapsedRows, error: lapsedErr } = await supabase
      .from("viewing_history")
      .update({ status: "lapsed", updated_at: new Date().toISOString() })
      .eq("status", "scheduled")
      .lt("scheduled_date", todayJst)
      .select("id");
    if (lapsedErr) console.warn("[viewing-status-update] viewing_history lapse failed:", lapsedErr.message);
    const result = { updated, lapsed: (lapsedRows ?? []).length, todayJst, ...(doneByClue ? { done_by_clue: doneByClue } : {}) };
    await finishCronLog(runLogId, true, result);
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await finishCronLog(runLogId, false, undefined, msg);
    return NextResponse.json({ ok: false, error: "internal error" }, { status: 500 });
  }
}

/** 日付が過ぎた「予定」のうち、実施の手がかりがある行を done（actual_date=予定日）にする。条件付き（status=scheduled の時だけ書く） */
async function markDoneByClues(todayJst: string): Promise<Record<string, unknown>> {
  const { decideLapsedOrDone } = await import("@/app/lib/viewing-lapse-done");
  const { data: rows, error } = await supabase.from("viewing_history")
    .select("id, conversation_id, scheduled_date, property_name, created_at").eq("status", "scheduled").lt("scheduled_date", todayJst).limit(500);
  if (error) return { ok: false, error: error.message };
  type Cand = { id: string; conversation_id: string; scheduled_date: string; property_name: string | null; created_at: string | null };
  const cands = ((rows ?? []) as Array<Omit<Cand, "conversation_id" | "scheduled_date"> & { conversation_id: string | null; scheduled_date: string | null }>)
    .filter((r): r is Cand => !!r.conversation_id && !!r.scheduled_date);
  if (!cands.length) return { ok: true, candidates: 0, done: 0 };
  const cids = [...new Set(cands.map((r) => r.conversation_id))];
  const minYmd = cands.map((r) => String(r.scheduled_date).slice(0, 10)).sort()[0];
  // 部屋が見られなくなった知らせ（行を作った後〜予定日）も読むので、行を作った時からと予定日の早い方から
  const since = new Date(Math.min(Date.parse(`${minYmd}T00:00:00+09:00`), ...cands.map((r) => Date.parse(r.created_at ?? "")).filter(Number.isFinite))).toISOString();
  const [msgs, aix] = await Promise.all([
    supabase.from("messages").select("conversation_id, text, created_at").eq("sender", "staff").in("conversation_id", cids).gte("created_at", since).limit(5000),
    supabase.from("aix_usage_logs").select("conversation_id, aix_type, app_sub_mode, created_at").eq("aix_type", "greeting_viewing").in("conversation_id", cids).gte("created_at", since).limit(2000),
  ]);
  if (msgs.error) return { ok: false, error: msgs.error.message };
  const decisions = decideLapsedOrDone(cands, msgs.data ?? [], aix.error ? [] : (aix.data ?? []));
  const done = decisions.filter((d) => d.to === "done");
  let written = 0;
  for (const d of done) {
    const { data: up, error: upErr } = await supabase.from("viewing_history")
      .update({ status: "done", actual_date: String(d.scheduled_date).slice(0, 10), updated_at: new Date().toISOString() })
      .eq("id", d.id).eq("status", "scheduled").select("id");
    if (upErr) console.warn("[viewing-status-update] done by clue failed:", upErr.message);
    else written += (up ?? []).length;
  }
  console.log(JSON.stringify({ tag: "viewing:lapse-done", candidates: cands.length, done: written, why: done.map((d) => d.why), aix_error: aix.error?.message ?? null }));
  return { ok: true, candidates: cands.length, done: written };
}
