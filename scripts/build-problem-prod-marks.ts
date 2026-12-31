// scripts/build-problem-prod-marks.ts — 試験の問題ごとの「本番のその番の印・場面」を置き場に書く（台帳 #1587・作業員W2・2026-12-24）
//   竹内さん 12/24 の決め（KB e6103ed5）・統括役の診断（4579727a）: 効く問題と守りを、連携の地図（部品→印）と本番の印から作る。
//   読む物: scripts/brain-exam/spec.json（id・conv・at・watch だけ）・DB の line_watch_turns（問題の会話の番の id・お客様の最後の通の時刻・場面 scene_key・判断の id）・
//     brain_decision_logs（digest の mtk だけ）。書く物: <exam-cache>/problem-prod-marks.json（問題 id → 番の id・場面・印・新しい問題の候補の数。会話の id・文は書かない）
//   軽い読み（問題の会話 約200 の番・判断は id で引く・直近 days 日の番 約700）。LLM なし・費用0・DB に書かない。読むのは build-exam-foundation（ファイルだけ）
// 実行: npx tsx --env-file=.env.local scripts/build-problem-prod-marks.ts [--days=30] [--dry]
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { examCacheRoot } from "./lib/llm-cassette";
import { SWITCH_REACH } from "./lib/exam-switch-reach";
import { SWITCH_TARGET_MARK, writerMarkTable } from "./lib/exam-snapshot-need";
import { matchProblemTurns, decisionAfter, marksList, prodCandidates, type ProdProblemIn, type ProdTurnIn, type ProdMarksFile, type ProdMark } from "./lib/exam-prod-marks";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const days = Number(arg("days", "30")) || 30;
/** digest.mtk が書かれ始めた日（11月の判断 1,479 行のうち mtk は 107 行＝11/26 から） */
const MTK_SINCE = "2026-11-26T00:00:00Z";
const chunks = <T>(xs: readonly T[], n: number): T[][] => { const out: T[][] = []; for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n)); return out; };

