// 宙に浮いた物差し（書かれるのに書き手の外のコードが読まず、開いた台帳の行にも出ない族）の数え（台帳 #1608 の部品の2つ目・2026-12-31 統括役）
//   実行: npx tsx scripts/lib/__tests__/metric-orphans.test.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  exemptProblemOf, familiesWritten, indexCodeFile, isWriteAt, ledgerTokensOf, metricOrphanLines, metricOrphans, selectReadHeadsOf, writerPathsOf,
  METRIC_ORPHAN_EXEMPT, METRIC_ORPHAN_SELF_FILES, METRIC_ORPHAN_SELF_ROWS, type FamilyWritten, type MetricExempt,
} from "../metric-orphans";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`✗ ${name}`, info === undefined ? "" : JSON.stringify(info).slice(0, 500)); } };
const ROOT = join(__dirname, "..", "..", "..");
const at = (s: string, needle: string) => { const i = s.indexOf(needle); if (i < 0) throw new Error(`no ${needle}`); return i; };

// ── ① 書く形の見分け（実物の形）
{
  const w1 = `      { day, metric: "exam_cost_usd", scope: "all", value: cost, n: runs.length }, { day, metric: "exam_worse_runs", scope: "all", value: worse.length, n: runs.length },`;
  t("1行の書く形（value の欄）", isWriteAt(w1, at(w1, `"exam_cost_usd"`)) && isWriteAt(w1, at(w1, `"exam_worse_runs"`)));
  const table = `  本番の健康: { metric: "health:failures", scope: "all", better: "down", ja: "時間切れ・エラー" },\n  竹内さんへの質問: { metric: "owner_q:answered_to_kb", scope: "all", better: "up", ja: "聞いた→答え" },`;
  t("名前の表（value の欄が無い）は書く形でない", !isWriteAt(table, at(table, `"health:`)) && !isWriteAt(table, at(table, `"owner_q:`)));
  const meter = `      meter: [{ k: "metric", metric: "toolmap:", writer: "build-tool-route-map" }],`;
  t("物差しの表（meter）は書く形でない", !isWriteAt(meter, at(meter, `"toolmap:`)));
  const multi = `rows.push({\n  day,\n  metric: "foo:bar",\n  scope: "all",\n  value: x,\n});`;
  t("数行に分けた書く形（前後3行の頭の value）", isWriteAt(multi, at(multi, `"foo:bar"`)));
  const far = `x({\n  metric: "foo:bar",\n  a: 1,\n  b: 2,\n  c: 3,\n  d: 4,\n  value: 1,\n});`;
  t("4行より離れた value は数えない（表と見る）", !isWriteAt(far, at(far, `"foo:bar"`)));
  const q = `const r = { "metric": "foo:bar", "value": 1 };`;
  t("引用符つきの欄も書く形", isWriteAt(q, at(q, `"foo:bar"`)));
  const eq = `const { data } = await sb.from("quality_daily").select("value").eq("metric", "health:failures");`;
  t(".eq の読みは書く形でない", !isWriteAt(eq, at(eq, `"health:`)));
  const tpl = "    rows.push({ metric: `phrase_has:${id}`, value: p.ai_only + p.tk_only, n, detail: { ...p } });";
  t("テンプレートの名の書く形", isWriteAt(tpl, at(tpl, "`phrase_has:")));
}

// ── ② select の鎖の読み（書き手のファイル自身の読み）
{
  const src = [
    `const a = await sb.from("quality_daily").select("day,value,n").eq("metric", "core:switch_off_orphan").order("day");`,
    `await sb.from("quality_daily").delete().eq("day", day).like("metric", "iota:%");`,
    `await sb.from("quality_daily").upsert(rows, { onConflict: "day,metric,scope" });`,
    `const b = await sb.from("work_items").select("id").eq("metric", "kappa:x");`,
    `// await sb.from("quality_daily").select("x").eq("metric", "phi:x");`,
  ].join("\n");
  const h = selectReadHeadsOf(src);
  t("select の鎖の頭だけ（delete・upsert・別の表・注の行は数えない）", JSON.stringify(h) === JSON.stringify(["core"]), h);
}

