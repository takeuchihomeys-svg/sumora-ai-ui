// scripts/lib/brain-loss-block.ts — 毎朝の self-improve の1ブロック「ブレインの読み・手が文で消える型の上位5」（読むだけ・数えはしない）
//
// 2026-12-10 作業員D（統括役の最優先・竹内さん 12/10 17:13 KB 5c6adef9／17:20 KB 9ae2c7ec／17:35「過去３０位置よりもさかのぼって質上げていく・この仕組みもちゃんと整える」）。
//   読む物（quality_daily・夜の数えが書いた物・F と形を決めた 12/10）:
//     D: brain_dir_loss:by:<型の鍵>（直近30日・生成の前の方向の型）・brain_dir_loss:cursor（遡りの印 detail.totals＝全期間）
//     F: root_layer:<層>:<型の鍵>（直して送った番の差の根本の層・read／material／override／gen／final／wording）・root_layer:<層>（層の合計）
//   出す: 層の合計（前日比）・上位5の型（直近30日・全期間・前日比・実例・台帳の状態）・遡りの進み・台帳に無い鍵＝台帳の行の案。
//   直った型（台帳「材料に下げる: <鍵>」の段が on／done）は［直った］の数だけ出して上位から外す。
import { keyOfLedgerTitle, stateOfStage, LEDGER_TITLE_HEAD } from "./brain-direction-weakeners";

export type QdRow = { day: string; metric: string; scope: string; value: number | null; n: number | null; detail: Record<string, unknown> | null };
export type LossEntry = { src: "D" | "F"; layer: string; key: string; recent: number; prev: number | null; total: number | null; examples: string };

/** 台帳 id の形（D の W 行・F の B/P/X/F/D 行）と、材料・言い回しの鍵。これ以外は「台帳に無い上書き」 */
export const KNOWN_KEY_RE = /^(?:W\d{2}|[BPXFD]\d{2})(?::|$)|^(?:material|wording|brain|none)(?::|$)/;

/** 夜の行 → 型ごとの項目（純関数） */
export function lossEntries(rows: ReadonlyArray<QdRow>): { day: string | null; prevDay: string | null; entries: LossEntry[]; layers: Array<{ layer: string; value: number; prev: number | null }>; cursor: Record<string, unknown> | null } {
  const isType = (m: string) => /^brain_dir_loss:by:/.test(m) || /^root_layer:[a-z]+:.+/.test(m);
  const days = [...new Set(rows.filter((r) => isType(r.metric) || /^root_layer:[a-z]+$/.test(r.metric)).map((r) => r.day))].sort().reverse();
  const day = days[0] ?? null, prevDay = days[1] ?? null;
  const at = (d: string | null) => rows.filter((r) => r.day === d && r.scope === "all");
  const cur = rows.filter((r) => r.metric === "brain_dir_loss:cursor" && r.scope === "all").sort((a, b) => b.day.localeCompare(a.day))[0];
  const cursor = (cur?.detail ?? null) as Record<string, unknown> | null;
  const totals = ((cursor?.totals ?? {}) as Record<string, number>);
  const parse = (r: QdRow): { src: "D" | "F"; layer: string; key: string } => {
    if (r.metric.startsWith("brain_dir_loss:by:")) return { src: "D", layer: "override", key: r.metric.slice("brain_dir_loss:by:".length) };
    const m = /^root_layer:([a-z]+):(.+)$/.exec(r.metric)!;
    return { src: "F", layer: m[1], key: m[2] };
  };
  const prevMap = new Map(at(prevDay).filter((r) => isType(r.metric)).map((r) => [r.metric, r.value ?? 0]));
  const entries = at(day).filter((r) => isType(r.metric)).map((r) => {
    const p = parse(r);
    return { ...p, recent: r.value ?? 0, prev: prevDay ? (prevMap.get(r.metric) ?? 0) : null, total: p.src === "D" ? (totals[p.key] ?? null) : (typeof r.detail?.total === "number" ? (r.detail.total as number) : null), examples: String(r.detail?.examples ?? "") };
  }).sort((a, b) => b.recent - a.recent);
  const layers = at(day).filter((r) => /^root_layer:[a-z]+$/.test(r.metric)).map((r) => ({ layer: r.metric.split(":")[1], value: r.value ?? 0, prev: prevDay ? (rows.find((x) => x.day === prevDay && x.metric === r.metric && x.scope === "all")?.value ?? 0) : null }));
  return { day, prevDay, entries, layers, cursor };
}

