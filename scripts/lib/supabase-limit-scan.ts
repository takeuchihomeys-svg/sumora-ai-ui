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
 *
 * 2026-12-24 作業員W1（統括役の頼み「関所を正本に」）: 2つ目の種類「頁なし」（kind: "nolimit"）。
 *   limit も range も無い select も、PostgREST の max-rows で 1,000行に静かに切れる。
 *   これまで hazard-audit (b) が別に数えていた（コメントを消さない・定数を読まない・前日の控えの本文の頭90字で比べる）ので、
 *   数え方をここ1つにした。hazard-audit (b) は、この関所の結果を1行で出すだけ。
 *   まずは大きな10表（NOLIMIT_TABLES・hazard-audit の BIG_TABLES と同じ）だけ数える。
 *   名簿の鍵は「ファイル|表|頁なし」で、1000超（ファイル|表）とは別に増減を見る（片方が増えて片方が減ったのを打ち消さない）。
 *   頁があるとみなす物: 鎖に .range・.limit・.single・.maybeSingle・head: true・.eq("id"|"message_id"|"conversation_id"|"src")・.in("id"|"message_id"|"conversation_id")。
 *   分けた書き方（`let q = sb.from(..)…; q = q.eq(..); await q.range(..)`・`const base = () => sb.from(..)`）は、
 *   後でその名の鎖に .range などが付けば頁ありとみなす。
 *
 * 2026-12-25 作業員W2（統括役 12/25 19時の決め「limit-guard は .limit(1000) ちょうども数える」・e3fef9397 の続き）: 3つ目の種類「1000ちょうど」（kind: "limit1000"）。
 *   .limit(1000) ちょうど（定数・既定の大きい方が 1000 の物も）は、表か条件の行が 1,000 を超えた日から黙って切れる（12/25 台帳の開いた行 1,078 で 78行が落ちていた）。
 *   1000超と同じ数え方（コメント・文字は数えない・計算は読まない）で、名簿の鍵は「ファイル|表|1000ちょうど」（1000超・頁なしと別に増減を見る）。
 *   名簿には 12/25 の今の場所を1回だけ足した（数え始めの土台・以後は足さない＝新しく書いたら関所で落ちる・直したら --tighten で下げる）。
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

export type LimitSite = { file: string; line: number; table: string; n: number; kind: "limit" | "range" | "nolimit" | "limit1000" };
export type AllowList = Record<string, number>;
export const PG_MAX_ROWS = 1000;
/** 頁なしを数える大きな表（12/24 は hazard-audit の BIG_TABLES と同じ10表から） */
export const NOLIMIT_TABLES: ReadonlyArray<string> = ["messages", "ai_reply_examples", "aix_usage_logs", "llm_usage_logs", "conversations", "deal_outcomes", "property_customers", "system_design_thinking", "line_watch_turns", "brain_judgments"];
/** 名簿の鍵の後ろに付ける印（「ファイル|表|頁なし」） */
export const NOLIMIT_KEY = "頁なし";
/** 名簿の鍵の後ろに付ける印（「ファイル|表|1000ちょうど」・2026-12-25 W2） */
export const LIMIT1000_KEY = "1000ちょうど";
/** 名簿のファイル（倉庫の根からの位置） */
export const ALLOW_REL = "scripts/lib/supabase-limit-allow.json";
/** 名簿を読む（無い・壊れていれば null） */
export function readAllowList(root: string): AllowList | null {
  try { return (JSON.parse(readFileSync(join(root, ALLOW_REL), "utf8")) as { sites?: AllowList }).sites ?? null; } catch { return null; }
}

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
/** `base.not(..).limit(` の鎖の根（名と、その名の始まりの位置）。`q().limit(` なら q。読めなければ null */
export function chainRootAt(skel: string, at: number): { name: string; start: number } | null {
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
    return { name, start: p + 1 };
  }
  return null;
}
/** `base.not(..).limit(` の鎖の根の名（base）。`q().limit(` なら q。読めなければ null */
export function chainRootOf(skel: string, at: number): string | null {
  return chainRootAt(skel, at)?.name ?? null;
}

/** `.from(` から鎖の終わり（深さ0の ; , か、閉じ括弧か、次の行が . で続かない改行）の位置 */
export function chainEndOf(skel: string, from: number): number {
  let d = 0;
  for (let i = from; i < skel.length; i++) {
    const c = skel[i];
    if (c === "(" || c === "[" || c === "{") d++;
    else if (c === ")" || c === "]" || c === "}") { if (d === 0) return i; d--; }
    else if (d === 0 && (c === ";" || c === ",")) return i;
    else if (d === 0 && c === "\n") {
      let k = i + 1;
      while (k < skel.length && /\s/.test(skel[k])) k++;
      if (!(skel[k] === "." || (skel[k] === "?" && skel[k + 1] === "."))) return i;
    }
  }
  return skel.length;
}

