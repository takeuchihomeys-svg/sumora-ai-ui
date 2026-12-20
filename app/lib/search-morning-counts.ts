// app/lib/search-morning-counts.ts — 物件検索の毎朝の3つの数（純関数・LLM なし・作業員D・2026-12-08 夜・竹内さんの決め「今夜は物件検索が最優先」）
//
//   ① 件数の少ない検索: 終わった検索（search_audits・status finished）のうち件数（result.property_count ?? count_number）が 0／5 件未満の数
//      12/08 の実物: 終わった検索の半分ほどは result が null（件数の読めない検索として別に出す）・property_count 0 でも count_number/count_text/zero_reason が無い物は「件数の字が無い0」として別に数える（本当の0か読めなかったかが分からないため）
//   ② スタッフがエリアを広げて探し直した数: スタッフの LINE の文で「エリアを広げ」「隣接駅まで広げ」等と書いた会話の数（12/08 夕の数えと同じ形）
//      ＋ 検索の点検の続きの検索で、件数の少ない検索の後に駅・区が増えた（または広げて検索になった）組の数（detail に）
//   ③ 拡張が出した物件とスタッフが送った物件の重なり: お客様に送った物件（sent_properties・channel pickup・delivery customer）のうち、
//      同じお客様の直前14日の拡張の物件（property_pickups）と同じ物件（pickup_id か、物件名＋号室）の割合
//   書く所は quality_daily（scope all・metric morning_search:*（search_% の LIKE は _ が1字に当たり search: も拾い、統括Pro の1行の「最新の日」を動かすため別の頭にした））。新しい列は作らない
export const FEW_RESULTS_LINE = 5;
export const OVERLAP_WINDOW_DAYS = 14;

export type AuditRow = { id: number; created_at: string; status: string | null; trigger: string | null; property_customer_id: string | null; is_wide: boolean | null; intended: Record<string, unknown> | null; result: Record<string, unknown> | null; cause_key?: string | null; steps?: unknown; filled?: unknown };
export type SentRow = { property_customer_id: string | null; property_name: string | null; room_no: string | null; sent_at: string; pickup_id: number | null; channel: string | null; delivery: string | null; source?: string | null };
export type PickupRow = { id: number; property_customer_id: string | null; property_name: string | null; room_no: string | null; created_at: string };

/** 検索の件数（読めない時は null） */
export function auditCount(r: AuditRow): number | null {
  const v = r.result?.property_count ?? r.result?.count_number;
  const n = typeof v === "number" ? v : typeof v === "string" && /^\d+$/.test(v.trim()) ? Number(v) : null;
  return n != null && Number.isFinite(n) && n >= 0 ? n : null;
}

/** ① 件数の少ない検索 */
export function fewResultsOf(rows: ReadonlyArray<AuditRow>): { finished: number; known: number; zero: number; zeroUnverified: number; noResult: number; under: number; byTrigger: Record<string, { known: number; under: number }>; zeroIds: number[] } {
  const fin = rows.filter((r) => r.status === "finished");
  const byTrigger: Record<string, { known: number; under: number }> = {};
  let known = 0, zero = 0, under = 0, zeroUnverified = 0, noResult = 0;
  const zeroIds: number[] = [];
  for (const r of fin) {
    if (r.result == null) noResult++;
    const c = auditCount(r);
    if (c == null) continue;
    known++;
    const k = r.trigger ?? "不明";
    byTrigger[k] ??= { known: 0, under: 0 };
    byTrigger[k].known++;
    if (c < FEW_RESULTS_LINE) { under++; byTrigger[k].under++; }
    if (c === 0) { zero++; zeroIds.push(r.id); if (r.result?.count_number == null && !r.result?.count_text && !r.result?.zero_reason) zeroUnverified++; }
  }
  return { finished: fin.length, known, zero, zeroUnverified, noResult, under, byTrigger, zeroIds: zeroIds.slice(0, 20) };
}

