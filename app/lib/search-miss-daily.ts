// app/lib/search-miss-daily.ts — 物件検索の「外れ」を1日分数えて、一番弱い所を1つ出す（純関数・DB/LLM なし）
//
// 2026-12-09 作業員L 2代目（統括役の頼み・台帳 #474「統括Pro の質を試験と自己改善のサイクルにつなぐ」の最初の一歩）:
//   今の毎日の数は「検索の機械が動いたか」（search-audit-daily：失敗・止まり・重い札）と
//   「統括Pro 自身の状態」（search-quality-daily：土台 F の ✓・完成度・原因の型）だけで、
//   「検索の答えがお客様に合っていたか」（0件・条件違い・こだわりの地図との食い違い）を毎日数える口が無い。
//   → 1日分の search_audits と、その回のお客様の地図（condition_tiers.pref_map）から、外れを3つの型で数える:
//     ① zero          … 0件（ZERO_CONFIRMED／ZERO_UNCONFIRMED・result.property_count=0・手順の印 rows=0＝count_from_steps）
//                        ※「前回の検索の後に新しい物件なし」（zero_confirmed:*:no_newer_than_last）は外れでない（数えない）
//                        ※ 2026-12-25（#474）1件でも送った回・失敗で終わった回（error_kind・時間切れ・ERROR_* の札）も0件でない（isZeroRun）
//     ② cond          … 条件違い（入れようとした条件とお客様の登録・入った値が違う札: RENT_MISMATCH・FLOOR_PLAN_DROPPED・
//                        CONDITION_STALE・CONDITION_DRIFT（bad）・CONDITION_MISREAD）
//     ③ pref_must     … 地図の必須・第一（must/first）の項目が、検索に入っていない（入れようとした条件に値が無い）
//        pref_soft_zero … 0件の回で、地図の第二・要確認（second/unsure）＝ゆるめてよい項目を入れたまま検索していた
//   一番弱い所 = （型×項目×サイト）で回数が一番多い物（同数は 型の順 ①→③）。
//   判定できない回（人が止めた・2本目の幽霊・終わっていない）は数えない（止まりは search-audit-daily と統括Pro の audits が見ている）。
//   地図は readPrefMap だけで読む（作業員C の約束）。要確認に下げた項目（needs_check）は使わない。
import { countFromSteps } from "./search-audit-count";
import { readPrefMap, relaxOrderOf, PREF_KEY_JA, type PrefKey, type PrefMap } from "./pref-map";
import type { AuditCheck } from "./search-audit-check";
import { isThinDayMetric } from "./quality-thin-day"; // 2027-01-02 作業員W2（#2255 の次）: 一番弱い所の読みは材料の足りない日の行（pro_search_miss_weakest:_thin）を外す

export type MissKind = "zero" | "cond" | "pref_must" | "pref_soft_zero";
export const MISS_KINDS: ReadonlyArray<MissKind> = ["zero", "cond", "pref_must", "pref_soft_zero"];
export const MISS_KIND_JA: Record<MissKind, string> = {
  zero: "0件",
  cond: "条件違い",
  pref_must: "地図の必須・第一が検索に入っていない",
  pref_soft_zero: "0件なのに地図でゆるめてよい項目を入れたまま",
};

export type MissRun = {
  run_id: string;
  created_at: string;
  site?: string | null;
  status?: string | null;
  error_kind?: string | null;
  property_customer_id?: string | null;
  checks?: AuditCheck[] | null;
  intended?: Record<string, unknown> | null;
  result?: Record<string, unknown> | null;
  steps?: unknown;
};

export type RunMiss = { judged: boolean; why_not?: string; misses: Array<{ kind: MissKind; item: PrefKey | "other" }> };

/** 検索の欄で地図の項目と比べられる物（入れようとした条件の鍵） */
const INTENDED_KEY: Partial<Record<PrefKey, string[]>> = {
  rent: ["rent_max"],
  floor_plan: ["floor_plan"],
  walk: ["walk_minutes"],
  building_age: ["building_age"],
  area: ["station_names", "route_ids", "city_codes", "ward_names", "ward_name", "detail_ward", "detail_area", "itandi_lines", "reins_station_pairs", "reins_line"],
};

