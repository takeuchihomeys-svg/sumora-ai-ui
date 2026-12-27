// scripts/lib/route-full-turns.ts — 申込までの地図の監査の「番の数え方」の切り替え（旧＝guideTurnsOf の番／新＝全部の記録の番）の並べと見込みの始め直し
//   純関数＋小さな読み書き（exam-cache の1行ずつの記録だけ）・LLM 0・費用0・本文は扱わない（数と会話 id の頭8字だけ）
// 2026-12-25 作業員W2（台帳 #1682・統括役の決め1 12/25 2時「guideTurnsOf を fullTurnsOf に揃える（はい）」・KB b8746c44・0769f158）:
//   統括役「竹内さんの全部の番を数える物差しにします（12/24『4週間の縛りがボトルネック』・作戦の表が最優先）。
//   形: 記録だけのスイッチ（名前は任せます・既定 off）で、旧と新の2つの数を3日並べて出し、3日以内に on にします」
//   「地図の一致の数が変わるので、台帳の見込みの欄（forecast）は新しい数で始め直し、変わった日を1行残してください」
//   スイッチ ROUTE_PROGRESS_FULL_TURNS（app/lib/switch-stage.ts の名簿・記録だけ・12/28 から既定 all＝台帳 #1711・4晩並べた後）:
//     off＝監査の主の json・数は旧の番（今と同じ）。新の番も同じ晩に作り、2つの数を compare.jsonl に1行ずつ並べる（横の json に新の番の行）
//     on ＝主が新の番（route:next_match_60d・route:progress_60d と、同じ json を読む駅ごとの数が全部変わる＝数え方の版 v7）。旧の数も並べ続ける
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { stagedOn, STAGE_ALL } from "../../app/lib/switch-stage";
import { buildTree, routeTurnsOf, routeProgressTurnsOf, rootOf, ROUTE_GOOD, type RouteTurnRow } from "../../app/lib/metric-map";
import { examCacheRoot } from "./llm-cassette";

export const ROUTE_FULL_TURNS_SWITCH = "ROUTE_PROGRESS_FULL_TURNS";
/** 切り替えが今 on か（段の名簿・既定 all＝12/28 から・止める時は env の ROUTE_PROGRESS_FULL_TURNS=off／_STAGE=off。名簿の既定と同じ値にする） */
export function routeFullTurnsOn(env: Record<string, string | undefined> = process.env): boolean {
  return stagedOn("ROUTE_PROGRESS_FULL_TURNS", env, STAGE_ALL);
}
/** 台本の引数の上書き（--full-turns／--old-turns・比べの試し用）。無ければ null＝切り替えに従う */
export function turnsModeArg(argv: readonly string[]): "full" | "old" | null {
  if (argv.includes("--full-turns")) return "full";
  if (argv.includes("--old-turns")) return "old";
  return null;
}

type Row = RouteTurnRow & { outcome?: string | null; after?: string | null; detail?: string | null; joined?: string | null };
export type TurnsSummary = {
  /** 番の数・会話の数 */ turns: number; convs: number;
  /** 合う側（aix_match・promise_match・reply_match・reply_invite）の番の数（監査の「## B」の行と同じ） */ agree: number;
  /** route:next_match_60d の根の値と n（metric-map の routeTurnsOf＋buildTree＝毎晩の木と同じ数え方） */ nextMatch: number | null; nextN: number;
  /** route:progress_60d の根の値と n（routeProgressTurnsOf＋buildTree） */ progress: number | null; progressN: number;
  /** 新の番だけ: 番の始まりの形ごとの数と合う側（first・after_other・followup） */ byJoined?: Record<string, number>; agreeByJoined?: Record<string, number>;
};
export function turnsSummaryOf(rows: ReadonlyArray<Row>): TurnsSummary {
  const nextDef = rootOf("route:next_match_60d"), progDef = rootOf("route:progress_60d");
  const nx = nextDef ? buildTree(routeTurnsOf(rows), nextDef)[0] : undefined;
  const pg = progDef ? buildTree(routeProgressTurnsOf(rows), progDef)[0] : undefined;
  const out: TurnsSummary = {
    turns: rows.length, convs: new Set(rows.map((r) => r.conv)).size, agree: rows.filter((r) => ROUTE_GOOD.has(r.agree)).length,
    nextMatch: nx?.value ?? null, nextN: nx?.n ?? 0, progress: pg?.value ?? null, progressN: pg?.n ?? 0,
  };
  if (rows.some((r) => r.joined)) {
    const by: Record<string, number> = {}, ag: Record<string, number> = {};
    for (const r of rows) { const j = String(r.joined ?? "?"); by[j] = (by[j] ?? 0) + 1; if (ROUTE_GOOD.has(r.agree)) ag[j] = (ag[j] ?? 0) + 1; }
    out.byJoined = by; out.agreeByJoined = ag;
  }
  return out;
}

