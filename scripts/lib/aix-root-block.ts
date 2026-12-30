// scripts/lib/aix-root-block.ts — 毎朝の self-improve の1ブロック「AIX のボタン・ピッカー: 竹内さんの押した物 vs ブレインの予測」（読むだけ）
// 2026-12-10 作業員D（竹内さん 12/10 17:50 KB 8f01c623・基準 KB 76c249e0）。夜の数えは scripts/audit-aix-takeuchi-root.ts（quality_daily aix_match:*・aix_root:*・aix_retire:count）。
//   出す: 一致率（竹内さん・前日比／他のスタッフは参考）・ピッカーの一致率・上位の原因5つ（竹内さんの番・staff_only は外す）・退役の案の件数・遡りの進み。
import { aixFlipLines, type FlipQd } from "./aix-flip-watch";

export type AixQd = { day: string; metric: string; scope: string; value: number | null; n: number | null; detail: Record<string, unknown> | null };

const TYPE_RE = /^aix_root:([a-z_]+):(.+)$/;
const fmt = (v: number | null | undefined) => (v == null ? "—" : `${v}%`);
const dpt = (a: number | null | undefined, b: number | null | undefined) => (a == null || b == null ? "" : `（前日比 ${a - b >= 0 ? "+" : ""}${Math.round((a - b) * 10) / 10}pt）`);
// 2026-12-30 作業員W1（台帳 #598 (1)・統括役 12/30 13時台「毎朝の1行に「物差しを見張りに揃えた（中身の改善ではない）」と v1・v2 の両方」）:
//   夜の数えの物差しの版（detail.def＝"v2"）と、並べて書く古い数え方（detail.v1＝{n, value}・scripts/lib/aix-root-layer.ts AIX_ROOT_V1_KEEP_UNTIL の晩まで）。
//   前の晩が v1・今の晩が v2 の時の前日比は同じ物差しどうし（今の晩の detail.v1 と前の晩の値）＝物差しの直しで上がった分を中身の改善に見せない
const isV2 = (r: AixQd | undefined) => r?.detail?.def === "v2";
const v1Of = (r: AixQd | undefined): { n: number | null; value: number | null } | null => {
  const x = r?.detail?.v1 as { n?: unknown; value?: unknown } | undefined;
  return x && typeof x === "object" ? { n: typeof x.n === "number" ? x.n : null, value: typeof x.value === "number" ? x.value : null } : null;
};

/** 朝の行（純関数） */
export function aixRootLines(rows: ReadonlyArray<AixQd>, top = 5): string[] {
  const days = [...new Set(rows.filter((r) => r.metric === "aix_match:all").map((r) => r.day))].sort().reverse();
  const [d, p] = [days[0] ?? null, days[1] ?? null];
  if (!d) return ["- AIX のボタン・ピッカー（竹内さんの押した物 vs ブレインの予測・audit-aix-takeuchi-root）: まだ夜の数えが無い"];
  const get = (day: string | null, metric: string, scope: string) => (day ? rows.find((r) => r.day === day && r.metric === metric && r.scope === scope) : undefined);
  const tk = get(d, "aix_match:all", "takeuchi"), tkP = get(p, "aix_match:all", "takeuchi"), em = get(d, "aix_match:all", "employee"), al = get(d, "aix_match:all", "all");
  // その晩の物差し（aix_match:all のどれかの行の def）・前の晩が v1 で今の晩が v2 なら前日比は今の晩の v1 で（v1 が並ばない行は前日比を出さない＝物差しをまたいで比べない）
  const dayV2 = isV2(tk ?? em ?? al), prevRow = tkP ?? get(p, "aix_match:all", "employee") ?? get(p, "aix_match:all", "all");
  const mixed = dayV2 && !!prevRow && !isV2(prevRow);
  const cur = (r: AixQd | undefined) => (mixed ? v1Of(r)?.value ?? null : r?.value ?? null);
  const out: string[] = [];
  const pk = (r: AixQd | undefined) => (r?.detail?.picker_rate != null ? `・ピッカー ${fmt(r.detail.picker_rate as number)}（${r.detail.picker_n ?? 0}）` : "");
  const v1n = (r: AixQd | undefined) => `${fmt(v1Of(r)?.value)}（${v1Of(r)?.n ?? 0}番）`;
  const ruler = dayV2 && [tk, em, al].some((r) => v1Of(r))
    ? `［物差しを見張りに揃えた v2（中身の改善ではない）: v2 竹内さん ${fmt(tk?.value)}（${tk?.n ?? 0}番）・他のスタッフ ${fmt(em?.value)}（${em?.n ?? 0}番）・全体 ${fmt(al?.value)}（${al?.n ?? 0}番）／古い数え方 v1 竹内さん ${v1n(tk)}・他のスタッフ ${v1n(em)}・全体 ${v1n(al)}${mixed ? "・前日比は v1 どうし" : ""}］`
    : "";
  out.push(`- AIX のボタン・ピッカー（${d}・直近30日・お手本は竹内さん）: 一致 ${fmt(tk?.value)}（${tk?.n ?? 0}番）${dpt(cur(tk), tkP?.value)}${pk(tk)}／他のスタッフ（参考）${fmt(em?.value)}（${em?.n ?? 0}番）${ruler}`);
  const layers = rows.filter((r) => r.day === d && r.scope === "takeuchi" && /^aix_root:[a-z_]+$/.test(r.metric) && r.metric !== "aix_root:progress" && (r.value ?? 0) > 0)
    .map((r) => `${r.metric.slice(9)} ${r.value}${dpt(cur(r), get(p, r.metric, "takeuchi")?.value ?? (p ? 0 : null)).replace("pt", "")}`);
  if (layers.length) out.push(`  - 層（竹内さんの番）: ${layers.join("・")}`);
  // v2 で 0 になった鍵の行（v1 の数を残すための value 0）は上位に出さない
  const types = rows.filter((r) => r.day === d && r.scope === "takeuchi" && TYPE_RE.test(r.metric) && !r.metric.startsWith("aix_root:staff_only:") && (r.value ?? 0) > 0)
    .sort((a, b) => (b.value ?? 0) - (a.value ?? 0)).slice(0, top);
  for (const r of types) {
    const m = TYPE_RE.exec(r.metric)!;
    const prev = get(p, r.metric, "takeuchi")?.value ?? (p ? 0 : null);
    const c = cur(r);
    out.push(`  - ${m[1]} ${m[2]}  ${r.value}${prev == null || c == null ? "" : `（前日比 ${c - prev >= 0 ? "+" : ""}${c - prev}）`}・全期間 ${r.detail?.total ?? "—"}・例 ${r.detail?.examples ?? "—"}`);
  }
  const rt = get(d, "aix_retire:count", "all");
  if (rt) out.push(`  - 退役の案（昔のデータ・消さない・竹内さんの判断の後）: ${rt.value ?? 0}件${Array.isArray(rt.detail?.list) && (rt.detail!.list as unknown[]).length ? `（${(rt.detail!.list as Array<{ ref: string; miss: number; agree: number }>).slice(0, 3).map((x) => `${x.ref} 外れ${x.miss}/合${x.agree}`).join("・")}）` : ""}`);
  const pg = rows.filter((r) => r.metric === "aix_root:progress").sort((a, b) => b.day.localeCompare(a.day))[0];
  if (pg?.detail) out.push(`  - 遡り: ${String(pg.detail.oldest ?? "").slice(0, 10)}〜・${pg.detail.windows ?? 0}晩・${pg.detail.done ? "済み" : "続く（毎晩30日ずつ）"}`);
  return out;
}

