// app/lib/brain-priority-server.ts — 優先順位の段の「状況の材料の取り寄せ」（DB を読むだけ・LLM・埋め込みなし）
//   場面（reply-scene）→ 竹内さんの決定（system_design_thinking の現行・P0 は必ず先頭・P1 の決定を上位 k）。
//   並べは決まった計算（語と札・hybridRank の keyword）＝外のサービスに会話を送らない（お客様の文は手元の語の点だけに使う）。
//   行はプロセスの間 30分だけ持つ（毎回 DB を読まない）。大きさは上限つき（P0 最大4・P1 最大5・各160字）
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadRagRows } from "@/app/lib/design-knowledge-rag-server";
import { hybridRank, rowInScene, sceneQuery, KB_SCENES, type KbScene, type RagRow } from "@/app/lib/design-knowledge-rag";
import { priorityKbP1On, type PulledKbRow } from "@/app/lib/brain-priority";
// 2026-12-01 作業員L（#902・BRAIN_PRIORITY_KB_SITUATION・段階で読む・既定 off）: P1 の決定を「状況」で引く（作業場所 brain-kb-situation の fb8918612 から作り直し）
import { priorityKbSituationOn, turnSituationOf, matchKbSituations, factTopicsOf, refineKbSituation, childBodyOf, type KbSituation, inheritSituations, type KbLineage, type MatchOpts, type TurnFacts, type TurnSituation } from "@/app/lib/brain-kb-situation";
import kbSituationsJson from "@/app/lib/kb-situations.json";
// 2026-12-23 作業員W1（台帳 #818・R2・BRAIN_KB_SIT_CONTEXT 既定 off）: 一手を決める中身の決め・前のこちらの通の条件・前のこちらの通で確かめた決めを先に
import { kbSitContextOn, contextQualifiersOf, refineForContext, preferContextMatches } from "@/app/lib/kb-situation-context";
/** brain-core が pullPriorityKb と同じ取り寄せ（同じ import の行）で受け取る＝brain-core に import の行を足さない */
export { lastStaffOf } from "@/app/lib/kb-situation-context";
// 2026-12-24 作業員W2（統括役 案2・BRAIN_KB_SIT_TURN_QUAL 既定 off）: 番の側で作らない条件（出し切り・退去予定・古い資料・確認の結果）を作る・決めの側の札を番の意味に合わせる
import { kbSitTurnQualOn, refineForTurnQual } from "@/app/lib/kb-sit-turn-qual";
/** 決定の状況（app/lib/kb-situations.json・scripts/kb-situation.ts --structure）。id → 状況 */
const KB_SITUATIONS: ReadonlyMap<string, KbSituation> = new Map(((kbSituationsJson as { items?: KbSituation[] }).items ?? []).map((s) => [s.id, s]));
/** 状況で引く P1 の上限（状況が同じ決定だけ・少なく） */
export const PULL_P1_SIT_K = 3;

const TTL_MS = 30 * 60 * 1000;
let cache: { at: number; rows: RagRow[]; p0Only: boolean; sit?: boolean; sits?: ReadonlyMap<string, KbSituation> } | null = null;
/**
 * 2026-11-10 作業員8（brain_weaknesses latency:priority-pulled-kb-timeout）: 本番7日のブレイン 470番のうち、この引きに 2〜10秒が 210番・10秒超 5番・
 *   50秒の時間切れ 1番（fff5b6a3 11/09・その間に画面の起動でブレインがもう一度回った）。原因は控え（30分・インスタンスごと）が無い度に
 *   現行の設計知見 約2,000行を本文ごと全部読んでいた事。P1 の決定を引かない既定（BRAIN_PRIORITY_KB_P1 off）では使うのは priority=0 の行（isReplyP0）だけ。
 *   BRAIN_PRIORITY_KB_P0_ONLY=on の時、P1 off なら priority=0 の現行の行だけを読む（選ぶ行は同じ＝isReplyP0 は列の priority===0 を見る）。既定 on（11/10 統括役の了承・材料 15/15 同じ）・off で全行を読む
 */
