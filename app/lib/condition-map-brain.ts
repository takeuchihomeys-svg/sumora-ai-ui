// app/lib/condition-map-brain.ts — 条件の地図の「今切れている葉」を、ブレインの物件検索統括へ1行で渡す部品（既定 off・CONDITION_MAP_LINE・作業員W1・2026-12-27）
//
// #1759 柱4（地図のブレイン）・統括役 12/27 2時台の頼み「呼ばれない3つ…を包みにつなぐ・既定 off・印付き・brain-core は今の呼び出しのまま」:
//   condition-map.conditionMapLine（12/08 作業員L 2代目「統括につなぐ1行」）は作ってあったが、どこからも呼ばれていなかった
//   （memory/map_brain_reach_table.md の 5）。ここで、その客のサイトごとの前回の検索（search_audits の最新・14日以内・入れようとした値のある回）を
//   condition-map-measure.auditObs に当て、外れた葉（match=false）だけを1行にする。
//   呼ぶのは brain-pickup-tiers.brainPickupTiersMaterial の中（brain-core の今の呼び出し1行のまま・if/try はここ）。
//   ■ 本番の数（12/27 3時・読むだけ・LLM 0）: 14日の客×サイトの最新 30回で切れている葉のある客は 3（駅 1・間取り 2）・30日 8。
//     物差しを直す前の数え方（値が同じか）だと 14日 16客で、ほとんどが広げての決まった上乗せと要約の文の形だった
//     → 先に condition-map-measure を食い違いの正本 conditionDrift に寄せてからつないだ（このまま渡すと、わざと広げた家賃を「切れている」とブレインに言う）。
//   ■ 条件がその検索の後に変わった欄は渡さない（前回の検索の写しと今の行の値が違う＝次の検索は新しい値で回る）。
//   ■ 試験（LLM_TEST_MODE・LLM_TEST_FINAL_CLAUDE=1）では読まない: 試験は YUMA の条件の行に問題の条件を入れて回すので、YUMA の本当の検索の記録を読むと
//     どの問題にも同じ外れが付く。問題の写し（brain-exam-add の LEDGER_TABLES）に search_audits は無い＝試験の辞書は「写しに要る行が無い」
//     （scripts/lib/exam-snapshot-need の SNAPSHOT_NEED）。効き目は本番の影の比べで見る。
//   ■ 印 material_marks.condition_map＝渡した葉の数（渡した番だけ）。ログ brain:condition-map は数だけ（値・名前・言葉は出さない）。
//   ■ 渡すのは欄・段・サイト・向きだけ（家賃の額やお客様の言葉は出さない＝事実の材料。どう返すか・AIX にするかはブレインが決める）。
import type { SupabaseClient } from "@supabase/supabase-js";
import { conditionMapLine, CONDITION_FIELDS, type ConditionFieldName, type ConditionSite, type ConditionStageName } from "./condition-map";
import { auditObs, type AuditLike, type StoredSearchMode } from "./condition-map-measure";
import { stagedOnGlobal } from "./staged-global";

type Env = Record<string, string | undefined>;
export const CONDITION_MAP_LOOKBACK_DAYS = 14;
/** 既定 off（段階で読む・画面からも読める口） */
export const conditionMapLineOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOnGlobal("CONDITION_MAP_LINE", env);
/** 試験の回か（conductor-lessons と同じ見方） */
export const conditionMapExamRun = (env: Env) => !!String(env.LLM_TEST_MODE ?? "").trim() || String(env.LLM_TEST_FINAL_CLAUDE ?? "").trim() === "1";

export type ConditionCut = { field: ConditionFieldName; stage: ConditionStageName; site: ConditionSite | null; narrow: boolean };

/** サイトごとの前回の検索（新しい順の行 → サイトごとに最初の1回・入れようとした値のある回だけ）（純関数） */
export function latestAuditPerSite<T extends AuditLike>(rowsNewestFirst: readonly T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const r of rowsNewestFirst) {
    if (!r.intended) continue;
    const k = String(r.site ?? "");
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(r);
  }
  return out;
}

/** 欄 → 今の行と前回の検索の写しで見比べる列（条件がその検索の後に変わったかを見る） */
const CHANGE_COLUMNS: Partial<Record<ConditionFieldName, string[]>> = {
  rent: ["rent_max"], floor_plan: ["floor_plan"], building_age: ["building_age"], walk: ["walk_minutes"], area_station: ["desired_area"],
};
const same = (a: unknown, b: unknown) => String(a ?? "").normalize("NFKC").trim() === String(b ?? "").normalize("NFKC").trim();
/** その欄の条件が前回の検索の後に変わったか（今の行にその列が無い時は変わっていない扱い＝渡す） */
export function changedSinceSearch(field: ConditionFieldName, snapshot: Record<string, unknown> | null, current: Record<string, unknown> | null | undefined): boolean {
  if (!current || !snapshot) return false;
  return (CHANGE_COLUMNS[field] ?? []).some((c) => c in current && c in snapshot && !same(current[c], snapshot[c]));
}