// ── ③ 書き手のファイル（source の字から）
{
  const has = (p: string) => ["scripts/audit-condition-write-arbiter.ts", "scripts/phrase-source-count.ts", "app/api/cron/line-watch-eval/route.ts", "scripts/audit-time-map.ts", "scripts/lib/cond-unread-daily.ts"].includes(p);
  t("道の形", JSON.stringify(writerPathsOf("scripts/audit-condition-write-arbiter.ts（作業員A・#857）", has)) === `["scripts/audit-condition-write-arbiter.ts"]`);
  t("台本の名", JSON.stringify(writerPathsOf("phrase-source-count", has)) === `["scripts/phrase-source-count.ts"]`);
  t("cron の名", JSON.stringify(writerPathsOf("cron/line-watch-eval", has)) === `["app/api/cron/line-watch-eval/route.ts"]`);
  t("名:印", JSON.stringify(writerPathsOf("audit-time-map:exam", has)) === `["scripts/audit-time-map.ts"]`);
  t("lib の道", JSON.stringify(writerPathsOf("scripts/lib/cond-unread-daily.ts（統括役）", has)) === `["scripts/lib/cond-unread-daily.ts"]`);
  t("無い道・空は空", writerPathsOf("scripts/nope.ts", has).length === 0 && writerPathsOf(null, has).length === 0 && writerPathsOf("", has).length === 0);
}

// ── ④ 族ごとの名・日・書き手
{
  const fw = familiesWritten([
    { day: "2026-12-29", metric: "alpha:x", source: "scripts/old.ts" },
    { day: "2026-12-30", metric: "alpha:y", source: "scripts/new.ts" },
    { day: "2026-12-30", metric: "alpha:x", source: null },
    { day: "2026-12-30", metric: "delta", source: "scripts/w-d.ts" },
    { day: "2026-12-30", metric: "日本語:x", source: "x" },
    { day: "bad", metric: "zeta:x", source: "x" },
  ]);
  const a = fw.find((x) => x.family === "alpha");
  t("族にまとめる・日は重ねない・書き手は一番新しい日の source・族の名にならない物と日の無い行は外す",
    fw.length === 2 && !!a && a.days.join(",") === "2026-12-29,2026-12-30" && a.metrics.join(",") === "alpha:x,alpha:y" && a.source === "scripts/new.ts", fw);
}

