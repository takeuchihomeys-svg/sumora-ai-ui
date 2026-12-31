// app/lib/spend-daily.ts — 1日の API の費用（合計・本番・試験・会社ごと）と月の枠の残りを、毎時の控えの差で出す（純関数・LLM 0・DB 0）
//
// 2026-12-24 作業員W2（台帳 #1625・竹内さんの決め e7fc620c・統括役 12/24「日の数は llm_usage_logs を読まずに出せます」）:
//   控え＝quality_daily の metric='budget:month_sums'・scope='all'（app/lib/llm-budget-route-server.ts の writeBudgetSnapshot が毎時 0〜4分に、
//   その日（JST）の1行を上書き・detail に claudeUsd・openaiUsd・deepseekUsd・prod{…}・key＝区切り・at＝書いた時刻）。
//   日の数＝その日の行と前の日の行の差（23時の控えどうし＝前の日の 23時〜その日の 23時）。区切りの日（10日）は key が変わる＝差を取らずにその日の値。
//   本番＝prod（route が script: でない行）・試験＝全体−prod（route が script: の行＝手元の試験の係・brain-exam-*）。
//   手元の道具（env が local・route が script: でない＝設計知見を入れる時の DeepSeek 等）は prod に入る＝分けるのは呼ぶ側が前の日1日だけ数えて渡す。
//   12/24 に llm_usage_logs から数えた値と合った（Claude の全体: 12/21 11.38・12/22 14.43・12/23 11.87）。
//   なぜ要るか: 朝の報告の「今月の API の使用額」は月の全部の行を読む作り（monthSums・maxPages 500）で、12/05 からの12日のうち3日しか書けていなかった
//   （quality_daily の cost:*_month_usd は 12/11 が最後）。試験の費用の物差しは3つ（exam_cost_usd・exam_cost:*・test:efficiency:*）あり、どれも正の数え（実際の呼び出し）でなかった。
//
// 2026-12-31 作業員W2（台帳 #1625 の続き・統括役 12/31 朝「朝の1枚の費用の悪い3つは数え方の割れ」・型 T5／T7）:
//   ① 試験の費用は控えの差で実の払い（DeepSeek＋Claude）と OpenAI の余りに分ける窓（examWindowsOf）
//   ② 月の見込みの悪いは直近 PACE_DAYS 日の勢いのまま（paceForecastUsd・creditOverOf）・区切りの平均（forecastUsd）は並べて出すだけ
//   ③ OpenAI の枠と区切りは控えの行（openaiAllowanceUsd・key）を正に・行に無い時だけ手元の既定（字で出す・openaiAllowanceOf）

export type Prov = { claude: number; openai: number; deepseek: number };
export type SnapDetail = { key?: string | null; claudeUsd?: number | null; openaiUsd?: number | null; deepseekUsd?: number | null; prod?: { claudeUsd?: number | null; openaiUsd?: number | null; deepseekUsd?: number | null } | null; at?: number | null;
  /** 2026-12-25 から本番が書く（llm-budget-route-server の writeBudgetSnapshot・本番の readBudgetConfig の値）: OpenAI の枠・止める割合。since＝Claude の窓の始め（基準の時刻のこともある） */
  openaiAllowanceUsd?: number | null; openaiStopShare?: number | null; since?: string | null };
export type SnapRow = { day: string; detail: SnapDetail | null };
export type DaySpend = {
  day: string;
  /** 差の窓（前の日の控えを書いた時刻 → この日の控えを書いた時刻・ms）。前の日の控えが無い・区切りの日は from が null の会社がある */
  fromMs: number | null; toMs: number | null;
  total: Prov; prod: Prov; exam: Prov;
  /** 区切りの日（key の区切りが前の日と違う）で、差を取らずにその日の値をそのまま使った会社 */
  reset: Array<keyof Prov>;
  /** 前の日の控えが無かった時の、差を取った控えの日（差が2日分以上）。続いていれば null */
  gapFrom: string | null;
};