const has = (v: unknown): boolean => (Array.isArray(v) ? v.length > 0 : v != null && String(v).trim() !== "");

function intendedHas(intended: Record<string, unknown> | null | undefined, item: PrefKey): boolean | null {
  const keys = INTENDED_KEY[item];
  if (!keys || !intended) return null; // 比べられない
  return keys.some((k) => has(intended[k]));
}

/** 条件違いの札 → 項目 */
export function condItemOf(c: Pick<AuditCheck, "code" | "cause_key" | "severity">): PrefKey | "other" | null {
  const ck = String(c.cause_key ?? "");
  switch (c.code) {
    case "RENT_MISMATCH": return c.severity === "bad" ? "rent" : null;
    case "FLOOR_PLAN_DROPPED": return "floor_plan";
    case "CONDITION_STALE": return c.severity === "bad" ? "other" : null;
    case "CONDITION_DRIFT": {
      if (c.severity !== "bad") return null;
      const f = ck.split(":")[2] ?? "";
      if (/rent/.test(f)) return "rent";
      if (/floor_plan|layout/.test(f)) return "floor_plan";
      if (/walk/.test(f)) return "walk";
      if (/age/.test(f)) return "building_age";
      if (/station|area|ward|route|city/.test(f)) return "area";
      return "other";
    }
    case "CONDITION_MISREAD": {
      if (/:rent/.test(ck)) return "rent";
      if (/:floor_plan/.test(ck)) return "floor_plan";
      if (/:walk/.test(ck)) return "walk";
      if (/:age/.test(ck)) return "building_age";
      return "other";
    }
    default: return null;
  }
}

/** 0件だったか（読めなければ false） */
export function isZeroRun(r: Pick<MissRun, "checks" | "result" | "steps"> & Partial<Pick<MissRun, "error_kind">>): boolean {
  // 2026-12-25 作業員W2（#474）: 1件でも送った回は0件ではない。点検の札（ZERO_*）は書いた時の決まりのまま DB に残る＝12/13〜23 の送った回の札（read_rows が送った回でも 0）を信じない
  const sent = Number((r.result ?? {}).sent_count);
  if (Number.isFinite(sent) && sent > 0) return false;
  const checks = r.checks ?? [];
  // 2026-12-25 作業員W2（#474・同じ型）: 失敗で終わった回も0件ではない（結果を読み終わる前に止まった）。点検の札の決まりと揃える＝search-audit-check の結果の所は
  //   失敗の種類（error_kind・失敗の文の推定）も結果の読み終わりの時間切れも無い時だけ0件を見る（裏が落ちた loop_lost は zero: false・「0件とは限らない」）。
  //   下の札の無い回の代わりの読み（property_count・手順の印）は、拡張 2.8.341 から数えていない数も 0 になるので、失敗の回を0件にしていた（12/17 の idle_close の1回＝11/25〜12/24 の失敗で終わった回 2回のうち1回）
  if (r.error_kind) return false;
  if ((r.result ?? {}).batch_timed_out === true) return false;
  if (checks.some((c) => String(c.code).startsWith("ERROR_") || c.code === "LOOP_LOST")) return false;
  if (checks.some((c) => c.code === "ZERO_CONFIRMED" && /:no_newer_than_last$/.test(String(c.cause_key)))) return false;
  if (checks.some((c) => c.code === "ZERO_CONFIRMED" || c.code === "ZERO_UNCONFIRMED")) return true;
  const res = r.result ?? {};
  if (res.stopped_at_last_search) return false;
  if (res.property_count === 0) return true;
  const cfs = (res.count_from_steps as { rows_after_search?: number | null } | undefined) ?? countFromSteps(r.steps);
  return cfs?.rows_after_search === 0;
}

