// app/api/cron/rollout-watch/route.ts — 段階で広げたスイッチの夜の見張り（毎晩 JST 3:40・SQL だけ・LLM なし）
//   ROLLOUT_WATCH: off（既定）／dry（決めて Vercel のログに1行出すだけ）／on（悪化なら rollout_overrides に1段下を書き、ops_anomalies に kind=rollout_down の知らせ）
//   判断は app/lib/rollout-watch.ts。env（統括役の決定）は書き換えない＝表の上書きだけ。戻した事は画面の上の印と作業員の表に出る
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { STAGED_SWITCHES, codeDefaultOnDayOf, loadTimeOnlyRefusal } from "@/app/lib/switch-stage";
import { allSinceMs, pctWindowStartMs, tableAllSinceMs, decideRollout, watchedSwitches, isMatchVerdict, isJudgedVerdict, rolloutWatchMode, rolloutShadowRows, marksOfMtk, type GroupRate, type WatchDecision, type ShadowEntry, type ShadowRow, type ShadowTurn } from "@/app/lib/rollout-watch";
import { SWITCH_TARGET_MARK } from "../../../../scripts/lib/exam-snapshot-need"; // 2026-12-24 作業員W1: 影の判定の印（試験の辞書と同じ表・import の無い純な表）
import { stageOf, stageOn, loadRolloutOverrides } from "@/app/lib/rollout";
import { isTestConversation } from "@/app/lib/test-conversations";
import { readRowsUpTo } from "@/app/lib/read-all-rows";
import { withCronLog } from "@/app/lib/cron-log-wrap";

export const maxDuration = 60;
export const dynamic = "force-dynamic";
const DAY = 86_400_000;

