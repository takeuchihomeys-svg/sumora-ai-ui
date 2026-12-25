// scripts/lib/merge-precheck.ts — 合流の前の機械の門（台帳 #1674 v1・記録だけ）: 合流待ちの sha を合流の単位（頭）にまとめ、
//   ①main と食い違うか ②頭どうし（と統括役の合流の枝 tmp-merge-*）で食い違うか ③統括役が入れないと書いた sha を含むか
//   ④画面の束（"use client" から届くファイル）に node: などのサーバーの取り込みが新しく入るか、を手元の git の読みだけで出す
//
// 2026-12-25 作業員W2（台帳 #1674「合流の列を自動にする」・統括役 12/25 1:30「作業員が台帳に sha を書いた時点で merge-tree の食い違い・limit-guard・
//   門の試験・tsc-remote を流し、結果を作業員に返す形にする（統括役の合流の時には全部緑の物だけ）」・竹内さん 12/24「ちゃんと本番に反映されるっていうつなぐ部分」KB 4a34cb19）:
//   流れの点検 worker_merge_wait（merge-wait.ts）は「入ったか」を見る。ここは「入れられるか」を合流の前に見る（分かれ道: 緑→合流の列・赤→作業員に理由と一緒に返す・
//   注意＝1つずつなら入るが並べると食い違う→片方を入れた後にもう片方へ main を取り込み直す）。
//   12/25 19時の実物: 待ち 56本は頭 11 にまとまり、緑 4・注意 2・赤 5（赤は全部 12/24 の W2 の枝が main と 1〜6 ファイル食い違う＝流れの点検のファイル・switch-stage ほか）。
//   main ときれいに合わさる頭どうしでも、同じ所を直した枝は並べると食い違う（W2 の 1764ccfac と 11936c4cc が compose-gold.ts）＝1本ずつの merge-tree だけでは見えない。
//   並べた時は「main と合わせた仮のコミット」（commit-tree・ref なし）どうしを merge-tree する＝統括役が1本ずつ入れた時と同じ合わせ方。
//   main の木を基準にした3方向の合わせは、同じ未合流のコミットを持つ枝どうし（同じ作業員の枝・合流の枝）で 5〜11 ファイルの見かけの食い違いを出した（12/25 の実物で確かめて捨てた）。
//   12/18 の実物（記憶 feedback_client_bundle_import_check）: tsc 0 でも、画面の部品から読まれる lib が switch-stage → node:async_hooks を取り込み Vercel のビルドが ERROR
//   （tsc は画面の束の node: を見ない・合流の前に統括役が目で import を見ていた）。ここでは "use client" のファイルから import を辿り、合わせた木で main に無い取り込みだけを出す。
//   取り込みの読みは TypeScript の構文木（型だけの import・型の位置でしか使わない import は消える＝SWC と同じ形で辿らない）。
//   当てて確かめた: origin/main の reflog の 383 の状態（11/25〜12/25）で画面の束に新しく入った回は 2＝12/18 の 3a6dadb25 と 1a477810e（どちらもビルドが ERROR・5分で戻した）だけ・
//   ほかの 381 は 0（誤りの赤なし）。今の main は "use client" 44 から 330 ファイルに届き、サーバーの取り込み 0。
//   v1 は機械で読める門だけ（LLM 0・DB は merge-wait の work_log の読みだけ・ref を動かさない・作業ツリーを作らない・push しない・
//   merge-tree・commit-tree は木と仮のコミットの物（object）を書くだけ＝どの ref からも辿れず git gc で消える）。門の試験・limit-guard・tsc-remote は合わせた木の写しが要る＝v2（出力に「まだ見ていない」と出す）。
import { spawnSync } from "node:child_process";
import { builtinModules } from "node:module";
import { posix } from "node:path";
import ts from "typescript";
import type { MergeWaitFact } from "./merge-wait";