/** 1回の検索の外れ（map はその回のお客様の地図・無ければ ③は見ない） */
export function missOfRun(r: MissRun, map: PrefMap | null): RunMiss {
  if (r.error_kind === "stopped") return { judged: false, why_not: "人が止めた", misses: [] };
  if ((r.checks ?? []).some((c) => c.code === "DOUBLE_FILL")) return { judged: false, why_not: "2本目（幽霊）", misses: [] };
  if (r.status !== "finished") return { judged: false, why_not: "終わっていない", misses: [] };
  const misses: RunMiss["misses"] = [];
  const zero = isZeroRun(r);
  if (zero) misses.push({ kind: "zero", item: "other" });
  const condSeen = new Set<string>();
  for (const c of r.checks ?? []) {
    const it = condItemOf(c);
    if (it && !condSeen.has(it)) { condSeen.add(it); misses.push({ kind: "cond", item: it }); }
  }
  for (const p of map?.items ?? []) {
    if (p.needs_check) continue;
    const got = intendedHas(r.intended, p.item);
    if (got == null) continue;
    if ((p.strength === "must" || p.strength === "first") && !got) misses.push({ kind: "pref_must", item: p.item });
    else if (zero && (p.strength === "second" || p.strength === "unsure") && got) misses.push({ kind: "pref_soft_zero", item: p.item });
  }
  return { judged: true, misses };
}

// ─── 0件の回のゆるめてよい項目（台帳 #474・統括役 12/25 19時の決め・記録だけ）─────────────
/**
 * 2026-12-25 作業員W2（#474・数えるだけ＝外れの型・一番弱い所・quality_daily の行・朝の1枚は変えない）:
 *   0件の回で、地図のゆるめてよい項目を検索に入れたままだったかを、ゆるめる順の位置ごとに数える。
 *     ゆるめる順1＝relaxOrderOf の先頭（条件の段 pref-map-tiers が最初にゆるめる1手に使う物と同じ・同じ順位は項目の並び）
 *     ゆるめる順2以降＝relaxOrderOf の2つ目から／ゆるめる順なし＝relax_rank の無い第二・要確認（今の pref_soft_zero と同じ集まり）
 *   検索の欄と比べられない項目（設備・入居時期・初期費用・階・広さ・通勤・ペット・その他＝INTENDED_KEY に無い）は入れたかが分からない
 *   ＝入れたまま／外していた に混ぜず、別の行（not_comparable）に数だけ出す。必須・NG・要確認に下げた項目（needs_check）は使わない（今と同じ）。
 *   12/25 夜の DB（軽い数え）: 地図あり 419人のうち relax_rank のある地図は 5人・condition_tiers.relax_order は 0人（PREF_MAP_RELAX_ORDER off）・
 *   第二／要確認のある地図 70人。地図の項目 2,449 のうち第一が 2,270（93%・419人全員）・第二 28・要確認 48・必須 23・NG 80・relax_rank つき 12。
 *   この数えを 12/06〜12/23 の検索に当てると、判定した0件の回 12回（地図あり 9・地図なし 3）のうち、ゆるめてよい項目のある地図は 0回
 *   ＝0件の回の地図は全部、順の無い第一・必須・NG・要確認に下げた項目だけ（ゆるめる順も第二・要確認も無い）。今の pref_soft_zero が 0 のままなのも同じ訳（地図の強さの読みの土台）
 */
export type RelaxPos = "rank1" | "rank2p" | "none";
export const RELAX_POSES: ReadonlyArray<RelaxPos> = ["rank1", "rank2p", "none"];
export const RELAX_POS_JA: Record<RelaxPos, string> = { rank1: "ゆるめる順1", rank2p: "ゆるめる順2以降", none: "ゆるめる順なし（第二・要確認）" };
export type RelaxState = "kept" | "dropped" | "not_comparable";
export type ZeroRelaxCell = { pos: RelaxPos; item: PrefKey; state: RelaxState };

/** 0件の回の、地図のゆるめてよい項目（ゆるめる順のある項目＋順の無い第二・要確認）。0件でない回・地図が無い回は [] */
export function zeroRelaxOfRun(r: MissRun, map: PrefMap | null): ZeroRelaxCell[] {
  if (!map || !isZeroRun(r)) return [];
  const order = relaxOrderOf(map);
  const out: ZeroRelaxCell[] = [];
  const seen = new Set<PrefKey>();
  for (const p of map.items) {
    if (p.needs_check || seen.has(p.item) || p.strength === "must" || p.strength === "ng") continue;
    const idx = order.indexOf(p.item);
    if (idx < 0 && p.strength !== "second" && p.strength !== "unsure") continue; // 順の無い第一はゆるめてよい項目でない
    seen.add(p.item);
    const got = intendedHas(r.intended, p.item);
    out.push({ pos: idx === 0 ? "rank1" : idx > 0 ? "rank2p" : "none", item: p.item, state: got == null ? "not_comparable" : got ? "kept" : "dropped" });
  }
  return out;
}

