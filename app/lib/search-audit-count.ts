// app/lib/search-audit-count.ts — 検索の回（search_audits）の件数の穴を、手順（steps）の印から補う（作業員D・2026-12-09・統括役の頼み ③の土台）
//
// 実測（30日・realpro 561回）: 件数が読めた回は27回だけ（result.property_count）。result.count_number は鍵があっても26回とも null。
//   - 止まった回 390 のうち 352 は手順が1つも無い（行ができた後に何も届かない・検索まで行っていない）
//   - 終わった回 171 のうち 136 は「finish」まで届いたのに result が空（手順の「result」は rows=undefined sent=undefined）
//   - 手順の印に件数の手がかりがある回: 検索の後の行の数（dl:flow_atom_ok/gap_after_search_rows「rows=67」「rows0」）・
//     一覧の行の数（dl:list_flow_grasp「行21」）・ページの番号（dl:pager_read「番号[1,2]」）
// ここではその印を読むだけ（推測しない）。拡張の側で件数を result に入れる直しは Cursor への頼み H（memory/cursor_handoff_1208.md）。
// スイッチ SEARCH_AUDIT_COUNT_FROM_STEPS（既定 off）: 回を閉じる時に result.count_from_steps を書く（記録だけ・朝の数えは変えない）。
import { stagedOnGlobal } from "./staged-global";

export const searchAuditCountFromStepsOn = (env?: Record<string, string | undefined>) => stagedOnGlobal("SEARCH_AUDIT_COUNT_FROM_STEPS", env);

export type CountFromSteps = {
  /** 検索の後に見えた行の数（rows=N・rows0） */
  rows_after_search: number | null;
  /** 一覧の1ページに見えた行の数（行N）の最大 */
  list_rows: number | null;
  /** ページの番号の最大（番号[1,2]） */
  pages: number | null;
  /** どの印から読んだか */
  from: string[];
};

type Step = { k?: unknown; d?: unknown };

/** 手順の印から件数の手がかりを読む（読めなければ null・全部 null なら null を返す） */
export function countFromSteps(steps: unknown): CountFromSteps | null {
  if (!Array.isArray(steps)) return null;
  let rowsAfter: number | null = null, listRows: number | null = null, pages: number | null = null;
  const from = new Set<string>();
  for (const s of steps as Step[]) {
    const k = typeof s?.k === "string" ? s.k : "";
    const d = typeof s?.d === "string" ? s.d : s?.d == null ? "" : String(s.d);
    if (/^dl:flow_atom_(?:ok|gap)_after_search_rows$/.test(k)) {
      const m = d.match(/rows\s*=?\s*(\d+)/);
      if (m) { rowsAfter = Number(m[1]); from.add(k); } // 後の印が新しい（上書き）
    } else if (k === "dl:list_flow_grasp") {
      const m = d.match(/行(\d+)/);
      if (m) { listRows = Math.max(listRows ?? 0, Number(m[1])); from.add(k); }
    } else if (k === "dl:pager_read") {
      const m = d.match(/番号\[([\d,\s]+)\]/);
      if (m) { const ns = m[1].split(",").map((x) => Number(x.trim())).filter((n) => Number.isFinite(n)); if (ns.length) { pages = Math.max(pages ?? 0, ...ns); from.add(k); } }
    }
  }
  if (rowsAfter == null && listRows == null && pages == null) return null;
  return { rows_after_search: rowsAfter, list_rows: listRows, pages, from: [...from] };
}

/** result に件数が無い時だけ、手順から読んだ手がかりを足した result を返す（有れば null＝足さない） */
export function resultWithStepCount(result: Record<string, unknown> | null | undefined, steps: unknown): Record<string, unknown> | null {
  const r = result ?? {};
  const has = (v: unknown) => typeof v === "number" && Number.isFinite(v);
  if (has(r.property_count) || has(r.count_number)) return null;
  const c = countFromSteps(steps);
  return c ? { ...r, count_from_steps: c } : null;
}
