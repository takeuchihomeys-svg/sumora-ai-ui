// scripts/lib/changed-tests.ts — 変えたファイルから回す試験を選び、結果を1行ずつにする（純関数・LLM 0・DB 0）
//
// 2026-12-25 作業員W1（台帳 #1709・統括役 12/25 04:30・KB 02bcc683）:
//   関所の6本の外の試験の壊れが今夜3回。どれも「変えたファイルの試験」を誰も回さなかった型:
//     ① W1 a20b53a63（12/24 20:32）が晩の鎖に段を足し、対の試験 exam-night-jobs.test が約8時間 NG
//     ② 合流 ece57319e で W2 の linkage-readers.test が W1 の STRATEGY_CHAIN の分かれ道で落ちた（import する側・枝ごとには緑）
//     ③ efec4e62d（12/24 22:37）が vercel.json の cron を1本外し、vercel.json を readFileSync で読む cron-wrap-reach.test が main で赤
//   選ぶ訳（強い順）: 試験そのもの → 対の試験（名前の決まり）→ 名前を出して読む試験 → import する側（直接 → 間接・段の浅い順）
//   対の試験の名前の決まり（12/25 の 1,997本で数えた）: 同じ置き場の __tests__/<名>.test.ts（1,433本）・scripts/<名>.ts ↔ scripts/lib/__tests__/<名>.test.ts（10）・
//     <名>-server.ts ↔ <名>.test.ts（2）・app/…/<名>/route.ts ↔ app/lib/__tests__/<名>.test.ts（2）・<名>-<何か>.test.ts（107・一番長く頭が合う元の名の物）。
//     残り 430本は名前でなく import でつながる＝import のたどり（間接も）が要る
import { posix } from "node:path";

export type Why = "gate" | "self" | "pair" | "reader" | "import";
/** 選んだ試験（via＝一番強い訳の変えたファイル・vias＝この試験が見る変えたファイル全部・depth＝import の段（直接 1）・ほかは 0・reasons＝訳の数） */
export type TestPick = { test: string; why: Why; via: string; vias: string[]; depth: number; reasons: number };
export const WHY_RANK: Record<Why, number> = { gate: -1, self: 0, pair: 1, reader: 2, import: 3 };
export const WHY_JA: Record<Why, string> = { gate: "関所（毎回）", self: "試験そのもの", pair: "対の試験", reader: "名前で読む", import: "import" };

/** 関所の試験（GitHub の .github/workflows/gate-tests.yml の for の名簿と同じ順・試験 changed-tests.test が yml と突き合わせて、ずれたら止める）。
 *  2026-12-30 統括役（流れの点検 9:38 の赤 gate_tests_green・台帳 #2113・KB 9e0ef8e5「ボトルネックは見つけ次第埋める」）:
 *    関所は木の全部を見る試験で、変えたファイルからは選ばれない。GitHub では main への push の後にしか回らない。
 *    そのため 12/29 の W2 の試験ファイルの (s?key)（\s? の \ 抜けと同じ形）が、作業員の changed-tests・統括役の合流の前の changed-tests（80本 OK）を
 *    すり抜け、今朝の束 e8f1521f8 で main に入ってから GitHub の regex-lost-backslash で落ちた。
 *    形（決まり8 ①）: 合流の前の確かめ（順に行う手）の中で、変えたファイルの試験の前に関所を毎回回す（分かれ道は作らない）。
 *    入れ物: 名簿はここだけ（yml は写し・試験が突き合わせる）。回の記録に関所の欄（gate・gateNg）を足し、流れの点検の行 gate_tests_before_merge が読む */
export const GATE_TESTS: readonly string[] = [
  "app/lib/__tests__/switch-stage.test.ts",
  "scripts/lib/__tests__/stage-coverage.test.ts",
  "scripts/lib/__tests__/switch-mark-coverage.test.ts",
  "app/lib/__tests__/core-material-marks.test.ts",
  "app/lib/__tests__/regex-lost-backslash.test.ts",
  // 2027-01-02 作業員W2（統括役 01/02 18時台の決め 5・台帳 #2233・KB cb9a0410「試験用のブレインをちゃんと使うのは絶対・無くならないように」）: 試験のブレインのつなぎ
  //   （出口の計画が控えを読む・朝の答え合わせ・晩の段・見張り・必ず通る段）を文の形で見る。DB 0・LLM 0・一時フォルダだけ（数秒）
  "scripts/lib/__tests__/exam-brain-wiring.test.ts",
];
/** 倉庫の全部を舐めて名簿や決まりと照らす試験（名前も import も無いので、変えたファイルからは選ばれない）。手元の差の試験だけで毎回回す（GitHub の関所は GATE_TESTS の6本のまま）。
 *  2027-01-02 統括役: supabase-limit-guard（1,000行で黙って切れる読みの関所）が差の試験 1,360本に入っておらず、この束の4か所（答え待ちの名簿・段の表・台帳・影の比べ）と、
 *    その日に書いた試験のブレインの2か所が緑のまま main に入る所だった。足す基準: readdirSync／git ls-files で scripts か app の全部を読み、新しい違反を「増えた」で落とす試験（1本 15秒まで） */
