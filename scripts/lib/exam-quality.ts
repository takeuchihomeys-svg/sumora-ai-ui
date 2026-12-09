// scripts/lib/exam-quality.ts — 試験の質の物差し（1晩の回から7つの物差し・悪い物差しと直しの候補・2晩続きの判定・直しの前後の比べ）（純関数・LLM なし・DB なし）
// 2026-12-09 作業員D（竹内さん 12/09「試験の質も上げていくように仕組み化する」・統括役の頼み・EXAM_QUALITY_METRICS 既定 off）:
//   判断に使えなかった訳の輪（exam-unusable.ts・EXAM_UNUSABLE_LOOP）を広げ、毎晩の試験の質を7つの数で持つ。
//   ① 使えた回の割合 ② 使えなかった額 ③ 1問の秒・1回の分（行の timing と係の記録の「流す:」の時刻）
//   ④ 入力の比べ（EXAM_SELECT_INPUT_DIFF）で外した問題の割合 ⑤ 揺れる問題（同じ側で3回以上・合否が割れた）
//   ⑥ on の回で効きが見えた割合（外れ→当たりが1問以上＝better>0） ⑦ 効く問題が2問未満の直し（スイッチ）
//   悪い線は QUALITY_LIMITS（一番悪い物差し＝線からの離れが一番大きい物）。④は道具の使われ方の記録で、良し悪しの線は置かない。

export type QualityKey = "usable" | "wasted_usd" | "sec_per_q" | "min_per_run" | "input_diff" | "flaky" | "effect_visible" | "few_eff";

export type QRow = { id: string; pass: boolean | null; ms: number | null };
export type QRun = {
  label: string; usable: boolean; usd: number; at: string;
  /** 係の記録の「流す: <label>（」の時刻（無ければ null＝分は数えない） */
  startedAt?: string | null;
  /** on の側の答えの行（id・合否・1問の時間） */
  rows?: ReadonlyArray<QRow>;
  /** 外れ→当たりの問題の数（結果の better・無ければ null） */
  better?: number | null;
  /** スイッチを on にした回か（依頼の env に on・段の印の届き） */
  onRun?: boolean;
  switch?: string | null;
  /** 効く問題の数（印の出た問題・無ければ守りを除いた問題の数） */
  effective?: number | null;
  /** 入力の比べ（係の記録の行）: 比べた問題・外した問題 */
  probe?: { n: number; drop: number } | null;
};

export type QualityBad = { key: QualityKey; ja: string; value: number; limit: number; over: number; fix: string };
export type NightQuality = {
  night: string; runs: number;
  usableRatio: number | null; wastedUsd: number; usdAll: number;
  secPerQ: number | null; minPerRun: number | null;
  probe: { runs: number; probedQ: number; droppedQ: number; ratio: number | null };
  flaky: { n: number; ids: string[] };
  effect: { onRuns: number; visible: number; ratio: number | null };
  fewEff: { n: number; switches: string[] };
  bad: QualityBad[];
  worst: QualityBad | null;
};

export const QUALITY_JA: Record<QualityKey, string> = {
  usable: "使えた回の割合", wasted_usd: "使えなかった額", sec_per_q: "1問の秒", min_per_run: "1回の分", input_diff: "入力の比べで外した割合",
  flaky: "揺れる問題", effect_visible: "効きが見えた on の回の割合", few_eff: "効く問題が2問未満の直し",
};
/** 悪い線（dir: low＝下回ると悪い／high＝上回ると悪い）。input_diff は線なし（記録だけ） */
export const QUALITY_LIMITS: Partial<Record<QualityKey, { dir: "low" | "high"; limit: number; fix: string }>> = {
  usable: { dir: "low", limit: 0.6, fix: "判断に使えなかった訳の一番多い物を直す（audit-exam-unusable の直しの候補・積む前の関所）" },
  wasted_usd: { dir: "high", limit: 1.0, fix: "使えなかった回の訳を積む前の関所に足す（env の入れ忘れ・基準の無い問題・印0の問題は積まない）" },
  sec_per_q: { dir: "high", limit: 120, fix: "1問が重い問題を見る（録音の使い回し・入力の比べ EXAM_SELECT_INPUT_DIFF で届かない問題を外す）" },
  min_per_run: { dir: "high", limit: 40, fix: "1回の問題を絞る（印0の問題を外す EXAM_SELECT_BY_MARK・揺れる問題だけ回数を増やす）" },
  flaky: { dir: "high", limit: 3, fix: "揺れる問題を flaky の表に入れて回数を増やすか、正解の形（accept）を見直す" },
  effect_visible: { dir: "low", limit: 0.2, fix: "効く問題（off で外れ・印が出る問題）を --eff で選んでから積む（狙いの無い組を積まない）" },
  few_eff: { dir: "high", limit: 0, fix: "効く問題が2問未満の直しは、実物の型の問題を足してから積む（brain-exam-add）" },
};

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const median = (xs: number[]): number | null => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/** 同じ側で3回以上解いて合否が割れた問題 */
export function flakyIdsOf(rows: ReadonlyArray<QRow>): string[] {
  const by = new Map<string, Array<boolean>>();
  for (const r of rows) { if (r.pass == null) continue; const a = by.get(r.id) ?? []; a.push(r.pass); by.set(r.id, a); }
  return [...by.entries()].filter(([, a]) => a.length >= 3 && a.some(Boolean) && a.some((x) => !x)).map(([id]) => id).sort();
}

