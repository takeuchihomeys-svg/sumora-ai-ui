/**
 * 宙に浮いた物差し（quality_daily に書かれるのに、書き手の外のコードがどこも読まず、開いた台帳の行にも名前が出ない族）を数える純関数。
 *
 * 2026-12-31 統括役（台帳 #1608 の部品の2つ目＝物差し・#1603「物差しの読み手と赤の線の在庫」・竹内さん 12/26 0時「手つけてないこと多い・忘れてる」KB 5b0ed51c・
 *   12/24 17時「他の部分とかも土台とかちゃんと整えて」KB d746ec63）:
 *   12/31 05時台の読むだけの数え（45日の控えの121族）: 書き手の外のコードが読む 92・開いた台帳の行だけ 14・宙に浮いた 14・退いた 1。
 *   14族を目で読んで分かった誤りの型（ここで直した）:
 *     ① 名前の表（scripts/lib/domain-close.ts・scripts/lib/map-type-table.ts の { metric: "…" } で value の欄が無い行）は読み手の表＝読みに数える。
 *        書く形は「metric: の直ぐ後ろの名前」で、同じ行か前後3行の頭に value の欄がある時だけ（isWriteAt）。
 *     ② 朝の1枚に数を出す族（試験の費用・晩の札の通過・条件の読み残し）は、DB の行は履歴で、読み手は朝の1枚。外しの名簿に「どの字で出るか」を書き、
 *        その字がコードに実在するかを毎回点検する（字が消えたら宙に浮いた側へ戻る）。
 *     ③ 台帳の行が「phrase_*」のように族の頭をまとめて持つ形は、その頭で始まる族のつながりに数える。
 *
 * 入口（どれも読むだけ）:
 *   - quality_daily の直近の窓（既定7日）の metric と source（書き手）→ 族（metricFamily＝「:」の前・stall-detectors の正本）
 *   - コード（scripts/ と app/ の試験でないファイル・行の頭が注の行は除く）→ indexCodeFile の索引（1回の通り）
 *   - 台帳の開いた行（done・dropped でない）の文（題・済みの形・次の手・試験の結果・止まり）。数えの行そのもの（#1603・#1608）は除く
 *   - 外しの名簿 METRIC_ORPHAN_EXEMPT（下）・退いた族（stall-detectors の RETIRED_METRIC_FAMILIES）
 * つながり（上から順に見る）:
 *   退いた → 数えない
 *   code   ＝書き手の外のファイルが名前を読む（字の名前・名前の定数・.eq/.like/.in/.or の metric）か、書き手のファイル自身が select の鎖で読む
 *   ledger ＝開いた台帳の行に「族:」（コロン付き）・「族」の語（その族に「:」の無い名がある時だけ）・「頭_*」
 *   exempt ＝外しの名簿の訳が正しい（朝の1枚の字が実在する／わざと読み手なしは台帳の番号か「台帳なし（訳）」）
 *   それ以外＝宙に浮いた
 * 出口: 宙に浮いた族（新しい順）と数。朝の self-improve の夜の回が quality_daily core:metric_floating（value＝宙に浮いた族の数・n＝窓に書かれた族の数）に書き、
 *   流れの点検の行 metric_floating（scripts/lib/improve-flow-bottlenecks.ts）が見る。DB・LLM・ファイルの読み書きはここではしない（読みは ./metric-orphans-run.ts）。
 */
import { dropCommentLines, metricReadsOf } from "./flow-read-writers";
import { metricFamily } from "./stall-detectors";
import { NO_LEDGER_RE } from "./switch-orphans";

