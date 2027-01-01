// scripts/lib/term-lookup.ts — 言葉の正本引き: 印・数・スイッチ・数えない理由の名前から、コードの定義を1行ずつ引く（台帳 #2248・柱9・純関数・LLM 0・DB 0）
//
// 2027-01-01 作業員W1（統括役 01/01 23時前の頼み #2248・竹内さん 01/01 22時台「記憶間違いとかがあるからさ…最新のやつをちゃんと理解できるように…
//   ラグとか使うなり、最新のやつをちょっと引っ張ってくるなり、重要つけるなり」・KB 76e13454）:
//   実例: 01/01 22時台に map-tree-both-hit の朝の行の「no_plan 170」を、コードを読まずに「地図の木の計画が無い」と竹内さんに報告した。
//   本当は「判断の記録（digest）に返信と AIX の組（tm）が無い・11/17 まで」で、竹内さんはその読み違いの上で頼みを出した。
//   辞書は欄（grasp-dictionary）・分野（ledger-area-dict・area-dictionary）ごとにあるが、札の名前を横断で引く所が無く、覚えや字面で読んでいた。
//
//   理解の書面（CLAUDE.md 8）:
//   ① 形: 順に行う手。名前 → ファイルごとに定義の形を4つ探す → 並べる。分かれ道は2つ: 当たり0＝「定義なし」（推測で埋めない）／
//      違う中身の定義が2つ以上のファイルにある＝「⚠ 定義が N か所」（どの出どころの意味かを報告に書く）。
//   ② 前提: 入口＝名前の字（ASCII の札・スイッチ・物差しの名・日本語の言葉）とコードのファイルの中身（読む側が渡す・試験と tmp- は外す）。
//      定義とみなす形は4つだけ（ただ使っている所は定義にしない）:
//        ja_table     名前が *_JA の表の鍵（例 BOTH_SKIP_JA の no_plan: "…"）
//        eq_comment   注の「名前＝定義」（／ まで）
//        row          表の行の id/key/name/head/metric/switch が名前で、同じ行に ja/label/meaning/def/must/note/why か行末の注がある
//        doc_list     注の行の頭が名前で、2つ以上の空白か「：」「: 」の後に説明（例 db-tidy の物差しの名前の一覧）
//        switch_reader スイッチ（英大字と _）を読む所（stagedOn("名前"・process.env.名前・env.名前）＝そのファイルの頭の注（「— 」の後）と、読む行のすぐ上の注
//          （2027-01-02 #2252: 引数の env で読む形 env.名前・env["名前"] も読む所にした。CONDUCTOR_COMBINE は env.名前 だけで読み、定義なしと出ていた。
//           この形で読む名前は 1,282 あり、うち 1,130 は process.env・stagedOn の読みが無かった）
//                     （01/01 の本番のコードで、スイッチの名前は *_JA の表にも「名前＝」にも無い物が多い＝入る物の説明はその読む所のファイルにある）
//        metric_writer 物差し（名前に : がある）を quality_daily に書く所（metric: "名前" と value: が同じ行・value の式と上の注）
//   ③ 入れ物: 出口は TermHit（種類・定義・ファイル・行・囲む表の名）の並び。DB の物（設計知見・段の表・今の数）は scripts/term.ts が足す。
//   2027-01-02 作業員W1（#2252 ②・統括役の決め「ア: ほかの所に『正本は X』の注を足すだけ・表示の字は変えない・⚠ は意味の数だけ」）:
//     ファイルの注に「名前 の正本は <ファイル>」があれば、そのファイルの当たりは正本のファイルと同じ意味（言い方の違い）として数える。
//     「名前 の別の意味: <一言>」があれば、そのファイルの当たりは別の意味と分かる印つき（割れではない）。
//     ⚠ 同じ名前で定義が N 通り は、印の無いファイルの間で中身が割れた時だけ（別の意味の印つきは ◇ で意味の数を出す）。
//     スイッチの名前（英大字と _）は段の名簿（app/lib/switch-stage.ts）の行の注を、そのスイッチの控えとして数えない（同じスイッチ＝意味は1つ・
//     既定の食い違いは scripts/audit-default-notes.ts が見る）。正本の指す先に当たりが無い時は ⚠ で出す（指し先の書き違い）。
//   ④ 言い直し: 報告や判断に印の名前を使う前に、覚えや字面でなく、コードの定義から1行で引いて確かめる。無ければ無いと書く。
//
// 定義を足す時: 新しい札を作ったら *_JA の表か注の「名前＝…」で定義を書く（朝の行に札の字だけを出さない・BOTH_SKIP_JA が見本）。