/** git を呼ぶ（終わりの番号と出力のバイト列）。投げない */
export type GitExec = (args: string[], input?: string) => { status: number; out: Buffer };
/** 画面の束を辿る上限（12/25 main の app の .ts/.tsx は試験を除いて約2,000） */
export const PRECHECK_MAX_FILES = 6000;
/** 辿るコードのファイル */
export const PRECHECK_CODE_RE = /\.(?:ts|tsx|js|jsx|mjs|cjs)$/;
/** "use client" の頭を探す所から外す（Next の束に入らない: 拡張・台本・試験・公開物） */
export const PRECHECK_ROOT_EXCLUDE = ["chrome-extension", "scripts", "tests", "public", "node_modules"];
/** 画面の束に入るとビルドが止まる・サーバーの物が漏れる取り込み（node の組み込みは builtinModules から） */
export const PRECHECK_SERVER_SPECS: ReadonlySet<string> = new Set(["server-only", "next/headers"]);
const BUILTINS: ReadonlySet<string> = new Set(builtinModules.filter((m) => !m.startsWith("_")));
const RESOLVE_EXTS = [".ts", ".tsx", ".js", ".jsx", ".mjs", "/index.ts", "/index.tsx", "/index.js"];
const ROOT_GREP_RE = "^[[:space:]]*['\"]use client['\"]";
const OID_RE = /^[0-9a-f]{40}$/;

export type HazardKind = "node" | "builtin" | "server";
export type ParsedModule = { directive: "client" | "server" | null; specs: string[] };
export type ClientHazard = { file: string; spec: string; kind: HazardKind; via: string[] };
export type MainMerge = { state: "clean"; tree: string } | { state: "conflict"; files: string[] } | { state: "error" };
export type PrecheckTip = {
  tip: string; branch: string | null;
  /** この頭に入っている待ちの sha（merge-wait の waiting・頭9字） */
  carries: Array<{ sha: string; actor: string; at: string; queued?: boolean }>;
  /** main に無いコミットの数 */
  ahead: number;
  /** 統括役が入れないと書いた sha のうち、この頭に入っている物 */
  declinedInside: string[];
  main: MainMerge;
  /** main ときれいに合わさった時の変わるファイル */
  files: string[];
  /** 画面の束に main に無いサーバーの取り込み（合わせた木で辿る） */
  hazards: ClientHazard[];
  /** 画面の束を辿れたか（食い違い・git の誤りの時は false） */
  hazardChecked: boolean;
  /** 並べると食い違う相手（ほかの頭か合流の枝）とファイル */
  pairs: Array<{ other: string; files: string[] }>;
};
export type PrecheckFact = {
  mainHead: string; waiting: number; unresolved: string[];
  /** main の画面の束: 辿ったファイル数・頭の数・今あるサーバーの取り込み（基準・赤にしない） */
  mainReached: number; mainRoots: number; mainHazards: ClientHazard[]; truncated: boolean;
  /** 統括役の合流の枝で push を待つ頭（並べた時の食い違いだけを見る） */
  queues: Array<{ name: string; head: string }>;
  /** 並べた時の merge-tree が誤った組の数（0 でなければ注意の数を信じない） */
  pairErrors: number;
  tips: PrecheckTip[];
};

/** 画面の束に入れてはいけない取り込みの種類（node: の形・node の組み込み・サーバーだけの物）。外の包み（react・@supabase/…）は null */
export function hazardKind(spec: string): HazardKind | null {
  if (spec.startsWith("node:")) return "node";
  if (PRECHECK_SERVER_SPECS.has(spec)) return "server";
  if (spec.startsWith("@") || spec.startsWith(".")) return null;
  if (BUILTINS.has(spec)) return "builtin"; // builtinModules は fs/promises・stream/promises のような下の名も持つ
  return null;
}

