// scripts/audit-near-opinion-daily.ts — 入口の意見（CONDUCTOR_NEAR_OPINION・11/11 既定 on）の1週間の見張り（読むだけ・LLM なし・費用 0）
//
// 2026-11-11 作業員4（統括役の指示）: 毎朝、本番の見張りの番（line_watch_turns）と判断の記録（brain_decision_logs.digest.nop）を並べて数える。
//   ① 意見が出た番の割合（nop が「-」でない・timeout も別に数える）
//   ② 出た時、意見の一手（返信／AIX）がスタッフの最初の一手（staffFirstMove）と同じだった割合（竹内さんの番は別に）
//   ③ 出た時、ブレインの最初の答え（brain_reply_mode）がスタッフと同じだった割合（意見が無い番の当たりと比べる）
//   下がったら CONDUCTOR_NEAR_OPINION=off に戻す案の線: ② が 70% 未満（3日続けて・1日 5番以上）か、③ が意見の無い番より 10点以上低い
//   営業時間（JST 9〜22時）は動かない（--force で手元の確かめだけ）。窓 --hours（既定 24・最大 168）
// 実行: npx tsx --env-file=<鍵のある env> scripts/audit-near-opinion-daily.ts [--hours=24]
import { createClient } from "@supabase/supabase-js";
import { isTestConversation } from "../app/lib/test-conversations";
import { staffFirstMove, aixLogsFromWatch, staffMoveExclusion, ackSceneOf } from "../app/lib/staff-first-move";
import { nearOpinionMovesOfDigest } from "../app/lib/conductor-near-opinion";
import { nearOpinionEndCounts, nearOpinionNullTotal } from "../app/lib/near-opinion-end";
import type { RolloutOverride } from "../app/lib/rollout";
import { NEAR_REACH_METRIC, NEAR_REACH_SWITCHES, nearReachByStage, nearReachLines, nearReachRowsByDay, reachOf, reachWriteWindow, type NearReachTurn } from "./lib/near-opinion-reach";
import { qualityDailyRowProblems } from "./lib/quality-daily-scope";
import { nearOpinionUseLine, nearOpinionUseOf, type NearUseTurn } from "./lib/near-opinion-use";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const jstHour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", hour12: false }).format(new Date()));
if (jstHour >= 9 && jstHour < 22 && !process.argv.includes("--force")) { console.log(`営業時間（JST ${jstHour}時）は回さない（22時以降に）`); process.exit(0); }
const HOURS = Math.min(168, Math.max(1, Number(arg("hours", "24"))));
// 2026-12-26 作業員W1（台帳 #1832 ①・統括役「NEAR_OPINION_WAIT の本番の届きも、同じ物差しで毎朝出す」）: 届きの物差しを全体と段の組ごとに出し、--write の時
//   quality_daily brain:near_opinion_reach（全体）と brain:near_opinion_reach:<名前>:on|off（組）に日ごとに書く（scope はどれも all。
//   12/26 22:28 までは scope に「<名前>=on」を入れて DB の CHECK に弾かれ、全体の行も書けず落ちていた＝書く前に quality-daily-scope で照らして止める）。窓は near-opinion-reach.reachWriteWindow（--day＝その1日だけ・
//   無ければ前の日の 0時から今まで＝前の日と今日の2日を書く）。--write も --day も無い時は今まで通り直近 --hours の窓（出力は下に行を足すだけ）
const WRITE = process.argv.includes("--write");
const DAY = arg("day", "");
if (DAY && !/^\d{4}-\d{2}-\d{2}$/.test(DAY)) { console.error(`--day は YYYY-MM-DD（${DAY}）`); process.exit(1); }
const WIN = DAY || WRITE ? reachWriteWindow(Date.now(), DAY || null) : null;
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");

/** digest.nop（"返信/promise_make:30:0.93|30" / "-|12" / "timeout"）から意見の一手（無ければ null）。
 *  2026-12-26 作業員W1（#1765）: 読みは conductor-near-opinion.nearOpinionMovesOfDigest に1か所（上位2つ "T2/…" は①を返す・旧の形の答えは同じ） */
