// scripts/lib/brain-loss-block.ts — 毎朝の self-improve の1ブロック「ブレインの読み・手が文で消える型の上位5」（読むだけ・数えはしない）
//
// 2026-12-10 作業員D（統括役の最優先・竹内さん 12/10 17:13 KB 5c6adef9／17:20 KB 9ae2c7ec／17:35「過去３０位置よりもさかのぼって質上げていく・この仕組みもちゃんと整える」）。
//   読む物（quality_daily・夜の数えが書いた物・F と形を決めた 12/10）:
//     D: brain_dir_loss:by:<型の鍵>（直近30日・生成の前の方向の型）・brain_dir_loss:cursor（遡りの印 detail.totals＝全期間）
//     F: root_layer:<層>:<型の鍵>（直して送った番の差の根本の層・read／material／override／gen／final／wording・detail.total＝全期間）
//        root_layer:<層>（層の合計）・root_layer_fixed:<層>:<鍵>（直った型＝直近7日0件・それより前に3件以上）
//        root_layer:progress（F の遡りの印・value＝何日前まで読んだか・detail {oldest, done}）
//        brain_staff_match:<往復の型 ruleId|none|all>（ブレインの方向の手と送った文の手の一致率・n＝番の数）
//   day は D も F も晩の鍵（JST の日付を12時で切る・nightKeyOf）。ただし D と F は別々に最新の晩を取る（片方が遅れても他方を消さない）。
//   出す: 層の合計（前日比）・上位5の型（直近30日・全期間・前日比・実例・台帳の状態）・直った型・遡りの進み・台帳に無い鍵＝台帳の行の案・ブレインと送った文の一致率。
//   直った型（台帳「材料に下げる: <鍵>」の段が on／done・F の root_layer_fixed）は［直った］の数だけ出して上位から外す。
import { keyOfLedgerTitle, stateOfStage, LEDGER_TITLE_HEAD } from "./brain-direction-weakeners";

export type QdRow = { day: string; metric: string; scope: string; value: number | null; n: number | null; detail: Record<string, unknown> | null };
export type LossEntry = { src: "D" | "F"; layer: string; key: string; recent: number; prev: number | null; total: number | null; examples: string };

/** 台帳 id の形（D の W 行・F の B/P/X/F/D 行）と、材料・言い回しの鍵。これ以外は「台帳に無い上書き」 */
export const KNOWN_KEY_RE = /^(?:W\d{2}|[BPXFD]\d{2})(?::|$)|^(?:material|wording|brain|none)(?::|$)/;

const D_TYPE_RE = /^brain_dir_loss:by:(.+)$/;
const F_TYPE_RE = /^root_layer:([a-z]+):(.+)$/;
const F_LAYER_RE = /^root_layer:([a-z]+)$/;
const F_FIXED_RE = /^root_layer_fixed:([a-z]+):(.+)$/;
const isFLayer = (m: string) => { const x = F_LAYER_RE.exec(m); return !!x && x[1] !== "progress"; };

/** 最新の晩と前の晩（その元の行だけで決める） */
function twoDays(rows: ReadonlyArray<QdRow>): [string | null, string | null] {
  const ds = [...new Set(rows.map((r) => r.day))].sort().reverse();
  return [ds[0] ?? null, ds[1] ?? null];
}

