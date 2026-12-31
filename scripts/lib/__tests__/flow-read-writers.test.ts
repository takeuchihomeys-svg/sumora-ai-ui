// 流れの点検が読む quality_daily の頭の書き手が鎖にいるか（scripts/lib/flow-read-writers.ts・台帳 #1960・#1957 ⑥ A1・2026-12-28 作業員W2）
//   本物: check-improve-flow.ts とその import の木の全部の読み × 書き手の名簿 × 鎖の中身（晩・朝・係・毎朝の1枚・Vercel の cron・NIGHT_JOBS）の穴が 0
//   悪い入力: 朝の鎖に backdata の書き手が無い（12/26〜12/28 の形）・新しく読む頭（.or も）に書き手が無い・名前の読みが表に無い・訳の無い外し・もう読まない名簿・
//     注の行にだけ台本の名がある・cron でない route の lib・NIGHT_JOBS の見本が別の頭
// 実行: npx tsx scripts/lib/__tests__/flow-read-writers.test.ts（自己完結・LLM も DB も使わない・全 PASS で exit 0）
import { readFileSync, existsSync } from "node:fs";
import { join, posix } from "node:path";
import {
  FLOW_READ_ENTRY, FLOW_READ_WRITERS, FLOW_READ_EXEMPT, FLOW_READ_IDENTS, FLOW_READ_DYNAMIC,
  dropCommentLines, metricHeadOf, metricReadsOf, writerInChain, flowReadWriterGaps,
  type ChainSources, type FlowRead, type FlowReadWriter,
} from "../flow-read-writers";
import { nightZeroCostSteps, qualityChainNightSteps, nightResultsMorningArgs, nightResultsMorningSteps, BACKDATA_DAILY_MORNING_STEP } from "../exam-night-jobs";
import { NIGHT_JOBS } from "../quality-chain-health";
import { FOUR_COUNTS_METRIC } from "../four-counts-flow";
import { RANK_FRONT_METRIC, RANK_HITS_METRIC } from "../pillar-rank-hits";
import { MATMISS_LEG_METRICS } from "../exam-matmiss-legs";
import { OWNER_TURN_MEASURES } from "../stall-detectors";
import { WATCH_FORECAST_METRIC, CONDUCTOR_AIX_METRIC } from "../forecast-watch-turns";
import { brainClockMetrics } from "../../../app/lib/brain-clocks";
import { patternBookMetrics } from "../pattern-book";

let passed = 0, failed = 0;
const t = (name: string, c: boolean, d?: unknown) => { if (c) passed++; else { failed++; console.log("  NG  " + name + (d !== undefined ? "  " + JSON.stringify(d).slice(0, 600) : "")); } };
const ROOT = join(__dirname, "..", "..", "..");
const read = (p: string): string | null => (existsSync(join(ROOT, p)) ? readFileSync(join(ROOT, p), "utf8").replace(/\r\n/g, "\n") : null);
const headsOf = (ms: ReadonlyArray<string>) => [...new Set(ms.map((m) => metricHeadOf(m)).filter((h): h is string => !!h))].sort();

// ── 読みの印（純関数）────────────────────────────────────────────────
t("頭: 文字・逃がしの付いた like・「:」の無い名・.or の like の *・% だけ", metricHeadOf("backdata:%") === "backdata" && metricHeadOf("aix\\\\_flip:%") === "aix_flip" && metricHeadOf("reply_match") === "reply_match" && metricHeadOf("foo*") === "foo" && metricHeadOf("%") === null && metricHeadOf("") === null);
{
  const r = metricReadsOf([
    'q.or("metric.eq.alpha:x,metric.like.beta:*,metric.in.(gamma:a,delta)");',
    'q.or("priority.lte.1,tags.cs.{x}");',
    "q.or(famFilter(x.family)); q.or(`metric.eq.${f}`);",
  ].join("\n"));
  t(".or: 文字の中の metric.eq／like／in の頭・metric の無い .or は数えない・名前の呼び出し・テンプレートの頭",
    JSON.stringify(r.heads) === JSON.stringify(["alpha", "beta", "delta", "gamma"]) && JSON.stringify(r.idents) === JSON.stringify(["(template)", "famFilter"]), r);
}
{
  const src = [
    'sb.from("quality_daily").select("day").eq("metric", "core:decision_floating").eq("scope", "all");',
    'q.like("metric", "aix\\\\_flip:%"); q.in("metric", ["reply_match", "reply_match_28d"]);',
    "q.in(\"metric\", [...PROGRESS_METRICS]).eq(\"metric\", FOUR_COUNTS_METRIC);",
    "q.in(\"metric\", onKeys.map((k) => `brain_dir_loss:by:${k}`)); q.like(\"metric\", `aix\\\\_root:%:${likeEsc(k)}`);",
    "// 注の行: q.eq(\"metric\", \"commented:out\")",
    "  * 注の行: q.eq(\"metric\", \"star:out\")",
    "q.eq(\"metric\", metric).eq(\"day\", day);",
  ].join("\n");
  const r = metricReadsOf(src);
  t("読み: 文字・like・配列・ ...名前・名前・テンプレートの頭（注の行は数えない・scope や day は数えない）",
    JSON.stringify(r.heads) === JSON.stringify(["aix_flip", "aix_root", "core", "reply_match", "reply_match_28d"]) && JSON.stringify(r.idents) === JSON.stringify(["FOUR_COUNTS_METRIC", "PROGRESS_METRICS", "metric", "onKeys"]), r);
  t("注の行を除く: 行の頭の // と * だけ（文字の中の // は残す）", dropCommentLines('// a\n  * b\nconst u = "https://x";') === 'const u = "https://x";');
}