export type TermHitKind = "ja_table" | "eq_comment" | "row" | "doc_list" | "switch_reader" | "metric_writer";
export const TERM_HIT_KINDS: readonly TermHitKind[] = ["ja_table", "eq_comment", "row", "doc_list", "switch_reader", "metric_writer"];
export const TERM_HIT_KIND_JA: Readonly<Record<TermHitKind, string>> = {
  ja_table: "札の日本語の表", eq_comment: "注の定義（名前＝…）", row: "表の行", doc_list: "注の名簿", switch_reader: "スイッチを読む所（ファイルの頭の注）", metric_writer: "物差しを書く所",
};
export type TermHit = { kind: TermHitKind; def: string; file: string; line: number; owner: string | null; canon?: string; sense?: string };
/** スイッチの段の名簿（ここの行の注はスイッチの控え＝意味の数に入れない） */
export const TERM_SWITCH_REGISTRY = "app/lib/switch-stage.ts";
const SWITCH_NAME_RE = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/;
export type CodeFile = { file: string; text: string };

/** 定義の1行の長さの上限（1行で返す） */
export const TERM_DEF_MAX = 220;

export function escapeRe(s: string): string { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
/** 名前の字の前後の境目（英数字・_・: が続かない）。日本語の名前は前後を見ない */
function bounded(name: string): string {
  const e = escapeRe(name);
  const ascii = /^[\x21-\x7e]/.test(name);
  const tailAscii = /[\x21-\x7e]$/.test(name);
  return `${ascii ? "(?<![A-Za-z0-9_$:.\\-/])" : ""}${e}${tailAscii ? "(?![A-Za-z0-9_])" : ""}`;
}
const clip = (s: string): string => { const t = s.replace(/\s+/g, " ").trim(); return t.length > TERM_DEF_MAX ? `${t.slice(0, TERM_DEF_MAX - 1)}…` : t; };
const unquote = (s: string): string => s.replace(/^["'`]|["'`]$/g, "").replace(/\\"/g, "\"").replace(/\\'/g, "'");

/** 行の頭の位置（0始まりの字の位置 → 1始まりの行） */
export function lineStartsOf(text: string): number[] {
  const out = [0];
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) out.push(i + 1);
  return out;
}
export function lineOfOffset(starts: readonly number[], off: number): number {
  let lo = 0, hi = starts.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= off) lo = mid; else hi = mid - 1; }
  return lo + 1;
}

/** 字の並びの中の閉じ括弧の位置（文字列と注は飛ばす・見つからなければ -1） */
export function matchingBrace(text: string, open: number): number {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (c === "\"" || c === "'" || c === "`") {
      const q = c; i++;
      while (i < text.length && text[i] !== q) { if (text[i] === "\\") i++; else if (q !== "`" && text[i] === "\n") break; i++; }
      continue;
    }
    if (c === "/" && text[i + 1] === "/") { while (i < text.length && text[i] !== "\n") i++; continue; }
    if (c === "/" && text[i + 1] === "*") { const e = text.indexOf("*/", i + 2); if (e < 0) return -1; i = e + 1; continue; }
    if (c === "{") depth++;
    else if (c === "}") { depth--; if (depth === 0) return i; }
  }
  return -1;
}

