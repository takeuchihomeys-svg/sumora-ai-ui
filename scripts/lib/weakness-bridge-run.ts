// scripts/lib/weakness-bridge-run.ts — 弱い所の表（brain_weaknesses）を分野ごとに1行の束で台帳の柱の列へ（台帳 #1837 ③・KB e237c114・4b0a6d3c）
//
// 2026-12-26 統括役: 決まりは scripts/lib/weakness-bridge.ts（純関数・試験あり）。ここは読む→書くだけ。
//   呼ぶ所: scripts/self-improve.ts --write（朝・柱の自動の入口の前）・手は scripts/weakness-bridge.ts [--dry]
//   書く物: 台帳の束の行（分野ごとに1行・同じ頭の開いた行があれば題と next_step を今の数に書き換える・無ければ柱の子に作る）。
//   弱い所の表は読むだけ（fixed にしない）。費用: LLM なし・埋め込みなし。DB は brain_weaknesses（数百行）と台帳の束の行だけ。
// 2026-12-31 作業員W2（台帳 #1874・統括役 12/31 14時台）: 今ある束の行は丸ごと置き換えない。頭の【線】と持ち主の行を残して結びの塊だけ替え、
//   updated_at は todo の行だけ進める（weakBundlePatch・scripts/lib/ledger-next-merge.ts）。塊の形が崩れて替えられない束は書かずに error に残す
// 2027-01-01 作業員W2（台帳 #2178・統括役 01/01 10時台「朝の1行は weakness-bridge の行に足してよい。つなぎは別のコミットにする」）:
//   夜の入口の記録（cron_run_logs の link-brain-watch・窓と数の道だけ・直近15日＝十数行）を読み、直近14日の鍵ごとの数を束の行と朝の1行に並べる
//   （決まりは scripts/lib/weakness-night-counts.ts と scripts/lib/weakness-bridge.ts）。止める WEAK_BRIDGE_RECENT_COUNTS=off。
//   読めない時・夜の記録が1晩も無い時は、束は前と同じ字で書き、朝の1行に訳を出す（束の結びは止めない）。
import { ledgerAreaForWrite } from "../../app/lib/ledger-area-dict"; // #1886 ② 分野は辞書を通す
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllRowsResult } from "./fetch-all-rows";
import { WEAK_ACTIVE_DAYS, WEAK_TITLE_HEAD, weakBundleHead, weakBundlePatch, weakRecentCountsOn, weakRecentNote, weakRecentOn, weakRecentTop, weaknessBundles, type WeakRecent, type WeakRow } from "./weakness-bridge";
import { NIGHT_COUNTS_CRON, NIGHT_LOG_SELECT, nightCountRowOf, recentCountsOf, type NightLogFlat } from "./weakness-night-counts";
import { gateCtxOf, gateAllowsInsert, gateTail } from "./redetect-gate-run"; // 2027-01-01 作業員W1（#2235・統括役の選択 ア）: 柱の子を作る前の入口（同じ題の開いた行に重ねる・済んだ行に止めた1行）
import { rootKeysTopOf } from "./root-keys"; // 2027-01-01 作業員W1（#2235・竹内さん 01/01「おすすめですすめていって」＝問1 ア・列 work_items.root_keys）

export type WeakBridgeRun = {
  bundles: number; created: number[]; updated: number[]; active: number; error?: string; dry?: boolean; gate?: string;
  /** #2178: 直近の夜の数（読めた時・上位は全部の束の開いた行の直近の多い順）・読めなかった訳・止めた印 */
  recent?: WeakRecent & { top: Array<{ key: string; n: number; occ: number }> }; recentError?: string; recentOff?: boolean;
};

/** 夜の入口の記録（窓と数の道だけ・直近15日）を読んで直近14日の数にする（#2178）。読めない時は null と訳 */
export async function loadWeakRecent(sb: SupabaseClient, nowMs: number): Promise<{ recent: WeakRecent | null; error?: string }> {
  const { data, error } = await sb.from("cron_run_logs").select(NIGHT_LOG_SELECT).eq("cron_name", NIGHT_COUNTS_CRON).eq("ok", true)
    .gte("started_at", new Date(nowMs - (WEAK_ACTIVE_DAYS + 1) * 86_400_000).toISOString()).order("started_at", { ascending: true }).range(0, 99);
  if (error) return { recent: null, error: `夜の入口の記録を読めなかった（${error.message}）` };
  return { recent: recentCountsOf(((data ?? []) as NightLogFlat[]).map(nightCountRowOf), nowMs, WEAK_ACTIVE_DAYS) };
}

const jst = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(5, 16).replace("T", " ").replace("-", "/");

