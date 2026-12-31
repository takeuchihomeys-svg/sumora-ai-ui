// scripts/lib/exam-cost-daily.ts — 晩ごとの試験の費用（llm_usage_logs の名札で数える・統括役の決め 11/28）の純な部品
// 2026-11-28 作業員L: exam_runs.cost_usd は 11/15 より前の行が無く、その後も 84% の行で空だった（11月 1,326行中 1,116行）＝試験の費用の正は llm_usage_logs の名札。
//   元は DB の関数 exam_cost_by_night（migrate-schema・晩＝JST の日付を12時で切る・単価は app/lib/llm-price.ts の ALT_PRICES と同じ）。
//   分け: 係の試験（script:brain-exam-main-*）・手元の試験（ほかの script:brain-exam*・係を通らない）・ほか（試験の中の本番の道・名札なし・手元の台本）
export type CostRow = { night: string; cat: "main" | "own" | "other" | string; route: string | null; n: number; usd: number };
export type NightCost = { night: string; main: number; own: number; other: number; total: number; n: { main: number; own: number; other: number }; ownRoutes: Array<{ route: string; n: number; usd: number }> };
export const NIGHT_CAP_USD = 10;
export const OWN_WARN_USD = 1;
const r2 = (x: number) => Math.round(x * 100) / 100;

export function nightCostsOf(rows: readonly CostRow[]): NightCost[] {
  const by = new Map<string, NightCost>();
  for (const r of rows) {
    const k = String(r.night).slice(0, 10);
    const c = by.get(k) ?? { night: k, main: 0, own: 0, other: 0, total: 0, n: { main: 0, own: 0, other: 0 }, ownRoutes: [] };
    const cat = r.cat === "main" || r.cat === "own" ? r.cat : "other";
    const usd = Number(r.usd) || 0, n = Number(r.n) || 0;
    c[cat] += usd; c.n[cat] += n; c.total += usd;
    if (cat === "own" && r.route) c.ownRoutes.push({ route: r.route.replace(/^script:/, ""), n, usd: r2(usd) });
    by.set(k, c);
  }
  return [...by.values()].map((c) => ({ ...c, main: r2(c.main), own: r2(c.own), other: r2(c.other), total: r2(c.total), ownRoutes: c.ownRoutes.sort((a, b) => b.usd - a.usd) })).sort((a, b) => a.night.localeCompare(b.night));
}

/**
 * 2026-12-24 作業員W2（#1669 追記・統括役「exam_cost_usd $29.05 と exam_cost:total $7.93 が食い違う」）: 2つの数が数えている物
 *   exam_cost_usd（self-improve）＝exam_runs の cost_usd を「前の24時間」で足した物。今までは作った時刻（created_at）で窓を切っていた＝取り込み直しの行も入る
 *     （12/23 は 12/15〜21 に流れた 180行 $21.28 が 10:26 にまとめて作られ、$29.05 と出た・窓の中で本当に流れた 78行は $7.77）
 *   exam_cost:total（このファイル・audit-exam-cost-daily）＝llm_usage_logs の名札（script:brain-exam*）で晩ごとに数えた本当の払い（正・11/28 の決め）。
 *   そろえ方: 朝の1枚も流した時刻（ran_at・無ければ created_at）で窓を切る（下の examRunsWindow）。残る差は窓の端だけ
 *   （判定は 11/29 から route の exam_judge の行で記録の中＝名札の和に入っている・ここの字「判定（DeepSeek 直・記録の外）」は古かった・#2037 12/29 に nmk1890-off 37行で確かめた）
 */
export function examRunsWindow<T extends { ran_at?: string | null; created_at?: string | null }>(rows: ReadonlyArray<T>, sinceMs: number, untilMs: number): T[] {
  return rows.filter((r) => { const t = Date.parse(String(r.ran_at ?? r.created_at ?? "")); return Number.isFinite(t) && t >= sinceMs && t < untilMs; });
}
/** 2つの数（exam_runs の前の24時間・名札の晩の計）の食い違いの見張り（純）。差が $1 かつ大きい方の3割を超えたら ⚠ の1行・揃っていれば null */
export function examCostGapLine(runsUsd: number, nightTotal: number | string | null | undefined): string | null {
  const t = nightTotal == null || nightTotal === "" ? NaN : Number(nightTotal); // DB の numeric は文字で来ることがある
  if (!Number.isFinite(t) || !Number.isFinite(runsUsd)) return null;
  const gap = Math.abs(runsUsd - t);
  if (gap <= 1 || gap <= 0.3 * Math.max(runsUsd, t)) return null;
  return `  - ⚠ 試験の費用の2つの数が食い違う: exam_runs（流した時刻で前の24時間）$${runsUsd.toFixed(2)}／名札の計（exam_cost:total）$${t.toFixed(2)}＝取り込み直しの行・名札の無い試験・判定の費用を確かめる（scripts/lib/exam-cost-daily.ts の説明）`;
}
/**
 * 2026-12-25 作業員W2（#1680・竹内さんの決め 12/24 KB 061d883d「この分は実の支払いが増えないので、1日 $5〜10 の試験の上限（Claude と DeepSeek の実の費用）とは別に数え、報告では分けて出す」）:
 *   晩ごとの試験の OpenAI の額（exam_cost_by_night と同じ行の選び方＝env local%・学び learn_* を外す・model gpt-%）。usdOf は app/lib/llm-price の altUsageUsd（DB の関数と同じ単価）
 */
