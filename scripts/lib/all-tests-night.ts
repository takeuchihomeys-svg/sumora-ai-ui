// scripts/lib/all-tests-night.ts — 全部の試験を晩に1回ずつ回す（台帳 #1709 ②・統括役 12/25 05:05・KB 02bcc683）の純関数。LLM 0・DB 0
//
// 2026-12-25 作業員W1: 合流の時に変えたファイルの試験だけ回しても（#1709 ①・scripts/changed-tests.ts）、前から main で落ちている試験は誰も見ない。
//   12/25 に合流で見つかった2本: exam-env-check（12/15 ea8e6adb5 から10日）・exam-service-key-refresh（12/24 7e1d44906 から1日）。
//   app/lib と scripts/lib の __tests__ は約2,000本・拡張の試験 420本あり、全部を回す仕事が無かった。
// 順: 外す名簿（scripts/lib/all-tests-excluded.json・理由つき）を除いた全部の試験を、まだ回していない物 → 前に回したのが古い物の順。同じなら小さいファイルから（メモリを食わない順）。
//   1本ずつ・1本の時間の上限・晩の時間の上限。上限で回しきれない分は次の晩に続ける（前に回したのが古い順＝数晩で全部が回る）。
// 落ちた日（since）＝今の落ち続けが始まった晩（JST の日付を12時で切った日＝exam-night-jobs.nightKeyOf）。OK に戻れば消える。
// 門（scripts/lib/test-net-guard.cjs）で網・DB・本物の env を止めて落ちた試験は「門で止めた」＝外す名簿に理由つきで足す候補（落ちている数とは別に数える）。
// 朝の1行（morning-cache-lines が読む exam-cache/all-tests-night.json の morning）と流れの点検の行（improve-flow-bottlenecks の all_tests_main_green）は同じ要約を読む。
// 2つの回し方（12/25 の下見 154本で決めた・combineRuns）: 偽の DB の宛先ありで回し、落ちたら偽の DB なしでもう1回。どちらかで通れば OK。
//   ありでだけ通る＝DB の URL が要る9本（読み込みで supabaseUrl is required の8本＋relative-area・前の pre-commit の needsEnv とほぼ同じ）。
//   なしでだけ通る＝試験の中の fetch の差し替えが DB の読みも受けてしまう4本（alt-pii-gate・deepseek-busy-fallback・deepseek-cutoff-routes・deepseek-read-no-claude）。
//   手で npx tsx <試験> を回すと env は無い＝なしの形。どちらの形でも落ちる物だけが「main で落ちている」。
// 既知の赤（拡張の _known-red.json と前の pre-commit の knownFail・持ち主と台帳つき）は名を出して数えるが、main で落ちている数（緑の線）には入れない。
import { posix } from "node:path";

export const ALL_TESTS_SUMMARY_FILE = "all-tests-night.json";
export const ALL_TESTS_DIR = "all-tests";
export const EXCLUDED_LIST_PATH = "scripts/lib/all-tests-excluded.json";
/** 偽の DB の宛先（.invalid は名前が引けない・門が止めて「DB に触る」と数える）。読み込みの時に URL が要る部品（createClient を上で作る物）は通る */
export const DUMMY_DB_HOST = "db.test-guard.invalid";
export const DUMMY_DB_ENV: Readonly<Record<string, string>> = {
  NEXT_PUBLIC_SUPABASE_URL: `https://${DUMMY_DB_HOST}`, SUPABASE_URL: `https://${DUMMY_DB_HOST}`,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "test-guard-anon", SUPABASE_SERVICE_ROLE_KEY: "test-guard-service",
};
/** LLM の宛先（門の記録の宛先がこれなら「LLM を呼ぶ」） */
const LLM_HOST_RE = /(^|\.)(anthropic\.com|openai\.com|deepseek\.com|typesafe\.ai|aliyuncs\.com|azure\.com|googleapis\.com)$/i;

export type RunMark = "OK" | "NG" | "TO" | "GUARD";
/** plainOnly＝偽の DB の宛先なしでだけ通った（2つの回し方の2回目） */
export type TestState = { at: string; mark: RunMark; sec: number; last: string; since: string | null; okAt: string | null; sha: string; guard?: string[]; plainOnly?: true };
export type StateFile = { v: 1; firstAt: string; tests: Record<string, TestState> };
export const EXCLUDE_REASONS = {
  db: "DB に触る", net: "網に触る", env: "本物の env を読む", llm: "LLM を呼ぶ", child_env: "子が本物の env を読む", heavy: "重い（時間・メモリ）",
} as const;
export type ExcludeReason = keyof typeof EXCLUDE_REASONS;
export type ExcludedRow = { test: string; reason: ExcludeReason; detail: string; at: string };
export type GuardHit = { kind: string; detail: string };

