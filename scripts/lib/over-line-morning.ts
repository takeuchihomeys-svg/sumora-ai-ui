// scripts/lib/over-line-morning.ts — 朝の1枚の1行: Claude の線を越えて OpenAI に回った後の、場面ごとの一致（台帳 #1679・2026-12-25 作業員W1・LLM なし・費用 0）
//   統括役 12/24 夜「回った後の場面ごとの一致を、朝の報告に出す1行も付けてください」。
//   見張りの番（line_watch_turns.verdict: same／same_meaning＝合う・partial／different＝外れ・na と空は数えない）を、その番のブレインの呼び出し
//   （llm_usage_logs の brain_fresh／brain_full・本番・brain-sweep の裏の読み直しは除く）が OpenAI か Claude かで分け、場面ごとに並べる（同じ場面の Claude と並べて見る）。
//   回った回数は係ごと（ブレイン・書き手・書き直し・AIX の文・物件）に OpenAI／Claude で数える。読むのは朝の窓（self-improve）だけ
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllRowsResult } from "./fetch-all-rows";

export type OlTurn = { conversation_id: string | null; customer_turn_at: string; staff_first_at: string | null; draft_last_at: string | null; scene_key: string | null; verdict: string | null };
export type OlCall = { conversation_id: string | null; action: string | null; model: string | null; route: string | null; created_at: string };
export type OlProvider = "openai" | "claude";
export const OL_BRAIN_ACTIONS: readonly string[] = ["brain_fresh", "brain_full"];
/** 回った回数を数える名札（係ごと）。reply_generate_claude_writer は Claude の書き手の記録の名札（llm-usage-recorder.fallbackActionLabel） */
export const OL_ROLE_ACTIONS: Readonly<Record<string, readonly string[]>> = {
  "ブレイン": ["brain_fresh", "brain_full", "brain_strategy", "brain_checkpoint"],
  "書き手": ["reply_generate", "reply_generate_claude_writer", "reply_generate_flash"],
  "書き直し": ["final_check_revision"],
  "AIX の文": ["aix_template"],
  "物件": ["property_send", "property_recommendation", "property_check_result"],
};
const AGREE = new Set(["same", "same_meaning"]);
const MISS = new Set(["partial", "different"]);
const SWEEP_RE = /brain-sweep/;
const TURN_TAIL_MS = 2 * 60_000;
const TURN_DEFAULT_MS = 30 * 60_000;

export function providerOfModel(m: string | null | undefined): OlProvider | null {
  const s = String(m ?? "");
  return /^gpt-/.test(s) ? "openai" : /claude/.test(s) ? "claude" : null;
}

/** 番 → その番のブレインの相手（同じ会話・お客様の番の時刻から 下書きの最後（無ければスタッフの最初の通・無ければ30分後）＋2分 までの、一番遅いブレインの呼び出し・裏の読み直しは除く） */
export function brainProviderOfTurn(t: OlTurn, calls: ReadonlyArray<OlCall>): OlProvider | null {
  if (!t.conversation_id) return null;
  const from = Date.parse(t.customer_turn_at);
  if (!Number.isFinite(from)) return null;
  const endBase = Date.parse(t.draft_last_at ?? t.staff_first_at ?? "");
  const to = (Number.isFinite(endBase) ? endBase : from + TURN_DEFAULT_MS) + TURN_TAIL_MS;
  let best: { at: number; p: OlProvider } | null = null;
  for (const c of calls) {
    if (c.conversation_id !== t.conversation_id || !OL_BRAIN_ACTIONS.includes(String(c.action ?? "")) || SWEEP_RE.test(String(c.route ?? ""))) continue;
    const at = Date.parse(c.created_at), p = providerOfModel(c.model);
    if (!p || !Number.isFinite(at) || at < from || at > to) continue;
    if (!best || at > best.at) best = { at, p };
  }
  return best?.p ?? null;
}