export const TREE_TESTS: readonly string[] = [
  "scripts/lib/__tests__/supabase-limit-guard.test.ts",
  "scripts/lib/__tests__/env-default-mismatch-guard.test.ts",
  "scripts/lib/__tests__/deepseek-direct-record.test.ts",
  "scripts/lib/__tests__/script-deepseek-gate.test.ts",
  "app/lib/__tests__/llm-request-id-deepseek.test.ts",
];
/** gate-tests.yml の「for t in <名簿>; do」の名簿を読む（無ければ空）。純関数 */
export function gateTestsInWorkflow(yml: string): string[] {
  const m = yml.match(/for t in ([^;\n]+); do/);
  return m ? m[1].trim().split(/\s+/).filter(Boolean) : [];
}
/** 選んだ試験の頭に関所を足す（置き場にある物だけ・もう選んだ関所は訳を「関所」に替えて頭へ動かす・変えたファイルの vias は残す）。純関数 */
export function withGateTests(picks: ReadonlyArray<TestPick>, idx: Pick<RepoIndex, "tests">, gate: readonly string[] = [...GATE_TESTS, ...TREE_TESTS]): TestPick[] {
  const have = new Set(idx.tests);
  const head = gate.filter((t) => have.has(t)).map((t): TestPick => {
    const p = picks.find((x) => x.test === t);
    return { test: t, why: "gate", via: p ? p.via : TREE_TESTS.includes(t) ? "倉庫の全部を見る試験" : "gate-tests.yml と同じ名簿", vias: p ? [...p.vias] : [], depth: 0, reasons: p ? p.reasons : 1 };
  });
  const inHead = new Set(head.map((x) => x.test));
  return [...head, ...picks.filter((p) => !inHead.has(p.test))];
}

/** 2027-01-02 統括役（長い差の試験を同時に回すため）: --part=i/n＝選んだ試験を順番に n 組へ配り、i 組目だけ回す（関所も配る＝全部の組で1回ずつ）。形が違えば誤り */
export function partOf(spec: string | undefined): { i: number; n: number } | null {
  if (!spec) return null;
  const m = spec.match(/^(\d+)\/(\d+)$/), i = Number(m?.[1]), n = Number(m?.[2]);
  if (!m || n < 1 || n > 8 || i < 1 || i > n) throw new Error(`--part は i/n（1/2・2/2 など・8組まで）: ${spec}`);
  return { i, n };
}
export const pickPart = <T>(xs: ReadonlyArray<T>, p: { i: number; n: number } | null): T[] => (p ? xs.filter((_, k) => k % p.n === p.i - 1) : [...xs]);

const SRC_EXT_RE = /\.(tsx?|jsx?|mjs|cjs)$/;
/** 2026-12-31 統括役（台帳 #2159・柱8）: scripts/test-<名>.ts の台本の試験（LLM 0・DB 0 の確かめ・31本）は __tests__ の形でないため、
 *  変えたファイルの試験にも晩の全部の試験にも選ばれず、既定を on にした時・材料の形を変えた時に直されないまま 9本が 11/13〜12/27 から
 *  最初の方の確かめで止まっていた（後ろの確かめも回っていなかった・fbea7dea0・50ab223b0 で直した）。
 *  形（決まり8 ①）: 試験の入れ物に台本の試験の形を1つ足す（分かれ道は作らない）。名前が test- で始まるだけの道具（--env-file で本番の DB を
 *  読み書きする）は下の名簿で外す。回し方は __tests__ と同じ（node で1本ずつ・落ちたら終わりの番号が 0 でない）。対の名前の決まりは無く、
 *  import と名前で読む（brain-core.ts を readFileSync する等）で選ばれる。新しい道具を scripts/test-<名>.ts に置く時はここに足す
 *  （試験 changed-tests.test の本物⑥が、名簿の外の台本の試験に --env-file・本番の DB の口が無い事を確かめる） */