(async () => {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
  const raw = JSON.parse(readFileSync(join(process.cwd(), "scripts", "brain-exam", "spec.json"), "utf8")) as unknown;
  const spec = (Array.isArray(raw) ? raw : ((raw as { problems?: unknown[] }).problems ?? Object.values(raw as Record<string, unknown>))) as ProdProblemIn[];
  const probs = spec.filter((p) => p.id && p.conv && p.at).map((p) => ({ id: p.id, conv: p.conv, at: p.at, watch: p.watch ?? null }));
  const convs = [...new Set(probs.map((p) => String(p.conv)))];
  // ① 問題の会話の番（会話ごとに引く）
  const turns: ProdTurnIn[] = [];
  for (const cs of chunks(convs, 40)) {
    for (let from = 0; from < 20000; from += 1000) {
      const { data, error } = await sb.from("line_watch_turns").select("id, conversation_id, customer_last_at, scene_key, decision_id").in("conversation_id", cs).order("id").range(from, from + 999);
      if (error) throw new Error(`line_watch_turns: ${error.message}`);
      turns.push(...((data ?? []) as ProdTurnIn[]));
      if ((data ?? []).length < 1000) break;
    }
  }
  const matched = matchProblemTurns(probs, turns);
  // ② 番の判断の印（判断の id で引く）
  const mtkOf = new Map<string, string | null>();
  const decIds = [...new Set([...matched.values()].map((m) => m.turn.decision_id).filter((x): x is string => !!x))];
  for (const ids of chunks(decIds, 100)) {
    const { data, error } = await sb.from("brain_decision_logs").select("id, mtk:digest->>mtk").in("id", ids);
    if (error) throw new Error(`brain_decision_logs: ${error.message}`);
    for (const d of (data ?? []) as unknown as Array<{ id: string; mtk: string | null }>) mtkOf.set(d.id, d.mtk);
  }
  // ③ 番が無い・番に判断が付いていない問題は、同じ会話で at の後 10分以内の最初の判断（印のある 11/26 以降だけ）
  const problems: Record<string, ProdMark> = {};
  const rest = probs.filter((p) => { const m = matched.get(p.id); return (!m || !m.turn.decision_id) && String(p.at) >= MTK_SINCE; });
  const decByConv = new Map<string, Array<{ id: string; created_at: string; mtk: string | null }>>();
  for (const cs of chunks([...new Set(rest.map((p) => String(p.conv)))], 40)) {
    // 2026-12-25 統括役（合流・supabase-limit-guard）: limit(5000) は1回 1,000行で静かに切れる＝①と同じく 1,000行ずつ回して読む（5,000行まで）
    for (let from = 0; from < 5000; from += 1000) {
      const { data, error } = await sb.from("brain_decision_logs").select("id, conversation_id, created_at, mtk:digest->>mtk").in("conversation_id", cs).gte("created_at", MTK_SINCE).order("created_at").order("id").range(from, from + 999);
      if (error) throw new Error(`brain_decision_logs(会話): ${error.message}`);
      for (const d of (data ?? []) as unknown as Array<{ id: string; conversation_id: string; created_at: string; mtk: string | null }>) { const xs = decByConv.get(d.conversation_id) ?? []; xs.push(d); decByConv.set(d.conversation_id, xs); }
      if ((data ?? []).length < 1000) break;
    }
  }
  for (const p of probs) {
    const m = matched.get(p.id);
    if (m?.turn.decision_id && mtkOf.has(m.turn.decision_id)) { problems[p.id] = { watch: Number(m.turn.id), sceneKey: m.turn.scene_key, marks: marksList(mtkOf.get(m.turn.decision_id)), via: m.via }; continue; }
    const d = String(p.at) >= MTK_SINCE ? decisionAfter(p.at, decByConv.get(String(p.conv)) ?? []) : null;
    if (m || d) problems[p.id] = { watch: m ? Number(m.turn.id) : null, sceneKey: m?.turn.scene_key ?? null, marks: d ? marksList(d.mtk) : null, via: d ? "decision_time" : m!.via };
  }
  // ④ 新しい問題の候補: 直近 days 日の番のうち、問題になっていない番で、部品の印（手の印）が立った番の数を場面ごとに
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const recent: Array<{ id: number; scene_key: string | null; decision_id: string | null }> = [];
  for (let from = 0; from < 20000; from += 1000) {
    const { data, error } = await sb.from("line_watch_turns").select("id, scene_key, decision_id").gte("customer_last_at", since).order("id").range(from, from + 999);
    if (error) throw new Error(`line_watch_turns(直近): ${error.message}`);
    recent.push(...((data ?? []) as typeof recent));
    if ((data ?? []).length < 1000) break;
  }
  const rIds = [...new Set(recent.map((t) => t.decision_id).filter((x): x is string => !!x && !mtkOf.has(x)))];
  for (const ids of chunks(rIds, 100)) {
    const { data, error } = await sb.from("brain_decision_logs").select("id, mtk:digest->>mtk").in("id", ids);
    if (error) throw new Error(`brain_decision_logs(直近): ${error.message}`);
    for (const d of (data ?? []) as unknown as Array<{ id: string; mtk: string | null }>) mtkOf.set(d.id, d.mtk);
  }
  const hand = new Set<string>([...Object.values(SWITCH_REACH as Record<string, { mark?: string }>).map((v) => v.mark).filter((x): x is string => !!x), ...Object.values(SWITCH_TARGET_MARK), ...Object.values(writerMarkTable())]);
  const used = new Set(Object.values(problems).map((p) => p.watch).filter((x): x is number => x != null));
  const candidates = prodCandidates(recent.map((t) => ({ id: Number(t.id), scene_key: t.scene_key, marks: t.decision_id ? marksList(mtkOf.get(t.decision_id)) : null })), used, hand);
  const out: ProdMarksFile = { v: 1, at: new Date().toISOString(), days, problems, candidates, note: "問題 id → 本番の番（watch）・場面（scene_key）・印（digest.mtk）。会話の id・文は書かない。candidates は問題になっていない番の数だけ（申込以降は外す）" };
  const P = Object.values(problems);
  console.log(`本番の印: 問題 ${probs.length}・番に結べた ${matched.size}（watch ${[...matched.values()].filter((m) => m.via === "watch").length}・時刻 ${[...matched.values()].filter((m) => m.via === "time").length}）・印あり ${P.filter((p) => p.marks).length}（判断の時刻で拾った ${P.filter((p) => p.via === "decision_time").length}）・場面あり ${P.filter((p) => p.sceneKey).length}｜直近${days}日の番 ${recent.length}・候補の印 ${Object.keys(candidates).length}`);
  if (!argv.includes("--dry")) { const f = join(examCacheRoot(), "problem-prod-marks.json"); writeFileSync(f, JSON.stringify(out)); console.log(`書いた: ${f}`); }
})().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