export type OlCount = { agree: number; judged: number };
export type OlSceneStat = { scene: string; openai: OlCount; claude: OlCount };
/** 場面ごとの一致（純関数）。OpenAI の判定ありの番が多い順・同じなら Claude の番が多い順 */
export function overLineSceneStats(turns: ReadonlyArray<OlTurn>, calls: ReadonlyArray<OlCall>): OlSceneStat[] {
  const by = new Map<string, OlSceneStat>();
  for (const t of turns) {
    const v = String(t.verdict ?? "");
    if (!AGREE.has(v) && !MISS.has(v)) continue;
    const p = brainProviderOfTurn(t, calls);
    if (!p) continue;
    const scene = String(t.scene_key ?? "").trim() || "（場面なし）";
    const s = by.get(scene) ?? { scene, openai: { agree: 0, judged: 0 }, claude: { agree: 0, judged: 0 } };
    s[p].judged++;
    if (AGREE.has(v)) s[p].agree++;
    by.set(scene, s);
  }
  return [...by.values()].sort((a, b) => b.openai.judged - a.openai.judged || b.claude.judged - a.claude.judged || a.scene.localeCompare(b.scene));
}

/** 係ごとの回数（純関数・本番・裏の読み直しは除く） */
export function overLineRoleCounts(calls: ReadonlyArray<OlCall>): Record<string, Record<OlProvider, number>> {
  const out: Record<string, Record<OlProvider, number>> = {};
  for (const role of Object.keys(OL_ROLE_ACTIONS)) out[role] = { openai: 0, claude: 0 };
  for (const c of calls) {
    if (SWEEP_RE.test(String(c.route ?? ""))) continue;
    const p = providerOfModel(c.model);
    if (!p) continue;
    for (const [role, acts] of Object.entries(OL_ROLE_ACTIONS)) if (acts.includes(String(c.action ?? ""))) out[role][p]++;
  }
  return out;
}

/**
 * 自動返信の会話で Claude に残った番（純関数・裏の読み直しは除く）。2026-12-25 統括役の答え「自動返信の番は今のまま Claude（9/19 の歯止めを残す）・
 *   増えて線の上で Claude に行くようになったら見直す・朝の1行に数を出しておくと見直す時期が分かる」。会話の印は今の conversations.auto_send_enabled
 */
export function overLineAutoSendClaude(calls: ReadonlyArray<OlCall>, autoSendConvs: ReadonlySet<string>): { calls: number; convs: number } {
  const acts = new Set(Object.values(OL_ROLE_ACTIONS).flat());
  const convs = new Set<string>();
  let n = 0;
  for (const c of calls) {
    if (!c.conversation_id || !autoSendConvs.has(c.conversation_id) || SWEEP_RE.test(String(c.route ?? "")) || !acts.has(String(c.action ?? ""))) continue;
    if (providerOfModel(c.model) !== "claude") continue;
    n++; convs.add(c.conversation_id);
  }
  return { calls: n, convs: convs.size };
}

