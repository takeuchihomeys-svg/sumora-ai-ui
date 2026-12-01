// scripts/lib/domain-close.ts — 分野ごとの「⑤閉じる」（作業員L・2026-11-30・統括役の頼み・純関数・LLM なし・DB なし）
//   直しを on にした（台帳の work_item_events の to_stage=on）ごとに、その分野の物差し（quality_daily の1本・scope=all）の
//   on の前7晩と後7晩を比べ、上がった（費用は下がった）かで 閉じた／直っていない／待つ を決める（gap-types.gapCloseVerdictOf と同じ線）。
//   分野と物差しの当て方は L の案（持ち主が直す・どれも今 quality_daily に毎晩入っている名前）。台帳の area から分野を決める。
import { gapCloseVerdictOf, gapKeyOf, type Gap, type GapCloseVerdict } from "./gap-types";

//   2026-11-30 統括役の直し: 返信は頭打ちの状況の読み（situation:match 97%）でなく竹内さん本人の番の返信の一致に。n（その晩の数）が少ない物差しは minN に届かない晩を数えず「待つ」に倒す
export type DomainMetric = { metric: string; scope: string; better: "up" | "down"; ja: string; minN?: number;
  /** 2026-12-01 作業員L（D の案・統括役の頼み）: 同じ晩のこの物差しとの差で見る（例 path_match_held − path_match_not_held・同じ scope） */ minus?: string };
export const DOMAIN_CLOSE_METRICS: Readonly<Record<string, DomainMetric>> = {
  返信: { metric: "growth:flex:normal_match", scope: "takeuchi", better: "up", ja: "竹内さん本人の番の返信の一致", minN: 30 },
  AIX: { metric: "map:aix_turn:match_60d_device:value", scope: "all", better: "up", ja: "AIX の番の一致（端末・60日）", minN: 30 },
  統括: { metric: "core:conductor", scope: "all", better: "up", ja: "統括の判断の一致", minN: 15 },
  連鎖: { metric: "chain:brain_match_hit", scope: "takeuchi", better: "up", ja: "連鎖の型とブレインの当てはまり", minN: 10 },
  書き手: { metric: "reply_match", scope: "all", better: "up", ja: "下書きと竹内さんの実送信の一致", minN: 10 },
  関係の地図: { metric: "growth:trust:promise_kept", scope: "all", better: "up", ja: "約束を守った割合（信頼）", minN: 30 },
  費用: { metric: "cost:claude_month_forecast_usd", scope: "all", better: "down", ja: "Claude の月の見込み額" },
};
/** 2026-12-01 作業員L（D の案・統括役の頼み）: 分野ごとに物差しを複数（1本目は DOMAIN_CLOSE_METRICS・2本目から）。どれか1本でも「直っていない」なら穴 */
export const DOMAIN_CLOSE_EXTRA: Readonly<Record<string, readonly DomainMetric[]>> = {
  関係の地図: [{ metric: "relation:path_match_held", minus: "relation:path_match_not_held", scope: "takeuchi", better: "up", ja: "関係を保った番の道の一致（保てなかった番との差）", minN: 15 }],
};
export function domainMetricsOf(domain: string): DomainMetric[] {
  const m = DOMAIN_CLOSE_METRICS[domain];
  return [...(m ? [m] : []), ...(DOMAIN_CLOSE_EXTRA[domain] ?? [])];
}
/** 物差しの日ごとの値（minus がある時は同じ日の差・n は本体の n） */
export function metricSeriesOf(m: DomainMetric, series: ReadonlyMap<string, ReadonlyArray<{ day: string; value: number; n?: number | null }>>): Array<{ day: string; value: number; n?: number | null }> {
  const s = [...(series.get(m.metric) ?? [])];
  if (!m.minus) return s;
  const other = new Map((series.get(m.minus) ?? []).map((x) => [x.day, x.value]));
  return s.filter((x) => other.has(x.day)).map((x) => ({ ...x, value: x.value - (other.get(x.day) as number) }));
}
/** 台帳の area → 分野（純関数・当たらなければ null） */
export function domainOfArea(area: string | null | undefined): string | null {
  const a = String(area ?? "");
  if (/^(返信|返信の文|reply|文|自動返信)$/.test(a)) return "返信";
  if (/^(AIX|2通|2通目|訴求)$/.test(a)) return "AIX";
  if (/^(統括)$/.test(a)) return "統括";
  if (/^(つなぎ|連鎖)$/.test(a)) return "連鎖";
  if (/書き手/.test(a)) return "書き手";
  if (/^(信頼|関係)/.test(a)) return "関係の地図";
  if (/^(費用)$/.test(a)) return "費用";
  return null;
}
export type OnEvent = { itemId: number; at: string; area: string | null; switchName: string | null };
export type DomainCloseRow = { itemId: number; domain: string; metric: string; onDay: string; before: number[]; after: number[]; verdict: GapCloseVerdict; /** 2026-12-01: 物差しの言葉（複数の時に穴の名前に使う） */ ja?: string };
/** on にした直しごとの判定（純関数）。series＝物差しの名前 → 日ごとの値 */
export function domainCloseOf(events: readonly OnEvent[], series: ReadonlyMap<string, ReadonlyArray<{ day: string; value: number; n?: number | null }>>): DomainCloseRow[] {
  const out: DomainCloseRow[] = [];
  for (const e of events) {
    const domain = domainOfArea(e.area);
    if (!domain) continue;
    for (const m of domainMetricsOf(domain)) {
    // n の少ない晩は数えない（n が無い物差し＝費用は全部数える）
    const s = metricSeriesOf(m, series).filter((x) => !m.minN || (x.n ?? 0) >= m.minN).sort((a, b) => a.day.localeCompare(b.day));
    const onDay = e.at.slice(0, 10);
    const before = s.filter((x) => x.day < onDay).slice(-7).map((x) => x.value), after = s.filter((x) => x.day > onDay).slice(0, 7).map((x) => x.value);
    // 費用は下がった方が良い＝符号を返して「上がった」で見る
    const sign = m.better === "down" ? -1 : 1;
    const verdict = gapCloseVerdictOf(before.map((v) => v * sign), after.map((v) => v * sign), { closeBy: "rate_up", risePoints: m.better === "down" ? 0.01 : 2 });
    out.push({ itemId: e.itemId, domain, metric: m.minus ? `${m.metric}−${m.minus}` : m.metric, onDay, before, after, verdict, ja: m.ja });
    }
  }
  return out;
}
/** 直っていない物を穴の形に（gap-intake へ） */
export function domainCloseGaps(rows: readonly DomainCloseRow[], day: string): Gap[] {
  return rows.filter((r) => r.verdict === "not_fixed").map((r) => {
    const g = { source: "found_gap" as const, foundation: null, scene: null, station: null, cause: "unknown" as const, what: `直しの後も${r.ja ?? DOMAIN_CLOSE_METRICS[r.domain].ja}が上がらない（#${r.itemId}）`, count: 1, convs: [], examIds: [], firstSeen: day, lastSeen: day, ledgerId: r.itemId };
    return { ...g, key: gapKeyOf(g) };
  });
}
export function domainCloseMorningLine(rows: readonly DomainCloseRow[]): string {
  const c = (v: GapCloseVerdict) => rows.filter((r) => r.verdict === v).length;
  return `- 分野ごとの閉じる（on にした直し ${rows.length}）: 閉じた ${c("closed")}・直っていない ${c("not_fixed")}・待つ ${c("wait")}`;
}
