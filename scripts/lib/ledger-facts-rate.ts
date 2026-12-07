// scripts/lib/ledger-facts-rate.ts — 本番の物件オススメで台帳の事実（AIX_PROPERTY_FACTS_LEDGER）が載った率を数える（純関数・2026-12-03 作業員A）
//   材料は aix_generate_log の1行の印だけ（conditions_snapshot.ledger_facts・fact_guard.skipped・property_details の有無）。言葉・本文・名前は扱わない。
//   印（conditions_snapshot.ledger_facts）は 2026-12-03 の配線から。それより前の行は「印なし」に数え、代わりの目安（生成の時に台帳が間に合ったか）だけ出す。

export type RateRow = {
  conv8: string;
  mark: { state?: string; words?: number; stage?: { fellBack?: boolean; rows?: number } | null } | null; // conditions_snapshot.ledger_facts（stage は 12/04 から・off の時だけ）
  guardSkipped: string | null; // conditions_snapshot.fact_guard.skipped（"ledger_not_ready" ＝ 生成の時に台帳が12秒で間に合わなかった）
  ledgerLater: boolean; // property_details がある＝後で台帳が読めた
};

export type RateSummary = {
  total: number;
  marked: number;
  states: Record<string, number>; // off / pickup_row / not_ready / no_equipment / in
  inRate: number | null; // 載った ÷ 台帳の対象（pickup_row と off を除く）
  inRateAll: number | null; // 載った ÷ 印のある全部
  avgWords: number | null;
  unmarked: { total: number; guardNotReady: number; ledgerLater: number };
  notReadyConvs: string[]; // 間に合わなかった会話の頭8字（10件まで）
  /** off の元（12/04 から）: 入れ物の外／表の読みが時間切れで env だけ／表は読めた（それでも off＝表に行が無い・段の外）／印に様子なし（前の版） */
  offWhy: { outside: number; fellBack: number; tableRead: number; unknown: number };
};

export function summarizeLedgerFactsRate(rows: ReadonlyArray<RateRow>): RateSummary {
  const states: Record<string, number> = {};
  let words = 0;
  const unmarked = { total: 0, guardNotReady: 0, ledgerLater: 0 };
  const notReady: string[] = [];
  const offWhy = { outside: 0, fellBack: 0, tableRead: 0, unknown: 0 };
  for (const r of rows) {
    const st = r.mark && typeof r.mark.state === "string" ? r.mark.state : null;
    if (!st) {
      unmarked.total++;
      if (r.guardSkipped === "ledger_not_ready") unmarked.guardNotReady++;
      if (r.ledgerLater) unmarked.ledgerLater++;
      continue;
    }
    states[st] = (states[st] ?? 0) + 1;
    if (st === "off") { const sg = r.mark?.stage; if (sg === null) offWhy.outside++; else if (sg === undefined) offWhy.unknown++; else if (sg.fellBack) offWhy.fellBack++; else offWhy.tableRead++; }
    if (st === "in") words += Number(r.mark?.words ?? 0);
    if (st === "not_ready" && notReady.length < 10 && !notReady.includes(r.conv8)) notReady.push(r.conv8);
  }
  const marked = rows.length - unmarked.total;
  const inN = states.in ?? 0;
  const target = marked - (states.pickup_row ?? 0) - (states.off ?? 0);
  return {
    total: rows.length,
    marked,
    states,
    inRate: target > 0 ? inN / target : null,
    inRateAll: marked > 0 ? inN / marked : null,
    avgWords: inN > 0 ? words / inN : null,
    unmarked,
    notReadyConvs: notReady,
    offWhy,
  };
}

const pct = (x: number | null) => (x === null ? "—" : `${(x * 100).toFixed(1)}%`);

/** 朝の1行 */
export function ledgerFactsRateLine(s: RateSummary): string {
  if (s.marked === 0) return `台帳の事実の載り: 印のある物件オススメ 0件（全 ${s.total}件・印なし ${s.unmarked.total}件＝配線の前か未反映）`;
  const st = ["in", "no_equipment", "not_ready", "pickup_row", "off"].map((k) => `${k} ${s.states[k] ?? 0}`).join("・");
  return `台帳の事実の載り: ${pct(s.inRate)}（対象＝売上サポの行なし・on の物の中）／印のある全部の中 ${pct(s.inRateAll)}・印 ${s.marked}/${s.total}件（${st}）・載った時の言葉 平均 ${s.avgWords === null ? "—" : s.avgWords.toFixed(1)}個`;
}