/** 夜の行 → 型ごとの項目（純関数） */
export function lossEntries(rows: ReadonlyArray<QdRow>): {
  day: string | null; dayD: string | null; dayF: string | null;
  entries: LossEntry[]; layers: Array<{ layer: string; value: number; prev: number | null }>;
  cursor: Record<string, unknown> | null; fFixed: Array<{ layer: string; key: string }>; fProgress: QdRow | null;
} {
  const all = rows.filter((r) => r.scope === "all");
  const dRows = all.filter((r) => D_TYPE_RE.test(r.metric));
  const fRows = all.filter((r) => F_TYPE_RE.test(r.metric) || isFLayer(r.metric));
  const [dayD, prevD] = twoDays(dRows);
  const [dayF, prevF] = twoDays(fRows);
  const day = [dayD, dayF].filter((x): x is string => !!x).sort().reverse()[0] ?? null;
  const cur = all.filter((r) => r.metric === "brain_dir_loss:cursor").sort((a, b) => b.day.localeCompare(a.day))[0];
  const cursor = (cur?.detail ?? null) as Record<string, unknown> | null;
  const totals = ((cursor?.totals ?? {}) as Record<string, number>);
  const valOf = (src: ReadonlyArray<QdRow>, d: string | null, m: string) => (d ? (src.find((x) => x.day === d && x.metric === m)?.value ?? 0) : null);

  const dEntries: LossEntry[] = dRows.filter((r) => r.day === dayD).map((r) => {
    const key = D_TYPE_RE.exec(r.metric)![1];
    return { src: "D", layer: "override", key, recent: r.value ?? 0, prev: valOf(dRows, prevD, r.metric), total: totals[key] ?? (typeof r.detail?.total === "number" ? (r.detail.total as number) : null), examples: String(r.detail?.examples ?? "") };
  });
  const fEntries: LossEntry[] = fRows.filter((r) => r.day === dayF && F_TYPE_RE.test(r.metric)).map((r) => {
    const m = F_TYPE_RE.exec(r.metric)!;
    return { src: "F", layer: m[1], key: m[2], recent: r.value ?? 0, prev: valOf(fRows, prevF, r.metric), total: typeof r.detail?.total === "number" ? (r.detail.total as number) : null, examples: String(r.detail?.examples ?? "") };
  });
  const entries = [...dEntries, ...fEntries].sort((a, b) => b.recent - a.recent);
  const layers = fRows.filter((r) => r.day === dayF && isFLayer(r.metric)).map((r) => ({ layer: r.metric.split(":")[1], value: r.value ?? 0, prev: valOf(fRows, prevF, r.metric) }));
  const fFixed = all.filter((r) => (dayF ? r.day === dayF : true) && F_FIXED_RE.test(r.metric)).map((r) => { const m = F_FIXED_RE.exec(r.metric)!; return { layer: m[1], key: m[2] }; });
  const fProgress = all.filter((r) => r.metric === "root_layer:progress").sort((a, b) => b.day.localeCompare(a.day))[0] ?? null;
  return { day, dayD, dayF, entries, layers, cursor, fFixed, fProgress };
}

const diff = (a: number, b: number | null) => (b == null ? "" : `（前日比 ${a - b >= 0 ? "+" : ""}${a - b}）`);
const pct = (v: number) => `${Math.round(v <= 1 ? v * 100 : v)}%`;

/** ブレインの方向の手と送った文の手の一致率（F の brain_staff_match:*）: all と前日比・低い型3つ（純関数） */
export function staffMatchLine(rows: ReadonlyArray<QdRow>): string | null {
  const sm = rows.filter((r) => r.scope === "all" && r.metric.startsWith("brain_staff_match:"));
  const [d, p] = twoDays(sm);
  if (!d) return null;
  const allNow = sm.find((r) => r.day === d && r.metric === "brain_staff_match:all");
  const allPrev = p ? sm.find((r) => r.day === p && r.metric === "brain_staff_match:all") : undefined;
  const head = allNow?.value != null
    ? `${pct(allNow.value)}（${allNow.n ?? "—"}番）${allPrev?.value != null ? `（前日比 ${Math.round((allNow.value - allPrev.value) * (allNow.value <= 1 ? 100 : 1)) >= 0 ? "+" : ""}${Math.round((allNow.value - allPrev.value) * (allNow.value <= 1 ? 100 : 1))}pt）` : ""}`
    : "—";
  const low = sm.filter((r) => r.day === d && r.metric !== "brain_staff_match:all" && r.value != null && (r.n ?? 0) >= 3)
    .sort((a, b) => (a.value! - b.value!)).slice(0, 3)
    .map((r) => `${r.metric.slice("brain_staff_match:".length)} ${pct(r.value!)}（${r.n}番）`);
  return `  - ブレインの手と送った文の一致率（F brain_staff_match・${d}）: ${head}${low.length ? `・低い型 ${low.join("・")}` : ""}`;
}

