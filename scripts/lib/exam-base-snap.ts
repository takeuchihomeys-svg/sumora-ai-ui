// scripts/lib/exam-base-snap.ts — 前（main）の基準の行を依頼ごとに写して残す（判定は変えない・記録の残し方だけ）
//
// 2026-12-09 作業員L2代目（統括役の頼み・既定 on・EXAM_BASE_SNAP=off で止める）:
//   前の基準の行 main-<commit>-<cfg>.jsonl は同じ作業ツリーの次の回が同じ名前で上書きする（12/09 昼の movein-p1/p2 の前の行は areaunread-p2 の分で消えた）。
//   後から試験の質を振り返れるよう、依頼が終わった時に使った前の行を <依頼のラベル>.base-snap.jsonl に写す。古い写しは日数（既定 14日）で片付ける。
import { copyFileSync, existsSync, readdirSync, statSync, unlinkSync } from "node:fs";
import { join } from "node:path";

export const BASE_SNAP_SUFFIX = ".base-snap.jsonl";
export const BASE_SNAP_KEEP_DAYS = 14;

export function baseSnapOn(env: Record<string, string | undefined> = process.env): boolean {
  return String(env.EXAM_BASE_SNAP ?? "").trim().toLowerCase() !== "off";
}

/** 写しの名前（純関数）。前の行がもう依頼ごとの名前（<label>.base-merged）なら写さない＝null */
export function baseSnapName(label: string, baseLabel: string | null | undefined): string | null {
  if (!baseLabel || !label || baseLabel.startsWith(`${label}.`)) return null;
  return `${label}${BASE_SNAP_SUFFIX}`;
}

/** 片付ける写し（純関数）: 写しの名前で、更新が keepDays 日より前の物 */
export function staleBaseSnaps(files: ReadonlyArray<{ name: string; mtimeMs: number }>, nowMs: number, keepDays = BASE_SNAP_KEEP_DAYS): string[] {
  const since = nowMs - keepDays * 86_400_000;
  return files.filter((f) => f.name.endsWith(BASE_SNAP_SUFFIX) && f.mtimeMs < since).map((f) => f.name);
}

/** 写して片付ける（失敗しても試験は止めない）。写した名前と片付けた数を返す */
export function snapshotBaseRows(dir: string, label: string, baseLabel: string | null | undefined, nowMs = Date.now(), keepDays = BASE_SNAP_KEEP_DAYS): { wrote: string | null; removed: number } {
  let wrote: string | null = null, removed = 0;
  try {
    const name = baseSnapName(label, baseLabel);
    const src = baseLabel ? join(dir, `${baseLabel}.jsonl`) : "";
    if (name && existsSync(src)) { copyFileSync(src, join(dir, name)); wrote = name; }
  } catch { /* 写せなくても止めない */ }
  try {
    const files = readdirSync(dir).filter((f) => f.endsWith(BASE_SNAP_SUFFIX)).map((f) => { try { return { name: f, mtimeMs: statSync(join(dir, f)).mtimeMs }; } catch { return null; } }).filter((x): x is { name: string; mtimeMs: number } => !!x);
    for (const f of staleBaseSnaps(files, nowMs, keepDays)) { if (f === wrote) continue; try { unlinkSync(join(dir, f)); removed++; } catch { /* 残っても良い */ } }
  } catch { /* 片付けられなくても止めない */ }
  return { wrote, removed };
}
