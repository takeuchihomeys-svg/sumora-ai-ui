// scripts/build-provider-scene-table.ts — 場面ごとの切り替えの表の案を出す（台帳 #670・作業員L・2026-11-30・LLM なし）
//   ブレイン: 影の答え（provider_shadow_logs の brain_full・brain_fresh）と、同じ会話で前後10分の Claude の判断（brain_decision_logs）を組にし、
//     スタッフの実際（matched・actual_aix_type）と合ったかを場面（scene_key）ごとに数える。
//   書き手: 影の下書き（reply_generate）と、その番の Claude の下書き（line_watch_turns の draft_last）を、竹内さんの実送信（staff_texts）と
//     同じ読み（scripts/lib/exam-writer-match.matchDraft＝judgeTurn）で並べる。
//   今の段は rollout_overrides の PROVIDER_SCENE:<brain|writer>:<場面>（無ければ claude）。比べは今の段に変わった後の番だけで数える。
//   決め（統括役 11/30）: 上げるのは案だけ（朝の1枚に出して竹内さんに聞く）。戻すのだけ自動（--apply-back の時に rollout_overrides へ off を書く）。
//   書く物: <exam-cache>/provider-scene-table.json（朝の1枚が読む）。
//   実行: npx tsx --env-file=.env.local scripts/build-provider-scene-table.ts [--days=14] [--apply-back] [--json=<出力>]
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { examCacheRoot } from "./lib/llm-cassette";
import { matchDraft } from "./lib/exam-writer-match";
import { cleanDraft } from "../app/lib/line-watch-judge";
import { readShadowRows, readRowsInConvs, type SceneDb } from "./lib/provider-scene-reads";
import {
  shadowBrainAnswerOf, staffTruthOf, scenePairOf, writerScenePairOf, sceneStatsOf, nextSceneStage, sceneSwitchName, sceneOfSwitchName, sceneStageOfText, sceneNightPlan, sceneMorningLine,
  claudeSourceOf, sourceStatsOf,
  type ScenePair, type SceneStage, type SceneRoute, type SceneMove, type BrainAnswer,
} from "../app/lib/provider-scene-table";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const PAIR_WINDOW_MS = 10 * 60_000;
type Shadow = { conversation_id: string | null; action: string; output: string; created_at: string; /** 2026-11-30: お客様の番の時刻（無い古い行は null＝今までの時刻の組） */ turn_at?: string | null };