/** 朝の1枚の行（純関数）: ledStage＝台帳「材料に下げる: <鍵>」の段 */
export function brainLossLines(rows: ReadonlyArray<QdRow>, ledStage: ReadonlyMap<string, string>, top = 5): string[] {
  const { day, dayD, dayF, entries, layers, cursor, fFixed, fProgress } = lossEntries(rows);
  const sm = staffMatchLine(rows);
  if (!day) return ["- ブレインの手が文で消える型（D audit-brain-direction-loss・F root-cause-diff）: まだ夜の数えが無い", ...(sm ? [sm] : [])];
  const out: string[] = [];
  const fFixedSet = new Set(fFixed.map((x) => `${x.layer}:${x.key}`));
  const isFixed = (e: LossEntry) => stateOfStage(ledStage.get(e.key)) === "段上げ済み" || (e.src === "F" && fFixedSet.has(`${e.layer}:${e.key}`));
  const fixedKeys = entries.filter(isFixed);
  const live = entries.filter((e) => !isFixed(e) && !/^(?:brain|none)(?::|$)/.test(e.key));
  const days = dayD === dayF || !dayD || !dayF ? (dayD ?? dayF) : `D ${dayD}・F ${dayF}`;
  out.push(`- ブレインの手が文で消える型（${days}・直近30日・D brain_dir_loss＋F root_layer）${layers.length ? `: 層 ${layers.map((l) => `${l.layer} ${l.value}${diff(l.value, l.prev)}`).join("・")}` : ""}`);
  if (!dayD) out.push("  - D の数え（生成の前の方向の型）がまだ無い");
  if (!dayF) out.push("  - F の数え（差の根本の層）がまだ無い");
  for (const e of live.slice(0, top)) {
    out.push(`  - ${e.src}:${e.layer} ${e.key}  直近30日 ${e.recent}${diff(e.recent, e.prev)}・全期間 ${e.total ?? "—"}・${stateOfStage(ledStage.get(e.key))}・例 ${e.examples || "—"}`);
  }
  const fixedOnlyF = fFixed.filter((x) => !fixedKeys.some((e) => e.src === "F" && e.layer === x.layer && e.key === x.key));
  const fixedN = fixedKeys.length + fixedOnlyF.length;
  if (fixedN) out.push(`  - ［直った］${fixedN}型（上位から外した）: ${[...fixedKeys.map((e) => `${e.key} ${e.recent}`), ...fixedOnlyF.map((x) => `${x.layer}:${x.key}`)].slice(0, 6).join("・")}`);
  const back: string[] = [];
  if (cursor) back.push(`D ${String(cursor.oldest ?? "").slice(0, 10)}〜${String(cursor.newest ?? "").slice(0, 10)}・${cursor.windows ?? 0}晩・${cursor.done ? "済み（これより前に記録なし）" : "続く（毎晩30日ずつ）"}`);
  if (fProgress) { const fd = fProgress.detail ?? {}; back.push(`F ${fProgress.value ?? "—"}日前まで（${String(fd.oldest ?? "").slice(0, 10) || "—"}）・${fd.done ? "済み" : "続く"}`); }
  if (back.length) out.push(`  - 遡り: ${back.join("／")}`);
  const unknown = live.filter((e) => !KNOWN_KEY_RE.test(e.key));
  if (unknown.length) out.push(`  - 台帳に無い上書き（台帳の行の案・足さないと次から見なくなる）: ${unknown.slice(0, 6).map((e) => `${e.key}（${e.src}・${e.recent}件・例 ${e.examples.split("・")[0] || "—"}）`).join("・")}`);
  if (sm) out.push(sm);
  return out;
}

/** self-improve から呼ぶ（軽い読み: quality_daily の直近の行と台帳の題だけ） */
export async function brainLossBlock(sb: { from: (t: string) => any }): Promise<string[]> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const since = new Date(Date.now() - 6 * 86400_000).toISOString().slice(0, 10);
  const q = () => sb.from("quality_daily").select("day,metric,scope,value,n,detail");
  const [a, b, c, f, s, l] = await Promise.all([
    q().like("metric", "brain_dir_loss:by:%").gte("day", since).limit(400),
    q().like("metric", "root_layer:%").gte("day", since).limit(800),
    q().eq("metric", "brain_dir_loss:cursor").order("day", { ascending: false }).limit(1),
    q().like("metric", "root_layer\\_fixed:%").gte("day", since).limit(300),
    q().like("metric", "brain\\_staff\\_match:%").gte("day", since).limit(200),
    sb.from("work_items").select("title,stage").like("title", `${LEDGER_TITLE_HEAD}%`).limit(500),
  ]);
  const rows = [a, b, c, f, s].flatMap((x) => (x.data ?? []) as QdRow[]);
  const led = new Map<string, string>();
  for (const r of (l.data ?? []) as Array<{ title: string; stage: string }>) { const k = keyOfLedgerTitle(r.title); if (k) led.set(k, r.stage); }
  return brainLossLines(rows, led);
}