export const SCRIPT_TEST_TOOLS: ReadonlySet<string> = new Set([
  "scripts/test-llm-usage.ts", // 道具: 試験の LLM の使い方を llm_usage_logs で数える報告（--env-file・DB を読む）
  "scripts/test-pickup-sent-yuma.ts", // 道具: YUMA の範囲で本番の DB に行を書いて片付ける確かめ（--env-file・DB に書く）
]);
/** 台本の試験か（scripts/test-<名>.ts・道具の名簿の物は外す） */
export const isScriptTestPath = (p: string): boolean => /^scripts\/test-[^/]+\.ts$/.test(p) && !SCRIPT_TEST_TOOLS.has(p);
/** 試験のファイルか（__tests__/<名>.test.ts(x)・tests/ の下の <名>.test.js・scripts/test-<名>.ts の台本の試験） */
export const isTestPath = (p: string): boolean => /(^|\/)__tests__\/[^/]+\.test\.(tsx?|jsx?|mjs|cjs)$/.test(p) || /^tests\/.+\.test\.(tsx?|jsx?|mjs|cjs)$/.test(p) || isScriptTestPath(p);
/** 決まった名前のファイル（置き場の名前で呼ぶ物）。route.ts などは名前だけでは何の試験か分からない */
export const GENERIC_NAMES: ReadonlySet<string> = new Set(["route", "page", "layout", "index", "loading", "error", "not-found", "template", "default"]);
const baseOf = (p: string) => p.slice(p.lastIndexOf("/") + 1);
const dirOf = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
const stem = (file: string) => file.replace(/\.test\.(tsx?|jsx?|mjs|cjs)$/, "").replace(SRC_EXT_RE, "");
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** 変えたファイルの呼び名（対の試験を名前で探す時の名）。route.ts などは置き場の名・<名>-server は <名> も */
export function namesOfChanged(changed: string): string[] {
  const parts = changed.split("/");
  const n = stem(parts[parts.length - 1]);
  if (GENERIC_NAMES.has(n)) return parts.length >= 2 && parts[parts.length - 2] ? [parts[parts.length - 2]] : [];
  const out = [n];
  const s = n.replace(/-server$/, "");
  if (s !== n && s) out.push(s);
  return out;
}
/** 対の試験を探す置き場（試験の置き場の一覧）。同じ置き場の __tests__・scripts の上の台本は scripts/lib/__tests__ も・app の route と画面は app/lib/__tests__ も */
export function pairTestDirsOf(changed: string): string[] {
  const dir = dirOf(changed);
  const out = new Set<string>([dir ? `${dir}/__tests__` : "__tests__"]);
  if (dir === "scripts") out.add("scripts/lib/__tests__");
  if (dir.startsWith("app/") && dir !== "app/lib") out.add("app/lib/__tests__");
  return [...out];
}
/** 試験の名（<名>.test.ts の <名>）がどの元の名の物か: 元の名のうち、そのものか <元>-<何か> で一番長く頭が合う物。無ければ null。純関数 */
export function ownerNameOf(testName: string, sourceNames: ReadonlySet<string>): string | null {
  let best: string | null = null;
  for (const b of sourceNames) if ((testName === b || testName.startsWith(`${b}-`)) && (!best || b.length > best.length)) best = b;
  return best;
}

