// scripts/lib/exam-same-input.ts — 「スイッチが一度も効いていない問題の違い」を悪化でなく揺れとして分ける（純関数・LLM なし・費用0）
//
// 2026-12-09 作業員L2代目（統括役の頼み・試験の質の仕組み化・EXAM_SAME_INPUT_IS_WOBBLE=on・既定 off）:
//   objsrc の昼の試験で「確かな悪化 1（q183）」と本質の悪化3つ（q325・q370・q079）が出たが、作業員F の調べでスイッチはこの4問で一度も効いておらず
//   （出力の印 cond_object_source が立たない・材料の差 materialDiff なし＝on の入力が off と同じ）、on 同士でも割れていた＝揺れだった。
//   スイッチの出力の印が分かっているスイッチで、今の回のどの回にも印が立たず、鍵が要る読みの欠けも前と同じ問題は、違いを「揺れ（入力同じ）」に分け、
//   悪化の判定と既定 on の判断に使わない。印が分からないスイッチは今まで通り（分けない）。

export function sameInputWobbleOn(env: Record<string, string | undefined> = process.env): boolean {
  return String(env.EXAM_SAME_INPUT_IS_WOBBLE ?? "").trim().toLowerCase() === "on";
}

/** スイッチ → 効いた番に立つ出力の印（material_marks の名前）。ここに無いスイッチは分けない（印が分からない＝効いたか分からない） */
export const SWITCH_EFFECT_MARKS: Readonly<Record<string, readonly string[]>> = {
  BRAIN_COND_OBJECT_SOURCE: ["cond_object_source"], // app/lib/brain-cond-object-source.ts（kept は「元のまま」＝効いていない）
  SEARCH_RESULT_PREF_LINE: ["search_result_pref_line"], // app/lib/pref-map-use-server.ts
  PREF_MAP_BRAIN: ["pref_map_material"], // app/lib/pref-map-brain.ts
  BRAIN_AIX_CATALOG_MAP: ["aix_catalog_map"], // app/lib/aix-catalog-map.ts（#614）
  BRAIN_AIX_REGISTRY_FACTS: ["aix_registry_facts"], // app/lib/aix-registry-facts.ts（2026-12-27 作業員W1・#1771）
  BRAIN_AIX_PICKER_MAP: ["aix_picker_map"], // app/lib/aix-picker-map-brain.ts（2026-12-11 作業員G）
};

/** 依頼の on のスイッチ（--switch と env の on/all/shadow 以外の段）から、印の分かるスイッチの印を集める（純関数）。印が1つも分からなければ null */
export function effectMarksOf(switchName: string | null | undefined, env: Readonly<Record<string, string>> = {}): string[] | null {
  const names = new Set<string>();
  for (const s of String(switchName ?? "").split(/[+,]/).map((x) => x.trim()).filter(Boolean)) names.add(s);
  for (const [k, v] of Object.entries(env)) if (/^(on|all|pct:\d+)$/i.test(String(v).trim())) names.add(k);
  const known = [...names].filter((n) => SWITCH_EFFECT_MARKS[n]);
  if (!known.length) return null;
  // 印の分からない on のスイッチが混ざっていたら分けない（そのスイッチが効いたかもしれない）
  if ([...names].some((n) => !SWITCH_EFFECT_MARKS[n] && /^[A-Z][A-Z0-9_]+$/.test(n) && n !== "-" && String(env[n] ?? "on").toLowerCase() !== "off" && !n.startsWith("EXAM_") && !n.startsWith("LLM_"))) return null;
  return [...new Set(known.flatMap((n) => SWITCH_EFFECT_MARKS[n]))];
}

type Row = { id: string; error?: string | null; matGap?: number | null } & Record<string, unknown>;

/** 行の中の material_marks（どの深さでも・最初に見つかった物）を集めて、名前→最大の値にする（純関数） */
export function marksOfRow(r: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  const walk = (x: unknown, depth: number) => {
    if (!x || typeof x !== "object" || depth > 6) return;
    for (const [k, v] of Object.entries(x as Record<string, unknown>)) {
      if (k === "material_marks" && v && typeof v === "object") { for (const [mk, mv] of Object.entries(v as Record<string, unknown>)) if (typeof mv === "number") out[mk] = Math.max(out[mk] ?? 0, mv); }
      else if (v && typeof v === "object") walk(v, depth + 1);
    }
  };
  walk(r, 0);
  return out;
}

/** 今の回のどの回にも出力の印が立たず、鍵が要る読みの欠けが前と同じ問題（純関数）。印が分からなければ空 */
export function sameInputIds(ids: readonly string[], cur: readonly Row[], base: readonly Row[], marks: readonly string[] | null): Set<string> {
  const out = new Set<string>();
  if (!marks || !marks.length) return out;
  for (const id of ids) {
    const c = cur.filter((r) => r.id === id && !r.error);
    if (!c.length) continue;
    if (c.some((r) => { const m = marksOfRow(r); return marks.some((k) => (m[k] ?? 0) > 0); })) continue;
    const b = base.filter((r) => r.id === id);
    const cGap = c.some((r) => (r.matGap ?? 0) > 0), bKnown = b.some((r) => typeof r.matGap === "number"), bGap = b.some((r) => (r.matGap ?? 0) > 0);
    if (bKnown ? cGap !== bGap : cGap) continue; // 材料の差がある＝入力が違う
    out.add(id);
  }
  return out;
}

/** 出力の印が1回でも立った問題（純関数）。印が分からなければ null（12/09 objsrc-p2 は 7問とも 0＝スイッチの判断に使えない回） */
export function effectReachedIds(ids: readonly string[], cur: readonly Row[], marks: readonly string[] | null): string[] | null {
  if (!marks || !marks.length) return null;
  return ids.filter((id) => cur.some((r) => r.id === id && !r.error && (() => { const m = marksOfRow(r); return marks.some((k) => (m[k] ?? 0) > 0); })()));
}

/** 効いた問題 0 の回の判定の先頭（純関数・12/09 統括役）: 先頭を「スイッチが効いた問題 0/n（判断に使わない）」にし、今までの判定は後ろに残す */
export function noEffectHead(n: number, verdict: string): string {
  return `スイッチが効いた問題 0/${n}（出力の印が一度も立たない＝届かず・既定 on の判断に使わない）・元の判定: ${verdict}`;
}

/** 悪化の一覧から入力同じの問題を抜き出す（純関数）。残りと抜いた物を返す */
export function splitOutSame<T extends { id: string }>(xs: readonly T[] | null | undefined, same: ReadonlySet<string>): { keep: T[]; wobble: T[] } {
  const keep: T[] = [], wobble: T[] = [];
  for (const x of xs ?? []) (same.has(x.id) ? wobble : keep).push(x);
  return { keep, wobble };
}