// ── 本物の読み（check-improve-flow.ts とその import の木の全部のうち quality_daily を読むファイル）────────────
const resolveImport = (from: string, spec: string): string | null => {
  let p: string;
  if (spec.startsWith("@/")) p = spec.slice(2);
  else if (spec.startsWith(".")) p = posix.normalize(posix.join(posix.dirname(from), spec));
  else return null;
  for (const c of [`${p}.ts`, `${p}.tsx`, `${p}/index.ts`]) if (read(c) != null) return c;
  return null;
};
const tree = new Set<string>([FLOW_READ_ENTRY]);
for (const queue = [FLOW_READ_ENTRY]; queue.length;) {
  const f = queue.shift() as string;
  for (const m of (read(f) ?? "").matchAll(/(?:from\s+|import\(\s*)"([^"]+)"/g)) { const r = resolveImport(f, m[1]); if (r && !tree.has(r)) { tree.add(r); queue.push(r); } }
}
const reads: FlowRead[] = [...tree].map((f) => ({ file: f, src: read(f) ?? "" })).filter((x) => x.src.includes('from("quality_daily")')).map((x) => ({ file: x.file, ...metricReadsOf(x.src) }));
t("読む所: 入口の import の木（100 ファイル以上）の中で quality_daily を読む物（入口・reach-gap-run・exam-matmiss-legs・pillar-rank-hits-run・quality-chain-health・llm-budget-route-server）",
  tree.size >= 100 && ["scripts/check-improve-flow.ts", "scripts/lib/reach-gap-run.ts", "scripts/lib/exam-matmiss-legs.ts", "scripts/lib/pillar-rank-hits-run.ts", "scripts/lib/quality-chain-health.ts", "app/lib/llm-budget-route-server.ts"].every((f) => reads.some((r) => r.file === f)), [tree.size, reads.map((r) => r.file)]);
const allHeads = new Set(reads.flatMap((r) => r.heads));
t("読む所: backdata は入口（backdataFacts）と quality-chain-health（NIGHT_JOBS の読み・#1960）の両方が読む", reads.filter((r) => r.heads.includes("backdata")).map((r) => r.file).sort().join() === ["scripts/check-improve-flow.ts", "scripts/lib/quality-chain-health.ts"].join());

// ── 鎖の中身（本物のファイル）───────────────────────────────────────
const vercel = JSON.parse(read("vercel.json") ?? "{}") as { crons?: Array<{ path: string }> };
const cronRoutes = [...new Set((vercel.crons ?? []).map((c) => c.path.split("?")[0]).filter((p) => p.startsWith("/api/")))]
  .map((p) => `app${p}/route.ts`).filter((r) => read(r) != null).map((route) => ({ route, src: read(route) ?? "" }));
const chains: ChainSources = {
  night: nightZeroCostSteps("x.json", { env: {} }).map((s) => s.args[0]),
  morning: [nightResultsMorningArgs("x.json")[0], ...nightResultsMorningSteps().map((s) => s.args[0])],
  conductor: read("scripts/exam-conductor.ts") ?? "",
  selfImprove: read("scripts/self-improve.ts") ?? "",
  cronRoutes,
  nightJobRes: NIGHT_JOBS.map((j) => j.re),
  dailyTask: read("scripts/ops/daily-self-improve.ps1") ?? "",
};
const cond = dropCommentLines(chains.conductor);
t("鎖の前提: 係（exam-conductor）が晩の仕事・朝の回・朝の鎖・毎朝の1枚を流す", ["nightZeroCostSteps(", "nightResultsMorningArgs(", "nightResultsMorningSteps()", '"scripts/self-improve.ts"'].every((x) => cond.includes(x)), ["nightZeroCostSteps(", "nightResultsMorningArgs(", "nightResultsMorningSteps()", '"scripts/self-improve.ts"'].filter((x) => !cond.includes(x)));
t("鎖の前提: 晩の仕事は夜の台本（qualityChainNightSteps）を含む（止めの env が無い時）", qualityChainNightSteps({}).every((s) => chains.night.includes(s.args[0])) && qualityChainNightSteps({}).length >= 6);
t("鎖の前提: Vercel の cron の route が読める（50 本以上）", cronRoutes.length >= 50, cronRoutes.length);

// ── 本物の穴が 0 ───────────────────────────────────────────────
const gaps = flowReadWriterGaps({ reads, chains });
t("本物: 流れの点検が読む頭はどれも、鎖にいる書き手か訳つきの外しがある（穴 0）", gaps.length === 0, gaps);
t("本物: 名簿の書き手の file はどれもある", FLOW_READ_WRITERS.every((w) => read(w.writer) != null), FLOW_READ_WRITERS.filter((w) => read(w.writer) == null).map((w) => w.writer));
t("本物: 外しはどれも訳がある・外しと書き手の名簿は重ならない", FLOW_READ_EXEMPT.every((e) => e.why.trim().length >= 20) && FLOW_READ_EXEMPT.every((e) => !FLOW_READ_WRITERS.some((w) => w.head === e.head)));
t("本物（#1960）: backdata の書き手は朝の鎖の BACKDATA_DAILY_MORNING_STEP", FLOW_READ_WRITERS.some((w) => w.head === "backdata" && w.chain === "morning" && w.writer === BACKDATA_DAILY_MORNING_STEP.args[0]) && chains.morning.includes("scripts/audit-backdata-daily.ts"));

// ── 名前の表は元の定数と同じ（取り出せる物）─────────────────────────────
const cif = FLOW_READ_IDENTS["scripts/check-improve-flow.ts"];
const sub = (a: ReadonlyArray<string>, b: ReadonlyArray<string> | undefined) => !!b && a.every((x) => b.includes(x));
t("名前の表: metrics ＝ OWNER_TURN_MEASURES と brainClockMetrics() の頭", JSON.stringify(headsOf([...Object.values(OWNER_TURN_MEASURES).flat(), ...brainClockMetrics()])) === JSON.stringify([...(cif?.metrics ?? [])].sort()), [headsOf([...Object.values(OWNER_TURN_MEASURES).flat(), ...brainClockMetrics()]), cif?.metrics]);
t("名前の表: metric（見込み）＝ WATCH_FORECAST_METRIC・CONDUCTOR_AIX_METRIC の頭", JSON.stringify(headsOf([WATCH_FORECAST_METRIC, CONDUCTOR_AIX_METRIC])) === JSON.stringify([...(cif?.metric ?? [])].sort()));
t("名前の表: FOUR_COUNTS_METRIC・MATMISS_LEG_METRICS・RANK_*_METRIC の頭",
  sub(headsOf([FOUR_COUNTS_METRIC]), cif?.FOUR_COUNTS_METRIC) && sub(headsOf(MATMISS_LEG_METRICS), FLOW_READ_IDENTS["scripts/lib/exam-matmiss-legs.ts"]?.MATMISS_LEG_METRICS)
  && sub(headsOf([RANK_FRONT_METRIC]), FLOW_READ_IDENTS["scripts/lib/pillar-rank-hits-run.ts"]?.RANK_FRONT_METRIC) && sub(headsOf([RANK_HITS_METRIC]), FLOW_READ_IDENTS["scripts/lib/pillar-rank-hits-run.ts"]?.RANK_HITS_METRIC));
{
  const qch = read("scripts/lib/quality-chain-health.ts") ?? "";
  const m = /const PROGRESS_METRICS = \[([^\]]*)\]/.exec(qch);
  const prog = m ? headsOf((m[1].match(/"[^"]+"/g) ?? []).map((x) => x.slice(1, -1))) : [];
  t("名前の表: PROGRESS_METRICS（quality-chain-health の中の定数）の頭", prog.length === 3 && JSON.stringify(prog) === JSON.stringify([...(FLOW_READ_IDENTS["scripts/lib/quality-chain-health.ts"]?.PROGRESS_METRICS ?? [])].sort()), prog);
  // 費用の線の部品は import すると重い（LLM の呼び出しの線）＝元の文字で確かめる
  const bm = /export const BUDGET_SNAPSHOT_METRIC = "([^"]+)"/.exec(read("app/lib/llm-budget-route-server.ts") ?? "");
  t("名前の表: BUDGET_SNAPSHOT_METRIC（llm-budget-route-server）の頭", !!bm && JSON.stringify(headsOf([bm[1]])) === JSON.stringify(FLOW_READ_IDENTS["app/lib/llm-budget-route-server.ts"]?.BUDGET_SNAPSHOT_METRIC), bm?.[1]);
  // 2026-12-28 作業員W1（#1964・統括役 12/28 の OK）: 駅の想定の表の読み（定数は app/lib/station-expect・読むのは station-expect-server）
  const sx = /export const STATION_EXPECT_METRIC = "([^"]+)"/.exec(read("app/lib/station-expect.ts") ?? "");
  t("名前の表: STATION_EXPECT_METRIC（station-expect）の頭", !!sx && JSON.stringify(headsOf([sx[1]])) === JSON.stringify(FLOW_READ_IDENTS["app/lib/station-expect-server.ts"]?.STATION_EXPECT_METRIC), sx?.[1]);
}
{
  const cifSrc = dropCommentLines(read(FLOW_READ_ENTRY) ?? "");
  t("頭の決まらない読み: famFilter は .or(famFilter(…)) で読む物差しの族の止まり（metric.eq.${f}・metric.like.${f}:* の形）", FLOW_READ_DYNAMIC.length === 2 && /const famFilter = \(f: string\) => `metric\.eq\.\$\{f\},metric\.like\.\$\{f\}:\*`/.test(cifSrc) && /\.or\(famFilter\(/.test(cifSrc) && FLOW_READ_DYNAMIC.every((d) => d.why.trim().length >= 20));
  // 2026-12-30 統括役（#2093）: 線の門は台帳の【線】に書かれた物差しの名前だけを読む（名前の一覧 metrics は線の項から作る＝固定の頭でない）
  const clSrc = dropCommentLines(read("scripts/lib/close-line.ts") ?? "");
  t("頭の決まらない読み: close-line の metrics は線の項の物差しの名前から作り .in(\"metric\", metrics) で読む", FLOW_READ_DYNAMIC.some((d) => d.file === "scripts/lib/close-line.ts" && d.ident === "metrics") && /const metrics = \[\.\.\.new Set\(terms\.map\(\(t\) => t\.metric\)\)\]/.test(clSrc) && /\.in\("metric", metrics\)/.test(clSrc));
}

// ── 悪い入力（形の自己点検）───────────────────────────────────────────
const fake = (o: Partial<ChainSources> = {}): ChainSources => ({ night: [], morning: [], conductor: "", selfImprove: "", cronRoutes: [], nightJobRes: [], ...o });
const w = (head: string, writer: string, chain: FlowReadWriter["chain"], sample?: string): FlowReadWriter => ({ head, writer, chain, ...(sample ? { sample } : {}) });
{
  // 12/26〜12/28 の形: backdata を読むのに、書き手が朝の鎖にいない
  const before = { ...chains, morning: chains.morning.filter((x) => x !== "scripts/audit-backdata-daily.ts") };
  const g = flowReadWriterGaps({ reads, chains: before });
  t("悪い入力: 朝の鎖に backdata の書き手が無い（12/26〜12/28 の形）→ not_in_chain の1つ", g.length === 1 && g[0].kind === "not_in_chain" && g[0].head === "backdata", g);
}
{
  const r: FlowRead[] = [{ file: "x.ts", heads: ["foo"], idents: [] }];
  const g = flowReadWriterGaps({ reads: r, chains: fake(), writers: [], exempt: [], idents: {}, dynamic: [] });
  t("悪い入力: 新しく読む頭に書き手も外しも無い → no_writer", g.length === 1 && g[0].kind === "no_writer" && g[0].head === "foo", g);
}
{
  const r: FlowRead[] = [{ file: "x.ts", heads: [], idents: ["NEW_METRIC"] }];
  const g = flowReadWriterGaps({ reads: r, chains: fake(), writers: [], exempt: [], idents: { "x.ts": { OTHER: ["a"] } }, dynamic: [] });
  t("悪い入力: 名前の読みが表に無い → unknown_ident", g.length === 1 && g[0].kind === "unknown_ident", g);
  const g2 = flowReadWriterGaps({ reads: r, chains: fake({ morning: ["scripts/a.ts"] }), writers: [w("a", "scripts/a.ts", "morning")], exempt: [], idents: { "x.ts": { NEW_METRIC: ["a"] } }, dynamic: [] });
  t("名前の読みが表にあれば、その頭の書き手を見る（朝の鎖にいる＝穴 0）", g2.length === 0, g2);
}
{
  // .or の読み: 新しい固定の頭は書き手が要る・頭の決まらない読みは訳つきの名簿（ファイルごと）
  const r: FlowRead[] = [{ file: "x.ts", ...metricReadsOf('q.or("metric.eq.newthing:a"); q.or(famFilter(f));') }];
  const g = flowReadWriterGaps({ reads: r, chains: fake(), writers: [], exempt: [], idents: {}, dynamic: [{ file: "y.ts", ident: "famFilter", why: "別のファイルの訳" }] });
  t("悪い入力: .or の新しい頭に書き手が無い → no_writer・別のファイルの famFilter は名簿に無い → unknown_ident・名簿の y.ts は読んでいない → unread_entry",
    g.some((x) => x.kind === "no_writer" && x.head === "newthing") && g.some((x) => x.kind === "unknown_ident" && x.head === "x.ts#famFilter") && g.some((x) => x.kind === "unread_entry" && x.head === "y.ts#famFilter"), g);
  const g2 = flowReadWriterGaps({ reads: r, chains: fake({ morning: ["scripts/n.ts"] }), writers: [w("newthing", "scripts/n.ts", "morning")], exempt: [], idents: {}, dynamic: [{ file: "x.ts", ident: "famFilter", why: "" }] });
  t("悪い入力: 頭の決まらない読みの訳が空 → exempt_no_why だけ（書き手が朝にいる新しい頭は穴でない）", g2.length === 1 && g2[0].kind === "exempt_no_why", g2);
}
{
  const r: FlowRead[] = [{ file: "x.ts", heads: ["foo"], idents: [] }];
  const g = flowReadWriterGaps({ reads: r, chains: fake(), writers: [], exempt: [{ head: "foo", why: " " }], idents: {}, dynamic: [] });
  t("悪い入力: 訳の無い外し → exempt_no_why", g.some((x) => x.kind === "exempt_no_why") && !g.some((x) => x.kind === "no_writer"), g);
  const g2 = flowReadWriterGaps({ reads: r, chains: fake(), writers: [w("old", "scripts/old.ts", "night")], exempt: [{ head: "foo", why: "訳" }, { head: "gone", why: "訳" }], idents: {}, dynamic: [] });
  t("悪い入力: 名簿にあるのにもう読まない頭（書き手・外し）→ unread_entry", g2.filter((x) => x.kind === "unread_entry").map((x) => x.head).sort().join() === "gone,old", g2);
}
{
  t("晩: 晩の仕事の戻りにある台本の名だけ（朝の回にだけある物・別の名は晩にいない）", writerInChain(w("c", "scripts/c.ts", "night"), fake({ night: ["scripts/c.ts"] })) && !writerInChain(w("a", "scripts/a.ts", "night"), fake({ night: ["scripts/c.ts"], morning: ["scripts/a.ts"] })) && !writerInChain(w("a", "scripts/a.ts", "night"), fake({ night: ["scripts/a.tsx"] })));
  t("朝: 朝の回の戻りにある物だけ（晩にだけある物は朝にいない）", writerInChain(w("a", "scripts/a.ts", "morning"), fake({ morning: ["scripts/a.ts"] })) && !writerInChain(w("a", "scripts/a.ts", "morning"), fake({ morning: ["scripts/b.ts"], night: ["scripts/a.ts"] })));
  {
    // 本物の関数で: 晩の仕事には audit-backdata-daily が無い（朝だけ・同じ晩に2回書かない）・朝の鎖の定数は朝の戻りに出る
    t("本物: audit-backdata-daily は朝の戻りにあり、晩の仕事の戻りには無い", chains.morning.includes("scripts/audit-backdata-daily.ts") && !chains.night.includes("scripts/audit-backdata-daily.ts"));
  }
  const si = 'const { runX } = await import("./audit-x");\n// import("./audit-y")\nrunTsx(["scripts/audit-z.ts"]);';
  t("毎朝の1枚: 自身・import（動く import も）・台本の名はいる・注の行だけはいない", writerInChain(w("a", "scripts/self-improve.ts", "self_improve"), fake()) && writerInChain(w("a", "scripts/audit-x.ts", "self_improve"), fake({ selfImprove: si })) && !writerInChain(w("a", "scripts/audit-y.ts", "self_improve"), fake({ selfImprove: si })) && writerInChain(w("a", "scripts/audit-z.ts", "self_improve"), fake({ selfImprove: si })));
  t("係: 自身と中の台本の名", writerInChain(w("a", "scripts/exam-conductor.ts", "conductor"), fake()) && writerInChain(w("a", "scripts/k.ts", "conductor"), fake({ conductor: 'spawn("npx", ["tsx", "scripts/k.ts"])' })) && !writerInChain(w("a", "scripts/k.ts", "conductor"), fake()));
  const routes = [{ route: "app/api/cron/a/route.ts", src: 'import { f } from "@/app/lib/a-server";' }];
  t("cron: crons の route・その route が import する lib はいる・どの cron も import しない lib はいない", writerInChain(w("a", "app/api/cron/a/route.ts", "cron"), fake({ cronRoutes: routes })) && writerInChain(w("a", "app/lib/a-server.ts", "cron"), fake({ cronRoutes: routes })) && !writerInChain(w("a", "app/lib/b-server.ts", "cron"), fake({ cronRoutes: routes })) && !writerInChain(w("a", "app/api/cron/b/route.ts", "cron"), fake({ cronRoutes: routes })));
  t("夜の台本の名簿: 見本の metric が頭で始まり NIGHT_JOBS の re に当たる時だけ", writerInChain(w("map_axis", "scripts/x.ts", "night_jobs", "map_axis:holes"), fake({ nightJobRes: [/^map_axis:holes$/] })) && !writerInChain(w("loop", "scripts/x.ts", "night_jobs", "map_axis:holes"), fake({ nightJobRes: [/^map_axis:holes$/] })) && !writerInChain(w("map_axis", "scripts/x.ts", "night_jobs"), fake({ nightJobRes: [/^map_axis:holes$/] })));
}

// 2026-12-28 統括役（#1601 型の帳面と #1960 A1 を重ねた時の穴）: 流れの点検が patternBookMetrics() で読む頭・毎朝 7:30 の Windows の予定（ps1）の鎖
t("名前の表: patternBookMetrics ＝ 型の帳面の物差し patternBookMetrics() の頭", JSON.stringify(headsOf(patternBookMetrics())) === JSON.stringify([...(cif?.patternBookMetrics ?? [])].sort()), headsOf(patternBookMetrics()));
t("鎖の前提: 毎朝の予定の ps1 が毎朝の1枚と整理の点検（audit-db-tidy）を流す", ["scripts/self-improve.ts", "scripts/audit-db-tidy.ts"].every((s) => writerInChain(w("x", s, "daily_task"), chains)));
{
  const ps = "# & $npx tsx scripts/old.ts\n& $npx tsx --env-file=.env.local scripts/audit-db-tidy.ts --write 2>&1 | Out-File x\n";
  t("毎朝の予定（ps1）: 台本の行の語にある物だけいる・# の注の行・似た名・中身の無い時はいない",
    writerInChain(w("tidy", "scripts/audit-db-tidy.ts", "daily_task"), fake({ dailyTask: ps })) && !writerInChain(w("o", "scripts/old.ts", "daily_task"), fake({ dailyTask: ps }))
    && !writerInChain(w("t", "scripts/audit-db.ts", "daily_task"), fake({ dailyTask: ps })) && !writerInChain(w("tidy", "scripts/audit-db-tidy.ts", "daily_task"), fake()));
  const g = flowReadWriterGaps({ reads, chains: { ...chains, dailyTask: (chains.dailyTask ?? "").split(/\r?\n/).filter((l) => !l.includes("audit-db-tidy")).join("\n") } });
  t("悪い入力: 毎朝の予定から整理の点検（audit-db-tidy）が消えた → tidy の not_in_chain の1つ", g.length === 1 && g[0].head === "tidy" && g[0].kind === "not_in_chain", g);
}

console.log(`flow-read-writers: ${passed} PASS / ${failed} FAIL`);
if (failed) process.exit(1);