/** import・require・export from の行き先の文字（"./x"・"@/app/lib/x"・"node:fs" など）。純関数 */
export function importSpecsOf(src: string): string[] {
  const out: string[] = [];
  const re = /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|^\s*import\s+)(["'`])([^"'`\n]+)\1/gm;
  for (const m of src.matchAll(re)) out.push(m[2]);
  return out;
}
/** 行き先をリポジトリの中のファイルに解く（相対と "@/"・拡張子と index を補う・.js と書いて .ts を指す形も）。外の包みは null。純関数 */
export function resolveSpec(from: string, spec: string, has: (p: string) => boolean): string | null {
  let base: string;
  if (spec.startsWith("@/")) base = spec.slice(2);
  else if (spec.startsWith("./") || spec.startsWith("../") || spec === "." || spec === "..") base = posix.join(posix.dirname(from), spec);
  else return null;
  base = posix.normalize(base);
  const cands = [base, `${base}.ts`, `${base}.tsx`, `${base}.js`, `${base}.mjs`, `${base}.cjs`, `${base}/index.ts`, `${base}/index.tsx`, `${base}/index.js`];
  const js = base.match(/^(.*)\.(?:js|mjs|cjs|jsx)$/);
  if (js) cands.push(`${js[1]}.ts`, `${js[1]}.tsx`);
  for (const c of cands) if (has(c)) return c;
  return null;
}

/** リポジトリの索引（ファイルの一覧・試験・import の逆向きの表・元の名の表） */
export type RepoIndex = {
  files: ReadonlySet<string>;
  tests: ReadonlyArray<string>;
  /** dep → それを import するファイル */
  rev: ReadonlyMap<string, ReadonlySet<string>>;
  /** 試験の置き場 → その試験が持ち主を探す元の名 */
  sourceNamesByTestDir: ReadonlyMap<string, ReadonlySet<string>>;
  /** 試験 → 持ち主の元の名（ownerNameOf・索引を作る時に1回だけ数える） */
  ownerOfTest: ReadonlyMap<string, string | null>;
  testSrc: (test: string) => string;
};
/** 索引を作る（read は文を返す・読めなければ null）。extra＝一覧に無いが変えたファイル（消した・新しい） */
export function buildRepoIndex(paths: ReadonlyArray<string>, read: (p: string) => string | null, extra: ReadonlyArray<string> = []): RepoIndex {
  const all = [...new Set([...paths, ...extra].map((p) => p.replace(/\\/g, "/")))];
  const files = new Set(all.filter((p) => SRC_EXT_RE.test(p) || p.endsWith(".json")));
  const has = (p: string) => files.has(p);
  const src = new Map<string, string>();
  const rev = new Map<string, Set<string>>();
  for (const f of files) {
    if (!SRC_EXT_RE.test(f)) continue;
    const text = read(f);
    if (text == null) continue;
    if (isTestPath(f)) src.set(f, text);
    for (const spec of importSpecsOf(text)) {
      const to = resolveSpec(f, spec, has);
      if (!to || to === f) continue;
      (rev.get(to) ?? rev.set(to, new Set()).get(to)!).add(f);
    }
  }
  const tests = [...files].filter(isTestPath).sort();
  // 試験の置き場ごとの元の名: 親の置き場のファイルの名（scripts/lib/__tests__ は scripts の上の台本も・app/lib/__tests__ は app の route と画面の置き場の名も）
  const namesIn = (dir: string) => [...files].filter((p) => dirOf(p) === dir && SRC_EXT_RE.test(p) && !isTestPath(p)).map((p) => stem(baseOf(p)));
  const routeDirNames = [...files].filter((p) => p.startsWith("app/") && GENERIC_NAMES.has(stem(baseOf(p)))).map((p) => baseOf(dirOf(p))).filter(Boolean);
  const sourceNamesByTestDir = new Map<string, Set<string>>();
  for (const t of tests) {
    const td = dirOf(t);
    if (sourceNamesByTestDir.has(td)) continue;
    const parent = dirOf(td);
    const names = new Set(namesIn(parent));
    if (td === "scripts/lib/__tests__") for (const n of namesIn("scripts")) names.add(n);
    if (td === "app/lib/__tests__") for (const n of routeDirNames) names.add(n);
    names.delete("");
    sourceNamesByTestDir.set(td, names);
  }
  const ownerOfTest = new Map(tests.map((t) => [t, ownerNameOf(stem(baseOf(t)), sourceNamesByTestDir.get(dirOf(t)) ?? new Set<string>())] as const));
  return { files, tests, rev, sourceNamesByTestDir, ownerOfTest, testSrc: (t) => src.get(t) ?? "" };
}

/** 対の試験（名前の決まり）。純関数 */
export function pairTestsOf(changed: string, idx: Pick<RepoIndex, "tests" | "ownerOfTest">): string[] {
  if (isTestPath(changed) || !SRC_EXT_RE.test(changed)) return [];
  const names = new Set(namesOfChanged(changed));
  if (!names.size) return [];
  const dirs = new Set(pairTestDirsOf(changed));
  return idx.tests.filter((t) => {
    if (!dirs.has(dirOf(t))) return false;
    const own = idx.ownerOfTest.get(t) ?? null;
    return own != null && names.has(own);
  });
}
/** 変えたファイルを名前で読む試験かの見分け（readFileSync などで名前を出す）。文字（引用符の中）の名前＋拡張子だけ（"vercel.json"・join(…, "x.ts")・"scripts/x.ts"）。
 *  注の中の名（// scripts/x.ts を直したら…）は数えない（12/25 の自分の回しで、注に台本の名を書いた試験を「読む」と取った）。
 *  route.ts などの決まった名前は、置き場の名（"conductor-reflection" など）と決まった名前の両方が文字で出る時だけ。純関数 */
export function fileNameMatcher(changed: string): (testSrc: string) => boolean {
  const parts = changed.split("/");
  const file = parts[parts.length - 1];
  const fileRe = new RegExp(`["'\`/]${esc(file)}["'\`]`);
  if (GENERIC_NAMES.has(stem(file))) {
    const d = parts[parts.length - 2];
    if (!d) return () => false;
    const dirRe = new RegExp(`["'\`/]${esc(d)}["'\`/]`);
    return (s) => !!s && fileRe.test(s) && dirRe.test(s);
  }
  return (s) => !!s && fileRe.test(s);
}
export const namesFileIn = (testSrc: string, changed: string): boolean => fileNameMatcher(changed)(testSrc);
/** import する側（間接も）。変えたファイルごとに逆向きにたどる（ファイル → 変えたファイル → 一番浅い段）。純関数 */
export function importersOf(changed: ReadonlyArray<string>, rev: RepoIndex["rev"], maxDepth = 12): Map<string, Map<string, number>> {
  const out = new Map<string, Map<string, number>>();
  for (const c of changed) {
    const seen = new Set<string>([c]);
    let frontier = [c];
    for (let d = 1; d <= maxDepth && frontier.length; d++) {
      const next: string[] = [];
      for (const f of frontier) for (const imp of rev.get(f) ?? []) {
        if (seen.has(imp)) continue;
        seen.add(imp);
        next.push(imp);
        const m = out.get(imp) ?? out.set(imp, new Map()).get(imp)!;
        if (!m.has(c)) m.set(c, d);
      }
      frontier = next;
    }
  }
  return out;
}

/** 変えたファイルから回す試験を選ぶ（強い訳を残し・並びは 訳 → 段 → 名）。純関数 */
export function selectTests(changed: ReadonlyArray<string>, idx: RepoIndex): TestPick[] {
  const ch = [...new Set(changed.map((p) => p.replace(/\\/g, "/")))];
  const picks = new Map<string, TestPick>();
  const put = (test: string, why: Why, via: string, depth: number) => {
    const prev = picks.get(test);
    if (!prev) { picks.set(test, { test, why, via, vias: [via], depth, reasons: 1 }); return; }
    prev.reasons++;
    if (!prev.vias.includes(via)) prev.vias.push(via);
    if (WHY_RANK[why] < WHY_RANK[prev.why] || (why === prev.why && depth < prev.depth)) Object.assign(prev, { why, via, depth });
  };
  const testSet = new Set(idx.tests);
  for (const c of ch) {
    if (isTestPath(c) && (testSet.has(c) || idx.files.has(c))) put(c, "self", c, 0);
    for (const t of pairTestsOf(c, idx)) put(t, "pair", c, 0);
    const named = fileNameMatcher(c);
    for (const t of idx.tests) if (t !== c && named(idx.testSrc(t))) put(t, "reader", c, 0);
  }
  for (const [f, vias] of importersOf(ch, idx.rev)) if (isTestPath(f)) for (const [via, depth] of vias) put(f, "import", via, depth);
  return [...picks.values()].sort((a, b) => WHY_RANK[a.why] - WHY_RANK[b.why] || a.depth - b.depth || a.test.localeCompare(b.test));
}
/** 試験の無い変えたファイル（元のファイルで、選んだ試験のどれも見ない物＝vias に出ない）。純関数 */
export function untestedChanged(changed: ReadonlyArray<string>, picks: ReadonlyArray<TestPick>): string[] {
  const via = new Set(picks.flatMap((p) => p.vias));
  return changed.filter((c) => SRC_EXT_RE.test(c) && !isTestPath(c) && !via.has(c));
}

/** 試験の結果（OK・NG・時間切れ TO）。終わりの番号が 0 でも、試験が exitCode を立てずに落ちた物を拾う。見る順:
 *  ① 通った印の行（行の頭が ✓・✔・○・✅・「OK 」「PASS 」の後に名）は試験の名＝中の NG・✗・数の言葉は見ない
 *     （12/25 統括役の回し: viewing-add-sent の名「✓ NG から外す名前は返す」）
 *  ② 終わりの5行の中の最後の「数の行」が決める: 通った数と落ちた数の両方（「71 pass / 0 fail」「41 OK / 0 NG」「90 通過 / 0 失敗」
 *     「合格 5 / 不合格 0」「12 ok, 0 fail」）・「3 件 NG」・「合計: 71/71」。落ちた数が 1 以上で NG、0 ならそれより上の行の頭の NG
 *     （見出し「NG の名簿」＝12/25 viewing-add-sent を NG と取った本当の行）では落とさない。数の行の後に落ちた印が出たら NG（数の後の点検）
 *  ③ 数の行が無ければ、行の頭の ✗・✘・×・❌・「NG 」「FAIL 」か、終わりの5行の「NG あり」で NG。
 *  英語の語は前後が英字でない時だけ（「testing 3」の ng を落ちた数と取らない）。
 *  通った語の値の数（「pass=10 fail=0」の 10・「OK 80 NG 0」の 80・「✓8 ✗0」の 8）は落ちた数にしない（12/25 の晩の下見で拡張の試験 5本と image-read-fill を NG と取った）。
 *  拡張の試験の印の数（「結果: ✓8 ✗0」「11 件 ✓ / 0 件 ✗」・scripts/lib/ext-test-parse.ts と同じ形）も数の行。純関数 */
export type TestOutcome = { mark: "OK" | "NG" | "TO"; last: string; why: string | null };
const PASS_MARK_RE = /^(?:[✓✔○✅]|(?:OK|PASS)\s+(?=[^\s\d]))/;
const FAIL_MARK_RE = /^(?:[✗✘×❌]|(?:NG|FAIL)\s)/;
const PASS_W = String.raw`(?:(?<![A-Za-z])(?:passed|pass|PASS|OK|ok)(?![A-Za-z])|合格|通過|✓|✔)`;
const FAIL_W = String.raw`(?:(?<![A-Za-z])(?:failed|failures?|fail|FAIL|NG|ng)(?![A-Za-z])|不合格|失敗|✗|✘)`;
/** 通った語の直後の数（その語の値）＝「<数> <落ちた語>」の数にしない */
const PASS_VALUE_BEFORE = String.raw`(?<!(?:passed|pass|PASS|OK|ok|合格|通過|✓|✔)\s*[=:：]?\s*)`;
const HAS_PASS_N_RE = new RegExp(String.raw`\d+\s*(?:件\s*)?${PASS_W}|${PASS_W}\s*[:：=]?\s*\d+`);
const FAIL_N_RES: ReadonlyArray<RegExp> = [new RegExp(String.raw`(?<![A-Za-z\d.])${PASS_VALUE_BEFORE}(\d+)\s*(?:件\s*)?${FAIL_W}`, "g"), new RegExp(String.raw`${FAIL_W}\s*[:：=]?\s*(\d+)`, "g")];
const KEN_FAIL_RE = new RegExp(String.raw`\d+\s*件\s*${FAIL_W}`);
const TOTAL_RE = /合計\s*[:：]\s*(\d+)\s*\/\s*(\d+)/;
const TAIL_LINES = 5;
/** 1行が「数の行」なら落ちた数・そうでなければ null（通った印の行は名なので null）。純関数 */
export function failCountOf(line: string): number | null {
  const s = line.trim();
  if (!s || PASS_MARK_RE.test(s)) return null;
  const tot = TOTAL_RE.exec(s);
  if (tot) return Math.max(0, Number(tot[2]) - Number(tot[1]));
  const fails: number[] = [];
  for (const re of FAIL_N_RES) for (const m of s.matchAll(re)) fails.push(Number(m[1]));
  if (!fails.length || (!HAS_PASS_N_RE.test(s) && !KEN_FAIL_RE.test(s))) return null;
  return Math.max(...fails);
}
export function outcomeOf(code: number | null, output: string, timedOut: boolean): TestOutcome {
  const lines = output.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  const last = (lines[lines.length - 1] ?? "").slice(0, 160);
  if (timedOut) return { mark: "TO", last, why: "時間切れ" };
  if (code !== 0) return { mark: "NG", last, why: `終わりの番号 ${code}` };
  const tailFrom = Math.max(0, lines.length - TAIL_LINES);
  for (let i = lines.length - 1; i >= tailFrom; i--) {
    const fail = failCountOf(lines[i]);
    if (fail === null) continue;
    if (fail > 0) return { mark: "NG", last, why: `終わりの番号は 0 だが落ちた数 ${fail}（試験が exitCode を立てない）` };
    if (lines.slice(i + 1).some((l) => FAIL_MARK_RE.test(l))) return { mark: "NG", last, why: "終わりの番号は 0 だが数の行の後に失敗の印（試験が exitCode を立てない）" };
    return { mark: "OK", last, why: null };
  }
  const markFail = lines.some((l) => FAIL_MARK_RE.test(l)) || lines.slice(tailFrom).some((l) => !PASS_MARK_RE.test(l) && /NG\s*あり/.test(l));
  if (markFail) return { mark: "NG", last, why: "終わりの番号は 0 だが失敗の印（試験が exitCode を立てない）" };
  return { mark: "OK", last, why: null };
}
/** 子の試験に渡す env（DB・LLM・鍵を名前で外す＝試験が本番の DB や LLM に届かない）。純関数 */
const SECRET_ENV_RE = /(_KEY|_SECRET|_TOKEN|PASSWORD|SUPABASE_URL|DATABASE_URL|POSTGRES)/i;
const PROVIDER_ENV_RE = /^(ANTHROPIC|OPENAI|DEEPSEEK|GEMINI|GOOGLE_API|SUPABASE)/i;
export function childEnvOf(env: Readonly<Record<string, string | undefined>>): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(env)) if (!SECRET_ENV_RE.test(k) && !PROVIDER_ENV_RE.test(k)) out[k] = v;
  return out;
}
/** 写しの都合（統括役 12/25 7時40分「changed-tests が node_modules の無い写しで回る時は、この形を『写しの都合』と分けて出せると良い」）:
 *  node_modules の無い写し（作業員・合流の worktree）で回すと、process.cwd()/node_modules を直に見る部品の試験が落ちる
 *  （pdf-sheet-crop: app/lib/pdfjs-assets が process.cwd()/node_modules/pdfjs-dist/cmaps を見る＝main では 20/0・写しでは 13/7）。
 *  写しに node_modules が無く、落ちた出力に下の印がある時だけ分ける（NG に数えない・node_modules のある写しで回すと決まる）。
 *  写しに node_modules がある時は印があっても分けない（本物の落ち）。「Cannot find module」は上の階の node_modules でも解けない本物の欠けなので入れない。純関数 */