export type ZeroRelaxDaily = {
  /** 判定した0件の回のうち地図があった回／無かった回（足すと kinds.zero） */
  zero_with_map: number;
  zero_no_map: number;
  /** 地図はあったが、ゆるめてよい項目が1つも無かった0件の回 */
  no_relax: number;
  /** 位置×項目×入れたか の回数（位置の順・多い順） */
  cells: Array<ZeroRelaxCell & { n: number; runs: string[] }>;
};
const RELAX_STATES: ReadonlyArray<RelaxState> = ["kept", "dropped", "not_comparable"];

export type MissDaily = {
  site: string;
  runs: number;
  judged: number;
  /** 型ごとの回数（1回に同じ型が何項目あっても1回） */
  kinds: Record<MissKind, number>;
  /** 型×項目の回数（多い順） */
  cells: Array<{ kind: MissKind; item: PrefKey | "other"; n: number; runs: string[] }>;
  /** 地図があった回 */
  with_map: number;
  not_judged: Record<string, number>;
  /** 0件の回のゆるめてよい項目（#474・記録だけ・quality_daily には書かない） */
  zero_relax: ZeroRelaxDaily;
};

/** 1日分をサイトごと（と all）に数える。maps は property_customer_id → condition_tiers を持つ行 */
export function buildMissDaily(
  runs: ReadonlyArray<MissRun>,
  customers: ReadonlyMap<string, { condition_tiers?: unknown }>,
): MissDaily[] {
  const by = new Map<string, MissDaily & { cellMap: Map<string, { kind: MissKind; item: PrefKey | "other"; n: number; runs: string[] }>; relaxMap: Map<string, ZeroRelaxDaily["cells"][number]> }>();
  const get = (site: string) => by.get(site) ?? by.set(site, {
    site, runs: 0, judged: 0, kinds: { zero: 0, cond: 0, pref_must: 0, pref_soft_zero: 0 }, cells: [], with_map: 0, not_judged: {}, cellMap: new Map(),
    zero_relax: { zero_with_map: 0, zero_no_map: 0, no_relax: 0, cells: [] }, relaxMap: new Map(),
  }).get(site)!;
  for (const r of runs) {
    const map = r.property_customer_id ? readPrefMap(customers.get(r.property_customer_id) ?? null) : null;
    const m = missOfRun(r, map);
    // 2026-12-25 作業員W2（#474・記録だけ）: 判定した0件の回のゆるめてよい項目（外れの型・一番弱い所の数は変えない）
    const zero = m.judged && m.misses.some((x) => x.kind === "zero");
    const zr = zero && map ? zeroRelaxOfRun(r, map) : [];
    for (const site of [String(r.site ?? "?"), "all"]) {
      const d = get(site);
      d.runs++;
      if (!m.judged) { d.not_judged[m.why_not ?? "?"] = (d.not_judged[m.why_not ?? "?"] ?? 0) + 1; continue; }
      d.judged++;
      if (map) d.with_map++;
      for (const k of new Set(m.misses.map((x) => x.kind))) d.kinds[k]++;
      for (const x of m.misses) {
        const key = `${x.kind}|${x.item}`;
        const c = d.cellMap.get(key) ?? d.cellMap.set(key, { kind: x.kind, item: x.item, n: 0, runs: [] }).get(key)!;
        c.n++;
        if (c.runs.length < 5) c.runs.push(String(r.run_id).slice(0, 8));
      }
      if (zero && !map) d.zero_relax.zero_no_map++;
      else if (zero) {
        d.zero_relax.zero_with_map++;
        if (!zr.length) d.zero_relax.no_relax++;
        for (const x of zr) {
          const key = `${x.pos}|${x.item}|${x.state}`;
          const c = d.relaxMap.get(key) ?? d.relaxMap.set(key, { ...x, n: 0, runs: [] }).get(key)!;
          c.n++;
          if (c.runs.length < 5) c.runs.push(String(r.run_id).slice(0, 8));
        }
      }
    }
  }
  return [...by.values()].map(({ cellMap, relaxMap, ...d }) => ({
    ...d,
    cells: [...cellMap.values()].sort((a, b) => b.n - a.n || MISS_KINDS.indexOf(a.kind) - MISS_KINDS.indexOf(b.kind)),
    zero_relax: {
      ...d.zero_relax,
      cells: [...relaxMap.values()].sort((a, b) => RELAX_POSES.indexOf(a.pos) - RELAX_POSES.indexOf(b.pos) || b.n - a.n
        || RELAX_STATES.indexOf(a.state) - RELAX_STATES.indexOf(b.state) || a.item.localeCompare(b.item)),
    },
  })).sort((a, b) => (a.site === "all" ? 1 : b.site === "all" ? -1 : b.runs - a.runs));
}