/** 1つのファイルの頭の決まり（"use client"／"use server"）と、束に残る取り込み（型だけ・型の位置でしか使わない名の import は消える＝辿らない） */
export function importsOf(path: string, text: string): ParsedModule {
  const kind = /\.tsx$/.test(path) ? ts.ScriptKind.TSX : /\.jsx$/.test(path) ? ts.ScriptKind.JSX : /\.(?:js|mjs|cjs)$/.test(path) ? ts.ScriptKind.JS : ts.ScriptKind.TS;
  const isTs = kind === ts.ScriptKind.TS || kind === ts.ScriptKind.TSX;
  const sf = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, kind);
  let directive: ParsedModule["directive"] = null;
  for (const st of sf.statements) {
    if (!ts.isExpressionStatement(st) || !ts.isStringLiteral(st.expression)) break;
    if (st.expression.text === "use client") { directive = "client"; break; }
    if (st.expression.text === "use server") { directive = "server"; break; }
  }
  const specs = new Set<string>();
  const valueNames = new Set<string>();
  const visit = (n: ts.Node, inType: boolean): void => {
    if (ts.isImportDeclaration(n)) return;
    if (ts.isExportDeclaration(n) && n.isTypeOnly) return;
    if (ts.isExportSpecifier(n) && n.isTypeOnly) return;
    if (ts.isInterfaceDeclaration(n) || ts.isTypeAliasDeclaration(n)) return;
    if (ts.isHeritageClause(n)) {
      // class の extends は値（親の class を読む）・implements と interface の extends は型
      const valueSide = n.token === ts.SyntaxKind.ExtendsKeyword && !!n.parent && (ts.isClassDeclaration(n.parent) || ts.isClassExpression(n.parent));
      for (const ht of n.types) { if (valueSide) visit(ht.expression, inType); ht.typeArguments?.forEach((a) => visit(a, true)); }
      return;
    }
    const t = inType || ts.isTypeNode(n);
    if (ts.isCallExpression(n) && n.arguments.length && ts.isStringLiteralLike(n.arguments[0])) {
      const callee = n.expression;
      if (callee.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(callee) && callee.text === "require")) specs.add(n.arguments[0].text);
    }
    if (ts.isIdentifier(n) && !t) {
      const p = n.parent;
      const propName = !!p && ((ts.isPropertyAccessExpression(p) && p.name === n) || (ts.isPropertyAssignment(p) && p.name === n) || (ts.isQualifiedName(p) && p.right === n));
      if (!propName) valueNames.add(n.text);
    }
    ts.forEachChild(n, (c) => visit(c, t));
  };
  visit(sf, false);
  for (const st of sf.statements) {
    if (ts.isImportDeclaration(st) && ts.isStringLiteral(st.moduleSpecifier)) {
      const spec = st.moduleSpecifier.text, c = st.importClause;
      if (!c) { specs.add(spec); continue; } // import "x"（副作用）
      if (c.isTypeOnly) continue;
      const names: string[] = [];
      if (c.name) names.push(c.name.text);
      const nb = c.namedBindings;
      if (nb && ts.isNamespaceImport(nb)) names.push(nb.name.text);
      if (nb && ts.isNamedImports(nb)) for (const e of nb.elements) if (!e.isTypeOnly) names.push(e.name.text);
      // JS は消さない（型が無い）。TS は値として使う名が1つも無ければ消える（isolatedModules・verbatimModuleSyntax なし＝tsc と SWC の import elision）
      if (!isTs ? names.length > 0 : names.some((x) => valueNames.has(x))) specs.add(spec);
    } else if (ts.isExportDeclaration(st) && st.moduleSpecifier && ts.isStringLiteral(st.moduleSpecifier)) {
      if (st.isTypeOnly) continue;
      const ec = st.exportClause;
      if (ec && ts.isNamedExports(ec) && ec.elements.length && ec.elements.every((e) => e.isTypeOnly)) continue;
      specs.add(st.moduleSpecifier.text);
    } else if (ts.isImportEqualsDeclaration(st) && !st.isTypeOnly && ts.isExternalModuleReference(st.moduleReference) && ts.isStringLiteral(st.moduleReference.expression)) {
      specs.add(st.moduleReference.expression.text);
    }
  }
  return { directive, specs: [...specs] };
}

