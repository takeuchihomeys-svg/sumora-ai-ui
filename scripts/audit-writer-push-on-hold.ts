// scripts/audit-writer-push-on-hold.ts — 書き手の押しの強制を本番の記録で数える（台帳 #1706 ①・読むだけ・LLM 0・DB に書かない）
//
// 2026-12-25 作業員W1（統括役 12/25 4時「まず数える（今の本番でも待つ番を押しているか）。作戦の表 段3 の前の関所」）:
//   決め方は scripts/lib/writer-push-on-hold.ts（純関数・試験あり）。読む物（試験の会話は除く）:
//     ① 見張りの番（line_watch_turns・判定あり・判断の id あり）: 書き手（竹内さんか）・判定・判断が見た時刻と最後のお客様の通・下書き・スタッフの最初の手
//        （下書きとスタッフの文は締めの型を決めるためだけに読む＝出さない・残さない）
//     ② 判断の記録（brain_decision_logs・判断の id で）: digest の sig（購買シグナル）・tc（番の契約）・aix だけ
//     ③ 下書きの写し（ai_reply_examples・その会話で送った時刻がスタッフの最初の手の前後3分）: tier・isCachedMeta・押し引き（brainStrategy.engagement_stance）だけ
//   出す物: ブレインの選び（待つ／答えるだけ）×書き手の指示の CTA の行（PEAK・STRONG／SOFT／なし）ごとに、番・外れ・下書きが押した・送った文が押した・
//     下書きだけ押した（押しの強制が外れになり得る番）の数。竹内さんの番（全部・直近28日）と全部の書き手。本文・名前は出さない（行は id と会話の頭8字だけ）
// 実行（夜 22〜8時だけ・--force-day は統括役の OK の時だけ）:
//   npx tsx --env-file=.env.local scripts/audit-writer-push-on-hold.ts [--days=200] [--json=<file>]
import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { fetchAllRowsResult } from "./lib/fetch-all-rows";
import { isTestConversation, isNoLineTestConversation } from "../app/lib/test-conversations";
import { holdRowOf, tallyHold, checkHold, holdLines, nearestGate, type Gate, type HoldRow } from "./lib/writer-push-on-hold";

const arg = (k: string) => (process.argv.find((a) => a.startsWith(`--${k}=`)) ?? "").split("=").slice(1).join("=");
const has = (k: string) => process.argv.includes(`--${k}`);
const DAYS = Number(arg("days") || 200) || 200, JSON_OUT = arg("json");
const fail = (m: string): never => { console.error(`止めた: ${m}`); process.exit(1); };
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
const notTest = (c: string | null | undefined) => !!c && !isTestConversation(c) && !isNoLineTestConversation(c);
const D = 86_400_000;

type WatchDb = {
  id: number; conversation_id: string; customer_turn_at: string; customer_last_at: string | null; staff_first_at: string | null; decision_id: string | null;
  verdict: string | null; writer: string | null; brain_reply_mode: string | null; brain_analyzed_msg_ts: string | null;
  draft_last: string | null; staff_texts: unknown; staff_aix: unknown;
};
type DecDb = { id: string; sig: string | null; tc: string | null; aix: string | null };
type ExDb = { conversation_id: string; sent_at: string | null; tier: string | null; cached: string | null; stance: string | null };

