// app/api/cron/rollout-watch/route.ts — 段階で広げたスイッチの夜の見張り（毎晩 JST 3:40・SQL だけ・LLM なし）
//   ROLLOUT_WATCH: off（既定）／dry（決めて Vercel のログに1行出すだけ）／on（悪化なら rollout_overrides に1段下を書き、ops_anomalies に kind=rollout_down の知らせ）
//   判断は app/lib/rollout-watch.ts。env（統括役の決定）は書き換えない＝表の上書きだけ。戻した事は画面の上の印と作業員の表に出る
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { STAGED_SWITCHES, codeDefaultOnDayOf, loadTimeOnlyRefusal, runWithSwitchStage, stagedOn } from "@/app/lib/switch-stage";
import { allSinceMs, pctWindowStartMs, tableAllSinceMs, decideRollout, watchedSwitches, isMatchVerdict, isJudgedVerdict, rolloutWatchEffectiveMode, rollbackLedgerLine, withLedgerLine, rolloutShadowRows, marksOfMtk, rolloutSeLineRows, prevOverOf, seLineDecision, SE_LINE_LONG_DAYS, type GroupRate, type WatchDecision, type ShadowEntry, type ShadowRow, type ShadowTurn, type SeLineEntry, type SeLineRow } from "@/app/lib/rollout-watch";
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
  // 2027-01-01 統括役（台帳 #2236・KB ea6e70ef「悪化したら自動で1段戻す・env は書き換えない」）: env の off だけは表を読む前に止める（非常口）。
  //   門の答えは段の表を読んでから（rolloutWatchEffectiveMode・ROLLOUT_WATCH_APPLY 既定 all）。12/24〜01/01 は env dry のまま8晩、戻しが一度も書かれなかった
  if (String(process.env.ROLLOUT_WATCH ?? "").trim().toLowerCase() === "off") return NextResponse.json({ ok: true, skipped: "ROLLOUT_WATCH=off（止めてある）" });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return NextResponse.json({ ok: false, error: "SUPABASE_SERVICE_ROLE_KEY が無い" }, { status: 500 });
  const db = createClient(url, key, { auth: { persistSession: false } });
  try {
    const now = Date.now();
    const overrides = await loadRolloutOverrides(now, { fresh: true }); // 2026-12-03 作業員D: 見張りは控えを使わず必ず読み直す（古い段から1段下げを書かない）
    const applyOn = runWithSwitchStage({ conversationId: null, overrides, loadedAt: now, fellBack: false }, () => stagedOn("ROLLOUT_WATCH_APPLY", process.env, { kind: "all" }));
    const mode = rolloutWatchEffectiveMode(process.env, applyOn);
    if (mode === "off") return NextResponse.json({ ok: true, skipped: "ROLLOUT_WATCH が on／dry でなく、段の表の ROLLOUT_WATCH_APPLY も off" });
    // 2026-11-27 作業員A: 段階で読む名簿も見る（名簿が空なら前と同じ）
    // 2026-12-23 統括役（KB 4704e294）: 段の表で pct にした物も見る（前は表を読む前に名前を決めていて、表の pct:10・pct:50 が1本も見張られていなかった）
    const names = watchedSwitches(process.env, STAGED_SWITCHES, overrides, now);
    if (!names.length) return NextResponse.json({ ok: true, mode, names: [], note: "pct:N か all の _STAGE が無い" });
    // 2026-12-24 作業員W1（台帳 #1591・統括役の決め 1「線を変える（W1 の案のまま）」・C 確かめ）: 新しい線（app/lib/rollout-watch.ts の rolloutSeLineRows）で決める。
    //   下げる＝max(今の線, 2.5×SE) を2晩続けて超えた時だけ・印の番は段を変えた時から積み各10番から・all の前後比べは後ろが3日・40番から。
    //   段に書くのは今まで通り ROLLOUT_WATCH=on の時だけ（12/24 は dry のまま・on にするかは新しい線の影を2晩見て 12/26 朝に統括役が決める）。
    //   =off（env ROLLOUT_WATCH_SE_LINE=off か表の off）で 12/24 の形（今の線で決め・影は 2×SE）に戻る
    const seLine = runWithSwitchStage({ conversationId: null, overrides, loadedAt: now, fellBack: false }, () => stagedOn("ROLLOUT_WATCH_SE_LINE", process.env, { kind: "all" }));
    const readDays = seLine ? SE_LINE_LONG_DAYS : 14; // 新しい線は印の番を段の時から積む（最大28日）。今の線の窓（pct は7日・all の前後は14日）は読む日数で変わらない
    // 2026-11-04 危ない所の見張り (b): 1回 1000行で黙って切れる読み → readRowsUpTo（READ_ALL_ROWS=on で 1000行ずつ・off は今まで通り）
  // 2026-12-24 作業員W1: 影の判定のために decision_id・scene_key も読む（今の判定は使わない）
  const { data: turns, error } = await readRowsUpTo<{ conversation_id: string; customer_turn_at: string; verdict: string | null; decision_id: string | null; scene_key: string | null }>((a, b, paged) => {
    const q = db.from("line_watch_turns").select("conversation_id, customer_turn_at, verdict, decision_id, scene_key").gte("customer_turn_at", new Date(now - readDays * DAY).toISOString());
    return (paged ? q.order("id") : q).range(a, b);
  }, 5000);
    if (error) throw new Error(`line_watch_turns: ${error.message}`);
    const judged = ((turns ?? []) as Array<{ conversation_id: string; customer_turn_at: string; verdict: string | null; decision_id: string | null; scene_key: string | null }>).filter((t) => isJudgedVerdict(t.verdict) && !isTestConversation(t.conversation_id));
    const tally = (rows: typeof judged): GroupRate => ({ n: rows.length, match: rows.filter((r) => isMatchVerdict(r.verdict)).length });
    const shadowTurn = (t: (typeof judged)[number]): ShadowTurn => ({ conversationId: t.conversation_id, verdict: t.verdict, sceneKey: t.scene_key ?? null, decisionId: t.decision_id ?? null });
    const shadowEntries: ShadowEntry[] = [];
    const seEntries: SeLineEntry[] = []; // 新しい線の分（影の分＋段の時からの印の番・all に上がってからの日数）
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
        const entry: ShadowEntry = { name, stage, mode: "pct", onRows: on.map(shadowTurn), offRows: off.map(shadowTurn), now: decisions[decisions.length - 1] };
        shadowEntries.push(entry);
        if (seLine) {
          // 印の番は段を変えた時から積む（表で今の段にした時刻と28日前の遅い方・12/24 は pct の29本が全部表の段）
          const long = judged.filter((t) => Date.parse(t.customer_turn_at) >= pctWindowStartMs(name, overrides, now, SE_LINE_LONG_DAYS));
          const longOn = long.filter((t) => stageOn(name, t.conversation_id, process.env, overrides, defStage));
          const longOff = long.filter((t) => !stageOn(name, t.conversation_id, process.env, overrides, defStage));
          seEntries.push({ ...entry, longOnRows: longOn.map(shadowTurn), longOffRows: longOff.map(shadowTurn) });
        }
      } else if (stage.kind === "all") {
        // all に上がった時: 版の記録で「all を含まない最後の版」の次の版が初めて見えた時刻
        //   2026-11-27 作業員A: 計算を rollout-watch.allSinceMs に（env の道は同じ答え）・版に出ない物はコードの既定が入った日（版の変わり目）
        //   2026-12-23 統括役: 表で all にした物は表を変えた時刻（版の記録には env の all しか出ない）
        const changeAt = tableAllSinceMs(name, overrides) ?? allSinceMs(name, (vers ?? []) as Array<{ switches: string; first_seen_at: string }>, codeDefaultOnDayOf(name));
        if (!changeAt || now - changeAt > 7 * DAY) { decisions.push({ name, action: "keep", from: "all", why: changeAt ? "all に上がって7日より前（前後比べはしない）" : "all に上がった時が版の記録に無い", dropPt: null }); continue; }
        const after = judged.filter((t) => Date.parse(t.customer_turn_at) >= changeAt), before = judged.filter((t) => { const x = Date.parse(t.customer_turn_at); return x < changeAt && x >= changeAt - 7 * DAY; });
        decisions.push(decideRollout({ name, stage, on: tally(after), off: tally(before), mode: "all_change" }));
        const entry: ShadowEntry = { name, stage, mode: "all_change", onRows: after.map(shadowTurn), offRows: before.map(shadowTurn), now: decisions[decisions.length - 1] };
        shadowEntries.push(entry);
        if (seLine) seEntries.push({ ...entry, afterDays: (now - changeAt) / DAY });
      }
    }
    // 2026-12-24 作業員W1（台帳 #1591）: 印の付いた番の判断（brain_decision_logs.digest.mtk）を段を書く前に読む（前は書いた後に影のためだけに読んでいた）。
    //   新しい線では印の番が決めの元になるので、読めない・落ちた晩は何も下げない（見張りは止めない・記録に理由）
    const markOf = (n: string): string | null => SWITCH_TARGET_MARK[n] ?? null;
    const marksOfDecision = new Map<string, Set<string>>();
    let marksError: string | null = null;
    try {
      const pool: ReadonlyArray<SeLineEntry> = seLine ? seEntries : shadowEntries;
      const ids = [...new Set(pool.filter((e) => e.mode === "pct" && markOf(e.name)).flatMap((e) => (e.longOnRows ?? e.onRows).map((r) => r.decisionId)).filter((x): x is string => !!x))];
      for (let i = 0; i < ids.length; i += 200) {
        const { data: ds, error: de } = await db.from("brain_decision_logs").select("id, mtk:digest->>mtk").in("id", ids.slice(i, i + 200));
        if (de) throw new Error(`brain_decision_logs: ${de.message}`);
        for (const d of (ds ?? []) as unknown as Array<{ id: string; mtk: string | null }>) marksOfDecision.set(d.id, marksOfMtk(d.mtk));
      }
    } catch (e) { marksError = e instanceof Error ? e.message : String(e); }
    // 新しい線: 前の晩（昨日の JST の日付の watch:rollout）の「線を超えたか」を読む。読めない・前の晩が新しい線の記録でない時は続けてにならない（下げない）
    let prevOver = new Map<string, boolean>();
    let prevNote: string | null = null;
    let seRows: SeLineRow[] | null = null;
    let seError: string | null = null;
    let final: WatchDecision[] = decisions;
    if (seLine) {
      const prevDay = new Date(now - DAY + 9 * 3_600_000).toISOString().slice(0, 10);
      try {
        const { data: pr, error: pe } = await db.from("quality_daily").select("detail").eq("day", prevDay).eq("metric", "watch:rollout").eq("scope", "all").limit(1);
        if (pe) throw new Error(pe.message);
        prevOver = prevOverOf(((pr ?? [])[0] as { detail?: { shadow?: unknown } | null } | undefined)?.detail?.shadow);
        prevNote = `${prevDay}・新しい線の行 ${prevOver.size}本`;
      } catch (e) { prevNote = `${prevDay} を読めない（${e instanceof Error ? e.message : String(e)}）＝続けての下げなし`; }
      try {
        if (marksError) throw new Error(`印の番を読めない（${marksError}）`);
        const rows = rolloutSeLineRows(seEntries, markOf, marksOfDecision, prevOver);
        const byName = new Map(rows.map((r, i) => [r.name, seLineDecision(r, seEntries[i].stage)] as const));
        seRows = rows;
        final = decisions.map((d) => byName.get(d.name) ?? d);
      } catch (e) {
        seError = e instanceof Error ? e.message : String(e);
        final = decisions.map((d): WatchDecision => (d.action === "down" ? { name: d.name, action: "keep", from: d.from, why: `新しい線で判定できない（${seError}）＝下げない・今の線: ${d.why}`, dropPt: d.dropPt } : d));
      }
    }
    const downs = final.filter((d) => d.action === "down");
    if (mode === "on") {
      for (const d of downs) {
        // 2026-12-23 作業員W1（統括役の決め C・台帳 #1473 の続き）: 読み込み時の定数の名は表に書かない（書いても効かない）。知らせ（ops_anomalies）には env で戻すよう書く
        const ltRefuse = loadTimeOnlyRefusal(d.name);
        if (ltRefuse) console.warn(`[rollout-watch] 表に書かない: ${ltRefuse}`);
        else await db.from("rollout_overrides").upsert({ switch_name: d.name, stage: d.to, reason: d.why, set_by: "rollout-watch", updated_at: new Date().toISOString() }, { onConflict: "switch_name" });
        await db.from("ops_anomalies").insert({ kind: "rollout_down", label: "スイッチを1段戻した", severity: "warn", value: d.dropPt, why: `${d.name}: ${d.from} → ${d.to}（${d.why}）${ltRefuse ? `・表に書いていない（${ltRefuse}）` : ""}`, detail: { switch: d.name, from: d.from, to: d.to, ...(ltRefuse ? { table_refused: true } : {}) } });
        // 2027-01-01 統括役（#2236・KB ea6e70ef「竹内さんに知らせて台帳に積む」の後ろ半分）: そのスイッチの開いた台帳の行に1行（持ち主が直して測り直す）。書けなくても見張りは止めない
        try {
          const { data: wi } = await db.from("work_items").select("id, next_step").eq("switch_name", d.name).not("stage", "in", "(done,dropped)").limit(5);
          const atJst = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(5, 16).replace("T", " ").replace("-", "/");
          for (const w of (wi ?? []) as Array<{ id: number; next_step: string | null }>) {
            const at = new Date().toISOString();
            await db.from("work_items").update({ next_step: withLedgerLine(w.next_step, rollbackLedgerLine(d, atJst)), progress_at: at, updated_at: at }).eq("id", w.id);
          }
        } catch { /* 記録だけ */ }
      }
    }
    const oldCounts = { down: decisions.filter((d) => d.action === "down").length, keep: decisions.filter((d) => d.action === "keep").length, thin: decisions.filter((d) => d.action === "thin").length };
    console.log(JSON.stringify({ tag: "rollout-watch", mode, line: seLine ? "se" : "old", decisions: final, ...(seLine ? { old: oldCounts, prev: prevNote } : {}) }));
    // 2026-12-24 作業員W1（統括役の頼み）: 影の判定（記録だけ・app/lib/rollout-watch.ts の rolloutShadowRows）。上の今の判定と段の書き込みは変えない。
    //   印のある物は印の付いた番の判断（brain_decision_logs.digest.mtk）を読む。読めない・落ちた時は影なし（見張りは止めない）
    //   2026-12-24 W1（#1591）: 新しい線が on の時は、影の行＝新しい線の行（line=se・now は今の線の答え・shadow は新しい線の答え・over は今夜線を超えたか＝次の晩の「続けて」の元）
    let shadow: ShadowRow[] | { error: string } = [];
    try {
      if (seLine) { if (seError || !seRows) throw new Error(seError ?? "新しい線の行が無い"); shadow = seRows; }
      else { if (marksError) throw new Error(marksError); shadow = rolloutShadowRows(shadowEntries, markOf, marksOfDecision); }
      console.log(JSON.stringify({ tag: "rollout-watch:shadow", line: seLine ? "se" : "old", differs: shadow.filter((r) => r.differs).map((r) => `${r.name}:${r.now.action}→${r.shadow}`) }));
    } catch (e) { shadow = { error: e instanceof Error ? e.message : String(e) }; }
    // 2026-12-23 統括役（KB 9e0ef8e5 改善の流れの詰まり・watch_running）: cron_run_logs には「200 で終わった」しか残らず、見張りが本当に判断したか DB で見えなかった
    //   （12/23 まで ROLLOUT_WATCH が env に無く、空回りに誰も気づかなかった）。毎晩 quality_daily に1行（watch:rollout・見た本数・判断できた本数・形）。
    //   朝の点検（scripts/check-improve-flow.ts）がこの行の日付・形・本数を見る。書けなくても見張りは止めない
    //   2026-12-24 W1（#1591）: line（se＝新しい線で決めた・old＝今の線で決めた）。se の時は down/keep/thin が新しい線の数・old に今の線の数・prev に前の晩の読み
    try {
      const judgedN = final.filter((d) => d.action !== "thin").length;
      const jstDay = new Date(now + 9 * 3_600_000).toISOString().slice(0, 10);
      await db.from("quality_daily").upsert({ day: jstDay, metric: "watch:rollout", scope: "all", value: judgedN, n: names.length, detail: { mode, line: seLine ? "se" : "old", down: downs.length, keep: final.filter((d) => d.action === "keep").length, thin: final.filter((d) => d.action === "thin").length, pct: final.filter((d) => d.from.startsWith("pct")).length, ...(seLine ? { old: oldCounts, prev: prevNote, ...(seError ? { seError } : {}) } : {}), shadowDiffers: Array.isArray(shadow) ? shadow.filter((r) => r.differs).length : null, shadow }, source: "app/api/cron/rollout-watch" }, { onConflict: "day,metric,scope" });
    } catch { /* 記録だけ */ }
    return NextResponse.json({ ok: true, mode, line: seLine ? "se" : "old", decisions: final, wrote: mode === "on" ? downs.length : 0 });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

// 2026-11-21 作業員N: cron_run_logs に記録を残す（記録だけ・動きは変えない・止める CRON_LOG_WRAP=off）
export const GET = withCronLog("rollout-watch", handleGET);
