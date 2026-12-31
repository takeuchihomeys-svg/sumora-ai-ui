// scripts/lib/llm-test-children.ts — 試験の共通の入口（llm-test-harness）の「親と子」の印と、子の呼び出しを親の報告に入れる部品
//
// 2026-12-26 作業員W1（台帳 #1800・統括役「親の報告の費用と回数に、前を作る子の呼び出しも入れる（12/20 は親が $0.002・子の Claude $0.27 が出なかった＝
//   「model・回数・費用」の報告が実際より小さく出る型）。前と今の両方で Claude が走るなら、1場面で2回と数えて報告に出す」）:
//   brain-exam の「前（main）を作る子」は、親が入口（setupLlmTest）より前に組んだ env（defaultEnvOf(process.env)）を受け継いで別の process で回る。
//   子の行は子の route（script:brain-exam-main-…）に付き、親の終わりの数え（route=script:brain-exam-<親の label>）に入らなかった。
//   brain-exam.ts は変えない（試験の鎖は W2）→ 入口の側で親と子をつなぐ:
//   ① この部品を読んだ process ごとに印を1つ作り、env の LLM_USAGE_RUN に置く。入口のファイルを読んだ時点＝brain-exam の本体（子の env を組む所）より前。
//      子は受け継いだ値を「親の印」として持つ（同じ process で読み直しても印は1つ＝globalThis）
//   ② 子は入口で <exam-cache>/llm-test-children/<親の印>/<子の印>.json に route と開始を書き、終わりに場面（問題）ごとの「新しく呼んだ回」と孫を足す
//   ③ 親は終わりに自分の印の置き場を読み、子の route を同じ数え方（llm_usage_logs・llm-test-harness の usageOf）で数えて報告に足し、置き場を消す（古い置き場は3日で消す）
//   名前の形: LLM_ で始まる＝試験のスイッチの指紋（exam-env-fp の FP_EXCLUDE_RE）の外／LLM_TEST_・LLM_ALT_ でない＝試験の構成の hash（brain-exam-baseline の EXAM_ENV_RE）の外
//     ／録音の鍵（llm-cassette の TRANSPORT_RE）の外＝毎回違う値を置いても前の取り置き・録音の鍵は変わらない（scripts/lib/__tests__/llm-test-children.test.ts が止める）
//   この部品は node: と型だけを読む（試験の前は scripts/lib ごと main の作業ツリーに写して回す＝main に無い app/lib の名前を読まない）
// 理解の書面（CLAUDE.md 8）: ①形＝合流（子の数えが親の報告に合流する）②前提＝子は親の env を受け継ぐ・子は親より先に終わる・子が切られても行は DB に残る（置き場は入口で先に書く）
//   ③入れ物＝置き場のファイル1つ／子（孫は子のファイルの kids）④言い直し＝「前を作った分も、親の model・回数・費用に入れる。前と今の両方で Claude なら1場面2回」
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const RUN_ENV = "LLM_USAGE_RUN";
export const CHILDREN_DIR = "llm-test-children";
const LINK_SLOT = Symbol.for("sumora.llmTestRunLink");
const RUN_ID_RE = /^\d{1,10}-[0-9a-z]{4,12}$/;
/** 印の形（<pid>-<時刻36進>）。置き場のパスに使う前に必ず通す（env の値をそのままパスにしない） */
export const isRunId = (s: unknown): s is string => typeof s === "string" && RUN_ID_RE.test(s);

export type RunLink = { self: string; parent: string | null };

/** 印を作って env に置く（テスト用に pid と時刻を渡せる）。受け継いだ値が同じ pid の物（同じ process で2回読んだ）・形の違う物は親にしない */
export function runLinkOf(env: Record<string, string | undefined>, pid: number, nowMs: number): RunLink {
  const inherited = String(env[RUN_ENV] ?? "").trim();
  const self = `${Math.max(0, Math.floor(pid))}-${Math.max(0, Math.floor(nowMs)).toString(36)}`;
  const parent = isRunId(inherited) && !inherited.startsWith(`${Math.max(0, Math.floor(pid))}-`) ? inherited : null;
  env[RUN_ENV] = self;
  return { self, parent };
}

/** この process の印（1回だけ作る） */
export function processRunLink(env: Record<string, string | undefined> = process.env): RunLink {
  const g = globalThis as unknown as Record<symbol, RunLink | undefined>;
  return (g[LINK_SLOT] ??= runLinkOf(env, process.pid, Date.now()));
}

