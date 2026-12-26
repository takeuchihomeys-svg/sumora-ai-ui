// scripts/audit-env-default-reads.ts — 同じ env の名前を、ファイルごとに逆の既定で読んでいる所を app/lib 全体で数える（LLM なし・2026-12-27 作業員W1・台帳 #598）
//
// 根本の点検の③（同じ型を全件で数えて仕組みごと直す・統括役 12/27 7時台）: ACK_AFTER_PROMISE_REPLY を override-demote.ts は「off でなければ」、
//   ack-exhausted-reply.ts は「on の時だけ」で読み、env の無い本番で退役した決定 C の1文と 10/21 A2 の1文が同じ行に並んだ。同じ型を全部数える。
// 使い方:
//   npx tsx scripts/audit-env-default-reads.ts                       # 逆の既定の名前を読みの多い順に（本番の値の型は exam-queue/prod-env.json から）
//   npx tsx --env-file=.env.local scripts/audit-env-default-reads.ts --overrides   # 段の表（rollout_overrides）も読む（小さな表・昼も可）
//   --json=<path>  全部を JSON に／--root=<dir> 読む所（既定 app/lib）
//   --write  quality_daily に env_default:mismatch の1行（値＝別々のファイルで逆の名前の数・n＝env の読みの数・detail.live＝うち本番で食い違う）。
//            1日1行の上書き（day・metric・scope で upsert）・夜（JST 22〜8時）だけ書く（昼は書かずに終わりの番号 1）。晩の鎖（exam-night-jobs）が --overrides --write で回す
// 値は出さない（本番の値は 無い／on／off／ほか の型だけ・quality_daily にも名前と数だけ）。
import { createClient } from "@supabase/supabase-js";
import { readFileSync, readdirSync, statSync, writeFileSync, existsSync } from "node:fs";
import { join, relative } from "node:path";
import { envReadsOf, mismatchesOf, liveClash, valueHelpersOf, importsOf, stagedRawSplitsOf, stageRawClash, sameLineStagedClashesOf, valueImportSpecsOf, reachesAny, envDefaultRow, ENV_DEFAULT_MISMATCH_METRIC, type EnvRead, type Polarity } from "./lib/env-default-reads";
import { examCacheRoot } from "./lib/llm-cassette";

const arg = (k: string, d = "") => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const ROOT = arg("root", "app/lib");
const WRITE = process.argv.includes("--write");
const jstDay = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);
const nightOk = (ms: number) => { const h = new Date(ms + 9 * 3_600_000).getUTCHours(); return h >= 22 || h < 8; };
const dbOf = () => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY が要る（--env-file=.env.local）");
  return createClient(url, key);
};

function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n); const s = statSync(p);
    if (s.isDirectory()) { if (n === "__tests__" || n === "node_modules") continue; walk(p, out); }
    else if (/\.(ts|tsx)$/.test(n) && !/\.test\.tsx?$/.test(n)) out.push(p);
  }
  return out;
}

