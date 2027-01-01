// scripts/lib/foundation-gap-rows.ts — 土台の穴の型（app/lib/foundation-gap）を #1879 の輪と同じ道で台帳の行にし、本番の数で閉じる（純関数・LLM なし・台帳 #2221・#1879）
//
// 2027-01-01 作業員W1（竹内さん 01/01「足りていない土台みつかればいれるようにする」・KB 99b8b6b5・統括役 01/01 問3＝ア「#1879 の晩の仕事 reach-gap-ledger に
//   土台の穴の計画を足す・作り方と閉じ方は同じ・同じ型は1行に束ねる・入れ物を先に広げる・既定の動きを変える所はスイッチ」）:
//   入れ物を広げた所: #1879 の計画（reach-gap-rows）は段（届かない・数えられない・使われない・遠のいた）×部品の名簿で、型（鍵）が入らない。
//     ここは鍵ごとに1行（forecast_leaf＝鍵・題「土台の穴: <型>」）の別の計画にして、#1879 と同じ晩の仕事・同じ点検が読む（reach-gap-run・check-improve-flow）。
//   決まり（#1879 と同じ）:
//     同じ型が2晩続いた（両方の晩で番が 1 以上）→ 開いた行が無ければ作る（持ち主＝層の持ち主・【線】つき）／開いた行の最後の数と違えば、番の数と会話 id8 を1行足す
//     2晩続けて 0 → 本番の数つきで閉じる（作業員が直したと言うだけでは閉じない）
//     1晩だけ出た型は揺れとして待つ。晩が2つ無い時は何もしない（waiting）
//   止まった行: 開いたまま todo／blocked で作ってから STALE_DAYS 日を越えた行（流れの点検の赤）。動いている行: building／testing
//   スイッチ REACH_GAP_FOUNDATION（既定 on・統括役 01/01 答え 5＝ア「竹内さんの決め 99b8b6b5 に合い、2晩の決まりと自分で閉じる決まりがある」）:
//     on の間は晩の仕事が計画して書き、点検が赤にする。止める時は REACH_GAP_FOUNDATION=off（#1879 の今の動きと1文字も変わらない形に戻る）
import { FOUNDATION_GAP_METRIC, FOUNDATION_GAP_SUMMARY_METRIC, type FoundationGapType } from "../../app/lib/foundation-gap";
import { MISS_LAYER_OWNER } from "../../app/lib/miss-layer";

export const FOUNDATION_LEDGER_PREFIX = "土台の穴: ";
export const FOUNDATION_AUTO_HEAD = "土台の穴の輪";
export const FOUNDATION_PERSIST_NIGHTS = 2;
export const FOUNDATION_STALE_DAYS = 7;
export const reachGapFoundationOn = (env: Record<string, string | undefined> = process.env): boolean => String(env.REACH_GAP_FOUNDATION ?? "").trim().toLowerCase() !== "off";