/** 1回の監査の並べ（compare.jsonl の1行） */
export type CompareLine = { at: string; night: string; label: string; mode: "old" | "full"; convs: number; measured: number; old: TurnsSummary; full: TurnsSummary };
/** 晩の鍵（JST の日付を12時で切った日・exam-night-jobs.nightKeyOf と同じ＝22時と翌2時は同じ晩） */
export const nightOfMs = (ms: number) => new Date(ms + 9 * 3_600_000 - 12 * 3_600_000).toISOString().slice(0, 10);
/** 回の札（窓と数え方の引数）。同じ札どうしで晩を並べる（毎晩の3つの回: 試験の係の晩の仕事 since=2026-09-01・地図の木 days=60・朝の自己改善 days=21） */
export function runLabelOf(o: { days: number; since?: string | null; maxConv: number; firstMove?: boolean; allWriters?: boolean; deviceOnly?: boolean; handInvite?: boolean }): string {
  return [o.since ? `since=${o.since}` : `days=${o.days}`, `max=${o.maxConv}`, o.firstMove ? "first-move" : "", o.allWriters ? "all-writers" : "", o.deviceOnly ? "device-only" : "", o.handInvite === false ? "no-hand-invite" : ""].filter(Boolean).join("・");
}
export const compareFile = (root = examCacheRoot()) => join(root, "route-progress-full-turns", "compare.jsonl");
export function appendCompare(line: CompareLine, file = compareFile()): void {
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, `${JSON.stringify(line)}\n`);
}
export function readCompare(file = compareFile(), maxLines = 500): CompareLine[] {
  if (!existsSync(file)) return [];
  const out: CompareLine[] = [];
  for (const l of readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean).slice(-maxLines)) {
    try { const x = JSON.parse(l) as CompareLine; if (x && x.old && x.full && x.label && x.night) out.push(x); } catch { /* 壊れた行は飛ばす */ }
  }
  return out;
}
/** 札ごとの晩の並び（同じ晩は最後の回だけ・新しい晩が後） */
export function compareNightsOf(lines: ReadonlyArray<CompareLine>): Map<string, CompareLine[]> {
  const by = new Map<string, Map<string, CompareLine>>();
  for (const l of lines) { const m = by.get(l.label) ?? new Map<string, CompareLine>(); m.set(l.night, l); by.set(l.label, m); }
  return new Map([...by].map(([k, m]) => [k, [...m.values()].sort((a, b) => a.night.localeCompare(b.night))]));
}
const p1 = (x: number | null) => (x == null ? "—" : `${x}%`);
/** 1晩の並べの1行（数だけ） */
export function compareLineText(l: CompareLine): string {
  const j = l.full.byJoined ?? {};
  return `${l.night.slice(5)} ${l.label}: 旧 ${l.old.turns}番 候補の一致 ${p1(l.old.nextMatch)}（n ${l.old.nextN}）・進み ${p1(l.old.progress)}（n ${l.old.progressN}）`
    + `／新 ${l.full.turns}番 候補の一致 ${p1(l.full.nextMatch)}（n ${l.full.nextN}）・進み ${p1(l.full.progress)}（n ${l.full.progressN}）`
    + `（新の番の始まり: 束の直後 ${j.first ?? 0}・従業員の後に続けた ${j.after_other ?? 0}・追客 ${j.followup ?? 0}${l.mode === "full" ? "・主は新" : "・主は旧"}）`;
}
/** 並べの要約（流れの点検の行と朝の1行が読む）。札は毎晩の地図の木の回（days=60）を先に、無ければ一番多く並んだ札 */
export type CompareFact = { label: string; nights: number; first: string; last: CompareLine } | null;
export function compareFactOf(lines: ReadonlyArray<CompareLine>, prefer = "days=60"): CompareFact {
  const by = compareNightsOf(lines);
  if (!by.size) return null;
  const key = [...by.keys()].find((k) => k.startsWith(`${prefer}・`) || k === prefer) ?? [...by.entries()].sort((a, b) => b[1].length - a[1].length)[0][0];
  const ls = by.get(key)!;
  return { label: key, nights: ls.length, first: ls[0].night, last: ls[ls.length - 1] };
}