/** 取り込みの名をファイルの道に（"@/…" は倉庫の根・"./" "../" はそのファイルから）。外の包み・コードでない物（json・css）・木に無い物は null */
export function resolveSpec(from: string, spec: string, has: (p: string) => boolean): string | null {
  let base: string;
  if (spec.startsWith("@/")) base = spec.slice(2);
  else if (spec === "." || spec === ".." || spec.startsWith("./") || spec.startsWith("../")) base = posix.normalize(posix.join(posix.dirname(from), spec));
  else return null;
  base = base.replace(/\/+$/, "");
  if (!base || base.startsWith("..")) return null;
  if (PRECHECK_CODE_RE.test(base) && has(base)) return base;
  for (const e of RESOLVE_EXTS) if (has(base + e)) return base + e;
  const noJs = base.replace(/\.(?:js|jsx|mjs)$/, ""); // TS の "./x.js" → x.ts
  if (noJs !== base) for (const e of RESOLVE_EXTS) if (has(noJs + e)) return noJs + e;
  return null;
}

const hazardKey = (h: { file: string; spec: string }) => `${h.file}\t${h.spec}`;

/** "use client" の頭から取り込みを辿り、届いたファイルが直に取り込むサーバーの物を出す（via＝頭からの道）。"use server" のファイルは束に入らない＝その先は辿らない */
export function clientHazardsOf(
  has: (p: string) => boolean, roots: ReadonlyArray<string>, load: (paths: string[]) => ReadonlyMap<string, ParsedModule>, max = PRECHECK_MAX_FILES,
): { reached: number; roots: number; hazards: ClientHazard[]; truncated: boolean } {
  const parent = new Map<string, string | null>();
  const hazards = new Map<string, ClientHazard>();
  const chain = (p: string) => { const out: string[] = []; let c: string | null = p; while (c != null && out.length < 60) { out.unshift(c); c = parent.get(c) ?? null; } return out; };
  const uniq = [...new Set(roots)];
  let got = load(uniq);
  let wave = uniq.filter((r) => got.get(r)?.directive === "client");
  for (const r of wave) parent.set(r, null);
  const rootCount = wave.length;
  let truncated = false;
  while (wave.length) {
    const next: string[] = [];
    for (const p of wave) {
      const m = got.get(p);
      if (!m) continue;
      if (m.directive === "server") continue;
      for (const spec of m.specs) {
        const k = hazardKind(spec);
        if (k) { const h = { file: p, spec, kind: k, via: chain(p) }; if (!hazards.has(hazardKey(h))) hazards.set(hazardKey(h), h); continue; }
        const r = resolveSpec(p, spec, has);
        if (!r || parent.has(r)) continue;
        if (parent.size >= max) { truncated = true; continue; }
        parent.set(r, p);
        next.push(r);
      }
    }
    wave = next;
    got = next.length ? load(next) : new Map();
  }
  return { reached: parent.size, roots: rootCount, hazards: [...hazards.values()], truncated };
}

/** merge-tree --write-tree --name-only --no-messages -z の出力（0＝きれい・1＝食い違い・ほか＝誤り） */
export function parseMergeTree(status: number, out: string): MainMerge {
  const parts = out.split("\0").map((x) => x.trim()).filter(Boolean);
  const tree = parts[0] ?? "";
  if (status === 0 && OID_RE.test(tree)) return { state: "clean", tree };
  if (status === 1 && OID_RE.test(tree)) return { state: "conflict", files: [...new Set(parts.slice(1))] };
  return { state: "error" };
}

/** diff-tree -r -z --no-renames の出力（変わったファイル: 道と新しい物・消えた物は null） */
export function parseDiffTree(out: string): Array<{ path: string; oid: string | null }> {
  const tok = out.split("\0");
  const res: Array<{ path: string; oid: string | null }> = [];
  for (let i = 0; i + 1 < tok.length; i += 2) {
    const m = /^:(\d{6}) (\d{6}) ([0-9a-f]{40}) ([0-9a-f]{40}) ([A-Z])\d*$/.exec(tok[i].trim());
    if (!m) break;
    const path = tok[i + 1];
    res.push({ path, oid: m[5] === "D" || !m[2].startsWith("100") ? null : m[4] });
  }
  return res;
}

