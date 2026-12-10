// scripts/lib/aix-root-block.ts — 毎朝の self-improve の1ブロック「AIX のボタン・ピッカー: 竹内さんの押した物 vs ブレインの予測」（読むだけ）
// 2026-12-10 作業員D（竹内さん 12/10 17:50 KB 8f01c623・基準 KB 76c249e0）。夜の数えは scripts/audit-aix-takeuchi-root.ts（quality_daily aix_match:*・aix_root:*・aix_retire:count）。
//   出す: 一致率（竹内さん・前日比／他のスタッフは参考）・ピッカーの一致率・上位の原因5つ（竹内さんの番・staff_only は外す）・退役の案の件数・遡りの進み。
export type AixQd = { day: string; metric: string; scope: string; value: number | null; n: number | null; detail: Record<string, unknown> | null };

const TYPE_RE = /^aix_root:([a-z_]+):(.+)$/;
const fmt = (v: number | null | undefined) => (v == null ? "—" : `${v}%`);
const dpt = (a: number | null | undefined, b: number | null | undefined) => (a == null || b == null ? "" : `（前日比 ${a - b >= 0 ? "+" : ""}${Math.round((a - b) * 10) / 10}pt）`);

/** 朝の行（純関数） */
export function aixRootLines(rows: ReadonlyArray<AixQd>, top = 5): string[] {
  const days = [...new Set(rows.filter((r) => r.metric === "aix_match:all").map((r) => r.day))].sort().reverse();
  const [d, p] = [days[0] ?? null, days[1] ?? null];
  if (!d) return ["- AIX のボタン・ピッカー（竹内さんの押した物 vs ブレインの予測・audit-aix-takeuchi-root）: まだ夜の数えが無い"];
  const get = (day: string | null, metric: string, scope: string) => (day ? rows.find((r) => r.day === day && r.metric === metric && r.scope === scope) : undefined);
  const tk = get(d, "aix_match:all", "takeuchi"), tkP = get(p, "aix_match:all", "takeuchi"), em = get(d, "aix_match:all", "employee");
  const out: string[] = [];
  const pk = (r: AixQd | undefined) => (r?.detail?.picker_rate != null ? `・ピッカー ${fmt(r.detail.picker_rate as number)}（${r.detail.picker_n ?? 0}）` : "");
  out.push(`- AIX のボタン・ピッカー（${d}・直近30日・お手本は竹内さん）: 一致 ${fmt(tk?.value)}（${tk?.n ?? 0}番）${dpt(tk?.value, tkP?.value)}${pk(tk)}／他のスタッフ（参考）${fmt(em?.value)}（${em?.n ?? 0}番）`);
  const layers = rows.filter((r) => r.day === d && r.scope === "takeuchi" && /^aix_root:[a-z_]+$/.test(r.metric) && r.metric !== "aix_root:progress" && (r.value ?? 0) > 0)
    .map((r) => `${r.metric.slice(9)} ${r.value}${dpt(r.value, get(p, r.metric, "takeuchi")?.value ?? (p ? 0 : null)).replace("pt", "")}`);
  if (layers.length) out.push(`  - 層（竹内さんの番）: ${layers.join("・")}`);
  const types = rows.filter((r) => r.day === d && r.scope === "takeuchi" && TYPE_RE.test(r.metric) && !r.metric.startsWith("aix_root:staff_only:"))
    .sort((a, b) => (b.value ?? 0) - (a.value ?? 0)).slice(0, top);
  for (const r of types) {
    const m = TYPE_RE.exec(r.metric)!;
    const prev = get(p, r.metric, "takeuchi")?.value ?? (p ? 0 : null);
    out.push(`  - ${m[1]} ${m[2]}  ${r.value}${prev == null ? "" : `（前日比 ${(r.value ?? 0) - prev >= 0 ? "+" : ""}${(r.value ?? 0) - prev}）`}・全期間 ${r.detail?.total ?? "—"}・例 ${r.detail?.examples ?? "—"}`);
  }
  const rt = get(d, "aix_retire:count", "all");
  if (rt) out.push(`  - 退役の案（昔のデータ・消さない・竹内さんの判断の後）: ${rt.value ?? 0}件${Array.isArray(rt.detail?.list) && (rt.detail!.list as unknown[]).length ? `（${(rt.detail!.list as Array<{ ref: string; miss: number; agree: number }>).slice(0, 3).map((x) => `${x.ref} 外れ${x.miss}/合${x.agree}`).join("・")}）` : ""}`);
  const pg = rows.filter((r) => r.metric === "aix_root:progress").sort((a, b) => b.day.localeCompare(a.day))[0];
  if (pg?.detail) out.push(`  - 遡り: ${String(pg.detail.oldest ?? "").slice(0, 10)}〜・${pg.detail.windows ?? 0}晩・${pg.detail.done ? "済み" : "続く（毎晩30日ずつ）"}`);
  return out;
}

/** self-improve から呼ぶ（軽い読み） */
export async function aixRootBlock(sb: { from: (t: string) => any }): Promise<string[]> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const since = new Date(Date.now() - 6 * 86400_000).toISOString().slice(0, 10);
  const q = () => sb.from("quality_daily").select("day,metric,scope,value,n,detail");
  const [a, b, c, e] = await Promise.all([
    q().eq("metric", "aix_match:all").gte("day", since).limit(50),
    q().like("metric", "aix\\_root:%").eq("scope", "takeuchi").gte("day", since).limit(600),
    q().eq("metric", "aix_retire:count").gte("day", since).limit(10),
    q().eq("metric", "aix_root:progress").order("day", { ascending: false }).limit(1),
  ]);
  return aixRootLines([a, b, c, e].flatMap((x) => (x.data ?? []) as AixQd[]));
}
