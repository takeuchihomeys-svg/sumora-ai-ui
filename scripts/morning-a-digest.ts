// scripts/morning-a-digest.ts — 今夜 A が流した読みの結果を朝に1枚へまとめる（ファイルだけ読む・DB を読まない・LLM なし・作業員A・2026-11-30・統括役の頼み）
//   読む: --dir=<置き場> の中の *.json（各台本の --json の出力）と questions-*.md（各台本の --questions の出力）
//   出す: ①7割で決まった組（境目の表・細分化の案の候補）②竹内さんの決めが要る物（質問は1つの所に集める）③数が足りない物 ＋ 数だけの台本（night-checks・a744 等）の要点
// 実行: npx tsx scripts/morning-a-digest.ts --dir=<置き場> [--out=<md>]
import { readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette"; // 2026-12-02 作業員A: 晩の aix-linkage.json の置き場

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
type Group = { value: string; n: number; top: string; share: number };
type PlanLike = { decidedGroups?: Group[]; needsOwner?: boolean; needsData?: boolean; question?: string | null; axis?: { axis: string; base: number; split: number } | null };
export type DigestItem = { file: string; name: string; kind: "decided" | "owner" | "data"; line: string };

/** json の中の「plan を持つ物」を名前つきで拾う（純関数・どの台本の形でも同じ読み） */
export function plansOf(file: string, j: unknown): Array<{ name: string; plan: PlanLike }> {
  const out: Array<{ name: string; plan: PlanLike }> = [];
  // 台本ごとの読み替え: 決めに行く時（goGroups＝決めに行った側の組だけ）・逆算の計画（weak＝外れの組だけ・質問は出さない＝物差し）・質問を出さなかった物（asked=false）
  const view = (o: Record<string, unknown>, plan: PlanLike): PlanLike => {
    const groups = (o.goGroups ?? o.weak) as Group[] | undefined;
    const noAsk = o.asked === false || o.weak !== undefined;
    return { ...plan, decidedGroups: groups ?? plan.decidedGroups, needsOwner: noAsk ? false : plan.needsOwner };
  };
  const walk = (x: unknown) => {
    if (!x || typeof x !== "object") return;
    if (Array.isArray(x)) { for (const y of x) walk(y); return; }
    const o = x as Record<string, unknown>;
    if (o.plan && typeof o.plan === "object") {
      const name = String(o.branch ?? o.station ?? o.pair ?? o.node ?? o.name ?? (o.gap as { station?: string } | undefined)?.station ?? "?");
      out.push({ name: o.name && o.branch ? `${o.name}（分:${o.branch}）` : name, plan: view(o, o.plan as PlanLike) });
      return;
    }
    for (const v of Object.values(o)) walk(v);
  };
  walk(j);
  return out.map((p) => ({ ...p, name: `${file.replace(/\.json$/, "")}｜${p.name}` }));
}
const pct = (x: number) => `${Math.round(x * 100)}%`;
/** 1つの案を3つのどれかに分ける（純関数） */
export function classifyPlan(file: string, name: string, p: PlanLike): DigestItem | null {
  if (p.decidedGroups?.length) return { file, name, kind: "decided", line: `${name}: ${p.decidedGroups.map((g) => `${g.value}→${g.top}（${pct(g.share)}・${g.n}番）`).join("／")}${p.axis ? `（軸 ${p.axis.axis}・${pct(p.axis.base)}→${pct(p.axis.split)}）` : ""}` };
  if (p.needsOwner) return { file, name, kind: "owner", line: `${name}: ${p.question ?? "（質問の下書きは questions のファイル）"}` };
  if (p.needsData) return { file, name, kind: "data", line: `${name}: 番が少ない（数を集める）` };
  return null;
}
/** 質問の下書き（questions-*.md）を1つに集める: 見出し（## ）ごとに重ねない */
/**
 * 2026-12-02 作業員A（AIX の連携の地図の⑤「統括につなぐ」の5・竹内さん 11/25「AIX の中身と使う時を正確に・統括と連携」）: 晩の audit-aix-linkage --write が書く
 *   exam-cache/aix-linkage.json の { builtAt, gaps }（段ごとの外れ）を朝の1枚の行に。一致・AIX の番でない段は穴に出ない。多い順・一番多い段に見る所を添える（純関数）
 */
export function aixLinkSection(j: unknown): string[] {
  const d = (j ?? {}) as { builtAt?: string; gaps?: Array<{ what?: string; count?: number; examIds?: string[] }> };
  const gs = (d.gaps ?? []).filter((g) => typeof g.count === "number" && g.count > 0).sort((a, b) => (b.count ?? 0) - (a.count ?? 0));
  if (!gs.length) return ["- なし（晩の aix-linkage.json が無いか、外れの段が無い）"];
  const total = gs.reduce((n, g) => n + (g.count ?? 0), 0);
  const stageOf = (w?: string) => String(w ?? "").replace(/^AIX の連携: /, "");
  const top = stageOf(gs[0].what);
  const look = /統括は AIX と読んだ/.test(top) ? "統括→ブレインの受け渡し（重点の1行・CONDUCTOR_FOCUS_TO_BRAIN_WIDE）" : /統括も返信と読んだ/.test(top) ? "統括の重点の選び・AIX の使い方の表（#688）" : /返信の番を AIX/.test(top) ? "AIX と返信の境目（aix-boundary）・P0 ca55d42b" : /2択/.test(top) ? "境目の表（AIX_BOUNDARY_PREVAIX）" : /動いていない|AIX の統括/.test(top) ? "AIX の統括の相談の入口（AIX_DESK_REVIEW_REPLY）" : /指示書/.test(top) ? "指示書が作られる条件" : "段の中身を読む";
  return [
    `- 外れ ${total}番（${d.builtAt ? d.builtAt.slice(0, 16).replace("T", " ") + " の晩" : "日時不明"}）・一番多い段は「${top}」${gs[0].count}番 → 見る所: ${look}`,
    ...gs.map((g) => `- ${stageOf(g.what)}: ${g.count}${g.examIds?.length ? `（例 ${g.examIds.slice(0, 3).join("・")}）` : ""}`),
  ];
}
export function collectQuestions(texts: ReadonlyArray<{ file: string; text: string }>): string[] {
  const seen = new Set<string>(); const out: string[] = [];
  for (const { file, text } of texts) {
    for (const block of text.split(/\n(?=## )/).filter((b) => b.startsWith("## "))) {
      const head = block.split("\n")[0].trim(); if (seen.has(head)) continue; seen.add(head);
      out.push(`#${block.trim()}\n（出所: ${file}）`); // 見出しを1段下げる（### ）
    }
  }
  return out;
}

if (require.main === module) {
  const dir = arg("dir"); if (!dir || !existsSync(dir)) { console.log("--dir（今夜の置き場）が無い"); process.exit(0); }
  const files = readdirSync(dir);
  const items: DigestItem[] = []; const counts: string[] = [];
  for (const f of files.filter((x) => x.endsWith(".json"))) {
    let j: unknown; try { j = JSON.parse(readFileSync(join(dir, f), "utf8")); } catch { continue; }
    const k = (j as { kind?: string }).kind;
    if (k === "a744") { const d = (j as { decided?: string[]; n?: number }); counts.push(`- #744 持ち込みの割れ（${d.n ?? 0}番）: ${d.decided?.length ? d.decided.join("／") : "7割の組なし"}`); for (const c of d.decided ?? []) items.push({ file: f, name: "#744", kind: "decided", line: `#744｜${c}` }); continue; }
    if (k?.startsWith("night-")) { const d = j as { total?: number; tally?: Record<string, number> }; counts.push(`- ${k}（${d.total ?? 0}番）: ${Object.entries(d.tally ?? {}).sort((a, b) => b[1] - a[1]).map(([a, n]) => `${a} ${n}（${d.total ? Math.round((n / d.total) * 100) : 0}%）`).join("・")}`); continue; }
    for (const p of plansOf(f, j)) { const c = classifyPlan(f, p.name, p.plan); if (c) items.push(c); }
  }
  const qs = collectQuestions(files.filter((x) => /^questions-.*\.md$/.test(x)).map((x) => ({ file: x, text: readFileSync(join(dir, x), "utf8") })));
  const sec = (t: string, xs: DigestItem[]) => [`## ${t}（${xs.length}）`, ...(xs.length ? xs.map((x) => `- ${x.line}`) : ["- なし"])];
  const md = [
    `# 作業員A の晩の読みの朝の1枚（${new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 16).replace("T", " ")} JST・置き場 ${dir}）`,
    "", ...sec("① 7割で決まった組（境目の表・細分化の案の候補・入れるのは試験で悪化0を見てから）", items.filter((x) => x.kind === "decided")),
    "", ...sec("② 竹内さんの決めが要る物（推して決まりにしない）", items.filter((x) => x.kind === "owner")),
    "", ...sec("③ 数が足りない物（窓を広げるか数を集める）", items.filter((x) => x.kind === "data")),
    "", "## 数だけの台本の要点", ...(counts.length ? counts : ["- なし"]),
    // 2026-12-02 作業員A（AIX の連携の地図の⑤-5）: 晩の aix-linkage.json（exam-cache の直下）
    "", "## AIX の段ごとの外れ（ブレイン→統括の指示書→AIX の統括→竹内さんの一手・答案）", ...aixLinkSection((() => { try { return JSON.parse(readFileSync(join(examCacheRoot(), "aix-linkage.json"), "utf8")); } catch { return null; } })()),
    "", `## 竹内さんへの質問（1つの所に集めた・${qs.length}）`, ...(qs.length ? qs : ["- なし"]),
  ].join("\n");
  const out = arg("out"); if (out) { writeFileSync(out, md + "\n"); console.log(`書いた: ${out}`); } else console.log(md);
}
