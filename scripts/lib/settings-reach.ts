// scripts/lib/settings-reach.ts — 書いた設定が本番で効いているかの点検の部品（純関数＋ファイルの読み・LLM なし・DB なし）
//
// 2026-12-23 作業員W2（台帳 #1481・竹内さん「他に何か改善できるとこあるんやったら、ちゃんと土台整えて改善する」）:
//   拡張を開く時の重さを測って、書いたのに効いていない設定が2つ見つかった（統括役の本番の実測）。どちらも「書いた＝効いた」と思い込める形:
//   (i)  関数の場所: app/api/property-pickups/route.ts の export const preferredRegion = "sin1" が本番で効いていない（X-Vercel-Id が kix1::iad1）。
//        → 口ごとに「書いた場所（preferredRegion・vercel.json の functions.<path>.regions）」と「本当の場所（X-Vercel-Id の2つ目）」を比べる。
//   (ii) 段の表: JUDGE_PARALLEL_LOAD・CUSTOMER_ID_CONV_NARROW は rollout_overrides で pct:10 なのに、読む所が入れ物（runWithSwitchStage）の外＝会話 id が無く pct は効かない
//        （本番ログ [switch-stage:no-ctx] JUDGE_PARALLEL_LOAD table=unknown）。入れ物の外で効くのは all と off だけ。
//        → 表で pct・yuma の名前のうち、読む所がどの入れ物からも届かない物を数える（コードの読みだけ・下の「見つけ方」）。
//   見つけ方（(ii)・静的な近似・本番のログは台本から読めないため）:
//     入れ物のファイル＝コメントを除いて enterSwitchStage( ／ runWithSwitchStage( ／ prepareSwitchStage( を呼ぶファイル（switch-stage.ts 自身は除く）。
//     名前を読む所（stagedOn("X")・stagedOnGlobal("X") 等）のファイルが、①ほかの入れ物のファイルから import で届く、または ②そのファイルの中で入れ物に入る呼び出しが読みより前にある
//     → 入れ物の中で読まれうる。どの読む所もそうでなければ「入れ物の外でしか読まれない」。
//     入れ物が switchStageCtxForCustomer（API_SWITCH_STAGE_ENTRY=on の時だけ入る）だけの物は「API_SWITCH_STAGE_ENTRY の時だけ」と分けて出す。
//     stageOnNow("X", 会話)・clientStagedOnFor("X", 会話) は会話 id を自分で渡す形＝効くので数えない。読み込み時の定数（STAGED_SWITCHES の loadTimeOnly）は pct・yuma が効かない物として数える。
//   2026-12-23 作業員W1（統括役の頼み・台帳 #1473 の続き）: 入れ物に入る呼び出しを1つずつ分ける（ファイル単位で決めない）:
//     id＝会話 id つき（pct・yuma が効く）／no_id＝loadSwitchStageCtx(null)・conversationId: null（入れ物の中だが pct・yuma は効かない・all／off は効く）／
//     gated＝switchStageCtxForCustomer の口（API_SWITCH_STAGE_ENTRY の時だけ）。同じファイルの読みは、読みより前の一番近い入る呼び出しで決める
//     （一覧の口が無条件に null で入り、同じファイルに ?id= の口がある形を gated にしない）。名前は 届く入れ物に id が1つでもあれば数えない→no_id があれば ctx_no_id→残りは gated_entry
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { stagedOnNamesInCode } from "./stage-coverage";

// ─── (i) 関数の場所 ──────────────────────────────────────────────
export type RegionDecl = { route: string; file: string; want: string[]; via: "preferredRegion" | "vercel.json" };
export type RegionMiss = { route: string; file: string; want: string[]; got: string | null; via: RegionDecl["via"] };

