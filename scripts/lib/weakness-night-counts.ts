// scripts/lib/weakness-night-counts.ts — 夜の入口（cron link-brain-watch）の記録に残す「弱い所の鍵ごとのその晩の数」（weaknesses.byKey）を読む・足す・埋める決まり（純関数・台帳 #2178）
//
// 2027-01-01 作業員W2（台帳 #2178・統括役 01/01 10時台「案B でよい。夜の入口の結果に byKey を足す。表と列は足さない。既定 on で、=off で止められるようにする。
//   最初の14日は、夜に1回だけ案A の読みで埋める。朝の1行は weakness-bridge の行に足してよい。つなぎは別のコミットにする」）:
//   書く所: app/api/cron/link-brain-watch/route.ts（毎晩 21:05・collectBrainUnknowns が weaknesses.byKey・testDropped を返す・止める BRAIN_WEAKNESS_NIGHT_COUNTS=off）
//   埋める所: scripts/weakness-night-counts-fill.ts（byKey の無い前の晩を夜の入口と同じ関数で数え直し、記録の数と合う晩だけ足す・印 byKeyFill）
//   読む所: scripts/lib/weakness-bridge-run.ts（朝・直近14日の分を足して、弱い所の表の行ごとに通算と並べる）
//   窓: 夜の回の窓は前の回の終わりから続く（[unknowns.from, unknowns_to)・落ちた晩は次の回の窓が伸びる）。直近 N 日は窓の終わりの時刻で切る。
//   表（brain_weaknesses・brain_unknowns）と列は足さない。文・会話 id は扱わない（鍵と数だけ）。
import { isWeaknessKey, weaknessNightCountsOf } from "../../app/lib/brain-weaknesses";

export const NIGHT_COUNTS_CRON = "link-brain-watch";
/** 埋めた晩の印（weaknesses.byKeyFill の頭・後ろに書いた時刻） */
export const NIGHT_FILL_MARK = "fill@1";
/** つなぎの切れを足す窓の長さ（夜の入口と同じ: 前の回から20時間未満のやり直しの回では足さない） */
export const LINK_HITS_MIN_MS = 20 * 3_600_000;
/** 朝が読む列（result_json の全体でなく窓と数だけ） */
export const NIGHT_LOG_SELECT = "id,started_at,u_from:result_json->unknowns->>from,u_to:result_json->>unknowns_to,by_key:result_json->unknowns->weaknesses->byKey,by_key_fill:result_json->unknowns->weaknesses->>byKeyFill";

export type NightLogFlat = { id?: string | null; u_from?: unknown; u_to?: unknown; by_key?: unknown; by_key_fill?: unknown };
export type NightCountRow = { id: string | null; fromMs: number; toMs: number; byKey: Record<string, number> | null; filled: boolean };
export type NightCounts = { byKey: Record<string, number>; testDropped: number };

/** byKey の形を確かめる（鍵は弱い所の鍵の形・数は0以上の整数）。1つでも崩れていれば null（その晩は欠けとして数える） */
export function byKeyOf(v: unknown): Record<string, number> | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const out: Record<string, number> = {};
  for (const [k, n] of Object.entries(v as Record<string, unknown>)) {
    if (!isWeaknessKey(k) || typeof n !== "number" || !Number.isInteger(n) || n < 0) return null;
    out[k] = n;
  }
  return out;
}

/** result_json の全体から朝の読みの形へ（埋めの台本が使う） */
export function flatOfResult(id: string | null, resultJson: unknown): NightLogFlat {
  const j = (resultJson ?? {}) as { unknowns?: { from?: unknown; weaknesses?: { byKey?: unknown; byKeyFill?: unknown } | null } | null; unknowns_to?: unknown };
  return { id, u_from: j.unknowns?.from, u_to: j.unknowns_to, by_key: j.unknowns?.weaknesses?.byKey, by_key_fill: j.unknowns?.weaknesses?.byKeyFill };
}

/** 夜の回の1行（窓と数）。窓が読めない行（分からない事を集めていない回・止めた回）は null */
export function nightCountRowOf(r: NightLogFlat): NightCountRow | null {
  const fromMs = Date.parse(String(r.u_from ?? "")), toMs = Date.parse(String(r.u_to ?? ""));
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || !(toMs > fromMs)) return null;
  const byKey = byKeyOf(r.by_key);
  return { id: r.id ?? null, fromMs, toMs, byKey, filled: !!byKey && typeof r.by_key_fill === "string" && r.by_key_fill.startsWith(NIGHT_FILL_MARK) };
}