/** 子の置き場の1件（本文・顧客名は入れない。route・時刻・問題の id と回の番号だけ） */
export type ChildLink = {
  v: 1;
  parent: string;
  self: string;
  pid: number;
  /** llm_usage_logs.route（script:<名前>） */
  route: string;
  name: string;
  /** baseline＝前（main）を作る子（BRAIN_EXAM_BASELINE_CHILD=1）／child＝ほかの子（選びの子 等） */
  kind: "baseline" | "child";
  run: string | null;
  t0: string;
  end?: string | null;
  /** その子の app/lib が許しの印（env の :allow）を付ける版か。false の時は許した Claude と漏れを分けられない */
  marks?: boolean;
  /** 場面（問題）→ 新しく Claude を呼んだかもしれない回の番号（scenesOfCassette・録音・前の答えで済んだ回は入れない）。録音の数えが無い時は null */
  scenes?: Record<string, number[]> | null;
  /** この子が起こした子（孫）。親はここも同じ数え方で数える */
  kids?: ChildLink[];
};

const linkDir = (root: string, parent: string) => join(root, CHILDREN_DIR, parent);

/** 子が自分の置き場を書く（失敗しても試験は止めない＝false） */
export function writeChildLink(root: string, l: ChildLink): boolean {
  if (!isRunId(l.parent) || !isRunId(l.self)) return false;
  try {
    const dir = linkDir(root, l.parent);
    mkdirSync(dir, { recursive: true });
    const f = join(dir, `${l.self}.json`), tmp = `${f}.tmp-${process.pid}`;
    writeFileSync(tmp, JSON.stringify(l));
    renameSync(tmp, f);
    return true;
  } catch { return false; }
}

function asLink(x: unknown, parent: string): ChildLink | null {
  if (!x || typeof x !== "object") return null;
  const o = x as Partial<ChildLink>;
  if (o.v !== 1 || o.parent !== parent || !isRunId(o.self) || typeof o.route !== "string" || !o.route.startsWith("script:") || typeof o.t0 !== "string" || !Number.isFinite(Date.parse(o.t0))) return null;
  const kids = Array.isArray(o.kids) ? o.kids.map((k) => asLink(k, o.self as string)).filter((k): k is ChildLink => !!k) : [];
  return { v: 1, parent, self: o.self, pid: Number(o.pid) || 0, route: o.route, name: String(o.name ?? ""), kind: o.kind === "baseline" ? "baseline" : "child", run: typeof o.run === "string" ? o.run : null,
    t0: o.t0, end: typeof o.end === "string" ? o.end : null, marks: o.marks === true ? true : o.marks === false ? false : undefined, scenes: o.scenes && typeof o.scenes === "object" ? o.scenes : null, kids };
}

/** 親が自分の子の置き場を読む（壊れたファイル・別の親の物・形の違う物は読まない） */
export function readChildLinks(root: string, self: string): ChildLink[] {
  if (!isRunId(self)) return [];
  const dir = linkDir(root, self);
  if (!existsSync(dir)) return [];
  const out: ChildLink[] = [];
  let names: string[] = [];
  try { names = readdirSync(dir).filter((n) => n.endsWith(".json")).sort(); } catch { return []; }
  for (const n of names) {
    try { const l = asLink(JSON.parse(readFileSync(join(dir, n), "utf8")), self); if (l) out.push(l); } catch { /* 書きかけ・壊れた物は読まない */ }
  }
  return out;
}

/** 子と孫を1列に（親が数える順） */
export function flattenLinks(ls: readonly ChildLink[]): ChildLink[] {
  const out: ChildLink[] = [];
  const walk = (l: ChildLink) => { out.push(l); for (const k of l.kids ?? []) walk(k); };
  for (const l of ls) walk(l);
  return out;
}

/** 読み終えた置き場を消す */
export function clearChildLinks(root: string, self: string): void {
  if (!isRunId(self)) return;
  try { rmSync(linkDir(root, self), { recursive: true, force: true }); } catch { /* 消せなくても次の掃除で消える */ }
}

/** 親が終わらなかった置き場（落ちた・切られた）を消す。消した数 */
export function pruneChildLinks(root: string, nowMs: number, maxAgeMs = 3 * 86_400_000): number {
  const base = join(root, CHILDREN_DIR);
  let n = 0;
  let names: string[] = [];
  try { names = readdirSync(base); } catch { return 0; }
  for (const d of names) {
    if (!isRunId(d)) continue;
    try { const p = join(base, d); if (nowMs - statSync(p).mtimeMs > maxAgeMs) { rmSync(p, { recursive: true, force: true }); n++; } } catch { /* */ }
  }
  return n;
}

