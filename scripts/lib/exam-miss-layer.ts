// scripts/lib/exam-miss-layer.ts — 試験の外れを層で分ける（作業員L・2026-12-01・純関数・LLM なし・DB なし）
//   竹内さん「試験とともに連携やブレインの強化、統括の強化・細かく細分化して分析・土台として強化されていく仕組み」・統括役の頼み（12/01）。
//   外れた1問（答案の1行）ごとに、答案に残っている物だけで決まった計算で層を決める:
//     ④ 書き手（writer）  : 道（返信か AIX か・2段）は合っているのに外れ（依頼の答え・言ってはいけない事・下書き）
//     ① 連携（linkage）   : 道が外れ・ブレインが「材料が足りない」と自分で書いた（material_missing が空でない）
//     ② 統括（conductor） : 道が外れ・材料の不足は無い・統括の重点（conductor_focus）が指す道が、ブレインの外れた道と同じで正解と違う＝統括が外れへ導いた
//     ③ ブレイン（brain） : 道が外れ・材料の不足も無く・統括の重点も外れの道を指していない＝材料も統括も合っているのに判断が外れ
//   土台は統括の重点から（答え→要件・関係／気遣い→信頼／約束→約束・提案→訴求・決めに行く→決めに行く）、場面は判断の順番の型（check_order_type＝場面×状態の型）。
//   層ごとの穴は gap-intake に流す（cause＝linkage/conductor/brain/writer・閉じ方は数が減ったか＝on の後にその層の外れが減ったか）。
import { gapKeyOf, type Gap, type GapCause } from "./gap-types";

export type MissLayer = "linkage" | "conductor" | "brain" | "writer";
export const MISS_LAYER_JA: Record<MissLayer, string> = { linkage: "材料が届いていない（連携）", conductor: "統括の重点・順番の外れ（統括）", brain: "材料も統括も合っているのに判断が外れ（ブレイン）", writer: "判断は合っているのに文が外れ（書き手）" };
type RouteClass = "reply" | "aix" | "promise";
/** 道の名前（"返信"・"AIX:xxx"・"2段:xxx"）→ 種類 */
export function routeClassOf(code: string | null | undefined): RouteClass | null {
  const c = String(code ?? "").trim();
  if (!c) return null;
  if (c === "返信" || c.startsWith("返信")) return "reply";
  if (c.startsWith("AIX")) return "aix";
  if (c.startsWith("2段")) return "promise";
  return null;
}
/** 統括の重点 → 指す道（決めに行くは道を決めない＝null） */
export const FOCUS_ROUTE: Readonly<Record<string, RouteClass | null>> = { answer: "reply", relation: "reply", ease: "reply", promise_make: "promise", promise_keep: "aix", propose: "aix", close: null };
/** 統括の重点 → 土台（scripts/lib/foundation-table の id） */
export const FOCUS_FOUNDATION: Readonly<Record<string, string>> = { answer: "n.asks", relation: "n.trust", ease: "n.feeling", promise_make: "n.promise", promise_keep: "n.promise", propose: "n.appeal", close: "n.closing" };

export type MissRow = {
  id: string; error?: unknown;
  score?: { path?: boolean | null; pass?: boolean | null } | null;
  path?: { code?: string | null; ok?: boolean | null } | null;
  brain?: { material_missing?: unknown; conductor_focus?: { focus?: string | null } | null; check_order_type?: string | null } | null;
};
export type MissVerdict = { id: string; layer: MissLayer; foundation: string | null; scene: string | null; why: string };
/** 1行 → 層（外れでない・読めない行は null） */
export function missLayerOf(r: MissRow, accept: readonly string[]): MissVerdict | null {
  if (r.error || !r.score || r.score.pass !== false || !r.brain) return null;
  const focus = String(r.brain.conductor_focus?.focus ?? "") || null;
  const base = { id: r.id, foundation: focus ? FOCUS_FOUNDATION[focus] ?? null : null, scene: r.brain.check_order_type ?? null };
  const pathOk = r.score.path === true || r.path?.ok === true;
  if (pathOk) return { ...base, layer: "writer", why: "道は合っている・依頼の答えか言ってはいけない事か下書きで外れ" };
  const missing = Array.isArray(r.brain.material_missing) ? (r.brain.material_missing as unknown[]).filter((x) => String(x ?? "").trim()) : [];
  if (missing.length) return { ...base, layer: "linkage", why: `ブレインが材料の不足を書いた（${missing.slice(0, 2).map(String).join("・").slice(0, 60)}）` };
  const got = routeClassOf(r.path?.code), want = new Set(accept.map(routeClassOf).filter((x): x is RouteClass => !!x));
  const led = focus ? FOCUS_ROUTE[focus] ?? null : null;
  if (led && got && led === got && !want.has(led)) return { ...base, layer: "conductor", why: `統括の重点 ${focus} が外れの道（${got}）を指した・正解は ${[...want].join("/") || "-"}` };
  return { ...base, layer: "brain", why: `材料の不足も統括の外れも無い・判断が ${got ?? "-"}（正解 ${[...want].join("/") || "-"}）` };
}
export type LayerCount = { foundation: string | null; scene: string | null; layer: MissLayer; n: number; ids: string[] };
/** 土台×場面×層で数える（同じ問題の何回もの外れは回の数で数える・問題の id は最大5） */
export function countMissLayers(vs: readonly MissVerdict[]): { byLayer: Record<MissLayer, number>; cells: LayerCount[] } {
  const byLayer: Record<MissLayer, number> = { linkage: 0, conductor: 0, brain: 0, writer: 0 };
  const m = new Map<string, LayerCount>();
  for (const v of vs) {
    byLayer[v.layer]++;
    const k = `${v.foundation ?? "-"}|${v.scene ?? "-"}|${v.layer}`;
    const c = m.get(k) ?? { foundation: v.foundation, scene: v.scene, layer: v.layer, n: 0, ids: [] };
    c.n++; if (!c.ids.includes(v.id) && c.ids.length < 5) c.ids.push(v.id);
    m.set(k, c);
  }
  return { byLayer, cells: [...m.values()].sort((a, b) => b.n - a.n) };
}
/** 層つきの穴（gap-intake へ・n が minN 以上の欄だけ・閉じ方は数が減ったか） */
export function missLayerGaps(cells: readonly LayerCount[], day: string, minN = 3): Gap[] {
  return cells.filter((c) => c.n >= minN).map((c) => {
    const g = { source: "exam_miss" as const, foundation: c.foundation, scene: c.scene, station: null, cause: c.layer as GapCause, what: `試験の外れ・${MISS_LAYER_JA[c.layer]}`, count: c.n, convs: [], examIds: c.ids, firstSeen: day, lastSeen: day, closeBy: "count_down" as const };
    return { ...g, key: gapKeyOf(g) };
  });
}
export function missLayerMorningLine(byLayer: Record<MissLayer, number>, rows: number): string {
  const all = byLayer.linkage + byLayer.conductor + byLayer.brain + byLayer.writer;
  const pct = (n: number) => (all ? `${Math.round((n / all) * 100)}%` : "-");
  return `- 試験の外れの層（${rows}回の答案・外れ ${all}）: 連携 ${byLayer.linkage}（${pct(byLayer.linkage)}）・統括 ${byLayer.conductor}（${pct(byLayer.conductor)}）・ブレイン ${byLayer.brain}（${pct(byLayer.brain)}）・書き手 ${byLayer.writer}（${pct(byLayer.writer)}）`;
}