export const isFailingMark = (m: RunMark | undefined): boolean => m === "NG" || m === "TO" || m === "GUARD";

/** 1回の回しの結果（門の記録つき）。out は終わりの番号 0 でない時の見分けに使う */
export type OneRun = { mark: "OK" | "NG" | "TO"; hits: ReadonlyArray<GuardHit>; out: string };
/** 偽の DB の URL が無くて読み込みで落ちた（supabase-js の言葉）＝2回目（なし）の落ちは試験の中身を語らない */
const MISSING_DB_URL_RE = /supabaseUrl is required|supabaseKey is required|Invalid supabaseUrl/i;
/** 2回目（偽の DB なし）を回すか: 偽の DB ありで回して、落ちた（時間切れでない）時だけ。純関数 */
export const shouldRetryPlain = (first: OneRun["mark"], dummyDb: boolean): boolean => dummyDb && first === "NG";
/** 2つの回し方を1つの印に（どちらかで通れば OK／2回目が門の記録なしで落ち、URL が無い落ちでもない＝門のせいでない落ち→NG／
 *  どちらかに門の記録があれば GUARD／どちらも記録なし→1回目の印）。純関数 */
export function combineRuns(first: OneRun, plain: OneRun | null): { mark: RunMark; plainOnly: boolean; hits: GuardHit[]; from: "first" | "plain" } {
  const hits = [...first.hits, ...(plain?.hits ?? [])];
  if (first.mark === "OK") return { mark: "OK", plainOnly: false, hits, from: "first" };
  if (plain?.mark === "OK") return { mark: "OK", plainOnly: true, hits, from: "plain" };
  if (plain && !plain.hits.length && !MISSING_DB_URL_RE.test(plain.out)) return { mark: plain.mark, plainOnly: false, hits, from: "plain" };
  if (hits.length) return { mark: "GUARD", plainOnly: false, hits, from: "first" };
  return { mark: first.mark, plainOnly: false, hits, from: "first" };
}

/** 回している間に増えた作業の写しの変更（git status --porcelain の前と後・前からある物は数えない）。純関数 */
export function newDirtyOf(before: ReadonlyArray<string>, after: ReadonlyArray<string>): string[] {
  const b = new Set(before.map((x) => x.trimEnd()));
  return after.map((x) => x.trimEnd()).filter((x) => x && !b.has(x));
}
/** state（試験ごとの最後の回）と要約（朝の1行）を書くか。node_modules の無い作業の写しでは pdf の試験2本が cwd の node_modules を読めず落ちる
 *  （12/25 の下見: 写しで 15/10・13/7、exam-night で 25/0・20/0）＝どちらも書かず下見の置き場へ。--only は state だけ（直した後の1本の回し直し）。
 *  HEAD が origin/main に入っていない写し（作業の枝）も書かない＝「main で落ちている」を枝の結果で書き換えない（晩の写しは exam-worktree-sync が origin/main へ早送りしてから回る）。純関数 */
export function writePlanOf(o: { noWrite: boolean; only: boolean; hasNodeModules: boolean; onMain: boolean }): { state: boolean; summary: boolean; why: string | null } {
  if (o.noWrite) return { state: false, summary: false, why: "--no-write（下見の置き場へ）" };
  if (!o.hasNodeModules) return { state: false, summary: false, why: "node_modules の無い写し（pdf-render-text・pdf-sheet-crop が cwd の node_modules を読む）＝下見の置き場へ" };
  if (!o.onMain) return { state: false, summary: false, why: "HEAD が origin/main に入っていない（作業の枝）＝main の state と要約を書き換えない・下見の置き場へ" };
  if (o.only) return { state: true, summary: false, why: "--only（state だけ書く・要約は書かない）" };
  return { state: true, summary: true, why: null };
}

