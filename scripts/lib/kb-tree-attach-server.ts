// scripts/lib/kb-tree-attach-server.ts — 決めの木の付けの読む・書く側（台帳 #1636・2026-12-24 作業員W1）
//   読むのは木の線（id・親・段・現行の4列だけ・退役も＝鎖が退役を通る事がある）と、行ごとの近い行（RPC design_thinking_neighbors・今の行だけ）。
//   書くのは parent・parent_by・parent_at だけで、親がまだ無い行にだけ付ける（人や DeepSeek が付けた親は上書きしない）。LLM なし。
//   案の作り方（近い P1 の10本の多数・8本以上で付ける）は app/lib/kb-tree-attach.ts。
//   入れる時の付け（kb-insert.ts・owner-questions.ts）は KB_TREE_ATTACH（既定 dry＝案を出すだけ・on で付ける・off で何もしない）。
//   本番への影響: parent を読む本番の口は場面の技能（app/lib/scene-skills-server.ts・SCENE_SKILLS=on の時だけ）で、12/24 の本番のログ（48時間）に
//   scene_skills の印・scene-skills の行が0＝今は読まれていない。on にした時は決めの本の並び（親の後に子）と字下げだけが変わる
import type { SupabaseClient } from "@supabase/supabase-js";
import { neighborsOf } from "../../app/lib/design-knowledge-rag-server";
import { TREE_ATTACH_NEIGHBOR_STEPS, labelerOf, neighborsLocal, rootLabel, voteRoot, type AttachPlan, type TreeLink } from "../../app/lib/kb-tree-attach";

export type KbTreeAttachMode = "off" | "dry" | "on";
/** 入れる時の付けの形（KB_TREE_ATTACH・既定 dry） */
export function kbTreeAttachMode(env: Record<string, string | undefined> = process.env): KbTreeAttachMode {
  const v = (env.KB_TREE_ATTACH ?? "").trim().toLowerCase();
  return v === "on" ? "on" : v === "off" ? "off" : "dry";
}

/** 木の線を全部（1,000行ずつ・id の順）。reads は読みの回数 */
export async function loadTreeLinks(sb: SupabaseClient): Promise<{ byId: Map<string, TreeLink>; reads: number }> {
  const byId = new Map<string, TreeLink>();
  let reads = 0;
  for (let f = 0; f < 50_000; f += 1000) {
    const { data, error } = await sb.from("system_design_thinking").select("id, parent, priority, is_current").order("id").range(f, f + 999);
    reads++;
    if (error) throw new Error(`system_design_thinking（木の線）: ${error.message}`);
    for (const r of (data ?? []) as TreeLink[]) byId.set(r.id, r);
    if (!data || data.length < 1000) break;
  }
  return { byId, reads };
}

/** ids ごとに近い行を取り、票で案を作る（書かない）。根の分かっている P1 が k 本に届かない時は取る数を段で広げる（表の終わりまで来たら止める）。
 *  読めなかった行は errors（案にしない） */
export async function planTreeAttach(sb: SupabaseClient, ids: ReadonlyArray<string>, byId: ReadonlyMap<string, TreeLink>, o: { k?: number; minAgree?: number; steps?: ReadonlyArray<number> } = {}): Promise<{ plans: AttachPlan[]; reads: number; errors: string[] }> {
  const lab = labelerOf(byId);
  const steps = o.steps ?? TREE_ATTACH_NEIGHBOR_STEPS;
  const plans: AttachPlan[] = [];
  const errors: string[] = [];
  let reads = 0;
  for (const id of ids) {
    try {
      let plan: AttachPlan | null = null;
      for (const n of steps) {
        const nb = await neighborsOf(sb, id, n, -1);
        reads++;
        plan = voteRoot(id, nb, lab, o);
        if (plan.state !== "thin" || nb.length < n) break;
      }
      if (plan) plans.push(plan);
    } catch (e) { errors.push(`${id.slice(0, 8)}: ${(e instanceof Error ? e.message : String(e)).slice(0, 100)}`); }
  }
  return { plans, reads, errors };
}

/** 埋め込みを id で引く（100行ずつ・pgvector の文字を数に） */
export async function loadEmbeddings(sb: SupabaseClient, ids: ReadonlyArray<string>): Promise<{ vecs: Map<string, number[]>; reads: number }> {
  const vecs = new Map<string, number[]>();
  let reads = 0;
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await sb.from("system_design_thinking").select("id, embedding").in("id", ids.slice(i, i + 100));
    reads++;
    if (error) throw new Error(`埋め込み: ${error.message}`);
    for (const r of (data ?? []) as Array<{ id: string; embedding: string | number[] | null }>) {
      const v = Array.isArray(r.embedding) ? r.embedding : typeof r.embedding === "string" ? (JSON.parse(r.embedding) as number[]) : null;
      if (v && v.length) vecs.set(r.id, v);
    }
  }
  return { vecs, reads };
}