/** route のファイル（app/api/a/[id]/route.ts）から呼ぶ道（/api/a/_probe）。app の外・route でない物は null */
export function routePathOfFile(rel: string): string | null {
  const p = rel.replace(/\\/g, "/").replace(/^\.\//, "");
  const m = p.match(/^app\/(.+)\/route\.tsx?$/);
  if (!m) return null;
  const segs = m[1].split("/").filter((s) => !/^\(.+\)$/.test(s)).map((s) => (/^\[.+\]$/.test(s) ? "_probe" : s));
  return "/" + segs.join("/");
}
/** コードの preferredRegion（"sin1" か ["sin1","hnd1"]）。無ければ null */
export function preferredRegionsInCode(code: string): string[] | null {
  const m = stripComments(code).match(/export\s+const\s+preferredRegion\s*(?::[^=]+)?=\s*(\[[^\]]*\]|["'`][^"'`]+["'`])/);
  if (!m) return null;
  const v = m[1].trim();
  return v.startsWith("[") ? [...v.matchAll(/["'`]([^"'`]+)["'`]/g)].map((x) => x[1]) : [v.slice(1, -1)];
}
/** vercel.json の functions.<path>.regions（route のファイルの物だけ） */
export function regionDeclsFromVercelJson(text: string | null): RegionDecl[] {
  if (!text) return [];
  let j: { functions?: Record<string, { regions?: unknown }> };
  try { j = JSON.parse(text); } catch { return []; }
  const out: RegionDecl[] = [];
  for (const [file, cfg] of Object.entries(j.functions ?? {})) {
    const regions = Array.isArray(cfg?.regions) ? (cfg.regions as unknown[]).filter((x): x is string => typeof x === "string") : [];
    const route = routePathOfFile(file);
    if (route && regions.length) out.push({ route, file: file.replace(/\\/g, "/"), want: regions, via: "vercel.json" });
  }
  return out;
}
/** X-Vercel-Id（"kix1::iad1::abcd-123"）の関数の場所（2つ目）。関数を通らない返り（"kix1::abcd"）は null */
export function functionRegionOfVercelId(id: string | null | undefined): string | null {
  const parts = String(id ?? "").split("::").map((s) => s.trim()).filter(Boolean);
  return parts.length >= 3 && /^[a-z]{3}\d+$/.test(parts[1]) ? parts[1] : null;
}
/** 書いた場所と本当の場所の食い違い（純関数）。本当の場所が分からない口は unknown に */
export function regionMisses(decls: ReadonlyArray<RegionDecl>, observed: ReadonlyMap<string, string | null>): { miss: RegionMiss[]; ok: number; unknown: string[] } {
  const miss: RegionMiss[] = [], unknown: string[] = [];
  let ok = 0;
  for (const d of decls) {
    const got = observed.get(d.route) ?? null;
    if (!got) { unknown.push(d.route); continue; }
    if (d.want.includes(got)) ok++; else miss.push({ ...d, got });
  }
  return { miss, ok, unknown };
}

// ─── (ii) 段の表の pct・yuma が入れ物の外でしか読まれない ──────────────
export function stripComments(code: string): string {
  return code.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:"'`\\])\/\/[^\n]*/g, "$1");
}
const CONTAINER_RE = /\b(?:enterSwitchStage|runWithSwitchStage|prepareSwitchStage)\(/;
/** コメントを除いた本文で、入れ物に入る呼び出しの最初の位置（無ければ -1） */
export function containerCallIndex(code: string): number {
  const m = stripComments(code).match(CONTAINER_RE);
  return m?.index ?? -1;
}
/** コメントを除いた本文で、名前を読む最初の位置（無ければ -1） */
export function readIndexOf(code: string, name: string): number { return readIndexIn(stripComments(code), name); }
function readIndexIn(s: string, name: string): number {
  const m = s.match(new RegExp(`\\b(?:stagedOn(?:Global)?|__switchStagedOn|g)\\(\\s*["'\`]${name}["'\`]`));
  if (m?.index != null) return m.index;
  const i = s.indexOf(`"${name}"`);
  return i;
}
/** 会話 id を自分で渡して読む形（効く） */
export function convReadsName(code: string, name: string): boolean {
  return new RegExp(`\\b(?:stageOnNow|clientStagedOnFor)\\(\\s*["'\`]${name}["'\`]`).test(stripComments(code));
}

/** 会話 id を自分で渡して読む名前の全部（convReadsName を1つずつ聞くのと同じ答え・ファイルごとに1回だけ読む） */
export function convNamesInCode(code: string): Set<string> {
  if (!/\b(?:stageOnNow|clientStagedOnFor)\(/.test(code)) return new Set();
  return new Set([...stripComments(code).matchAll(/\b(?:stageOnNow|clientStagedOnFor)\(\s*["'`]([A-Za-z0-9_]+)["'`]/g)].map((m) => m[1]));
}

export type CodeFile = { path: string; code: string };
export type NoCtxName = { name: string; stage: string; how: "outside_only" | "gated_entry" | "ctx_no_id" | "load_time"; sites: string[] };
/** 2026-12-23 作業員W1（統括役の頼み・台帳 #1473 の続き）: 入れ物に入る呼び出しの種類（id＝会話 id つき／no_id＝会話 id なし／gated＝switchStageCtxForCustomer の口） */
export type EntryKind = "id" | "no_id" | "gated";
const ENTRY_G = /\b(?:enterSwitchStage|runWithSwitchStage|prepareSwitchStage)\(/g;
/** s[from] から、括弧の深さ0で「,」か「)」が来るまで（最初の引数） */
function firstArg(s: string, from: number): string {
  let d = 0;
  for (let i = from; i < s.length && i < from + 600; i++) {
    const ch = s[i];
    if (ch === "(" || ch === "[" || ch === "{") d++;
    else if (ch === ")" || ch === "]" || ch === "}") { if (d === 0) return s.slice(from, i); d--; }
    else if (ch === "," && d === 0) return s.slice(from, i);
  }
  return s.slice(from, from + 600);
}
/** 名前 v の、位置 before より前の一番近い定義（const／let／var・分割代入も）の文（次の「;」まで） */
function defOf(s: string, v: string, before: number): { at: number; text: string } | null {
  const e = v.replace(/\$/g, "\\$");
  const re = new RegExp(`\\b(?:const|let|var)\\s+(?:\\[[^\\]=]*\\b${e}\\b[^\\]=]*\\]|\\{[^}=]*\\b${e}\\b[^}=]*\\}|${e}\\b)\\s*(?::[^=;]+)?=(?!=)`, "g");
  let last: number | null = null;
  for (const m of s.slice(0, before).matchAll(re)) last = m.index ?? null;
  if (last == null) return null;
  const end = s.indexOf(";", last);
  return { at: last, text: s.slice(last, end < 0 ? last + 4000 : Math.min(end, last + 4000)) }; // 並べる読み（Promise.all）は長い＝文の終わりまで
}
/** 入れ物の中身の式の種類（分からなければ null）。名前は前の定義を2段まで辿る */
function ctxKindOf(s: string, at: number, expr: string, depth: number): EntryKind | null {
  if (/\bswitchStageCtxForCustomer\(/.test(expr)) return "gated";
  const cid = expr.match(/\bconversationId\s*:\s*([^,}]+)/);
  if (cid) return /^(?:null|undefined)\b/.test(cid[1].trim()) ? "no_id" : "id";
  const l = expr.match(/\bloadSwitchStageCtx\(\s*([^),]*)/);
  if (l) return /^(?:null|undefined)?$/.test(l[1].trim()) ? "no_id" : "id";
  if (depth >= 2) return null;
  for (const w of new Set([...expr.matchAll(/[A-Za-z_$][\w$]*/g)].map((x) => x[0]))) {
    const d = defOf(s, w, at);
    if (!d) continue;
    const k = ctxKindOf(s, d.at, d.text, depth + 1);
    if (k) return k;
  }
  return null;
}
/** コメントを除いた本文の、入れ物に入る呼び出しの位置と種類（分からない物は id＝今まで通り効く扱い） */
export function containerEntries(code: string): Array<{ at: number; kind: EntryKind }> {
  const s = stripComments(code);
  return [...s.matchAll(ENTRY_G)].map((m) => ({ at: m.index ?? 0, kind: ctxKindOf(s, m.index ?? 0, firstArg(s, (m.index ?? 0) + m[0].length), 0) ?? "id" }));
}

/** import で届くファイル（@/ と相対・.ts/.tsx/index.ts）。files に無い物は辿らない */
export function importsOf(f: CodeFile, has: (p: string) => boolean, root: string): string[] {
  const out: string[] = [];
  for (const m of f.code.matchAll(/(?:import|export)[^'"`;]*?from\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g)) {
    const spec = m[1] || m[2];
    let base: string;
    if (spec.startsWith("@/")) base = join(root, spec.slice(2));
    else if (spec.startsWith(".")) base = resolve(dirname(join(root, f.path)), spec);
    else continue;
    for (const c of [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts")]) {
      const rel = relative(root, c).replace(/\\/g, "/");
      if (has(rel)) { out.push(rel); break; }
    }
  }
  return out;
}

/** 表で pct・yuma の名前のうち、入れ物の中で読まれえない物（純関数・files と imports を渡す） */
export function noCtxOnlyNames(
  table: ReadonlyArray<{ switch_name: string; stage: string }>,
  files: ReadonlyArray<CodeFile>,
  imports: (path: string) => string[],
  loadTimeOnly: ReadonlySet<string> = new Set(),
): NoCtxName[] {
  const live = table.filter((t) => /^(pct:\d+|yuma)$/i.test(String(t.stage).trim()));
  if (!live.length) return [];
  const byPath = new Map(files.map((f) => [f.path, f]));
  const containers = files.filter((f) => !/app\/lib\/switch-stage\.ts$/.test(f.path) && containerCallIndex(f.code) >= 0);
  // 2026-12-23 作業員W1（統括役の頼み・台帳 #1473 の続き）: 入れ物のファイルごとの種類（import で届く部品は、そのファイルの入る呼び出しのどれかで入る＝id が1つでもあれば id・次に no_id・残りは gated）
  const entriesOf = new Map(containers.map((c) => [c.path, containerEntries(c.code)] as const));
  const fileKind = (p: string): EntryKind => { const es = entriesOf.get(p) ?? []; return es.some((e) => e.kind === "id") ? "id" : es.some((e) => e.kind === "no_id") ? "no_id" : "gated"; };
  // 入れ物ごとに import で届くファイル（入れ物のファイル自身は除く＝自身の中は位置で見る）
  const reach = new Map<string, Set<string>>();
  for (const c of containers) {
    const seen = new Set<string>([c.path]);
    const stack = [...imports(c.path)];
    while (stack.length) { const p = stack.pop()!; if (seen.has(p)) continue; seen.add(p); stack.push(...imports(p)); }
    seen.delete(c.path);
    reach.set(c.path, seen);
  }
  const out: NoCtxName[] = [];
  // 2027-01-02 統括役（台帳 #2253・出口の計画が作ったまま off の全部〔約370本〕をまとめて聞く）: 読む名前はファイルごとに1回だけ数える
  //   （前は名前の数×ファイルの数だけ本文を読み直し、370本で1分を越えていた＝朝の判定・段上げの候補も同じ道で遅い）。答えは前と同じ（試験 settings-reach.test.ts）
  const stagedIn = new Map<string, CodeFile[]>(), convIn = new Set<string>(), stripped = new Map<string, string>(), entries = new Map(entriesOf);
  for (const f of files) {
    const conv = convNamesInCode(f.code);
    for (const n of conv) convIn.add(n);
    for (const n of new Set([...stagedOnNamesInCode(f.code), ...conv])) stagedIn.set(n, [...(stagedIn.get(n) ?? []), f]);
  }
  const codeOf = (f: CodeFile) => { let s = stripped.get(f.path); if (s === undefined) { s = stripComments(f.code); stripped.set(f.path, s); } return s; };
  const entriesAt = (f: CodeFile) => { let e = entries.get(f.path); if (!e) { e = containerEntries(f.code); entries.set(f.path, e); } return e; };
  for (const t of live) {
    const name = t.switch_name;
    if (loadTimeOnly.has(name)) { out.push({ name, stage: t.stage, how: "load_time", sites: [] }); continue; }
    const sites = stagedIn.get(name) ?? [];
    if (!sites.length || convIn.has(name)) continue; // 読む所がコードに無い（消した部品）・会話 id を渡す形は数えない
    const kinds: EntryKind[] = []; // 入れ物の中で読まれうる時の、その入れ物の種類
    for (const s of sites) {
      for (const c of containers) if (reach.get(c.path)!.has(s.path)) kinds.push(fileKind(c.path));
      // 同じファイルの中: 読みより前の一番近い入る呼び出し（関数の中の位置で見る・ファイル単位で決めない）
      const ri = readIndexIn(codeOf(s), name);
      const own = entriesAt(s).filter((e) => e.at < ri).pop();
      if (own) kinds.push(own.kind);
    }
    const sitePaths = sites.map((f) => f.path);
    if (!kinds.length) out.push({ name, stage: t.stage, how: "outside_only", sites: sitePaths });
    else if (kinds.includes("id")) continue;
    else if (kinds.includes("no_id")) out.push({ name, stage: t.stage, how: "ctx_no_id", sites: sitePaths });
    else out.push({ name, stage: t.stage, how: "gated_entry", sites: sitePaths });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

// ─── ファイルの読み（倉庫の根から app の下の .ts/.tsx・__tests__ と node_modules は除く） ───
export function readAppFiles(root: string): CodeFile[] {
  const out: CodeFile[] = [];
  const walk = (d: string) => {
    let names: string[] = []; try { names = readdirSync(d); } catch { return; }
    for (const n of names) {
      if (n === "__tests__" || n === "node_modules" || n.startsWith(".")) continue;
      const p = join(d, n); let st; try { st = statSync(p); } catch { continue; }
      if (st.isDirectory()) walk(p);
      else if (/\.tsx?$/.test(n)) { try { out.push({ path: relative(root, p).replace(/\\/g, "/"), code: readFileSync(p, "utf8") }); } catch { /* 読めない物は飛ばす */ } }
    }
  };
  walk(join(root, "app"));
  return out;
}
/** route のファイルの preferredRegion ＋ vercel.json の functions.regions（同じ口に両方あれば両方を、それぞれ本当の場所と比べる） */
export function regionDeclsOf(root: string, files: ReadonlyArray<CodeFile>): RegionDecl[] {
  const vj = existsSync(join(root, "vercel.json")) ? readFileSync(join(root, "vercel.json"), "utf8") : null;
  const fromJson = regionDeclsFromVercelJson(vj);
  const fromCode: RegionDecl[] = [];
  for (const f of files) {
    const route = routePathOfFile(f.path);
    if (!route) continue;
    const want = preferredRegionsInCode(f.code);
    if (want && want.length) fromCode.push({ route, file: f.path, want, via: "preferredRegion" });
  }
  return [...fromJson, ...fromCode];
}
/** STAGED_SWITCHES の loadTimeOnly の名前（名簿の文字から・import しない） */
export function loadTimeOnlyNames(switchStageSrc: string | null): Set<string> {
  const out = new Set<string>();
  for (const line of String(switchStageSrc ?? "").split(/\r?\n/)) {
    if (!/loadTimeOnly:\s*true/.test(line.replace(/\/\/.*$/, ""))) continue;
    const m = line.match(/\{\s*name:\s*"([A-Z0-9_]+)"/);
    if (m) out.add(m[1]);
  }
  return out;
}

// ─── 本番ログの印で分け直す（2026-12-23 統括役の頼み②） ───
//   コードの読みだけでは「API_SWITCH_STAGE_ENTRY の口だけ（gated_entry）」が効いているか決められない（口の env の値は本番の Vercel にあり、ここでは見ない・値は出さない）。
//   switch-stage は入れ物の外で読まれた名前を、本番の実体ごと・名前ごとに1回 [switch-stage:no-ctx] <名> と出す＝その口が呼ばれていて印が0なら、入れ物の中で読まれている。
//   印の数は Vercel の本番ログ（runtime logs・query "no-ctx] <名>"）で数え、memory/switch_no_ctx_seen.json に置く（48時間で古い扱い＝要確認に戻る）:
//     { "at": "2026-12-23T19:55:00+09:00", "hours": 12, "by": "…", "counts": { "<名>": <印の数> } }
export type NoCtxSeen = { at: string; hours: number; by?: string; counts: Record<string, number> };
export const NO_CTX_SEEN_FILE = "memory/switch_no_ctx_seen.json";
export const NO_CTX_SEEN_MAX_AGE_H = 48;
/** 置き場の中身（形が違う・古い（48時間より前）・未来の時刻は null） */
export function parseNoCtxSeen(text: string | null | undefined, nowMs: number, maxAgeH = NO_CTX_SEEN_MAX_AGE_H): NoCtxSeen | null {
  if (!text) return null;
  let j: unknown;
  try { j = JSON.parse(text); } catch { return null; }
  const o = j as Partial<NoCtxSeen> | null;
  if (!o || typeof o.at !== "string" || typeof o.hours !== "number" || !o.counts || typeof o.counts !== "object") return null;
  const t = Date.parse(o.at);
  if (!Number.isFinite(t) || t > nowMs + 10 * 60_000 || nowMs - t > maxAgeH * 3_600_000) return null;
  const counts: Record<string, number> = {};
  for (const [k, v] of Object.entries(o.counts)) if (/^[A-Z0-9_]+$/.test(k) && typeof v === "number" && Number.isFinite(v) && v >= 0) counts[k] = v;
  return { at: o.at, hours: o.hours, ...(typeof o.by === "string" ? { by: o.by } : {}), counts };
}
export function readNoCtxSeen(root: string, nowMs: number): NoCtxSeen | null {
  const p = join(root, NO_CTX_SEEN_FILE);
  try { return existsSync(p) ? parseNoCtxSeen(readFileSync(p, "utf8"), nowMs) : null; } catch { return null; }
}
export type NoCtxVerdict = { name: string; stage: string; how: string; seen: number | null; verdict: "bad" | "check" | "ok"; why: string };
/**
 * 段の表の pct／yuma の名前の、効いているかの分け方（コードの読み × 本番ログの印）:
 *   印あり（>0）→ bad（本番で入れ物の外で読まれた）／入れ物の外だけ・読み込み時の定数 → bad（印が0でも＝呼ばれていないだけの見込み）／
 *   口だけ（gated_entry）で印0 → ok（口の中で読まれている見込み）／口だけで印を数えていない → check（要確認・段は上げない）
 */
export function noCtxVerdicts(items: ReadonlyArray<{ name: string; stage: string; how: string }>, seen: NoCtxSeen | null): NoCtxVerdict[] {
  return items.map((x) => {
    const n = seen && Object.prototype.hasOwnProperty.call(seen.counts, x.name) ? seen.counts[x.name] : null;
    const logs = seen ? `本番ログ ${seen.hours}時間` : "";
    if (n != null && n > 0) return { ...x, seen: n, verdict: "bad" as const, why: `${logs}に入れ物の外の印 ${n}` };
    if (x.how === "outside_only") return { ...x, seen: n, verdict: "bad" as const, why: `入れ物の外だけ${n === 0 ? `（${logs}に印0＝呼ばれていない見込み）` : ""}` };
    if (x.how === "load_time") return { ...x, seen: n, verdict: "bad" as const, why: "読み込み時の定数" };
    // 2026-12-23 作業員W1（統括役の頼み・台帳 #1473 の続き）: 入れ物の中だが会話 id が無い口だけ（loadSwitchStageCtx(null) 等）＝入れ物の外の印は出ない（印0でも効いていない）
    if (x.how === "ctx_no_id") return { ...x, seen: n, verdict: "bad" as const, why: "入れ物の中だが会話 id が無い口だけ（pct・yuma は効かない・all／off は効く）" };
    if (n === 0) return { ...x, seen: n, verdict: "ok" as const, why: `API_SWITCH_STAGE_ENTRY の口の中で読まれている見込み（${logs}に印0）` };
    return { ...x, seen: null, verdict: "check" as const, why: "要確認（API_SWITCH_STAGE_ENTRY の口だけ・本番ログの印を数えていない）" };
  });
}

/** 段の表から、入れ物の外で読まれうる名前（コードの読み）。毎朝の点検（check-improve-flow）と段上げの候補（stage-up-candidates-load）で同じ物を使う */
export function noCtxOfTable(over: ReadonlyArray<{ switch_name: string; stage: string }>, root: string, files: ReadonlyArray<CodeFile> = readAppFiles(root)): NoCtxName[] {
  const set = new Set(files.map((f) => f.path));
  const byPath = new Map(files.map((f) => [f.path, f] as const));
  const sw = join(root, "app", "lib", "switch-stage.ts");
  let src: string | null = null;
  try { src = existsSync(sw) ? readFileSync(sw, "utf8") : null; } catch { src = null; }
  const imp = new Map<string, string[]>(); // 2027-01-02 統括役（#2253）: 入れ物ごとに辿る時、同じファイルの import を読み直さない
  const importsAt = (p: string): string[] => { let xs = imp.get(p); if (!xs) { const f = byPath.get(p); xs = f ? importsOf(f, (x) => set.has(x), root) : []; imp.set(p, xs); } return xs; };
  return noCtxOnlyNames(over, files, importsAt, loadTimeOnlyNames(src));
}
