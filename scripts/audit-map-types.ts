// scripts/audit-map-types.ts — 地図の型の表を数える（作業員L 2代目・2026-12-02・統括役の頼み・ファイルだけ読む・LLM なし・DB なし・晩の仕事）
//   地図9つ × 段5（①土台 ②細分化 ③物差し ④自動で弱い所 ⑤統括につなぐ）を scripts/lib/map-type-table.ts の確かめで「ある／途中／無い」に分け、欠けた段を一覧にする。
//   確かめに使う物: ファイルがあるか・晩の費用0の仕事（exam-night-jobs）・gap-intake の本文（＋それが読む口 layer-gap-files）・土台の表（FOUNDATION_N）・app/ の本番のコード（試験は除く）
//   --write: <exam-cache>/map-types.json（gaps は gap-intake・morning は朝の1枚・counts は完成度が読む）
// 実行: npx tsx [--env-file=.env.local] scripts/audit-map-types.ts [--write]（env-file があれば段の表も読む）
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { nightZeroCostSteps } from "./lib/exam-night-jobs";
import { FOUNDATION_N } from "./lib/foundation-table";
import { mapTypeCellsOf, mapTypeCountsOf, mapTypeGapsOf, mapTypeMorningLine, missingByStep, MAP_STEPS, MAP_STEP_JA, MAP_TYPE_TABLE, type MapEnv } from "./lib/map-type-table";

const ROOT = join(__dirname, "..");
const rd = (p: string) => { try { return readFileSync(p, "utf8"); } catch { return null; } };
const appFiles: Array<{ rel: string; src: string }> = [];
(function walk(d: string) {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (f === "node_modules" || f === "__tests__") continue;
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(ts|tsx)$/.test(f) && !/\.test\.tsx?$/.test(f)) appFiles.push({ rel: relative(ROOT, p).replace(/\\/g, "/"), src: readFileSync(p, "utf8") });
  }
})(join(ROOT, "app"));
const gi = rd(join(__dirname, "gap-intake.ts")) ?? "";
// 2026-12-09 作業員C（統括役の頼み）: ⑤統括につなぐの live の証拠＝スイッチの本番の実値。Vercel の env の控え（係が作る exam-queue/prod-env.json）と、
//   段の表 rollout_overrides（DB の1表・数十行の軽い読み・読めなければ env の控えだけ）。どちらにも無い名前は既定（段の名簿の既定は off）＝ off とみる。控えが無ければ読めない（null）
const prodEnv = ((): Record<string, string> | null => { try { const j = JSON.parse(readFileSync(join(examCacheRoot(), "exam-queue", "prod-env.json"), "utf8")) as { env?: Record<string, string> }; return j.env ?? null; } catch { return null; } })();
async function readStages(): Promise<Map<string, string> | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  try { const { createClient } = await import("@supabase/supabase-js"); const { data, error } = await createClient(url, key).from("rollout_overrides").select("switch_name, stage"); if (error) return null; return new Map(((data ?? []) as Array<{ switch_name: string; stage: string }>).map((r) => [r.switch_name, String(r.stage ?? "")])); } catch { return null; }
}
const env: MapEnv = {
  exists: (p) => existsSync(join(ROOT, p)),
  // 台本の本文＋それが読む scripts/lib の本文（物差しの名前は lib に書く台本が多い・例 relation-link）
  scriptSrc: (n) => { const s = rd(join(__dirname, `${n}.ts`)); if (s == null) return null; const libs = [...s.matchAll(/from "\.\/lib\/([a-z0-9-]+)"/g)].map((m) => rd(join(__dirname, "lib", `${m[1]}.ts`)) ?? ""); return [s, ...libs].join("\n"); },
  nightScripts: new Set(nightZeroCostSteps("x.json").map((s) => s.args[0].replace(/^scripts\//, "").replace(/\.ts$/, ""))),
  // gap-intake が layer-gap-files の口を呼んでいる時だけ、その口が読むファイルの名前も数える
  gapIntakeSrc: gi + (/readLayerGapFiles\(/.test(gi) ? rd(join(__dirname, "lib", "layer-gap-files.ts")) ?? "" : ""),
  foundationIds: new Set(FOUNDATION_N.map((f) => f.id)),
  usedInApp: (sym, except) => { const re = new RegExp(`\\b${sym}\\b`); return appFiles.some((f) => f.rel !== except && re.test(f.src)); },
};
(async () => {
const stages = await readStages();
env.switchOnProd = (name) => {
  const st = stages?.get(name);
  if (st != null) return st.trim().toLowerCase() !== "off";
  if (!prodEnv) return null;
  const v = (prodEnv[name] ?? "").trim().toLowerCase();
  return v !== "" && v !== "off";
};
const cells = mapTypeCellsOf(env);
const counts = mapTypeCountsOf(cells);
const day = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
const morning = mapTypeMorningLine(cells);
console.log(morning);
const mark = { ある: "○", 途中: "△", 無い: "×" } as const;
console.log(`  ${"地図".padEnd(12, "　")} ${MAP_STEPS.map((s) => MAP_STEP_JA[s]).join(" ")}  持ち主`);
for (const r of MAP_TYPE_TABLE) console.log(`  ${r.domain.padEnd(12, "　")} ${MAP_STEPS.map((s) => (() => { const c = cells.find((x) => x.domain === r.domain && x.step === s); return c ? mark[c.state] : "－"; })()).join("　　　　")}  ${r.owner}`);
console.log("  欠けた段:");
for (const c of cells.filter((x) => x.state !== "ある")) console.log(`    ${mark[c.state]} ${c.domain} ${MAP_STEP_JA[c.step]}（${c.owner}）: ${c.why}`);
const miss = missingByStep(cells);
if (process.argv.includes("--write")) {
  const f = join(examCacheRoot(), "map-types.json");
  writeFileSync(f, JSON.stringify({ at: new Date().toISOString(), day, counts, total: cells.length, maps: MAP_TYPE_TABLE.length, full: [...new Set(cells.map((c) => c.domain))].filter((d) => cells.filter((c) => c.domain === d).every((c) => c.state === "ある")), cells, missingByStep: miss, notes: Object.fromEntries(MAP_TYPE_TABLE.filter((r) => r.note).map((r) => [r.domain, r.note])), gaps: mapTypeGapsOf(cells, day), morning }, null, 1));
  console.log(`書いた: ${f}`);
}
})().catch((e) => { console.error(e); process.exit(1); });