/**
 * 0件の回のゆるめてよい項目の2行（#474・記録だけ）。1行目＝検索の欄と比べられる項目の 入れたまま／外していた（位置ごと）、
 *   2行目＝比べられない項目（設備・入居時期・初期費用・階・広さ ほか）の数だけ。判定した0件の回が無ければ []
 */
export function zeroRelaxLines(d: MissDaily): string[] {
  const z = d.zero_relax;
  if (!z || (!z.zero_with_map && !z.zero_no_map)) return [];
  const part = (pos: RelaxPos, state: RelaxState) => {
    const cs = z.cells.filter((c) => c.pos === pos && c.state === state);
    return { n: cs.reduce((a, c) => a + c.n, 0), items: cs.map((c) => `${PREF_KEY_JA[c.item]} ${c.n}`).join("・") };
  };
  const show = (x: { n: number; items: string }) => `${x.n}${x.items ? `（${x.items}）` : ""}`;
  const cmp = RELAX_POSES.map((p) => `${RELAX_POS_JA[p]} 入れたまま ${show(part(p, "kept"))}・外していた ${show(part(p, "dropped"))}`).join("／");
  const nc = RELAX_POSES.map((p) => `${RELAX_POS_JA[p]} ${show(part(p, "not_comparable"))}`).join("／");
  return [
    `- 0件の回のゆるめてよい項目（${d.site}・#474・記録だけ）: 地図あり0件 ${z.zero_with_map}回（ゆるめてよい項目なし ${z.no_relax}回）・地図なし0件 ${z.zero_no_map}回｜${cmp}`,
    `- 　検索の欄と比べられない項目（設備・入居時期・初期費用・階・広さ ほか・入れたかは分からない・${d.site}）: ${nc}`,
  ];
}

const itemJa = (it: PrefKey | "other") => (it === "other" ? "" : `（${PREF_KEY_JA[it]}）`);

/** 一番弱い所（無ければ null） */
export function weakestOf(d: MissDaily): MissDaily["cells"][number] | null {
  return d.cells[0] ?? null;
}

export function missDailyLine(d: MissDaily): string {
  const w = weakestOf(d);
  const k = MISS_KINDS.map((x) => `${MISS_KIND_JA[x]} ${d.kinds[x]}`).join("・");
  return `- 物件検索の外れ（${d.site}）: 判定 ${d.judged}回／${d.runs}回（地図あり ${d.with_map}）・${k}・一番弱い所 ${w ? `${MISS_KIND_JA[w.kind]}${itemJa(w.item)} ${w.n}回（例 ${w.runs.join(",")}）` : "—"}`;
}

/** quality_daily の行（scope=all・サイトは metric の後ろ）。書くかどうかは呼ぶ側（台本）が決める */
export function missDailyRows(d: MissDaily): Array<{ metric: string; value: number; n: number; detail: Record<string, unknown> }> {
  const rows = MISS_KINDS.map((k) => ({ metric: `pro_search_miss:${k}:${d.site}`, value: d.kinds[k], n: d.judged, detail: { cells: d.cells.filter((c) => c.kind === k).slice(0, 8) } }));
  const w = weakestOf(d);
  rows.push({ metric: `pro_search_miss_weakest:${d.site}`, value: w?.n ?? 0, n: d.judged, detail: { cells: w ? [w] : [], label: w ? `${MISS_KIND_JA[w.kind]}${itemJa(w.item)}` : null } as never });
  return rows;
}

