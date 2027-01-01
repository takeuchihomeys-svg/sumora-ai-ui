// scripts/lib/default-note-drift.ts — 注の「既定 on／off」とコードの本当の既定のずれ（純関数・DB 0・LLM 0・ファイルの読み書きなし・台帳 #2252）
//
// 2027-01-02 作業員W1（統括役の頼み #2252・作業員W2 の報告「CONDUCTOR_COMBINE は既定 on なのに、注に既定 off が4つ残っている」）:
//   実物: CONDUCTOR_COMBINE は 11/18 に既定 on（読みが off でなければ on）になったが、brain-core・conductor-combine・conductor-linkage の注は
//   「既定 off」のままだった。term.ts も env.名前 で読むスイッチを「読む所」として見ず、定義なしと出した。
//   直す時に既定を上げても注を直さないと、読む人（作業員・統括役・ブレインの注を読む人）は古い既定で判断する。同じ型を全部で数える。
// 理解の書面（CLAUDE.md 8）:
//   ① 形: 名前ごとの比べ（分かれ道ではない）。本当の既定 → 注の言い分 → 違う所を候補に並べる
//   ② 前提: 本当の既定＝段の名簿（STAGED_SWITCHES）にあればその defaultStage（all＝on・off＝off。pct・shadow は比べない）。
//      名簿に無ければ env の読みの形（!== "off" → on・=== "on"|"1"|"true" → off）で、その名前の読みが全部同じ形の時だけ。
//      例外: 読みの形が分からない・読みが割れる名前は比べない（推測で埋めない）。
//      注の言い分＝同じ行で名前の後 DRIFT_WIN 字の内（次のスイッチの名前の前まで）の「既定 on|off」。移り変わりを書いた注（から既定・前は既定・
//      作った時・→ 等）は数えない。
//   ③ 入れ物: 候補の行（名前・本当・言い分・ファイル:行）。直すのは人（本当の既定を確かめて注を直す）＝ここは数えるだけ
//   ④ 言い直し: スイッチを既定 on にした時に注を直さないと、古い既定のまま読まれる。数えて見えるようにし、term.ts でも名前ごとに出す

export type DriftFile = { file: string; text: string };
export type CodeDefault = { name: string; d: "on" | "off" | string; how: "staged" | "env"; at: string | null };
export type DriftCandidate = { name: string; said: "on" | "off"; real: "on" | "off"; how: CodeDefault["how"]; file: string; line: number; text: string };

/** 注の言い分を見る幅（名前の後の字数） */
export const DRIFT_WIN = 24;
export const DEFAULT_HOW_JA: Readonly<Record<CodeDefault["how"], string>> = { staged: "段の名簿 STAGED_SWITCHES", env: "env の読みの形" };
const NAME_SRC = "[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+";
/** 移り変わりを書いた注（今の既定を言っていない） */
const SHIFT_RE = /から既定|前は既定|までは既定|作った時|作り|→/;
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const isCommentLine = (ln: string) => /^\s*(\/\/|\*|\/\*)/.test(ln);
const codePartOf = (ln: string) => (isCommentLine(ln) ? "" : ln.replace(/\s\/\/\s.*$/, ""));