/** スタッフの文の「エリアを広げて探した」（件数の少ない時の言い方・12/08 夕の数えと同じ） */
// 12/08 夜 実物で足した: 「ご条件エリア俊徳道、長瀬まで広げ」（エリアの後に駅を並べて まで広げ）。お客様に頼む形（「エリア広げること可能でしたら」「広げていただけましたら」）は探し直しではないので数えない
const W = "(?:広げ|拡大|拡げ)(?!る|てい(?:ただけ|ただければ)|て頂け)";
export const STAFF_AREA_WIDEN_RE = new RegExp(`(?:エリア|範囲|地域|駅)(?:を|も)?(?:少し)?${W}|エリア[^。\n]{1,20}まで${W}|隣(?:接|の)(?:する)?駅まで(?:エリア)?(?:を)?${W}|沿線(?:上|内)?で(?:エリア)?(?:を)?${W}|全域(?:まで|に)(?:エリア)?(?:を)?${W}`);
export const STAFF_FEW_RE = /募集(?:が|数)?(?:ござい|無|な|少な|限られ)|限られ|少ない状況|見つから|ございませんでした/;
export function staffAreaWidenOf(msgs: ReadonlyArray<{ conversation_id: string; text: string | null }>): { messages: number; conversations: number; ids: string[] } {
  const hit = msgs.filter((m) => STAFF_AREA_WIDEN_RE.test(String(m.text ?? "")));
  const ids = [...new Set(hit.map((m) => m.conversation_id))];
  return { messages: hit.length, conversations: ids.length, ids: ids.map((x) => x.slice(0, 8)).slice(0, 20) };
}

const listOf = (o: Record<string, unknown> | null, k: string): string[] => { const v = o?.[k]; return Array.isArray(v) ? v.map((x) => String(x)) : []; };
/** 検索の続き: 件数の少ない検索の後（同じお客様・24時間以内）に駅・区が増えた／広げて検索になった組 */
export function auditAreaWidenPairsOf(rows: ReadonlyArray<AuditRow>): { pairs: number; staff: number; ids: number[] } {
  const by = new Map<string, AuditRow[]>();
  for (const r of rows) if (r.property_customer_id) (by.get(r.property_customer_id) ?? by.set(r.property_customer_id, []).get(r.property_customer_id)!).push(r);
  let pairs = 0, staff = 0;
  const ids: number[] = [];
  for (const xs of by.values()) {
    xs.sort((a, b) => a.created_at.localeCompare(b.created_at));
    for (let i = 0; i + 1 < xs.length; i++) {
      const a = xs[i], b = xs[i + 1];
      const c = auditCount(a);
      if (a.status !== "finished" || c == null || c >= FEW_RESULTS_LINE) continue;
      if (Date.parse(b.created_at) - Date.parse(a.created_at) > 24 * 3600e3) continue;
      const sa = new Set(listOf(a.intended, "station_names")), sb = listOf(b.intended, "station_names");
      const wa = new Set(listOf(a.intended, "ward_names")), wb = listOf(b.intended, "ward_names");
      const grew = sb.some((x) => !sa.has(x)) && [...sa].every((x) => sb.includes(x)) || wb.some((x) => !wa.has(x)) && [...wa].every((x) => wb.includes(x)) || (!a.is_wide && !!b.is_wide);
      if (!grew) continue;
      pairs++; ids.push(b.id);
      if (b.trigger === "single" || b.trigger === "bulk_manual") staff++;
    }
  }
  return { pairs, staff, ids: ids.slice(0, 20) };
}

