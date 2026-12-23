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
export function readIndexOf(code: string, name: string): number {
  const s = stripComments(code);
  const m = s.match(new RegExp(`\\b(?:stagedOn(?:Global)?|__switchStagedOn|g)\\(\\s*["'\`]${name}["'\`]`));
  if (m?.index != null) return m.index;
  const i = s.indexOf(`"${name}"`);
  return i;
}
/** 会話 id を自分で渡して読む形（効く） */
export function convReadsName(code: string, name: string): boolean {
  return new RegExp(`\\b(?:stageOnNow|clientStagedOnFor)\\(\\s*["'\`]${name}["'\`]`).test(stripComments(code));
}

export type CodeFile = { path: string; code: string };
export type NoCtxName = { name: string; stage: string; how: "outside_only" | "gated_entry" | "load_time"; sites: string[] };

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
  const gatedOf = (f: CodeFile) => /\bswitchStageCtxForCustomer\(/.test(stripComments(f.code));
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
  for (const t of live) {
    const name = t.switch_name;
    if (loadTimeOnly.has(name)) { out.push({ name, stage: t.stage, how: "load_time", sites: [] }); continue; }
    const sites = files.filter((f) => stagedOnNamesInCode(f.code).includes(name) || convReadsName(f.code, name));
    if (!sites.length || sites.some((f) => convReadsName(f.code, name))) continue; // 読む所がコードに無い（消した部品）・会話 id を渡す形は数えない
    const via = new Set<string>(); // 入れ物の中で読まれうる時の、その入れ物のファイル
    for (const s of sites) {
      for (const c of containers) if (reach.get(c.path)!.has(s.path)) via.add(c.path);
      const ci = containerCallIndex(s.code);
      if (ci >= 0 && ci < readIndexOf(s.code, name)) via.add(s.path);
    }
    if (!via.size) out.push({ name, stage: t.stage, how: "outside_only", sites: sites.map((f) => f.path) });
    else if ([...via].every((p) => { const f = byPath.get(p); return !!f && gatedOf(f); })) out.push({ name, stage: t.stage, how: "gated_entry", sites: sites.map((f) => f.path) });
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
