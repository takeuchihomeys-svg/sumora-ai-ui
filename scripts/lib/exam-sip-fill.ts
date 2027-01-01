// scripts/lib/exam-sip-fill.ts — 今ある試験の問題に「送った資料の読み」（sent_image_properties）の行だけを足す（純関数・DB/LLM なし）
//
// 2027-01-02 作業員W1（台帳 #2256・統括役 01/02 03時台・KB f1083025・8e23e1eb「試験は問題にその番の時点の材料の写しを持たせて測る」）:
//   --rebuild で作り直すと資料の読み以外（会話の写し・切れ・伏せ字）も変わる恐れがある（#2254 の切り直しとぶつかる）→ ledger.sent_image_properties だけを足す。
//   選び方は brain-exam-add.ledgerSnapshot と同じ:
//     created_at が番の時刻（at）以前・新しい方から 40行・時刻の欄（facts_read_at）が at より後なら null・申込の書類の行は入れない・伏せは maskLedgerDeep
//   違う所（その時点に無かった読みを写さない）:
//     ① 後から足した行（source が除く頭＝試験の EXAM_LEDGER_SIP_EXCLUDE と同じ決まり・既定 aix_log）は入れない
//     ② 後で埋めた行（source が backfill・backfill_vision・backfill_matched・sent_properties）は、読みの時刻が正解の時刻以前の時だけ入れる
//        （作った時刻の欄が無い・読みの時刻が行のできた時刻＝その前は行がまだ無かった）
//     ③ 読みの時刻が正解の時刻より後の行は、読み（facts）を空にして入れる（送った事実だけ。ledgerSnapshot は時刻だけ消して中身を残していた＝未来の読みの漏れ）
//   ほかの欄は1字も変えない。自己点検 sipFillCheck: ledger.sent_image_properties を除いた problemHash が全問で前後同じ・足さない問題は JSON が同じ
import { maskLedgerDeep } from "./brain-exam-mask";
import { problemHash } from "./brain-exam-baseline";
import { sipSourceExcluded } from "./exam-ledger-sip";

export const SIP_FILL_TABLE = "sent_image_properties";
/** 写す行の上限（brain-exam-add.LEDGER_TABLES.sent_image_properties.limit と同じ） */
export const SIP_FILL_LIMIT = 40;
/** 除く source の頭の既定（試験の EXAM_LEDGER_SIP_EXCLUDE=aix_log と同じ） */
export const SIP_FILL_DEFAULT_EXCLUDE = ["aix_log"];
/** 後で埋めた行の source（読みの時刻＝行のできた時刻） */
export const SIP_LATE_FILLED_RE = /^(?:backfill(?:_[a-z]+)?|sent_properties)(?::|$)/;

export type SipLedgerRow = { ago: number; row: Record<string, unknown> };
export type SipFillStats = {
  seen: number; afterAt: number; excluded: number; lateNotYet: number; overLimit: number; appDropped: number;
  rows: number; withFacts: number; factsHidden: number;
};
const ms = (v: unknown) => (typeof v === "string" && v ? Date.parse(v) : NaN);

/**
 * その番の写しに入れる行（新しい行の形 {ago, row}・時刻の昇順）。
 *   at＝番の時刻（問題の at）・goldAt＝正解の時刻（exam-sip-coverage.goldAtOf）・mask＝その問題の伏せ（maskExamText）・dropRow＝申込の書類の行（applicationMaterialReason）
 */
export function sipFillRowsOf(
  rows: ReadonlyArray<Record<string, unknown>>,
  o: { at: string; goldAt: number; mask: (s: string) => string; exclude?: readonly string[]; limit?: number; dropRow?: (json: string) => boolean },
): { rows: SipLedgerRow[]; stats: SipFillStats } {
  const atMs = Date.parse(o.at);
  const exclude = [...(o.exclude ?? SIP_FILL_DEFAULT_EXCLUDE)];
  const limit = o.limit ?? SIP_FILL_LIMIT;
  const st: SipFillStats = { seen: rows.length, afterAt: 0, excluded: 0, lateNotYet: 0, overLimit: 0, appDropped: 0, rows: 0, withFacts: 0, factsHidden: 0 };
  const keep: Array<Record<string, unknown>> = [];
  for (const r of rows) {
    if (!(ms(r.created_at) <= atMs)) { st.afterAt++; continue; }
    if (sipSourceExcluded(r.source, exclude)) { st.excluded++; continue; }
    if (typeof r.source === "string" && SIP_LATE_FILLED_RE.test(r.source) && !(ms(r.facts_read_at) <= o.goldAt)) { st.lateNotYet++; continue; }
    keep.push(r);
  }
  // 新しい方から（同じ時刻は image_url の順＝決まった並び）
  keep.sort((a, b) => ms(b.created_at) - ms(a.created_at) || String(a.image_url ?? "").localeCompare(String(b.image_url ?? "")));
  st.overLimit = Math.max(0, keep.length - limit);
  const picked = keep.slice(0, limit).reverse();
  const out: SipLedgerRow[] = [];
  for (const r of picked) {
    if (o.dropRow?.(JSON.stringify(r))) { st.appDropped++; continue; }
    const readLater = r.facts != null && ms(r.facts_read_at) > o.goldAt;
    const row: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(r)) {
      if (k === "facts" && readLater) { row[k] = null; continue; }
      if (k === "facts_read_at" && typeof v === "string" && ms(v) > atMs) { row[k] = null; continue; } // その時点では未来（ledgerSnapshot と同じ）
      row[k] = k === "customer_name" ? "YUMA" : maskLedgerDeep(v, o.mask, k);
    }
    if (readLater) st.factsHidden++;
    if (row.facts != null) st.withFacts++;
    out.push({ ago: Math.round((atMs - ms(r.created_at)) / 60_000), row });
  }
  st.rows = out.length;
  return { rows: out, stats: st };
}