export async function syncWeaknessBundles(sb: SupabaseClient, opts: { dry?: boolean; env?: Record<string, string | undefined> } = {}): Promise<WeakBridgeRun> {
  const run: WeakBridgeRun = { bundles: 0, created: [], updated: [], active: 0, ...(opts.dry ? { dry: true } : {}) };
  const { data, error } = await fetchAllRowsResult<WeakRow>((a, b) => sb.from("brain_weaknesses").select("key,title,area,status,occurrences,last_seen").order("key").range(a, b), { label: "weakness-bridge" });
  if (error || !data) return { ...run, error: `弱い所の表を読めなかった（${error?.message ?? "?"}）` };
  const nowMs = Date.now();
  const bundles = weaknessBundles(data, nowMs);
  run.bundles = bundles.length;
  run.active = bundles.reduce((s, b) => s + b.active.length, 0);
  // #2178: 直近の夜の数（止める WEAK_BRIDGE_RECENT_COUNTS=off・読めなくても束は前と同じ字で書く）
  let recent: WeakRecent | null = null;
  if (!weakRecentCountsOn(opts.env)) run.recentOff = true;
  else {
    const rc = await loadWeakRecent(sb, nowMs).catch((e: unknown) => ({ recent: null, error: `夜の入口の記録を読めなかった（${e instanceof Error ? e.message : String(e)}）` }));
    if (rc.error) run.recentError = rc.error;
    recent = rc.recent;
    if (recent) run.recent = { ...recent, top: weakRecentTop(bundles, recent) };
  }
  const { data: open, error: oe } = await sb.from("work_items").select("id,title,parent_id,pillar_order,stage,next_step").like("title", `${WEAK_TITLE_HEAD}%`).not("stage", "in", "(on,done,dropped)").order("id").range(0, 199);
  if (oe) return { ...run, error: `台帳を読めなかった（${oe.message}）` };
  const openRows = (open ?? []) as Array<{ id: number; title: string; parent_id: number | null; pillar_order: number | null; stage: string | null; next_step: string | null }>;
  if (opts.dry) return run;
  const stamp = jst();
  const nowIso = new Date().toISOString();
  const gate = gateCtxOf("weakness-bridge-run");
  for (const b of bundles) {
    const hit = openRows.find((r) => r.title.startsWith(weakBundleHead(b)));
    const patch = (() => { try { return weakBundlePatch(b, stamp, hit ?? null, nowIso, recent); } catch (e) { run.error = `束の行の next_step を替えられなかった（${b.area}: ${e instanceof Error ? e.message : String(e)}）`; return null; } })();
    if (!patch) continue;
    // 2027-01-01 作業員W1（#2235・竹内さん 01/01「おすすめですすめていって」＝問1 ア・列 work_items.root_keys）: 束の行は今の弱い所の key を根の鍵に持つ（出た回数の多い順に上限まで・更新の時は今の集合に置き換える）
    const rootKeys = rootKeysTopOf(b.active.map((w) => ({ key: `weak:${w.key}`, n: w.occurrences })));
    if (hit) {
      // 柱の外に動かされていたら柱へ戻す（束は柱の列から見えないと意味が無い）
      const { error: ue } = await sb.from("work_items").update({ ...patch, root_keys: rootKeys, ...(hit.parent_id == null ? { parent_id: b.pillar } : {}) } as never).eq("id", hit.id);
      if (!ue) run.updated.push(hit.id);
      continue;
    }
    // 題に数が入る＝頭で照らす（22時前の選択 束はア）。済んだ同じ分野の束に新しい弱い所が出たら作らずに開き直す（段 todo・頭に再発の1行・1晩に1回まで・統括役の答え「弱い所の束は「ア」」）
    if (!(await gateAllowsInsert(sb, gate, { title: patch.title, origin: "found_gap", head: weakBundleHead(b), why: patch.title.slice(weakBundleHead(b).length) }))) continue;
    // 並び: その柱の直下の子の最後（並べ直しは #1837 ④）
    const { data: last } = await sb.from("work_items").select("pillar_order").eq("parent_id", b.pillar).not("pillar_order", "is", null).order("pillar_order", { ascending: false }).range(0, 0);
    const order = Math.max(100, Number((last?.[0] as { pillar_order?: number } | undefined)?.pillar_order ?? 99) + 1);
    const { data: owner } = await sb.from("work_items").select("owner").eq("id", b.pillar).range(0, 0);
    const { data: ins, error: ie } = await sb.from("work_items").insert({
      ...patch, origin: "found_gap", stage: "todo", area: ledgerAreaForWrite("土台", patch.title), owner: ((owner?.[0] as { owner?: string } | undefined)?.owner ?? "統括役"),
      parent_id: b.pillar, pillar_order: order, kb_ids: ["e237c114-ec28-45a5-811b-920e68a18bee"], root_keys: rootKeys,
    } as never).select("id").single();
    if (ie || !ins) { run.error = `束の行を作れなかった（${b.area}: ${ie?.message ?? "?"}）`; continue; }
    run.created.push((ins as { id: number }).id);
  }
  const tail = gateTail(gate);
  return tail ? { ...run, gate: tail } : run;
}

/** 朝の1行の尾（#2178）: 直近の夜の数の出所と、直近の多い順の上位（通算と並べる）・止めた／読めなかった／まだ無い時はその訳 */
export function weakRecentTail(r: Pick<WeakBridgeRun, "recent" | "recentError" | "recentOff">): string {
  if (r.recentOff) return "・直近の夜の数は止めている（WEAK_BRIDGE_RECENT_COUNTS=off）";
  if (r.recentError) return `・${r.recentError}`;
  if (!r.recent) return "";
  const days = r.recent.days; // 型の絞り込み（weakRecentOn は r is WeakRecent）で偽の側が never になるので先に取る（2027-01-01 統括役・tsc）
  if (!weakRecentOn(r.recent)) return `・直近${days}日の夜の数はまだ無い（夜の入口の記録 0晩）`;
  return `・${weakRecentNote(r.recent)}。直近の多い順: ${r.recent.top.map((x) => `${x.key} ${x.n}回（通算 ${x.occ}回）`).join("・") || "-"}`;
}

export function weakBridgeLine(r: WeakBridgeRun): string {
  if (r.error && !r.created.length && !r.updated.length) return `- 弱い所の表の結び: 動かなかった（${r.error}）`;
  return `- 弱い所の表の結び: 直近14日に出た ${r.active}件を分野 ${r.bundles}本の束に（作った ${r.created.length}${r.created.length ? `: #${r.created.join("・#")}` : ""}・更新 ${r.updated.length}）${r.gate ?? ""}${r.error ? `・${r.error}` : ""}${weakRecentTail(r)}${r.dry ? "（試し・書いていない）" : ""}`;
}