/** 2026-12-10 作業員D（竹内さん 12/10 19:15「文生成が弱いボタン」）: AIX の文が弱いボタン・部分の上位（竹内さんの番・scripts/audit-aix-text-weak.ts） */
export function aixTextWeakLines(rows: ReadonlyArray<AixQd>, top = 5): string[] {
  const tw = rows.filter((r) => r.scope === "takeuchi" && r.metric.startsWith("aix_text_weak:"));
  const days = [...new Set(tw.map((r) => r.day))].sort().reverse();
  const [d, p] = [days[0] ?? null, days[1] ?? null];
  if (!d) return ["- AIX の文が弱いボタン（竹内さんが直した量・audit-aix-text-weak）: まだ夜の数えが無い"];
  const prev = (m: string) => (p ? tw.find((r) => r.day === p && r.metric === m)?.value ?? 0 : null);
  const line = (r: AixQd, name: string) => { const pv = prev(r.metric); return `  - ${name}  量 ${((r.value ?? 0) / 100).toFixed(2)}・${r.n ?? 0}番${r.detail?.mean_edit != null ? `・平均 ${r.detail.mean_edit}` : ""}${pv == null ? "" : `（前日比 ${(r.value ?? 0) - pv >= 0 ? "+" : ""}${(((r.value ?? 0) - pv) / 100).toFixed(2)}）`}${Array.isArray(r.detail?.examples) && (r.detail!.examples as unknown[]).length ? `・例 ${(r.detail!.examples as string[])[0]}` : ""}`; };
  const btns = tw.filter((r) => r.day === d && r.metric.startsWith("aix_text_weak:btn:")).sort((a, b) => (b.value ?? 0) - (a.value ?? 0)).slice(0, top);
  const parts = tw.filter((r) => r.day === d && r.metric.startsWith("aix_text_weak:aix:")).sort((a, b) => (b.value ?? 0) - (a.value ?? 0)).slice(0, top);
  return [`- AIX の文が弱いボタン・ピッカー（${d}・直近30日・竹内さんが直した量の合計）`, ...btns.map((r) => line(r, r.metric.slice("aix_text_weak:btn:".length))),
    ...(parts.length ? ["  - 部分（aix:<種類/ピッカー>:<部分>）"] : []), ...parts.map((r) => line(r, r.metric.slice("aix_text_weak:".length)).replace("  - ", "    - "))];
}

/** self-improve から呼ぶ（軽い読み） */
export async function aixRootBlock(sb: { from: (t: string) => any }): Promise<string[]> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const since = new Date(Date.now() - 6 * 86400_000).toISOString().slice(0, 10);
  const q = () => sb.from("quality_daily").select("day,metric,scope,value,n,detail");
  const [a, b, c, e, tw, fl] = await Promise.all([
    q().eq("metric", "aix_match:all").gte("day", since).limit(50),
    q().like("metric", "aix\\_root:%").eq("scope", "takeuchi").gte("day", since).limit(600),
    q().eq("metric", "aix_retire:count").gte("day", since).limit(10),
    q().eq("metric", "aix_root:progress").order("day", { ascending: false }).limit(1),
    q().like("metric", "aix\\_text\\_weak:%").eq("scope", "takeuchi").gte("day", since).limit(600),
    // 2026-12-25 作業員W1（#1729 A）: 行き過ぎの見張り（夜 scripts/aix-miss-layers.ts --write・組3×書き手2×7晩＝42行まで・記録だけ）
    q().like("metric", "aix\\_flip:%").gte("day", since).limit(100),
  ]);
  const flErr = fl.error ? String(fl.error.message ?? fl.error) : null;
  return [...aixRootLines([a, b, c, e].flatMap((x) => (x.data ?? []) as AixQd[])), ...aixTextWeakLines((tw.data ?? []) as AixQd[]), ...aixFlipLines((fl.data ?? []) as FlipQd[], { readError: flErr })];
}