// ── ⑤ つながりの数え（作った例）
{
  const files = [
    ["scripts/w-a.ts", `await sb.from("quality_daily").upsert([{ day, metric: "alpha:x", value: 1 }]);`],
    ["scripts/r-a.ts", `const { data } = await sb.from("quality_daily").select("value").eq("metric", "alpha:x");`],
    ["scripts/w-b.ts", `rows.push({ day, metric: "beta:y", value: 2 });`],
    ["scripts/lib/table.ts", `export const T = { 名: { metric: "beta:y", better: "up", ja: "表の読み" } };`],
    ["scripts/w-g.ts", `rows.push({ day, metric: "gamma:z", value: 3 });`],
    ["scripts/w-d.ts", `rows.push({ day, metric: "delta", value: 4 });`],
    ["scripts/w-e.ts", `rows.push({ day, metric: "eps:k", value: 5 });`],
    ["scripts/lib/zeta.ts", `export const ZETA_METRIC = "zeta:all";\nexport const put = () => sb.from("quality_daily").upsert({ day, metric: ZETA_METRIC, value: 1 });`],
    ["scripts/r-z.ts", `import { ZETA_METRIC } from "./lib/zeta";\nconst q = sb.from("quality_daily").select("value").eq("metric", ZETA_METRIC);`],
    ["scripts/lib/eta.ts", `export const ETA_METRIC = "eta:all";\nexport const put = () => sb.from("quality_daily").upsert({ day, metric: ETA_METRIC, value: 1 });`],
    ["scripts/w-th.ts", `rows.push({ day, metric: "theta:a", value: 1 });\nconst prev = await sb.from("quality_daily").select("value").eq("metric", "theta:a").order("day");`],
    ["scripts/w-io.ts", `await sb.from("quality_daily").delete().eq("day", day).like("metric", "iota:%");\nrows.push({ day, metric: "iota:a", value: 1 });`],
    ["scripts/w-k.ts", `rows.push({ day, metric: "kappa:a", value: 1 });`],
    ["scripts/w-l.ts", `rows.push({ day, metric: "lambda:a", value: 1 });`],
    ["scripts/w-s.ts", `rows.push({ day, metric: "sigma:a", value: 1 });`],
    ["app/lib/other.ts", `export type K = { kind: "sigma" };\n// "phi:x" を読む（注の行は数えない）`],
    ["scripts/w-t.ts", `rows.push({ day, metric: "tau:a", value: 1 });`],
    ["scripts/r-t.ts", `const q = sb.from("quality_daily").select("value").or("metric.eq.tau:a,metric.eq.tau:b");`],
    ["scripts/w-u.ts", `rows.push({ day, metric: "upsilon_x", value: 1 });`],
    ["scripts/r-u.ts", `const q = sb.from("quality_daily").select("metric").like("metric", "upsilon%");`],
    ["scripts/w-phi.ts", `rows.push({ day, metric: "phi:x", value: 1 });`],
    ["scripts/w-rho.ts", `rows.push({ day, metric: "rho:x", value: 1 });`],
    ["scripts/lib/metric-orphans.ts", `const X = { a: "rho:x" };`],
    ["scripts/lib/chi-names.ts", `export const CHI_METRIC = "chi:a";`],
    ["scripts/w-chi.ts", `import { CHI_METRIC } from "./lib/chi-names";\nrows.push({ day, metric: CHI_METRIC, value: 1 });`],
  ] as const;
  const fams: FamilyWritten[] = [
    ["alpha", ["alpha:x"], "scripts/w-a.ts"], ["beta", ["beta:y"], "scripts/w-b.ts"], ["gamma", ["gamma:z"], "scripts/w-g.ts"], ["delta", ["delta"], "scripts/w-d.ts"],
    ["eps", ["eps:k"], "scripts/w-e.ts"], ["zeta", ["zeta:all"], "scripts/lib/zeta.ts"], ["eta", ["eta:all"], "scripts/lib/eta.ts"], ["theta", ["theta:a"], "scripts/w-th.ts"],
    ["iota", ["iota:a"], "scripts/w-io.ts"], ["kappa", ["kappa:a"], "scripts/w-k.ts"], ["lambda", ["lambda:a"], "scripts/w-l.ts"], ["mu", ["mu:a"], "scripts/w-mu.ts"],
    ["nu_has", ["nu_has:a"], "scripts/w-nu.ts"], ["xi", ["xi"], "scripts/w-xi.ts"], ["omicron", ["omicron:a"], "x"], ["pi", ["pi:a"], "x"], ["rho", ["rho:x"], "scripts/w-rho.ts"],
    ["sigma", ["sigma:a"], "scripts/w-s.ts"], ["tau", ["tau:a"], "scripts/w-t.ts"], ["upsilon_x", ["upsilon_x"], "scripts/w-u.ts"], ["phi", ["phi:x"], "scripts/w-phi.ts"],
    ["chi", ["chi:a"], "scripts/w-chi.ts"],
  ].map(([family, metrics, source], i) => ({ family: family as string, metrics: metrics as string[], days: i % 2 ? ["2026-12-29"] : ["2026-12-28", "2026-12-30"], source: source as string }));
  const famSet = new Set(fams.map((f) => f.family));
  const idx = files.map(([p, s]) => indexCodeFile(p, s, famSet));
  const ledger = [
    { id: 10, text: "直す: gamma:z の数を朝に出す" },
    { id: 11, text: "delta の数（コロン無しの名）と eps の語（eps はコロン付きの名だけ）" },
    { id: 12, text: "句の出所の数え（quality_daily nu_*・#1833）" },
    { id: 1608, text: "宙に浮いた: xi・pi:a" },
  ];
  const exempt: Record<string, MetricExempt> = {
    kappa: { kind: "sheet", file: "scripts/self.ts", mark: "### 見出し", why: "朝の1枚に出る" },
    lambda: { kind: "sheet", file: "scripts/self.ts", mark: "### 消えた見出し", why: "朝の1枚に出る" },
    omicron: { kind: "no_reader", why: "見回りだけが読む（#1234）" },
    pi: { kind: "no_reader", why: "なんとなく" },
  };
  const r = metricOrphans({ families: fams, files: idx, ledger, exempt, exemptSrc: new Map([["scripts/self.ts", `lines.push("### 見出し");`]]), retired: { mu: "止めた・12/29" } });
  const fl = r.floating.map((x) => x.family).sort();
  t("宙に浮いた族（chi・eps・eta・iota・lambda・phi・pi・rho・sigma・xi）", JSON.stringify(fl) === JSON.stringify(["chi", "eps", "eta", "iota", "lambda", "phi", "pi", "rho", "sigma", "xi"]), fl);
  t("数（書かれた 22・コード 6＝alpha・beta（表）・zeta・theta・tau・upsilon_x・台帳 3・外し 2・退いた 1）",
    r.written === 22 && r.code === 6 && r.ledger === 3 && r.exempt === 2 && r.retired === 1 && r.floating.length === 10, { ...r, floating: fl });
  t("外しの名簿の誤りを持たせて見せる", r.floating.find((x) => x.family === "lambda")?.exemptBad?.includes("消えた見出し") === true && /台帳の番号/.test(r.floating.find((x) => x.family === "pi")?.exemptBad ?? ""), r.floating);
  t("新しい順（最後の日が新しい方が先）", r.floating[0].lastDay >= r.floating[r.floating.length - 1].lastDay, r.floating.map((x) => x.lastDay));
  const lines = metricOrphanLines(r, 3);
  t("朝の行（見出しに数・先頭3つ）", lines.length === 4 && /宙に浮いた物差し/.test(lines[0]) && /10族/.test(lines[0]) && /書かれた族 22/.test(lines[0]) && /#1608/.test(lines[0]), lines);
  // 1つずつの理由
  const one = (fam: string, extra: Partial<Parameters<typeof metricOrphans>[0]> = {}) => metricOrphans({ families: fams.filter((f) => f.family === fam), files: idx, ledger, exempt, exemptSrc: new Map([["scripts/self.ts", `lines.push("### 見出し");`]]), retired: { mu: "止めた" }, ...extra });
  t("名前の表の行は読み（beta）", one("beta").code === 1);
  t("名前の定数を別のファイルが使う読み（zeta）／書き手の中だけの定数は宙に浮く（eta）", one("zeta").code === 1 && one("eta").floating.length === 1);
  t("名前の定数の定義の字は読みでない・書き手だけが使う定数は宙に浮く（chi）", one("chi").floating.length === 1);
  t("書き手自身の select の読み（theta）／delete の鎖は読みでない（iota）", one("theta").code === 1 && one("iota").floating.length === 1);
  t(".or の読み（tau）・like の読み（upsilon_x）", one("tau").code === 1 && one("upsilon_x").code === 1);
  t("コロン付きの名は「族:」だけ台帳のつながり（gamma は○・eps の語だけは✕）", one("gamma").ledger === 1 && one("eps").floating.length === 1);
  t("コロン無しの名は語で台帳のつながり（delta）", one("delta").ledger === 1);
  t("台帳の「頭_*」は頭で始まる族のつながり（nu_has）", one("nu_has").ledger === 1);
  t("数えの行そのもの（#1608）はつながりに数えない（xi）", one("xi").floating.length === 1 && one("xi", { selfRows: [] }).ledger === 1);
  t("数えの台本そのものは読みに数えない（rho）", one("rho").floating.length === 1 && one("rho", { selfFiles: [] }).code === 1);
  t("コロン付きだけの族の素の名の字（kind の値）は読みでない（sigma）／注の行の名は読みでない（phi）", one("sigma").floating.length === 1 && one("phi").floating.length === 1);
  t("退いた族は数えない（mu）", one("mu").retired === 1 && one("mu").floating.length === 0);
  t("既定の数えの行と台本", METRIC_ORPHAN_SELF_ROWS.includes(1608) && METRIC_ORPHAN_SELF_ROWS.includes(1603) && METRIC_ORPHAN_SELF_FILES.includes("scripts/lib/metric-orphans.ts"));
}

// ── ⑥ 台帳の語
{
  const k = ledgerTokensOf(["root_chain:* を見る・shadow: 81回・phrase_* と aix_flip の語", "#2045（exam_cost_usd）"]);
  t("「族:」・語・「頭_*」", k.colonHeads.has("root_chain") && k.colonHeads.has("shadow") && k.globs.has("phrase_") && k.words.has("aix_flip") && k.words.has("exam_cost_usd") && !k.colonHeads.has("aix_flip"), { c: [...k.colonHeads], g: [...k.globs] });
}

// ── ⑦ 本物のファイルの形（12/31・壊れたら名簿か決め方を直す）
{
  const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
  const fam = new Set(["health", "owner_q", "auto_reply_map", "time_map", "toolmap", "exam_cost_usd", "exam_worse_runs", "core"]);
  const dc = indexCodeFile("scripts/lib/domain-close.ts", read("scripts/lib/domain-close.ts"), fam);
  t("domain-close の表は読み（書く形でない）", ["health", "owner_q", "auto_reply_map", "time_map"].every((h) => dc.refs[h]?.readColon && !dc.refs[h]?.write), dc.refs);
  const mt = indexCodeFile("scripts/lib/map-type-table.ts", read("scripts/lib/map-type-table.ts"), fam);
  t("map-type-table の meter は読み", !!mt.refs.toolmap?.readColon && !mt.refs.toolmap?.write && !!mt.refs.time_map?.readColon, mt.refs);
  const wr = indexCodeFile("scripts/audit-domain-close-metrics.ts", read("scripts/audit-domain-close-metrics.ts"), fam);
  t("audit-domain-close-metrics は書き手（health・owner_q・auto_reply_map）", ["health", "owner_q", "auto_reply_map"].every((h) => wr.refs[h]?.write), wr.refs);
  const si = indexCodeFile("scripts/self-improve.ts", read("scripts/self-improve.ts"), fam);
  t("self-improve は試験の費用の書き手・core を select で読む", !!si.refs.exam_cost_usd?.write && !!si.refs.exam_worse_runs?.write && !!si.refs.core?.selectRead, si.refs);
  const src = new Map(Object.values(METRIC_ORPHAN_EXEMPT).filter((e): e is Extract<MetricExempt, { kind: "sheet" }> => e.kind === "sheet").map((e) => [e.file, read(e.file)] as [string, string]));
  for (const [f, ex] of Object.entries(METRIC_ORPHAN_EXEMPT)) t(`外しの名簿 ${f} の訳が正しい（朝の1枚の字が実在する）`, exemptProblemOf(ex, src) === null, exemptProblemOf(ex, src));
  t("外しの名簿の誤りの見分け", exemptProblemOf({ kind: "sheet", file: "a.ts", mark: "x", why: "y" }, new Map()) !== null
    && exemptProblemOf({ kind: "no_reader", why: "台帳なし（見回りの手で読む）" }, new Map()) === null
    && exemptProblemOf({ kind: "no_reader", why: "台帳なし" }, new Map()) !== null
    && exemptProblemOf({ kind: "sheet", file: "a.ts", mark: "x", why: "" }, new Map([["a.ts", "x"]])) === "訳が無い"
    && exemptProblemOf({ kind: "sheet", file: "a.ts", mark: "x", why: "y" }, new Map([["a.ts", "// x"]])) !== null);
}

console.log(`metric-orphans: ${pass} OK / ${fail} NG`);
if (fail) process.exit(1);