/** env の読みの形 → 既定（純）。rest＝名前のすぐ後ろの字（例 ` ?? "").trim().toLowerCase() !== "off"`）。分からない形は null */
export function envReadDefaultOf(rest: string): "on" | "off" | null {
  if (/^[^=!;]*!==?\s*["']off["']/.test(rest)) return "on";
  if (/^[^=!;]*===?\s*["'](?:on|1|true)["']/.test(rest)) return "off";
  return null;
}

/** 1つの名前の env の読みの既定（純）。読みが全部同じ形の時だけ返す（割れる・分からないは null） */
export function envDefaultOfName(files: ReadonlyArray<DriftFile>, name: string): { d: "on" | "off"; at: string } | null {
  const re = new RegExp(`(?<![A-Za-z0-9_$])(?:process\\.)?env(?:\\.${escapeRe(name)}(?![A-Za-z0-9_])|\\[["']${escapeRe(name)}["']\\])(?=([^;]{0,80}))`, "g"); // 後ろは先読み（同じ行の次の読みを食べない）
  const seen = new Set<string>();
  let at: string | null = null;
  for (const f of files) {
    if (!f.text.includes(name)) continue;
    const ls = f.text.split("\n");
    for (let i = 0; i < ls.length; i++) {
      const code = codePartOf(ls[i]);
      if (!code.includes(name)) continue;
      for (const m of code.matchAll(re)) {
        const d = envReadDefaultOf(m[1]);
        if (!d) continue;
        seen.add(d);
        at ??= `${f.file}:${i + 1}`;
      }
    }
  }
  return seen.size === 1 && at ? { d: [...seen][0] as "on" | "off", at } : null;
}

/** 名前 → 本当の既定（純）。段の名簿を先に・無ければ env の読みの形。names を渡すとその名前だけ（term.ts の1つ引き） */
export function codeDefaultsOf(
  files: ReadonlyArray<DriftFile>,
  staged: ReadonlyArray<{ name: string; defaultStage: { kind: string } }>,
  names?: ReadonlyArray<string>,
): Map<string, CodeDefault> {
  const out = new Map<string, CodeDefault>();
  const want = names ? new Set(names) : null;
  for (const s of staged) {
    if (want && !want.has(s.name)) continue;
    const k = s.defaultStage.kind;
    out.set(s.name, { name: s.name, d: k === "all" ? "on" : k, how: "staged", at: null });
  }
  if (want) {
    for (const n of want) {
      if (out.has(n)) continue;
      const e = envDefaultOfName(files, n);
      if (e) out.set(n, { name: n, d: e.d, how: "env", at: e.at });
    }
    return out;
  }
  // 全部の時は1回で読む（名前ごとに全部のファイルを読み直すと 74秒・1回なら数秒）
  const re = new RegExp(`(?<![A-Za-z0-9_$])(?:process\\.)?env(?:\\.(${NAME_SRC})(?![A-Za-z0-9_])|\\[["'](${NAME_SRC})["']\\])(?=([^;]{0,80}))`, "g"); // 後ろは先読み（同じ行の次の読みを食べない）
  const seen = new Map<string, { ds: Set<string>; at: string }>();
  for (const f of files) {
    if (!f.text.includes("env")) continue;
    const ls = f.text.split("\n");
    for (let i = 0; i < ls.length; i++) {
      const code = codePartOf(ls[i]);
      if (!code.includes("env")) continue;
      for (const m of code.matchAll(re)) {
        const n = m[1] ?? m[2];
        if (out.has(n)) continue;
        const d = envReadDefaultOf(m[3]);
        if (!d) continue;
        const cur = seen.get(n) ?? { ds: new Set<string>(), at: `${f.file}:${i + 1}` };
        cur.ds.add(d);
        seen.set(n, cur);
      }
    }
  }
  for (const [n, v] of seen) if (v.ds.size === 1) out.set(n, { name: n, d: [...v.ds][0], how: "env", at: v.at });
  return out;
}

/** 1行の注の言い分（純）: 名前の後 win 字の内（次のスイッチの名前の前まで）の「既定 on|off」。移り変わりの注は数えない */
export function noteClaimsOf(line: string, isKnown: (name: string) => boolean, win: number = DRIFT_WIN): Array<{ name: string; said: "on" | "off" }> {
  const out: Array<{ name: string; said: "on" | "off" }> = [];
  for (const m of line.matchAll(new RegExp(NAME_SRC, "g"))) {
    if (!isKnown(m[0])) continue;
    const start = (m.index ?? 0) + m[0].length;
    const after = line.slice(start, start + win);
    const cut = after.search(new RegExp(NAME_SRC));
    const seg = cut >= 0 ? after.slice(0, cut) : after;
    const s = /既定\s*(on|off)(?![A-Za-z0-9_])/.exec(seg);
    if (!s || SHIFT_RE.test(seg)) continue;
    out.push({ name: m[0], said: s[1] as "on" | "off" });
  }
  return out;
}

/** ずれの候補（純）: 本当の既定が on か off の名前で、注の言い分が違う行 */
export function defaultDriftOf(files: ReadonlyArray<DriftFile>, defaults: ReadonlyMap<string, CodeDefault>, win: number = DRIFT_WIN): DriftCandidate[] {
  const out: DriftCandidate[] = [];
  const known = (n: string) => { const d = defaults.get(n)?.d; return d === "on" || d === "off"; };
  const names = [...defaults.keys()].filter(known);
  if (!names.length) return out;
  for (const f of files) {
    if (!names.some((n) => f.text.includes(n))) continue;
    const ls = f.text.split("\n");
    for (let i = 0; i < ls.length; i++) {
      if (!ls[i].includes("既定")) continue;
      for (const c of noteClaimsOf(ls[i], known, win)) {
        const real = defaults.get(c.name)!;
        if (c.said !== real.d) out.push({ name: c.name, said: c.said, real: real.d as "on" | "off", how: real.how, file: f.file, line: i + 1, text: ls[i].trim().slice(0, 160) });
      }
    }
  }
  return out;
}

/** 報告の数え（純）: 候補の数・スイッチの数・向き */
export function driftSummaryOf(c: ReadonlyArray<DriftCandidate>): { places: number; switches: number; saidOffRealOn: number; saidOnRealOff: number } {
  return { places: c.length, switches: new Set(c.map((x) => x.name)).size, saidOffRealOn: c.filter((x) => x.said === "off").length, saidOnRealOff: c.filter((x) => x.said === "on").length };
}