/**
 * 毎朝の1枚（scripts/self-improve.ts）の1行: quality_daily の pro_search_miss_weakest:<site> の最新の日を、前の日と比べる（記録だけ）。
 *   行は cron（SEARCH_MISS_DAILY が on の時だけ書く）からしか来ない＝行が無ければ null（off の間は何も出さない＝同じスイッチ）。
 *   直しの候補: 一番弱い所の回数が前の日より増えた時だけ。
 */
export function missWeakestMorningLine(rows: ReadonlyArray<{ day: string; metric: string; value: number | string | null; n?: number | null; detail?: unknown }>): { line: string | null; fixes: string[] } {
  const ws = rows.filter((r) => r.metric.startsWith("pro_search_miss_weakest:") && !isThinDayMetric(r.metric));
  const day = [...new Set(ws.map((r) => r.day))].sort().pop();
  if (!day) return { line: null, fixes: [] };
  const prevDay = new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  const parts: string[] = [];
  const fixes: string[] = [];
  for (const site of ["all", "realpro", "itandi"]) {
    const r = ws.find((x) => x.day === day && x.metric === `pro_search_miss_weakest:${site}`);
    if (!r) continue;
    const label = ((r.detail as { label?: string | null } | null)?.label) ?? null;
    const v = Number(r.value ?? 0);
    const p = ws.find((x) => x.day === prevDay && x.metric === `pro_search_miss_weakest:${site}`);
    const pv = p ? Number(p.value ?? 0) : null;
    parts.push(`${site} ${label ? `${label} ${v}回` : "なし"}／判定 ${r.n ?? "—"}回${pv == null ? "" : `（前の日 ${pv >= 0 && v - pv >= 0 ? "+" : ""}${v - pv}）`}`);
    if (pv != null && v > pv && label) fixes.push(`物件検索の外れの一番弱い所が前の日より増えた（${site}・${label} ${pv}→${v}）→ 作業員L2・台帳 #474`);
  }
  return { line: `- 物件検索の外れ（${day}・一番弱い所）: ${parts.join("・") || "—"}（作業員L2・台帳 #474・pro_search_miss）`, fixes };
}

// ─── 統括Pro の材料（台帳 #474 の案3・PRO_SEARCH_MISS_CAUSE・既定 off）─────────────────────────
/** 一番弱い外れ（型×項目×サイト）。quality_daily の pro_search_miss_weakest:<site> の detail.cells[0] から */
export type MissWeakest = { day: string; site: string; kind: MissKind; item: string; n: number; judged: number | null };
export const MISS_EVIDENCE_LABEL = "物件検索の外れ（一番弱い所）";

/** quality_daily の行から、最新の日の一番弱い外れ（site を先に・無ければ all）。回数 0 や形の違う行は null */
export function weakestFromQdRows(rows: ReadonlyArray<{ day: string; metric: string; value: number | string | null; n?: number | null; detail?: unknown }>, site = "all"): MissWeakest | null {
  const ws = rows.filter((r) => r.metric.startsWith("pro_search_miss_weakest:") && !isThinDayMetric(r.metric));
  const day = [...new Set(ws.map((r) => r.day))].sort().pop();
  if (!day) return null;
  const r = ws.find((x) => x.day === day && x.metric === `pro_search_miss_weakest:${site}`) ?? ws.find((x) => x.day === day && x.metric === "pro_search_miss_weakest:all");
  const c = ((r?.detail as { cells?: Array<{ kind?: string; item?: string; n?: number }> } | null)?.cells ?? [])[0];
  if (!r || !c || !MISS_KINDS.includes(c.kind as MissKind) || !(Number(c.n) > 0)) return null;
  return { day, site: r.metric.split(":")[1] ?? site, kind: c.kind as MissKind, item: String(c.item ?? "other"), n: Number(c.n), judged: r.n == null ? null : Number(r.n) };
}