/** まとめて付ける時（scripts/kb-tree-attach.ts）: 票を入れられる P1 と付け先の埋め込みを1回ずつ読み、手元で近い順を作る（RPC を行ごとに呼ばない・当て直しと同じ近所）。
 *  埋め込みの無い付け先は thin（近所なし） */
export async function planTreeAttachLocal(sb: SupabaseClient, ids: ReadonlyArray<string>, byId: ReadonlyMap<string, TreeLink>, o: { k?: number; minAgree?: number } = {}): Promise<{ plans: AttachPlan[]; reads: number; pool: number }> {
  const lab = labelerOf(byId);
  const poolIds = [...byId.keys()].filter((id) => lab(id));
  const { vecs, reads } = await loadEmbeddings(sb, [...new Set([...poolIds, ...ids])]);
  const pool = poolIds.filter((id) => vecs.has(id)).map((id) => ({ id, v: vecs.get(id)! }));
  const plans = ids.map((id) => { const v = vecs.get(id); return voteRoot(id, v ? neighborsLocal(v, pool) : [], lab, o); });
  return { plans, reads, pool: pool.length };
}

/** 付ける（state=attach だけ・親がまだ無い行だけ）。by は付けた口の名前（parent_by に「<by>:木の多数:<票>/<本>」） */
export async function applyTreeAttach(sb: SupabaseClient, plans: ReadonlyArray<AttachPlan>, by: string): Promise<{ attached: string[]; skipped: string[]; errors: string[]; writes: number }> {
  const attached: string[] = [], skipped: string[] = [], errors: string[] = [];
  let writes = 0;
  for (const p of plans) {
    if (p.state !== "attach" || !p.root) continue;
    const { data, error } = await sb.from("system_design_thinking")
      .update({ parent: p.root, parent_by: `${by}:木の多数:${p.agree}/${p.used}`, parent_at: new Date().toISOString() })
      .eq("id", p.id).is("parent", null).select("id");
    writes++;
    if (error) errors.push(`${p.id.slice(0, 8)}: ${error.message.slice(0, 100)}`);
    else if ((data ?? []).length) attached.push(p.id);
    else skipped.push(p.id);
  }
  return { attached, skipped, errors, writes };
}

/** 人が決めた親を付ける（要確認の行・親がまだ無い行だけ） */
export async function setTreeParent(sb: SupabaseClient, id: string, root: string, by: string): Promise<boolean> {
  const { data, error } = await sb.from("system_design_thinking").update({ parent: root, parent_by: by, parent_at: new Date().toISOString() }).eq("id", id).is("parent", null).select("id");
  if (error) throw new Error(error.message);
  return (data ?? []).length > 0;
}

/** 入れた時の口（kb-insert・owner-questions）: 今の P1 で親がまだ無い行だけ。dry は案を出すだけ・on は付けて、付けない物を要確認の下書きで返す */
export async function attachNewRows(sb: SupabaseClient, ids: ReadonlyArray<string>, who: string, env: Record<string, string | undefined> = process.env): Promise<{ mode: KbTreeAttachMode; lines: string[]; review: string[] }> {
  const mode = kbTreeAttachMode(env);
  if (mode === "off" || !ids.length) return { mode, lines: [], review: [] };
  const { byId } = await loadTreeLinks(sb);
  const want = ids.filter((id) => { const r = byId.get(id); return !!r && r.priority === 1 && !r.parent && r.is_current !== false; });
  if (!want.length) return { mode, lines: [], review: [] };
  const { plans, errors } = await planTreeAttach(sb, want, byId);
  const done = new Set<string>();
  if (mode === "on") {
    const a = await applyTreeAttach(sb, plans, who);
    for (const id of a.attached) done.add(id);
    errors.push(...a.errors);
  }
  const lines = plans.map((p) => `  🌳 決めの木: ${p.id.slice(0, 8)} → ${rootLabel(p.root)}（${p.why}）${p.state !== "attach" ? "＝要確認（付けない）"
    : mode === "on" ? (done.has(p.id) ? "＝付けた" : "＝付けなかった（親が先に付いた）") : "＝付けられる（今は案だけ・KB_TREE_ATTACH=on で付く）"}`);
  const review = mode === "on" ? plans.filter((p) => p.state !== "attach").map((p) =>
    `- 【決めの木の要確認】${p.id.slice(0, 8)}: 案 ${rootLabel(p.root)}（${p.why}）→ 付ける時: npx tsx --env-file=.env.local scripts/kb-tree-attach.ts --set=${p.id.slice(0, 8)}=${p.root ? rootLabel(p.root).slice(0, 1) : "<A〜F>"}`) : [];
  return { mode, lines: [...lines, ...errors.map((e) => `  🌳 決めの木: 読めない ${e}`)], review };
}