async function handleGET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || req.headers.get("authorization") !== `Bearer ${cronSecret}`) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  const mode = rolloutWatchMode();
  if (mode === "off") return NextResponse.json({ ok: true, skipped: "ROLLOUT_WATCH が on／dry でない" });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return NextResponse.json({ ok: false, error: "SUPABASE_SERVICE_ROLE_KEY が無い" }, { status: 500 });
  const db = createClient(url, key, { auth: { persistSession: false } });
  try {
    const now = Date.now();
    const overrides = await loadRolloutOverrides(now, { fresh: true }); // 2026-12-03 作業員D: 見張りは控えを使わず必ず読み直す（古い段から1段下げを書かない）
    // 2026-11-27 作業員A: 段階で読む名簿も見る（名簿が空なら前と同じ）
    // 2026-12-23 統括役（KB 4704e294）: 段の表で pct にした物も見る（前は表を読む前に名前を決めていて、表の pct:10・pct:50 が1本も見張られていなかった）
    const names = watchedSwitches(process.env, STAGED_SWITCHES, overrides, now);
    if (!names.length) return NextResponse.json({ ok: true, mode, names: [], note: "pct:N か all の _STAGE が無い" });
    // 2026-11-04 危ない所の見張り (b): 1回 1000行で黙って切れる読み → readRowsUpTo（READ_ALL_ROWS=on で 1000行ずつ・off は今まで通り）
  // 2026-12-24 作業員W1: 影の判定のために decision_id・scene_key も読む（今の判定は使わない）
  const { data: turns, error } = await readRowsUpTo<{ conversation_id: string; customer_turn_at: string; verdict: string | null; decision_id: string | null; scene_key: string | null }>((a, b, paged) => {
    const q = db.from("line_watch_turns").select("conversation_id, customer_turn_at, verdict, decision_id, scene_key").gte("customer_turn_at", new Date(now - 14 * DAY).toISOString());
    return (paged ? q.order("id") : q).range(a, b);
  }, 5000);
    if (error) throw new Error(`line_watch_turns: ${error.message}`);
    const judged = ((turns ?? []) as Array<{ conversation_id: string; customer_turn_at: string; verdict: string | null; decision_id: string | null; scene_key: string | null }>).filter((t) => isJudgedVerdict(t.verdict) && !isTestConversation(t.conversation_id));
    const tally = (rows: typeof judged): GroupRate => ({ n: rows.length, match: rows.filter((r) => isMatchVerdict(r.verdict)).length });
    const shadowTurn = (t: (typeof judged)[number]): ShadowTurn => ({ conversationId: t.conversation_id, verdict: t.verdict, sceneKey: t.scene_key ?? null, decisionId: t.decision_id ?? null });
    const shadowEntries: ShadowEntry[] = [];
    const { data: vers } = await db.from("brain_switch_versions").select("switches, first_seen_at").order("first_seen_at", { ascending: true }).limit(2000);
    const decisions: WatchDecision[] = [];
    for (const name of names) {
      const defStage = STAGED_SWITCHES.find((r) => r.name === name)?.defaultStage; // 名簿の物はコードの既定も同じに（名簿に無い物は前と同じ off）
      const stage = stageOf(name, process.env, overrides, defStage);
      if (stage.kind === "pct") {
        const since = pctWindowStartMs(name, overrides, now); // 2026-12-23 統括役: 表で今の段にした時より前の番は数えない（off の時の番が on の組に混ざらない）
        const week = judged.filter((t) => Date.parse(t.customer_turn_at) >= since);
        const on = week.filter((t) => stageOn(name, t.conversation_id, process.env, overrides, defStage)), off = week.filter((t) => !stageOn(name, t.conversation_id, process.env, overrides, defStage));
        decisions.push(decideRollout({ name, stage, on: tally(on), off: tally(off), mode: "pct" }));
        shadowEntries.push({ name, stage, mode: "pct", onRows: on.map(shadowTurn), offRows: off.map(shadowTurn), now: decisions[decisions.length - 1] });
      } else if (stage.kind === "all") {
        // all に上がった時: 版の記録で「all を含まない最後の版」の次の版が初めて見えた時刻
        //   2026-11-27 作業員A: 計算を rollout-watch.allSinceMs に（env の道は同じ答え）・版に出ない物はコードの既定が入った日（版の変わり目）
        //   2026-12-23 統括役: 表で all にした物は表を変えた時刻（版の記録には env の all しか出ない）
        const changeAt = tableAllSinceMs(name, overrides) ?? allSinceMs(name, (vers ?? []) as Array<{ switches: string; first_seen_at: string }>, codeDefaultOnDayOf(name));
        if (!changeAt || now - changeAt > 7 * DAY) { decisions.push({ name, action: "keep", from: "all", why: changeAt ? "all に上がって7日より前（前後比べはしない）" : "all に上がった時が版の記録に無い", dropPt: null }); continue; }
        const after = judged.filter((t) => Date.parse(t.customer_turn_at) >= changeAt), before = judged.filter((t) => { const x = Date.parse(t.customer_turn_at); return x < changeAt && x >= changeAt - 7 * DAY; });
        decisions.push(decideRollout({ name, stage, on: tally(after), off: tally(before), mode: "all_change" }));
        shadowEntries.push({ name, stage, mode: "all_change", onRows: after.map(shadowTurn), offRows: before.map(shadowTurn), now: decisions[decisions.length - 1] });
      }
    }
    const downs = decisions.filter((d) => d.action === "down");
    if (mode === "on") {
      for (const d of downs) {
        // 2026-12-23 作業員W1（統括役の決め C・台帳 #1473 の続き）: 読み込み時の定数の名は表に書かない（書いても効かない）。知らせ（ops_anomalies）には env で戻すよう書く
        const ltRefuse = loadTimeOnlyRefusal(d.name);
        if (ltRefuse) console.warn(`[rollout-watch] 表に書かない: ${ltRefuse}`);
        else await db.from("rollout_overrides").upsert({ switch_name: d.name, stage: d.to, reason: d.why, set_by: "rollout-watch", updated_at: new Date().toISOString() }, { onConflict: "switch_name" });
        await db.from("ops_anomalies").insert({ kind: "rollout_down", label: "スイッチを1段戻した", severity: "warn", value: d.dropPt, why: `${d.name}: ${d.from} → ${d.to}（${d.why}）${ltRefuse ? `・表に書いていない（${ltRefuse}）` : ""}`, detail: { switch: d.name, from: d.from, to: d.to, ...(ltRefuse ? { table_refused: true } : {}) } });
      }
    }
    console.log(JSON.stringify({ tag: "rollout-watch", mode, decisions }));
    // 2026-12-24 作業員W1（統括役の頼み）: 影の判定（記録だけ・app/lib/rollout-watch.ts の rolloutShadowRows）。上の今の判定と段の書き込みは変えない。
    //   印のある物は印の付いた番の判断（brain_decision_logs.digest.mtk）を読む。読めない・落ちた時は影なし（見張りは止めない）
    let shadow: ShadowRow[] | { error: string } = [];
    try {
      const markOf = (n: string): string | null => SWITCH_TARGET_MARK[n] ?? null;
      const ids = [...new Set(shadowEntries.filter((e) => e.mode === "pct" && markOf(e.name)).flatMap((e) => e.onRows.map((r) => r.decisionId)).filter((x): x is string => !!x))];
      const marksOfDecision = new Map<string, Set<string>>();
      for (let i = 0; i < ids.length; i += 200) {
        const { data: ds, error: de } = await db.from("brain_decision_logs").select("id, mtk:digest->>mtk").in("id", ids.slice(i, i + 200));
        if (de) throw new Error(`brain_decision_logs: ${de.message}`);
        for (const d of (ds ?? []) as unknown as Array<{ id: string; mtk: string | null }>) marksOfDecision.set(d.id, marksOfMtk(d.mtk));
      }
      shadow = rolloutShadowRows(shadowEntries, markOf, marksOfDecision);
      console.log(JSON.stringify({ tag: "rollout-watch:shadow", differs: shadow.filter((r) => r.differs).map((r) => `${r.name}:${r.now.action}→${r.shadow}`) }));
    } catch (e) { shadow = { error: e instanceof Error ? e.message : String(e) }; }
    // 2026-12-23 統括役（KB 9e0ef8e5 改善の流れの詰まり・watch_running）: cron_run_logs には「200 で終わった」しか残らず、見張りが本当に判断したか DB で見えなかった
    //   （12/23 まで ROLLOUT_WATCH が env に無く、空回りに誰も気づかなかった）。毎晩 quality_daily に1行（watch:rollout・見た本数・判断できた本数・形）。
    //   朝の点検（scripts/check-improve-flow.ts）がこの行の日付・形・本数を見る。書けなくても見張りは止めない
    try {
      const judged = decisions.filter((d) => d.action !== "thin").length;
      const jstDay = new Date(now + 9 * 3_600_000).toISOString().slice(0, 10);
      await db.from("quality_daily").upsert({ day: jstDay, metric: "watch:rollout", scope: "all", value: judged, n: names.length, detail: { mode, down: downs.length, keep: decisions.filter((d) => d.action === "keep").length, thin: decisions.filter((d) => d.action === "thin").length, pct: decisions.filter((d) => d.from.startsWith("pct")).length, shadowDiffers: Array.isArray(shadow) ? shadow.filter((r) => r.differs).length : null, shadow }, source: "app/api/cron/rollout-watch" }, { onConflict: "day,metric,scope" });
    } catch { /* 記録だけ */ }
    return NextResponse.json({ ok: true, mode, decisions, wrote: mode === "on" ? downs.length : 0 });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

// 2026-11-21 作業員N: cron_run_logs に記録を残す（記録だけ・動きは変えない・止める CRON_LOG_WRAP=off）
export const GET = withCronLog("rollout-watch", handleGET);