export type RecentCounts = { days: number; byKey: Record<string, number>; nights: number; filled: number; missing: number; hours: number };

/** 直近 days 日（窓の終わりが (now−days, now] の回）の鍵ごとの数を足す。byKey の無い回は欠け（数は足さない）。同じ窓の回は1つだけ（数のある方） */
export function recentCountsOf(rows: ReadonlyArray<NightCountRow | null>, nowMs: number, days = 14): RecentCounts {
  const since = nowMs - days * 86_400_000;
  const out: RecentCounts = { days, byKey: {}, nights: 0, filled: 0, missing: 0, hours: 0 };
  const xs = rows.filter((r): r is NightCountRow => !!r && r.toMs > since && r.toMs <= nowMs)
    .sort((a, b) => a.toMs - b.toMs || a.fromMs - b.fromMs || Number(!!b.byKey) - Number(!!a.byKey));
  const seen = new Set<string>();
  let ms = 0;
  for (const r of xs) {
    const w = `${r.fromMs}-${r.toMs}`;
    if (seen.has(w)) continue;
    seen.add(w);
    out.nights++;
    ms += r.toMs - r.fromMs;
    if (!r.byKey) { out.missing++; continue; }
    if (r.filled) out.filled++;
    for (const [k, n] of Object.entries(r.byKey)) out.byKey[k] = (out.byKey[k] ?? 0) + n;
  }
  out.hours = Math.round(ms / 3_600_000);
  return out;
}

// ─── 埋め（scripts/weakness-night-counts-fill.ts が使う） ────────────────────
export type LinkCounts = Record<string, { byType?: Record<string, number> }>;
export type FillTarget = {
  id: string; fromIso: string; toIso: string; links: LinkCounts;
  /** 記録の数（点検に使う）。null＝その晩は回していない・落ちた（数え直しでも足さない） */
  byKind: Record<string, number>; selfReport: number | null; prodMiss: number | null; weakHits: number | null;
};
const numOr = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** 埋める晩: 成功した回のうち、窓が読めて byKey も埋めの印も無い回（窓の終わりが直近 days 日）。記録の数も一緒に返す */
export function nightsToFill(rows: ReadonlyArray<{ id: string; ok?: boolean | null; result_json?: unknown }>, nowMs: number, days = 15): FillTarget[] {
  const since = nowMs - days * 86_400_000;
  const out: FillTarget[] = [];
  for (const row of rows) {
    if (row.ok === false) continue;
    const j = (row.result_json ?? {}) as Record<string, unknown>;
    const u = j.unknowns as Record<string, unknown> | null | undefined;
    const w = u?.weaknesses as Record<string, unknown> | null | undefined;
    if (!u || !w || typeof w !== "object" || "byKey" in w || "byKeyFill" in w) continue; // 数のある晩・崩れた数のある晩・埋めた晩は触らない
    const r = nightCountRowOf(flatOfResult(row.id, row.result_json));
    if (!r || r.toMs <= since || r.toMs > nowMs) continue;
    const byKind: Record<string, number> = {};
    for (const [k, n] of Object.entries((u.byKind ?? {}) as Record<string, unknown>)) { const x = numOr(n); if (x != null) byKind[k] = x; }
    out.push({
      id: row.id, fromIso: new Date(r.fromMs).toISOString(), toIso: new Date(r.toMs).toISOString(),
      links: (j.links && typeof j.links === "object" ? j.links : {}) as LinkCounts,
      byKind, selfReport: numOr(j.unknowns_self_report), prodMiss: numOr(j.unknowns_prod_miss),
      weakHits: "error" in w || "skipped" in w ? null : numOr(w.hits),
    });
  }
  return out.sort((a, b) => a.toIso.localeCompare(b.toIso));
}

export function byKindOf(hits: ReadonlyArray<{ kind: string }>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const h of hits) out[h.kind] = (out[h.kind] ?? 0) + 1;
  return out;
}