/** cat-file --batch の出力（バイトの長さで切る）。無い物は入れない */
export function parseCatBatch(buf: Buffer): Map<string, string> {
  const out = new Map<string, string>();
  let pos = 0;
  while (pos < buf.length) {
    const nl = buf.indexOf(0x0a, pos);
    if (nl < 0) break;
    const m = /^([0-9a-f]{40}) (\w+) (\d+)$/.exec(buf.toString("utf8", pos, nl));
    if (!m) { pos = nl + 1; continue; }
    const size = Number(m[3]);
    if (m[2] === "blob") out.set(m[1], buf.toString("utf8", nl + 1, nl + 1 + size));
    pos = nl + 1 + size + 1;
  }
  return out;
}

const txt = (r: { out: Buffer }) => r.out.toString("utf8");

/** 手元の git（投げない・大きな出力も読む） */
export function gitExecIn(cwd: string): GitExec {
  return (args, input) => {
    const r = spawnSync("git", args, { cwd, input, maxBuffer: 512 * 1024 * 1024, timeout: 120_000, windowsHide: true });
    return { status: r.status ?? -1, out: r.stdout ?? Buffer.alloc(0) };
  };
}

/** 木の読み（道 → 物・"use client" の頭・物の中身と取り込みの読みは物ごとに1回）。木ごとに git を1〜2回・中身は辿る波ごとに cat-file --batch を1回 */
export function treeReader(exec: GitExec) {
  const blobs = new Map<string, string>();
  const parsed = new Map<string, ParsedModule>();
  /** 木のコードのファイル（道 → 物）。読めなければ null */
  const indexOf = (tree: string): Map<string, string> | null => {
    const ls = exec(["ls-tree", "-r", "-z", "--full-tree", tree]);
    if (ls.status !== 0) return null;
    const index = new Map<string, string>();
    for (const e of txt(ls).split("\0")) {
      const m = /^(\d{6}) blob ([0-9a-f]{40})\t(.+)$/.exec(e);
      if (m && PRECHECK_CODE_RE.test(m[3])) index.set(m[3], m[2]);
    }
    return index;
  };
  /** "use client" と書いた行のあるファイル（頭の候補・本当に頭の決まりかは取り込みの読みで確かめる）。読めなければ null */
  const rootsOf = (tree: string, index: ReadonlyMap<string, string>): string[] | null => {
    const gr = exec(["grep", "-l", "-z", "-E", ROOT_GREP_RE, tree, "--", "*.ts", "*.tsx", "*.js", "*.jsx", ...PRECHECK_ROOT_EXCLUDE.map((d) => `:(exclude)${d}/**`)]);
    if (gr.status !== 0 && gr.status !== 1) return null;
    return txt(gr).split("\0").map((x) => (x.startsWith(`${tree}:`) ? x.slice(tree.length + 1) : x)).filter((x) => x && index.has(x));
  };
  const loadFor = (index: ReadonlyMap<string, string>) => (paths: string[]): ReadonlyMap<string, ParsedModule> => {
    const need = [...new Set(paths.map((p) => index.get(p)).filter((o): o is string => !!o && !blobs.has(o)))];
    if (need.length) {
      const r = exec(["cat-file", "--batch"], `${need.join("\n")}\n`);
      if (r.status === 0) for (const [o, t] of parseCatBatch(r.out)) blobs.set(o, t);
    }
    const res = new Map<string, ParsedModule>();
    for (const p of paths) {
      const o = index.get(p);
      if (!o || !blobs.has(o)) continue;
      const k = `${o}|${p.slice(p.lastIndexOf("."))}`;
      let m = parsed.get(k);
      if (!m) { m = importsOf(p, blobs.get(o) as string); parsed.set(k, m); }
      res.set(p, m);
    }
    return res;
  };
  return { indexOf, rootsOf, loadFor };
}

/** 1つの木の画面の束（"use client" から届くファイルとサーバーの取り込み）。読めなければ null */
export function clientHazardsAtTree(reader: ReturnType<typeof treeReader>, tree: string): ReturnType<typeof clientHazardsOf> | null {
  const index = reader.indexOf(tree);
  const roots = index ? reader.rootsOf(tree, index) : null;
  if (!index || !roots) return null;
  return clientHazardsOf((p) => index.has(p), roots, reader.loadFor(index));
}