/** *_JA の表（const X_JA … = { … }）の範囲 */
export function jaTableBlocks(text: string): Array<{ name: string; start: number; end: number }> {
  const out: Array<{ name: string; start: number; end: number }> = [];
  const re = /\bconst\s+([A-Za-z][A-Za-z0-9_]*_JA)\b[^=\n]*=\s*(?:Object\.freeze\(\s*)?\{/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const open = m.index + m[0].length - 1;
    const end = matchingBrace(text, open);
    if (end > open) out.push({ name: m[1], start: open, end });
  }
  return out;
}

/** 注の部分（行の注・ブロックの注の中の行・行末の注）。注で無ければ null */
export function commentPartOf(line: string): string | null {
  const t = line.trim();
  if (t.startsWith("//")) return t.replace(/^\/\/+/, "");
  if (t.startsWith("-- ") || t.startsWith("--\t")) return t.slice(2); // SQL の注（migrate-schema の表の説明）
  if (t.startsWith("/*") || t.startsWith("*")) return t.replace(/^\/?\*+/, "").replace(/\*\/\s*$/, "");
  const i = line.search(/\s\/\/\s/);
  return i >= 0 ? line.slice(i + 4) : null;
}

/** 注の「名前＝定義」の定義の切り方: 次の「・名前＝」「、名前＝」の前まで・閉じていない「）」の前まで（（a＝…・b＝…）の並びの中の1つ） */
export function eqDefOf(raw: string): string {
  let d = raw.replace(/[・、]\s*[A-Za-z_][A-Za-z0-9_:.]*\s*＝.*$/, "");
  let depth = 0;
  for (let k = 0; k < d.length; k++) {
    const c = d[k];
    if (c === "（" || c === "(") depth++;
    else if (c === "）" || c === ")") { if (depth === 0) { d = d.slice(0, k); break; } depth--; }
  }
  return clip(d.replace(/[。、・\s]+$/, ""));
}

const ROW_KEYS = "id|key|name|head|metric|switch|kind|stage";
const ROW_FIELDS = /\b(ja|label|meaning|def|must|note|why|desc|what)\s*:\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/g;

/** 1つのファイルの中の定義（4つの形＋物差しを書く所） */
export function termHitsInFile(name: string, file: string, text: string): TermHit[] {
  if (!name || !text.includes(name)) return [];
  const hits: TermHit[] = [];
  const starts = lineStartsOf(text);
  const lines = text.split("\n");
  const b = bounded(name);
  // ja_table
  const blocks = jaTableBlocks(text);
  if (blocks.length) {
    const keyRe = new RegExp(`(?<![A-Za-z0-9_$.])(?:"${escapeRe(name)}"|'${escapeRe(name)}'|${/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name) ? escapeRe(name) : "(?!)"})\\s*:\\s*("(?:[^"\\\\]|\\\\.)*"|'(?:[^'\\\\]|\\\\.)*'|\`[^\`]*\`)`, "g");
    for (let m = keyRe.exec(text); m; m = keyRe.exec(text)) {
      const blk = blocks.find((x) => m!.index > x.start && m!.index < x.end);
      if (!blk) continue;
      hits.push({ kind: "ja_table", def: clip(unquote(m[1])), file, line: lineOfOffset(starts, m.index), owner: blk.name });
    }
    // 日本語の言葉は逆から引く: 表の値がその言葉（か「言葉（…」）の札（例「作ったまま off」→ BRIDGE_KIND_JA の built_off）
    if (/[^\x00-\x7f]/.test(name)) {
      const vRe = /(?<![A-Za-z0-9_$.])(?:"([^"]+)"|'([^']+)'|([A-Za-z_$][A-Za-z0-9_$]*))\s*:\s*"([^"]*)"/g;
      for (const blk of blocks) {
        const seg = text.slice(blk.start, blk.end);
        for (const m of seg.matchAll(vRe)) {
          const val = m[4];
          if (val !== name && !val.startsWith(`${name}（`) && !val.startsWith(`${name}(`)) continue;
          hits.push({ kind: "ja_table", def: clip(`札 ${m[1] ?? m[2] ?? m[3]} の日本語＝${val}`), file, line: lineOfOffset(starts, blk.start + (m.index ?? 0)), owner: blk.name });
        }
      }
    }
  }
  const eqRe = new RegExp(`${b}\\s*＝\\s*([^／\\n]+)`);
  const docRe = new RegExp(`^\\s*(?:[-・]\\s*)?${b}(?:\\s{2,}|\\s*[：]\\s*|:\\s+|\\s*…\\s*|\\s+—\\s+)(\\S.*)$`);
  const rowRe = new RegExp(`(?<![A-Za-z0-9_$.])(?:${ROW_KEYS})\\s*:\\s*["']${escapeRe(name)}["']`);
  const rowStartRe = new RegExp(`(?<![A-Za-z0-9_$.])(?:id|key|name|head)\\s*:\\s*["']`);
  const switchRe = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/.test(name)
    ? new RegExp(`stagedOn\\(\\s*["']${escapeRe(name)}["']|process\\.env\\.${escapeRe(name)}(?![A-Za-z0-9_])|process\\.env\\[["']${escapeRe(name)}["']\\]|(?<![A-Za-z0-9_$.])env\\.${escapeRe(name)}(?![A-Za-z0-9_])|(?<![A-Za-z0-9_$.])env\\[["']${escapeRe(name)}["']\\]`) : null;
  let switchDone = false;
  const metricRe = /:/.test(name) ? new RegExp(`(?<![A-Za-z0-9_$.])metric\\s*:\\s*["']${escapeRe(name)}["']`) : null;
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (!ln.includes(name)) continue;
    const cm = commentPartOf(ln);
    if (cm != null) {
      const e = eqRe.exec(cm);
      const ed = e ? eqDefOf(e[1]) : "";
      if (ed.length >= 2) hits.push({ kind: "eq_comment", def: ed, file, line: i + 1, owner: null });
      else {
        const d = docRe.exec(cm);
        if (d && clip(d[1]).length >= 2) hits.push({ kind: "doc_list", def: clip(d[1]), file, line: i + 1, owner: null });
      }
    }
    const code = cm != null && (ln.trim().startsWith("//") || ln.trim().startsWith("*") || ln.trim().startsWith("/*")) ? "" : ln;
    if (code && rowRe.test(code)) {
      const parts: string[] = [];
      // 行が同じ行で閉じていれば（{ … },）その行だけ・閉じていなければ次の「}」の行まで（8行まで）
      const last = /\}/.test(code.slice(code.search(rowRe))) ? i : Math.min(lines.length - 1, i + 8);
      for (let j = i; j <= last; j++) {
        const l2 = lines[j];
        if (j > i && rowStartRe.test(l2)) break;
        for (const f of l2.matchAll(ROW_FIELDS)) { const v = clip(unquote(f[2])); if (v && !parts.includes(v)) parts.push(v); }
        if (j > i && /\}/.test(l2)) break;
      }
      const tail = ln.search(/\s\/\/\s/);
      if (tail >= 0) { const v = clip(ln.slice(tail + 3)); if (v && !parts.includes(v)) parts.push(v); }
      if (parts.length) hits.push({ kind: "row", def: clip(parts.join("・")), file, line: i + 1, owner: null });
    }
    if (code && switchRe && !switchDone && switchRe.test(code)) {
      switchDone = true; // 1つのファイルで1つ（頭の注は同じ）
      const top = (lines[0] ?? "").replace(/^\/\/\s*/, "");
      const headDesc = top.includes(" — ") ? top.slice(top.indexOf(" — ") + 3) : "";
      const above = i > 0 ? commentPartOf(lines[i - 1]) : null;
      const aboveIsComment = i > 1 && /^\s*(\/\/|\*|\/\*)/.test(lines[i - 1]);
      const def = [headDesc, aboveIsComment && above ? above.trim() : ""].filter(Boolean).join("・");
      if (def) hits.push({ kind: "switch_reader", def: clip(def), file, line: i + 1, owner: null });
    }
    // 書く所だけ（value: のある行）。読む所（.eq("metric", …)）や名簿の read は定義にしない
    if (code && metricRe && metricRe.test(code) && /\bvalue\s*:/.test(code.slice(code.search(metricRe)))) {
      const val = /\bvalue\s*:\s*([^,}]+)/.exec(code.slice(code.search(metricRe)));
      const above: string[] = [];
      for (let j = i - 1; j >= Math.max(0, i - 3); j--) { const c2 = commentPartOf(lines[j]); if (c2 == null || !/^\s*(\/\/|\*|\/\*)/.test(lines[j])) break; above.unshift(c2.trim()); }
      const def = [val ? `書く所（値＝${val[1].trim()}）` : "書く所", above.join(" ")].filter(Boolean).join("・");
      hits.push({ kind: "metric_writer", def: clip(def), file, line: i + 1, owner: null });
    }
  }
  return hits;
}

