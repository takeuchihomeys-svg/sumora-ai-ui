// scripts/lib/env-default-reads.ts — 同じ env の名前を、ファイルごとに逆の既定で読んでいる所を数える（純関数・LLM なし・2026-12-27 作業員W1）
//
// 台帳 #598（柱6）・統括役 12/27 7時台「b に、根本の点検の③（同じ型を全件で数えて仕組みごと直す）として1つ足してください」:
//   override-demote.ts の ackCMaterialOn は ACK_AFTER_PROMISE_REPLY を「off でなければ入れる」（!off）、ack-exhausted-reply.ts は「on の時だけ」（=== "on"）で読み、
//   env が無い本番では退役した決定 C の1文と 10/21 A2 の1文が同じ行に並んだ。同じ名前を逆の既定で読む所は、env を置かない限り片方ずつ逆に動く。
// 読みの型（1行の中だけを見る・コメントの行は見ない）:
//   compare  … (env.X ?? "").trim().toLowerCase() === "on"（＝無い時は off）／ !== "off"（＝無い時は on）。値 on/true/1/yes は既定 off、off/false/0/no は既定 on
//   fallback … env.X ?? "on"（無い時の値がそのまま既定）
//   list     … ["on","all"].includes(env.X …)（off が入らなければ既定 off・off が入れば既定 on）
//   helper   … 同じファイルの const off = (k: string) => (env[k] ?? "")… === "off" のような口と、その呼び出し off("X")
//   staged   … stagedOn／stagedOnGlobal("X", env, STAGE_ALL|{kind:"all"})＝既定 on・それ以外（第3引数なし・STAGE_OFF）＝既定 off・三項は数えない。
//              画面と兼ねる部品の g("X", env, { kind: "off" })（globalThis.__switchStagedOn）も段の表の読み＝同じファイルの env の読みは表が無い所の控え
//   value_helper … 値を受ける口 const offOf = (v?: string) => (v ?? "")… === "off"／export function isOffSwitch(v) と、その呼び出し !offOf(env.X)（他のファイルの口は import した物だけ）
//   var      … const v = (env.X ?? "").trim().toLowerCase(); の後（同じ行の残りと次の8行）の v === "on"／v !== "off"。on と off の両方を比べる3通りの形は、
//              その後の return true／false（無い時の答え）で決める。決まらない物は数えない
// 逆の既定＝同じ名前に既定 on の読みと既定 off の読みがあり、別々のファイルにある物。
export type Polarity = "on_default" | "off_default";
export type ReadForm = "compare" | "fallback" | "list" | "helper" | "staged" | "var" | "value_helper";
export type EnvRead = { name: string; polarity: Polarity; file: string; line: number; form: ReadForm };
export type Mismatch = { name: string; reads: number; onFiles: string[]; offFiles: string[]; forms: ReadForm[] };

const N = "([A-Z][A-Z0-9_]{2,})";
const ON_V = new Set(["on", "true", "1", "yes", "all"]);
const OFF_V = new Set(["off", "false", "0", "no"]);

/** 比べる値から既定（=== "on" と !== "on" はどちらも「無い時は off」・"off" はどちらも「無い時は on」） */
export function polarityOfCompare(v: string): Polarity | null {
  const x = v.trim().toLowerCase();
  if (ON_V.has(x)) return "off_default";
  if (OFF_V.has(x)) return "on_default";
  return null;
}
/** 無い時の値（?? "on"）から既定 */
export function polarityOfFallback(v: string): Polarity | null {
  const x = v.trim().toLowerCase();
  if (ON_V.has(x)) return "on_default";
  if (OFF_V.has(x)) return "off_default";
  return null;
}

const ACCESS = new RegExp(String.raw`(?:\bprocess\.env|\benv|\b\w+\.env|\be)\s*(?:\?\.|\.)\s*${N}\b|(?:\bprocess\.env|\benv|\b\w+\.env|\be)\s*(?:\?\.)?\[\s*["']${N}["']\s*\]`, "g");
const isCommentLine = (l: string) => /^\s*(\/\/|\*|\/\*)/.test(l);