/** 手元の git を読む（origin/main が読めなければ null）。ref は動かさない（読みと merge-tree・commit-tree・cat-file だけ） */
export function readPrecheck(exec: GitExec, f: MergeWaitFact): PrecheckFact | null {
  const rp = exec(["rev-parse", "origin/main^{commit}", "origin/main^{tree}"]);
  if (rp.status !== 0) return null;
  const [mainHead, mainTree] = txt(rp).split(/\r?\n/).map((x) => x.trim());
  if (!OID_RE.test(mainHead ?? "") || !OID_RE.test(mainTree ?? "")) return null;

  // 待ちと入れない sha を full に
  const want = [...new Set([...f.waiting.map((w) => w.sha), ...f.declined.map((d) => d.sha)])].filter((s) => /^[0-9a-f]{7,40}$/.test(s));
  const full = new Map<string, string>();
  if (want.length) {
    const cat = exec(["cat-file", "--batch-check"], `${want.join("\n")}\n`);
    if (cat.status !== 0) return null;
    const lines = txt(cat).split(/\r?\n/).filter((x) => x.trim());
    if (lines.length !== want.length) return null;
    want.forEach((s, i) => { const m = /^([0-9a-f]{40}) commit\b/.exec(lines[i]); if (m) full.set(s, m[1]); });
  }
  const waiting = f.waiting.filter((w) => full.has(w.sha));
  const unresolved = f.waiting.filter((w) => !full.has(w.sha)).map((w) => w.sha);

  // main の木と画面の束（基準）
  const reader = treeReader(exec);
  const mainIndex = reader.indexOf(mainTree);
  const mainRoots = mainIndex ? reader.rootsOf(mainTree, mainIndex) : null;
  if (!mainIndex || !mainRoots) return null;
  const loadFor = reader.loadFor;
  const mainHz = clientHazardsOf((p) => mainIndex.has(p), mainRoots, loadFor(mainIndex));
  const mainKeys = new Set(mainHz.hazards.map(hazardKey));

  // 枝の名（合流の枝は外す）と push 待ちの合流の枝
  const names = new Map<string, string>();
  const fr = exec(["for-each-ref", "--format=%(objectname)%09%(refname:short)", "refs/heads"]);
  if (fr.status === 0) for (const l of txt(fr).split(/\r?\n/)) {
    const [o, n] = l.split("\t");
    if (OID_RE.test(o ?? "") && n && !n.startsWith("tmp-merge-") && !names.has(o)) names.set(o, n.trim());
  }
  const queues: Array<{ name: string; head: string }> = [];
  const qr = exec(["for-each-ref", "--no-merged=origin/main", "--format=%(objectname)%09%(refname:short)", "refs/heads/tmp-merge-*"]);
  if (qr.status === 0) for (const l of txt(qr).split(/\r?\n/)) { const [o, n] = l.split("\t"); if (OID_RE.test(o ?? "") && n) queues.push({ name: n.trim(), head: o }); }

  // 合流の単位（頭）
  const fulls = [...new Set(waiting.map((w) => full.get(w.sha) as string))];
  let tipShas: string[] = [];
  if (fulls.length) {
    const ind = exec(["merge-base", "--independent", ...fulls]);
    if (ind.status !== 0) return null;
    tipShas = txt(ind).split(/\r?\n/).map((x) => x.trim()).filter((x) => OID_RE.test(x));
  }
  const declinedFull = new Map<string, string>();
  for (const d of f.declined) { const o = full.get(d.sha); if (o) declinedFull.set(o, d.sha); }

  const tips: PrecheckTip[] = [];
  const treesForPairs: Array<{ id: string; commit: string; files: Set<string> }> = [];
  let pairErrors = 0;
  /** main と合わせた仮のコミット（ref なし）。統括役が1本ずつ入れた時と同じ親（main・頭） */
  const virtualMerge = (tree: string, head: string): string | null => {
    const r = exec(["commit-tree", tree, "-p", mainHead, "-p", head, "-m", "merge-precheck（仮・ref なし）"]);
    const o = txt(r).trim();
    return r.status === 0 && OID_RE.test(o) ? o : null;
  };
  const filesOf = (tree: string) => {
    const r = exec(["diff-tree", "-r", "-z", "--no-renames", mainTree, tree]);
    return r.status === 0 ? parseDiffTree(txt(r)) : null;
  };
  for (const tip of tipShas) {
    const rl = exec(["rev-list", tip, "--not", "origin/main"]);
    const inTip = new Set(rl.status === 0 ? txt(rl).split(/\r?\n/).map((x) => x.trim()).filter((x) => OID_RE.test(x)) : []);
    const carries = waiting.filter((w) => inTip.has(full.get(w.sha) as string)).map((w) => ({ sha: w.sha, actor: w.actor, at: w.at, ...(w.queued ? { queued: true } : {}) }));
    const declinedInside = [...declinedFull.entries()].filter(([o]) => inTip.has(o)).map(([, s]) => s);
    const mt = exec(["merge-tree", "--write-tree", "--name-only", "--no-messages", "-z", "origin/main", tip]);
    const main = parseMergeTree(mt.status, txt(mt));
    const t: PrecheckTip = { tip, branch: names.get(tip) ?? null, carries, ahead: inTip.size, declinedInside, main, files: [], hazards: [], hazardChecked: false, pairs: [] };
    if (main.state === "clean") {
      const ch = filesOf(main.tree);
      if (ch) {
        t.files = ch.map((c) => c.path);
        const index = new Map(mainIndex);
        for (const c of ch) { if (c.oid && PRECHECK_CODE_RE.test(c.path)) index.set(c.path, c.oid); else index.delete(c.path); }
        const changedCode = ch.filter((c) => c.oid && PRECHECK_CODE_RE.test(c.path) && !PRECHECK_ROOT_EXCLUDE.some((d) => c.path.startsWith(`${d}/`))).map((c) => c.path);
        const changed = new Set(ch.map((c) => c.path));
        const roots = [...mainRoots.filter((p) => !changed.has(p)), ...changedCode];
        const hz = clientHazardsOf((p) => index.has(p), roots, loadFor(index));
        t.hazards = hz.hazards.filter((h) => !mainKeys.has(hazardKey(h)));
        t.hazardChecked = !hz.truncated;
        const v = virtualMerge(main.tree, tip);
        if (v) treesForPairs.push({ id: tip, commit: v, files: new Set(t.files) });
        else pairErrors++;
      }
    }
    tips.push(t);
  }
  // 合流の枝（push 待ち）も並べる相手に
  for (const q of queues) {
    const mt = exec(["merge-tree", "--write-tree", "--name-only", "--no-messages", "-z", "origin/main", q.head]);
    const m = parseMergeTree(mt.status, txt(mt));
    if (m.state !== "clean") continue;
    const ch = filesOf(m.tree);
    const v = ch ? virtualMerge(m.tree, q.head) : null;
    if (ch && v) treesForPairs.push({ id: q.name, commit: v, files: new Set(ch.map((c) => c.path)) });
    else pairErrors++;
  }
  // 並べると食い違う組（変わるファイルが重なる組だけ・main と合わせた仮のコミットどうし＝同じコミットを持つ枝の見かけの食い違いを出さない）
  for (let i = 0; i < treesForPairs.length; i++) for (let j = i + 1; j < treesForPairs.length; j++) {
    const a = treesForPairs[i], b = treesForPairs[j];
    if (![...a.files].some((x) => b.files.has(x))) continue;
    const r = exec(["merge-tree", "--write-tree", "--name-only", "--no-messages", "-z", a.commit, b.commit]);
    const m = parseMergeTree(r.status, txt(r));
    if (m.state === "error") { pairErrors++; continue; }
    if (m.state !== "conflict") continue;
    for (const [x, y] of [[a, b], [b, a]] as const) {
      const t = tips.find((tt) => tt.tip === x.id);
      if (t) t.pairs.push({ other: OID_RE.test(y.id) ? y.id.slice(0, 9) : y.id, files: m.files });
    }
  }
  tips.sort((a, b) => Math.min(...a.carries.map((c) => Date.parse(c.at))) - Math.min(...b.carries.map((c) => Date.parse(c.at))));
  return { mainHead: mainHead.slice(0, 9), waiting: f.waiting.length, unresolved, mainReached: mainHz.reached, mainRoots: mainHz.roots, mainHazards: mainHz.hazards, truncated: mainHz.truncated, queues, pairErrors, tips };
}