const pct = (c: OlCount) => (c.judged ? `${Math.round((c.agree / c.judged) * 100)}%` : "-");
/** 朝の1行（純関数）。minJudged 未満の場面は出さない・上から topN 場面 */
export function overLineMorningLine(o: { on: boolean; claudeSpendUsd: number | null; lineUsd: number; days: number; counts: Record<string, Record<OlProvider, number>>; stats: ReadonlyArray<OlSceneStat>; topN?: number; minJudged?: number; autoSendClaude?: { calls: number; convs: number } | null }): string {
  const state = !o.on ? "段 off（回さない）"
    : o.claudeSpendUsd == null ? "Claude の使用額が読めない"
    : o.claudeSpendUsd >= o.lineUsd ? `Claude $${o.claudeSpendUsd.toFixed(2)} ≥ 線 $${o.lineUsd}＝回している`
    : `Claude $${o.claudeSpendUsd.toFixed(2)}（線 $${o.lineUsd} まで $${(o.lineUsd - o.claudeSpendUsd).toFixed(2)}）＝まだ回していない`;
  const counts = Object.entries(o.counts).map(([r, c]) => `${r} ${c.openai}/${c.openai + c.claude}`).join("・");
  const minJ = o.minJudged ?? 3;
  const shown = o.stats.filter((s) => s.openai.judged >= minJ).slice(0, o.topN ?? 5);
  const scenes = shown.length
    ? shown.map((s) => `${s.scene} OpenAI ${s.openai.agree}/${s.openai.judged}（${pct(s.openai)}）・Claude ${s.claude.agree}/${s.claude.judged}（${pct(s.claude)}）`).join("／")
    : `OpenAI のブレインで判定のある場面はまだ無い（${minJ}番以上の場面だけ出す）`;
  const all = o.stats.reduce((a, s) => ({ o: { agree: a.o.agree + s.openai.agree, judged: a.o.judged + s.openai.judged }, c: { agree: a.c.agree + s.claude.agree, judged: a.c.judged + s.claude.judged } }), { o: { agree: 0, judged: 0 }, c: { agree: 0, judged: 0 } });
  const auto = o.autoSendClaude ? `。自動返信の会話で Claude に残った番 ${o.autoSendClaude.calls}回（${o.autoSendClaude.convs}会話・9/19 の歯止めで線の上でも Claude・増えたら見直す）` : "";
  return `- Claude の線を越えた後の OpenAI（#1679・直近${o.days}日・本番）: ${state}。OpenAI で動いた回数（OpenAI/全部）: ${counts}${auto}。場面ごとの一致（見張りの same＋same_meaning／判定あり・番のブレインの相手で分ける）: 全体 OpenAI ${all.o.agree}/${all.o.judged}（${pct(all.o)}）・Claude ${all.c.agree}/${all.c.judged}（${pct(all.c)}）｜${scenes}`;
}

/** 読む（朝の窓だけ）。reads＝読みの回数。読めなければ null */
export async function loadOverLineMorning(sb: SupabaseClient, o: { nowMs: number; days?: number; on: boolean; claudeSpendUsd: number | null; lineUsd: number }): Promise<{ line: string; reads: number; turns: number; calls: number } | null> {
  const days = o.days ?? 7;
  const since = new Date(o.nowMs - days * 86_400_000).toISOString();
  let reads = 0;
  const acts = [...new Set(Object.values(OL_ROLE_ACTIONS).flat())];
  const { data: calls, error: e1 } = await fetchAllRowsResult<OlCall>((a, b) => { reads++; return sb.from("llm_usage_logs").select("conversation_id, action, model, route, created_at").in("action", acts).eq("env", "production").gte("created_at", since).order("id").range(a, b); }, { label: "over-line llm_usage_logs" });
  if (e1 || !calls) return null;
  const { data: turns, error: e2 } = await fetchAllRowsResult<OlTurn>((a, b) => { reads++; return sb.from("line_watch_turns").select("conversation_id, customer_turn_at, staff_first_at, draft_last_at, scene_key, verdict").gte("customer_turn_at", since).order("id").range(a, b); }, { label: "over-line line_watch_turns" });
  if (e2 || !turns) return null;
  // 自動返信の会話（今の印）。読めなければ数を出さない（行は出す）
  const { data: autoRows, error: e3 } = await fetchAllRowsResult<{ id: string }>((a, b) => { reads++; return sb.from("conversations").select("id").eq("auto_send_enabled", true).order("id").range(a, b); }, { label: "over-line conversations auto_send" });
  const autoSendClaude = e3 || !autoRows ? null : overLineAutoSendClaude(calls, new Set(autoRows.map((r) => String(r.id))));
  const line = overLineMorningLine({ on: o.on, claudeSpendUsd: o.claudeSpendUsd, lineUsd: o.lineUsd, days, counts: overLineRoleCounts(calls), stats: overLineSceneStats(turns, calls), autoSendClaude });
  return { line, reads, turns: turns.length, calls: calls.length };
}