/** 統括Pro の根拠の1行（決まった形＝凍結した問題集の再生でも読み直せる） */
export function missEvidenceRow(w: MissWeakest): { label: string; value: string; guessed: boolean } {
  const ja = `${MISS_KIND_JA[w.kind]}${w.item === "other" ? "" : `（${PREF_KEY_JA[w.item as PrefKey] ?? w.item}）`}`;
  return { label: MISS_EVIDENCE_LABEL, value: `型=${w.kind} 項目=${w.item} サイト=${w.site} 回=${w.n} 判定=${w.judged ?? "?"} 日=${w.day}｜${ja} ${w.n}回／判定${w.judged ?? "?"}回`, guessed: false };
}

/** 根拠の行から読み直す（無い・形が違えば null） */
export function parseMissEvidence(ev: ReadonlyArray<{ label?: string; value?: string }>): MissWeakest | null {
  const row = ev.find((e) => e.label === MISS_EVIDENCE_LABEL);
  const m = String(row?.value ?? "").match(/型=(\S+) 項目=(\S+) サイト=(\S+) 回=(\d+) 判定=(\d+|\?) 日=(\d{4}-\d{2}-\d{2})/);
  if (!m || !MISS_KINDS.includes(m[1] as MissKind)) return null;
  return { kind: m[1] as MissKind, item: m[2], site: m[3], n: Number(m[4]), judged: m[5] === "?" ? null : Number(m[5]), day: m[6] };
}

// ─── 段A の凍結問題の候補（台帳 #474 の案4）─────────────────────────
/** 一番弱い外れ（型×項目）に当たった回。site が all でなければそのサイトだけ */
export function runsHittingWeakest(
  runs: ReadonlyArray<MissRun & { id?: number | string | null }>,
  customers: ReadonlyMap<string, { condition_tiers?: unknown }>,
  w: Pick<MissWeakest, "kind" | "item" | "site">,
): Array<{ id: number | string | null; run_id: string; site: string; created_at: string; kind: MissKind; item: string }> {
  const out: Array<{ id: number | string | null; run_id: string; site: string; created_at: string; kind: MissKind; item: string }> = [];
  for (const r of runs) {
    if (w.site !== "all" && String(r.site ?? "") !== w.site) continue;
    const map = r.property_customer_id ? readPrefMap(customers.get(r.property_customer_id) ?? null) : null;
    const m = missOfRun(r, map);
    if (m.misses.some((x) => x.kind === w.kind && x.item === w.item)) {
      out.push({ id: r.id ?? null, run_id: String(r.run_id), site: String(r.site ?? "?"), created_at: r.created_at, kind: w.kind, item: w.item });
    }
  }
  return out;
}

/** 段A（scripts/search-pro-exam/truth.json）に足す候補の形。log_id は一番弱い外れの行を根拠に持つ統括Pro の行（無ければ null＝PRO_SEARCH_MISS_CAUSE の後を待つ） */
export type MissExamCandidate = {
  id: string;
  log_id: number | null;
  source: string;
  note: string;
  atoms_all: string[];
  search_audit_ids: Array<number | string | null>;
  runs: string[];
};

export function missExamCandidate(
  w: MissWeakest,
  hits: ReadonlyArray<{ id: number | string | null; run_id: string }>,
  proLogs: ReadonlyArray<{ id: number; evidence?: ReadonlyArray<{ label?: string; value?: string }> | null }>,
): MissExamCandidate {
  const log = proLogs.find((l) => {
    const p = parseMissEvidence(l.evidence ?? []);
    return !!p && p.kind === w.kind && p.item === w.item && p.day === w.day;
  });
  return {
    id: `miss-${w.day}-${w.kind}-${w.item}-${w.site}`,
    log_id: log?.id ?? null,
    source: `search-miss-daily ${w.day} 一番弱い外れ（${w.kind}・${w.item}・${w.site}・${w.n}回／判定${w.judged ?? "?"}回）`,
    note: log ? "統括Pro の根拠にこの外れの行がある＝原子 c_search_miss_<型> を出すか見る" : "統括Pro の根拠にまだこの外れの行が無い（PRO_SEARCH_MISS_CAUSE を on にした後の行を待つ）",
    atoms_all: [`c_search_miss_${w.kind}`],
    search_audit_ids: hits.map((h) => h.id).slice(0, 20),
    runs: hits.map((h) => String(h.run_id).slice(0, 8)).slice(0, 20),
  };
}
