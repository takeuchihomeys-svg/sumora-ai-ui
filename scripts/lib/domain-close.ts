// scripts/lib/domain-close.ts — 分野ごとの「⑤閉じる」（作業員L・2026-11-30・統括役の頼み・純関数・LLM なし・DB なし）
//   直しを on にした（台帳の work_item_events の to_stage=on）ごとに、その分野の物差し（quality_daily の1本・scope=all）の
//   on の前7晩と後7晩を比べ、上がった（費用は下がった）かで 閉じた／直っていない／待つ を決める（gap-types.gapCloseVerdictOf と同じ線）。
//   分野と物差しの当て方は L の案（持ち主が直す・どれも今 quality_daily に毎晩入っている名前）。台帳の area から分野を決める。
import { gapCloseVerdictOf, gapKeyOf, type Gap, type GapCloseVerdict } from "./gap-types";

export type DomainMetric = { metric: string; better: "up" | "down"; ja: string };
export const DOMAIN_CLOSE_METRICS: Readonly<Record<string, DomainMetric>> = {
  返信: { metric: "situation:match", better: "up", ja: "状況の読みの一致" },
  AIX: { metric: "map:aix_turn:match_60d_device:value", better: "up", ja: "AIX の番の一致（端末・60日）" },
  統括: { metric: "core:conductor", better: "up", ja: "統括の判断の一致" },
  連鎖: { metric: "chain:brain_match_hit", better: "up", ja: "連鎖の型とブレインの当てはまり" },
  書き手: { metric: "writer_link:brief:next:in_draft", better: "up", ja: "指示書の次の一手が下書きに入った" },
  関係の地図: { metric: "karte:has_block", better: "up", ja: "カルテが出た割合" },
  費用: { metric: "cost:claude_month_forecast_usd", better: "down", ja: "Claude の月の見込み額" },
};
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
export type DomainCloseRow = { itemId: number; domain: string; metric: string; onDay: string; before: number[]; after: number[]; verdict: GapCloseVerdict };
/** on にした直しごとの判定（純関数）。series＝物差しの名前 → 日ごとの値 */
export function domainCloseOf(events: readonly OnEvent[], series: ReadonlyMap<string, ReadonlyArray<{ day: string; value: number }>>): DomainCloseRow[] {
  const out: DomainCloseRow[] = [];
  for (const e of events) {
    const domain = domainOfArea(e.area);
    if (!domain) continue;
    const m = DOMAIN_CLOSE_METRICS[domain];
    const s = [...(series.get(m.metric) ?? [])].sort((a, b) => a.day.localeCompare(b.day));
    const onDay = e.at.slice(0, 10);
    const before = s.filter((x) => x.day < onDay).slice(-7).map((x) => x.value), after = s.filter((x) => x.day > onDay).slice(0, 7).map((x) => x.value);
    // 費用は下がった方が良い＝符号を返して「上がった」で見る
    const sign = m.better === "down" ? -1 : 1;
    const verdict = gapCloseVerdictOf(before.map((v) => v * sign), after.map((v) => v * sign), { closeBy: "rate_up", risePoints: m.better === "down" ? 0.01 : 2 });
    out.push({ itemId: e.itemId, domain, metric: m.metric, onDay, before, after, verdict });
  }
  return out;
}
/** 直っていない物を穴の形に（gap-intake へ） */
export function domainCloseGaps(rows: readonly DomainCloseRow[], day: string): Gap[] {
  return rows.filter((r) => r.verdict === "not_fixed").map((r) => {
    const g = { source: "found_gap" as const, foundation: null, scene: null, station: null, cause: "unknown" as const, what: `直しの後も${DOMAIN_CLOSE_METRICS[r.domain].ja}が上がらない（#${r.itemId}）`, count: 1, convs: [], examIds: [], firstSeen: day, lastSeen: day, ledgerId: r.itemId };
    return { ...g, key: gapKeyOf(g) };
  });
}
export function domainCloseMorningLine(rows: readonly DomainCloseRow[]): string {
  const c = (v: GapCloseVerdict) => rows.filter((r) => r.verdict === v).length;
  return `- 分野ごとの閉じる（on にした直し ${rows.length}）: 閉じた ${c("closed")}・直っていない ${c("not_fixed")}・待つ ${c("wait")}`;
}