/** 晩に回す順（まだ回していない物 → 前に回したのが古い物・同じなら小さいファイルから・名前）。純関数 */
export function orderForNight(tests: ReadonlyArray<string>, state: Readonly<Record<string, TestState>>, sizeOf: (t: string) => number): string[] {
  return [...tests].sort((a, b) => {
    const ta = state[a]?.at ?? "", tb = state[b]?.at ?? "";
    if (ta !== tb) return ta < tb ? -1 : 1;
    return sizeOf(a) - sizeOf(b) || a.localeCompare(b);
  });
}

/** 1本の結果から次の状態（落ちた日は落ち続けの初めの晩・OK で消える）。純関数 */
export function nextTestState(prev: TestState | undefined, r: { mark: RunMark; sec: number; last: string; guard?: ReadonlyArray<GuardHit>; plainOnly?: boolean }, at: string, night: string, sha: string): TestState {
  const failing = isFailingMark(r.mark);
  const since = failing ? (prev && isFailingMark(prev.mark) && prev.since ? prev.since : night) : null;
  const okAt = r.mark === "OK" ? at : prev?.okAt ?? null;
  const guard = r.guard?.length ? [...new Set(r.guard.map((g) => `${g.kind}: ${g.detail}`.slice(0, 120)))].slice(0, 5) : undefined;
  return { at, mark: r.mark, sec: Math.round(r.sec * 10) / 10, last: r.last.slice(0, 160), since, okAt, sha, ...(guard ? { guard } : {}), ...(r.plainOnly && r.mark === "OK" ? { plainOnly: true as const } : {}) };
}

/** 門の記録から外す訳（DB の偽の宛先＝db・LLM の宛先＝llm・ほかの網＝net・本物の env＝env・子の --env-file＝child_env）。純関数 */
export function guardReasonOf(hits: ReadonlyArray<GuardHit>): ExcludeReason | null {
  if (!hits.length) return null;
  const host = (h: GuardHit) => h.detail.split(/[\s/:]/)[0] ?? "";
  if (hits.some((h) => h.kind.startsWith("網") && host(h) === DUMMY_DB_HOST)) return "db";
  if (hits.some((h) => h.kind.startsWith("網") && LLM_HOST_RE.test(host(h)))) return "llm";
  if (hits.some((h) => h.kind.startsWith("子が本物の env"))) return "child_env";
  if (hits.some((h) => h.kind.startsWith("本物の env"))) return "env";
  if (hits.some((h) => h.kind.startsWith("網"))) return "net";
  return null;
}

export type FailRow = { test: string; mark: RunMark; since: string | null; okAt: string | null; last: string; knownRed: boolean; lastTouch?: string };
export type GuardRow = { test: string; reason: ExcludeReason | null; guard: string[] };
export type AllTestsSummary = {
  at: string; night: string; sha: string;
  total: number; excluded: number; considered: number;
  ranNow: number; okNow: number; budgetHit: boolean; leftNow: number;
  failing: FailRow[]; guarded: GuardRow[];
  neverRun: number; notRun7d: number; firstAt: string;
  /** 最後の回が OK のうち: 偽の DB なしでだけ通った数・門の記録つきで通った数（DB や env に触るが、門が止めても通る） */
  plainOnly: number; touchedOk: number;
  /** 回している間に増えた作業の写しの変更（git status の行） */
  dirtied: string[];
};
const DAY_MS = 86_400_000;
/** 要約（落ちている＝最後の回が NG・時間切れ・既知の赤も数える／門で止めた＝別に数える／7日で回っていない＝state の初めから7日を過ぎた後だけ数える）。純関数 */
export function summarizeAll(o: {
  all: ReadonlyArray<string>; excluded: ReadonlyArray<ExcludedRow>; state: StateFile; nowMs: number; night: string; sha: string;
  ranNow: ReadonlyArray<{ test: string; mark: RunMark }>; leftNow: number; budgetHit: boolean; knownRed: ReadonlySet<string>; dirtied?: ReadonlyArray<string>;
}): AllTestsSummary {
  const ex = new Set(o.excluded.map((r) => r.test));
  const considered = o.all.filter((t) => !ex.has(t));
  const failing: FailRow[] = [], guarded: GuardRow[] = [];
  let neverRun = 0, notRun7d = 0, plainOnly = 0, touchedOk = 0;
  const coverageDue = o.nowMs - Date.parse(o.state.firstAt) > 7 * DAY_MS;
  for (const t of considered) {
    const s = o.state.tests[t];
    if (!s) { neverRun++; if (coverageDue) notRun7d++; continue; }
    if (o.nowMs - Date.parse(s.at) > 7 * DAY_MS) notRun7d++;
    if (s.mark === "OK" && s.plainOnly) plainOnly++;
    if (s.mark === "OK" && s.guard?.length) touchedOk++;
    if (s.mark === "GUARD") guarded.push({ test: t, reason: guardReasonOf((s.guard ?? []).map((g) => ({ kind: g.split(": ")[0] ?? "", detail: g.split(": ").slice(1).join(": ") }))), guard: s.guard ?? [] });
    else if (isFailingMark(s.mark)) failing.push({ test: t, mark: s.mark, since: s.since, okAt: s.okAt, last: s.last, knownRed: o.knownRed.has(t) });
  }
  failing.sort((a, b) => (a.since ?? "").localeCompare(b.since ?? "") || a.test.localeCompare(b.test));
  return {
    at: new Date(o.nowMs).toISOString(), night: o.night, sha: o.sha,
    total: o.all.length, excluded: o.all.length - considered.length, considered: considered.length,
    ranNow: o.ranNow.length, okNow: o.ranNow.filter((r) => r.mark === "OK").length, budgetHit: o.budgetHit, leftNow: o.leftNow,
    failing, guarded, neverRun, notRun7d, firstAt: o.state.firstAt,
    plainOnly, touchedOk, dirtied: [...(o.dirtied ?? [])].slice(0, 20),
  };
}
const md = (night: string | null) => (night ? `${night.slice(5, 7)}/${night.slice(8, 10)}` : "?");
const baseName = (t: string) => posix.basename(t).replace(/\.test\.(tsx?|jsx?|mjs|cjs)$/, "");
/** 朝の1行（main で落ちている（既知の赤の外）・門で止めた・7日で回っていない・回している間に写しが変わった のどれかがあれば warn＝一番上）。
 *  既知の赤は名を出さず数だけ（持ち主と台帳は名簿にある）。外す名簿は数だけ（統括役 12/25 05:36）。純関数 */