// ── 台帳の見込みの欄の始め直し（統括役「新しい数で始め直し、変わった日を1行残す」）────────────────────
export type ForecastRow = { id: number; stage?: string | null; forecast_metric: string | null; forecast_leaf: string | null; forecast_before: number | string | null; forecast_before_n: number | null; forecast_low: number | string | null; forecast_high: number | string | null; forecast_basis: string | null };
/** 始め直す根（数え方が変わる2つ）。葉の見込み（route:progress_60d/station=…）は今は数が入っていない＝根だけ */
export const REBASE_METRICS = ["route:next_match_60d", "route:progress_60d"] as const;
export const REBASE_MARK = "数え方 v7（全部の記録の番）で始め直し";
const num = (x: number | string | null | undefined): number | null => { if (x == null || x === "") return null; const n = Number(x); return Number.isFinite(n) ? n : null; };
/**
 * 見込みの始め直し（純）: 旧の数え方の見込み（before・low・high）を新しい数に移す（before からの差＝見込んだ上げ幅はそのまま）。
 * basis の頭に変わった日の1行。始め直し済み（REBASE_MARK がある）・before が無い・根でない行は null
 */
export function rebaseForecastOf(it: ForecastRow, next: { value: number; n: number }, day: string): { forecast_before: number; forecast_before_n: number; forecast_low: number | null; forecast_high: number | null; forecast_verdict: "pending"; forecast_basis: string; line: string } | null {
  const metric = it.forecast_metric ?? "";
  if (!(REBASE_METRICS as readonly string[]).includes(metric)) return null;
  if (it.forecast_leaf && it.forecast_leaf !== metric) return null;
  if ((it.forecast_basis ?? "").includes(REBASE_MARK)) return null;
  const b = num(it.forecast_before);
  if (b == null) return null;
  const lo = num(it.forecast_low), hi = num(it.forecast_high);
  const shift = (x: number | null) => (x == null ? null : Math.round((next.value + (x - b)) * 10) / 10);
  const line = `【${day} ${REBASE_MARK}・ROUTE_PROGRESS_FULL_TURNS を on にした日】旧 ${b}%（${it.forecast_before_n ?? "?"}番）→ 新 ${next.value}%（${next.n}番）・見込みの幅は旧の差のまま移した（下 ${lo ?? "—"}→${shift(lo) ?? "—"}・上 ${hi ?? "—"}→${shift(hi) ?? "—"}）`;
  return { forecast_before: next.value, forecast_before_n: next.n, forecast_low: shift(lo), forecast_high: shift(hi), forecast_verdict: "pending", forecast_basis: `${line}\n${it.forecast_basis ?? ""}`.trim(), line };
}