/**
 * 新しく呼んで答えを得た呼び出し（録音の控えの record）のうち、Claude だったかもしれない物か。
 *   答えのモデル名（respModel・読み切りの答えだけに付く）が Claude 以外と分かる物（DeepSeek・OpenAI）は外す。
 *   1文字ずつの答え（モデル名が無い）は Claude かもしれない側に数える＝多めに出る側に倒す。録音・前の答え（replay・pin）・呼ばなかった（miss）・失敗（fail）は入れない
 */
export function maybeNewClaudeCall(c: { src: string; respModel?: string | null }): boolean {
  if (c.src !== "record") return false;
  const m = typeof c.respModel === "string" ? c.respModel.trim() : "";
  return !m || /claude/i.test(m);
}

/** 録音の数え（cassetteStats().byTag の問題）と回の控え（cassetteCallsOf）から、場面ごとに「新しく Claude を呼んだかもしれない回」の番号。問題の外（(問題の外)）は入れない */
export function scenesOfCassette(tags: Iterable<string>, callsOf: (problem: string, rep: number) => ReadonlyArray<{ src: string; respModel?: string | null }>, maxRep = 12): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  for (const tag of tags) {
    if (!tag || tag.startsWith("(")) continue;
    const reps: number[] = [];
    for (let r = 1; r <= maxRep; r++) { try { if (callsOf(tag, r).some(maybeNewClaudeCall)) reps.push(r); } catch { /* */ } }
    out[tag] = reps;
  }
  return out;
}

/** 1つの側（今の process・子1本）の数え。claudeAllowed／claudeLeak は許しの印で分けた数（分けられない時は null） */
export type SideUsage = {
  who: "今" | "前" | "子";
  label: string;
  rows: number;
  claudeCalls: number; claudeUsd: number;
  altCalls: number; altUsd: number;
  openaiCalls: number; openaiUsd: number;
  blocked: number;
  claudeAllowed: number | null; claudeLeak: number | null;
  scenes: Record<string, number[]> | null;
};

export type ScenePlan = {
  /** 場面ごと: runs＝Claude を使った側の新しく呼んだ回の合計・parts＝「前1」「今1」 */
  scenes: Array<{ scene: string; runs: number; parts: string[] }>;
  maxRuns: number;
  /** 前と今（子）の両方で Claude が走った場面 */
  both: string[];
  /** 3回以上の場面（手順書は場面ごとに1〜2回） */
  over: string[];
  /** Claude を使ったが場面が分からない側（録音が off・子が終わる前に切られた 等） */
  unknownSides: string[];
};

/**
 * 場面ごとの Claude の回し（memory/test_protocol_brain.md 5.「最後の Claude は場面ごとに1〜2回」）。
 *   Claude を1回でも使った側の、その場面で新しく Claude を呼んだかもしれない回（maybeNewClaudeCall）を足す＝前と今の両方で走った場面は1場面で2回と数える。
 *   ⚠ llm_usage_logs の行には問題の印が無い＝回ごとの Claude は録音の控えの答えのモデル名で見る。1文字ずつの答え（モデル名が無い）は Claude かもしれない側（多めに出る側に倒す）
 */
export function claudeScenePlan(sides: readonly SideUsage[]): ScenePlan {
  const m = new Map<string, { runs: number; parts: string[]; sides: Set<string> }>();
  const unknownSides: string[] = [];
  for (const s of sides) {
    if (!(s.claudeCalls > 0)) continue;
    const sc = s.scenes;
    if (!sc || !Object.values(sc).some((r) => r.length > 0)) { unknownSides.push(`${s.who}（${s.label}）`); continue; }
    for (const [scene, reps] of Object.entries(sc)) {
      if (!reps.length) continue;
      const v = m.get(scene) ?? { runs: 0, parts: [], sides: new Set<string>() };
      v.runs += reps.length; v.parts.push(`${s.who}${reps.length}`); v.sides.add(s.label); m.set(scene, v);
    }
  }
  const scenes = [...m].map(([scene, v]) => ({ scene, runs: v.runs, parts: v.parts, n: v.sides.size })).sort((a, b) => b.runs - a.runs || a.scene.localeCompare(b.scene));
  return {
    scenes: scenes.map(({ scene, runs, parts }) => ({ scene, runs, parts })),
    maxRuns: scenes[0]?.runs ?? 0,
    both: scenes.filter((x) => x.n > 1).map((x) => x.scene),
    over: scenes.filter((x) => x.runs > 2).map((x) => x.scene),
    unknownSides,
  };
}