export function morningOf(s: AllTestsSummary): { line: string; warn: boolean } {
  const f = s.failing.filter((x) => !x.knownRed), kr = s.failing.length - f.length, g = s.guarded, d = s.dirtied ?? [];
  const names = f.slice(0, 3).map((x) => `${baseName(x.test)}（${md(x.since)} から${x.mark === "TO" ? "・時間切れ" : ""}${x.lastTouch ? `・最後の変え ${x.lastTouch}` : ""}）`).join("・");
  const warn = f.length > 0 || g.length > 0 || s.notRun7d > 0 || d.length > 0;
  const line = `- ${warn ? "⚠ " : ""}全部の試験（晩の回し・#1709）: main で落ちている ${f.length}${f.length ? `（${names}${f.length > 3 ? `・ほか ${f.length - 3}` : ""}）` : ""}`
    + `${kr ? `・既知の赤 ${kr}` : ""}`
    + `・門で止めた ${g.length}${g.length ? `（外す名簿に足す: ${g.slice(0, 2).map((x) => `${baseName(x.test)}＝${x.reason ? EXCLUDE_REASONS[x.reason] : "?"}`).join("・")}）` : ""}`
    + `${d.length ? `・回している間に作業の写しが変わった ${d.length}（${d.slice(0, 2).join("・")}）` : ""}`
    + `・この晩 ${s.ranNow}本（OK ${s.okNow}${s.budgetHit ? `・時間の上限で残り ${s.leftNow}本は次の晩` : ""}）・まだ回していない ${s.neverRun}・7日で回っていない ${s.notRun7d}・外す名簿 ${s.excluded}／${s.total}本`;
  return { line, warn };
}

/** 外す名簿の点検（無い試験・知らない訳・訳の中身が空・重なり）。純関数 */
export function excludedListProblems(rows: ReadonlyArray<Partial<ExcludedRow>>, exists: (p: string) => boolean): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    const t = String(r.test ?? "");
    if (!t) { out.push("試験の名が空の行"); continue; }
    if (seen.has(t)) out.push(`重なり: ${t}`);
    seen.add(t);
    if (!exists(t)) out.push(`無い試験: ${t}`);
    if (!r.reason || !(r.reason in EXCLUDE_REASONS)) out.push(`知らない訳: ${t}（${String(r.reason)}）`);
    if (!String(r.detail ?? "").trim()) out.push(`訳の中身が空: ${t}`);
  }
  return out;
}
