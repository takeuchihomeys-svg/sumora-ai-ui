// scripts/lib/disk-space.ts — 朝の1枚の「C ドライブの空き」と大きい置き場の大きさ（読むだけ・費用0・統括役の頼み 11/29）
// 2026-11-29 作業員L: C ドライブの空きが 3MB まで減り、台本が書けずに落ちた（Temp の7日より古い一時ファイルを消して 15.3GB に戻した）。
//   減る前に気付けるよう、空きの GB と大きい置き場（exam-cache・Temp\claude）の大きさを1行で出し、5GB を切ったら ⚠。
//   置き場の大きさは時間を決めて数える（既定 20秒・数え終わらなければ「◯GB 以上」）
import { statfsSync, readdirSync, lstatSync } from "node:fs";
import { join } from "node:path";

export const DISK_WARN_GB = 5;
const GB = 1024 ** 3;
export type DirSize = { label: string; bytes: number; complete: boolean } | { label: string; error: string };
export function freeBytesOf(path: string): number | null {
  try { const s = statfsSync(path); return Number(s.bavail) * Number(s.bsize); } catch { return null; }
}
/** フォルダの大きさ（シンボリックリンク・ジャンクションは辿らない・budgetMs を過ぎたら途中で止める） */
export function dirSizeOf(dir: string, budgetMs = 20_000, nowFn: () => number = Date.now): { bytes: number; complete: boolean } {
  const t0 = nowFn(); let bytes = 0; const stack = [dir];
  while (stack.length) {
    if (nowFn() - t0 > budgetMs) return { bytes, complete: false };
    const d = stack.pop()!;
    let names: string[]; try { names = readdirSync(d); } catch { continue; }
    for (const n of names) {
      const p = join(d, n);
      try { const st = lstatSync(p); if (st.isSymbolicLink()) continue; if (st.isDirectory()) stack.push(p); else bytes += st.size; } catch { /* 消えた物・読めない物は飛ばす */ }
    }
  }
  return { bytes, complete: true };
}
const gb = (b: number) => (b / GB).toFixed(1);
/** 朝の1枚の1行（純関数） */
export function diskLine(free: number | null, dirs: readonly DirSize[]): string {
  const freeTxt = free == null ? "読めない" : `${gb(free)}GB`;
  const warn = free != null && free < DISK_WARN_GB * GB ? `⚠ ${DISK_WARN_GB}GB を切った・` : "";
  const ds = dirs.map((d) => ("error" in d ? `${d.label} 読めない` : `${d.label} ${gb(d.bytes)}GB${d.complete ? "" : " 以上（数え途中）"}`)).join("・");
  return `- ${warn}C ドライブの空き ${freeTxt}${ds ? `｜大きい置き場: ${ds}` : ""}（11/29 に 3MB まで減って台本が落ちた）`;
}