const normName = (s: string | null | undefined) => String(s ?? "").normalize("NFKC").replace(/[\s　・･\-－ー〜~]/g, "").toLowerCase();
/** 物件名の照合の鍵: 全体・括弧の前・括弧の中（「BENIR MINAMIHORIE(ベニール南堀江」「ESTONE HIGASHIOSAKA(エストワン…)」のように英字名と読みが並ぶ物があるため） */
export function nameKeys(s: string | null | undefined): string[] {
  const raw = String(s ?? "").normalize("NFKC");
  const keys = new Set<string>([normName(raw)]);
  const m = raw.match(/^([^()]+)\(([^()]*)\)?/);
  if (m) { keys.add(normName(m[1])); if (m[2]) keys.add(normName(m[2])); }
  return [...keys].filter((k) => k.length >= 2);
}
const normRoom =(s: string | null | undefined) => String(s ?? "").normalize("NFKC").replace(/[^\d]/g, "").replace(/^0+/, "");
/** ③ お客様に送った物件のうち、直前14日の拡張の物件と同じ物の割合（pickup_id か 物件名＋号室〈どちらかに号室が無ければ物件名だけ〉） */
export function sentOverlapOf(sent: ReadonlyArray<SentRow>, pickups: ReadonlyArray<PickupRow>): { sent: number; matched: number; rate: number | null; byPickupId: number; byName: number; bySource: Record<string, { sent: number; matched: number }> } {
  const target = sent.filter((s) => s.channel === "pickup" && s.delivery === "customer" && s.property_customer_id);
  const byCust = new Map<string, PickupRow[]>();
  for (const p of pickups) if (p.property_customer_id) (byCust.get(p.property_customer_id) ?? byCust.set(p.property_customer_id, []).get(p.property_customer_id)!).push(p);
  let matched = 0, byPickupId = 0, byName = 0;
  const bySource: Record<string, { sent: number; matched: number }> = {};
  for (const s of target) {
    const src = (bySource[s.source ?? "不明"] ??= { sent: 0, matched: 0 });
    src.sent++;
    if (s.pickup_id != null) { matched++; byPickupId++; src.matched++; continue; }
    const t = Date.parse(s.sent_at);
    const ps = (byCust.get(s.property_customer_id!) ?? []).filter((p) => Date.parse(p.created_at) <= t && t - Date.parse(p.created_at) <= OVERLAP_WINDOW_DAYS * 864e5);
    const ks = nameKeys(s.property_name), r = normRoom(s.room_no);
    if (!ks.length) continue;
    const hit = ps.some((p) => nameKeys(p.property_name).some((k) => ks.includes(k)) && (!r || !normRoom(p.room_no) || normRoom(p.room_no) === r));
    if (hit) { matched++; byName++; src.matched++; }
  }
  return { sent: target.length, matched, rate: target.length ? Math.round((matched / target.length) * 1000) / 1000 : null, byPickupId, byName, bySource };
}

/**
 * ④ 終わらなかった検索（12/09 未明 統括役の頼み・30日で abandoned 70%・stalled:realpro:none の多くは steps も filled も空＝入れる前に止まった）
 *   その日の検索のうち status abandoned の割合・入れる前に止まった数（steps も filled も空）・止まった段（cause_key）の多い順
 */
const emptyish = (v: unknown) => v == null || (Array.isArray(v) && v.length === 0) || (typeof v === "object" && !Array.isArray(v) && Object.keys(v as object).length === 0);
export function abandonedOf(rows: ReadonlyArray<AuditRow>): { total: number; abandoned: number; emptyStart: number; rate: number | null; top: Array<{ cause: string; n: number }> } {
  const ab = rows.filter((r) => r.status === "abandoned");
  const by: Record<string, number> = {};
  for (const r of ab) { const k = r.cause_key ?? "不明"; by[k] = (by[k] ?? 0) + 1; }
  const top = Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([cause, n]) => ({ cause, n }));
  return { total: rows.length, abandoned: ab.length, emptyStart: ab.filter((r) => emptyish(r.steps) && emptyish(r.filled)).length, rate: rows.length ? Math.round((ab.length / rows.length) * 1000) / 1000 : null, top };
}