export function priorityKbP0OnlyRead(o: { p1On: boolean; env?: Record<string, string | undefined> }): boolean {
  const env = o.env ?? (typeof process !== "undefined" ? process.env : {});
  return !o.p1On && (env.BRAIN_PRIORITY_KB_P0_ONLY ?? "").trim().toLowerCase() !== "off";
}
async function loadP0Rows(sb: SupabaseClient): Promise<RagRow[]> {
  const { data, error } = await sb.from("system_design_thinking").select("id, title, insight, tags, is_current, created_at, priority")
    .eq("is_current", true).eq("priority", 0).order("created_at", { ascending: true }).limit(200);
  if (error) throw new Error(`system_design_thinking(P0): ${error.message}`);
  return (data ?? []) as unknown as RagRow[];
}
/**
 * 2026-12-23 W2（統括役の頼み・状況の表の作り直し）: 表が 172行 → 1000行を超えると、id を1回の .in() に全部入れると URL が長すぎて落ち、
 *   .limit(500) で黙って切れていた（落ちると pullPriorityKb が [] を返し、P0 の2行まで材料から消える）。id を100ずつに分けて読む（1回の行は上限 1000 の内）
 */
export const SIT_ID_CHUNK = 100;
export function chunkIds(ids: readonly string[], size = SIT_ID_CHUNK): string[][] {
  const out: string[][] = [];
  for (let i = 0; i < ids.length; i += size) out.push(ids.slice(i, i + size));
  return out;
}
/** 2026-12-01（#902）: 状況で引く時は、P0 に加えて状況の付いた P1 の行だけを id で読む（全行は読まない＝速さの決め BRAIN_PRIORITY_KB_P0_ONLY を崩さない） */
export async function loadSitRows(sb: SupabaseClient): Promise<{ rows: RagRow[]; sits: ReadonlyMap<string, KbSituation> }> {
  type Row = RagRow & KbLineage;
  const readIds = async (ids: readonly string[]): Promise<Row[]> => {
    const parts = await Promise.all(chunkIds(ids).map((part) => sb.from("system_design_thinking").select("id, title, insight, tags, is_current, created_at, priority, superseded_by").in("id", part)));
    const bad = parts.find((p) => p.error);
    if (bad?.error) throw new Error(`system_design_thinking(状況): ${bad.error.message}`);
    return parts.flatMap((p) => (p.data ?? []) as unknown as Row[]);
  };
  // 2027-01-02 統括役（#2304）: 退役した札の行の後継ぎ（superseded_by）もたどって読み、札を引き継ぐ（inheritSituations）。後継ぎの後継ぎも4段まで
  const all = new Map((await readIds([...KB_SITUATIONS.keys()])).map((r) => [r.id, r]));
  for (let hop = 0; hop < 4; hop++) {
    const next = [...new Set([...all.values()].filter((r) => !r.is_current && r.superseded_by && !all.has(r.superseded_by)).map((r) => r.superseded_by as string))];
    if (!next.length) break;
    const got = await readIds(next); if (!got.length) break;
    for (const r of got) all.set(r.id, r);
  }
  const rows = [...all.values()], heirs = inheritSituations(KB_SITUATIONS, rows);
  return { rows: rows.filter((r) => r.is_current), sits: heirs.size ? new Map([...KB_SITUATIONS, ...heirs]) : KB_SITUATIONS };
}
async function rowsOf(sb: SupabaseClient, sit = false): Promise<RagRow[]> {
  const p0Only = priorityKbP0OnlyRead({ p1On: priorityKbP1On() });
  if (cache && cache.p0Only === p0Only && !!cache.sit === sit && Date.now() - cache.at < TTL_MS) return cache.rows;
  const base = p0Only ? await loadP0Rows(sb) : await loadRagRows(sb);
  const got = sit && p0Only ? await loadSitRows(sb) : null;
  const rows = got ? [...base, ...got.rows.filter((r) => !base.some((b) => b.id === r.id))] : base;
  cache = { at: Date.now(), rows, p0Only, sit, sits: got?.sits };
  return rows;
}