export type QdRowLite = { day: string; metric: string; source: string | null };
export type FamilyWritten = { family: string; metrics: string[]; days: string[]; source: string | null };
export type HeadRefs = { readColon: boolean; readBare: boolean; readLike: boolean; readQuery: boolean; write: boolean; selectRead: boolean };
export type ConstDef = { name: string; head: string; form: "colon" | "bare" | "like" };
/** likePrefixes＝select の鎖の頭の一致の読み（族の頭になる物だけ） */
export type FileIndex = { path: string; refs: Record<string, HeadRefs>; defs: ConstDef[]; idents: string[]; writeIdents: string[]; likePrefixes: string[] };
/** 外しの名簿の1行: sheet＝朝の1枚に数が出る（file に mark の字がある事を毎回点検）・no_reader＝わざと読み手なし（訳に台帳の番号か「台帳なし（訳）」） */
export type MetricExempt = { kind: "sheet"; file: string; mark: string; why: string } | { kind: "no_reader"; why: string };
export type MetricOrphan = { family: string; writtenDays: number; lastDay: string; writer: string | null; metrics: string[]; exemptBad?: string };
export type MetricOrphanResult = {
  windowDays: number;
  /** 窓に書かれた族の数 */
  written: number;
  /** 書き手の外のコードが読む（書き手自身の select の読みを含む） */
  code: number;
  /** コードは読まないが開いた台帳の行に名前が出る */
  ledger: number;
  /** 外しの名簿（訳が正しい物） */
  exempt: number;
  /** 退いた族 */
  retired: number;
  /** 宙に浮いた族（新しい順） */
  floating: MetricOrphan[];
};

/** 窓の既定（日） */
export const METRIC_ORPHAN_WINDOW_DAYS = 7;
/** 数えの行そのもの（族の名を並べて書くので、つながりに数えない） */
export const METRIC_ORPHAN_SELF_ROWS: ReadonlyArray<number> = [1603, 1608];
/** 数えの台本そのもの（外しの名簿の名を持つので、読みに数えない） */
export const METRIC_ORPHAN_SELF_FILES: ReadonlyArray<string> = ["scripts/lib/metric-orphans.ts", "scripts/lib/metric-orphans-run.ts"];

/**
 * 外しの名簿（族 → 訳）。足す時は訳を必ず書く。sheet は朝の1枚に出る字（mark）が file に実在する事を毎回点検する（字が消えたら宙に浮いた側へ戻る）。
 * 2026-12-31 統括役（#1608）: 12/31 05時台に目で読んだ物（self-improve の行の番号は 12c412adc の時点）。
 */
export const METRIC_ORPHAN_EXEMPT: Readonly<Record<string, MetricExempt>> = {
  exam_cost_usd: { kind: "sheet", file: "scripts/self-improve.ts", mark: "### 試験（前の24時間に走った回・exam_runs）", why: "朝の1枚の「試験（前の24時間に走った回）」の行に費用が出る（DB の行は履歴・self-improve が書く）・12/31 統括役 #1608" },
  exam_worse_runs: { kind: "sheet", file: "scripts/self-improve.ts", mark: "### 試験（前の24時間に走った回・exam_runs）", why: "同じ行に「確かな悪化のあった本」が出る（DB の行は履歴）・12/31 統括役 #1608" },
  exam_owner_pass: { kind: "sheet", file: "scripts/self-improve.ts", mark: "runExamOwnerPass", why: "朝の1枚に runExamOwnerPass の行（試験の竹内さんの問題での通り具合）が出る（DB の行は履歴・#1649）・12/31 統括役 #1608" },
  cond_unread_top: { kind: "sheet", file: "scripts/self-improve.ts", mark: "./lib/cond-unread-daily", why: "朝の1枚に条件の読み残しの言い方の上位と人数の行が出る（COND_UNREAD_DAILY の段の時・DB の行は履歴）・12/31 統括役 #1608" },
  // 2026-12-31 05時台 統括役（#1608・本番に読むだけで当てた 6族を目で読んだ）: 朝の1枚に出る2つ・同じ数を流れの点検が別の記録から読む控え2つ
  mindset: { kind: "sheet", file: "scripts/self-improve.ts", mark: "決め手の残りが読めた（決めに行く場面の状態だけ", why: "朝の1枚に「決め手の残りが読めた（決めに行く場面の状態だけ・前の24時間）」の行が出る（同じ回に書く行と同じ数・DB の行は履歴・#795）・12/31 統括役 #1608" },
  morning_search: { kind: "sheet", file: "scripts/self-improve.ts", mark: "- 物件検索の数", why: "朝の1枚が書き手の台本 scripts/search-morning-counts.ts を走らせて「- 物件検索の数」の1行を載せる（DB の行は履歴）・12/31 統括役 #1608" },
  self_improve: { kind: "no_reader", why: "台帳なし（同じ数＝落ちた節の名を流れの点検 self_improve_sections が cron_run_logs の result_json.sectionFails から読む・quality_daily の行は履歴の控え）・12/31 統括役 #1608" },
  switch_effect: { kind: "no_reader", why: "台帳なし（同じ判定を流れの点検 switch_effect_loop が exam-cache/switch-effect-verdict.json から読む・quality_daily の行は晩ごとの控え・#1704）・12/31 統括役 #1608" },
};