export type FillCheck = { ok: boolean; why: string[] };
/** 数え直しが記録と合うか（種類ごとの数・自己申告の数・本番の外れの数・弱い所の数の合計＝テストの会話を落とす前）。合わない晩は埋めない */
export function fillCheckOf(t: Pick<FillTarget, "byKind" | "selfReport" | "prodMiss" | "weakHits">, got: { byKind: Record<string, number>; selfReport: number; prodMiss: number; weakHits: number }): FillCheck {
  const why: string[] = [];
  for (const k of [...new Set([...Object.keys(t.byKind), ...Object.keys(got.byKind)])].sort()) {
    if ((t.byKind[k] ?? 0) !== (got.byKind[k] ?? 0)) why.push(`${k} 記録 ${t.byKind[k] ?? 0}・今 ${got.byKind[k] ?? 0}`);
  }
  if (t.selfReport != null && t.selfReport !== got.selfReport) why.push(`自己申告 記録 ${t.selfReport}・今 ${got.selfReport}`);
  if (t.prodMiss != null && t.prodMiss !== got.prodMiss) why.push(`本番の外れ 記録 ${t.prodMiss}・今 ${got.prodMiss}`);
  if (t.weakHits != null && t.weakHits !== got.weakHits) why.push(`弱い所の数 記録 ${t.weakHits}・今 ${got.weakHits}`);
  return { ok: !why.length, why };
}

type NightHit = { kind: string; key: string; label?: string; ref?: { conversation_id?: string | null } | null };
export type RecountDeps = {
  loadTurn: (fromIso: string, toIso: string) => Promise<ReadonlyArray<NightHit>>;
  loadSelf: (fromIso: string, toIso: string) => Promise<ReadonlyArray<NightHit>>;
  loadProd: (fromIso: string, toIso: string) => Promise<ReadonlyArray<NightHit>>;
  linkHits: (links: LinkCounts) => ReadonlyArray<NightHit>;
  isTest: (conversationId: string | null | undefined) => boolean;
};
export type Recount = { counts: NightCounts; check: FillCheck; sources: { turn: number; link: number; self: number; prod: number } };

/** 1晩を夜の入口と同じ順で数え直す（見張りの番 → つなぎの切れ（窓が20時間以上の時だけ）→ 自己申告 → 本番の外れ。記録で回していない入口は足さない） */
export async function recountNight(t: FillTarget, d: RecountDeps): Promise<Recount> {
  const turn = await d.loadTurn(t.fromIso, t.toIso);
  const link = Date.parse(t.toIso) - Date.parse(t.fromIso) >= LINK_HITS_MIN_MS ? d.linkHits(t.links) : [];
  const self = t.selfReport != null ? await d.loadSelf(t.fromIso, t.toIso) : [];
  const prod = t.prodMiss != null ? await d.loadProd(t.fromIso, t.toIso) : [];
  const hits = [...turn, ...link, ...self, ...prod];
  const counts = weaknessNightCountsOf(hits, d.isTest);
  const weakHits = Object.values(weaknessNightCountsOf(hits, () => false).byKey).reduce((s, n) => s + n, 0);
  return {
    counts,
    check: fillCheckOf(t, { byKind: byKindOf(hits), selfReport: self.length, prodMiss: prod.length, weakHits }),
    sources: { turn: turn.length, link: link.length, self: self.length, prod: prod.length },
  };
}

/** 埋めの1晩の書く物: result_json に weaknesses.byKey・testDropped・byKeyFill を足した新しい物（ほかの欄は変えない・元は書き換えない）。
 *  weaknesses が無い・byKey か埋めの印が既にある・数の形が崩れている時は null（書かない） */
export function withNightCounts(resultJson: unknown, counts: NightCounts, markIso: string): Record<string, unknown> | null {
  const j = resultJson && typeof resultJson === "object" && !Array.isArray(resultJson) ? (resultJson as Record<string, unknown>) : null;
  const u = j?.unknowns && typeof j.unknowns === "object" ? (j.unknowns as Record<string, unknown>) : null;
  const w = u?.weaknesses && typeof u.weaknesses === "object" ? (u.weaknesses as Record<string, unknown>) : null;
  if (!j || !u || !w || "byKey" in w || "byKeyFill" in w) return null;
  const byKey = byKeyOf(counts.byKey);
  if (!byKey || !Number.isInteger(counts.testDropped) || counts.testDropped < 0) return null;
  return { ...j, unknowns: { ...u, weaknesses: { ...w, byKey, testDropped: counts.testDropped, byKeyFill: `${NIGHT_FILL_MARK} ${markIso}` } } };
}

/** 手で埋める時間か（作業員の重い読みの決まり: JST 22時〜翌6時と 7:30〜9時。朝の回 6:00〜7:30 と昼 9〜22時は読まない）。
 *  台帳 #2215（夜の窓の lib）で係の窓の関数に替える */
export function fillWindowOk(nowMs: number): boolean {
  const j = new Date(nowMs + 9 * 3_600_000);
  const m = j.getUTCHours() * 60 + j.getUTCMinutes();
  return m >= 22 * 60 || m < 6 * 60 || (m >= 7 * 60 + 30 && m < 9 * 60);
}