export const PROVS: ReadonlyArray<keyof Prov> = ["claude", "openai", "deepseek"];
const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const zero = (): Prov => ({ claude: 0, openai: 0, deepseek: 0 });
export const sumProv = (p: Prov) => r2(p.claude + p.openai + p.deepseek);
const dayBefore = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

/** 会社ごとの区切りの始め（key＝`${Claude の始め}|${OpenAI の始め}`・DeepSeek は早い方＝monthSums と同じ） */
export function sinceOfKey(key: string | null | undefined, p: keyof Prov): string | null {
  const [c, o] = String(key ?? "").split("|");
  if (p === "claude") return c || null;
  if (p === "openai") return o || null;
  const xs = [c, o].filter(Boolean).sort();
  return xs[0] ?? null;
}
const valOf = (d: SnapDetail | null | undefined, p: keyof Prov, prod: boolean) => num(prod ? (d?.prod as Record<string, unknown> | null | undefined)?.[`${p}Usd`] : (d as Record<string, unknown> | null | undefined)?.[`${p}Usd`]);

/** 1日の差（純関数）。claudeFactor＝Claude の補正（CLAUDE_COST_FACTOR・本番の月の数と同じ）。負の差（控えの読み直し等）は 0 */
export function daySpendOf(prev: SnapRow | null, cur: SnapRow, o: { claudeFactor?: number } = {}): DaySpend {
  const f = o.claudeFactor ?? 1;
  const total = zero(), prod = zero(), exam = zero();
  const reset: Array<keyof Prov> = [];
  for (const p of PROVS) {
    const cont = !!prev && sinceOfKey(prev.detail?.key, p) === sinceOfKey(cur.detail?.key, p);
    if (prev && !cont) reset.push(p);
    const k = p === "claude" ? f : 1;
    const t = (valOf(cur.detail, p, false) - (cont ? valOf(prev!.detail, p, false) : 0)) * k;
    const q = (valOf(cur.detail, p, true) - (cont ? valOf(prev!.detail, p, true) : 0)) * k;
    total[p] = r2(Math.max(0, t));
    prod[p] = r2(Math.max(0, Math.min(q, t)));
    exam[p] = r2(Math.max(0, t - Math.max(0, q)));
  }
  const fromAt = prev?.detail?.at;
  return {
    day: cur.day,
    fromMs: prev && Number.isFinite(Number(fromAt)) ? Number(fromAt) : null,
    toMs: Number.isFinite(Number(cur.detail?.at)) ? Number(cur.detail?.at) : null,
    total, prod, exam, reset,
    gapFrom: prev && prev.day !== dayBefore(cur.day) ? prev.day : null,
  };
}

/** 控えの行（新しい順でも古い順でもよい）→ 日ごとの差（古い順）。最初の日は前の行が無いので出さない */
export function dailySpendOf(rows: ReadonlyArray<SnapRow>, o: { claudeFactor?: number } = {}): DaySpend[] {
  const xs = [...rows].filter((r) => r && r.day && r.detail).sort((a, b) => a.day.localeCompare(b.day));
  const out: DaySpend[] = [];
  for (let i = 1; i < xs.length; i++) out.push(daySpendOf(xs[i - 1], xs[i], o));
  return out;
}

/** 月の枠の1行の元（純関数）: 区切り（resetDay 日の JST 0時）から今までの額・枠・残り・区切りの終わりの見込み・直近の1日の平均の勢いで枠に届く日 */
export type CreditState = { provider: string; spentUsd: number; creditUsd: number; leftUsd: number; periodEndMs: number; daysLeft: number;
  /** 区切りの平均の勢い（今までの額÷区切りの過ぎた割合）の区切りの終わりの見込み。2026-12-31 から並べて出すだけ（悪いの判定は paceForecastUsd・creditOverOf） */
  forecastUsd: number;
  avgDailyUsd: number | null; reachMs: number | null; over: boolean;
  /** 2026-12-31 作業員W2（#1625 ②）: 勢い（avgDailyUsd）を数えた控えの差の日の数・その勢いのままの区切りの終わりの見込み（勢いが無ければどちらも null） */
  paceDays: number | null; paceForecastUsd: number | null;
  /** 控えの行に無く手元の既定に落ちた物（「枠」「区切り」・openaiAllowanceOf）。行の値なら空 */
  localDefault: string[] };