/** 問題に資料の読みの行だけを足す（ほかの欄は同じ物・欄の並びも同じ） */
export function withSipLedger<T extends object>(p: T, rows: SipLedgerRow[]): T {
  const l = (p as { ledger?: Record<string, unknown> | null }).ledger;
  return { ...p, ledger: { ...(l ?? {}), [SIP_FILL_TABLE]: rows } } as T;
}

/** 資料の読みを除いた problemHash（足す前と後で同じでなければならない）。空になった ledger は無い物と同じに扱う */
export function sipFreeHash(p: unknown): string {
  const c = JSON.parse(JSON.stringify(p ?? null)) as Record<string, unknown> | null;
  if (c && typeof c === "object" && c.ledger && typeof c.ledger === "object") {
    const l = c.ledger as Record<string, unknown>;
    delete l[SIP_FILL_TABLE];
    if (!Object.keys(l).length) delete c.ledger;
  }
  return problemHash(c);
}

export type SipFillCheck = { n: number; filled: number; sipFreeSame: number; sipFreeChanged: string[]; untouchedChanged: string[]; missingAfter: string[]; orderChanged: boolean };
/** 全問の自己点検: 足した問題は資料の読みを除いた hash が同じ・足さない問題は JSON が同じ・問題の数と並びが同じ */
export function sipFillCheck(before: ReadonlyArray<{ id: string }>, after: ReadonlyArray<{ id: string }>, filledIds: ReadonlySet<string>): SipFillCheck {
  const byId = new Map(after.map((p) => [p.id, p]));
  const r: SipFillCheck = { n: before.length, filled: 0, sipFreeSame: 0, sipFreeChanged: [], untouchedChanged: [], missingAfter: [], orderChanged: false };
  r.orderChanged = before.length !== after.length || before.some((p, i) => after[i]?.id !== p.id);
  for (const b of before) {
    const a = byId.get(b.id);
    if (!a) { r.missingAfter.push(b.id); continue; }
    if (sipFreeHash(b) === sipFreeHash(a)) r.sipFreeSame++; else r.sipFreeChanged.push(b.id);
    if (filledIds.has(b.id)) r.filled++;
    else if (JSON.stringify(b) !== JSON.stringify(a)) r.untouchedChanged.push(b.id);
  }
  return r;
}
export function sipFillCheckOk(c: SipFillCheck): boolean {
  return !c.sipFreeChanged.length && !c.untouchedChanged.length && !c.missingAfter.length && !c.orderChanged;
}

/** 効き目を見る比べの問題を選ぶ（資料の読みが効く場面から・場面ごとの上限で散らす・id の順で決まった並び） */
export const SIP_COMPARE_QUOTA: Readonly<Record<string, number>> = { movein: 6, equipment: 8, property: 8, viewing: 5, cost: 5 };
export function pickSipCompare(
  cands: ReadonlyArray<{ id: string; scene: string; withFacts: number }>,
  n = 30, quota: Readonly<Record<string, number>> = SIP_COMPARE_QUOTA,
): string[] {
  const order = Object.keys(quota);
  const pool = cands.filter((c) => c.withFacts > 0 && order.includes(c.scene)).slice().sort((a, b) => a.id.localeCompare(b.id, "en", { numeric: true }));
  const out: string[] = [];
  const used = new Map<string, number>();
  for (const s of order) for (const c of pool) {
    if (out.length >= n) break;
    if (c.scene !== s || (used.get(s) ?? 0) >= quota[s]) continue;
    out.push(c.id); used.set(s, (used.get(s) ?? 0) + 1);
  }
  // 上限で余った分は場面の順で埋める
  for (const s of order) for (const c of pool) { if (out.length >= n) break; if (c.scene === s && !out.includes(c.id)) out.push(c.id); }
  return out;
}

/** 比べの費用の見込み（OpenAI の brain の段・1問1回あたり。se1964oa-on の実測 8問 $0.944） */
export const OA_BRAIN_USD_PER_PROBLEM = 0.118;
export function sipCompareCost(n: number, reps = 1, perProblem = OA_BRAIN_USD_PER_PROBLEM): { perRun: number; total: number; capEach: number } {
  const perRun = Math.round(n * reps * perProblem * 100) / 100;
  return { perRun, total: Math.round(perRun * 2 * 100) / 100, capEach: Math.ceil(perRun * 1.35 * 10) / 10 };
}
