// app/lib/local-stall-server.ts — 外からの見張りの読みと記録（台帳 #1630・判断は app/lib/local-stall.ts の純関数・ここは読んで書いて送るだけ）
//   読む: quality_daily の source が scripts/ の最新の1行（day の索引で60日に絞る）・exam_runs の最新の1行（created_at の索引）
//   書く（LOCAL_STALL_WATCH=on の時だけ）: ops_anomalies の kind=local_stall の行。足す→送る→送れた印（notified に line）の順
//   （足せない時は送らない＝重ねて送らない。送れなかった時は印が付かず、次の回に送り直す）
import type { SupabaseClient } from "@supabase/supabase-js";
import { anomalyDestinations, anomalyLineConversation, anomalyLineTargetFrom } from "./ops-anomaly";
import {
  evaluateLocalStall, planLocalStall, localStallLineText, localStallSignals, LOCAL_STALL_KIND, LOCAL_STALL_LABEL,
  type LocalSignalRead, type LocalStallMode, type LocalStallPlan, type LocalStallVerdict,
} from "./local-stall";

type Env = Record<string, string | undefined>;
const DAY_MS = 86_400_000;

/** 最後の記録の時刻（読めない時は readOk=false） */
export async function readLocalSignals(db: SupabaseClient, nowMs = Date.now()): Promise<LocalSignalRead[]> {
  const since = new Date(nowMs + 9 * 3_600_000 - 60 * DAY_MS).toISOString().slice(0, 10);
  const [qd, ex] = await Promise.all([
    db.from("quality_daily").select("created_at").gte("day", since).like("source", "scripts/%").order("created_at", { ascending: false }).limit(1),
    db.from("exam_runs").select("created_at").order("created_at", { ascending: false }).limit(1),
  ]);
  const first = (r: { data: unknown; error: unknown }) => ((r.data as Array<{ created_at?: string | null }> | null)?.[0]?.created_at ?? null);
  return [
    { key: "scripts", lastAt: qd.error ? null : first(qd), readOk: !qd.error },
    { key: "exam", lastAt: ex.error ? null : first(ex), readOk: !ex.error },
  ];
}

async function pushOwnerLine(db: SupabaseClient, text: string, env: Env): Promise<{ sent: boolean; why: string }> {
  if (!anomalyDestinations(env).includes("line")) return { sent: false, why: "OPS_ANOMALY_DESTINATIONS に line が無い" };
  const conv = anomalyLineConversation(env);
  if (!conv) return { sent: false, why: "OPS_ANOMALY_LINE_CONVERSATION が off か形が違う" };
  const row = (await db.from("conversations").select("line_user_id, account").eq("id", conv).maybeSingle()).data as { line_user_id?: string | null; account?: string | null } | null;
  const target = anomalyLineTargetFrom(row, env);
  if (!target) return { sent: false, why: "宛先の会話の LINE の id か、そのアカウントの鍵が無い" };
  try {
    const res = await fetch("https://api.line.me/v2/bot/message/push", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${target.token}` },
      body: JSON.stringify({ to: target.to, messages: [{ type: "text", text }] }),
      signal: AbortSignal.timeout(10_000),
    });
    return res.ok ? { sent: true, why: "ok" } : { sent: false, why: `LINE ${res.status}` };
  } catch (e) {
    return { sent: false, why: `LINE に届かない: ${(e instanceof Error ? e.message : String(e)).slice(0, 80)}` };
  }
}

export type LocalStallRun = { mode: LocalStallMode; verdict: LocalStallVerdict; plan: LocalStallPlan | null; sent: boolean; sendWhy: string | null };

/** 読んで・決めて・（on の時だけ）書いて送る。dry はログに1行だけ */
export async function runLocalStallWatch(db: SupabaseClient, o: { mode: LocalStallMode; now?: Date; env?: Env }): Promise<LocalStallRun> {
  const now = o.now ?? new Date();
  const env = o.env ?? process.env;
  const reads = await readLocalSignals(db, now.getTime());
  const verdict = evaluateLocalStall(reads, now.getTime(), localStallSignals(env));
  const sig = verdict.signals.map((s) => ({ key: s.key, lastAt: s.lastAt, ageH: s.ageH, stale: s.stale, readOk: s.readOk }));
  if (o.mode !== "on") {
    console.log(JSON.stringify({ tag: "local-stall", mode: o.mode, stalled: verdict.stalled, why: verdict.why, signals: sig }));
    return { mode: o.mode, verdict, plan: null, sent: false, sendWhy: null };
  }
  const { data: openRows, error } = await db.from("ops_anomalies").select("id, notified").eq("kind", LOCAL_STALL_KIND).is("resolved_at", null).order("first_seen_at", { ascending: false }).limit(1);
  if (error) throw new Error(`ops_anomalies: ${error.message}`);
  const open = ((openRows ?? [])[0] ?? null) as { id: string; notified: string[] | null } | null;
  const plan = planLocalStall(open, verdict);
  const iso = now.toISOString();
  const value = Math.max(0, ...verdict.signals.filter((s) => s.stale).map((s) => s.ageH ?? 0));
  const detail = { signals: sig };
  let rowId: string | null = open?.id ?? null;
  let notified: string[] = open?.notified ?? [];
  if (plan.action === "insert") {
    const { data, error: e } = await db.from("ops_anomalies")
      .insert({ kind: LOCAL_STALL_KIND, label: LOCAL_STALL_LABEL, severity: "high", value, baseline: null, why: verdict.why, detail, first_seen_at: iso, last_seen_at: iso, notified: ["table"] })
      .select("id").single();
    if (e) throw new Error(`ops_anomalies insert: ${e.message}`);
    rowId = (data as { id: string }).id;
    notified = ["table"];
  } else if (plan.action === "update" && open) {
    const { error: e } = await db.from("ops_anomalies").update({ value, why: verdict.why, detail, last_seen_at: iso }).eq("id", open.id);
    if (e) throw new Error(`ops_anomalies update: ${e.message}`);
  } else if (plan.action === "resolve" && open) {
    const { error: e } = await db.from("ops_anomalies").update({ resolved_at: iso, last_seen_at: iso }).eq("id", open.id);
    if (e) throw new Error(`ops_anomalies resolve: ${e.message}`);
  }
  let sent = false, sendWhy: string | null = null;
  if (plan.notify && rowId) {
    const r = await pushOwnerLine(db, localStallLineText(verdict), env);
    sent = r.sent; sendWhy = r.why;
    if (sent) {
      const { error: e } = await db.from("ops_anomalies").update({ notified: [...new Set([...notified, "line"])] }).eq("id", rowId);
      if (e) console.warn("[local-stall] 送れた印を書けない（次の回に送り直す恐れ）:", e.message);
    } else console.warn("[local-stall] LINE に送れない:", r.why);
  }
  console.log(JSON.stringify({ tag: "local-stall", mode: "on", stalled: verdict.stalled, why: verdict.why, action: plan.action, notify: plan.notify, sent, sendWhy, signals: sig }));
  return { mode: "on", verdict, plan, sent, sendWhy };
}
