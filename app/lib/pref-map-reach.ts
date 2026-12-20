// app/lib/pref-map-reach.ts — こだわりの地図（condition_tiers.pref_map）がお客様に届いているかの朝の1行（記録だけ・PREF_MAP_REACH_MORNING 既定 off）
//
// 2026-12-15 作業員W3（統括役の頼み・最優先「物件検索とブレインの連携（こだわりの地図）」の残りの洗い出しの次の1つ）:
//   地図を読む側（PREF_MAP_JUDGE・PREF_MAP_TIERS・SEARCH_RESULT_PREF_LINE・PREF_MAP_WRITE_ARBITER・PREF_MAP_ARBITER_PATHS）は all。
//   ところが地図そのものが無い客には、読む側が all でも何も効かない。12/15 昼に新しい客 13人で、条件のある 11人のうち地図の合流を通ったのは 5人だった
//   （作る口が合流を通らない＝CUSTOMER_CREATED_TIERS・CUSTOMER_TIERS_ON_READ で直した・既定 off）。
//   段を上げた後に「地図の無い客が減ったか」を毎朝の数で見られるようにする（減らなければ別の作る口が残っている）。
//
// 数える物（直近の窓に作った・書き直したお客様の行・条件のある客だけ・merged は除く）:
//   条件のある客の数／地図ありの数と割合／地図の無い客（id8 を5人まで）／地図の項目の出どころ（form・message・columns）／必須・NG の項目の数
// 純関数（DB・LLM なし）。読むのは呼び手（scripts/self-improve.ts の朝の1行）。止める: PREF_MAP_REACH_MORNING を off（既定 off）
import { stagedOnGlobal } from "./staged-global";
import { readPrefMap } from "./pref-map";

type Env = Record<string, string | undefined>;
export const prefMapReachMorningOn = (env: Env = typeof process !== "undefined" ? process.env : {}): boolean =>
  stagedOnGlobal("PREF_MAP_REACH_MORNING", env);

/** 条件があると数える列（地図の作り手が読む主な列） */
export const REACH_CONDITION_COLUMNS = ["desired_area", "floor_plan", "rent_max", "rent_min", "initial_cost_limit", "move_in_time"] as const;
export type ReachRow = { id: string; status?: string | null; condition_tiers?: unknown } & Partial<Record<(typeof REACH_CONDITION_COLUMNS)[number], unknown>>;

export type ReachSummary = {
  days: number;
  withCond: number;
  withMap: number;
  missing: string[];
  src: { form: number; message: number; columns: number };
  must: number;
  ng: number;
};

const filled = (v: unknown): boolean => v !== null && v !== undefined && String(v).trim() !== "" && String(v).trim() !== "0";

export function hasCondition(r: ReachRow): boolean {
  return REACH_CONDITION_COLUMNS.some((k) => filled(r[k]));
}

export function prefMapReachSummary(rows: ReadonlyArray<ReachRow>, days: number): ReachSummary {
  const s: ReachSummary = { days, withCond: 0, withMap: 0, missing: [], src: { form: 0, message: 0, columns: 0 }, must: 0, ng: 0 };
  for (const r of rows) {
    if ((r.status ?? "") === "merged" || !hasCondition(r)) continue;
    s.withCond++;
    const m = readPrefMap(r);
    if (!m || !m.items.length) { s.missing.push(String(r.id ?? "").slice(0, 8)); continue; }
    s.withMap++;
    for (const it of m.items) {
      s.src[it.src]++;
      if (it.strength === "must") s.must++;
      if (it.strength === "ng") s.ng++;
    }
  }
  return s;
}

/** 朝の1行。地図の無い客がいれば 🟡（半分以上なら 🔴）。条件のある客が0なら数だけ */
export function prefMapReachMorningLine(s: ReachSummary): string {
  if (!s.withCond) return `- こだわりの地図の届き（${s.days}日）: 条件のある新しい・書き直した客 0人`;
  const pct = Math.round((s.withMap / s.withCond) * 100);
  const miss = s.withCond - s.withMap;
  const mark = miss === 0 ? "🟢" : miss * 2 >= s.withCond ? "🔴" : "🟡";
  const ids = s.missing.slice(0, 5).join("・");
  return `- ${mark} こだわりの地図の届き（${s.days}日）: 条件のある客 ${s.withCond}人のうち地図あり ${s.withMap}人（${pct}%）` +
    `${miss ? `・地図なし ${miss}人（${ids}${s.missing.length > 5 ? "…" : ""}）` : ""}` +
    `｜項目の出どころ 書式${s.src.form}・発言${s.src.message}・列${s.src.columns}｜必須${s.must}・NG${s.ng}` +
    `${miss ? "｜地図なしが減らない時は作る口の合流（CUSTOMER_CREATED_TIERS・CUSTOMER_TIERS_ON_READ）の段を見る" : ""}`;
}

/** 呼び手の読み（直近 days 日に作った・書き直した行だけ＝軽い）。select の文字列はここで1つに */
export const REACH_SELECT = `id,status,condition_tiers,${REACH_CONDITION_COLUMNS.join(",")}`;
