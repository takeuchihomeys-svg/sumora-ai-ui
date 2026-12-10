// scripts/lib/pref-map-backfill-core.ts — こだわりの地図の埋め戻しの1人分の決め（純関数・scripts/pref-map-backfill.ts が使う・作業員L2・2026-12-09）
import { buildConditionTiers } from "../../app/lib/condition-tiers";
import { readPrefMap, mergePrefMap, prefMapRuleItems, type PrefItem, type PrefMap } from "../../app/lib/pref-map";

export type BackfillRow = { id: string; status: string | null; condition_tiers: unknown } & Record<string, unknown>;

/** 1人の足す項目（純関数）: merged は外す・地図にある項目は触らない・無い項目だけ足す */
export function backfillOf(row: BackfillRow, at: string): { why: string; add: PrefItem[]; next: PrefMap | null; prev: PrefMap | null } {
  const prev = readPrefMap(row as { condition_tiers?: unknown });
  if (String(row.status ?? "") === "merged") return { why: "merged（外す）", add: [], next: null, prev };
  const columns = {
    desired_area: (row.desired_area as string | null) ?? null, floor_plan: (row.floor_plan as string | null) ?? null,
    rent_max: (row.rent_max as number | null) ?? null, rent_min: (row.rent_min as number | null) ?? null,
    building_age: (row.building_age as number | null) ?? null, walk_minutes: (row.walk_minutes as number | null) ?? null,
    initial_cost_limit: (row.initial_cost_limit as number | null) ?? null, move_in_time: (row.move_in_time as string | null) ?? null,
    preferences: (row.preferences as string | null) ?? null, ng_points: (row.ng_points as string | null) ?? null, floor_area_min: (row.floor_area_min as number | null) ?? null,
  };
  if (!Object.values(columns).some((v) => v != null && String(v).trim() !== "")) return { why: "条件の列が空", add: [], next: null, prev };
  let t: ReturnType<typeof buildConditionTiers> = null;
  try { t = buildConditionTiers({ columns }); } catch (e) { return { why: `読めない（${String(e instanceof Error ? e.message : e).slice(0, 40)}）`, add: [], next: null, prev }; }
  const rule = prefMapRuleItems(t?.parts ?? []);
  if (!rule.length) return { why: "決定論で読める項目が0", add: [], next: null, prev };
  const have = new Set((prev?.items ?? []).map((x) => x.item));
  const add: PrefItem[] = rule.filter((r) => !have.has(r.item)).map((r) => ({
    item: r.item, strength: r.strength, emphasis: false, relax_rank: null, quote: (r.texts[0] ?? "").slice(0, 30), src: "columns", at,
  }));
  if (!add.length) return { why: "地図あり・足す項目なし", add: [], next: null, prev };
  return { why: prev ? "地図あり・足りない項目を足す" : "地図なし・新しく作る", add, next: mergePrefMap(prev, add, { at, conv: "backfill", full: false }), prev };
}