/** 今切れている葉（純関数）: 前回の検索の観測のうち外れ（match=false）。同じ葉は1つ・欄は地図の正本の順・その後に変わった欄は外す */
export function conditionCutsOf(audits: readonly AuditLike[], storedMode?: StoredSearchMode, current?: Record<string, unknown> | null): ConditionCut[] {
  const m = new Map<string, ConditionCut>();
  for (const a of audits) {
    for (const o of auditObs(a, storedMode)) {
      if (o.match !== false || changedSinceSearch(o.field, a.customer_snapshot, current)) continue;
      const k = `${o.field}|${o.stage}|${o.site ?? ""}`;
      m.set(k, { field: o.field, stage: o.stage, site: o.site ?? null, narrow: !!o.narrow || !!m.get(k)?.narrow });
    }
  }
  const order = (f: ConditionFieldName) => CONDITION_FIELDS.findIndex((x) => x.name === f);
  return [...m.values()].sort((a, b) => order(a.field) - order(b.field) || String(a.site ?? "").localeCompare(String(b.site ?? "")));
}

const jstMd = (iso: string) => { const t = Date.parse(iso); if (!Number.isFinite(t)) return null; const d = new Date(t + 9 * 3_600_000); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`; };

/** 材料の1行（先頭の改行つき）。切れている葉が無ければ "" */
export function conditionMapMaterialText(cuts: readonly ConditionCut[], lastAtIso: string | null): string {
  const line = conditionMapLine(cuts);
  if (!line) return "";
  const ja = (f: ConditionFieldName) => CONDITION_FIELDS.find((x) => x.name === f)?.ja ?? f;
  const narrow = [...new Set(cuts.filter((c) => c.narrow).map((c) => ja(c.field)))];
  const day = lastAtIso ? jstMd(lastAtIso) : null;
  return `\n【条件の地図（前回の検索${day ? ` ${day}` : ""}・事実だけ。条件の要約と、拡張が検索に使った値の食い違い）】\n${line}${narrow.length ? `。狭い（欲しい物件が漏れるおそれ）: ${narrow.join("・")}` : ""}`;
}

export type ConditionMapMarks = Record<string, number> | ((k: string, n: number) => void);
function putMark(marks: ConditionMapMarks | undefined, n: number) {
  if (!marks || n <= 0) return;
  if (typeof marks === "function") marks("condition_map", n);
  else marks.condition_map = n;
}

async function readAudits(sb: SupabaseClient, customerId: string, sinceIso: string): Promise<AuditLike[]> {
  const { data, error } = await sb.from("search_audits").select("site, area_mode, created_at, customer_snapshot, intended")
    .eq("property_customer_id", customerId).gte("created_at", sinceIso).order("created_at", { ascending: false }).limit(12);
  if (error) throw new Error(error.message);
  return (data ?? []) as AuditLike[];
}

/**
 * 1人のお客様の前回の検索を読んで材料の1行を返す（スイッチ off・試験の回・お客様の行が無い・検索が無い・切れていない・失敗は ""）。
 * current は brain-core の property_customers の行（条件がその検索の後に変わったかを見る・condition_tiers があれば検索の形の決定も読む）。
 */
export async function brainConditionMapMaterial(
  sb: SupabaseClient,
  customerId: string | null | undefined,
  current: Record<string, unknown> | null | undefined,
  marks?: ConditionMapMarks,
  conversationId?: string,
  deps?: { env?: Env; nowMs?: number; read?: (sb: SupabaseClient, customerId: string, sinceIso: string) => Promise<AuditLike[]> },
): Promise<string> {
  const env = deps?.env ?? (typeof process !== "undefined" ? process.env : {});
  if (!customerId || !conditionMapLineOn(env) || conditionMapExamRun(env)) return "";
  try {
    const sinceIso = new Date((deps?.nowMs ?? Date.now()) - CONDITION_MAP_LOOKBACK_DAYS * 86_400_000).toISOString();
    const latest = latestAuditPerSite(await (deps?.read ?? readAudits)(sb, customerId, sinceIso));
    const ct = current?.condition_tiers as { search_mode?: StoredSearchMode } | null | undefined;
    const cuts = conditionCutsOf(latest, ct?.search_mode ?? null, current);
    const text = conditionMapMaterialText(cuts, latest[0]?.created_at ?? null);
    if (text) {
      putMark(marks, cuts.length);
      console.log(JSON.stringify({ tag: "brain:condition-map", conversationId: conversationId ?? null, searches: latest.length, cuts: cuts.length, narrow: cuts.filter((c) => c.narrow).length }));
    }
    return text;
  } catch (e) {
    console.warn("[condition-map-brain] 前回の検索を読めなかった（無しで続ける）:", e instanceof Error ? e.message : String(e));
    return "";
  }
}
