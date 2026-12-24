// scripts/audit-rule-vs-brain.ts — 毎晩: 古い決め打ち（判断の段）と最終の点検の決まりを、今のブレインの答えと並べ、実際の一手にどちらが合ったかを30日で数える（台帳 #1644）
//
// 2026-12-24 作業員W2（統括役の頼み・数え方は scripts/lib/rule-vs-brain.ts）。読むだけ＋（--write の時）quality_daily に1行と、下げの候補を台帳に（同じ題の開いた行があれば足さない）。
//   読む物（重い読み＝夜 22時〜8時だけ・昼は --force が無いと止まる）: brain_decision_logs（30日・digest は la だけ）・その会話の messages（本文は読まない）と aix_usage_logs・
//     line_watch_turns（30日・下書きと送った文と最終の点検の消した文）。LLM 0回・費用0。会話 id は頭8字だけ・文は出力に出さない。
//   書く物: <exam-cache>/rule-vs-brain/<晩の鍵>.json（表）・quality_daily rule_vs_brain（value＝候補の数・n＝ぶつかった番・detail に上位の表）・work_items（候補・origin=found_gap・todo）
//   止める: RULE_VS_BRAIN_LEDGER=off（台帳に足さない・表と quality_daily は書く）
// 実行: npx tsx --env-file=.env.local scripts/audit-rule-vs-brain.ts [--days=30] [--write] [--no-fc] [--force] [--json-out=<道>]
import { createClient } from "@supabase/supabase-js";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isTestConversation } from "../app/lib/test-conversations";
import { examCacheRoot } from "./lib/llm-cassette";
import { nightKeyOf } from "./lib/exam-night-jobs";
import {
  lastPerTurn, actOf, staffMoveOf, tallyDecisions, tallyFinalCheck, demoteCandidates, candidateTitle, tableProblems,
  type DecisionRowLite, type MsgLite, type AixLite, type FcTurnLite,
} from "./lib/rule-vs-brain";

const argv = process.argv.slice(2);
const flag = (k: string) => argv.includes(`--${k}`);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const DAYS = Number(arg("days", "30")) || 30;
type Row = Record<string, unknown>;