/** 値を受ける口（const on = (v?: string) => (v ?? "")… === "on"／function isOffSwitch(v: string | undefined): boolean { … }）。名前 → 既定 */
export function valueHelpersOf(src: string, exportedOnly = false): Map<string, Polarity> {
  const out = new Map<string, Polarity>();
  const A = /(export\s+)?const\s+(\w+)\s*=\s*\(\s*(\w+)\s*\??\s*(?::\s*[^)=]+)?\)\s*(?::\s*boolean\s*)?=>\s*([^\n]{0,240})/g;
  const F = /(export\s+)?function\s+(\w+)\s*\(\s*(\w+)\s*\??\s*:\s*string[^),]*\)\s*:\s*boolean\s*\{([\s\S]{0,300}?)\n?\}/g;
  for (const re of [A, F]) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(src))) {
      if (exportedOnly && !m[1]) continue;
      const v = m[3], body = m[4];
      if (new RegExp(String.raw`\[\s*${v}\s*\]`).test(body)) continue; // env[k] の口（名前を受ける）は helper で見る
      if (!new RegExp(String.raw`(?:\(\s*|String\(\s*)${v}\s*(?:\?\?|\|\||\))`).test(body)) continue;
      const vals = [...body.matchAll(/(?:===|!==|==|!=)\s*["'](\w+)["']/g)].map((x) => x[1].toLowerCase());
      const hasOn = vals.some((x) => ON_V.has(x)), hasOff = vals.some((x) => OFF_V.has(x));
      if (hasOn !== hasOff) out.set(m[2], hasOn ? "off_default" : "on_default");
    }
  }
  return out;
}

/** 1つのファイルの読み（コメントの行は見ない）。imported＝他のファイルから import した値の口 */
export function envReadsOf(src: string, file: string, imported: ReadonlyMap<string, Polarity> = new Map()): EnvRead[] {
  const out: EnvRead[] = [];
  const lines = src.replace(/\r\n/g, "\n").split("\n");
  // helper: const off = (k: string) => (env[k] ?? "")… === "off"／function isOn(k: string…) { return (env[k] ?? "")… === "on" }
  const helpers = new Map<string, Polarity>();
  const HA = /const\s+(\w+)\s*=\s*\(\s*(\w+)\s*(?::\s*string)?\s*\)\s*(?::\s*boolean\s*)?=>\s*([^\n]{0,220})/g;
  const HF = /function\s+(\w+)\s*\(\s*(\w+)\s*(?::\s*string)?[^)]*\)[^{\n]*\{\s*return\s+([^\n]{0,220})/g;
  for (const re of [HA, HF]) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(src))) {
      const body = m[3]; const k = m[2];
      const r = new RegExp(String.raw`\[\s*${k}\s*\][^;\n]{0,80}?(?:===|!==|==|!=)\s*["'](\w+)["']`).exec(body);
      const p = r ? polarityOfCompare(r[1]) : null;
      if (p) helpers.set(m[1], p);
    }
  }
  const vhs = new Map<string, Polarity>([...imported, ...valueHelpersOf(src)]);
  lines.forEach((l, i) => {
    if (isCommentLine(l)) return;
    const viaHelper = new Set<string>(); // 値の口で数えた名前（同じ行の比べで二重に数えない）
    for (const [h, p] of vhs) {
      const re = new RegExp(String.raw`(?<![\w.])${h}\(\s*(?:\(\s*)?(?:process\.env|env|\w+\.env|e)\s*(?:\?\.|\.)\s*${N}\b`, "g");
      let c: RegExpExecArray | null;
      while ((c = re.exec(l))) { out.push({ name: c[1], polarity: p, file, line: i + 1, form: "value_helper" }); viaHelper.add(c[1]); }
    }
    ACCESS.lastIndex = 0;
    let m: RegExpExecArray | null;
    const seen = new Set<string>();
    while ((m = ACCESS.exec(l))) {
      const name = m[1] ?? m[2]; if (!name || seen.has(name)) continue;
      if (viaHelper.has(name)) { seen.add(name); continue; }
      const after = l.slice(m.index + m[0].length);
      const before = l.slice(Math.max(0, m.index - 60), m.index);
      let p: Polarity | null = null; let form: ReadForm = "compare";
      const fb = /^\s*\)?\s*\?\?\s*["'](\w+)["']/.exec(after);
      if (fb && polarityOfFallback(fb[1]) && !/^\s*\)?\s*\?\?\s*["']["']/.test(after)) { p = polarityOfFallback(fb[1]); form = "fallback"; }
      if (!p) {
        const li = /\[\s*((?:["']\w+["']\s*,?\s*)+)\]\s*\.includes\(\s*[^)]*$/.exec(before);
        if (li) { const vs = li[1].match(/\w+/g) ?? []; p = vs.some((v) => OFF_V.has(v.toLowerCase())) ? "on_default" : vs.some((v) => ON_V.has(v.toLowerCase())) ? "off_default" : null; form = "list"; }
      }
      if (!p) {
        // 次の読み・&&・||・; の手前までの窓で比べる値を探す
        let win = after.slice(0, 120);
        const cut = win.search(/&&|\|\||;|\benv\s*(?:\?\.|\.|\[)|process\.env/);
        if (cut >= 0) win = win.slice(0, cut);
        const c = /(?:===|!==|==|!=)\s*["'](\w+)["']/.exec(win);
        if (c) { p = polarityOfCompare(c[1]); form = "compare"; }
        else if (!/;/.test(after)) { const nx = /^\s*(?:===|!==)\s*["'](\w+)["']/.exec(lines[i + 1] ?? ""); if (nx) { p = polarityOfCompare(nx[1]); form = "compare"; } }
      }
      if (!p) {
        const am = /(?:const|let|var)\s+(\w+)\s*(?::[^=]+)?=\s*(?:String\()?\(?\s*$/.exec(l.slice(0, m.index));
        if (am && /^\s*(?:\?\?|\|\|)\s*["']["']/.test(after)) { p = varPolarity(am[1], [l.slice(m.index + m[0].length).replace(/^[^;]*;?/, ""), ...blockAfter(lines, i, am[1])].join("\n")); form = "var"; }
      }
      if (p) { out.push({ name, polarity: p, file, line: i + 1, form }); seen.add(name); }
    }
    for (const [h, p] of helpers) {
      const re = new RegExp(String.raw`(?<![\w.])${h}\(\s*["']${N}["']\s*[,)]`, "g");
      let c: RegExpExecArray | null;
      while ((c = re.exec(l))) out.push({ name: c[1], polarity: p, file, line: i + 1, form: "helper" });
    }
    // 段の表の口（stagedOn／stagedOnGlobal／画面と兼ねる部品の globalThis.__switchStagedOn の g("X", env, { kind })）
    const st = new RegExp(String.raw`(?:\bstagedOn(?:Global)?|(?<![\w.])\w+(?=\(\s*["'][A-Z][A-Z0-9_]{2,}["']\s*,\s*[^,()]+,\s*\{\s*kind:))\(\s*["']${N}["']([^)]*)\)`, "g");
    let s: RegExpExecArray | null;
    while ((s = st.exec(l))) {
      const args = s[2] ?? "";
      if (/\?/.test(args)) continue; // 三項（家族ごとの既定）は数えない
      out.push({ name: s[1], polarity: /STAGE_ALL|kind:\s*["']all["']/.test(args) ? "on_default" : "off_default", file, line: i + 1, form: "staged" });
    }
  });
  return out;
}

/** 読みの行の後の8行のうち、同じ関数の中だけ（閉じの } だけの行・次の function・同じ名前の宣言の手前まで） */
export function blockAfter(lines: readonly string[], i: number, v: string): string[] {
  const out: string[] = [];
  const redecl = new RegExp(String.raw`\b(?:const|let|var)\s+${v}\b`);
  for (const l of lines.slice(i + 1, i + 9)) {
    if (/^\s*}\s*;?\s*$/.test(l) || /^\s*(?:export\s+)?(?:async\s+)?function\b/.test(l) || redecl.test(l)) break;
    out.push(l);
  }
  return out;
}
/** const v = (env.X ?? "")… の後の v の比べから既定（決まらない時は null） */
export function varPolarity(v: string, rest: string): Polarity | null {
  const re = new RegExp(String.raw`\b${v}\s*(?:===|!==|==|!=)\s*["'](\w+)["']`, "g");
  const vals: string[] = []; let m: RegExpExecArray | null; let lastAt = -1;
  while ((m = re.exec(rest))) { vals.push(m[1].toLowerCase()); lastAt = m.index + m[0].length; }
  if (!vals.length) return null;
  const hasOn = vals.some((x) => ON_V.has(x)), hasOff = vals.some((x) => OFF_V.has(x));
  if (hasOn && !hasOff) return "off_default";
  if (hasOff && !hasOn) return "on_default";
  if (!hasOn && !hasOff) return null;
  // 3通り（on も off も比べる）: 比べの後の最初の return true／false が無い時の答え
  const tail = rest.slice(lastAt); const semi = tail.indexOf(";"); // 最後の比べの文（if (v === "on") return true;）の答えは飛ばす
  const r = /\breturn\s+(true|false)\b/.exec(semi >= 0 ? tail.slice(semi + 1) : tail);
  return r ? (r[1] === "true" ? "on_default" : "off_default") : null;
}

/** import { a, b as c } from "./x" の名前（手元の名前 → 元の名前・どの部品か） */
export function importsOf(src: string): Array<{ local: string; orig: string; mod: string }> {
  const out: Array<{ local: string; orig: string; mod: string }> = [];
  for (const m of src.matchAll(/import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*["']([^"']+)["']/g)) {
    const mod = m[2].replace(/^.*\//, "").replace(/\.tsx?$/, "");
    for (const part of m[1].split(",")) {
      const x = part.trim().replace(/^type\s+/, ""); if (!x) continue;
      const [orig, local] = x.split(/\s+as\s+/).map((y) => y.trim());
      out.push({ local: local || orig, orig, mod });
    }
  }
  return out;
}

/** 同じ名前を別々のファイルで逆の既定で読む物（読みの多い順） */
export function mismatchesOf(reads: readonly EnvRead[]): Mismatch[] {
  const by = new Map<string, EnvRead[]>();
  for (const r of reads) { if (!by.has(r.name)) by.set(r.name, []); by.get(r.name)!.push(r); }
  const out: Mismatch[] = [];
  for (const [name, rs] of by) {
    const onFiles = [...new Set(rs.filter((r) => r.polarity === "on_default").map((r) => r.file))].sort();
    const offFiles = [...new Set(rs.filter((r) => r.polarity === "off_default").map((r) => r.file))].sort();
    if (!onFiles.length || !offFiles.length) continue;
    if (new Set([...onFiles, ...offFiles]).size < 2) continue; // 1つのファイルの中だけの物は数えない（別の表で見る）
    out.push({ name, reads: rs.length, onFiles, offFiles, forms: [...new Set(rs.map((r) => r.form))].sort() as ReadForm[] });
  }
  return out.sort((a, b) => b.reads - a.reads || a.name.localeCompare(b.name));
}

export type StagedRawSplit = { name: string; stagedFiles: string[]; rawFiles: string[]; rawPolarity: Polarity[] };
/** 同じ名前を、段の表で読む所（stagedOn）と env だけで読む所が別々のファイルで読む物。段の表の on は env だけの読みに届かない */
export function stagedRawSplitsOf(reads: readonly EnvRead[]): StagedRawSplit[] {
  const by = new Map<string, EnvRead[]>();
  for (const r of reads) { if (!by.has(r.name)) by.set(r.name, []); by.get(r.name)!.push(r); }
  const out: StagedRawSplit[] = [];
  for (const [name, rs] of by) {
    const sf = [...new Set(rs.filter((r) => r.form === "staged").map((r) => r.file))].sort();
    const rf = [...new Set(rs.filter((r) => r.form !== "staged").map((r) => r.file))].filter((x) => !sf.includes(x)).sort();
    if (!sf.length || !rf.length) continue;
    out.push({ name, stagedFiles: sf, rawFiles: rf, rawPolarity: [...new Set(rs.filter((r) => r.form !== "staged" && rf.includes(r.file)).map((r) => r.polarity))].sort() as Polarity[] });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}
/** 段の表の段と env だけの読みが本番で食い違うか（表が all／一部なのに env だけは既定 off・表が off なのに env だけは既定 on） */
export function stageRawClash(stage: string | null | undefined, rawPolarity: readonly Polarity[], envValue: string | undefined): boolean {
  if (!stage) return false;
  const v = (envValue ?? "").trim().toLowerCase();
  const rawOn = (p: Polarity) => (ON_V.has(v) ? true : OFF_V.has(v) ? false : p === "on_default");
  const st = stage.trim().toLowerCase();
  const tableOn = st !== "off";
  return rawPolarity.some((p) => rawOn(p) !== tableOn);
}

/** 同じ行で、段の表の口（g("X", env, { kind: "off" }) 等）と口が無い時の控えが逆の既定の物（台本・画面など口の無い所だけ逆に動く） */
export function sameLineStagedClashesOf(reads: readonly EnvRead[]): Array<{ name: string; file: string; line: number }> {
  const by = new Map<string, EnvRead[]>();
  for (const r of reads) { const k = `${r.file}|${r.line}|${r.name}`; if (!by.has(k)) by.set(k, []); by.get(k)!.push(r); }
  const out: Array<{ name: string; file: string; line: number }> = [];
  for (const rs of by.values()) {
    const st = rs.filter((r) => r.form === "staged"), raw = rs.filter((r) => r.form !== "staged");
    if (st.length && raw.length && st.some((a) => raw.some((b) => a.polarity !== b.polarity))) out.push({ name: rs[0].name, file: rs[0].file, line: rs[0].line });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * 実行の時に読まれる import の行き先（import type・{ type A } だけの物は除く・副作用の import "x" と export … from "x" は含む）。
 * 同じ行の口と控えが逆の物で、控えの枝が今も通り得るか（口を置く switch-stage が同じファイルから読まれるか）を見る
 */
export function valueImportSpecsOf(src: string): string[] {
  const out: string[] = [];
  for (const m of src.matchAll(/^\s*(import|export)\s+(type\s+)?([^"';]*?)\s*from\s*["']([^"']+)["']/gm)) {
    if (m[2]) continue;
    const body = m[3].trim();
    const brace = body.match(/^\{([^}]*)\}$/);
    if (brace) { const parts = brace[1].split(",").map((x) => x.trim()).filter(Boolean); if (parts.length && parts.every((x) => /^type\s/.test(x))) continue; }
    out.push(m[4]);
  }
  for (const m of src.matchAll(/^\s*import\s*["']([^"']+)["']/gm)) out.push(m[1]);
  return out;
}
/** start から実行の時の import をたどって targets のどれかに届くか（読む口と解決は外から渡す＝純関数） */
export function reachesAny(start: string, targets: ReadonlySet<string>, specsOf: (file: string) => string[] | null, resolve: (from: string, spec: string) => string | null): boolean {
  const seen = new Set<string>([start]); const q = [start];
  while (q.length) {
    const f = q.shift()!;
    if (targets.has(f)) return true;
    for (const sp of specsOf(f) ?? []) { const r = resolve(f, sp); if (r && !seen.has(r)) { seen.add(r); q.push(r); } }
  }
  return false;
}

/**
 * --write してよい時刻か（JST 22〜8時・audit-loop-joints と同じ窓）。8時ちょうどからは書かない。
 * 2026-12-27 統括役: 昼に書かないかは本番に試し書きせず、この純関数に時刻を渡す試験で見る（07:46 は窓の中＝試しの書きが本番に1行入った）
 */
export const nightOk = (ms: number): boolean => { const h = new Date(ms + 9 * 3_600_000).getUTCHours(); return h >= 22 || h < 8; };
/** JST の日付（quality_daily の day） */
export const jstDay = (ms: number): string => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);

/** quality_daily の名前（毎晩1日1行の上書き・#598・統括役 12/27 7時台「名前の案 env_default:mismatch」） */
export const ENV_DEFAULT_MISMATCH_METRIC = "env_default:mismatch";
export type EnvDefaultCounts = {
  files: number; reads: number; names: number; sameFile: number; prodEnv: boolean; stages: boolean;
  mismatches: ReadonlyArray<{ name: string; reads: number; live: boolean | null }>;
  sameLine: ReadonlyArray<{ name: string; fallbackLive: boolean }>;
  splits: ReadonlyArray<{ name: string; live: boolean | null }>;
};
/**
 * quality_daily の1行（値＝別々のファイルで逆の名前の数・n＝env の読みの数・detail.live＝うち本番の値で食い違う）。
 * 名前と数だけ（env の値・本文は入れない）。本番の値が読めない時の live は null（0 と書かない＝読めなかったと分かる）
 */
export function envDefaultRow(day: string, c: EnvDefaultCounts): { day: string; metric: string; scope: string; value: number; n: number; source: string; detail: Record<string, unknown> } {
  const live = c.prodEnv ? c.mismatches.filter((m) => m.live === true).length : null;
  const splitsLive = c.stages ? c.splits.filter((x) => x.live === true).length : null;
  return {
    day, metric: ENV_DEFAULT_MISMATCH_METRIC, scope: "all", value: c.mismatches.length, n: c.reads, source: "scripts/audit-env-default-reads.ts",
    detail: {
      mismatch: c.mismatches.length, live, sameLine: c.sameLine.length, sameLineLive: c.sameLine.filter((x) => x.fallbackLive).length,
      splits: c.splits.length, splitsLive, sameFile: c.sameFile, files: c.files, reads: c.reads, names: c.names,
      prodEnv: c.prodEnv ? "読めた" : "読めない", stages: c.stages ? "読めた" : "読めない",
      top: c.mismatches.slice(0, 10).map((m) => ({ name: m.name, reads: m.reads, live: m.live })),
      sameLineNames: c.sameLine.slice(0, 10).map((x) => ({ name: x.name, fallbackLive: x.fallbackLive })),
    },
  };
}

/** 本番の値で食い違うか（無い・on/off 以外の値なら、既定 on の読みと既定 off の読みが逆に動く） */
export function liveClash(v: string | undefined): boolean {
  const x = (v ?? "").trim().toLowerCase();
  return !(ON_V.has(x) || OFF_V.has(x));
}