const J = 9 * 3_600_000;
export function periodBoundsMs(resetDay: number, nowMs: number): { startMs: number; endMs: number } {
  const j = new Date(nowMs + J);
  let start = Date.UTC(j.getUTCFullYear(), j.getUTCMonth(), resetDay) - J;
  if (start > nowMs) start = Date.UTC(j.getUTCFullYear(), j.getUTCMonth() - 1, resetDay) - J;
  const s = new Date(start + J);
  const end = Date.UTC(s.getUTCFullYear(), s.getUTCMonth() + 1, resetDay) - J;
  return { startMs: start, endMs: end };
}
export function creditStateOf(o: { provider: string; spentUsd: number; creditUsd: number; resetDay: number; nowMs: number; avgDailyUsd?: number | null; paceDays?: number | null; localDefault?: readonly string[] }): CreditState {
  const { startMs, endMs } = periodBoundsMs(o.resetDay, o.nowMs);
  const frac = Math.min(Math.max((o.nowMs - startMs) / (endMs - startMs), 1e-6), 1);
  const left = o.creditUsd - o.spentUsd;
  // 2026-12-31 W2（#1625 ②）: 勢い 0（その会社を使わない日が続いた＝本番を OpenAI に回した後の Claude 等）も勢いとして持つ（前は 0 を「勢いが無い」にしていた）
  const avg = o.avgDailyUsd != null && Number.isFinite(o.avgDailyUsd) && o.avgDailyUsd >= 0 ? o.avgDailyUsd : null;
  // 届く日: 残り÷1日の平均（直近の日の差）。もう越えていれば今・区切りの終わりより後なら届かない（null）・勢い 0 は届かない
  const reach = left <= 0 ? o.nowMs : avg ? o.nowMs + (left / avg) * 86_400_000 : null;
  return {
    provider: o.provider, spentUsd: r2(o.spentUsd), creditUsd: o.creditUsd, leftUsd: r2(left), periodEndMs: endMs,
    daysLeft: Math.max(0, Math.round(((endMs - o.nowMs) / 86_400_000) * 10) / 10),
    forecastUsd: r2(o.spentUsd / frac), avgDailyUsd: avg == null ? null : r2(avg),
    reachMs: reach != null && reach < endMs ? reach : null, over: left <= 0,
    paceDays: avg == null ? null : o.paceDays ?? null,
    paceForecastUsd: avg == null ? null : r2(o.spentUsd + avg * Math.max(0, (endMs - o.nowMs) / 86_400_000)),
    localDefault: [...(o.localDefault ?? [])],
  };
}
/**
 * 2026-12-31 作業員W2（#1625 ②・統括役 12/31「月の見込みの悪いは直近の勢い（控えの差の直近3日など）で決める。区切りの平均は並べて出すだけにする」）:
 *   特典を越えた・直近の勢いのままなら区切りの終わりに越える＝悪い（純関数）。勢いが無い（控えの差が1日も無い）時だけ区切りの平均で決める。特典の無い会社は悪くしない。
 *   12/31 朝の1枚は区切りの平均（$191.08÷区切りの 68.7%）で Claude を $278.39・悪いとした。本番は 12/27 から OpenAI で、控えの差の直近3日は 1日 $0.34（12/30→12/31 の朝は +$0.0085）
 */
