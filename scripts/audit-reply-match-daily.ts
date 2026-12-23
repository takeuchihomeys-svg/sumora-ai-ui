// scripts/audit-reply-match-daily.ts — 返信の一致の毎日の物差し（竹内さん本人の返信の番・30日と90日・LLM 0）
// 2026-12-03 作業員L 2代目（竹内さん 12/03「つくる」・統括役の頼み）: 計算は scripts/lib/reply-match-daily.ts（見張り line_watch_turns が付けた判定を数えるだけ）
// 実行:
//   npx tsx --env-file=.env.local scripts/audit-reply-match-daily.ts                # 30日と90日を数えて出すだけ（読むのは竹内さんの番の行だけ・約700行/90日）
//   … --days=3 --windows=3                                                         # 昼の少しだけの確かめ（直近3日）
//   … --conv=dd34f5b0 --days=90                                                    # 1つの会話だけ（YUMA 等・テストの会話も数える）
//   … --write                                                                      # 毎朝の1枚の一番上の1行（exam-cache/reply-match.json）
//   … --qd                                                                         # quality_daily に reply_turn:* を書く（夜 JST 22時〜翌9時だけ・scope=all）
//   … --show=material|scene|aix_as_reply|unclassified                             # その元の外れの番を並べる（目で読む）
import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fetchAllRowsResult } from "./lib/fetch-all-rows";
import { classifyTurn, tallyReplyMatch, replyMatchRows, replyMatchMorningLine, CAUSE_JA, EDIT_JA, type WatchTurn, type Cause } from "./lib/reply-match-daily";
import { isTestConversation, isNoLineTestConversation } from "../app/lib/test-conversations";
import { examCacheRoot } from "./lib/llm-cassette";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const flag = (k: string) => process.argv.includes(`--${k}`);
const windows = (arg("windows") ?? "30,90").split(",").map(Number).filter((n) => n > 0);
const days = Number(arg("days") ?? Math.max(...windows));
const conv = arg("conv") ?? "";
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "", { auth: { persistSession: false } });
const jstHour = () => new Date(Date.now() + 9 * 3_600_000).getUTCHours();
const jstDay = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);