(async () => {
  const nowMs = Date.now();
  if (WRITE && !nightOk(nowMs)) { console.error("書かない: --write は夜（JST 22〜8時）だけ。数えるだけなら --write を外す"); process.exit(1); }
  const files = walk(ROOT);
  const reads: EnvRead[] = [];
  const srcs = new Map(files.map((f) => [f, readFileSync(f, "utf8")]));
  // 1回目: export された値の口（部品の名前ごと）。2回目: import した口も使って読む
  const exported = new Map<string, Map<string, Polarity>>();
  for (const [f, src] of srcs) { const vh = valueHelpersOf(src, true); if (vh.size) exported.set(f.replace(/\\/g, "/").replace(/^.*\//, "").replace(/\.tsx?$/, ""), vh); }
  for (const [f, src] of srcs) {
    const imported = new Map<string, Polarity>();
    for (const im of importsOf(src)) { const p = exported.get(im.mod)?.get(im.orig); if (p) imported.set(im.local, p); }
    reads.push(...envReadsOf(src, relative(process.cwd(), f).replace(/\\/g, "/"), imported));
  }
  const mm = mismatchesOf(reads);
  const pe = arg("prod-env", join(examCacheRoot(), "exam-queue", "prod-env.json"));
  const prod: Record<string, string> | null = existsSync(pe) ? (() => { const j = JSON.parse(readFileSync(pe, "utf8")); return (j.env ?? j) as Record<string, string>; })() : null;
  let stages: Map<string, string> | null = null;
  if (process.argv.includes("--overrides")) {
    const { data, error } = await dbOf().from("rollout_overrides").select("switch_name,stage");
    if (error) console.warn("[audit-env-default-reads] 段の表を読めなかった:", error.message);
    stages = new Map((data ?? []).map((r: { switch_name: string; stage: string }) => [r.switch_name, r.stage]));
  }
  const kind = (v: string | undefined) => v === undefined ? "無い" : ["on", "off"].includes(v.trim().toLowerCase()) ? v.trim().toLowerCase() : "ほか";
  const rows = mm.map((m) => {
    const v = prod ? prod[m.name] : undefined;
    const stage = stages?.get(m.name) ?? null;
    const rawOnly = !m.forms.includes("staged");
    return { ...m, prod: prod ? kind(v) : "読めない", stage, live: prod ? liveClash(v) : null, note: stage && !rawOnly ? "段の表は stagedOn の読みにだけ効く（env で読む所は表を見ない）" : null };
  });
  const sameFile = (() => { const by = new Map<string, Set<string>>(); for (const r of reads) { const k = `${r.file}|${r.name}`; if (!by.has(k)) by.set(k, new Set()); by.get(k)!.add(r.polarity); } return [...by].filter(([, s]) => s.size > 1).length; })();
  console.log(`[audit-env-default-reads] 読んだファイル ${files.length}・env の読み ${reads.length}（名前 ${new Set(reads.map((r) => r.name)).size}）・別々のファイルで逆の既定 ${mm.length} 名・うち本番の値で食い違う ${rows.filter((r) => r.live).length}・同じファイルの中だけの逆 ${sameFile}`);
  for (const r of rows) {
    console.log(`- ${r.name}  読み ${r.reads}・既定 on: ${r.onFiles.join(", ")}｜既定 off: ${r.offFiles.join(", ")}｜型 ${r.forms.join("/")}｜本番の値 ${r.prod}${r.stage ? `｜段の表 ${r.stage}` : ""}${r.live ? "｜食い違う" : ""}`);
  }
  // 同じ型の2つ目: 段の表で読む所と env だけで読む所が別々のファイル（段の表の on は env だけの読みに届かない）
  const splits = stagedRawSplitsOf(reads).map((x) => { const stage = stages?.get(x.name) ?? null; return { ...x, stage, live: stages ? stageRawClash(stage, x.rawPolarity, prod ? prod[x.name] : undefined) : null }; });
  console.log(`[audit-env-default-reads] 段の表（stagedOn）と env だけで別々に読む名前 ${splits.length}${stages ? `・うち段の表と食い違う ${splits.filter((x) => x.live).length}` : "（--overrides で段の表と比べる）"}`);
  for (const x of splits) console.log(`- ${x.name}  stagedOn: ${x.stagedFiles.join(", ")}｜env だけ: ${x.rawFiles.join(", ")}（既定 ${x.rawPolarity.map((p) => (p === "on_default" ? "on" : "off")).join("/")}）${stages ? `｜段の表 ${x.stage ?? "なし"}` : ""}${x.live ? "｜食い違う" : ""}`);
  // 控えの枝は口（switch-stage.ts／画面は client-stages.ts が globalThis に置く）が読まれていない時だけ通る。同じファイルから口に届くなら今は通らない（潜在）
  const norm = (p: string) => p.replace(/\\/g, "/");
  const resolveSpec = (from: string, spec: string): string | null => {
    const base = spec.startsWith("@/") ? spec.slice(2) : spec.startsWith(".") ? join(from, "..", spec) : null;
    if (!base) return null;
    for (const c of [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts")]) { const n = norm(relative(process.cwd(), c)); try { if (statSync(n).isFile()) return n; } catch { /* 無い */ } }
    return null;
  };
  const specsOf = (f: string): string[] | null => { try { return valueImportSpecsOf(srcs.get(f) ?? readFileSync(f, "utf8")); } catch { return null; } };
  const hookFiles = new Set(["app/lib/switch-stage.ts", "app/lib/client-stages.ts"]);
  const sameLine = sameLineStagedClashesOf(reads).map((x) => ({ ...x, fallbackLive: !reachesAny(x.file, hookFiles, specsOf, resolveSpec) }));
  console.log(`[audit-env-default-reads] 同じ行で段の表の口と控えが逆の既定 ${sameLine.length}・うち控えの枝が今も通り得る ${sameLine.filter((x) => x.fallbackLive).length}（控えは口＝switch-stage が読まれていない時だけ通る）`);
  for (const x of sameLine) console.log(`- ${x.name}  ${x.file}:${x.line}｜${x.fallbackLive ? "控えが通り得る" : "同じファイルから口に届く＝今は通らない（import の形が変わると逆に動く）"}`);
  if (WRITE) {
    const row = envDefaultRow(jstDay(nowMs), {
      files: files.length, reads: reads.length, names: new Set(reads.map((r) => r.name)).size, sameFile, prodEnv: !!prod, stages: !!stages,
      mismatches: rows.map((r) => ({ name: r.name, reads: r.reads, live: r.live })), sameLine, splits: splits.map((x) => ({ name: x.name, live: x.live })),
    });
    const { error } = await dbOf().from("quality_daily").upsert([row], { onConflict: "day,metric,scope" });
    if (error) throw new Error(`quality_daily ${ENV_DEFAULT_MISMATCH_METRIC}: ${error.message}`);
    console.log(`[audit-env-default-reads] 書いた: quality_daily ${ENV_DEFAULT_MISMATCH_METRIC}（${row.day}・別々のファイルで逆 ${row.value}・うち本番で食い違う ${row.detail.live ?? "読めない"}）`);
  }
  const jp = arg("json");
  if (jp) { writeFileSync(jp, JSON.stringify({ at: new Date().toISOString(), root: ROOT, files: files.length, reads: reads.length, mismatches: rows, sameFile, splits, sameLine }, null, 1)); console.log(`[audit-env-default-reads] JSON: ${jp}`); }
})().catch((e) => { console.error("[audit-env-default-reads] 止まった:", e instanceof Error ? e.message : String(e)); process.exit(1); });