export function creditOverOf(c: Pick<CreditState, "creditUsd" | "over" | "forecastUsd" | "paceForecastUsd">): boolean {
  if (!(c.creditUsd > 0)) return false;
  return c.over || (c.paceForecastUsd ?? c.forecastUsd) > c.creditUsd;
}
/** 勢いを数える控えの差の日の数（直近の日・#1625 ②）。7日では 12/27 に本番を OpenAI に回した後も Claude の勢いが 1日 $4.23 と出た（直近3日は $0.34） */
export const PACE_DAYS = 3;
/**
 * 2026-12-31 作業員W2（#1625 ②・統括役の決め B2「同じ名前のまま途中で意味を替えると、domain-close の前後7晩の比べと履歴の読みが割れる」）:
 *   月の物差しの行（純関数・朝の self-improve が quality_daily に scope all で書く）。前の2つの名前は今まで通り書く（消さない・止めない）:
 *   cost:<会社>_month_usd＝区切りからの額／cost:<会社>_month_forecast_usd＝区切りの平均の勢いの見込み（区切りの初めほど大きく出る・12/31 の Claude は $278.39）。
 *   足す名前 cost:<会社>_month_pace_forecast_usd＝直近の勢いのままの見込み（悪いの判定 creditOverOf と同じ値・12/31 の Claude は $194.39・n＝勢いを数えた日の数）。
 *   勢いが無い日（控えの差が1日も無い）は足す名前を書かない（区切りの平均で埋めると名前の意味が日によって変わる）。
 *   分野「費用」の物差し（scripts/lib/domain-close.ts の DOMAIN_CLOSE_METRICS・completeness の目標の線 $200）は monthPaceForecastMetric("Claude") を読む。
 */
export const monthPaceForecastMetric = (provider: string) => `cost:${provider.toLowerCase()}_month_pace_forecast_usd`;
export function monthSpendRows(c: Pick<CreditState, "provider" | "spentUsd" | "forecastUsd" | "paceForecastUsd" | "paceDays">): Array<{ metric: string; value: number; n: number | null }> {
  const p = c.provider.toLowerCase();
  const rows: Array<{ metric: string; value: number; n: number | null }> = [{ metric: `cost:${p}_month_usd`, value: c.spentUsd, n: null }, { metric: `cost:${p}_month_forecast_usd`, value: c.forecastUsd, n: null }];
  if (c.paceForecastUsd != null && Number.isFinite(c.paceForecastUsd)) rows.push({ metric: monthPaceForecastMetric(c.provider), value: c.paceForecastUsd, n: c.paceDays });
  return rows;
}
/**
 * 2026-12-31 作業員W2（#1625 ③・型 T7「手元の env の既定に頼らない」・統括役 12/31「枠と区切りは控えの行の openaiAllowanceUsd・since を正にする。
 *   行に無い時だけ手元の env に落ち、その時は「手元の既定」と字で出す」）: OpenAI の枠と区切りの日（純関数）。
 *   枠＝控えの行の openaiAllowanceUsd（本番が毎時 readBudgetConfig で書く・12/25 から 500）・区切りの日＝控えの key の OpenAI の始めの JST の日
 *   （llm-budget-route-server の examBudgetOf と同じ読み）。行の since は Claude の窓の始め（基準の時刻のこともある）なので OpenAI の区切りには使わない。
 *   12/31 朝の1枚: 手元の env に OPENAI_ALLOWANCE_FROM が無く既定の $100・暦の月初に落ち「OpenAI の枠 $100・区切り 1/1・もう越えた」と出た（行は 500・key は 12/10 から）
 */