async function main() {
  const now = Date.now();
  const since = new Date(now - days * 86_400_000).toISOString();
  // 読むのは竹内さんの番の行だけ（verdict_detail.staff_writer＝takeuchi）。1つの会話の時はその会話の全部
  const { data, error } = await fetchAllRowsResult<WatchTurn>((f, t) => {
    // 2026-12-23 W1: customer_last_at は REPLY_MATCH_BURST_ROUTE（既定 off）の「内覧の挨拶だけの番」の線に使う
    let q = sb.from("line_watch_turns").select("conversation_id, customer_turn_at, customer_last_at, conv_status, verdict, verdict_detail, brain_reply_mode, brain_action, scene_key, draft_last, staff_texts, staff_aix").gte("customer_turn_at", since).not("verdict", "is", null);
    q = conv ? q.like("conversation_id", `${conv}%`) : q.eq("verdict_detail->>staff_writer", "takeuchi");
    return q.order("id").range(f, t);
  }, { label: "line_watch_turns" });
  if (error) throw new Error(error.message);
  const rows = data ?? [];
  const isTest = conv ? () => false : (c: string) => isTestConversation(c) || isNoLineTestConversation(c);
  const ts = windows.map((w) => tallyReplyMatch(rows, w, now, isTest));
  console.log(`読んだ: line_watch_turns ${rows.length}行（${days}日・${conv ? `会話 ${conv}` : "竹内さんの番"}）・LLM 0`);
  for (const t of ts) {
    console.log(`\n── ${t.days}日: 竹内さんの番 ${t.takeuchi}（外した ${t.takeuchi - t.scope}: ${Object.entries(t.skipped).map(([k, v]) => `${k} ${v}`).join("・") || "なし"}）・数える ${t.scope}`);
    console.log(`  返信の一致: ${t.replyRate ?? "—"}%（${t.replyMatch}/${t.replyTurns}・竹内さんの返信の番で AI も返信・中身が一致）`);
    console.log(`  ① 判断の一致: ${t.judgeRate ?? "—"}%（${t.judgeMatch}/${t.scope}）・AI は AIX で竹内さんは返信 ${t.aixWhenReply}・竹内さんは AIX で AI は返信 ${t.aixAsReply}`);
    console.log(`  ② 中身の一致: ${t.contentRate ?? "—"}%（一致 ${t.content.match}・一部違う ${t.content.partial}・別の事 ${t.content.different}／${t.contentN}）`);
    console.log(`  ③ 直しの量: ${(["asis", "minor", "major", "unused"] as const).map((k) => `${EDIT_JA[k]} ${t.editRate[k] ?? "—"}%（${t.edit[k]}）`).join("・")}・下書きなし ${t.edit.no_draft}`);
    console.log(`  ④ 外れ ${t.misses}: ${(Object.keys(CAUSE_JA) as Cause[]).map((k) => `${CAUSE_JA[k]} ${t.causes[k]}`).join("・")}`);
    // 2026-12-03 統括役の頼み: 元ごとに場面の組（どの場面で AI は何をし、竹内さんは何をしたか）を多い順に
    const pairCause = (arg("pairs") ?? "scene") as Cause | "all";
    for (const k of (pairCause === "all" ? (Object.keys(CAUSE_JA) as Cause[]) : [pairCause])) {
      const list = t.pairs[k] ?? [];
      if (!list.length) continue;
      const kinds = t.pairKinds[k] ?? [];
      console.log(`  ④ ${CAUSE_JA[k]} の型（${t.causes[k]}番・${kinds.length}型・多い順）`);
      for (const p of kinds) console.log(`    ${String(p.n).padStart(2)}  ${p.pair}`);
      console.log(`  ④ ${CAUSE_JA[k]} の場面の組（${t.causes[k]}番・${list.length}組・多い順）`);
      for (const p of list.slice(0, Number(arg("pairs-top") ?? 15))) console.log(`    ${String(p.n).padStart(2)}  ${p.pair}（例 ${p.examples.map((e) => e.slice(0, 19)).join("・")}）`);
    }
  }
  const show = arg("show") as Cause | undefined;
  if (show) {
    const w = Math.min(...windows);
    const hit = rows.filter((r) => Date.parse(r.customer_turn_at) >= now - w * 86_400_000).map((r) => ({ r, c: classifyTurn(r, isTest) })).filter((x) => x.c.writerTakeuchi && !x.c.skip && x.c.cause === show);
    console.log(`\n── ${CAUSE_JA[show]}（${w}日・${hit.length}番・会話の頭8字＠番の時刻）`);
    for (const { r, c } of hit.slice(0, 20)) {
      const vd = (r.verdict_detail ?? {}) as Record<string, unknown>;
      console.log(`  ${c.key}｜AI ${c.aiRoute}・竹内さん ${c.staffRoute}・${r.verdict}・理由 ${vd.reason ?? "-"}・足りない ${JSON.stringify(vd.missing_acts ?? [])}・竹内さんだけの事実 ${JSON.stringify((vd.facts as { staffOnly?: unknown })?.staffOnly ?? [])}`);
    }
  }
  const t30 = ts.find((t) => t.days === 30) ?? ts[0], t90 = ts.find((t) => t.days === 90) ?? null;
  const morning = replyMatchMorningLine(t30, t90 && t90 !== t30 ? t90 : null);
  console.log(`\n${morning}`);
  if (flag("write") && !conv) { const f = join(examCacheRoot(), "reply-match.json"); writeFileSync(f, JSON.stringify({ at: new Date().toISOString(), morning, tallies: ts }, null, 1)); console.log(`書いた: ${f}`); }
  if (flag("qd")) {
    if (conv) console.log("会話を絞った時は quality_daily に書かない");
    else if (jstHour() >= 9 && jstHour() < 22) console.log("quality_daily は夜だけ書く（今は昼・書かない）");
    else {
      const rowsQ = replyMatchRows(ts, jstDay(now));
      const { error: e2 } = await sb.from("quality_daily").upsert(rowsQ, { onConflict: "day,metric,scope" });
      if (e2) { console.error(`quality_daily に書けない: ${e2.message}`); process.exitCode = 1; } else console.log(`書いた: quality_daily ${rowsQ.length}行（${jstDay(now)}）`);
    }
  }
}
main().catch((e) => { console.error(e); process.exitCode = 1; });
