// scripts/audit-shadow-split.ts — 影の比べの「比べられない訳」と、進めすぎ／取りこぼし に分けた判定（夜・記録だけ・LLM 0・DB に書かない）
//   台帳 #1592（作業員W1・2026-12-25）。決まりは app/lib/brain-shadow-split.ts と brain-shadow.ts の1か所（ここは読んで渡すだけ）
//   読む物（文は読まない）:
//     shadow_brain_runs … 窓の行（一手の符号・採点の欄・費用・失敗の欄＝出すのは頭の札だけ）
//     line_watch_turns  … 同じ会話の番の時刻・本番の判断の符号・押した AIX の種類・手打ちの有無（最初の通の時刻 staff_texts->0->>at だけ・文は読まない）
//     aix_usage_logs    … 同じ会話の AIX の種類と時刻だけ（早すぎ＝後で押したかの見分け）
//     申込の記録        … 採点と同じ loadPostApplyTimelines（brain-shadow-score-server と同じ読み）
//   出す物: 数だけ（顧客名・本文・会話 id は出さない）。今の採点（on_action がある行だけ）と、on＝返信 も採点した後（SHADOW_SCORE_REPLY_ON の後）の2つの見え方
//   実行（夜 22〜8時だけ・--force-day は統括役の OK の時だけ）:
//     node --env-file=.env.local <tsx> scripts/audit-shadow-split.ts --days=7 [--json=<path>] [--top=40]
//   試験: node <tsx> app/lib/__tests__/brain-shadow-split.test.ts
import { writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { fetchAllRowsResult } from "./lib/fetch-all-rows";
import { staffActionsOf } from "../app/lib/brain-shadow";
import { shadowTurnPostApply } from "../app/lib/brain-shadow-scope";
import { loadPostApplyTimelines } from "../app/lib/line-watch-eval-server";
import type { PostApplyTimeline } from "../app/lib/line-watch-scope";
import { isTestConversation } from "../app/lib/test-conversations";
import { shadowSplitOf, shadowSplitLines, shadowSkewLine, SPLIT_LINES, type SplitRun, type SplitTurn, type SplitView } from "../app/lib/brain-shadow-split";

const argv = process.argv.slice(2);
const has = (k: string) => argv.includes(`--${k}`);
const val = (k: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const DAYS = Math.max(1, Math.min(60, Number(val("days") ?? 7) || 7));
const TOP = Math.max(1, Number(val("top") ?? 40) || 40);
const JSON_OUT = val("json");
const fail = (m: string): never => { console.error(`止めた: ${m}`); process.exit(2); };

/** 番の控えの読む欄（文の欄 staff_texts・draft_* の本文・verdict_detail は読まない） */
export const TURN_COLS = "id, conversation_id, customer_turn_at, customer_last_at, brain_analyzed_msg_ts, conv_status, verdict, evaluated_at, staff_first_at, draft_first_at, draft_sentinel_at, brain_at, brain_versions, brain_action, brain_reply_mode, brain_check_pattern, staff_aix, t0:staff_texts->0->>at";
export const RUN_COLS = "id, created_at, conversation_id, analyzed_msg_ts, switch_name, provider, marked, error, differs, outcome, scored_at, usd, off_action, off_reply_mode, off_check_pattern, on_action, on_reply_mode, on_check_pattern, staff_actions";
export const PRESS_COLS = "id, conversation_id, aix_type, check_pattern, created_at";

type TurnRow = { id: number; conversation_id: string; customer_turn_at: string; customer_last_at: string | null; brain_analyzed_msg_ts: string | null; conv_status: string | null; verdict: string | null; evaluated_at: string | null;
  staff_first_at: string | null; draft_first_at: string | null; draft_sentinel_at: string | null; brain_at: string | null; brain_versions: number | null;
  brain_action: string | null; brain_reply_mode: string | null; brain_check_pattern: string | null; staff_aix: unknown; t0: string | null };
type PressRow = { id: string; conversation_id: string; aix_type: string | null; check_pattern: string | null; created_at: string };

const P = (s: string | null | undefined) => (s ? Date.parse(s) : NaN);

async function main() {
  const h = new Date(Date.now() + 9 * 3_600_000).getUTCHours();
  if (h >= 8 && h < 22 && !has("force-day")) return fail(`昼（JST ${h}時）は読まない（夜 22〜8時・--force-day は統括役の OK の時だけ）`);
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
  const nowMs = Date.now();
  const since = new Date(nowMs - DAYS * 86_400_000).toISOString();
  // ① 影の行（窓の中・全部）
  const { data: runs, error: re } = await fetchAllRowsResult<SplitRun & { id: number }>((f, t) => sb.from("shadow_brain_runs").select(RUN_COLS).gte("created_at", since).order("id").range(f, t), { max: 20_000, label: "shadow_brain_runs" });
  if (re || !runs) return fail(`shadow_brain_runs: ${re?.message}`);
  const convs = [...new Set(runs.map((r) => r.conversation_id).filter((c): c is string => !!c))];
  // ② 番の控え・押した AIX（同じ会話・窓の少し前から）
  const turnSince = new Date(Date.parse(since) - 3 * 86_400_000).toISOString();
  const turnsByConv = new Map<string, TurnRow[]>();
  const pressByConv = new Map<string, PressRow[]>();
  for (let i = 0; i < convs.length; i += 50) {
    const chunk = convs.slice(i, i + 50);
    const [tw, pr] = await Promise.all([
      fetchAllRowsResult<TurnRow>((f, t) => sb.from("line_watch_turns").select(TURN_COLS).in("conversation_id", chunk).or(`customer_last_at.gte.${turnSince},brain_analyzed_msg_ts.gte.${turnSince}`).order("id").range(f, t), { max: 50_000, label: "line_watch_turns" }),
      fetchAllRowsResult<PressRow>((f, t) => sb.from("aix_usage_logs").select(PRESS_COLS).in("conversation_id", chunk).gte("created_at", turnSince).order("id").range(f, t), { max: 50_000, label: "aix_usage_logs" }),
    ]);
    if (tw.error || !tw.data) return fail(`line_watch_turns: ${tw.error?.message}`);
    if (pr.error || !pr.data) return fail(`aix_usage_logs: ${pr.error?.message}`);
    for (const t of tw.data) { const a = turnsByConv.get(t.conversation_id) ?? []; a.push(t); turnsByConv.set(t.conversation_id, a); }
    for (const p of pr.data) { const a = pressByConv.get(p.conversation_id) ?? []; a.push(p); pressByConv.set(p.conversation_id, a); }
  }
  // ③ 申込の記録（採点と同じ読み・読めなければ out_of_scope の印だけ＝採点と同じ倒し方）
  const timelines: Map<string, PostApplyTimeline> = await loadPostApplyTimelines(sb, convs).catch(() => new Map());

  // 採点と同じ結び: 会話 id＋ブレインが見たお客様の最後の通の時刻（brain_analyzed_msg_ts か customer_last_at）
  const rawTurnOf = (r: SplitRun): TurnRow | null => {
    const ts = P(r.analyzed_msg_ts);
    if (!r.conversation_id || !Number.isFinite(ts)) return null;
    return (turnsByConv.get(r.conversation_id) ?? []).find((t) => P(t.brain_analyzed_msg_ts) === ts || P(t.customer_last_at) === ts) ?? null;
  };
  const turnCache = new Map<SplitRun, SplitTurn | null>();
  const turnOf = (r: SplitRun): SplitTurn | null => {
    if (turnCache.has(r)) return turnCache.get(r) ?? null;
    const t = rawTurnOf(r);
    const out: SplitTurn | null = t ? {
      evaluated: !!t.evaluated_at,
      postApply: shadowTurnPostApply({ verdict: t.verdict, conv_status: t.conv_status, customer_last_at: t.customer_last_at, brain_analyzed_msg_ts: t.brain_analyzed_msg_ts }, timelines.get(t.conversation_id) ?? null),
      staff: staffActionsOf(t.staff_aix, t.t0 ? [{ at: t.t0 }] : []),
      staff_first_at: t.staff_first_at, draft_first_at: t.draft_first_at, draft_sentinel_at: t.draft_sentinel_at, brain_at: t.brain_at, brain_versions: t.brain_versions,
      prod_action: t.brain_action, prod_reply_mode: t.brain_reply_mode, prod_check_pattern: t.brain_check_pattern,
    } : null;
    turnCache.set(r, out);
    return out;
  };
  // 後で押した AIX（スタッフの最初の一手か、番の時刻から laterHours の内）
  const laterOf = (r: SplitRun): string[] => {
    if (!r.conversation_id) return [];
    const t = turnOf(r);
    const base = Number.isFinite(P(t?.staff_first_at)) ? P(t?.staff_first_at) : P(r.analyzed_msg_ts);
    if (!Number.isFinite(base)) return [];
    const until = base + SPLIT_LINES.laterHours * 3_600_000;
    const ps = (pressByConv.get(r.conversation_id) ?? []).filter((p) => { const at = P(p.created_at); return at > base && at <= until && !!p.aix_type; });
    return staffActionsOf(ps.map((p) => ({ aix_type: p.aix_type, check_pattern: p.check_pattern })), []);
  };

  const common = { rows: runs, nowMs, windowDays: DAYS, turnOf, laterOf, isTest: (c: string | null | undefined) => isTestConversation(c) };
  const now = shadowSplitOf({ ...common, replyScored: false });
  const fix = shadowSplitOf({ ...common, replyScored: true });
  console.log(`影の比べの分け（#1592・LLM 0・書かない）: 行 ${runs.length}・会話 ${convs.length}・番の控え ${[...turnsByConv.values()].reduce((x, a) => x + a.length, 0)}・押した AIX ${[...pressByConv.values()].reduce((x, a) => x + a.length, 0)}`);
  for (const [name, v] of [["今の採点", now], ["on＝返信 も採点した後（SHADOW_SCORE_REPLY_ON の後）", fix]] as Array<[string, SplitView]>) {
    console.log(`\n■ ${name}`);
    for (const l of shadowSplitLines(v, { top: TOP })) console.log(l);
    console.log(`  流れの点検の行の案: ${JSON.stringify(shadowSkewLine(v))}`);
  }
  // 今の物差し（shadowVerdictOf）の判定が、on＝返信 の行を採点に入れると変わる直し
  const key = (x: { switch_name: string; provider: string }) => `${x.switch_name}|${x.provider}`;
  const nowOld = new Map(now.oldVerdicts.map((x) => [key(x), x]));
  const fixSplit = new Map(fix.groups.map((g) => [key(g), g]));
  console.log("\n■ 今の物差しの判定の前と後（今の採点 → on＝返信 も採点）・分けた判定");
  for (const x of fix.oldVerdicts) {
    const b = nowOld.get(key(x)), g = fixSplit.get(key(x));
    console.log(`  ${x.switch_name}（${x.provider}）: ${b ? `${b.verdict}（近 ${b.closer}・遠 ${b.farther}）` : "-"} → ${x.verdict}（近 ${x.closer}・遠 ${x.farther}）｜分けた判定 ${g && g.comparable ? g.verdict : "-"}`);
  }
  const errs = [...now.errors.map((e) => `今: ${e}`), ...fix.errors.map((e) => `後: ${e}`)];
  if (JSON_OUT) writeFileSync(JSON_OUT, JSON.stringify({ at: new Date(nowMs).toISOString(), days: DAYS, now, fix, errors: errs }, null, 1));
  if (errs.length) { console.error(`自己点検の外れ ${errs.length}: ${errs.slice(0, 10).join(" / ")}`); process.exit(1); }
  console.log("\n自己点検 ok");
}

if (require.main === module) main().catch((e) => fail(e instanceof Error ? e.message : String(e)));