export function openaiByNightOf<R extends { created_at: string; model: string | null; action?: string | null }>(rows: ReadonlyArray<R>, usdOf: (r: R) => number): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rows) {
    if (!/^gpt-/.test(String(r.model ?? "")) || /^learn_/.test(String(r.action ?? ""))) continue;
    const ms = Date.parse(r.created_at);
    if (!Number.isFinite(ms)) continue;
    const k = new Date(ms + 9 * 3_600_000 - 12 * 3_600_000).toISOString().slice(0, 10);
    out[k] = (out[k] ?? 0) + Math.max(0, usdOf(r) || 0);
  }
  for (const k of Object.keys(out)) out[k] = r2(out[k]);
  return out;
}
/** 晩（JST の12時で切る・exam_cost_by_night と openaiByNightOf と同じ） */
const nightKeyOfMs = (ms: number) => new Date(ms + 9 * 3_600_000 - 12 * 3_600_000).toISOString().slice(0, 10);
export const OPENAI_EXTRA_KB = "07d4d82a";
/** その晩の試験の OpenAI の分け: 余りの分（晩の初めの余り÷残りの晩）・竹内さんの足しの今夜の分・使った足し・今夜の上限の外 */
export type OpenaiExtraNight = { baseCapUsd: number; extraCapUsd: number; extraUsd: number; overUsd: number };
/**
 * 2026-12-26 作業員W2（竹内さんの決め KB 07d4d82a「２０ドルまいばんつかってよい」・統括役 12/26 23時台「足しを使った額は、報告と費用の行で
 *   「竹内さんの足し 07d4d82a」と分けて出してください」）: 晩ごとの試験の OpenAI のうち足しの分（純）。
 *   関所の記録（exam-cache/openai-spare の provider-auto.jsonl・gate.jsonl）のその晩の一番早い行の内訳（余りの分 baseCapUsd・足し extraCapUsd）で、
 *   その晩の試験の OpenAI（openaiByNightOf）を分ける＝使った足し＝OpenAI−余りの分（0〜足しの今夜の分）・上限の外＝OpenAI−余りの分−足し（昼の名指しの回・関所を通さない回）。
 *   内訳の無い晩（前の形の行だけ・行が無い・数えなかった回の行）は入れない＝分からない（0 と言わない）
 */
export function extraByNightOf(rows: ReadonlyArray<{ at?: unknown; baseCapUsd?: unknown; extraCapUsd?: unknown } | null | undefined>, openaiByNight: Readonly<Record<string, number>>): Record<string, OpenaiExtraNight> {
  const first = new Map<string, { ms: number; base: number; extra: number }>();
  for (const r of rows) {
    if (!r || typeof r.baseCapUsd !== "number" || typeof r.extraCapUsd !== "number" || !Number.isFinite(r.baseCapUsd) || !Number.isFinite(r.extraCapUsd)) continue;
    const ms = Date.parse(String(r.at ?? ""));
    if (!Number.isFinite(ms)) continue;
    const k = nightKeyOfMs(ms);
    const cur = first.get(k);
    if (!cur || ms < cur.ms) first.set(k, { ms, base: Math.max(0, r.baseCapUsd), extra: Math.max(0, r.extraCapUsd) });
  }
  const out: Record<string, OpenaiExtraNight> = {};
  for (const [k, v] of first) {
    const oa = Math.max(0, Number(openaiByNight[k] ?? 0) || 0);
    out[k] = { baseCapUsd: r2(v.base), extraCapUsd: r2(v.extra), extraUsd: r2(Math.max(0, Math.min(v.extra, oa - v.base))), overUsd: r2(Math.max(0, oa - v.base - v.extra)) };
  }
  return out;
}
/**
 * quality_daily の行（day＝晩・scope all・exam_cost:<分け>）。openaiUsd があれば total の detail に OpenAI の分と実の払い（計−OpenAI）を足す（無ければ今まで通り）。
 *   2026-12-26 W2（KB 07d4d82a）: openaiExtra（extraByNightOf のその晩）があれば、使った足し（openai_extra・OpenAI の分を越えない）・上限の外（openai_over）・
 *   今夜の上限の内訳（openai_caps）・決めの id（extra_kb）も足す（無い晩は今まで通り）
 */