export function openaiAllowanceOf(d: SnapDetail | null | undefined, local: { creditUsd: number; resetDay: number }): { creditUsd: number; resetDay: number; localDefault: string[] } {
  const localDefault: string[] = [];
  const a = Number(d?.openaiAllowanceUsd ?? NaN);
  const aOk = Number.isFinite(a) && a > 0;
  if (!aOk) localDefault.push("枠");
  const s = sinceOfKey(d?.key, "openai");
  const sMs = s ? Date.parse(s) : NaN;
  if (!Number.isFinite(sMs)) localDefault.push("区切り");
  return { creditUsd: aOk ? a : local.creditUsd, resetDay: Number.isFinite(sMs) ? Math.min(28, Math.max(1, new Date(sMs + J).getUTCDate())) : local.resetDay, localDefault };
}
const md = (ms: number) => { const d = new Date(ms + J); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`; };
const $ = (n: number) => `$${n.toFixed(2)}`;

/** 直近 n 日の1日の平均（会社ごと・区切りの日と差の飛んだ日も1日として数える＝控えの差の素直な平均） */
export function avgDaily(days: ReadonlyArray<DaySpend>, p: keyof Prov, n = 7): number | null {
  const xs = days.slice(-n);
  if (!xs.length) return null;
  return r2(xs.reduce((a, d) => a + d.total[p], 0) / xs.length);
}

/** 2026-12-31 作業員W2（#1625 ①）: 朝の1枚の「試験の費用」の判定の窓（ブレインの健康 examCostItems の split）。会社ごとの試験の額・控えが抜けた日を含む差か */
export type ExamCostWindow = { label: string; deepseekUsd: number; claudeUsd: number; openaiUsd: number; gap?: boolean };
/**
 * 控えの差の試験の分（全体−本番＝route が script: の行）を会社ごとに、窓の終わりの時刻の札で（純関数）。実の払い（DeepSeek＋Claude）と OpenAI の余りを
 *   呼ぶ側が別々に1日の上限と比べる（竹内さんの決め 061d883d→a92080dd「実の支払いが増えないので試験の上限とは別に数え、報告では分けて出す」）。
 *   朝の1枚は 昨日（前の日の控えとの差＝23時の控えどうし）と 昨日の控えから今朝の控えまで（今夜の試験の大半）の2つを渡す。
 *   窓の端は 23時（試験の晩は 12時で切る＝前の晩の 22〜23時の分は前の窓に入る・exam-budget-canon の「1日」とは1時間ずれる）
 */
export function examWindowsOf(ds: ReadonlyArray<DaySpend | null | undefined>): ExamCostWindow[] {
  return ds.filter((d): d is DaySpend => !!d).map((d) => ({
    label: d.toMs != null ? `〜${md(d.toMs)} ${new Date(d.toMs + J).toISOString().slice(11, 16)}` : `${d.day.slice(5)} の差`,
    deepseekUsd: d.exam.deepseek, claudeUsd: d.exam.claude, openaiUsd: d.exam.openai, gap: d.gapFrom != null,
  }));
}

export type ExamDayUse = { runs: number; usable: number; unusableUsd: number; usdAll: number };
/** 朝の1枚の行（純関数）: 昨日の合計／本番（うち手元の道具）／試験（実際・判断に使えた回・使えた1回あたり・使えなかった額）／会社ごと／月の枠の残り */
export function spendMorningLines(d: DaySpend | null, o: { tools?: { usd: number; n: number } | null; exam?: ExamDayUse | null; credits?: CreditState[] } = {}): string[] {
  const out: string[] = [];
  // 控えが2日分無い時は「- 名前: 読めない（…）」の形（毎朝の1枚の落ちた節として残る・stall-detectors の sectionFailsOfLines）
  if (!d) out.push("- 昨日の API の費用: 読めない（控え quality_daily の budget:month_sums が前の日と2日分そろわない・ops-anomaly の毎時の控えが止まっていないか）");
  else {
    const win = d.fromMs && d.toMs ? `${md(d.fromMs)} ${new Date(d.fromMs + J).toISOString().slice(11, 16)}〜${md(d.toMs)} ${new Date(d.toMs + J).toISOString().slice(11, 16)}` : "前の控えから";
    const tools = o.tools ?? null;
    const prodAll = sumProv(d.prod);
    const prodOnly = tools ? r2(Math.max(0, prodAll - tools.usd)) : null;
    out.push(`- 昨日（${d.day.slice(5)}・控えの差 ${win}）の API: 合計 ${$(sumProv(d.total))}（Claude ${$(d.total.claude)}・OpenAI ${$(d.total.openai)}・DeepSeek ${$(d.total.deepseek)}）`
      + `／本番 ${$(prodOnly ?? prodAll)}${tools ? `（手元の道具 ${$(tools.usd)}・${tools.n}回を除いた）` : "（手元の道具を含む）"}／試験 ${$(sumProv(d.exam))}`
      + `${d.reset.length ? `（区切りの日: ${d.reset.join("・")} は差でなくその日の値）` : ""}${d.gapFrom ? `（⚠ ${d.gapFrom.slice(5)} からの差＝控えが抜けた日がある）` : ""}`);
    const ex = o.exam ?? null;
    const examUsd = sumProv(d.exam);
    if (ex) {
      const per = ex.usable ? r2(examUsd / ex.usable) : null;
      out.push(`- 試験の費用（昨日・実際＝llm_usage_logs の控えの差）: ${$(examUsd)}（DeepSeek ${$(d.exam.deepseek)}・OpenAI ${$(d.exam.openai)}・Claude ${$(d.exam.claude)}）・判断に使えた回 ${ex.usable}/${ex.runs}`
        + `・使えた1回あたり ${per == null ? "—（使えた回が0）" : $(per)}・使えなかった額 ${$(ex.unusableUsd)}（回の記録の額・照らし ${$(ex.usdAll)}）`);
    } else out.push(`- 試験の費用（昨日・実際）: ${$(examUsd)}（回の記録を読めない＝判断に使えた回は出せない）`);
  }
  for (const c of o.credits ?? []) {
    // 2026-12-31 W2（#1625 ②③）: 勢いは直近 PACE_DAYS 日の控えの差（日の数を字に）・見込みは「その勢いのまま」と「区切りの平均の勢い」を並べる（悪いの判定は前者）・
    //   手元の既定に落ちた枠や区切りは字で出す（12/31 朝は手元の既定の「枠 $100・区切り 1/1」を出した）
    const pace = c.avgDailyUsd == null ? null : `1日 ${$(c.avgDailyUsd)}${c.paceDays ? `（直近${c.paceDays}日）` : ""}`;
    const fc = c.paceForecastUsd == null ? `区切りの終わりの見込み ${$(c.forecastUsd)}` : `その勢いの区切りの終わりの見込み ${$(c.paceForecastUsd)}・区切りの平均の勢いなら ${$(c.forecastUsd)}`;
    const loc = (c.localDefault ?? []).length ? `・⚠ ${c.localDefault.join("と")}は手元の既定（控えの行に無い）` : "";
    if (!(c.creditUsd > 0)) { out.push(`- ${c.provider}: 区切りから ${$(c.spentUsd)}（枠なし・${pace ? `${pace}・` : ""}区切り ${md(c.periodEndMs)} まで ${c.daysLeft}日・${fc}）`); continue; }
    const reach = c.over ? "もう越えた" : c.reachMs ? `${pace ?? "1日 ?"} の勢いなら ${md(c.reachMs)} ごろ届く` : pace ? `${pace} の勢いなら区切りまで届かない` : "勢いは出せない";
    out.push(`- ${c.provider} の枠: ${$(c.creditUsd)} のうち ${$(c.spentUsd)}（残り ${$(c.leftUsd)}・区切り ${md(c.periodEndMs)} まで ${c.daysLeft}日・${reach}・${fc}${loc}）${c.over || c.reachMs ? " ⚠" : ""}`);
  }
  return out;
}

/** quality_daily に残す1行（day＝昨日・metric cost:day・value＝合計・detail に内訳）。月の数は毎時の控えの最新の行で出す（日の行を足さない） */
export function dayCostRow(d: DaySpend, o: { tools?: { usd: number; n: number } | null; exam?: ExamDayUse | null } = {}): { day: string; metric: string; scope: string; value: number; n: number | null; detail: Record<string, unknown> } {
  return {
    day: d.day, metric: "cost:day", scope: "all", value: sumProv(d.total), n: o.exam?.runs ?? null,
    detail: { total: d.total, prod: d.prod, exam: d.exam, tools: o.tools ?? null, examUse: o.exam ?? null, fromMs: d.fromMs, toMs: d.toMs, reset: d.reset, gapFrom: d.gapFrom, source: "budget:month_sums の差" },
  };
}

/** exam_runs の1行（数えに要る所だけ） */
export type ExamRunLite = { label?: string | null; cost_usd?: number | string | null; summary?: string | null; ran_at?: string | null; created_at?: string | null };
/**
 * 型の確かめ（tsc）の回か（純関数）。exam_runs には係の名前（runner）が無い＝名前の札（…-tsc1・merge-…-tsc）か、
 *   結果の書き出し（「tsc 0（GitHub）」「tsc 型エラー（…）」・tsc-gh の「点検していない（…）」）で見分ける。12/20 から入った exam_runs の tsc の回は 181本で、費用は全部 $0（数えから外しても額は変わらず、本の数だけが正しくなる）
 */
export function isTscRun(r: Pick<ExamRunLite, "label" | "summary">): boolean {
  return /(^|[-_.])tsc(\d|[-_.]|$)/i.test(String(r.label ?? "")) || /^(?:tsc[\s（(:0-9]|点検していない（)/.test(String(r.summary ?? ""));
}
/**
 * 窓 [fromMs, toMs) に「走った」試験の回（純関数）。走った時刻は ran_at（無ければ created_at）。
 *   2026-12-24 作業員W2（#1625）: 朝の1枚の exam_cost_usd は created_at の24時間で数えていて、12/23 は 12/15〜12/21 に走った回を後から入れた分
 *   （$21.28）まで足して $29.05 と出た（実際に 12/23 に走った回は $7.77）。追いつきで後から入れた回は backfill に分けて数える（走った日の数には入れない）
 */
export function examRunsInWindow<T extends ExamRunLite>(rows: ReadonlyArray<T>, fromMs: number, toMs: number): { runs: T[]; usd: number; tsc: number; backfill: { n: number; usd: number } } {
  const runs: T[] = []; let tsc = 0, bn = 0, bu = 0;
  const ms = (v: string | null | undefined) => { const t = v ? Date.parse(v) : NaN; return Number.isFinite(t) ? t : null; };
  for (const r of rows) {
    const ran = ms(r.ran_at) ?? ms(r.created_at);
    if (ran == null) continue;
    const created = ms(r.created_at);
    const inWin = ran >= fromMs && ran < toMs;
    if (isTscRun(r)) { if (inWin) tsc++; continue; }
    if (inWin) runs.push(r);
    else if (ran < fromMs && created != null && created >= fromMs && created < toMs) { bn++; bu += num(r.cost_usd); }
  }
  return { runs, usd: r2(runs.reduce((a, r) => a + num(r.cost_usd), 0)), tsc, backfill: { n: bn, usd: r2(bu) } };
}

/**
 * 週の見張り（reading-audit-weekly の llmSpend）の窓を控えの日の差で（純関数）。直近の締まった days 日（今日より前・最後が昨日）とその前の days 日。
 *   控えの日が続いていない（2×days 日に足りない・抜けた日がある・昨日の分が無い）時は null＝呼ぶ側が今まで通り llm_usage_logs を読む
 */
export function weeklyFromSnapshots(rows: ReadonlyArray<SnapRow>, o: { days?: number; nowMs: number; claudeFactor?: number }): { week: DaySpend[]; prev: DaySpend[] } | null {
  const days = o.days ?? 7;
  const jd = (ms: number) => new Date(ms + J).toISOString().slice(0, 10);
  const xs = dailySpendOf(rows, { claudeFactor: o.claudeFactor }).filter((d) => d.day < jd(o.nowMs)).slice(-2 * days);
  if (xs.length < 2 * days || xs.some((d) => d.gapFrom) || xs[xs.length - 1].day !== jd(o.nowMs - 86_400_000)) return null;
  return { week: xs.slice(-days), prev: xs.slice(0, days) };
}

/** 直近 days 日（締まった日＝今日より前）の試験の額（全体−prod・会社の合計）。試験の考え方の原則5の「使えた1回あたり」の正の額（純関数）。日が無ければ null */
export function examSpendOfDays(rows: ReadonlyArray<SnapRow>, o: { nowMs: number; days?: number; claudeFactor?: number }): { examUsd: number; days: number; from: string; to: string } | null {
  const today = new Date(o.nowMs + J).toISOString().slice(0, 10);
  const xs = dailySpendOf(rows, { claudeFactor: o.claudeFactor }).filter((d) => d.day < today).slice(-(o.days ?? 14));
  if (!xs.length) return null;
  return { examUsd: r2(xs.reduce((a, d) => a + sumProv(d.exam), 0)), days: xs.length, from: xs[0].day, to: xs[xs.length - 1].day };
}