/** 係の記録（conductor.log）の行から label ごとの「流す:」の時刻（最後の物）と、入力の比べの行（流すの直前の物）を拾う */
export function conductorLogFacts(lines: ReadonlyArray<string>): Map<string, { startedAt: string; probe: { n: number; drop: number } | null }> {
  const out = new Map<string, { startedAt: string; probe: { n: number; drop: number } | null }>();
  let lastProbe: { at: number; n: number; drop: number } | null = null;
  for (const l of lines) {
    const ts = l.slice(0, 24);
    const t = Date.parse(ts);
    if (!Number.isFinite(t)) continue;
    const pm = l.match(/同じコミットの on\/off の入力の比べ（EXAM_SELECT_INPUT_DIFF=[a-z]+）: (\d+)問のうち外す候補 (\d+)問/);
    if (pm) { lastProbe = { at: t, n: Number(pm[1]), drop: Number(pm[2]) }; continue; }
    const m = l.match(/^\S+\s+流す: (\S+?)（/);
    if (m) {
      const probe = lastProbe && t - lastProbe.at <= 20 * 60_000 ? { n: lastProbe.n, drop: lastProbe.drop } : null;
      out.set(m[1], { startedAt: ts, probe });
      lastProbe = null;
    }
  }
  return out;
}

/** 1晩の物差し。unusable は exam-unusable の数え（使えなかった額・回の数を同じにそろえる） */
export function summarizeQuality(night: string, runs: ReadonlyArray<QRun>, refusedUsd = 0): NightQuality {
  const n = runs.length;
  const usable = runs.filter((r) => r.usable).length;
  const usdAll = runs.reduce((a, r) => a + r.usd, 0);
  const wasted = runs.filter((r) => !r.usable).reduce((a, r) => a + r.usd, 0) + refusedUsd;
  const ms = runs.flatMap((r) => (r.rows ?? []).map((x) => x.ms).filter((x): x is number => typeof x === "number" && x > 0));
  const sec = median(ms);
  const mins = runs.map((r) => (r.startedAt ? (Date.parse(r.at) - Date.parse(r.startedAt)) / 60_000 : NaN)).filter((x) => Number.isFinite(x) && x > 0 && x < 24 * 60);
  const probes = runs.map((r) => r.probe).filter((p): p is { n: number; drop: number } => !!p && p.n > 0);
  const probedQ = probes.reduce((a, p) => a + p.n, 0), droppedQ = probes.reduce((a, p) => a + p.drop, 0);
  const flakyIds = [...new Set(runs.flatMap((r) => flakyIdsOf(r.rows ?? [])))].sort();
  const onRuns = runs.filter((r) => r.onRun && r.usable);
  const visible = onRuns.filter((r) => (r.better ?? 0) > 0).length;
  const effBySw = new Map<string, number>();
  for (const r of runs) { if (!r.onRun || !r.switch || r.effective == null) continue; effBySw.set(r.switch, Math.max(effBySw.get(r.switch) ?? 0, r.effective)); }
  const few = [...effBySw.entries()].filter(([, e]) => e < 2).map(([s]) => s).sort();
  const q: NightQuality = {
    night, runs: n,
    usableRatio: n ? r3(usable / n) : null, wastedUsd: r3(wasted), usdAll: r3(usdAll),
    secPerQ: sec == null ? null : Math.round(sec / 100) / 10, minPerRun: mins.length ? Math.round((mins.reduce((a, b) => a + b, 0) / mins.length) * 10) / 10 : null,
    probe: { runs: probes.length, probedQ, droppedQ, ratio: probedQ ? r3(droppedQ / probedQ) : null },
    flaky: { n: flakyIds.length, ids: flakyIds.slice(0, 20) },
    effect: { onRuns: onRuns.length, visible, ratio: onRuns.length ? r3(visible / onRuns.length) : null },
    fewEff: { n: few.length, switches: few.slice(0, 20) },
    bad: [], worst: null,
  };
  q.bad = badOf(q);
  q.worst = q.bad[0] ?? null;
  return q;
}