const diff = (a: number, b: number | null) => (b == null ? "" : `（前日比 ${a - b >= 0 ? "+" : ""}${a - b}）`);

/** 朝の1枚の行（純関数）: ledStage＝台帳「材料に下げる: <鍵>」の段 */
export function brainLossLines(rows: ReadonlyArray<QdRow>, ledStage: ReadonlyMap<string, string>, top = 5): string[] {
  const { day, entries, layers, cursor } = lossEntries(rows);
  if (!day) return ["- ブレインの手が文で消える型（D audit-brain-direction-loss・F root-cause-diff）: まだ夜の数えが無い"];
  const out: string[] = [];
  const fixedKeys = entries.filter((e) => stateOfStage(ledStage.get(e.key)) === "段上げ済み");
  const live = entries.filter((e) => !fixedKeys.includes(e) && !/^(?:brain|none)(?::|$)/.test(e.key));
  out.push(`- ブレインの手が文で消える型（${day}・直近30日・D brain_dir_loss＋F root_layer）${layers.length ? `: 層 ${layers.map((l) => `${l.layer} ${l.value}${diff(l.value, l.prev)}`).join("・")}` : ""}`);
  for (const e of live.slice(0, top)) {
    out.push(`  - ${e.src}:${e.layer} ${e.key}  直近30日 ${e.recent}${diff(e.recent, e.prev)}・全期間 ${e.total ?? "—"}・${stateOfStage(ledStage.get(e.key))}・例 ${e.examples || "—"}`);
  }
  if (fixedKeys.length) out.push(`  - ［直った］${fixedKeys.length}型（上位から外した）: ${fixedKeys.slice(0, 6).map((e) => `${e.key} ${e.recent}`).join("・")}`);
  if (cursor) out.push(`  - 遡り: ${String(cursor.oldest ?? "").slice(0, 10)}〜${String(cursor.newest ?? "").slice(0, 10)}・${cursor.windows ?? 0}晩・${cursor.done ? "済み（これより前に記録なし）" : "続く（毎晩30日ずつ）"}`);
  const unknown = live.filter((e) => !KNOWN_KEY_RE.test(e.key));
  if (unknown.length) out.push(`  - 台帳に無い上書き（台帳の行の案・足さないと次から見なくなる）: ${unknown.slice(0, 6).map((e) => `${e.key}（${e.src}・${e.recent}件・例 ${e.examples.split("・")[0] || "—"}）`).join("・")}`);
  return out;
}

/** self-improve から呼ぶ（軽い読み: quality_daily の直近の行と台帳の題だけ） */
export async function brainLossBlock(sb: { from: (t: string) => any }): Promise<string[]> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const since = new Date(Date.now() - 6 * 86400_000).toISOString().slice(0, 10);
  const [a, b, c, l] = await Promise.all([
    sb.from("quality_daily").select("day,metric,scope,value,n,detail").like("metric", "brain_dir_loss:by:%").gte("day", since).limit(400),
    sb.from("quality_daily").select("day,metric,scope,value,n,detail").like("metric", "root_layer:%").gte("day", since).limit(600),
    sb.from("quality_daily").select("day,metric,scope,value,n,detail").eq("metric", "brain_dir_loss:cursor").order("day", { ascending: false }).limit(1),
    sb.from("work_items").select("title,stage").like("title", `${LEDGER_TITLE_HEAD}%`).limit(500),
  ]);
  const rows = [...(a.data ?? []), ...(b.data ?? []), ...(c.data ?? [])] as QdRow[];
  const led = new Map<string, string>();
  for (const r of (l.data ?? []) as Array<{ title: string; stage: string }>) { const k = keyOfLedgerTitle(r.title); if (k) led.set(k, r.stage); }
  return brainLossLines(rows, led);
}