/** 頭ごとの色（赤＝作業員に返す・注意＝並べる順の問題・緑＝機械で読める門は通る）と理由 */
export function tipVerdict(t: PrecheckTip): { color: "赤" | "注意" | "緑"; reasons: string[] } {
  const red: string[] = [], warn: string[] = [];
  const few = (xs: string[], n = 3) => (xs.length > n ? `${xs.slice(0, n).join("・")} ほか${xs.length - n}` : xs.join("・"));
  if (t.main.state === "conflict") red.push(`main と食い違う ${t.main.files.length}（${few(t.main.files)}）`);
  if (t.main.state === "error") red.push("main と合わせる git が誤った");
  if (t.declinedInside.length) red.push(`統括役が入れないと書いた sha を含む（${few(t.declinedInside)}）`);
  for (const h of t.hazards.slice(0, 3)) red.push(`画面の束に新しく ${h.spec}（${h.via.slice(-3).join(" → ")}）`);
  if (t.hazards.length > 3) red.push(`画面の束の新しいサーバーの取り込み ほか${t.hazards.length - 3}`);
  if (t.main.state === "clean" && !t.hazardChecked) warn.push("画面の束を辿り切れなかった");
  for (const p of t.pairs) warn.push(`${p.other} と並べると食い違う ${p.files.length}（${few(p.files)}）`);
  if (red.length) return { color: "赤", reasons: [...red, ...warn] };
  if (warn.length) return { color: "注意", reasons: warn };
  return { color: "緑", reasons: [] };
}