const FILE_RANK = (f: string): number => (f.startsWith("app/lib/") ? 0 : f.startsWith("scripts/lib/") ? 1 : f.startsWith("scripts/") ? 2 : 3);

/** ファイルの注の印（純）: 「名前 の正本は <ファイル>」→ canon・「名前 の別の意味: 一言」→ sense。注の行だけ見る */
export function senseMarksOf(name: string, text: string): { canon?: string; sense?: string } {
  if (!text.includes("正本は") && !text.includes("別の意味")) return {};
  const re = new RegExp(`${bounded(name)}\\s*の\\s*(?:正本は\\s*([A-Za-z0-9_./\\-\\[\\]]+\\.(?:ts|tsx|js|mjs|sql))|別の意味\\s*[:：]\\s*(.+))`);
  const out: { canon?: string; sense?: string } = {};
  for (const ln of text.split("\n")) {
    if (!ln.includes(name)) continue;
    const cm = commentPartOf(ln);
    if (cm == null) continue;
    const m = re.exec(cm);
    if (!m) continue;
    if (m[1] && !out.canon) out.canon = m[1];
    if (m[2] && !out.sense) out.sense = clip(m[2].replace(/\*\/\s*$/, ""));
  }
  return out;
}

/** 全部のファイルから引いて並べる（種類 → 置き場 → ファイル → 行・同じ所は1つ）。ファイルの注の印（正本は・別の意味）を当たりに付ける */
export function lookupTermInFiles(name: string, files: Iterable<CodeFile>): TermHit[] {
  const out: TermHit[] = [];
  const seen = new Set<string>();
  for (const f of files) {
    const hs = termHitsInFile(name, f.file, f.text);
    if (!hs.length) continue;
    const mk = senseMarksOf(name, f.text);
    for (const h of hs) {
      const k = `${h.file}:${h.line}:${h.kind}`;
      if (seen.has(k)) continue;
      seen.add(k); out.push(mk.canon || mk.sense ? { ...h, ...mk } : h);
    }
  }
  return out.sort((a, b) => TERM_HIT_KINDS.indexOf(a.kind) - TERM_HIT_KINDS.indexOf(b.kind) || FILE_RANK(a.file) - FILE_RANK(b.file) || a.file.localeCompare(b.file) || a.line - b.line);
}

