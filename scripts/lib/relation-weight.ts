// scripts/lib/relation-weight.ts — 台帳 #878 ③「重み」の下準備（作業員D・2026-12-01・統括役の頼み・純関数・LLM/DB なし）
//   関係のメーター（L の app/lib/relation-meters.ts の数）を、成約の記録（deal_outcomes の申込に進んだか）と照らして、
//   どの数の組で申込に進んだ割合が全体と違うかを数えるだけ。重みは決めない（ここは数の表まで・決めるのは統括役と竹内さん）。
//   ⚠ 照らしの時点（cut）: 申込に進んだ会話は申込の時刻の手前・進まなかった会話は最後のお客様の通の時刻。
//     進まなかった会話の方が長く数える＝「回数」の数は進まなかった側に多く出やすい。割合の数（守った割合・中央の分）と「有り無し」を主に読む。
import type { TrustMeter, ActionEffectRow } from "../../app/lib/relation-meters";

export type WeightSample = { id8: string; applied: boolean; trust: TrustMeter; fx: readonly ActionEffectRow[] };
export type Feature = { key: string; ja: string; bucket: (s: WeightSample) => string | null };

const minBucket = (m: number | null) => (m == null ? null : m < 60 ? "1時間未満" : m < 360 ? "1〜6時間" : m < 1440 ? "6〜24時間" : "1日以上");
/** 数の組の分け方（どれも事実の数から決まった線で分けるだけ） */
export const FEATURES: readonly Feature[] = [
  { key: "promise_any_late", ja: "約束の遅れ・期日過ぎ", bucket: (s) => { const p = s.trust.promises; return p.kept + p.late + p.overdue ? (p.late + p.overdue ? "有り" : "無し（全部守った）") : null; } },
  { key: "promise_kept_rate", ja: "約束を守った割合", bucket: (s) => { const p = s.trust.promises; const n = p.kept + p.late + p.overdue; if (!n) return null; const r = p.kept / n; return r >= 1 ? "100%" : r >= 0.5 ? "50〜99%" : "50%未満"; } },
  { key: "promise_open", ja: "まだ果たしていない約束（期日内）", bucket: (s) => (s.trust.promises.open ? "有り" : "無し") },
  { key: "watch_open", ja: "新着の見張りの約束で待っている", bucket: (s) => (s.trust.watch.kept + s.trust.watch.open ? (s.trust.watch.open ? "有り" : "無し") : null) },
  { key: "chases", ja: "お客様の催促", bucket: (s) => (s.trust.chases ? "有り" : "無し") },
  { key: "reply_speed", ja: "お客様の返事の速さ（中央）", bucket: (s) => minBucket(s.trust.replyMedianMin) },
  { key: "deep_n", ja: "聞いてきた深い話題の数", bucket: (s) => { const n = s.trust.deepTopics.length; return n === 0 ? "0" : n === 1 ? "1" : n === 2 ? "2" : "3以上"; } },
  ...["費用", "審査", "契約", "入居日", "内覧", "申込"].map((t): Feature => ({ key: `deep_${t}`, ja: `深い話題: ${t}`, bucket: (s) => (s.trust.deepTopics.includes(t) ? "聞いた" : "聞いていない") })),
  { key: "fx_stopped_same", ja: "同じ手で2回以上止まった", bucket: (s) => (s.fx.length ? (s.fx.some((r) => r.stopped >= 2) ? "有り" : "無し") : null) },
  { key: "fx_silent_share", ja: "手の後に返事なしの割合", bucket: (s) => { const n = s.fx.reduce((a, r) => a + r.n, 0); if (!n) return null; const r = s.fx.reduce((a, x) => a + x.silent, 0) / n; return r === 0 ? "0%" : r < 0.34 ? "1〜33%" : "34%以上"; } },
  { key: "fx_moved_share", ja: "手の後に進んだ割合", bucket: (s) => { const n = s.fx.reduce((a, r) => a + r.n, 0); if (!n) return null; const r = s.fx.reduce((a, x) => a + x.moved, 0) / n; return r >= 0.67 ? "67%以上" : r >= 0.34 ? "34〜66%" : "33%以下"; } },
];

export type BucketRow = { feature: string; ja: string; bucket: string; n: number; applied: number; rate: number; diff: number; few: boolean };
/** 数の組ごとの 申込に進んだ割合と、全体との差（ポイント）。n が minN より少ない組は few（読まない印） */
export function weightTable(samples: readonly WeightSample[], minN = 10, features: readonly Feature[] = FEATURES): { overall: { n: number; applied: number; rate: number }; rows: BucketRow[] } {
  const n = samples.length, ap = samples.filter((s) => s.applied).length;
  const base = n ? ap / n : 0;
  const rows: BucketRow[] = [];
  for (const f of features) {
    const g = new Map<string, { n: number; a: number }>();
    for (const s of samples) { const b = f.bucket(s); if (b == null) continue; const x = g.get(b) ?? { n: 0, a: 0 }; x.n++; if (s.applied) x.a++; g.set(b, x); }
    for (const [b, x] of g) { const rate = x.a / x.n; rows.push({ feature: f.key, ja: f.ja, bucket: b, n: x.n, applied: x.a, rate, diff: Math.round((rate - base) * 1000) / 10, few: x.n < minN }); }
  }
  return { overall: { n, applied: ap, rate: base }, rows };
}
/** 表を文字に（個人の情報は入らない＝数だけ） */
export function weightTableText(t: ReturnType<typeof weightTable>): string {
  const pct = (r: number) => `${Math.round(r * 1000) / 10}%`;
  const L = [`全体: ${t.overall.n}件・申込に進んだ ${t.overall.applied}（${pct(t.overall.rate)}）`, "", "| 数 | 組 | 件 | 申込 | 割合 | 全体との差 |", "|---|---|---|---|---|---|"];
  for (const r of t.rows) L.push(`| ${r.ja} | ${r.bucket} | ${r.n} | ${r.applied} | ${pct(r.rate)} | ${r.diff >= 0 ? "+" : ""}${r.diff}pt${r.few ? "（少ない）" : ""} |`);
  return L.join("\n");
}
/** 照らしの時点（純関数）: 申込に進んだ＝申込の1分前・進まなかった＝最後のお客様の通の時刻。決まらなければ null（数えない） */
export function cutOf(o: { appliedAt: string | null; lastCustomerAt: string | null }): number | null {
  if (o.appliedAt) { const t = Date.parse(o.appliedAt); return Number.isFinite(t) ? t - 60_000 : null; }
  const t = o.lastCustomerAt ? Date.parse(o.lastCustomerAt) : NaN;
  return Number.isFinite(t) ? t : null;
}
/** 昼（JST 9〜22時）は DB を読まない（全件に近い読み・統括役の決め） */
export function isDaytimeJst(nowMs: number): boolean { const h = new Date(nowMs + 9 * 3_600_000).getUTCHours(); return h >= 9 && h < 22; }
