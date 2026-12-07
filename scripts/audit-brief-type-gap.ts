// scripts/audit-brief-type-gap.ts — 統括の指示書で型（check-order の型）が決まらない番の手がかりを数える（作業員D・2026-12-01・統括役の頼み・読むだけ・LLM/DB なし）
//   元: aix-no-brief の見立て（12/01）で、指示書の次の一手が「未」になる元は全部「型 未」だった（11/18 以降の答案で 155 行）。
//   ここは試験の答案（brain.check_order の cues・scene）と問題の正解（竹内さんの最初の一手）を並べ、手がかりの組ごとに 数・場面・竹内さんの一手の割れ を出す。
//   7割以上が同じ一手で n が min 以上の組＝型の表（app/lib/check-order の CHECK_ORDER_TYPES・作業員A の受け持ち）に行を足す候補。
//   topic:viewing だけの組は BRIEF_FILL_FROM_TYPE（既定 off）で T7 に埋まる（印を付けて出す）。
//   実行: npx tsx scripts/audit-brief-type-gap.ts [--cwd=<exam-night>] [--since=2026-11-18] [--min=5] [--json=<file>]
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { briefTypeFallbackOf } from "../app/lib/conductor-brief";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;

export type TypeGapRow = { id: string; cues: string[]; scene: string | null; takeuchi: string; brain: string | null };
export type CueGroup = { cues: string; n: number; probs: number; scenes: string; top: string; share: number; brainAgree: number; fallback: string | null; examples: string[] };
/** 手がかりの組ごと（純関数） */
export function cueGroupsOf(rows: readonly TypeGapRow[]): CueGroup[] {
  const by = new Map<string, TypeGapRow[]>();
  for (const r of rows) { const k = [...r.cues].sort().join("+") || "（手がかりなし）"; by.set(k, [...(by.get(k) ?? []), r]); }
  const fam = (s: string) => (/^AIX:property_(send|recommendation)/.test(s) ? "AIX:物件" : s.split("（")[0]);
  return [...by].map(([cues, rs]) => {
    const cnt = new Map<string, number>(); for (const r of rs) cnt.set(fam(r.takeuchi), (cnt.get(fam(r.takeuchi)) ?? 0) + 1);
    const [top, tn] = [...cnt].sort((a, b) => b[1] - a[1])[0] ?? ["-", 0];
    const sc = new Map<string, number>(); for (const r of rs) sc.set(r.scene ?? "-", (sc.get(r.scene ?? "-") ?? 0) + 1);
    return { cues, n: rs.length, probs: new Set(rs.map((r) => r.id)).size, scenes: [...sc].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join("・"), top, share: Math.round((tn / rs.length) * 100) / 100,
      brainAgree: rs.filter((r) => r.brain && fam(r.brain) === fam(r.takeuchi)).length, fallback: briefTypeFallbackOf(cues === "（手がかりなし）" ? [] : cues.split("+")), examples: [...new Set(rs.map((r) => r.id))].slice(0, 6) };
  }).sort((a, b) => b.n - a.n);
}

if (require.main === module) {
  const cwd = arg("cwd", process.cwd()), since = arg("since", "2026-11-18"), min = Number(arg("min", "5")) || 5;
  const raw = JSON.parse(readFileSync(join(cwd, "scripts", "brain-exam", "problems.json"), "utf8"));
  const probs = (Array.isArray(raw) ? raw : raw.problems ?? Object.values(raw)) as Array<{ id: string; accept?: string[] }>;
  const acc = new Map(probs.map((p) => [p.id, (p.accept ?? [])[0] ?? ""]));
  const dir = join(cwd, "scripts", "brain-exam", "results");
  const rows: TypeGapRow[] = []; let all = 0;
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".jsonl"))) {
    for (const l of readFileSync(join(dir, f), "utf8").split("\n")) {
      if (!l) continue; let r: { id?: string; at?: string; path?: { code?: string } | null; brain?: Record<string, unknown> | null }; try { r = JSON.parse(l); } catch { continue; }
      const b = r.brain as { conductor_brief?: { type?: unknown }; check_order?: { cues?: string[]; scene?: string | null } } | null | undefined;
      if (!b?.conductor_brief || String(r.at ?? "") < since || !r.id || !acc.has(r.id)) continue;
      all++;
      if (b.conductor_brief.type !== "未") continue;
      rows.push({ id: r.id, cues: b.check_order?.cues ?? [], scene: b.check_order?.scene ?? null, takeuchi: acc.get(r.id) ?? "", brain: r.path?.code ?? null });
    }
  }
  const gs = cueGroupsOf(rows);
  console.log(`型が決まらない番（${since} 以降の答案 ${all} 行のうち ${rows.length} 行・問題 ${new Set(rows.map((r) => r.id)).size}）`);
  for (const g of gs) console.log(`- [${g.cues}] ${g.n}行・問題 ${g.probs}（${g.scenes}）: 竹内さんの一手 ${g.top} ${Math.round(g.share * 100)}%・ブレインが合った ${g.brainAgree}${g.fallback ? `・BRIEF_FILL_FROM_TYPE で ${g.fallback} に埋まる` : ""}${g.probs >= min && g.share >= 0.7 ? "  ★型の行の候補" : ""}｜例 ${g.examples.join(",")}`);
  const json = arg("json"); if (json) { writeFileSync(json, JSON.stringify({ builtAt: new Date().toISOString(), since, all, rows: rows.length, groups: gs }, null, 1)); console.log(`書いた: ${json}`); }
}
