// scripts/exam-problem-candidates.ts — 前の日の本番の外れ（竹内さん本人の番でブレインと合わなかった番）を試験の問題の候補にする
//
// 2026-12-01 作業員C（統括役の頼み・竹内さん「質上げていくための仕組があれば取り入れて強化」）: 晩の費用0の仕事（読むだけ・LLM なし）。
//   源: line_watch_turns（照らし・竹内さんの番で道／AIX の種類／中身が違った番）＋ brain_decision_logs（matched=false・押した AIX がある番・後の通の書き手が竹内さんだけ）
//   外す: テスト用の会話・申込の門（turnApplicationReason＝申込の記録の後の番）・spec にもう同じ番がある物（同じ会話で2時間以内）
//   書く: <exam-cache>/problem-candidates-<JST の日>.json（会話の id8・時刻・場面・ブレインの道・正解の一手の案だけ・本文は出さない）
//   足すのは作業員C が朝に会話を読んで正解を決めてから（brain-exam-add --add-batch・申込の書類の手前で切る門はそこでもう一度通る）
//   実行: npx tsx --env-file=.env.local scripts/exam-problem-candidates.ts [--days=1] [--out=<json>] [--dry]
import { createClient } from "@supabase/supabase-js";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { isTestConversation } from "../app/lib/test-conversations";
import { loadTurnApplicationRecords } from "../app/lib/turn-application-gate-server";
import { turnApplicationReason } from "../app/lib/turn-application-gate";
import { candidateFromWatch, candidateFromDecision, dedupeCandidates, jstPrevDayRange, type Candidate, type WatchRow } from "./lib/exam-problem-candidates";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", (process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) ?? "");

(async () => {
  const { day, from, to } = jstPrevDayRange(Date.now(), Number(arg("days", "1")));
  const cands: Candidate[] = [];
  // ① 照らし
  const { data: w, error: we } = await sb.from("line_watch_turns").select("conversation_id, customer_turn_at, verdict, verdict_detail, brain_action, brain_reply_mode, scene_key")
    .gte("customer_turn_at", from).lt("customer_turn_at", to).limit(2000);
  if (we) throw new Error(`line_watch_turns: ${we.message}`);
  for (const r of (w ?? []) as WatchRow[]) { const c = candidateFromWatch(r); if (c) cands.push(c); }
  // ② 判断の記録（matched=false）。番＝その判断の前の最後のお客様の通・書き手はその番の後 2時間の内のこちらの通
  const { data: b, error: be } = await sb.from("brain_decision_logs").select("conversation_id, created_at, suggested_action, suggested_reply_mode, actual_aix_type, matched, scene_key")
    .gte("created_at", from).lt("created_at", to).eq("matched", false).limit(2000);
  if (be) throw new Error(`brain_decision_logs: ${be.message}`);
  for (const r of (b ?? []) as Array<{ conversation_id: string; created_at: string; suggested_action: string | null; suggested_reply_mode: string | null; actual_aix_type: string | null; matched: boolean | null; scene_key: string | null }>) {
    if (!r.actual_aix_type || isTestConversation(r.conversation_id)) continue;
    const { data: lc } = await sb.from("messages").select("created_at").eq("conversation_id", r.conversation_id).eq("sender", "customer").lte("created_at", r.created_at).order("created_at", { ascending: false }).limit(1);
    const turnAt = (lc?.[0] as { created_at?: string } | undefined)?.created_at;
    if (!turnAt) continue;
    const { data: nx } = await sb.from("messages").select("sender, staff_writer, created_at").eq("conversation_id", r.conversation_id).gt("created_at", turnAt).lt("created_at", new Date(Date.parse(turnAt) + 2 * 3600_000).toISOString()).order("created_at").limit(12);
    const seq = (nx ?? []) as Array<{ sender: string; staff_writer: string | null }>;
    let e = 0; while (e < seq.length && seq[e].sender !== "customer") e++;
    const writers = [...new Set(seq.slice(0, e).map((m) => m.staff_writer).filter((x): x is string => !!x))];
    const c = candidateFromDecision({ ...r, turn_at: turnAt, writers });
    if (c) cands.push(c);
  }
  // ③ 外す: テスト用の会話・spec にある番・申込の門
  const specFile = "scripts/brain-exam/spec.json";
  const spec = existsSync(specFile) ? (JSON.parse(readFileSync(specFile, "utf8")) as Array<{ conv: string; at: string }>) : [];
  const uniq = dedupeCandidates(cands.filter((c) => !isTestConversation(c.conv)), spec);
  const kept: Candidate[] = []; const gated: Array<{ conv8: string; at: string; reason: string }> = [];
  for (const c of uniq) {
    const reason = turnApplicationReason(await loadTurnApplicationRecords(sb as never, c.conv), c.at);
    if (reason) { gated.push({ conv8: c.conv8, at: c.at, reason }); continue; }
    kept.push(c);
  }
  const out = { day, from, to, builtAt: new Date().toISOString(), counts: { found: cands.length, unique: uniq.length, gated: gated.length, kept: kept.length },
    candidates: kept.map(({ conv: _c, ...x }) => x), gated,
    how: "朝に作業員C が会話を読んで正解を決めてから brain-exam-add --add-batch で足す（申込の書類の手前で切る門はそこでもう一度通る）" };
  console.log(`問題の候補 ${day}: 外れ ${cands.length}・同じ番をまとめて ${uniq.length}・申込の門で外した ${gated.length}・候補 ${kept.length}`);
  for (const c of kept) console.log(`  ${c.conv8} ${c.at.slice(0, 16)} ${c.scene ?? "-"} ブレイン=${c.brain} 案=${c.proposal.join("|")}（${c.why}・${c.source}）`);
  if (!process.argv.includes("--dry")) {
    const f = arg("out") || join(examCacheRoot(), `problem-candidates-${day}.json`);
    writeFileSync(f, JSON.stringify(out, null, 1));
    console.log(`書いた: ${f}`);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