export const COPY_ONLY_SIGNS: ReadonlyArray<{ re: RegExp; why: string }> = [
  { re: /Ensure that the `cMapUrl` API parameter is provided/, why: "pdfjs の cMap を process.cwd()/node_modules/pdfjs-dist から読む" },
  { re: /(?:ENOENT|no such file or directory)[^\n]*[\\/]node_modules[\\/]/i, why: "写しの node_modules の下のファイルを直に開いた" },
];
export function copyOnlyWhyOf(hasNodeModules: boolean, output: string): string | null {
  if (hasNodeModules) return null;
  return COPY_ONLY_SIGNS.find((s) => s.re.test(output))?.why ?? null;
}
/** 1行の結果（作業員の報告・統括役の合流の手順に貼る形） */
export function resultLine(p: TestPick, o: TestOutcome, sec: number, knownRed = false, copyWhy: string | null = null): string {
  const mark = o.mark !== "OK" && knownRed ? "既知の赤" : o.mark !== "OK" && copyWhy ? "写し" : o.mark;
  const why = p.why === "import" ? `import ${p.depth}段` : WHY_JA[p.why];
  return `${mark.padEnd(3)} ${p.test}（${why}: ${p.via}${p.reasons > 1 ? `・ほか ${p.reasons - 1}` : ""}）${sec.toFixed(1)}秒｜${o.last}${o.why && o.mark !== "OK" ? `（${o.why}）` : ""}`
    + `${mark === "写し" ? `（写しの都合: ${copyWhy}・node_modules のある写しで回すと決まる）` : ""}`;
}
/** まとめの1行 */
export function summaryLine(changed: number, picks: ReadonlyArray<TestPick>, ran: ReadonlyArray<{ mark: string }>, skipped: number, untested: number): string {
  const by = (w: Why) => picks.filter((p) => p.why === w).length;
  const n = (m: string) => ran.filter((r) => r.mark === m).length;
  return `変えたファイル ${changed}・試験 ${picks.length}（関所 ${by("gate")}・試験そのもの ${by("self")}・対 ${by("pair")}・名前で読む ${by("reader")}・import ${by("import")}）・回した ${ran.length}：OK ${n("OK")}・NG ${n("NG")}・時間切れ ${n("TO")}・既知の赤 ${n("既知の赤")}`
    + `${n("写し") ? `・写しの都合 ${n("写し")}（node_modules のある写しで回すと決まる）` : ""}`
    + `${skipped ? `・上限で回していない ${skipped}（--max=0 で全部）` : ""}${untested ? `・試験の無い変えたファイル ${untested}` : ""}`;
}