/** 返信の判断に効く P0（AIX・判断・約束の札。監査・試験・診断の行は外す） */
export function isReplyP0(r: RagRow): boolean {
  const t = r.tags ?? [];
  return r.priority === 0 && t.some((x) => x === "AIX" || x === "判断" || x === "約束") && !t.some((x) => x === "監査" || x === "試験" || x === "ブレイン診断");
}
/** 仕組み・画面・運用の札（返信の判断の材料にならない） */
const INFRA_TAGS = new Set(["管理ツール", "やることリスト", "cron", "セキュリティ", "RLS", "試験", "監査", "API費用", "節約", "画面", "DB", "AIXLINX", "個人情報", "デプロイ", "グループ"]);
/** 竹内さんの決定・基本の知識・原則の P1（仕組みの行は外す） */
export function isReplyP1Decision(r: RagRow): boolean {
  const t = r.tags ?? [];
  if (r.priority !== 1) return false;
  if (t.some((x) => INFRA_TAGS.has(x))) return false;
  return t.includes("竹内さんの決定") || t.includes("原則") || /^【(?:決定|基本の知識)/.test(r.title);
}

export const PULL_P0_MAX = 4;
export const PULL_P1_K = 5;
/**
 * 2027-01-02 統括役（台帳 #2304）: 状況で引く時の当て方の既定。番で確かめられない条件の決めは1つごとに点を1、段が1つだけ違う決めは 0.3 下げて引く（外さない）。
 *   物差し（試験 733問・LLM なし・scripts/kb-sit-score.ts）: 外す 向きが合う 57.7%・合う決めが届く番 423・1本も引かれない番 132 → この形 56.8%・501・68。減点 0.5 は 55.5%・503。
 *   席（PULL_P1_SIT_K=3）は増やさない: 順位ごとの当たり 1位 56%・2位 60%・3位 49%・4位から 42%。
 */
export const SIT_MATCH: MatchOpts = { unsurePenalty: 1, nearStagePenalty: 0.3 };
/** BRAIN_KB_SIT_TURN_QUAL が on の番は、この4つを番の側で計算している＝無ければ引かない（kb-sit-turn-qual.turnQualifiersOf） */
const SIT_MATCH_TQ: MatchOpts = { ...SIT_MATCH, sure: new Set(["exhausted", "vacating", "old_material", "results_ready"] as const) };