// ── 2026-12-10 作業員L2（統括役の決め・#地図の字）: 列から埋めた項目（src=columns）の字（quote）だけを、直した prefMapRuleItems（強さが上がった字を先頭）で作り直す ──
//   12/09 の埋め戻しは、同じ項目に希望の欄と NG の欄が入る時、強さは NG・字は希望のまま（「設備=NG「独立洗面台」」）だった。
//   触るのは src=columns の項目の quote だけ（強さ・強く言った・ゆるめる順・他の src の項目・地図の at は変えない）。決定論の読みに同じ項目が無い・字が同じなら触らない
export function requoteOf(row: BackfillRow): { changed: Array<{ item: string; strength: string; from: string; to: string }>; next: PrefMap | null; prev: PrefMap | null } {
  const prev = readPrefMap(row as { condition_tiers?: unknown });
  if (!prev || String(row.status ?? "") === "merged") return { changed: [], next: null, prev };
  const columns = {
    desired_area: (row.desired_area as string | null) ?? null, floor_plan: (row.floor_plan as string | null) ?? null,
    rent_max: (row.rent_max as number | null) ?? null, rent_min: (row.rent_min as number | null) ?? null,
    building_age: (row.building_age as number | null) ?? null, walk_minutes: (row.walk_minutes as number | null) ?? null,
    initial_cost_limit: (row.initial_cost_limit as number | null) ?? null, move_in_time: (row.move_in_time as string | null) ?? null,
    preferences: (row.preferences as string | null) ?? null, ng_points: (row.ng_points as string | null) ?? null, floor_area_min: (row.floor_area_min as number | null) ?? null,
  };
  let t: ReturnType<typeof buildConditionTiers> = null;
  try { t = buildConditionTiers({ columns }); } catch { return { changed: [], next: null, prev }; }
  const rule = prefMapRuleItems(t?.parts ?? []);
  const changed: Array<{ item: string; strength: string; from: string; to: string }> = [];
  const items = prev.items.map((x) => {
    if (x.src !== "columns") return x;
    const r = rule.find((y) => y.item === x.item);
    const to = (r?.texts[0] ?? "").slice(0, 30);
    if (!r || !to || r.strength !== x.strength || to === (x.quote ?? "")) return x;
    // 2026-12-10 作業員L2（台帳 #1080・統括役の頼み）: 今の字が、同じ項目・同じ強さの節の字のどれかなら「字の選び方が違うだけ」＝書き換えない。
    //   直すのは、今の字がどの同じ強さの節にも無い時だけ（弱い節の字が付いていた食い違い・「・」の切れ端のように節が変わった時）。
    const q = (x.quote ?? "").trim();
    if (q && (t?.parts ?? []).some((p) => p.item === x.item && p.strength === x.strength && (p.text === q || p.text.startsWith(q) || p.text.slice(0, 30) === q))) return x;
    changed.push({ item: x.item, strength: x.strength, from: x.quote ?? "", to });
    return { ...x, quote: to };
  });
  return changed.length ? { changed, next: { ...prev, items }, prev } : { changed, next: null, prev };
}

// ── 2026-12-09 作業員L2（統括役の頼み ③）: --apply の後の確かめ（純関数）。控え（前後の JSON）の1行と、今の condition_tiers を比べる ──
export type VerifyWhy = "書けている" | "行が無い" | "地図が控えと違う" | "段（tiers）が消えた・変わった" | "search_mode が消えた・変わった" | "前の地図の項目が消えた" | "他の欄が消えた";
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
export function verifyBackfillRow(b: { before: unknown; after: unknown }, now: unknown | undefined): VerifyWhy[] {
  if (now === undefined) return ["行が無い"];
  const bo = (b.before && typeof b.before === "object" ? b.before : {}) as Record<string, unknown>;
  const ao = (b.after && typeof b.after === "object" ? b.after : {}) as Record<string, unknown>;
  const no = (now && typeof now === "object" ? now : {}) as Record<string, unknown>;
  const out: VerifyWhy[] = [];
  const pmNow = readPrefMap({ condition_tiers: no }), pmAfter = readPrefMap({ condition_tiers: ao });
  if (!pmNow || !same(pmNow.items, pmAfter?.items)) out.push("地図が控えと違う");
  if ("tiers" in bo && !same(bo.tiers, no.tiers)) out.push("段（tiers）が消えた・変わった");
  if ("search_mode" in bo && !same(bo.search_mode, no.search_mode)) out.push("search_mode が消えた・変わった");
  const pmBefore = readPrefMap({ condition_tiers: bo });
  if (pmBefore && pmBefore.items.some((x) => !pmNow?.items.some((y) => y.item === x.item && y.strength === x.strength && y.quote === x.quote))) out.push("前の地図の項目が消えた");
  if (Object.keys(bo).some((k) => k !== "pref_map" && k !== "tiers" && k !== "search_mode" && !(k in no))) out.push("他の欄が消えた");
  return out.length ? out : ["書けている"];
}