export function opinionMoveOf(nop: string | null | undefined): "AIX" | "返信" | null {
  return nearOpinionMovesOfDigest(nop)[0]?.move ?? null;
}
/** 上位2つの形（NEAR_OPINION_TOP2・#1765）か。上位2つは割合 0.8 未満でも出る＝「意見の当たり 70%」の線では見ない（ブレインの当たりの比べと①の割合との差で見る） */
const isTop2Digest = (nop: string | null | undefined) => String(nop ?? "").startsWith("T2/");

type W = { id: number; conversation_id: string; customer_turn_at: string; decision_id: string | null; brain_reply_mode: string | null; scene_key: string | null; staff_aix: Array<{ at?: string; aix_type?: string; check_pattern?: string | null }> | null };

(async () => {
  const since = WIN ? WIN.since : new Date(Date.now() - HOURS * 3_600_000).toISOString();
  const until = WIN ? WIN.until : new Date(Date.now() + 60_000).toISOString();
  const turns: W[] = [];
  for (let p = 0; ; p += 1000) {
    const { data, error } = await sb.from("line_watch_turns").select("id, conversation_id, customer_turn_at, decision_id, brain_reply_mode, scene_key, staff_aix").gte("customer_turn_at", since).lt("customer_turn_at", until).order("customer_turn_at").range(p, p + 999);
    if (error) throw new Error(error.message);
    turns.push(...((data ?? []) as W[]));
    if ((data ?? []).length < 1000) break;
  }
  const ws = turns.filter((w) => !isTestConversation(w.conversation_id));
  const dg = new Map<string, Record<string, unknown>>();
  const ids = [...new Set(ws.map((w) => w.decision_id).filter((x): x is string => !!x))];
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await sb.from("brain_decision_logs").select("id, digest").in("id", ids.slice(i, i + 200));
    for (const r of (data ?? []) as Array<{ id: string; digest: Record<string, unknown> | null }>) dg.set(r.id, r.digest ?? {});
  }
  const convs = [...new Set(ws.map((w) => w.conversation_id))];
  const staffMsgs = new Map<string, Array<{ at: number; isAix: boolean; writer: string | null }>>();
  for (let i = 0; i < convs.length; i += 100) {
    for (let p = 0; ; p += 1000) {
      const { data, error } = await sb.from("messages").select("conversation_id, created_at, staff_writer, is_aix_generated").in("conversation_id", convs.slice(i, i + 100)).neq("sender", "customer").gte("created_at", since).order("created_at").range(p, p + 999);
      if (error) throw new Error(error.message);
      for (const m of (data ?? []) as Array<{ conversation_id: string; created_at: string; staff_writer: string | null; is_aix_generated: boolean | null }>) { const a = staffMsgs.get(m.conversation_id) ?? []; a.push({ at: Date.parse(m.created_at), isAix: !!m.is_aix_generated, writer: m.staff_writer }); staffMsgs.set(m.conversation_id, a); }
      if ((data ?? []).length < 1000) break;
    }
  }
  const c = { n: 0, recorded: 0, fired: 0, timeout: 0, opHit: 0, brainHitFired: 0, noOpN: 0, brainHitNoOp: 0, tkFired: 0, tkOpHit: 0, t2: 0, t2Hit1: 0, t2Hit2: 0, t2Share1: 0, t2Share1N: 0, brainHitT2: 0 };
  const miss: string[] = [];
  const endRows: Array<{ nop: string; noe: string | null }> = []; // #1789: 時間切れの番の先に終えた側（digest.noe）
  const reachTurns: NearReachTurn[] = []; // #1832: 届きの物差しに渡す番（上の数えと同じ番・同じ除き方）
  const useTurns: NearUseTurn[] = []; // #1832（12/30）: 「使う」＝上位2つの番の意見の①とブレインの一手（下の上位2つの数えと同じ番）
  for (const w of ws) {
    const t = Date.parse(w.customer_turn_at);
    const fm = staffFirstMove(t, staffMsgs.get(w.conversation_id) ?? [], aixLogsFromWatch(w.staff_aix));
    if (!fm || staffMoveExclusion(t, fm, { ackOnly: ackSceneOf(w.scene_key) })) continue;
    c.n++;
    const nop = w.decision_id ? (dg.get(w.decision_id)?.nop as string | undefined) : undefined;
    if (nop) c.recorded++;
    if (nop === "timeout") { c.timeout++; endRows.push({ nop, noe: (w.decision_id ? (dg.get(w.decision_id)?.noe as string | undefined) : undefined) ?? null }); }
    const staff = fm.kind === "aix" ? "AIX" : "返信";
    const brain = w.brain_reply_mode === "aix" ? "AIX" : w.brain_reply_mode ? "返信" : null;
    reachTurns.push({ conversationId: w.conversation_id, at: w.customer_turn_at, nop, noe: (w.decision_id ? (dg.get(w.decision_id)?.noe as string | undefined) : undefined) ?? null, staff, brain, itm: (w.decision_id ? (dg.get(w.decision_id)?.itm as string | undefined) : undefined) ?? null }); // #1832: 届きの物差し（同じ番）・#1831: 材料を組み終えた秒（digest.itm）
    const op = opinionMoveOf(nop);
    if (op && isTop2Digest(nop)) {
      const mv = nearOpinionMovesOfDigest(nop);
      c.t2++; if (op === staff) c.t2Hit1++; if (mv.some((m) => m.move === staff)) c.t2Hit2++;
      const s1 = mv[0]?.share ?? null;
      if (s1 != null) { c.t2Share1 += s1; c.t2Share1N++; }
      if (brain === staff) c.brainHitT2++;
      useTurns.push({ op, brain, staff });
    } else if (op) {
      c.fired++; if (op === staff) c.opHit++; else if (miss.length < 10) miss.push(`  番 ${w.id}（${w.scene_key ?? "場面なし"}）: 意見 ${nop} ／ スタッフ ${fm.kind === "aix" ? `AIX:${fm.aix}` : "返信"}`);
      if (brain === staff) c.brainHitFired++;
      if (fm.writer === "takeuchi") { c.tkFired++; if (op === staff) c.tkOpHit++; }
    } else if (brain) { c.noOpN++; if (brain === staff) c.brainHitNoOp++; }
  }
  const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : "-");
  console.log(`入口の意見の見張り（${DAY ? `${DAY}（JST の1日）` : WIN ? `${WIN.days[0]} 0時から今まで（書く日 ${WIN.days.join("・")}）` : `直近 ${HOURS} 時間`}・テスト会話を除く・数えた番 ${c.n}）`);
  console.log(`  記録あり ${c.recorded}・意見が出た ${c.fired}（${pct(c.fired, c.n)}）・時間切れ/読めない ${c.timeout}`);
  // 2026-12-26 作業員W1（#1789）: 時間切れ/読めない の内訳（digest.noe）。noe のある番が無い日は今までと1字も同じ出力
  { const e = nearOpinionEndCounts(endRows); if (e.timeout > e.noMark) console.log(`  うち 時計で切れた ${e.clock}・読みが空で返った ${nearOpinionNullTotal(e)}（申込の線 ${e.nullBy.cut}・状況の文 ${e.nullBy.sit}・埋め込み ${e.nullBy.emb}・近さの引き ${e.nullBy.rpc}・例外 ${e.nullBy.err}${e.nullBy.unk ? `・印の付け忘れ ${e.nullBy.unk}` : ""}）${e.noMark ? `・印なし ${e.noMark}` : ""}`); }
  console.log(`  出た時、意見がスタッフの最初の一手と同じ: ${c.opHit}/${c.fired}（${pct(c.opHit, c.fired)}）・うち竹内さん ${c.tkOpHit}/${c.tkFired}（${pct(c.tkOpHit, c.tkFired)}）`);
  console.log(`  ブレインがスタッフと同じ: 意見あり ${c.brainHitFired}/${c.fired}（${pct(c.brainHitFired, c.fired)}）・意見なし ${c.brainHitNoOp}/${c.noOpN}（${pct(c.brainHitNoOp, c.noOpN)}）`);
  if (miss.length) console.log(`  意見の外れ（最大10）:\n${miss.join("\n")}`);
  // 2026-12-26 作業員W1（#1765）: 上位2つ（T2）の番は別に数える。上位2つの番が無い日は今までと1字も同じ出力
  if (c.t2) {
    const share1 = c.t2Share1N ? c.t2Share1 / c.t2Share1N : null;
    console.log(`  上位2つ（T2・NEAR_OPINION_TOP2）: 出た ${c.t2}（${pct(c.t2, c.n)}）・①がスタッフの最初の一手と同じ ${c.t2Hit1}/${c.t2}（${pct(c.t2Hit1, c.t2)}・①の割合の平均 ${share1 == null ? "-" : `${Math.round(share1 * 100)}%`}）・上位2つのどちらか ${c.t2Hit2}/${c.t2}（${pct(c.t2Hit2, c.t2)}）・ブレインがスタッフと同じ ${c.brainHitT2}/${c.t2}（${pct(c.brainHitT2, c.t2)}）`);
    { const ul = nearOpinionUseLine(nearOpinionUseOf(useTurns)); if (ul) console.log(ul); } // #1832（12/30）: 使う（①に従って外したか）
    const badT2 = c.t2 >= 10 && ((c.noOpN >= 10 && c.brainHitT2 / c.t2 + 0.1 < c.brainHitNoOp / c.noOpN) || (share1 != null && c.t2Hit1 / c.t2 + 0.15 < share1));
    console.log(badT2 ? "  ⚠ 上位2つの線を下回った（ブレインの当たりが意見なしより10点以上低い・か①の当たりが①の割合より15点以上低い。3日続けば NEAR_OPINION_TOP2=off を統括役に）" : "  上位2つの線の内（ブレインの当たりが意見なしより10点以上低くない・①の当たりが①の割合より15点以上低くない）");
  }
  const bad = c.fired >= 5 && (c.opHit / c.fired < 0.7 || (c.noOpN >= 10 && c.brainHitFired / c.fired + 0.1 < c.brainHitNoOp / c.noOpN));
  // 2026-12-26 作業員W1（#1832 ①）: 届きの物差し（全体と段の組ごと・上と同じ番・同じ数え方）。--write の時 quality_daily へ
  {
    // 2026-12-26 作業員W2（#1640 ③）: 振り分けの名 bucket_key も読む（列を名指ししない＝列の無い表でも落ちない）＝段の組を本番の stageOn と同じ鍵で分ける
    const { data: ro, error: re } = await sb.from("rollout_overrides").select("*").in("switch_name", [...NEAR_REACH_SWITCHES]);
    if (re) console.log(`  段の組: 表を読めない（${re.message}）＝全体だけ`);
    const all = reachOf(reachTurns);
    const groups = re ? [] : nearReachByStage(reachTurns, (ro ?? []) as RolloutOverride[]);
    for (const l of nearReachLines(all, groups)) console.log(l);
    if (WRITE && WIN && !re) {
      const rows = nearReachRowsByDay(reachTurns, (ro ?? []) as RolloutOverride[], WIN.days).map((r) => ({ day: r.day, metric: r.metric, scope: r.scope, value: r.value, n: r.n, detail: r.detail, source: "audit-near-opinion-daily" }));
      const qp = qualityDailyRowProblems(rows);
      if (qp.badScope.length || qp.dupKeys.length) throw new Error(`quality_daily に書く前に止めた: CHECK の外の scope ${qp.badScope.length}（${qp.badScope.slice(0, 3).join("・")}）・同じ鍵の重なり ${qp.dupKeys.length}（${qp.dupKeys.slice(0, 3).join("・")}）`);
      if (rows.length) { const { error } = await sb.from("quality_daily").upsert(rows, { onConflict: "day,metric,scope" }); if (error) throw new Error(`quality_daily: ${error.message}`); }
      console.log(`  quality_daily ${NEAR_REACH_METRIC} に ${rows.length}行（${WIN.days.join("・")}）`);
    } else if (WRITE) console.log("  quality_daily に書かない（段の表を読めない）");
  }
  console.log(bad ? "  ⚠ 線を下回った（3日続けば CONDUCTOR_NEAR_OPINION=off を統括役に）" : "  線の内（意見の当たり 70% 以上・意見ありの番のブレインの当たりが意見なしより10点以上低くない）");
})().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
