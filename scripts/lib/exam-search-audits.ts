// scripts/lib/exam-search-audits.ts — 試験の横のファイル「問題ごとの元のお客様の前回の検索（search_audits）の写し」の形と作り方（純関数・作業員W1・2026-12-28・#1759 ②）
//
// 統括役 12/28 9時台の OK（案1）: 本番の search_audits には書かない。問題集（problems.json）も変えない。写しは試験の置き場（exam-cache）の search-audits/ に置き、
//   scripts/brain-exam.ts はファイルがある時だけ場所を EXAM_SEARCH_AUDITS_FILE に・問題ごとに EXAM_PROBLEM_ID を置く。読むのは app/lib/condition-map-brain の試験の回だけ。
// 入れる物（条件 3）: 問題の id・サイト・検索の形（area_mode）・欄の値（条件の地図が見る欄だけ）・元の番の何分前か（agoMin）。
//   会話の id・お客様の id・名前・電話・メモは入れない（下の名簿の欄だけを写す・上書きの欄は「上書きあり」の印 true だけ）。
// 作るのは scripts/exam-search-audits-build.ts（DB は id で引く軽い読みだけ）。
import { join } from "node:path";
import { CONDITION_MAP_LOOKBACK_DAYS, latestAuditPerSite, type ExamSideAudit, type ExamSideFile } from "../../app/lib/condition-map-brain";
import type { AuditLike } from "../../app/lib/condition-map-measure";

export const SIDE_DIR = "search-audits";
export const SIDE_NAME = "problem-search-audits.json";
/** 横のファイルの場所（試験の置き場の下・scripts/brain-exam.ts の1行と同じ所） */
export const sideFileOf = (examCacheRootDir: string): string => join(examCacheRootDir, SIDE_DIR, SIDE_NAME);

/** 前回の検索の写し（customer_snapshot）で残す欄: 条件の地図の観測（condition-map-measure.auditObs → search-condition-drift.conditionDrift の家賃・間取り・築年数・徒歩、
 *  駅の検索の areaStationReached）と、検索の後に条件が変わったかの見比べ（condition-map-brain.CHANGE_COLUMNS）が読む欄だけ */
export const SIDE_SNAPSHOT_KEYS = ["desired_area", "floor_plan", "layout", "rent_max", "max_rent", "building_age", "walk_minutes"] as const;
/** スタッフが検索の値を上書きした欄（_search_override）: その欄は比べない。値は写さず「上書きあり」の印 true だけ */
export const SIDE_OVERRIDE_KEYS = ["location", "floor_plan", "rent_max", "building_age", "walk_minutes"] as const;
/** 拡張が入れようとした値（intended）で残す欄 */
export const SIDE_INTENDED_KEYS = ["rent_max", "floor_plan", "building_age", "walk_minutes", "station_names", "is_wide"] as const;

const prim = (v: unknown): v is string | number | boolean | null => v === null || typeof v === "string" || typeof v === "number" || typeof v === "boolean";

/** 名簿の欄だけを写す（値は文字・数・真偽と、その並びだけ。文字は mask を通す）（純関数） */
export function pickSide(obj: unknown, keys: readonly string[], mask: (s: string) => string = (s) => s): Record<string, unknown> | null {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return null;
  const o = obj as Record<string, unknown>, out: Record<string, unknown> = {};
  for (const k of keys) {
    if (!(k in o)) continue;
    const v = o[k];
    if (prim(v)) out[k] = typeof v === "string" ? mask(v) : v;
    else if (Array.isArray(v) && v.every(prim)) out[k] = v.map((x) => (typeof x === "string" ? mask(x) : x));
  }
  return out;
}

/**
 * 1問ぶんの写し（純関数）: 元の番（atMs）より前の14日の検索（新しい順）→ サイトごとの前回1回（入れようとした値のある回）→ 名簿の欄だけ・何分前か。
 *   本番の condition-map-brain と同じ選び方（latestAuditPerSite・14日）。上書きの欄は値を写さず true の印だけ（比べないかどうかだけが要る）
 */
export function sideEntriesOf(rowsNewestFirst: readonly AuditLike[], atMs: number, mask: (s: string) => string = (s) => s): ExamSideAudit[] {
  const lo = atMs - CONDITION_MAP_LOOKBACK_DAYS * 86_400_000;
  const win = rowsNewestFirst.filter((r) => { const t = Date.parse(r.created_at); return Number.isFinite(t) && t >= lo && t < atMs; });
  return latestAuditPerSite(win).map((r) => {
    const snap = pickSide(r.customer_snapshot, SIDE_SNAPSHOT_KEYS, mask) ?? {};
    const ov = (r.customer_snapshot as Record<string, unknown> | null)?._search_override;
    if (ov && typeof ov === "object" && !Array.isArray(ov)) {
      const flags: Record<string, true> = {};
      for (const k of SIDE_OVERRIDE_KEYS) if ((ov as Record<string, unknown>)[k] != null) flags[k] = true;
      if (Object.keys(flags).length) snap._search_override = flags;
    }
    return { agoMin: Math.max(0, Math.round((atMs - Date.parse(r.created_at)) / 60_000)), site: r.site ?? null, area_mode: r.area_mode ?? null, intended: pickSide(r.intended, SIDE_INTENDED_KEYS, mask), customer_snapshot: snap };
  });
}

/** 横のファイルの全体（問題の id → 写し・写しの無い問題は入れない）。keys は入れた欄の名簿（値ではない） */
export type SideFileOut = ExamSideFile & { v: 1; builtAt: string; lookbackDays: number; problemsSha8: string; keys: { row: string[]; customer_snapshot: string[]; override: string[]; intended: string[] }; problems: Record<string, ExamSideAudit[]> };
export function sideFileJson(problems: Record<string, ExamSideAudit[]>, o: { builtAt: string; problemsSha8: string }): SideFileOut {
  const kept = Object.fromEntries(Object.entries(problems).filter(([, rows]) => rows.length));
  return {
    v: 1, builtAt: o.builtAt, lookbackDays: CONDITION_MAP_LOOKBACK_DAYS, problemsSha8: o.problemsSha8,
    keys: { row: ["agoMin", "site", "area_mode", "intended", "customer_snapshot"], customer_snapshot: [...SIDE_SNAPSHOT_KEYS, "_search_override"], override: [...SIDE_OVERRIDE_KEYS], intended: [...SIDE_INTENDED_KEYS] },
    problems: kept,
  };
}

/** 横のファイルに入った欄の名前の全部（値は出さない・報告用）（純関数） */
export function sideKeysUsed(f: { problems?: Record<string, ExamSideAudit[] | undefined> }): { row: string[]; customer_snapshot: string[]; override: string[]; intended: string[] } {
  const row = new Set<string>(), cs = new Set<string>(), ov = new Set<string>(), it = new Set<string>();
  for (const rows of Object.values(f.problems ?? {})) for (const r of rows ?? []) {
    Object.keys(r).forEach((k) => row.add(k));
    Object.keys(r.customer_snapshot ?? {}).forEach((k) => cs.add(k));
    const sov = ((r.customer_snapshot ?? {}) as Record<string, unknown>)._search_override as Record<string, unknown> | undefined;
    Object.keys(sov ?? {}).forEach((k) => ov.add(k));
    Object.keys(r.intended ?? {}).forEach((k) => it.add(k));
  }
  const s = (x: Set<string>) => [...x].sort();
  return { row: s(row), customer_snapshot: s(cs), override: s(ov), intended: s(it) };
}