/** 頁があるとみなす鎖（骨と、コメントだけ消した字の同じ所） */
const PAGED_SKEL = /\.(?:range|limit|single|maybeSingle)\s*\(|\bhead\s*:\s*true\b/;
const PAGED_CODE = /\.eq\s*\(\s*["'`](?:id|message_id|conversation_id|src)["'`]|\.in\s*\(\s*["'`](?:id|message_id|conversation_id)["'`]/;
/** 鎖をそのまま名に入れる形（`let q = `・`const base = () => `・`q = `）の名。await を挟む・分割代入は null */
function assignedNameBefore(skel: string, start: number): string | null {
  const before = skel.slice(Math.max(0, start - 240), start);
  const m = /(?<![\w$.])([A-Za-z_$][\w$]*)\s*(?::[^=;\n]{1,80})?(?<![=!<>])=(?![=>])\s*(?:(?:async\s*)?(?:\([^()]*\)|[A-Za-z_$][\w$]*)\s*(?::[^=;\n]{1,60})?=>\s*)?$/.exec(before);
  return m ? m[1] : null;
}

/** 鎖が括弧の中で終わった後に、外で .range などが付くか（`(c ? sb.from(..) : sb.from(..)).order(..).limit(1)`・`filter(sb.from(..)).range(..)`）。外へ3段まで */
function tailPaged(skel: string, end: number): boolean {
  let pos = end;
  for (let level = 0; level < 3; level++) {
    let d = 0, close = -1;
    for (let i = pos; i < skel.length; i++) {
      const c = skel[i];
      if (c === "(" || c === "[" || c === "{") d++;
      else if (c === ")" || c === "]" || c === "}") { if (d === 0) { close = i; break; } d--; }
      else if (d === 0 && c === ";") return false;
    }
    if (close < 0 || skel[close] !== ")") return false;
    let k = close + 1;
    while (k < skel.length && /\s/.test(skel[k])) k++;
    if (skel[k] === ".") { const e = chainEndOf(skel, k); if (PAGED_SKEL.test(skel.slice(k, e))) return true; pos = e; }
    else pos = close + 1;
  }
  return false;
}

/** pos を含む { } の塊の終わり（閉じの } の位置・無ければ終わり） */
function blockEndOf(skel: string, pos: number): number {
  let d = 0;
  for (let i = pos; i < skel.length; i++) {
    const c = skel[i];
    if (c === "{") d++;
    else if (c === "}") { if (d === 0) return i; d--; }
  }
  return skel.length;
}

/** 名に入れた鎖が、同じ塊の中で後から頁つきで読まれるか: その名を根にした .range など、
 *  または根の読めない `(p ? q.order(..) : q).range(a, b)` で、同じ文（前の ; から）にその名がある */
function deferredPaged(skel: string, name: string, end: number): boolean {
  const stop = blockEndOf(skel, end);
  const nameRe = new RegExp(`(?<![\\w$.])${name.replace(/\$/g, "\\$")}(?![\\w$])`);
  const re = /\.(?:range|limit|single|maybeSingle)\s*\(/g;
  re.lastIndex = end;
  for (let y = re.exec(skel); y && y.index < stop; y = re.exec(skel)) {
    const r0 = chainRootOf(skel, y.index);
    const root = r0 && /^(?:return|await|typeof|void|yield|case|in|of|new|delete|throw)$/.test(r0) ? null : r0; // `return (p ? q : q).range(` の根は読めない扱い
    if (root === name) return true;
    if (root === null && nameRe.test(skel.slice(Math.max(skel.lastIndexOf(";", y.index), end), y.index))) return true;
  }
  return false;
}

/** 三項の枝の鎖を入れる名: `const X = cond ? <鎖> : …`・`const X = cond ? … : <鎖>` の X（条件は名・点・!・括弧・&& など＝ = ? : ; { } を含まない物だけ）。
 *  12/24 W1: prefix-warm-server の lastRealQ（三項の枝に入れて後で .order(..).limit(1)）を頁なしと数えていた */
function ternaryBranchName(skel: string, p: number): string | null {
  let i = p - 1;
  while (i >= 0 && /\s/.test(skel[i])) i--;
  const isQ = (k: number) => skel[k] === "?" && skel[k + 1] !== "." && skel[k + 1] !== "?" && skel[k - 1] !== "?";
  if (skel[i] === ":") { // 対の ? を同じ深さで戻って探す
    let d = 0;
    for (i--; i >= 0; i--) {
      const c = skel[i];
      if (c === ")" || c === "]" || c === "}") d++;
      else if (c === "(" || c === "[" || c === "{") { if (d === 0) return null; d--; }
      else if (d === 0 && c === ";") return null;
      else if (d === 0 && isQ(i)) break;
    }
    if (i < 0) return null;
  } else if (!isQ(i)) return null;
  const before = skel.slice(Math.max(0, i - 240), i + 1);
  const m = /(?<![\w$.])([A-Za-z_$][\w$]*)\s*(?::[^=;\n]{1,80})?(?<![=!<>])=(?![=>])\s*[^;=?:{}]{1,160}\?$/.exec(before);
  return m ? m[1] : null;
}

/** 名に入れた鎖を、すぐ呼ぶ矢印の関数（`(() => { const q = sb.from(..); …; return c ? q.like(..) : q; })()`）が返し、その呼びの値を入れた名。
 *  12/24 W1: prefix-warm-server の lastRealQ の else の枝（後で .order(..).limit(1)）。返す文にその名が無い・すぐ呼ばない時は null */
function iifeReturnedName(skel: string, name: string, end: number): { name: string; end: number } | null {
  const stop = blockEndOf(skel, end);
  if (stop >= skel.length) return null;
  const nameRe = new RegExp(`(?<![\\w$.])${name.replace(/\$/g, "\\$")}(?![\\w$])`);
  const body = skel.slice(end, stop);
  if (![...body.matchAll(/\breturn\b[^;]*/g)].some((r) => nameRe.test(r[0]))) return null;
  const call = /^\s*\)\s*\(\s*\)/.exec(skel.slice(stop + 1));
  if (!call) return null;
  let d = 0, open = -1;
  for (let k = stop; k >= 0; k--) { const c = skel[k]; if (c === "}") d++; else if (c === "{") { d--; if (d === 0) { open = k; break; } } }
  if (open < 0) return null;
  const head = /\(\s*(?:async\s*)?\(\s*\)\s*=>\s*$/.exec(skel.slice(Math.max(0, open - 40), open));
  if (!head) return null;
  const start = open - (skel.slice(Math.max(0, open - 40), open).length - head.index);
  const outer = ternaryBranchName(skel, start) ?? assignedNameBefore(skel, start);
  return outer ? { name: outer, end: stop + 1 + call[0].length } : null;
}

/** 1つのファイルの頁なし（大きな表の limit も range も無い select）。行は .from の行 */
export function findNoLimitReads(src: string, file: string, tables: ReadonlyArray<string> = NOLIMIT_TABLES): LimitSite[] {
  const { code, skel } = skeletonOf(src);
  const want = new Set(tables);
  const out: LimitSite[] = [];
  for (const x of skel.matchAll(/\.from\(/g)) {
    const from = x.index ?? 0;
    const table = fromNameAt(code, skel, from);
    if (!want.has(table)) continue;
    const end = chainEndOf(skel, from + x[0].length - 1); // `.from(` の ( から（その ( と ) で深さ0に戻る）
    const chainSkel = skel.slice(from, end), chainCode = code.slice(from, end);
    if (!/\.select\s*\(/.test(chainSkel) || /\.(?:insert|update|upsert|delete)\s*\(/.test(chainSkel)) continue;
    if (PAGED_SKEL.test(chainSkel) || PAGED_CODE.test(chainCode)) continue;
    if (tailPaged(skel, end)) continue;
    // 分けた書き方: 名に入れた鎖は、同じ塊の中で後からその名の鎖に .range などが付けば頁あり
    const root = chainRootAt(skel, from);
    const name = root ? assignedNameBefore(skel, root.start) : null;
    if (name && deferredPaged(skel, name, end)) continue;
    // 三項の枝に入れた鎖（const X = c ? sb.from(..) : …; X.order(..).limit(1)）・すぐ呼ぶ関数が返す鎖（X = c ? … : (() => { const q = sb.from(..); return q; })()）
    const tern = root && !name ? ternaryBranchName(skel, root.start) : null;
    if (tern && deferredPaged(skel, tern, end)) continue;
    const iife = name ? iifeReturnedName(skel, name, end) : null;
    if (iife && deferredPaged(skel, iife.name, iife.end)) continue;
    out.push({ file, line: lineAt(src, from), table, n: 0, kind: "nolimit" });
  }
  return out;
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

/** 1つのファイルの .limit(1000超) と .range(a,b)（1000行超）と .limit(1000) ちょうど（kind limit1000） */
export function findOverLimitReads(src: string, file: string): LimitSite[] {
  const { code, skel } = skeletonOf(src);
  const names = numericNamesOf(skel, code);
  const out: LimitSite[] = [];
  for (const x of skel.matchAll(/\.limit\s*\(/g)) {
    const open = (x.index ?? 0) + x[0].length - 1;
    const close = closeParen(skel, open);
    if (close < 0) continue;
    const v = limitArgValue(skel.slice(open + 1, close), names);
    if (v == null || v < PG_MAX_ROWS) continue;
    out.push({ file, line: lineAt(src, x.index ?? 0), table: tableBefore(code, skel, x.index ?? 0), n: v, kind: v === PG_MAX_ROWS ? "limit1000" : "limit" });
  }
  for (const x of skel.matchAll(/\.range\s*\(\s*(\d[\d_]*)\s*,\s*(\d[\d_]*)\s*\)/g)) {
    const span = NUM(x[2]) - NUM(x[1]) + 1;
    if (span <= PG_MAX_ROWS) continue;
    out.push({ file, line: lineAt(src, x.index ?? 0), table: tableBefore(code, skel, x.index ?? 0), n: span, kind: "range" });
  }
  return out.sort((a, b) => a.line - b.line);
}

/** 名簿の鍵: 1000超は「ファイル|表」（12/24 の名簿のまま）・頁なしは「ファイル|表|頁なし」・1000ちょうどは「ファイル|表|1000ちょうど」 */
export const siteKeyOf = (s: Pick<LimitSite, "file" | "table"> & { kind?: LimitSite["kind"] }) => (s.kind === "nolimit" ? `${s.file}|${s.table}|${NOLIMIT_KEY}` : s.kind === "limit1000" ? `${s.file}|${s.table}|${LIMIT1000_KEY}` : `${s.file}|${s.table}`);
/** 種類ごとの数（1000超・頁なし・1000ちょうど） */
export function kindCountsOf(sites: ReadonlyArray<LimitSite>): { over: number; nolimit: number; at1000: number } {
  const nolimit = sites.filter((s) => s.kind === "nolimit").length, at1000 = sites.filter((s) => s.kind === "limit1000").length;
  return { over: sites.length - nolimit - at1000, nolimit, at1000 };
}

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

/** hazard-audit (b) の1行（12/24 統括役「関所を正本に」）: hazard-audit は数えず、関所の結果（名簿どおりか・増えた・減った）をこの1行で出す。
 *  前は大きな10表を本文の頭700字で見て（コメントの中の .limit も数え・定数や分けた書き方を読まず）、前日の控えの本文の頭90字と比べていた（読みの文を直すだけで「新」に数えた）。
 *  今は関所の結果（名簿どおりか・増えた・減った）を1行で出すだけ。名簿が読めなければ ok は null（？） */
export function limitGuardCheck(sites: ReadonlyArray<LimitSite>, allow: AllowList | null): { ok: boolean | null; line: string; detail: string[] } {
  const { over, nolimit: nol, at1000 } = kindCountsOf(sites);
  if (!allow) return { ok: null, line: `1,000行切れの読み（関所 supabase-limit-guard）: 名簿が読めない・1000超 ${over}・頁なし ${nol}・1000ちょうど ${at1000}`, detail: [] };
  const v = guardVerdictOf(sites, allow);
  return { ok: v.ok, line: `1,000行切れの読み（関所 supabase-limit-guard）: ${v.ok ? "名簿どおり" : "名簿と違う"}・1000超 ${over}・頁なし ${nol}・1000ちょうど ${at1000}（増えた ${v.grew}・減った ${v.shrank}）`, detail: v.lines.slice(0, 30) };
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

/** scripts/ と app/ を全部読む（root＝倉庫の根）・1000超と頁なしの両方 */
export function scanRepo(root: string, files: ReadonlyArray<string> = scanTargetsOf(root)): LimitSite[] {
  const out: LimitSite[] = [];
  for (const r of files) { const src = readFileSync(join(root, r), "utf8"); out.push(...findOverLimitReads(src, r), ...findNoLimitReads(src, r)); }
  return out;
}