/** 族の名として読む字（英字で始まる・英数字と _ -） */
const FAMILY_NAME_RE = /^[A-Za-z][A-Za-z0-9_-]*$/;

/** quality_daily の行から族ごとの名・日・書き手（一番新しい日の source）。族の名にならない物は外す */
export function familiesWritten(rows: ReadonlyArray<QdRowLite>): FamilyWritten[] {
  const by = new Map<string, { metrics: Set<string>; days: Set<string>; src: { day: string; source: string } | null }>();
  for (const r of rows) {
    const metric = String(r.metric ?? "");
    const f = metricFamily(metric);
    if (!FAMILY_NAME_RE.test(f) || !/^\d{4}-\d{2}-\d{2}/.test(String(r.day ?? ""))) continue;
    const day = String(r.day).slice(0, 10);
    const x = by.get(f) ?? { metrics: new Set<string>(), days: new Set<string>(), src: null };
    x.metrics.add(metric);
    x.days.add(day);
    const s = String(r.source ?? "").trim();
    if (s && (!x.src || day > x.src.day)) x.src = { day, source: s };
    by.set(f, x);
  }
  return [...by].map(([family, x]) => ({ family, metrics: [...x.metrics].sort(), days: [...x.days].sort(), source: x.src?.source ?? null })).sort((a, b) => a.family.localeCompare(b.family));
}