/** 回の記録（統括役 12/25 05:36「changed-tests が回るたびに exam-cache の決まった場所に1行（時刻・base・head・回した数・OK・NG・時間切れ・上限で回していない数）」）。
 *  置き場は <exam-cache>/changed-tests/runs.jsonl・止める CHANGED_TESTS_RECORD=off・--list では書かない。head は回した版の sha（作業中なら dirty）。
 *  流れの点検の行 changed_tests_main_head（台帳 #1709）が「main の頭に記録があり NG 0」を見る。純関数 */
export const CHANGED_TESTS_RUNS_FILE = "changed-tests/runs.jsonl";
export type ChangedTestsRecord = {
  at: string; base: string | null; head: string; dirty: boolean; label: string;
  changed: number; picks: number; ran: number; ok: number; ng: number; to: number; knownRed: number; skipped: number; untested: number; sec: number;
  /** 写しの都合（node_modules の無い写しで、cwd の node_modules を直に見る試験が落ちた数・NG に入れない）。12/25 から・前の行には無い */
  copy: number;
  /** 関所（GATE_TESTS）を回した数と、そのうち NG・時間切れ・既知の赤の数（GitHub の関所は既知の赤の名簿を知らず落ちる＝関所では赤に数える・写しの都合は数えない）。
   *  2026-12-30 から・前の行には無い（流れの点検 gate_tests_before_merge は「欄が無い」と分ける） */
  gate: number; gateNg: number;
  /** 分けて回した組（"1/2"）。分けない回には無い。読む側は joinPartRecords で、全部の組がそろった時だけ1回分にする */
  part?: string;
};
export function changedTestsRecordOf(o: {
  at: string; base: string | null; head: string; dirty: boolean; label: string; changed: number; picks: number;
  ran: ReadonlyArray<{ mark: string; gate?: boolean }>; skipped: number; untested: number; sec: number; part?: string | null;
}): ChangedTestsRecord {
  const n = (m: string) => o.ran.filter((r) => r.mark === m).length;
  const gates = o.ran.filter((r) => r.gate === true);
  return {
    at: o.at, base: o.base, head: o.head, dirty: o.dirty, label: o.label, changed: o.changed, picks: o.picks,
    ran: o.ran.length, ok: n("OK"), ng: n("NG"), to: n("TO"), knownRed: n("既知の赤"), copy: n("写し"), skipped: o.skipped, untested: o.untested, sec: Math.round(o.sec),
    gate: gates.length, gateNg: gates.filter((r) => r.mark === "NG" || r.mark === "TO" || r.mark === "既知の赤").length, ...(o.part ? { part: o.part } : {}),
  };
}
/** 分けて回した回をまとめる（純関数）: 同じ head・base・組の数の全部の組がそろえば1回分（数は足す・時刻は一番遅い組）。そろわない組は捨てる＝半分だけ回して「回した」と言わない。
 *  同じ組を2回回した時は新しい方を使う */