const jstMdHm = (iso: string) => new Date(Date.parse(iso) + 9 * 3_600_000).toISOString().slice(5, 16).replace("T", " ");

/** 画面と work_log に出す行（1行目＝数・2行目から頭ごと・古い報告の順） */
export function precheckLines(p: PrecheckFact | null): string[] {
  if (!p) return ["合流の前の門: 手元の git（origin/main）か work_log を読めなかった"];
  const vs = p.tips.map((t) => ({ t, v: tipVerdict(t) }));
  const n = (c: string) => vs.filter((x) => x.v.color === c).length;
  const head = `合流の前の門（#1674 v1・機械で読める門だけ・origin/main ${p.mainHead}）: 待ちの sha ${p.waiting} → 合流の単位（頭）${p.tips.length}: 緑 ${n("緑")}・注意 ${n("注意")}・赤 ${n("赤")}`
    + `${p.unresolved.length ? `・手元に無い ${p.unresolved.length}` : ""}${p.queues.length ? `・push 待ちの合流の枝 ${p.queues.map((q) => q.name).join("・")}` : ""}`
    + `（画面の束: "use client" ${p.mainRoots}・辿った ${p.mainReached}・main に今ある取り込み ${p.mainHazards.length}${p.truncated ? "・上限で切った" : ""}）${p.pairErrors ? `・並べた時の git の誤り ${p.pairErrors}` : ""}・門の試験・limit-guard・tsc-remote はまだ見ていない（v2）`;
  const lines = [head];
  for (const { t, v } of vs) {
    const actors = [...new Set(t.carries.map((c) => c.actor.replace(/^作業員/, "")))].join("・");
    const oldest = t.carries.reduce<string | null>((a, c) => (!a || Date.parse(c.at) < Date.parse(a) ? c.at : a), null);
    const queued = t.carries.filter((c) => c.queued).length;
    lines.push(`- ${v.color} ${t.tip.slice(0, 9)}（${t.branch ?? "枝の名なし"}・${actors || "?"}・待ち ${t.carries.length}本${queued ? `（合流の枝 ${queued}）` : ""}・main より ${t.ahead}・一番古い報告 ${oldest ? jstMdHm(oldest) : "?"}）${v.reasons.length ? `: ${v.reasons.join("／")}` : ""}`);
  }
  return lines;
}