(async () => {
  const days = Number(arg("days", "14")) || 14;
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
  // 2026-12-26 作業員W1（統括役の頼み・台帳 #356）: 1,000行で静かに切れる読みを 1,000行ずつ最後まで（scripts/lib/provider-scene-reads）
  const db = sb as unknown as SceneDb;
  const sh = await readShadowRows<Shadow>(db, { since, actions: ["brain_full", "brain_fresh", "reply_generate", "reply_generate_claude"] });
  if (sh.error) throw new Error(sh.error);
  if (sh.truncated) console.warn(`⚠ 影の行が上限 5000 で止まった（古い順の 5000 行だけで数える）`);
  const shadows = sh.rows;
  const convs = [...new Set(shadows.map((s) => s.conversation_id).filter((x): x is string => !!x))];
  const inConvs = async <T>(table: string, cols: string, timeCol: string): Promise<T[]> => {
    const r = await readRowsInConvs<T>(db, { table, cols, timeCol, convs, since });
    if (r.errors || r.truncated) console.warn(`⚠ ${table}: 読めなかった組 ${r.errors}・上限で止めた組 ${r.truncated}`);
    return r.rows;
  };
  type Dlog = { conversation_id: string; created_at: string; scene_key: string | null; suggested_reply_mode: string | null; suggested_action: string | null; matched: boolean | null; actual_aix_type: string | null; decision_source: string | null };
  type Turn = { conversation_id: string; customer_turn_at: string; staff_first_at: string | null; scene_key: string | null; draft_last: string | null; staff_texts: Array<{ text?: string }> | null; brain_action: string | null; brain_reply_mode: string | null };
  const logs = convs.length ? await inConvs<Dlog>("brain_decision_logs", "conversation_id, created_at, scene_key, suggested_reply_mode, suggested_action, matched, actual_aix_type, decision_source", "created_at") : [];
  const turns = convs.length ? await inConvs<Turn>("line_watch_turns", "conversation_id, customer_turn_at, staff_first_at, scene_key, draft_last, staff_texts, brain_action, brain_reply_mode", "customer_turn_at") : [];

  const skip = { noLog: 0, unread: 0, noTruth: 0, noTurn: 0, na: 0 };
  const pairs: Record<SceneRoute, ScenePair[]> = { brain: [], writer: [] };
  for (const s of shadows) {
    const t = Date.parse(s.created_at);
    if (s.action === "reply_generate" || s.action === "reply_generate_claude") {
      // 影の下書きの番＝その時より前で一番新しいお客様の番（スタッフの最初の通より前か、その10分後まで）
      const turn = turns.filter((x) => x.conversation_id === s.conversation_id && Date.parse(x.customer_turn_at) <= t && (!x.staff_first_at || t <= Date.parse(x.staff_first_at) + PAIR_WINDOW_MS))
        .sort((a, b) => Date.parse(b.customer_turn_at) - Date.parse(a.customer_turn_at))[0];
      if (!turn) { skip.noTurn++; continue; }
      const staff = (turn.staff_texts ?? []).map((x) => String(x?.text ?? "")).filter(Boolean);
      const o = { brainAction: turn.brain_action, brainReplyMode: turn.brain_reply_mode };
      const p = writerScenePairOf({ scene: turn.scene_key, at: s.created_at, claude: matchDraft(cleanDraft(turn.draft_last).text, staff, o).match, openai: matchDraft(cleanDraft(s.output).text, staff, o).match });
      if (p) pairs.writer.push(p); else skip.na++;
      continue;
    }
    // 2026-11-30: お客様の番の時刻がある行は、その番より後の判断だけと組む（同じ会話の別の番の判断と組まない）
    const turnAtMs = s.turn_at ? Date.parse(s.turn_at) : null;
    const near = logs.filter((l) => l.conversation_id === s.conversation_id && Math.abs(Date.parse(l.created_at) - t) <= PAIR_WINDOW_MS && (turnAtMs == null || Date.parse(l.created_at) >= turnAtMs))
      .sort((a, b) => Math.abs(Date.parse(a.created_at) - t) - Math.abs(Date.parse(b.created_at) - t))[0];
    if (!near) { skip.noLog++; continue; }
    const shadow = shadowBrainAnswerOf(s.output);
    if (!shadow) { skip.unread++; continue; }
    const claude: BrainAnswer = near.suggested_reply_mode === "aix" ? { mode: "aix", action: near.suggested_action } : { mode: "reply", action: null };
    const truth = staffTruthOf(near);
    if (!truth) { skip.noTruth++; continue; }
    const p = scenePairOf({ scene: near.scene_key, at: s.created_at, shadow, claude, truth, source: claudeSourceOf(near.decision_source) });
    if (p) pairs.brain.push(p);
  }

  // 今の段（rollout_overrides の PROVIDER_SCENE:*）・比べは今の段に変わった後の番だけ
  const { data: ov } = await sb.from("rollout_overrides").select("switch_name, stage, updated_at").like("switch_name", "PROVIDER_SCENE:%");
  const cur = new Map<string, { stage: SceneStage; at: number }>();
  for (const r of (ov ?? []) as Array<{ switch_name: string; stage: string; updated_at: string }>) if (sceneOfSwitchName(r.switch_name)) cur.set(r.switch_name, { stage: sceneStageOfText(r.stage), at: Date.parse(r.updated_at) });
  const moves: Array<SceneMove & { route: SceneRoute }> = [];
  for (const route of ["brain", "writer"] as const) {
    const scenes = new Set([...pairs[route].map((p) => p.scene), ...[...cur.keys()].map((k) => sceneOfSwitchName(k)).filter((x) => x?.route === route).map((x) => x!.scene)]);
    for (const scene of scenes) {
      const c = cur.get(sceneSwitchName(route, scene));
      const ps = pairs[route].filter((p) => p.scene === scene && (!c || Date.parse(p.at) >= c.at));
      const st = sceneStatsOf(ps)[0] ?? { scene, n: 0, claudeRate: 0, openaiRate: 0, agreeRate: 0 };
      moves.push({ ...nextSceneStage(st, c?.stage ?? "claude"), route });
    }
  }
  const plan = sceneNightPlan(moves);
  let wrote = false;
  if (process.argv.includes("--apply-back") && plan.backs.length) {
    for (const b of plan.backs) {
      const { error: e } = await sb.from("rollout_overrides").upsert({ switch_name: b.name, stage: b.stage, reason: `場面の表で戻した: ${b.why}`.slice(0, 300), set_by: "provider-scene-table", updated_at: new Date().toISOString() }, { onConflict: "switch_name" });
      console.log(e ? `  ${b.name}: 書けない（${e.message}）` : `  ${b.name}: 戻した（off）`);
    }
    wrote = true;
  }
  const morning = sceneMorningLine({ pairsBrain: pairs.brain.length, pairsWriter: pairs.writer.length, ups: plan.ups, backs: plan.backs, wrote });
  console.log(`### 場面ごとの切り替えの表（${days}日・影 ${shadows.length}行・組 ブレイン ${pairs.brain.length}／書き手 ${pairs.writer.length}・飛ばした ${JSON.stringify(skip)}）`);
  for (const m of moves) console.log(`- ${m.route}:${m.scene}: ${m.from} → ${m.to}（${m.why}）`);
  // 2026-12-26 作業員W1（統括役の頼み）: ブレインの比べを Claude の答えの出どころで分けて出す（段の計算は今のまま・影は決め打ちの前の答え）
  const bySource = sourceStatsOf(pairs.brain);
  const pt = (x: number) => `${Math.round(x * 1000) / 10}%`;
  console.log(`### ブレインの比べを Claude の出どころで分ける（影は OpenAI の決め打ちの前の答え・段の計算には使わない）`);
  for (const b of bySource) console.log(`- ${b.scene}: 比べ ${b.n}・Claude ${pt(b.claudeRate)}・OpenAI ${pt(b.openaiRate)}・同じ道 ${pt(b.agreeRate)}`);
  console.log(morning);
  const out = arg("json", join(examCacheRoot(), "provider-scene-table.json"));
  writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), days, shadows: shadows.length, pairs: { brain: pairs.brain.length, writer: pairs.writer.length }, skip, moves, bySource, plan, wrote, morning }, null, 1));
  console.log(`→ ${out}`);
  process.exitCode = 0;
})().catch((e) => { console.error(e); process.exitCode = 1; });