/** 物差しの値（null は数えない） */
export function qualityValues(q: NightQuality): Partial<Record<QualityKey, number>> {
  const v: Partial<Record<QualityKey, number>> = { wasted_usd: q.wastedUsd, flaky: q.flaky.n, few_eff: q.fewEff.n };
  if (q.usableRatio != null) v.usable = q.usableRatio;
  if (q.secPerQ != null) v.sec_per_q = q.secPerQ;
  if (q.minPerRun != null) v.min_per_run = q.minPerRun;
  if (q.probe.ratio != null) v.input_diff = q.probe.ratio;
  if (q.effect.ratio != null) v.effect_visible = q.effect.ratio;
  return v;
}

/** 線を越えた物差し（離れの大きい順）。回が0の晩は何も悪くしない */
export function badOf(q: NightQuality): QualityBad[] {
  if (!q.runs) return [];
  const v = qualityValues(q);
  const out: QualityBad[] = [];
  for (const [k, lim] of Object.entries(QUALITY_LIMITS) as Array<[QualityKey, { dir: "low" | "high"; limit: number; fix: string }]>) {
    const x = v[k];
    if (x == null) continue;
    const isBad = lim.dir === "low" ? x < lim.limit : x > lim.limit;
    if (!isBad) continue;
    const over = lim.dir === "low" ? (lim.limit - x) / Math.max(lim.limit, 1e-9) : (x - lim.limit) / Math.max(lim.limit, 1);
    out.push({ key: k, ja: QUALITY_JA[k], value: x, limit: lim.limit, over: r3(over), fix: lim.fix });
  }
  return out.sort((a, b) => b.over - a.over);
}

/** 2晩続けて悪かった物差し（台帳に行を作る候補） */
export function repeatedBad(prev: NightQuality | null | undefined, cur: NightQuality): QualityKey[] {
  if (!prev) return [];
  const a = new Set(prev.bad.map((b) => b.key));
  return cur.bad.map((b) => b.key).filter((k) => a.has(k));
}

/** quality_daily の行（metric exam:<物差し>・scope all・day は晩の日） */
export function qualityDailyRows(q: NightQuality): Array<{ day: string; metric: string; scope: string; value: number; n: number; source: string; detail: Record<string, unknown> }> {
  const v = qualityValues(q);
  return (Object.keys(v) as QualityKey[]).map((k) => ({
    day: q.night, metric: `exam:${k}`, scope: "all", value: v[k] as number, n: q.runs, source: "audit-exam-quality",
    detail: { ja: QUALITY_JA[k], bad: q.bad.some((b) => b.key === k), limit: QUALITY_LIMITS[k]?.limit ?? null, ...(k === "flaky" ? { ids: q.flaky.ids } : k === "few_eff" ? { switches: q.fewEff.switches } : k === "input_diff" ? q.probe : k === "effect_visible" ? q.effect : {}) },
  }));
}

/** 朝の1行（一番悪い物差しと直しの候補） */
export function qualityMorningLine(q: NightQuality, rep: ReadonlyArray<QualityKey> = []): string {
  if (!q.runs) return `- 試験の質（${q.night} の晩）: 試験の回が無い`;
  const f = (x: number | null, suf = "") => (x == null ? "—" : `${x}${suf}`);
  const pct = (x: number | null) => (x == null ? "—" : `${Math.round(x * 100)}%`);
  const body = `使えた ${pct(q.usableRatio)}（${q.runs}回）・使えなかった額 $${q.wastedUsd}/$${q.usdAll}・1問 ${f(q.secPerQ, "秒")}・1回 ${f(q.minPerRun, "分")}・入力の比べで外した ${pct(q.probe.ratio)}・揺れる問題 ${q.flaky.n}・効きが見えた on ${q.effect.visible}/${q.effect.onRuns}・効く問題2未満の直し ${q.fewEff.n}`;
  const worst = q.worst ? `｜一番悪い: ${q.worst.ja}（${q.worst.value}・線 ${q.worst.limit}）→ ${q.worst.fix}` : "｜線を越えた物差し無し";
  return `- 試験の質（${q.night} の晩）: ${body}${worst}${rep.length ? `｜2晩続いた: ${rep.map((k) => QUALITY_JA[k]).join("・")}` : ""}`;
}

/** 直しの入った日の前後の比べ（前＝その日より前の晩・後＝その日以後の晩の平均） */
export function compareAround(nights: Record<string, NightQuality>, date: string): Array<{ key: QualityKey; ja: string; before: number | null; after: number | null; nBefore: number; nAfter: number }> {
  const keys = Object.keys(QUALITY_JA) as QualityKey[];
  const before = Object.values(nights).filter((q) => q.night < date && q.runs), after = Object.values(nights).filter((q) => q.night >= date && q.runs);
  const avg = (xs: NightQuality[], k: QualityKey) => { const v = xs.map((q) => qualityValues(q)[k]).filter((x): x is number => x != null); return v.length ? r3(v.reduce((a, b) => a + b, 0) / v.length) : null; };
  return keys.map((k) => ({ key: k, ja: QUALITY_JA[k], before: avg(before, k), after: avg(after, k), nBefore: before.length, nAfter: after.length }));
}