async function main() {
  const jstHour = new Date(Date.now() + 9 * 3_600_000).getUTCHours();
  if (jstHour >= 9 && jstHour < 22 && !flag("force")) { console.log(`重い読み（${DAYS}日の判断・発言・見張りの番）は夜 22時〜8時だけ（今 ${jstHour}時）。昼に回す時は --force`); return; }
  const key = String(process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();
  if (!key) { console.log("サーバーの鍵（SUPABASE_SERVICE_ROLE_KEY）が無い＝読めない（RLS）"); process.exitCode = 1; return; }
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", key, { auth: { persistSession: false } });
  const since = new Date(Date.now() - DAYS * 86_400_000).toISOString();
  const pages = async (q: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>, cap = 200_000): Promise<Row[]> => {
    const out: Row[] = [];
    for (let from = 0; from < cap; from += 1000) {
      const { data, error } = await q(from, from + 999);
      if (error) throw new Error(error.message);
      const rows = (data ?? []) as Row[];
      out.push(...rows);
      if (rows.length < 1000) break;
    }
    return out;
  };

  // ① 判断の段
  const dec = (await pages((f, t) => sb.from("brain_decision_logs").select("conversation_id, created_at, analyzed_msg_ts, decision_source, suggested_action, la:digest->>la").gte("created_at", since).order("created_at").range(f, t)))
    .filter((r) => !isTestConversation(String(r.conversation_id))) as unknown as DecisionRowLite[];
  const clash = lastPerTurn(dec).filter((r) => r.la != null && actOf(r.la) !== actOf(r.suggested_action));
  const cids = [...new Set(clash.map((r) => r.conversation_id))];
  const msgs = new Map<string, MsgLite[]>(), aix = new Map<string, AixLite[]>();
  const push = <T,>(m: Map<string, T[]>, k: string, v: T) => { const a = m.get(k); if (a) a.push(v); else m.set(k, [v]); };
  for (let i = 0; i < cids.length; i += 50) {
    const p = cids.slice(i, i + 50);
    const [m, a] = await Promise.all([
      pages((f, t) => sb.from("messages").select("conversation_id, sender, created_at, is_aix_generated, staff_writer").in("conversation_id", p).gte("created_at", since).order("created_at").range(f, t)),
      pages((f, t) => sb.from("aix_usage_logs").select("conversation_id, aix_type, created_at").in("conversation_id", p).gte("created_at", since).order("created_at").range(f, t)),
    ]);
    for (const x of m) push(msgs, String(x.conversation_id), x as unknown as MsgLite);
    for (const x of a) push(aix, String(x.conversation_id), x as unknown as AixLite);
  }
  const decT = tallyDecisions(clash, (r) => staffMoveOf(Date.parse(r.created_at), msgs.get(r.conversation_id) ?? [], aix.get(r.conversation_id) ?? []));

  // ② 最終の点検の段
  let fcT: ReturnType<typeof tallyFinalCheck> = [];
  let fcTurns = 0;
  if (!flag("no-fc")) {
    const lw = await pages((f, t) => sb.from("line_watch_turns").select("id, conversation_id, draft_last, staff_texts, fcr:final_check->confidence->fc_removed").gte("customer_turn_at", since).not("draft_last", "is", null).not("final_check->confidence->fc_removed", "is", null).order("id").range(f, t)); // 消した文のある番だけ（夜の読みを軽く）
    const turns: FcTurnLite[] = [];
    for (const r of lw) {
      if (isTestConversation(String(r.conversation_id))) continue;
      const e = ((r.fcr as { e?: unknown } | null)?.e ?? []) as FcTurnLite["removed"];
      if (!Array.isArray(e) || !e.length) continue;
      const st = (Array.isArray(r.staff_texts) ? r.staff_texts : []) as Array<{ text?: string; burst?: boolean }>;
      const pick = st.filter((x) => x.burst === true);
      turns.push({ id: Number(r.id), draft: String(r.draft_last ?? ""), sent: (pick.length ? pick : st.slice(0, 1)).map((x) => String(x.text ?? "")).join("\n"), removed: e });
    }
    fcTurns = turns.length;
    fcT = tallyFinalCheck(turns);
  }

  const cands = demoteCandidates(decT, fcT);
  const problems = tableProblems(decT, fcT, cands);
  const night = nightKeyOf(Date.now());
  console.log(`■ 古い決め打ちとブレイン（#1644・${DAYS}日）: 判断 ${dec.length}・ぶつかった番 ${clash.length}（${cids.length}会話）・最終の点検で消した番 ${fcTurns}`);
  console.log(`  判断の段（家族(細かい型) | ぶつかった | 決め打ちが合う | ブレインが合う | どちらでもない | 何もせず | 竹内さん本人 決め打ち・ブレイン）`);
  for (const t of decT.slice(0, 30)) console.log(`  - ${t.key}${t.ledger ? `［${t.ledger.split(" ")[0]}］` : "［台帳に無い］"} | ${t.diff} | ${t.ruleOk} | ${t.brainOk} | ${t.neither} | ${t.nothing} | ${t.tk.ruleOk}・${t.tk.brainOk}`);
  console.log(`  最終の点検（決まりのコード | 消した番 | 判定 | 送った文から消えた＝決まりが合う | 残った＝ブレインの文が合う | 中間）`);
  for (const f of fcT.slice(0, 30)) console.log(`  - ${f.code}${f.ledger ? `［${f.ledger.split(" ")[0]}］` : ""} | ${f.turns} | ${f.judged} | ${f.right} | ${f.wrong} | ${f.unsure}`);
  console.log(`  下げの候補 ${cands.length}${cands.length ? `: ${cands.map((c) => `${c.key}（ブレイン ${c.brain} 対 ${c.rule}）`).join("・")}` : ""}`);
  if (problems.length) console.log(`  ⚠ 表の自己点検: ${problems.join("／")}`);

  const outPath = arg("json-out") || join(examCacheRoot(), "rule-vs-brain", `${night}.json`);
  mkdirSync(join(outPath, ".."), { recursive: true });
  writeFileSync(outPath, JSON.stringify({ at: new Date().toISOString(), night, days: DAYS, decisions: dec.length, clash: clash.length, fcTurns, decT, fcT, cands, problems }, null, 1));
  console.log(`  表: ${outPath}`);
  if (!flag("write")) { console.log("  （--write で quality_daily と台帳に書く）"); return; }

  const day = night;
  const compact = (t: (typeof decT)[number]) => ({ k: t.key, l: t.ledger?.split(" ")[0] ?? null, d: t.diff, r: t.ruleOk, b: t.brainOk, x: t.neither, z: t.nothing, tr: t.tk.ruleOk, tb: t.tk.brainOk });
  const { error: qe } = await sb.from("quality_daily").upsert({
    day, metric: "rule_vs_brain", scope: "all", value: cands.length, n: clash.length,
    detail: { days: DAYS, decisions: dec.length, fcTurns, dec: decT.slice(0, 40).map(compact), fc: fcT.slice(0, 40).map((f) => ({ c: f.code, l: f.ledger?.split(" ")[0] ?? null, t: f.turns, j: f.judged, r: f.right, w: f.wrong, u: f.unsure })), cands: cands.map((c) => ({ kind: c.kind, key: c.key, brain: c.brain, rule: c.rule })), problems },
    source: "scripts/audit-rule-vs-brain.ts（作業員W2・#1644）",
  }, { onConflict: "day,metric,scope" });
  console.log(qe ? `  quality_daily に書けない（${qe.message}）` : `  quality_daily rule_vs_brain（${day}）: 候補 ${cands.length}・ぶつかった番 ${clash.length}`);
  if (String(process.env.RULE_VS_BRAIN_LEDGER ?? "").trim().toLowerCase() === "off" || !cands.length) return;
  const titles = cands.map(candidateTitle);
  const { data: open, error: oe } = await sb.from("work_items").select("id, title").in("title", titles).not("stage", "in", "(done,dropped)");
  if (oe) { console.log(`  台帳を読めない（${oe.message}）＝候補を足さない`); return; }
  const have = new Set(((open ?? []) as Array<{ title: string }>).map((r) => r.title));
  for (const c of cands) {
    const title = candidateTitle(c);
    if (have.has(title)) continue;
    const row = { title, area: "ブレイン", origin: "found_gap", stage: "todo", owner: null, priority: 2, requested_at: new Date().toISOString(),
      next_step: `${c.why}。下げる前に: ①その決め打ちの家族を材料に下げる直し（override-demote の型）②悪化0の試験（その番の問題＋守り）③竹内さん本人の番で逆でないか。表 ${outPath.split(/[\\/]/).pop()}`,
      kb_ids: ["9eb6aa9c"], quality_target: "返信・AIX の一致（決め打ちの上書きの外れを減らす）" };
    const { data, error } = await sb.from("work_items").insert(row).select("id").single();
    if (error) { console.log(`  台帳に足せない（${error.message}）`); continue; }
    await sb.from("work_item_events").insert({ item_id: (data as { id: number }).id, from_stage: null, to_stage: "todo", actor: "audit-rule-vs-brain", note: "#1644 の毎晩の表から（ブレインの方が実際に合う決まり）" });
    console.log(`  台帳に足した #${(data as { id: number }).id}: ${title}`);
  }
}

if (/audit-rule-vs-brain\.ts$/.test(process.argv[1] ?? "")) main().catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exitCode = 1; });