export type TermState = "found" | "none" | "many";
export type TermVerdict = {
  name: string; state: TermState; hits: TermHit[]; files: number; defs: number;
  /** 意味の数（印の無い意味＋別の意味の印つき）・別の意味の印つきの数・正本を指したファイルの数・指し先に当たりが無い正本 */
  senses?: number; labeled?: number; pointed?: number; badCanon?: string[];
};
/** 定義の中身を比べる形（空白・括弧の中を外す） */
export const defKeyOf = (def: string): string => def.replace(/（[^）]*）|\([^)]*\)/g, "").replace(/[\s・、。]/g, "");

/** 当たり0＝定義なし・違う中身が2つ以上のファイルにある＝many（物差しを書く所・スイッチを読む所は中身の比べに入れない＝別の部品の説明で、意味の割れではない） */
export function termVerdictOf(name: string, hits: readonly TermHit[]): TermVerdict {
  const isSwitch = SWITCH_NAME_RE.test(name);
  const defHits0 = hits.filter((h) => h.kind !== "metric_writer" && h.kind !== "switch_reader");
  // スイッチの段の名簿の行は、ほかに定義がある時は控え（同じスイッチ）。名簿にしか無い時はそれが定義
  const defHits = isSwitch && defHits0.some((h) => h.file !== TERM_SWITCH_REGISTRY) ? defHits0.filter((h) => h.file !== TERM_SWITCH_REGISTRY) : defHits0;
  const files = new Set(defHits.map((h) => h.file)).size;
  const byFile = new Map<string, { keys: Set<string>; canon?: string; sense?: string }>();
  for (const h of defHits) {
    const s = byFile.get(h.file) ?? { keys: new Set<string>() };
    s.keys.add(defKeyOf(h.def)); if (h.canon) s.canon = h.canon; if (h.sense) s.sense = h.sense;
    byFile.set(h.file, s);
  }
  // ファイルごとに1つの意味（同じファイルの表と注は同じ物を言い換えている）。ファイルの間で違えば many
  const perFile = [...byFile.values()].map((s) => [...s.keys].sort()[0]);
  const defs = new Set(perFile).size;
  // 意味の鍵: 別の意味の印つき＝そのファイル・正本を指す＝指し先のファイルの鍵（指し先も正本を指すなら1段だけたどる）・印なし＝中身
  const ownKey = (f: string): string | null => { const s = byFile.get(f); return !s ? null : s.sense ? `sense:${f}` : `def:${[...s.keys].sort()[0]}`; };
  const badCanon: string[] = [];
  const keyOf = (f: string): string => {
    const s = byFile.get(f)!;
    if (s.sense || !s.canon) return ownKey(f)!;
    const t = byFile.get(s.canon);
    if (!t) { badCanon.push(`${f}→${s.canon}`); return ownKey(f)!; }
    if (!t.sense && t.canon && byFile.get(t.canon)) return ownKey(t.canon)!;
    return ownKey(s.canon)!;
  };
  const keys = [...byFile.keys()].map((f) => keyOf(f));
  const unlabeled = new Set(keys.filter((k) => k.startsWith("def:"))).size;
  const labeled = new Set(keys.filter((k) => k.startsWith("sense:"))).size;
  const pointed = [...byFile.values()].filter((s) => s.canon && !s.sense).length;
  const state: TermState = !hits.length ? "none" : files >= 2 && unlabeled >= 2 ? "many" : "found";
  return { name, state, hits: [...hits], files, defs, senses: unlabeled + labeled, labeled, pointed, badCanon: [...new Set(badCanon)] };
}