async function main() {
  const h = new Date(Date.now() + 9 * 3_600_000).getUTCHours();
  if (h >= 8 && h < 22 && !has("force-day")) return fail(`昼（JST ${h}時）は読まない（夜 22〜8時・--force-day は統括役の OK の時だけ）`);
  const t0 = Date.now();
  let reads = 0;
  const since = new Date(Date.now() - DAYS * D).toISOString();
  // ① 見張りの番
  const { data: wData, error: we } = await fetchAllRowsResult<WatchDb>((f, t) => (reads++, sb.from("line_watch_turns")
    .select("id, conversation_id, customer_turn_at, customer_last_at, staff_first_at, decision_id, verdict, writer:verdict_detail->>staff_writer, brain_reply_mode, brain_analyzed_msg_ts, draft_last, staff_texts, staff_aix")
    .not("verdict", "is", null).not("decision_id", "is", null).gte("customer_turn_at", since).order("id").range(f, t)), { max: 50_000, label: "line_watch_turns（判定あり）" });
  if (we || !wData) return fail(`line_watch_turns: ${we?.message}`);
  const watch = wData.filter((w) => notTest(w.conversation_id));
  // ② 判断の記録（sig・tc・aix だけ）
  const decOf = new Map<string, DecDb>();
  const ids = [...new Set(watch.map((w) => w.decision_id!).filter(Boolean))];
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    const { data, error } = await fetchAllRowsResult<DecDb>((f, t) => (reads++, sb.from("brain_decision_logs").select("id, sig:digest->>sig, tc:digest->>tc, aix:digest->>aix").in("id", chunk).order("id").range(f, t)), { max: 1_000, label: "brain_decision_logs（sig・tc・aix）" });
    if (error || !data) return fail(`brain_decision_logs: ${error?.message}`);
    for (const d of data) decOf.set(d.id, d);
  }
  // ③ 下書きの写し（門の4つだけ）
  const exOf = new Map<string, Array<{ sentAt: string; gate: Gate }>>();
  const convs = [...new Set(watch.map((w) => w.conversation_id))];
  const lo = new Date(Date.parse(since) - D).toISOString();
  for (let i = 0; i < convs.length; i += 40) {
    const chunk = convs.slice(i, i + 40);
    const { data, error } = await fetchAllRowsResult<ExDb>((f, t) => (reads++, sb.from("ai_reply_examples")
      .select("conversation_id, sent_at, tier:reply_context_snapshot->>tier, cached:reply_context_snapshot->>isCachedMeta, stance:reply_context_snapshot->brainStrategy->>engagement_stance")
      .in("conversation_id", chunk).gte("sent_at", lo).order("conversation_id").order("sent_at").order("id").range(f, t)), { max: 50_000, label: "ai_reply_examples（写しの門）" });
    if (error || !data) return fail(`ai_reply_examples: ${error?.message}`);
    for (const e of data) {
      if (!e.sent_at) continue;
      const g: Gate = { tier: e.tier ?? null, cached: e.cached === "true" ? true : e.cached === "false" ? false : null, stance: e.stance ?? null };
      exOf.set(e.conversation_id, [...(exOf.get(e.conversation_id) ?? []), { sentAt: e.sent_at, gate: g }]);
    }
  }

  const rowsAll: HoldRow[] = [];
  const rows: Array<Record<string, unknown>> = [];
  let noDec = 0, withGate = 0;
  for (const w of watch) {
    const d = w.decision_id ? decOf.get(w.decision_id) : undefined;
    if (!d) { noDec++; continue; }
    const g = nearestGate(exOf.get(w.conversation_id), w.staff_first_at);
    if (g) withGate++;
    const r = holdRowOf({
      id: Number(w.id), at: w.customer_turn_at, writer: w.writer, verdict: w.verdict,
      tc: d.tc, aix: d.aix, replyMode: w.brain_reply_mode, sig: d.sig,
      analyzedTs: w.brain_analyzed_msg_ts, lastCustomerAt: w.customer_last_at, gate: g?.gate ?? null,
      draft: w.draft_last,
      staffTexts: Array.isArray(w.staff_texts) ? (w.staff_texts as Array<{ at?: string; burst?: boolean; text?: string }>) : null,
      staffAix: Array.isArray(w.staff_aix) ? (w.staff_aix as Array<{ at?: string; burst?: boolean; aix_type?: string }>) : null,
    });
    rowsAll.push(r);
    rows.push({ id: r.id, conv8: w.conversation_id.slice(0, 8), at: r.at, takeuchi: r.takeuchi, choice: r.choice, cta: r.cta, exact: r.exact, draftClose: r.draftClose, staffRoute: r.staffRoute, staffAix: r.staffAix, staffClose: r.staffClose, pushedAlone: r.pushedAlone, verdict: r.verdict });
  }

  const sec = Math.round((Date.now() - t0) / 1000);
  console.log(`見張りの番（直近 ${DAYS}日・判定あり・判断の id あり・試験の会話を除く）${watch.length}番・判断の記録が読めた ${rowsAll.length}（読めない ${noDec}）・下書きの写しに結べた ${withGate}（LLM 0・読み ${reads}回・${sec}秒）`);
  const since28 = Date.now() - 28 * D;
  const tk = rowsAll.filter((r) => r.takeuchi), tk28 = tk.filter((r) => Date.parse(r.at) >= since28);
  const tallies = [
    { title: "竹内さんの番（全部）", t: tallyHold(tk) },
    { title: "竹内さんの番（直近28日）", t: tallyHold(tk28) },
    { title: "全部の書き手（全部）", t: tallyHold(rowsAll) },
  ];
  const bad: string[] = [];
  for (const { title, t } of tallies) {
    for (const l of holdLines(t, title)) console.log(l);
    for (const b of checkHold(t)) bad.push(`${title}: ${b}`);
  }
  console.log("※ CTA の行は写しのある番だけ generate-reply と同じ門で確か（写しの無い番は押し引き wait の門を見ない＝上限）。押したかは下書きの締めの型（replyCloseKindOf）。");
  console.log("※ 下書きだけ押した＝下書きの締めが誘い（内覧・見積・申込・日の問い）で、送った文の締めは誘いでない番（スタッフが AIX を押した番は比べない）。");
  console.log(bad.length ? `点検の問題: ${bad.join("／")}` : "点検: 問題なし（区分の合計＝書き手の道の番・押した数≦比べた数）");
  if (JSON_OUT) { writeFileSync(JSON_OUT, rows.map((r) => JSON.stringify(r)).join("\n") + (rows.length ? "\n" : "")); console.log(`番ごとの区分 ${rows.length}行 → ${JSON_OUT}`); }
  if (bad.length) process.exit(1);
}
main().catch((e) => { console.error(`止めた: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300)); process.exit(1); });
