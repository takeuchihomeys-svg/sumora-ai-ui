// app/lib/floor-min-store.ts — 2026-12-09 作業員D（竹内さんの許可で property_customers.floor_min INTEGER を足した・統括役の頼み）
//   「〇階以上」の下限を列 floor_min に持つ。読みは条件の読み（condition-tiers の readOther）の floor_level.floorMin の1か所。
//   決め（統括役 12/09）: 2階以上 → 2・1階以外／1階NG → 2・3階以上 → 3。高層階・最上階など数の無い物は書かない。
//     「2階以上はエレベーター必須」（条件の節）は階の下限にしない（readOther が floorMin を付けない）。
//     「できれば・あれば・なるべく」の節は書かない（検索の下限で1階を落とさない）。
//   書く CONDITION_FLOOR_MIN_STORE・読む CONDITION_FLOOR_MIN_READ（どちらも既定 off・書く方を先に上げて列を目で確かめてから読む方）。
//   文から階の節が消えても列は消さない（その時はログ floor_min_stale を1行残す＝後で「外したのに残っている」行を数える）。
import { readOther } from "./condition-tiers";
import { stagedOn, STAGE_OFF } from "./switch-stage";

type Env = Record<string, string | undefined>;
const envOf = (): Env => (typeof process !== "undefined" ? process.env : {});
export const floorMinStoreOn = (env: Env = envOf()) => stagedOn("CONDITION_FLOOR_MIN_STORE", env, STAGE_OFF);
export const floorMinReadOn = (env: Env = envOf()) => stagedOn("CONDITION_FLOOR_MIN_READ", env, STAGE_OFF);

export type FloorMinCols = { preferences?: string | null; ng_points?: string | null; other_requests?: string | null; floor_min?: number | null };

const SOFT_RE = /できれば|出来れば|あれば|なるべく|可能なら|理想は/;
const CLAUSE_SPLIT = /[・、,，\n]/;
/** NG 欄に「1階」だけ（実物の書き方）＝1階NG */
const NG_BARE_FIRST_RE = /^(?:1|１|一)階$/;

/** 条件の文から階の下限を読む（数の無い物・条件の節・できれば の節は null） */
export function floorMinFromConditions(cols: FloorMinCols): number | null {
  let best: number | null = null;
  const take = (n: number | undefined | null) => { if (n != null && Number.isFinite(n) && n >= 2 && n <= 60) best = best == null ? n : Math.max(best, n); };
  for (const [field, raw] of [["preferences", cols.preferences], ["other_requests", cols.other_requests], ["ng_points", cols.ng_points]] as const) {
    for (const c of String(raw ?? "").split(CLAUSE_SPLIT).map((x) => x.trim()).filter(Boolean)) {
      if (SOFT_RE.test(c)) continue;
      if (field === "ng_points" && NG_BARE_FIRST_RE.test(c.normalize("NFKC"))) { take(2); continue; }
      for (const p of readOther(c).parts) {
        if (p.item !== "floor_level" || p.norm?.floorMin == null) continue;
        if (p.strength === "second" || p.strength === "unsure") continue;
        take(p.norm.floorMin);
      }
    }
  }
  return best;
}

export type FloorMinPlan = { write: number | null; stale: boolean; computed: number | null; current: number | null };

/** 書くかどうか（純関数）: 読めた数が今の列と違う時だけ書く。読めないのに列がある時は消さずに stale の印だけ */
export function planFloorMin(cols: FloorMinCols): FloorMinPlan {
  const computed = floorMinFromConditions(cols);
  const current = typeof cols.floor_min === "number" ? cols.floor_min : null;
  if (computed != null && computed !== current) return { write: computed, stale: false, computed, current };
  return { write: null, stale: computed == null && current != null, computed, current };
}

type Sb = { from: (t: string) => any }; // eslint-disable-line @typescript-eslint/no-explicit-any

/** 条件の欄を書いた後に呼ぶ（スイッチ off なら何もしない・失敗しても止めない） */
export async function syncFloorMinColumn(sb: Sb, customerId: string | number, source: string, env: Env = envOf()): Promise<FloorMinPlan | null> {
  if (!floorMinStoreOn(env)) return null;
  try {
    const { data, error } = await sb.from("property_customers").select("preferences, ng_points, other_requests, floor_min").eq("id", customerId).maybeSingle();
    if (error || !data) return null;
    const plan = planFloorMin(data as FloorMinCols);
    if (plan.write != null) {
      const { error: upErr } = await sb.from("property_customers").update({ floor_min: plan.write }).eq("id", customerId);
      console.log(JSON.stringify({ tag: "floor_min_store", customerId, source, from: plan.current, to: plan.write, error: upErr?.message ?? null }));
    } else if (plan.stale) {
      console.log(JSON.stringify({ tag: "floor_min_stale", customerId, source, current: plan.current }));
    }
    return plan;
  } catch (e) {
    console.warn("[floor-min-store]", e instanceof Error ? e.message : e);
    return null;
  }
}
