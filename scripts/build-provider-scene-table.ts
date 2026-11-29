// scripts/build-provider-scene-table.ts — 場面ごとの切り替えの表の案を出す（台帳 #670・作業員L・2026-11-30・読むだけ・LLM なし）
//   影の比べ（provider_shadow_logs のブレインの行）と、同じ会話で影の直前に作られた Claude の判断（brain_decision_logs）を組にし、
//   スタッフの実際（matched・actual_aix_type）と合ったかを場面（scene_key）ごとに数え、app/lib/provider-scene-table.ts の線で次の段の案を出す。
//   書く物: <exam-cache>/provider-scene-table.json（案だけ）。rollout_overrides は書かない（段の表を本番に使うスイッチはまだ無い）。
//   実行: npx tsx --env-file=.env.local scripts/build-provider-scene-table.ts [--days=14] [--json=<出力>]
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { examCacheRoot } from "./lib/llm-cassette";
import { shadowBrainAnswerOf, staffTruthOf, scenePairOf, sceneStatsOf, nextSceneStage, type ScenePair, type SceneStage, type BrainAnswer } from "../app/lib/provider-scene-table";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const PAIR_WINDOW_MS = 10 * 60_000; // 影は Claude の判断の後すぐ（同じ呼び出しの裏）＝前後10分の一番近い判断と組にする

(async () => {
  const days = Number(arg("days", "14")) || 14;
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
  const { data: sh, error } = await sb.from("provider_shadow_logs").select("conversation_id, action, model, output, ok, created_at")
    .in("action", ["brain_full", "brain_fresh"]).eq("ok", true).gte("created_at", since).order("created_at", { ascending: true }).limit(5000);
  if (error) throw new Error(error.message);
  const shadows = (sh ?? []) as Array<{ conversation_id: string | null; action: string; model: string; output: string; created_at: string }>;
  const convs = [...new Set(shadows.map((s) => s.conversation_id).filter((x): x is string => !!x))];
  const logs: Array<{ conversation_id: string; created_at: string; scene_key: string | null; suggested_reply_mode: string | null; suggested_action: string | null; matched: boolean | null; actual_aix_type: string | null }> = [];
  for (let k = 0; k < convs.length; k += 100) {
    const { data } = await sb.from("brain_decision_logs").select("conversation_id, created_at, scene_key, suggested_reply_mode, suggested_action, matched, actual_aix_type")
      .in("conversation_id", convs.slice(k, k + 100)).gte("created_at", since).limit(10000);
    logs.push(...((data ?? []) as typeof logs));
  }
  const pairs: ScenePair[] = [];
  let noLog = 0, unread = 0, noTruth = 0;
  for (const s of shadows) {
    const t = Date.parse(s.created_at);
    const near = logs.filter((l) => l.conversation_id === s.conversation_id && Math.abs(Date.parse(l.created_at) - t) <= PAIR_WINDOW_MS)
      .sort((a, b) => Math.abs(Date.parse(a.created_at) - t) - Math.abs(Date.parse(b.created_at) - t))[0];
    if (!near) { noLog++; continue; }
    const shadow = shadowBrainAnswerOf(s.output);
    if (!shadow) { unread++; continue; }
    const claude: BrainAnswer = near.suggested_reply_mode === "aix" ? { mode: "aix", action: near.suggested_action } : { mode: "reply", action: null };
    const truth = staffTruthOf(near);
    if (!truth) { noTruth++; continue; }
    const p = scenePairOf({ scene: near.scene_key, at: s.created_at, shadow, claude, truth });
    if (p) pairs.push(p);
  }
  const stats = sceneStatsOf(pairs);
  const cur: SceneStage = "claude"; // 今はどの場面も Claude（段の表を本番に使うスイッチはまだ無い）
  const moves = stats.map((st) => nextSceneStage(st, cur));
  console.log(`### 場面ごとの切り替えの表（案・${days}日・影 ${shadows.length}行・組 ${pairs.length}・判断なし ${noLog}・影が読めない ${unread}・実際がまだ ${noTruth}）`);
  if (!moves.length) console.log("- 比べがまだ無い（PROVIDER_SHADOW の記録が貯まってから）");
  for (const m of moves) console.log(`- ${m.scene}: ${m.from} → ${m.to}（${m.why}）`);
  const out = arg("json", join(examCacheRoot(), "provider-scene-table.json"));
  writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), days, shadows: shadows.length, pairs: pairs.length, noLog, unread, noTruth, moves }, null, 1));
  console.log(`→ ${out}`);
  process.exitCode = 0;
})().catch((e) => { console.error(e); process.exitCode = 1; });