/** 純: 行の一覧 → 引く行（P0 は先頭・場面の P1 の決定を上位 k）。テストできるように DB と分けた */
export function pickPulledRows(rows: RagRow[], scene: string | null, turnText: string, nowIso: string, opts: { p1?: boolean; situation?: TurnSituation | null; sits?: ReadonlyMap<string, KbSituation>; context?: { on: boolean; lastStaff?: string | null } | null; turnQual?: { on: boolean } | null; match?: MatchOpts } = {}): PulledKbRow[] {
  const cur = rows.filter((r) => r.is_current);
  const p0 = cur.filter(isReplyP0).sort((a, b) => (a.created_at < b.created_at ? -1 : 1)).slice(0, PULL_P0_MAX);
  const brief0 = (r: RagRow): PulledKbRow => ({ id: r.id, title: r.title, insight: String(r.insight ?? "").replace(/\s+/g, " ").trim().slice(0, 160), priority: r.priority ?? null });
  // 2026-12-01（#902・BRAIN_PRIORITY_KB_SITUATION=on の時だけ）: きっかけ・前提・答えを知っている人・段が今の番と同じ決定だけ（話題の語では当てない）
  if (opts.situation) {
    const sits = opts.sits ?? KB_SITUATIONS;
    const cand = cur.filter(isReplyP1Decision).filter((r) => sits.has(r.id)).sort((a, b) => (a.created_at < b.created_at ? -1 : 1));
    const byId = new Map(cand.map((r) => [r.id, r]));
    // 2026-12-23 作業員W1（#818・R2・BRAIN_KB_SIT_CONTEXT=on の時だけ）: (a) 一手を決める中身の決めも引く (b) 前のこちらの通の条件 (c) 前のこちらの通で確かめた決めを先に（kb-situation-context の注）
    const ctxOn = !!opts.context?.on;
    const situation: TurnSituation = ctxOn ? { ...opts.situation, qualifiers: [...new Set([...(opts.situation.qualifiers ?? []), ...contextQualifiersOf(opts.context?.lastStaff)])] } : opts.situation;
    // 2026-12-24 W2（案2・BRAIN_KB_SIT_TURN_QUAL=on の時だけ）: 番の側の4つの条件の意味に合わない札（結果を送る前の決め・題の列挙や否定で付いた退去予定）は今まで通り引かない（kb-sit-turn-qual の注）
    const tqOn = !!opts.turnQual?.on;
    const refined = cand.map((r) => { const s0 = refineKbSituation(sits.get(r.id)!, r.title); const s1 = ctxOn ? refineForContext(s0, r.title) : s0; return { ...(tqOn ? refineForTurnQual(s1, sits.get(r.id), r.title, situation) : s1), topics: sits.get(r.id)!.topics ?? factTopicsOf(r.title) }; });
    const match = opts.match ?? (tqOn ? SIT_MATCH_TQ : SIT_MATCH);
    const refinedById = new Map(refined.map((s) => [s.id, s]));
    const hits = ctxOn
      ? preferContextMatches(matchKbSituations(refined, situation, refined.length, match), (id) => refinedById.get(id)).slice(0, PULL_P1_SIT_K)
      : matchKbSituations(refined, situation, PULL_P1_SIT_K, match);
    // 2026-12-24 W2: 子の行の本文から親の題を外す（childBodyOf・⚠ 本文は描かないので今は材料に効かない備え）
    return [...p0.map(brief0), ...hits.map((m) => { const r = byId.get(m.id)!; return { ...brief0(r), insight: childBodyOf(r.insight).slice(0, 160), sit: m.why }; })];
  }
  // 2026-10-23 P1 の決定は既定で引かない（brain-priority.priorityKbP1On の注・試験 q047 q106）
  if (!(opts.p1 ?? priorityKbP1On())) return p0.map(brief0);
  const ks = (scene && scene in KB_SCENES ? scene : "other") as KbScene;
  const cand = cur.filter(isReplyP1Decision);
  const inScene = ks !== "other" ? cand.filter((r) => rowInScene(r, ks)) : [];
  const pool = inScene.length >= 2 ? inScene : cand;
  const q = sceneQuery(turnText.replace(/\s+/g, " ").slice(0, 300), ks === "other" ? null : ks) || KB_SCENES[ks].terms || "返信";
  const ranked = hybridRank(pool, new Map(), q, { nowIso, mode: "keyword", scene: ks === "other" ? null : ks });
  const p1 = ranked.slice(0, PULL_P1_K).map((s) => s.row);
  const brief = (r: RagRow): PulledKbRow => ({ id: r.id, title: r.title, insight: String(r.insight ?? "").replace(/\s+/g, " ").trim().slice(0, 160), priority: r.priority ?? null });
  return [...p0.map(brief), ...p1.map(brief)];
}

export async function pullPriorityKb(sb: SupabaseClient, scene: string | null, turnText: string, facts?: Omit<TurnFacts, "text"> | null): Promise<{ rows: PulledKbRow[]; ms: number; err?: string; situation?: TurnSituation }> {
  const t0 = Date.now();
  try {
    // 2026-12-01（#902）: 状況で引く時だけ番の状況（きっかけ・台帳の事実）を作る。off は今と同じ読み・同じ行
    const situation = facts && priorityKbSituationOn() ? turnSituationOf({ ...facts, text: turnText }) : undefined;
    const rows = await rowsOf(sb, !!situation);
    // 2026-12-23 作業員W1（#818・R2）: BRAIN_KB_SIT_CONTEXT=on の時だけ前のこちらの通（facts.lastStaff）を当て方に渡す（off は今と同じ）
    const context = situation && kbSitContextOn() ? { on: true, lastStaff: facts?.lastStaff ?? null } : null;
    // 2026-12-24 W2（案2）: BRAIN_KB_SIT_TURN_QUAL=on の時だけ決めの側の札を番の意味に合わせる（番の側の条件は facts.turnQualifiers＝off は facts に無い）
    const turnQual = situation && kbSitTurnQualOn() ? { on: true } : null;
    return { rows: pickPulledRows(rows, scene, turnText, new Date().toISOString(), { situation, context, turnQual, ...(situation && cache?.sits ? { sits: cache.sits } : {}) }), ms: Date.now() - t0, ...(situation ? { situation } : {}) };
  } catch (e) {
    return { rows: [], ms: Date.now() - t0, err: (e instanceof Error ? e.message : String(e)).slice(0, 120) };
  }
}
