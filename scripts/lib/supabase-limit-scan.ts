/**
 * supabase の読みの 1,000行切れの関所（静的・純関数）
 *
 * 2026-12-24 作業員W1（KB 4dfe36db・統括役の頼み「戻らない関所を作る」）:
 *   PostgREST の max-rows は 1000。supabase-js の .limit(N>1000) と .range(0, 1999) のような
 *   1,000行を超える範囲は、エラー無しで 1,000行に切れる（11/28 に設計知見へ書いたのに 58文が残った＝決めが届いていない形）。
 *   ここでは scripts/ と app/ の .limit(1000超) と .range(a,b)（b-a+1>1000 の数の字）を数え、
 *   名簿（supabase-limit-allow.json・「ファイル|表」ごとの数）と今の数が違えば落とす。増えた＝直す／減った＝同じコミットで --tighten で名簿を下げる
 *   （12/24 統括役「下げていない時も落とす」: 直した人がその場で下げないと、同じファイル・同じ表に1つ書き足しても通る穴が残る）。
 *   直す時は scripts/lib/fetch-all-rows.ts の fetchAllRows（scripts）か app/lib/read-all-rows.ts の readRowsUpTo（app）で .range にする。
 *
 * 見る物: コメントは消して、文字の中身は空にしてから探す（コメントの「.limit(5000) は切れる」を数えない）。
 *   引数は数の字・ファイルの中の `NAME = 5000`（const・既定値）・`?? 5000`／`a ? 15 : 120` の大きい方まで読む。
 *   `N * 3` のような計算は読まない（数えない）。表は直前の .from("x")（間に ; が無い時）・見つからなければ "?"。
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

export type LimitSite = { file: string; line: number; table: string; n: number; kind: "limit" | "range" };
export type AllowList = Record<string, number>;
export const PG_MAX_ROWS = 1000;

/** コメントを空白に・文字列/テンプレート/正規表現の中身を空白にした「骨」（位置と改行は元と同じ） */
export function skeletonOf(src: string): { code: string; skel: string } {
  const n = src.length;
  const code = src.split("");
  const skel = src.split("");
  const blank = (arr: string[], i: number) => { if (arr[i] !== "\n" && arr[i] !== "\r") arr[i] = " "; };
  // mode の棚: "code"（tpl の ${ の中も code）/ "tpl"
  const stack: Array<{ mode: "code" | "tpl"; depth: number }> = [{ mode: "code", depth: 0 }];
  let i = 0;
  let lastSig = ""; // 直前の意味のある字（正規表現か割り算かの見分け）
  let lastWord = "";
  const regexAfter = new Set(["(", ",", "=", ":", "[", "!", "&", "|", "?", "{", "}", ";", "+", "-", "*", "%", "<", ">", "~", "^", ""]);
  const regexAfterWord = new Set(["return", "typeof", "case", "in", "of", "new", "delete", "void", "throw", "yield", "await"]);
  while (i < n) {
    const top = stack[stack.length - 1];
    const c = src[i];
    if (top.mode === "tpl") {
      if (c === "\\") { blank(skel, i); if (i + 1 < n) blank(skel, i + 1); i += 2; continue; }
      if (c === "`") { stack.pop(); lastSig = "`"; lastWord = ""; i++; continue; }
      if (c === "$" && src[i + 1] === "{") { stack.push({ mode: "code", depth: 0 }); i += 2; lastSig = "{"; lastWord = ""; continue; }
      blank(skel, i); i++; continue;
    }
    // code
    if (c === "/" && src[i + 1] === "/") {
      while (i < n && src[i] !== "\n") { blank(code, i); blank(skel, i); i++; }
      continue;
    }
    if (c === "/" && src[i + 1] === "*") {
      const end = src.indexOf("*/", i + 2);
      const stop = end < 0 ? n : end + 2;
      for (; i < stop; i++) { blank(code, i); blank(skel, i); }
      continue;
    }
    if (c === "'" || c === '"') {
      i++;
      while (i < n && src[i] !== c && src[i] !== "\n") { if (src[i] === "\\") { blank(skel, i); i++; } blank(skel, i); i++; }
      i++; lastSig = c; lastWord = ""; continue;
    }
    if (c === "`") { stack.push({ mode: "tpl", depth: 0 }); i++; continue; }
    if (c === "/" && (regexAfter.has(lastSig) || regexAfterWord.has(lastWord))) {
      // 正規表現の字
      i++;
      let inClass = false;
      while (i < n && src[i] !== "\n") {
        const d = src[i];
        if (d === "\\") { blank(skel, i); i++; blank(skel, i); i++; continue; }
        if (d === "[") inClass = true; else if (d === "]") inClass = false;
        else if (d === "/" && !inClass) break;
        blank(skel, i); i++;
      }
      i++;
      while (i < n && /[a-z]/i.test(src[i])) i++;
      lastSig = "/"; lastWord = ""; continue;
    }
    if (c === "{") top.depth++;
    if (c === "}") {
      if (top.depth === 0 && stack.length > 1) { stack.pop(); i++; continue; } // ${ … } の終わり→ tpl に戻る
      top.depth--;
    }
    if (/\s/.test(c)) { i++; continue; }
    if (/[A-Za-z_$0-9]/.test(c)) {
      let j = i; while (j < n && /[A-Za-z_$0-9]/.test(src[j])) j++;
      lastWord = src.slice(i, j); lastSig = "w"; i = j; continue;
    }
    lastSig = c; lastWord = ""; i++;
  }
  return { code: code.join(""), skel: skel.join("") };
}

