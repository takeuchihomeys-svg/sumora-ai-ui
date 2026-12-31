// scripts/lib/weakness-bridge-run.ts — 弱い所の表（brain_weaknesses）を分野ごとに1行の束で台帳の柱の列へ（台帳 #1837 ③・KB e237c114・4b0a6d3c）
//
// 2026-12-26 統括役: 決まりは scripts/lib/weakness-bridge.ts（純関数・試験あり）。ここは読む→書くだけ。
//   呼ぶ所: scripts/self-improve.ts --write（朝・柱の自動の入口の前）・手は scripts/weakness-bridge.ts [--dry]
//   書く物: 台帳の束の行（分野ごとに1行・同じ頭の開いた行があれば題と next_step を今の数に書き換える・無ければ柱の子に作る）。
//   弱い所の表は読むだけ（fixed にしない）。費用: LLM なし・埋め込みなし。DB は brain_weaknesses（数百行）と台帳の束の行だけ。
// 2026-12-31 作業員W2（台帳 #1874・統括役 12/31 14時台）: 今ある束の行は丸ごと置き換えない。頭の【線】と持ち主の行を残して結びの塊だけ替え、
//   updated_at は todo の行だけ進める（weakBundlePatch・scripts/lib/ledger-next-merge.ts）。塊の形が崩れて替えられない束は書かずに error に残す
import { ledgerAreaForWrite } from "../../app/lib/ledger-area-dict"; // #1886 ② 分野は辞書を通す
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllRowsResult } from "./fetch-all-rows";
import { WEAK_TITLE_HEAD, weakBundleHead, weakBundlePatch, weaknessBundles, type WeakRow } from "./weakness-bridge";

export type WeakBridgeRun = { bundles: number; created: number[]; updated: number[]; active: number; error?: string; dry?: boolean };

const jst = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(5, 16).replace("T", " ").replace("-", "/");

export async function syncWeaknessBundles(sb: SupabaseClient, opts: { dry?: boolean } = {}): Promise<WeakBridgeRun> {
  const run: WeakBridgeRun = { bundles: 0, created: [], updated: [], active: 0, ...(opts.dry ? { dry: true } : {}) };
  const { data, error } = await fetchAllRowsResult<WeakRow>((a, b) => sb.from("brain_weaknesses").select("key,title,area,status,occurrences,last_seen").order("key").range(a, b), { label: "weakness-bridge" });
  if (error || !data) return { ...run, error: `弱い所の表を読めなかった（${error?.message ?? "?"}）` };
  const bundles = weaknessBundles(data, Date.now());
  run.bundles = bundles.length;
  run.active = bundles.reduce((s, b) => s + b.active.length, 0);
  const { data: open, error: oe } = await sb.from("work_items").select("id,title,parent_id,pillar_order,stage,next_step").like("title", `${WEAK_TITLE_HEAD}%`).not("stage", "in", "(on,done,dropped)").order("id").range(0, 199);
  if (oe) return { ...run, error: `台帳を読めなかった（${oe.message}）` };
  const openRows = (open ?? []) as Array<{ id: number; title: string; parent_id: number | null; pillar_order: number | null; stage: string | null; next_step: string | null }>;
  if (opts.dry) return run;
  const stamp = jst();
  const nowIso = new Date().toISOString();
  for (const b of bundles) {
    const hit = openRows.find((r) => r.title.startsWith(weakBundleHead(b)));
    const patch = (() => { try { return weakBundlePatch(b, stamp, hit ?? null, nowIso); } catch (e) { run.error = `束の行の next_step を替えられなかった（${b.area}: ${e instanceof Error ? e.message : String(e)}）`; return null; } })();
    if (!patch) continue;
    if (hit) {
      // 柱の外に動かされていたら柱へ戻す（束は柱の列から見えないと意味が無い）
      const { error: ue } = await sb.from("work_items").update({ ...patch, ...(hit.parent_id == null ? { parent_id: b.pillar } : {}) } as never).eq("id", hit.id);
      if (!ue) run.updated.push(hit.id);
      continue;
    }
    // 並び: その柱の直下の子の最後（並べ直しは #1837 ④）
    const { data: last } = await sb.from("work_items").select("pillar_order").eq("parent_id", b.pillar).not("pillar_order", "is", null).order("pillar_order", { ascending: false }).range(0, 0);
    const order = Math.max(100, Number((last?.[0] as { pillar_order?: number } | undefined)?.pillar_order ?? 99) + 1);
    const { data: owner } = await sb.from("work_items").select("owner").eq("id", b.pillar).range(0, 0);
    const { data: ins, error: ie } = await sb.from("work_items").insert({
      ...patch, origin: "found_gap", stage: "todo", area: ledgerAreaForWrite("土台", patch.title), owner: ((owner?.[0] as { owner?: string } | undefined)?.owner ?? "統括役"),
      parent_id: b.pillar, pillar_order: order, kb_ids: ["e237c114-ec28-45a5-811b-920e68a18bee"],
    } as never).select("id").single();
    if (ie || !ins) { run.error = `束の行を作れなかった（${b.area}: ${ie?.message ?? "?"}）`; continue; }
    run.created.push((ins as { id: number }).id);
  }
  return run;
}

export function weakBridgeLine(r: WeakBridgeRun): string {
  if (r.error && !r.created.length && !r.updated.length) return `- 弱い所の表の結び: 動かなかった（${r.error}）`;
  return `- 弱い所の表の結び: 直近14日に出た ${r.active}件を分野 ${r.bundles}本の束に（作った ${r.created.length}${r.created.length ? `: #${r.created.join("・#")}` : ""}・更新 ${r.updated.length}）${r.error ? `・${r.error}` : ""}${r.dry ? "（試し・書いていない）" : ""}`;
}