/** source の字から書き手のファイル（has で実在を確かめる）: 道の形・cron/<名>・台本の名（scripts/<名>.ts か scripts/lib/<名>.ts） */
export function writerPathsOf(source: string | null | undefined, has: (p: string) => boolean): string[] {
  const s = String(source ?? "").trim();
  if (!s) return [];
  const p = s.match(/^((?:scripts|app)\/[\w./-]+?\.tsx?)/)?.[1];
  if (p) return has(p) ? [p] : [];
  const cron = s.match(/(?:^|\/)cron\/([\w-]+)/)?.[1];
  if (cron) return [`app/api/cron/${cron}/route.ts`].filter(has);
  const name = s.match(/^([\w-]+)(?=$|[:：（(\s])/)?.[1];
  return name ? [`scripts/${name}.ts`, `scripts/lib/${name}.ts`].filter(has) : [];
}

/** s の i の位置の名前が「書く形」か: 直ぐ前が metric: で、同じ行か前後3行の頭に value の欄がある（{ metric: "…", value: … } の形） */
export function isWriteAt(s: string, i: number): boolean {
  const ls = s.lastIndexOf("\n", i - 1) + 1;
  if (!/(?:^|[^\w$.])metric["']?\s*:\s*$/.test(s.slice(ls, i))) return false;
  let le = s.indexOf("\n", i);
  if (le < 0) le = s.length;
  if (/\bvalue["']?\s*[:,}]/.test(s.slice(ls, le))) return true;
  let a = ls, b = le;
  for (let k = 0; k < 3 && a > 0; k++) a = s.lastIndexOf("\n", a - 2) + 1;
  for (let k = 0; k < 3 && b < s.length; k++) { const n = s.indexOf("\n", b + 1); b = n < 0 ? s.length : n; }
  const lineHead = /(^|\n)\s*["']?value["']?\s*[:,}]/;
  return lineHead.test(s.slice(a, ls)) || lineHead.test(s.slice(le, b));
}

/** select の鎖（.from("quality_daily") の後の最初の動詞が select）の切れ（次の .from( まで）。delete・update・upsert・insert の鎖は入れない */
function selectSegmentsOf(s: string): string[] {
  return s.split(/(?=\.from\()/).filter((seg) => /^\.from\(\s*["'`]quality_daily["'`]\s*\)/.test(seg) && /\.(select|delete|update|upsert|insert)\(/.exec(seg)?.[1] === "select");
}

/** select の鎖の metric の頭（書き手のファイル自身が読む物・delete や upsert の鎖は数えない） */
export function selectReadHeadsOf(src: string): string[] {
  const heads = new Set<string>();
  for (const seg of selectSegmentsOf(dropCommentLines(String(src ?? "")))) for (const h of metricReadsOf(seg).heads) heads.add(h);
  return [...heads].sort();
}

/** select の鎖の頭の一致の読み（.like("metric", "search_%")・.or("metric.like.x_*") の「search_」「x_」）。12/31 の実物は self-improve の search_ の1つ */
export function selectLikePrefixesOf(src: string): string[] {
  const out = new Set<string>();
  for (const seg of selectSegmentsOf(dropCommentLines(String(src ?? "")))) {
    for (const m of seg.matchAll(/\.i?like\(\s*["']metric["']\s*,\s*["'`]([A-Za-z][A-Za-z0-9_-]*)[%*]/g)) out.add(m[1]);
    for (const m of seg.matchAll(/metric\.i?like\.([A-Za-z][A-Za-z0-9_-]*)[%*]/g)) out.add(m[1]);
  }
  return [...out].sort();
}

const LIT_RE = /["'`]([A-Za-z][A-Za-z0-9_-]*)(:|["'`%*])/g;
const DEF_BEFORE_RE = /(?:^|[^\w$])const\s+([A-Z][A-Z0-9_]+)\s*(?::[^=\n]+)?=\s*$/;
const IDENT_RE = /\b[A-Z][A-Z0-9]*_[A-Z0-9_]+\b/g;

/** 1つのファイルの索引（1回の通り・注の行は除く）: 族の名の字の読み／書き・名前の定数・大文字の名前の使い方 */
export function indexCodeFile(path: string, src: string, families: ReadonlySet<string>): FileIndex {
  const s = dropCommentLines(String(src ?? ""));
  const refs: Record<string, HeadRefs> = {};
  const get = (h: string) => (refs[h] ??= { readColon: false, readBare: false, readLike: false, readQuery: false, write: false, selectRead: false });
  const defs: ConstDef[] = [];
  let m: RegExpExecArray | null;
  LIT_RE.lastIndex = 0;
  while ((m = LIT_RE.exec(s))) {
    const head = m[1];
    if (!families.has(head)) continue;
    const form = m[2] === ":" ? "colon" : m[2] === "%" || m[2] === "*" ? "like" : "bare";
    const d = DEF_BEFORE_RE.exec(s.slice(s.lastIndexOf("\n", m.index - 1) + 1, m.index));
    if (d) { defs.push({ name: d[1], head, form }); continue; }
    const r = get(head);
    if (isWriteAt(s, m.index)) r.write = true;
    else if (form === "colon") r.readColon = true;
    else if (form === "like") r.readLike = true;
    else r.readBare = true;
  }
  let likePrefixes: string[] = [];
  if (/["'`]metric["'`]|metric\.(?:eq|like|ilike|in)\./.test(s)) {
    for (const h of metricReadsOf(s).heads) if (families.has(h)) get(h).readQuery = true;
    for (const h of selectReadHeadsOf(s)) if (families.has(h)) get(h).selectRead = true;
    likePrefixes = selectLikePrefixesOf(s).filter((p) => p.length >= 2 && [...families].some((f) => f.startsWith(p)));
  }
  const idents = new Set<string>(), writeIdents = new Set<string>();
  IDENT_RE.lastIndex = 0;
  while ((m = IDENT_RE.exec(s))) (isWriteAt(s, m.index) ? writeIdents : idents).add(m[0]);
  return { path, refs, defs, idents: [...idents], writeIdents: [...writeIdents], likePrefixes };
}

/** 外しの名簿の1行の誤り（無ければ null）。src＝名簿の file の中身 */
export function exemptProblemOf(ex: MetricExempt, src: ReadonlyMap<string, string>): string | null {
  if (!String(ex.why ?? "").trim()) return "訳が無い";
  if (ex.kind === "no_reader") return /#\d{2,5}(?!\d)/.test(ex.why) || NO_LEDGER_RE.test(ex.why.normalize("NFKC")) ? null : "訳に台帳の番号も「台帳なし（訳）」も無い";
  const body = src.get(ex.file);
  if (body == null) return `朝の1枚の書き手 ${ex.file} が無い`;
  return String(ex.mark ?? "").trim() && dropCommentLines(body).includes(ex.mark) ? null : `朝の1枚の字「${ex.mark}」が ${ex.file} に無い`;
}

/** 台帳の開いた行の文から: 「族:」の頭・英字の語・「頭_*」の頭 */
export function ledgerTokensOf(texts: ReadonlyArray<string>): { colonHeads: Set<string>; words: Set<string>; globs: Set<string> } {
  const colonHeads = new Set<string>(), words = new Set<string>(), globs = new Set<string>();
  for (const t of texts) {
    const s = String(t ?? "");
    for (const m of s.matchAll(/(?<![A-Za-z0-9_])([A-Za-z][A-Za-z0-9_-]*):/g)) colonHeads.add(m[1]);
    for (const m of s.matchAll(/(?<![A-Za-z0-9_-])([A-Za-z][A-Za-z0-9_-]*)(?![A-Za-z0-9_-])/g)) words.add(m[1]);
    for (const m of s.matchAll(/(?<![A-Za-z0-9_])([A-Za-z][A-Za-z0-9]*_)\*/g)) globs.add(m[1]);
  }
  return { colonHeads, words, globs };
}

export function metricOrphans(input: {
  families: ReadonlyArray<FamilyWritten>;
  files: ReadonlyArray<FileIndex>;
  /** done・dropped でない台帳の行 */
  ledger: ReadonlyArray<{ id: number; text: string }>;
  exempt?: Readonly<Record<string, MetricExempt>>;
  /** 外しの名簿の file の中身（sheet の字の点検） */
  exemptSrc?: ReadonlyMap<string, string>;
  retired?: Readonly<Record<string, string>>;
  windowDays?: number;
  selfRows?: ReadonlyArray<number>;
  selfFiles?: ReadonlyArray<string>;
}): MetricOrphanResult {
  const exempt = input.exempt ?? METRIC_ORPHAN_EXEMPT, retired = input.retired ?? {}, exemptSrc = input.exemptSrc ?? new Map<string, string>();
  const selfRows = new Set(input.selfRows ?? METRIC_ORPHAN_SELF_ROWS), selfFiles = new Set(input.selfFiles ?? METRIC_ORPHAN_SELF_FILES);
  const files = input.files.filter((f) => !selfFiles.has(f.path));
  const paths = new Set(input.files.map((f) => f.path));
  // 頭 → その名の字を持つファイル・名前の定数 → それを使うファイル（読み／書き）の逆引き（族ごとに全部のファイルを舐めない）
  const byHead = new Map<string, FileIndex[]>();
  for (const f of files) for (const h of Object.keys(f.refs)) (byHead.get(h) ?? byHead.set(h, []).get(h)!).push(f);
  const defs = files.flatMap((f) => f.defs.map((d) => ({ ...d, file: f.path })));
  const defNames = new Set(defs.map((d) => d.name));
  const identRead = new Map<string, string[]>(), identWrite = new Map<string, string[]>();
  for (const f of files) {
    for (const n of f.idents) if (defNames.has(n)) (identRead.get(n) ?? identRead.set(n, []).get(n)!).push(f.path);
    for (const n of f.writeIdents) if (defNames.has(n)) (identWrite.get(n) ?? identWrite.set(n, []).get(n)!).push(f.path);
  }
  const prefixReads = files.flatMap((f) => (f.likePrefixes ?? []).map((p) => ({ p, path: f.path })));
  const tok = ledgerTokensOf(input.ledger.filter((r) => !selfRows.has(r.id)).map((r) => r.text));
  const out: MetricOrphanResult = { windowDays: input.windowDays ?? METRIC_ORPHAN_WINDOW_DAYS, written: input.families.length, code: 0, ledger: 0, exempt: 0, retired: 0, floating: [] };
  for (const fam of input.families) {
    const F = fam.family;
    if (retired[F]) { out.retired++; continue; }
    const bare = fam.metrics.includes(F);
    const myDefs = defs.filter((d) => d.head === F && (d.form !== "bare" || bare));
    const holders = byHead.get(F) ?? [];
    const writers = new Set(writerPathsOf(fam.source, (p) => paths.has(p)));
    for (const f of holders) if (f.refs[F].write) writers.add(f.path);
    for (const d of myDefs) for (const p of identWrite.get(d.name) ?? []) writers.add(p);
    const litRead = holders.some((f) => {
      const r = f.refs[F];
      return writers.has(f.path) ? r.selectRead : r.readColon || r.readLike || r.readQuery || (bare && r.readBare);
    });
    const constRead = myDefs.some((d) => (identRead.get(d.name) ?? []).some((p) => p !== d.file && !writers.has(p)));
    const prefixRead = prefixReads.some((x) => F.startsWith(x.p));
    if (litRead || constRead || prefixRead) { out.code++; continue; }
    if (tok.colonHeads.has(F) || (bare && tok.words.has(F)) || [...tok.globs].some((g) => F.startsWith(g))) { out.ledger++; continue; }
    const ex = exempt[F];
    const bad = ex ? exemptProblemOf(ex, exemptSrc) : null;
    if (ex && !bad) { out.exempt++; continue; }
    const days = [...fam.days].sort();
    out.floating.push({ family: F, writtenDays: days.length, lastDay: days[days.length - 1] ?? "", writer: fam.source, metrics: fam.metrics.slice(0, 5), ...(bad ? { exemptBad: bad } : {}) });
  }
  out.floating.sort((a, b) => b.lastDay.localeCompare(a.lastDay) || b.writtenDays - a.writtenDays || a.family.localeCompare(b.family));
  return out;
}

/** 朝の1枚の行（数と新しい順の先頭） */
export function metricOrphanLines(r: MetricOrphanResult, top = 10): string[] {
  const head = `### 宙に浮いた物差し（書かれるのに書き手の外のコードが読まず、開いた台帳の行にも出ない族・台帳 #1608）: ${r.floating.length}族（直近${r.windowDays}日に書かれた族 ${r.written}・コードが読む ${r.code}・台帳の行だけ ${r.ledger}・外しの名簿 ${r.exempt}・退いた ${r.retired}）`;
  return [head, ...r.floating.slice(0, top).map((o) => `- ${o.family}（${o.writtenDays}日・最後 ${o.lastDay.slice(5)}・書き手 ${String(o.writer ?? "不明").slice(0, 60)}）${o.exemptBad ? `｜外しの名簿の誤り: ${o.exemptBad}` : ""}`)];
}