const $ = (x: number) => `$${(Number.isFinite(x) ? x : 0).toFixed(4)}`;
/** 1つの側の1行。⚠ 係（exam-conductor の summarize）が足す形（「DeepSeek・Jev 等 N回 $」「うち OpenAI N回 $」）にしない＝子の分を2回数えない */
export function sideLine(s: SideUsage): string {
  const split = s.claudeAllowed == null || s.claudeLeak == null ? (s.claudeCalls ? "（許したか漏れかは分けられない版）" : "") : s.claudeCalls ? `（許した ${s.claudeAllowed}・漏れ ${s.claudeLeak}）` : "";
  const oa = s.openaiCalls || s.openaiUsd > 0 ? `（OpenAI の分 ${s.openaiCalls}回 ${$(s.openaiUsd)}）` : "";
  return `Claude ${s.claudeCalls}回 ${$(s.claudeUsd)}${split}／DeepSeek 等 ${s.altCalls}回 ${$(s.altUsd)}${oa}／止めた ${s.blocked}回`;
}

/** 親の報告に足す行（子が無い時は空） */
export function familyReportLines(own: SideUsage, kids: readonly SideUsage[], quietKids = 0): string[] {
  if (!kids.length && !quietKids) return [];
  const L: string[] = [];
  L.push(`\n=== 子の呼び出し（この回から起こした子 ${kids.length + quietKids}本・llm_usage_logs・今と同じ数え方） ===`);
  for (const k of kids) L.push(`  ${k.who === "前" ? "前（main）を作る子" : "子"} ${k.label}: ${sideLine(k)}`);
  if (quietKids) L.push(`  （呼び出しの記録が無い子 ${quietKids}本: 下見・全部が録音や前の答えで済んだ 等）`);
  const all = [own, ...kids];
  const sum = (f: (s: SideUsage) => number) => all.reduce((a, s) => a + f(s), 0);
  const kidClaude = kids.reduce((a, s) => a + s.claudeCalls, 0);
  L.push(`この依頼の LLM（今＋子）: Claude ${sum((s) => s.claudeCalls)}回 ${$(sum((s) => s.claudeUsd))}（今 ${own.claudeCalls}回・子 ${kidClaude}回）／DeepSeek 等 ${sum((s) => s.altCalls)}回 ${$(sum((s) => s.altUsd))}／全部 ${$(sum((s) => s.claudeUsd + s.altUsd))}`);
  const kidLeak = kids.reduce((a, s) => a + (s.claudeLeak ?? 0), 0);
  if (kidLeak > 0) L.push(`⛔ 子に漏れ（deepseek-all で許しの印の無い Claude） ${kidLeak}回（子の終わりの番号も 1・scripts/test-llm-usage.ts の ② で見る）`);
  const plan = claudeScenePlan(all);
  if (plan.scenes.length || plan.unknownSides.length) {
    const shown = plan.scenes.slice(0, 8).map((x) => `${x.scene} ${x.parts.join("＋")}${x.parts.length > 1 ? `＝${x.runs}回` : "回"}`).join("・");
    L.push(`場面ごとの Claude の回し（前と今・録音や前の答えで済んだ回は数えない）: ${plan.scenes.length}場面・最大 ${plan.maxRuns}回${shown ? `（${shown}${plan.scenes.length > 8 ? " …" : ""}）` : ""}・手順書は場面ごとに1〜2回${plan.unknownSides.length ? `・場面の分からない側 ${plan.unknownSides.join("・")}` : ""}`);
    if (plan.both.length) L.push(`  前と今の両方で Claude が走った場面 ${plan.both.length}（1場面で2回以上と数える: ${plan.both.slice(0, 8).join("・")}${plan.both.length > 8 ? " …" : ""}）`);
    if (plan.over.length) L.push(`⚠ 場面ごとに3回以上 Claude で回した場面 ${plan.over.length}（${plan.over.slice(0, 8).join("・")}${plan.over.length > 8 ? " …" : ""}）＝手順書の1〜2回を越えた（memory/test_protocol_brain.md 5.）`);
  }
  return L;
}