export function qualityRowsOf(c: NightCost, source: string, o: { openaiUsd?: number | null; openaiExtra?: OpenaiExtraNight | null } = {}) {
  const base = { day: c.night, scope: "all", source };
  const oa = o.openaiUsd != null && Number.isFinite(o.openaiUsd) ? r2(Math.min(c.total, Math.max(0, o.openaiUsd))) : null;
  const ex = oa != null && o.openaiExtra ? o.openaiExtra : null;
  const exDetail = ex ? { openai_extra: r2(Math.min(oa!, Math.max(0, ex.extraUsd))), openai_over: r2(Math.min(oa!, Math.max(0, ex.overUsd))), openai_caps: { base: ex.baseCapUsd, extra: ex.extraCapUsd }, extra_kb: OPENAI_EXTRA_KB } : {};
  return [
    { ...base, metric: "exam_cost:main", value: c.main, n: c.n.main, detail: {} },
    { ...base, metric: "exam_cost:own", value: c.own, n: c.n.own, detail: { routes: c.ownRoutes.slice(0, 15) } },
    { ...base, metric: "exam_cost:other", value: c.other, n: c.n.other, detail: {} },
    { ...base, metric: "exam_cost:total", value: c.total, n: c.n.main + c.n.own + c.n.other, detail: oa == null ? { cap: NIGHT_CAP_USD } : { cap: NIGHT_CAP_USD, openai: oa, real: r2(c.total - oa), ...exDetail } },
  ];
}

/** 朝の1枚の行（quality_daily の一番新しい晩の exam_cost:*）。手元の試験が $1 を超えたら名札ごとに ⚠ */
export function examCostMorningLines(rows: ReadonlyArray<{ day: string; metric: string; value: number | null; detail?: unknown }>): string[] {
  if (!rows.length) return [];
  const day = rows[0].day;
  const v = (m: string) => Number(rows.find((r) => r.metric === `exam_cost:${m}`)?.value ?? 0);
  const total = v("total");
  // 2026-12-25 作業員W2（#1680・KB 061d883d）: OpenAI の分（枠の余りの内）が分かる晩は、夜の上限を実の払い（Claude と DeepSeek）で見る
  const td = rows.find((r) => r.metric === "exam_cost:total")?.detail as { openai?: unknown; real?: unknown; openai_extra?: unknown; openai_over?: unknown } | undefined;
  const oa = td && typeof td.openai === "number" && Number.isFinite(td.openai) ? td.openai : null;
  const realRaw = td?.real;
  const real = oa == null ? total : typeof realRaw === "number" && Number.isFinite(realRaw) ? realRaw : Math.max(0, total - oa);
  // 2026-12-26 W2（KB 07d4d82a・統括役「足しを使った額は報告と費用の行で「竹内さんの足し 07d4d82a」と分けて」）: 内訳のある晩だけ足しと上限の外を書く
  const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : null);
  const exUsd = num(td?.openai_extra), overUsd = num(td?.openai_over);
  const exTxt = oa == null || exUsd == null ? "" : `（うち竹内さんの足し ${OPENAI_EXTRA_KB} $${exUsd.toFixed(2)}${overUsd != null && overUsd > 0 ? `・今夜の上限の外 $${overUsd.toFixed(2)}` : ""}）`;
  const split = oa == null ? "" : `（うち OpenAI の余り $${oa.toFixed(2)}${exTxt}・実の払い $${real.toFixed(2)}）`;
  const out = [`- 試験の費用（llm_usage_logs の名札・${day} の晩）: 係の試験 $${v("main").toFixed(2)}・手元の試験 $${v("own").toFixed(2)}・ほか $${v("other").toFixed(2)}・計 $${total.toFixed(2)}${split}／夜の上限 $${NIGHT_CAP_USD} の ${Math.round((real / NIGHT_CAP_USD) * 100)}%${oa == null ? "" : "（実の払いで）"}${real > NIGHT_CAP_USD ? "（⚠ 上限を超えた）" : ""}`];
  if (v("own") > OWN_WARN_USD) {
    const routes = ((rows.find((r) => r.metric === "exam_cost:own")?.detail as { routes?: Array<{ route: string; n: number; usd: number }> } | undefined)?.routes ?? []).filter((x) => x.usd >= 0.1).slice(0, 8);
    out.push(`  - ⚠ 係の外の試験 $${v("own").toFixed(2)}（$${OWN_WARN_USD} 超え）: ${routes.map((x) => `${x.route} $${x.usd.toFixed(2)}（${x.n}件）`).join("・") || "名札の内訳なし"}`);
  }
  return out;
}