const NUM = (s: string) => Number(s.replace(/_/g, ""));

/** ファイルの中の `NAME = 5000`／`NAME: number = 5000`（const・let・既定値）。同じ名が何度も出たら大きい方 */
export function numericNamesOf(skel: string, code: string = skel): Map<string, number> {
  const m = new Map<string, number>();
  const re = /(?<![.\w$])([A-Za-z_$][\w$]*)\s*(?::\s*number\s*)?=(?![=>])/g;
  for (const x of skel.matchAll(re)) {
    const eq = (x.index ?? 0) + x[0].length - 1;
    const prev = skel[eq - 1];
    if (prev === "=" || prev === "!" || prev === "<" || prev === ">") continue;
    // 右辺（深さ0の ; , 改行 ) まで）: `= 5000`／`= Math.min(5000, …)`／`= Number(arg("max", "2000")) || 2000` の上限・既定を読む
    let d = 0, k = eq + 1;
    for (; k < skel.length; k++) { const c = skel[k]; if ("([{".includes(c)) d++; else if (")]}".includes(c)) { if (d === 0) break; d--; } else if (d === 0 && (c === ";" || c === "," || c === "\n")) break; }
    const rhsSkel = skel.slice(eq + 1, k);
    if (/[*/]/.test(rhsSkel) || /\bDate\b|\bnew\b/.test(rhsSkel)) continue; // 計算・時刻は読まない
    const vals: number[] = [];
    for (const y of rhsSkel.matchAll(/(?<![\w$.])(\d[\d_]*)(?![\w.])/g)) vals.push(NUM(y[1]));
    for (const y of code.slice(eq + 1, k).matchAll(/(["'])(\d{1,7})\1/g)) vals.push(Number(y[2])); // arg("max", "2000") の既定
    if (!vals.length) continue;
    m.set(x[1], Math.max(m.get(x[1]) ?? 0, ...vals));
  }
  return m;
}

/** .limit( の引数（骨）を数にする。読めない（計算・関数の答え）は null */
export function limitArgValue(argSkel: string, names: Map<string, number>): number | null {
  const a = argSkel.trim();
  if (!a) return null;
  if (/[*/+]/.test(a.replace(/\?\?/g, ""))) return null; // 計算は読まない（N * 3 など）
  const vals: number[] = [];
  for (const x of a.matchAll(/(?<![\w$.])(\d[\d_]*)(?![\w.])/g)) vals.push(NUM(x[1]));
  for (const x of a.matchAll(/(?<![\w$.])([A-Za-z_$][\w$]*)(?![\w$(])/g)) { const v = names.get(x[1]); if (v != null) vals.push(v); }
  if (!vals.length) return null;
  // 一つの名だけ（.limit(limit)）・数の字だけ・?? の既定・三項の大きい方
  return Math.max(...vals);
}

const lineAt = (s: string, idx: number) => { let k = 1; for (let i = 0; i < idx; i++) if (s.charCodeAt(i) === 10) k++; return k; };

function closeParen(skel: string, open: number): number {
  let d = 0;
  for (let i = open; i < skel.length; i++) { const c = skel[i]; if (c === "(") d++; else if (c === ")") { d--; if (d === 0) return i; } }
  return -1;
}

function fromNameAt(code: string, skel: string, from: number): string {
  const m = /^\.from\(\s*(["'`])([^"'`]+)\1/.exec(code.slice(from, from + 200));
  if (m) return m[2];
  const v = /^\.from\(\s*([A-Za-z_$][\w$.]*)/.exec(skel.slice(from, from + 200));
  return v ? `?${v[1]}` : "?";
}

const IDC = /[A-Za-z0-9_$]/;
/** `base.not(..).limit(` の鎖の根の名（base）。`q().limit(` なら q。読めなければ null */
export function chainRootOf(skel: string, at: number): string | null {
  let p = at - 1;
  for (let guard = 0; guard < 200; guard++) {
    while (p >= 0 && /\s/.test(skel[p])) p--;
    if (p < 0) return null;
    if (skel[p] === ")") { // (…) を飛ばす
      let d = 0;
      for (; p >= 0; p--) { if (skel[p] === ")") d++; else if (skel[p] === "(") { d--; if (d === 0) break; } }
      p--;
      while (p >= 0 && /\s/.test(skel[p])) p--;
      if (p >= 0 && !IDC.test(skel[p])) return null; // (expr).limit の形
    }
    let e = p; while (p >= 0 && IDC.test(skel[p])) p--;
    const name = skel.slice(p + 1, e + 1);
    if (!name) return null;
    let q = p; while (q >= 0 && /\s/.test(skel[q])) q--;
    if (q >= 0 && skel[q] === ".") { p = q - 1; continue; } // まだ鎖の途中
    return name;
  }
  return null;
}

function tableBefore(code: string, skel: string, at: number): string {
  const from = skel.lastIndexOf(".from(", at);
  if (from >= 0 && at - from <= 4000 && !skel.slice(from, at).includes(";")) return fromNameAt(code, skel, from);
  // `let q = sb.from("t").select(..); if (..) q = q.eq(..); await q.limit(5000)` の形: 根の名の宣言から表を読む
  const root = chainRootOf(skel, at);
  if (!root) return "?";
  const decl = [...skel.slice(0, at).matchAll(new RegExp(`(?<![\\w$.])(?:let|const|var)\\s+${root.replace(/\$/g, "\\$")}\\s*(?::[^=]{1,80})?=`, "g"))].pop();
  if (!decl) return "?";
  const start = (decl.index ?? 0) + decl[0].length;
  const end = skel.indexOf(";", start);
  const f = skel.slice(start, end < 0 ? at : Math.min(end, at)).indexOf(".from(");
  return f >= 0 ? fromNameAt(code, skel, start + f) : "?";
}

/** 1つのファイルの .limit(1000超) と .range(a,b)（1000行超） */
export function findOverLimitReads(src: string, file: string): LimitSite[] {
  const { code, skel } = skeletonOf(src);
  const names = numericNamesOf(skel, code);
  const out: LimitSite[] = [];
  for (const x of skel.matchAll(/\.limit\s*\(/g)) {
    const open = (x.index ?? 0) + x[0].length - 1;
    const close = closeParen(skel, open);
    if (close < 0) continue;
    const v = limitArgValue(skel.slice(open + 1, close), names);
    if (v == null || v <= PG_MAX_ROWS) continue;
    out.push({ file, line: lineAt(src, x.index ?? 0), table: tableBefore(code, skel, x.index ?? 0), n: v, kind: "limit" });
  }
  for (const x of skel.matchAll(/\.range\s*\(\s*(\d[\d_]*)\s*,\s*(\d[\d_]*)\s*\)/g)) {
    const span = NUM(x[2]) - NUM(x[1]) + 1;
    if (span <= PG_MAX_ROWS) continue;
    out.push({ file, line: lineAt(src, x.index ?? 0), table: tableBefore(code, skel, x.index ?? 0), n: span, kind: "range" });
  }
  return out.sort((a, b) => a.line - b.line);
}

export const siteKeyOf = (s: Pick<LimitSite, "file" | "table">) => `${s.file}|${s.table}`;

export function countByKey(sites: ReadonlyArray<LimitSite>): AllowList {
  const m: AllowList = {};
  for (const s of sites) m[siteKeyOf(s)] = (m[siteKeyOf(s)] ?? 0) + 1;
  return Object.fromEntries(Object.entries(m).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

/** 名簿との比べ: grew＝名簿の外・名簿より多い／shrank＝名簿より少ない（名簿が古い）。どちらも落とす（guardVerdictOf） */
export function ratchetOf(sites: ReadonlyArray<LimitSite>, allow: AllowList): { grew: Array<{ key: string; allowed: number; actual: number; lines: number[] }>; shrank: Array<{ key: string; allowed: number; actual: number }> } {
  const actual = countByKey(sites);
  const grew = Object.entries(actual).filter(([k, v]) => v > (allow[k] ?? 0))
    .map(([key, v]) => ({ key, allowed: allow[key] ?? 0, actual: v, lines: sites.filter((s) => siteKeyOf(s) === key).map((s) => s.line) }));
  const shrank = Object.entries(allow).filter(([k, v]) => (actual[k] ?? 0) < v).map(([key, v]) => ({ key, allowed: v, actual: actual[key] ?? 0 }));
  return { grew, shrank };
}

/** 関所の判定（CLI と試験の正本）: 増えた・減ったのどちらかがあれば落とす */
export function guardVerdictOf(sites: ReadonlyArray<LimitSite>, allow: AllowList): { ok: boolean; grew: number; shrank: number; lines: string[] } {
  const { grew, shrank } = ratchetOf(sites, allow);
  const lines = [
    ...grew.map((g) => `✗ 増えた ${g.key}: 名簿 ${g.allowed} → 今 ${g.actual}（行 ${g.lines.join(",")}）→ fetchAllRows／readRowsUpTo で .range に直す`),
    ...shrank.map((s) => `✗ 減った ${s.key}: 名簿 ${s.allowed} → 今 ${s.actual} → npx tsx scripts/supabase-limit-guard.ts --tighten で名簿を下げてください（直したコミットに一緒に入れる）`),
  ];
  return { ok: grew.length === 0 && shrank.length === 0, grew: grew.length, shrank: shrank.length, lines };
}

/** 名簿を下げる（上げない・足さない）: 減らした後に書き直す時だけ使う */
export function tightenAllow(sites: ReadonlyArray<LimitSite>, allow: AllowList): AllowList {
  const actual = countByKey(sites);
  const out: AllowList = {};
  for (const [k, v] of Object.entries(allow)) { const a = Math.min(v, actual[k] ?? 0); if (a > 0) out[k] = a; }
  return out;
}

export const SCAN_DIRS = ["scripts", "app"] as const;
export const SCAN_EXT = /\.(ts|tsx|js|mjs|cjs)$/;
/** 数えない: 試験（文字で悪い例を持つ）・控え・node_modules・.next */
export const isScanTarget = (rel: string) => SCAN_EXT.test(rel) && !/(^|\/)(node_modules|\.next|__tests__)\//.test(rel) && !/\.test\.(ts|tsx|js)$/.test(rel) && !/\.bak/.test(rel);

/** 数える物: git に載ったファイル（git が無ければ scripts/ と app/ を全部）。載せていない手元の試しの字（tmp-・zz-）で落ちないため */
export function scanTargetsOf(root: string): string[] {
  try {
    const out = execFileSync("git", ["-C", root, "ls-files", "-z", "--", ...SCAN_DIRS], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    return out.split("\0").filter((r) => r && isScanTarget(r) && existsSync(join(root, r)));
  } catch {
    const files: string[] = [];
    const walk = (rel: string) => {
      for (const e of readdirSync(join(root, rel), { withFileTypes: true })) {
        const r = `${rel}/${e.name}`;
        if (e.isDirectory()) { if (e.name === "node_modules" || e.name === ".next" || e.name === "__tests__") continue; walk(r); continue; }
        if (isScanTarget(r)) files.push(r);
      }
    };
    for (const d of SCAN_DIRS) if (existsSync(join(root, d))) walk(d);
    return files;
  }
}

/** scripts/ と app/ を全部読む（root＝倉庫の根） */
export function scanRepo(root: string, files: ReadonlyArray<string> = scanTargetsOf(root)): LimitSite[] {
  const out: LimitSite[] = [];
  for (const r of files) out.push(...findOverLimitReads(readFileSync(join(root, r), "utf8"), r));
  return out;
}