export const TERM_NONE = "定義なし";
/** 1つの名前の行（頭の1行＋当たり max 行）。定義なしは推測で埋めない */
export function termLinesOf(v: TermVerdict, o: { max?: number } = {}): string[] {
  const max = o.max ?? 6;
  if (v.state === "none") return [`■ ${v.name}: ${TERM_NONE}（コードの定義の形〈*_JA の表・注の「${v.name}＝…」・表の行・注の名簿・物差しを書く所〉に無い・推測で埋めない）`];
  // 頭の1行は印の無い定義（正本）を先に・次に別の意味の印つき・正本を指す物は後ろ（並びの中の順は今まで通り）
  const rank = (h: TermHit) => (h.kind === "metric_writer" || h.kind === "switch_reader" ? 1 : 0) + (h.sense ? 2 : h.canon ? 4 : 0);
  const hs = [...v.hits].sort((a, b) => rank(a) - rank(b));
  const top = hs[0];
  const tag = (h: TermHit) => (h.sense ? `（別の意味: ${h.sense}）` : h.canon ? ` → 正本 ${h.canon}` : "");
  const head = `■ ${v.name}＝${top.def}（${top.file}:${top.line}${top.owner ? `・${top.owner}` : ""}）${tag(top)}`;
  const warn = v.state === "many" ? [`  ⚠ 同じ名前で定義が ${v.defs} 通り（${v.files} ファイル）: 報告にはどの出どころの意味かを書く（同じ意味は注に「${v.name} の正本は <ファイル>」・違う意味は「${v.name} の別の意味: 一言」）`] : [];
  const info = v.state !== "many" && (v.labeled ?? 0) > 0 ? [`  ◇ 同じ名前で意味が ${v.senses} 通り（別の意味の印つき ${v.labeled}・正本を指す ${v.pointed ?? 0} ファイル）: 報告にはどの意味かを書く`] : [];
  const bad = (v.badCanon ?? []).length ? [`  ⚠ 正本の指す先に定義が無い: ${(v.badCanon ?? []).join("・")}`] : [];
  const rest = hs.slice(1, max).map((h) => `  - [${TERM_HIT_KIND_JA[h.kind]}] ${h.def}（${h.file}:${h.line}${h.owner ? `・${h.owner}` : ""}）${tag(h)}`);
  const more = hs.length > max ? [`  …ほか ${hs.length - max} か所（--max= で増やす）`] : [];
  return [head, ...warn, ...bad, ...info, ...rest, ...more];
}

/** 報告の文の中の印（小文字の札で _ か : を含む物・大文字のスイッチ名）。数の段（pct:10）・ファイル名・URL は外す */
export function marksInText(text: string): string[] {
  const out = new Set<string>();
  const clean = text.replace(/https?:\/\/[\x21-\x7e]+/g, " ");
  for (const m of clean.matchAll(/(?<![A-Za-z0-9_$.\-/])([a-z][a-z0-9]*(?:[_:][a-z0-9]+)+)(?![A-Za-z0-9_$/.-])/g)) {
    const s = m[1];
    if (/:\d+$/.test(s) && !/_/.test(s)) continue; // pct:10
    out.add(s);
  }
  for (const m of clean.matchAll(/(?<![A-Za-z0-9_$.\-/])([A-Z][A-Z0-9]*(?:_[A-Z0-9]+){1,})(?![A-Za-z0-9_$/.-])/g)) out.add(m[1]);
  return [...out];
}
