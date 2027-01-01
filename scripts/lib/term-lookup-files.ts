// scripts/lib/term-lookup-files.ts — 言葉の正本引きが読むコードのファイルの集め方（台帳 #2248 ①・fs だけ・DB 0・LLM 0）
//
// 2027-01-01 作業員W1: 読む所は app/lib・app/api（下の全部）・scripts（直下）・scripts/lib（下の全部）の .ts。
//   外す物: 試験（__tests__・*.test.ts）・使い捨て（scripts/tmp-*）・控え（.bak）・node_modules・. で始まる所。
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { CodeFile } from "./term-lookup";

export const TERM_CODE_DIRS: ReadonlyArray<{ dir: string; deep: boolean }> = [
  { dir: "app/lib", deep: true }, { dir: "app/api", deep: true }, { dir: "scripts", deep: false }, { dir: "scripts/lib", deep: true },
];
export const termFileSkipped = (rel: string): boolean =>
  /(^|\/)__tests__\//.test(rel) || /\.test\.ts$/.test(rel) || /^scripts\/tmp-/.test(rel) || /\.bak/.test(rel) || !/\.ts$/.test(rel);

/** root（repo の一番上）から読むファイルを集める（rel は / 区切り） */
export function termCodeFilesOf(root: string): CodeFile[] {
  const out: CodeFile[] = [];
  const walk = (rel: string, deep: boolean) => {
    let names: string[] = [];
    try { names = readdirSync(join(root, rel)); } catch { return; }
    for (const f of names) {
      if (f === "node_modules" || f.startsWith(".") || f === "__tests__") continue;
      const r = `${rel}/${f}`;
      let st; try { st = statSync(join(root, r)); } catch { continue; }
      if (st.isDirectory()) { if (deep) walk(r, true); continue; }
      if (termFileSkipped(r)) continue;
      try { out.push({ file: r, text: readFileSync(join(root, r), "utf8") }); } catch { /* 読めない */ }
    }
  };
  for (const d of TERM_CODE_DIRS) walk(d.dir, d.deep);
  return out;
}