export type GapQualityRow = { day: string; metric: string; value?: unknown; detail?: unknown };
/** sources＝その晩に数えた出す所（行が無い出す所は「測っていない」＝その出す所の型を 0 と読まない・閉じない） */
export type GapNight = { day: string; types: FoundationGapType[]; sources?: FoundationGapType["source"][] };
export type GapLedgerRow = { id: number; title: string | null; stage: string; next_step?: string | null; forecast_leaf?: string | null; requested_at?: string | null; owner?: string | null };

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const METRICS = new Set(Object.values(FOUNDATION_GAP_METRIC));
/** quality_daily の foundation_gap:<出す所>（scope all）→ 晩ごとの型（出す所を合わせる・新しい晩が先） */
export function gapNightsOf(rows: ReadonlyArray<GapQualityRow>): GapNight[] {
  const by = new Map<string, Map<string, FoundationGapType>>();
  const srcBy = new Map<string, Set<FoundationGapType["source"]>>();
  for (const r of rows) {
    if (!METRICS.has(String(r.metric ?? "")) || r.metric === FOUNDATION_GAP_SUMMARY_METRIC) continue;
    const day = String(r.day ?? "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
    const src: FoundationGapType["source"] = r.metric === FOUNDATION_GAP_METRIC.miss_layer ? "miss_layer" : "fact_root";
    srcBy.set(day, (srcBy.get(day) ?? new Set()).add(src));
    const m = by.get(day) ?? new Map<string, FoundationGapType>();
    const types = Array.isArray(obj(r.detail).types) ? (obj(r.detail).types as unknown[]) : [];
    for (const t0 of types) {
      const t = obj(t0);
      const key = String(t.key ?? "");
      if (!key) continue;
      const n = Number(t.n) || 0;
      const ids = Array.isArray(t.ids) ? t.ids.map((x) => String(x).slice(0, 8)) : [];
      const prev = m.get(key);
      m.set(key, prev ? { ...prev, n: prev.n + n, ids: [...new Set([...prev.ids, ...ids])].slice(0, 10) } : { key, ja: String(t.ja ?? key), source: (t.source === "miss_layer" ? "miss_layer" : "fact_root"), layer: (String(t.layer ?? "unknown") as FoundationGapType["layer"]), n, ids });
    }
    by.set(day, m);
  }
  return [...by.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([day, m]) => ({ day, types: [...m.values()].sort((a, b) => b.n - a.n || a.key.localeCompare(b.key)), sources: [...(srcBy.get(day) ?? [])].sort() }));
}

export type GapCreate = { key: string; title: string; ja: string; layer: FoundationGapType["layer"]; owner: string; pillar: string; n: number; ids: string[]; next: string; done: string };
export type GapUpdate = { ledgerId: number; key: string; before: number | null; n: number; ids: string[]; line: string };
export type GapClose = { ledgerId: number; key: string; before: number | null; line: string };
export type FoundationGapPlan = {
  nights: string[]; waiting: boolean;
  /** 新しい晩の型の数・2晩続いた型 */
  latest: FoundationGapType[]; persistent: FoundationGapType[];
  create: GapCreate[]; update: GapUpdate[]; close: GapClose[];
  /** 型の開いた行（鍵 → 行）・動いている行・止まった行 */
  owned: Array<{ key: string; ledgerId: number }>; moving: number[]; stale: number[];
};

const CLOSED = new Set(["on", "done", "dropped"]);
const MARK_RE = /〔穴: ([^ 〕]+) (\d+)〕/g;
/** 輪が最後に書いた番の数（next_step の最後の〔穴: <鍵> <数>〕）。無ければ null */
export function lastRecordedGap(nextStep: string | null | undefined, key: string): number | null {
  let last: number | null = null;
  for (const m of (nextStep ?? "").matchAll(MARK_RE)) if (m[1] === key) last = Number(m[2]);
  return last;
}
const md = (day: string) => day.slice(5).replace("-", "/");
export const gapTitle = (t: Pick<FoundationGapType, "ja">): string => `${FOUNDATION_LEDGER_PREFIX}${t.ja}`;
/** 行の1行（番の数と会話 id8・直し方）。〔穴: 鍵 数〕は次の晩の比べに使う */
export function gapRowLine(t: Pick<FoundationGapType, "key" | "source">, n: number, ids: readonly string[], days: string, before: number | null): string {
  const how = t.source === "fact_root"
    ? (t.key.includes("/no_foundation/") ? "直し方: 正しい値を持つ記録の所を作る（会話にも DB にも無い＝土台が無い）→届く道をつなぐ" : t.key.includes("/not_captured/") ? "直し方: 判定・書き手の会話の窓より前の決まった事を材料に取り込む（取り切れていない）" : "直し方: DB の記録にだけある値を書き手の材料へ載せる（材料に載らない＝連携の切れ）")
    : "直し方: 切れた段（持つ＝記録する所を作る／届く＝ブレインと書き手に届く道をつなぐ）を直す";
  return `[${days.split("・").pop()} ${FOUNDATION_AUTO_HEAD}] 本番の数: ${before == null ? "" : `${before}番→`}${n}番（${days} の晩で2晩続いた）・会話 ${ids.join(",") || "—"}〔穴: ${t.key} ${n}〕｜${how}・直したら同じ物差しで翌晩に測り直し、${FOUNDATION_PERSIST_NIGHTS}晩続けて 0 で自動で閉じる`;
}

/** nights は gapNightsOf の結果。ledger は題が FOUNDATION_LEDGER_PREFIX の行（段は問わない） */
export function planFoundationGapLedger(nightsIn: ReadonlyArray<GapNight>, ledger: ReadonlyArray<GapLedgerRow>, o: { nowMs?: number } = {}): FoundationGapPlan {
  const nights = [...nightsIn].sort((a, b) => b.day.localeCompare(a.day)).slice(0, FOUNDATION_PERSIST_NIGHTS);
  const nowMs = o.nowMs ?? Date.now();
  const open = ledger.filter((r) => String(r.title ?? "").startsWith(FOUNDATION_LEDGER_PREFIX) && !CLOSED.has(r.stage));
  const moving = open.filter((r) => r.stage === "building" || r.stage === "testing").map((r) => r.id);
  const stale = open.filter((r) => (r.stage === "todo" || r.stage === "blocked") && Number.isFinite(Date.parse(String(r.requested_at ?? ""))) && nowMs - Date.parse(String(r.requested_at)) > FOUNDATION_STALE_DAYS * 86_400_000).map((r) => r.id);
  const owned = open.filter((r) => !!r.forecast_leaf).map((r) => ({ key: String(r.forecast_leaf), ledgerId: r.id }));
  const plan: FoundationGapPlan = { nights: nights.map((n) => n.day), waiting: nights.length < FOUNDATION_PERSIST_NIGHTS, latest: nights[0]?.types ?? [], persistent: [], create: [], update: [], close: [], owned, moving, stale };
  if (plan.waiting) return plan;
  const [a, b] = nights;
  const inB = new Map(b.types.filter((t) => t.n > 0).map((t) => [t.key, t] as const));
  plan.persistent = a.types.filter((t) => t.n > 0 && inB.has(t.key));
  const anyNight = new Set([...a.types, ...b.types].filter((t) => t.n > 0).map((t) => t.key));
  const days = nights.map((n) => md(n.day)).reverse().join("・");
  const rowOf = (key: string) => open.filter((r) => r.forecast_leaf === key).sort((x, y) => x.id - y.id)[0];
  for (const t of plan.persistent) {
    const row = rowOf(t.key);
    if (!row) {
      const own = MISS_LAYER_OWNER[t.layer] ?? MISS_LAYER_OWNER.unknown;
      plan.create.push({
        key: t.key, title: gapTitle(t), ja: t.ja, layer: t.layer, owner: own.owner, pillar: own.pillar, n: t.n, ids: t.ids,
        next: gapRowLine(t, t.n, t.ids, days, null),
        done: `【線】本番の数（quality_daily ${FOUNDATION_GAP_METRIC[t.source]} の型 ${t.key}）で、この型の外れの番が ${FOUNDATION_PERSIST_NIGHTS}晩続けて 0＝持つ→届く→使う→反映のどこかで切れていた所がつながった証拠（scripts/reach-gap-ledger.ts が本番の数つきで閉じる・作業員が直したと言うだけでは閉じない）`,
      });
      continue;
    }
    const before = lastRecordedGap(row.next_step, t.key);
    if (before !== t.n) plan.update.push({ ledgerId: row.id, key: t.key, before, n: t.n, ids: t.ids, line: gapRowLine(t, t.n, t.ids, days, before) });
  }
  // 閉じるのは、その鍵の出す所を2晩とも数えた時だけ（片方の晩に台本が回らなかった＝測っていない＝0 ではない）
  const measured = (key: string, n: GapNight) => {
    const src = key.startsWith("miss_layer/") ? "miss_layer" : key.startsWith("fact_root/") ? "fact_root" : null;
    return !!src && (n.sources ? n.sources.includes(src) : true);
  };
  for (const r of open) {
    const key = String(r.forecast_leaf ?? "");
    if (!key || anyNight.has(key) || !measured(key, a) || !measured(key, b)) continue;
    const before = lastRecordedGap(r.next_step, key);
    plan.close.push({ ledgerId: r.id, key, before, line: `[${md(nights[0].day)} ${FOUNDATION_AUTO_HEAD}] 本番の数: ${before ?? "?"}番→0番（${days} の晩・${FOUNDATION_PERSIST_NIGHTS}晩続けて 0）〔穴: ${key} 0〕` });
  }
  return plan;
}

/** 朝の1行（quality_daily foundation_gap:summary・scope all）: value＝新しい晩の型の数・detail に台帳の行がある型・動いている行・止まった行 */
export function foundationGapSummaryRow(p: FoundationGapPlan, o: { day: string; source: string }) {
  const keys = new Set(p.latest.filter((t) => t.n > 0).map((t) => t.key));
  const ownedKeys = p.owned.filter((x) => keys.has(x.key));
  const movingOwned = ownedKeys.filter((x) => p.moving.includes(x.ledgerId));
  return {
    day: o.day, metric: FOUNDATION_GAP_SUMMARY_METRIC, scope: "all", value: keys.size, n: p.latest.reduce((a, t) => a + t.n, 0), source: o.source,
    detail: { types: keys.size, persistent: p.persistent.length, owned: ownedKeys.length, moving: movingOwned.length, stale: p.stale, nights: p.nights, create: p.create.length, update: p.update.length, close: p.close.length },
  };
}

export type FoundationGapVerdict = { state: "ok" | "bad" | "unknown"; why: string };
/** 流れの点検: 2晩続いた型が全部開いた行にあり、0 になった型の行は閉じ、止まった行が無いか */
export function foundationGapVerdict(p: FoundationGapPlan | null | undefined): FoundationGapVerdict {
  if (!p) return { state: "unknown", why: "土台の穴の型（quality_daily foundation_gap:*）か台帳を読めなかった" };
  if (p.waiting) return { state: "unknown", why: `土台の穴の型の晩が ${p.nights.length}（${p.nights.map(md).join("・") || "なし"}）＝${FOUNDATION_PERSIST_NIGHTS}晩目の後に台帳へ写す` };
  const head = `土台の穴の型 ${p.latest.length}（2晩続いた ${p.persistent.length}・台帳の行 ${p.owned.length}・動いている ${p.moving.length}）`;
  const pending = [p.create.length ? `作る ${p.create.length}` : "", p.update.length ? `数の書き足し ${p.update.length}` : "", p.close.length ? `閉じる ${p.close.length}` : ""].filter(Boolean);
  if (pending.length) return { state: "bad", why: `${head}｜台帳へ写していない: ${pending.join("・")}＝晩の仕事「土台の穴を台帳へ」（foundation-gap-ledger.ts --apply）が回っていない` };
  if (p.stale.length) return { state: "bad", why: `${head}｜止まった行 ${p.stale.length}（${p.stale.map((x) => `#${x}`).join("・")}・todo のまま ${FOUNDATION_STALE_DAYS}日を越えた）` };
  return { state: "ok", why: `${head}＝どれも台帳の行にある` };
}