export function joinPartRecords<T extends Partial<ChangedTestsRecord> & { head: string; at: string }>(rows: ReadonlyArray<T>): T[] {
  const out: T[] = [], groups = new Map<string, Map<number, T>>();
  for (const r of rows) {
    const m = String(r.part ?? "").match(/^(\d+)\/(\d+)$/); if (!m) { out.push(r); continue; }
    const k = `${r.head}|${r.base ?? ""}|${m[2]}`, g = groups.get(k) ?? new Map<number, T>(), old = g.get(Number(m[1]));
    if (!old || Date.parse(old.at) <= Date.parse(r.at)) g.set(Number(m[1]), r);
    groups.set(k, g);
  }
  for (const [k, g] of groups) {
    const n = Number(k.slice(k.lastIndexOf("|") + 1)); if (g.size !== n) continue;
    const ps = [...g.values()].sort((a, b) => Date.parse(a.at) - Date.parse(b.at)), last = ps[ps.length - 1];
    const sum = (f: "picks" | "ran" | "ok" | "ng" | "to" | "knownRed" | "copy" | "skipped" | "gate" | "gateNg") => ps.reduce((a, p) => a + Number(p[f] ?? 0), 0);
    out.push({ ...last, part: undefined, dirty: ps.some((p) => p.dirty === true), picks: sum("picks"), ran: sum("ran"), ok: sum("ok"), ng: sum("ng"), to: sum("to"), knownRed: sum("knownRed"), copy: sum("copy"), skipped: sum("skipped"), gate: sum("gate"), gateNg: sum("gateNg"), sec: Math.max(...ps.map((p) => Number(p.sec ?? 0))) });
  }
  return out.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}
/** 記録を書くか（CHANGED_TESTS_RECORD=off で止める）。純関数 */
export const changedTestsRecordOn = (env: Readonly<Record<string, string | undefined>>): boolean => (env.CHANGED_TESTS_RECORD ?? "").trim().toLowerCase() !== "off";
