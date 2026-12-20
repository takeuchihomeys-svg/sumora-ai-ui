// app/lib/route-weak-loop.ts — 申込までの地図の「一番弱い駅」を、直しの輪（候補→試験→on）のどこで止まっているかまで1行に（純関数・LLM なし・記録だけ）
// 2026-12-16 作業員W4（台帳 #687・竹内さん 11/25「ちゃんと仕組み」・統括役の頼み）:
//   駅ごとの数（quality_daily route:weak_station:<順位>）は晩の費用0の仕事（exam-night-jobs ①②）が書き、朝の self-improve が上位3つを出していた。
//   欠けていた所は3つ: ①数が古くても今日の数のように出ていた（12/13〜 晩の仕事が落ちて 12/12 の数のまま）
//   ②同じ駅が何日も1位のまま弱さが動かない（直しが回っていない）ことが見えない ③その駅の台帳の行がどの段（todo／作った off／on）かが分からず、次の一手が決まらない。
//   → 朝の1行に「何日前の数・何日同じ1位か・台帳の段の数・次の一手」を足す。スイッチ ROUTE_WEAK_LOOP_MORNING（既定 off・=on で朝の1行）
import { ROUTE_NODES, ROUTE_BRANCHES } from "./apply-route-map";
import { stagedOn, STAGE_OFF } from "./switch-stage";

export type WeakRow = { day: string; station: string; weak: number | null; n: number | null };
export type LoopItem = { id: number; stage: string; title: string };
export type WeakLoop = {
  station: string; label: string; day: string; ageDays: number; stale: boolean;
  sameDays: number; weakDelta: number | null; stuck: boolean;
  counts: { todo: number; building: number; built_off: number; on: number };
  next: { kind: "fix_counts" | "exam" | "wait_build" | "make_candidate" | "add_ledger"; ids: number[]; text: string };
};

export function routeWeakLoopMorningOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return stagedOn("ROUTE_WEAK_LOOP_MORNING", env, STAGE_OFF); // 2026-12-16 作業員W4（stage-coverage・統括役の頼み）: env だけでなく段階の読み口で
}

/** 駅の鍵（node の id か「分:<分かれ道>」）→ 日本語の名前（無ければ鍵のまま） */
export function stationLabelOf(key: string): string {
  if (key.startsWith("分:")) { const b = (ROUTE_BRANCHES as Record<string, { name?: string }>)[key.slice(2)]; return b?.name ?? key; }
  return (ROUTE_NODES as Record<string, { name?: string }>)[key]?.name ?? key;
}

/** quality_daily の source（「…・<駅>」）から駅の鍵 */
export function stationOfSource(source: string | null | undefined): string {
  return String(source ?? "").split("・").pop() ?? "";
}

/** 台帳の行がこの駅の物か（題に駅の鍵か日本語の名前がある） */
export function itemIsForStation(title: string, station: string, label: string): boolean {
  const key = station.replace(/^分:/, "");
  return title.includes(key) || (label !== station && title.includes(label));
}

const dayMs = (d: string) => Date.parse(`${d}T00:00:00+09:00`);

/**
 * rows: route:weak_station:1 の日ごとの行（新しい順でも古い順でもよい）。items: 終わっていない台帳の行（題で駅に絞る前）。today: JST の YYYY-MM-DD
 *   stale＝数が2日以上前（晩の仕事は毎晩書く）・stuck＝同じ駅が7日以上1位で弱さの動きが 0.05 未満
 */
export function routeWeakLoop(rows: ReadonlyArray<WeakRow>, items: ReadonlyArray<LoopItem>, today: string): WeakLoop | null {
  const byDay = [...rows].filter((r) => r.station).sort((a, b) => b.day.localeCompare(a.day));
  const top = byDay[0];
  if (!top) return null;
  const label = stationLabelOf(top.station);
  const ageDays = Math.max(0, Math.round((dayMs(today) - dayMs(top.day)) / 86_400_000));
  let sameDays = 0; let oldest = top;
  for (const r of byDay) { if (r.station !== top.station) break; sameDays++; oldest = r; }
  const weakDelta = top.weak != null && oldest.weak != null ? Math.round((top.weak - oldest.weak) * 1000) / 1000 : null;
  const stuck = sameDays >= 7 && weakDelta != null && Math.abs(weakDelta) < 0.05;
  const mine = items.filter((x) => itemIsForStation(x.title, top.station, label));
  const counts = { todo: 0, building: 0, built_off: 0, on: 0 };
  for (const x of mine) if (x.stage in counts) counts[x.stage as keyof typeof counts]++;
  const idsOf = (st: string) => mine.filter((x) => x.stage === st).map((x) => x.id).sort((a, b) => b - a).slice(0, 3);
  const stale = ageDays >= 2;
  const next: WeakLoop["next"] = stale
    ? { kind: "fix_counts", ids: [], text: `数が${ageDays}日前のまま＝先に晩の費用0の仕事（駅ごとの元の数・物差し）を直す` }
    : counts.built_off ? { kind: "exam", ids: idsOf("built_off"), text: `作った off を試験に積む（${idsOf("built_off").map((i) => `#${i}`).join("・")}）` }
    : counts.building ? { kind: "wait_build", ids: idsOf("building"), text: `作り中を待つ（${idsOf("building").map((i) => `#${i}`).join("・")}）` }
    : counts.todo ? { kind: "make_candidate", ids: idsOf("todo"), text: `直しの候補を作る（${idsOf("todo").map((i) => `#${i}`).join("・")}・細分化は audit-route-station-daily の候補の升）` }
    : { kind: "add_ledger", ids: [], text: "台帳にこの駅の行が無い＝足す" };
  return { station: top.station, label, day: top.day, ageDays, stale, sameDays, weakDelta, stuck, counts, next };
}

/** 朝の1行 */
export function routeWeakLoopLine(w: WeakLoop | null): string | null {
  if (!w) return null;
  const age = w.ageDays === 0 ? "今日の数" : `${w.day} の数（${w.ageDays}日前${w.stale ? "・⚠ 晩の仕事が回っていない" : ""}）`;
  const same = `${w.sameDays}日続けて1位${w.weakDelta != null ? `・弱さの動き ${w.weakDelta >= 0 ? "+" : ""}${w.weakDelta}` : ""}${w.stuck ? "・⚠ 直しが回っていない" : ""}`;
  const c = w.counts;
  return `- 弱い駅の輪（#687）: ${w.label}［${age}・${same}］台帳 todo ${c.todo}・作り中 ${c.building}・作った off ${c.built_off}・on ${c.on} → 次: ${w.next.text}`;
}
