// scripts/full-record-solve-shapes.ts — 全部の記録の解き直しの番に、竹内さんの組（表 conductor_turn_vectors の本線の行）を結ぶ写しを作る（台帳 #2247 ②・LLM 0・DB は読むだけ）
//
// 2027-01-02 作業員W2（台帳 #2247・統括役 01/01 22時台「--collect で…正解に竹内さんの組（conductor_turn_vectors writer=takeuchi の actual.shape・番の鍵で結ぶ）」）:
//   --collect（scripts/full-record-solve.ts）は DB を読まない形（試験 full-record-solve-night の配線の点検）なので、表を読む所はこの台本に分けた。
//   読む物: 番の表 run-<晩>[-<part>].json の問題の会話（問題の置き場の conv＝full の id）だけの、表の竹内さん本人の行（writer=takeuchi・50会話ずつ・頁で全部）。
//   番ごとに送信（番の表の at）の前の通を SOLVE_BURST_PREV 通だけ読み（送り手と時刻だけ・本文は読まない）、お客様の束の最初の通＝表の turn_at の決まりで表の行に結ぶ。
//   書く物: 番の表の隣の shapes-<晩>[-<part>].json（番の鍵ごとに 組の型・一手・結んだ表の鍵 だけ・本文なし）→ --collect が番の鍵で引く。
//   表の全部は読まない（問題の会話だけ・1回 100会話ほど・通は1番 12通）。
// 実行: npx tsx --env-file=.env.local scripts/full-record-solve-shapes.ts --night=YYYY-MM-DD [--part=<名>] [--provider=deepseek|openai] [--write]
//   （--write で写しを書く・無ければ数だけ見る）→ 続き: scripts/full-record-solve.ts --collect --night=… [--part=…] [--provider=…] --write
import { createClient } from "@supabase/supabase-js";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { examCacheRoot } from "./lib/llm-cassette";
import { fetchAllRows } from "./lib/fetch-all-rows";
import { splitTurnRows } from "./lib/turn-row-kind";
import { solveProviderOf } from "./lib/full-record-solve";
import { parseSolveRun, solvePartOf, solveRunFileOf } from "./lib/full-record-solve-night";
import { SOLVE_BURST_PREV, SOLVE_GOLD_TABLE_COLS, solveBurstFirstOf, solveGoldShapeLineOf, solveGoldShapesOf, solveItemShapeOf, solveShapesFileBodyOf, solveShapesFileOf, type SolveGoldShape, type SolveTableRow } from "./lib/full-record-solve-both";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => argv.includes(`--${k}`);
/** 1回の in() に入れる会話の数 */
export const SOLVE_SHAPES_CONV_CHUNK = 50;

async function main(): Promise<number> {
  const provider = solveProviderOf(arg("provider"));
  if (!provider) { console.error(`--provider は deepseek か openai（${arg("provider")}）`); return 2; }
  const night = arg("night");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(night)) { console.error(`--night=YYYY-MM-DD が要る（${night || "なし"}）`); return 2; }
  const pt = solvePartOf(arg("part"));
  if (pt.why) { console.error(pt.why); return 2; }
  const rf = solveRunFileOf(examCacheRoot(), night, provider, pt.part);
  if (!existsSync(rf)) { console.error(`番の表が無い（${rf}）`); return 2; }
  const pr = parseSolveRun(JSON.parse(readFileSync(rf, "utf8")));
  if (!pr.run) { console.error(`番の表: ${pr.why}（${rf}）`); return 2; }
  const run = pr.run;
  if (!existsSync(run.problemsFile)) { console.error(`問題の置き場が無い（${run.problemsFile}）`); return 2; }
  const probs = JSON.parse(readFileSync(run.problemsFile, "utf8")) as Array<{ id?: string; conv?: string | null }>;
  const fullOf = new Map(probs.map((p) => [String(p.id ?? ""), String(p.conv ?? "")] as const));
  const ids = [...new Set([...fullOf.values()].filter((c) => c.length > 8))];
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) { console.error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY が要る（--env-file=.env.local）"); return 1; }
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const rows: SolveTableRow[] = [];
  for (let i = 0; i < ids.length; i += SOLVE_SHAPES_CONV_CHUNK) {
    const part = ids.slice(i, i + SOLVE_SHAPES_CONV_CHUNK);
    rows.push(...await fetchAllRows<SolveTableRow>((a, z) => sb.from("conductor_turn_vectors").select(SOLVE_GOLD_TABLE_COLS).eq("writer", "takeuchi").in("conversation_id", part).order("source_key").range(a, z).overrideTypes<SolveTableRow[], { merge: false }>(), { label: "conductor_turn_vectors" }));
  }
  // 2027-01-02 統括役（昼の束の turn-row-kind の名簿で落ちた所・名簿は統括役の物）: 表の行は正本 turn-row-kind で分けて本線だけを渡す（A3 と読めない型は外す・solveGoldShapesOf の中の線と同じ）
  const shapes = solveGoldShapesOf(splitTurnRows(rows, (r) => r.turn).main);
  // 番ごとに送信の前の通（送り手と時刻だけ）→ お客様の束の最初の通 → 表の鍵
  const byItem = new Map<string, SolveGoldShape>();
  let noFull = 0, noBurst = 0;
  for (const it of run.items) {
    const full = fullOf.get(it.id);
    if (!full || !full.startsWith(it.conv)) { noFull++; byItem.set(it.key, { shape: null, move: null, key: null }); continue; }
    const { data, error } = await sb.from("messages").select("sender, created_at").eq("conversation_id", full).lt("created_at", new Date(Date.parse(it.at)).toISOString()).order("created_at", { ascending: false }).limit(SOLVE_BURST_PREV);
    if (error) throw new Error(`messages: ${error.message}`);
    const first = solveBurstFirstOf((data ?? []) as Array<{ sender: string | null; created_at: string }>);
    if (!first) noBurst++;
    byItem.set(it.key, solveItemShapeOf(it, first, shapes));
  }
  console.log(`全部の記録の解き直し 竹内さんの組の写し（#2247 ②・LLM 0・DB は読むだけ）: 番の表 ${run.label}・問題の会話 ${ids.length}・表の行 ${rows.length}（本線の鍵 ${shapes.size}）・送信の直前がお客様の通でない番 ${noBurst}${noFull ? `・問題の会話が読めない番 ${noFull}` : ""}`);
  console.log(solveGoldShapeLineOf(run.items, byItem));
  const out = solveShapesFileOf(rf);
  if (flag("write")) { writeFileSync(out, JSON.stringify(solveShapesFileBodyOf(run.label, new Date().toISOString(), ids.length, rows.length, byItem))); console.log(`  書いた: ${out} → 続き: scripts/full-record-solve.ts --collect --night=${night}${pt.part ? ` --part=${pt.part}` : ""}${provider === "openai" ? " --provider=openai" : ""} --write`); }
  else console.log(`  （見るだけ・書く時は --write → ${out}）`);
  return 0;
}

if (process.argv[1] && /full-record-solve-shapes\.ts$/.test(process.argv[1])) main().then((c) => { process.exitCode = c; }).catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