export type QdRow = { metric: string; value: number | null; n: number | null; detail: Record<string, unknown> };
/** quality_daily の行（scope all） */
export function searchMorningRows(i: { few: ReturnType<typeof fewResultsOf>; widen: ReturnType<typeof staffAreaWidenOf>; pairs: ReturnType<typeof auditAreaWidenPairsOf>; overlap: ReturnType<typeof sentOverlapOf>; abandoned?: ReturnType<typeof abandonedOf> }): QdRow[] {
  const ab = i.abandoned ? [{ metric: "morning_search:abandoned", value: i.abandoned.rate, n: i.abandoned.total, detail: { abandoned: i.abandoned.abandoned, empty_start: i.abandoned.emptyStart, top: i.abandoned.top } }] : [];
  return [
    ...ab,
    { metric: "morning_search:few_results", value: i.few.under, n: i.few.known, detail: { line: FEW_RESULTS_LINE, zero: i.few.zero, finished: i.few.finished, unknown_count: i.few.finished - i.few.known, no_result: i.few.noResult, zero_unverified: i.few.zeroUnverified, by_trigger: i.few.byTrigger } },
    { metric: "morning_search:zero_results", value: i.few.zero, n: i.few.known, detail: { ids: i.few.zeroIds, unverified: i.few.zeroUnverified } },
    { metric: "morning_search:staff_area_widen", value: i.widen.conversations, n: i.widen.messages, detail: { conv8: i.widen.ids, audit_pairs: i.pairs.pairs, audit_pairs_staff: i.pairs.staff, audit_ids: i.pairs.ids } },
    { metric: "morning_search:ext_sent_overlap", value: i.overlap.rate, n: i.overlap.sent, detail: { matched: i.overlap.matched, by_pickup_id: i.overlap.byPickupId, by_name: i.overlap.byName, by_source: i.overlap.bySource, window_days: OVERLAP_WINDOW_DAYS } },
  ];
}
const SRC_LABEL: Record<string, string> = { "aix:property_send": "AIX で送った", vision: "画像から読んだ" };
const srcPart = (d: Record<string, unknown> | null | undefined): string => { const b = (d as { by_source?: Record<string, { sent: number; matched: number }> } | null | undefined)?.by_source; if (!b) return ""; const xs = Object.entries(b).sort((x, y) => y[1].sent - x[1].sent).map(([k, v]) => `${SRC_LABEL[k] ?? k} ${v.matched}/${v.sent}`); return xs.length ? `・${xs.join("・")}` : ""; };
const unv = (d: Record<string, unknown> | null | undefined): string => { const x = d as { zero_unverified?: number; unknown_count?: number } | null | undefined; if (!x) return ""; return `${x.zero_unverified ? `・うち件数の字が無い0 ${x.zero_unverified}` : ""}${x.unknown_count ? `・件数の読めない検索 ${x.unknown_count}` : ""}`; };
/** 毎朝の1枚の1行 */
export function searchMorningLine(day: string, rows: ReadonlyArray<{ metric: string; value: number | null; n: number | null; detail?: Record<string, unknown> | null }>): string | null {
  const g = (m: string) => rows.find((r) => r.metric === m);
  const few = g("morning_search:few_results"), zero = g("morning_search:zero_results"), wid = g("morning_search:staff_area_widen"), ov = g("morning_search:ext_sent_overlap");
  const ab = g("morning_search:abandoned");
  if (!few && !wid && !ov && !ab) return null;
  const pct = ov?.value == null ? "—" : `${Math.round(Number(ov.value) * 100)}%`;
  const abd = ab?.detail as { abandoned?: number; empty_start?: number; top?: Array<{ cause: string; n: number }> } | undefined;
  const abPart = ab ? `終わらなかった検索 ${ab.value == null ? "—" : `${Math.round(Number(ab.value) * 100)}%`}（${abd?.abandoned ?? "—"}/${ab.n ?? "—"}・入れる前に止まった ${abd?.empty_start ?? "—"}${abd?.top?.length ? `・多い順 ${abd.top.slice(0, 3).map((x) => `${x.cause.replace(/^stalled:/, "")} ${x.n}`).join("・")}` : ""}）｜` : "";
  return `- 物件検索の数（${day}）: ${abPart}5件未満で終わった検索 ${few?.value ?? "—"}/${few?.n ?? "—"}（0件 ${zero?.value ?? "—"}${unv(few?.detail)}）｜スタッフがエリアを広げて探し直した会話 ${wid?.value ?? "—"}（検索の続きで広げた組 ${(wid?.detail as { audit_pairs?: number } | undefined)?.audit_pairs ?? "—"}）｜送った物件のうち拡張が出した物 ${pct}（${(ov?.detail as { matched?: number } | undefined)?.matched ?? "—"}/${ov?.n ?? "—"}${srcPart(ov?.detail)}）`;
}
