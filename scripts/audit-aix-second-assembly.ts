// scripts/audit-aix-second-assembly.ts — AIX の文の2通目（物件ピックアップ・物件オススメ）を、返信の組み立ての地図と同じ形で部品ごとに照らす
//   （読むだけ・ファイルだけ・LLM なし・DB なし・2026-12-01 作業員A・統括役の頼み）
//   元: exam-cache/anatomy-seven/aix-second-pairs.json（scripts/anatomy-aix-second-pairs.ts が作った 伏せた組: AI のテンプレートの文 ai・竹内さんが送った文 takeuchi）
//   部品は細かい形（次の一手を 訴求・誘い・問い に分ける・scripts/lib/reply-assembly-map の fine）。葉＝種類（pickup_type か scene）×部品×（抜け・余計・順番）
// 実行: npx tsx scripts/audit-aix-second-assembly.ts [--file=<pairs json>] [--by=pickup_type|scene] [--min=2] [--json=<file>] [--write]
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { compareAssembly, tallyAssembly, assemblyGaps } from "./lib/reply-assembly-map";
import { examCacheRoot } from "./lib/llm-cassette";
import { LAYER_GAP_FILES, toIntakeGaps } from "./lib/layer-gap-files";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
type Pair = { scene?: string | null; pickup_type?: string | null; ai?: unknown; takeuchi?: unknown };
const textOf = (x: unknown): string => (typeof x === "string" ? x : x && typeof x === "object" ? String((x as { text?: unknown }).text ?? "") : "");

if (require.main === module) {
  const file = arg("file", join(examCacheRoot(), "anatomy-seven", "aix-second-pairs.json"));
  const by = arg("by", "pickup_type"), minN = Number(arg("min", "2")) || 2;
  // --exam=<exam-aix-text の結果 json>: 試験の2通目（AI の文 rows.text）と問題の正解（questions-*.json の gold・竹内さんの送った文）の組。種類は button
  const exam = arg("exam");
  const pairs: Pair[] = exam ? (() => {
    const r = JSON.parse(readFileSync(exam, "utf8")) as { rows?: Array<{ id: string; kind?: string; button?: string; text?: string }> };
    const qdir = join(examCacheRoot(), "aix-text-exam");
    const gold = new Map<string, string>();
    // 問題の束は questions-*.json のほかに second-appeal*.json 等にもある（questions の欄を持つ json は全部読む）
    for (const f of require("node:fs").readdirSync(qdir).filter((x: string) => x.endsWith(".json"))) {
      try { const q = JSON.parse(readFileSync(join(qdir, f), "utf8")) as { questions?: Array<{ id: string; gold?: string }> }; for (const x of Array.isArray(q.questions) ? q.questions : []) if (x?.id && x.gold) gold.set(x.id, x.gold); } catch { /* 読めない物は飛ばす */ }
    }
    return (r.rows ?? []).filter((x) => x.kind === "second" && x.text && gold.has(x.id)).map((x) => ({ pickup_type: x.button ?? null, ai: x.text, takeuchi: gold.get(x.id) }));
  })() : JSON.parse(readFileSync(file, "utf8")) as Pair[];
  const rows = pairs.map((p) => ({ scene: String((by === "scene" ? p.scene : p.pickup_type ?? p.scene) ?? "") || null, c: compareAssembly(textOf(p.takeuchi), textOf(p.ai), { fine: true }) }))
    .filter((r) => r.c.staff.length && r.c.draft.length);
  const t = tallyAssembly(rows);
  console.log(`AIX の文の2通目の組み立て（${pairs.length}組・部品に読めた ${t.turns}組・部品が揃った組 ${t.perfect}）`);
  for (const [sc, s] of Object.entries(t.scenes).sort((a, b) => b[1].turns - a[1].turns)) console.log(`- ${sc} ${s.turns}組: 竹内さん ${Object.entries(s.has).map(([p, n]) => `${p}${n}`).join("・")}／AI ${Object.entries(s.draftHas).map(([p, n]) => `${p}${n}`).join("・")}`);
  // 種類をまとめた部品ごと（全体）
  const all: Record<string, number> = {};
  for (const [leaf, n] of Object.entries(t.leaves)) { const [, a, b] = leaf.split("×"); const k = a === "順番" ? `順番×${b}` : `${a}×${b}`; all[k] = (all[k] ?? 0) + n; }
  console.log(`- 全体の葉（部品×種類）: ${Object.entries(all).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, n]) => `${k} ${n}`).join("／")}`);
  const gaps = assemblyGaps(t, { minN });
  console.log(`- 穴（${minN}組以上・2割以上）: ${gaps.length}`);
  for (const g of gaps.slice(0, 12)) console.log(`  ${g.leaf} ${g.n}/${g.of}（${Math.round(g.rate * 100)}%）`);
  // --write: exam-cache の直下に { gaps }（gap-intake の口・層 writer・cause writer＝L の層）
  if (process.argv.includes("--write")) { const now = new Date().toISOString(); const f = join(examCacheRoot(), LAYER_GAP_FILES.aixSecond); writeFileSync(f, JSON.stringify({ builtAt: now, gaps: toIntakeGaps(gaps.map((g) => ({ source: "reply_miss" as const, layer: "writer", foundation: null, scene: null, station: null, cause: "writer", what: `AIX2通目 ${g.scene}: ${g.part}の${g.kind}`, count: g.n, convs: [], examIds: [], firstSeen: now, lastSeen: now }))) })); console.log(`書いた: ${f}`); }
  const js = arg("json"); if (js) { writeFileSync(js, JSON.stringify({ file, by, tally: t, all, gaps })); console.log(`書いた: ${js}`); }
}
