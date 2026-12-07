// scripts/audit-aix-linkage.ts — AIX の連携の地図を試験の写しで数える（作業員A・2026-12-01・ファイルだけ読む・LLM なし・DB なし）
//   試験の問題（正解の最初の一手＝竹内さん本人）× 答案の最新の行（ブレインの道・統括の指示書・AIX の統括）で、AIX の番がどの段で食い違ったかを数える。
//   AIX の文の段は exam-aix-text の結果（試験の写しの番が別）を種類ごとに並べる。--gaps=<file> で gap-intake へ流す穴（層 aix_link）を書く
// 実行: npx tsx scripts/audit-aix-linkage.ts [--cwd=<exam-night>] [--days=30] [--json=<file>] [--gaps=<file>]
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { LAYER_GAP_FILES, toIntakeGaps } from "./lib/layer-gap-files";
import { examCacheRoot } from "./lib/llm-cassette";
import { buildAixLinkIntakeRows } from "../app/lib/aix-link-intake";
import { resolveReplyScene } from "../app/lib/reply-scene";
import { aixLinkOf, aixLinkTally, aixLinkGapsOf, aixFoundationGapsOf, type AixLinkTurn } from "./lib/aix-linkage";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;

if (require.main === module) {
  const cwd = arg("cwd", process.cwd());
  const days = Number(arg("days", "30")) || 30;
  const raw = JSON.parse(readFileSync(join(cwd, "scripts", "brain-exam", "problems.json"), "utf8"));
  const probs = (Array.isArray(raw) ? raw : raw.problems ?? Object.values(raw)) as Array<{ id: string; accept?: string[]; customer?: unknown }>;
  const acc = new Map(probs.map((p) => [p.id, (p.accept ?? [])[0] ?? ""]));
  // 答案の最新の行（問題ごと・days 日以内のファイル）
  const dir = join(cwd, "scripts", "brain-exam", "results");
  const since = Date.now() - days * 864e5;
  const latest = new Map<string, { at: string; code: string | null; form: string | null; focus: string | null; pick: string | null; ran: boolean }>();
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".jsonl"))) {
    const fp = join(dir, f); if (statSync(fp).mtimeMs < since) continue;
    for (const l of readFileSync(fp, "utf8").split("\n")) {
      if (!l) continue; let r: { id?: string; at?: string; path?: { code?: string } | null; brain?: Record<string, unknown> | null }; try { r = JSON.parse(l); } catch { continue; }
      if (!r.id || !r.brain || !acc.has(r.id)) continue;
      const prev = latest.get(r.id); if (prev && String(prev.at) >= String(r.at ?? "")) continue;
      const b = r.brain as { conductor_brief?: { next?: { form?: string | null } }; conductor_focus?: { focus?: string | null }; aix_desk?: { pick?: string | null; skip?: string } };
      latest.set(r.id, { at: String(r.at ?? ""), code: r.path?.code ?? null, form: b.conductor_brief?.next?.form ?? null, focus: b.conductor_focus?.focus ?? null, pick: b.aix_desk?.pick ?? null, ran: !!b.aix_desk && !b.aix_desk.skip });
    }
  }
  const turns: AixLinkTurn[] = [...latest].map(([id, v]) => ({ id, takeuchi: acc.get(id) ?? "", brainCode: v.code, briefForm: v.form, focus: v.focus, deskPick: v.pick, deskRan: v.ran }));
  const vs = turns.map(aixLinkOf);
  const t = aixLinkTally(vs);
  console.log(`AIX の連携の地図（試験の写し・答案 ${days}日・問題 ${turns.length}・竹内さんが AIX の番 ${t.aixTurns}・一致 ${t.agree}（${t.aixTurns ? Math.round((t.agree / t.aixTurns) * 100) : 0}%））`);
  for (const [s, n] of Object.entries(t.byStage).sort((a, b) => b[1] - a[1])) console.log(`- ${s}: ${n}${t.examples[s]?.length ? `（例 ${t.examples[s].join(",")}）` : ""}`);
  if (Object.keys(t.byPair).length) console.log(`- 隣り合う AIX の境目に当たる外れ: ${Object.entries(t.byPair).map(([k, n]) => `${k} ${n}`).join("・")}`);
  // AIX の文の段（exam-aix-text の結果・最新の1本）
  const ad = join(cwd, "..", "..", "exam-cache", "aix-text-exam", "results");
  const alt = join(cwd, "..", "..", "..", ".claude", "exam-cache", "aix-text-exam", "results");
  const adir = existsSync(ad) ? ad : alt;
  if (existsSync(adir)) {
    // 14日以内で一番大きい結果（行の多い回）を読む（小さい確かめの回を拾わない）
    const fs = readdirSync(adir).filter((x) => x.endsWith(".json")).map((x) => { const st = statSync(join(adir, x)); return { x, m: st.mtimeMs, z: st.size }; }).filter((a) => a.m >= Date.now() - 14 * 864e5).sort((a, b) => b.z - a.z);
    if (fs[0]) {
      try {
        const j = JSON.parse(readFileSync(join(adir, fs[0].x), "utf8")) as { rows?: Array<{ button?: string; kind?: string; score?: { pass?: boolean } | null }> };
        const by: Record<string, { n: number; fail: number }> = {};
        for (const r of j.rows ?? []) { const k = `${r.button ?? "?"}・${r.kind ?? "?"}`; const e = (by[k] ??= { n: 0, fail: 0 }); e.n++; if (r.score && !r.score.pass) e.fail++; }
        console.log(`- AIX の文の段（exam-aix-text ${fs[0].x}）: ${Object.entries(by).map(([k, v]) => `${k} 外れ ${v.fail}/${v.n}`).join("・")}`);
      } catch { console.log("- AIX の文の段: 結果の形が読めない"); }
    }
  } else console.log("- AIX の文の段: exam-aix-text の結果が無い");
  const fg = aixFoundationGapsOf(turns);
  if (fg.length) { console.log("\n新しい土台の案:"); for (const x of fg) console.log(`- ${x}`); }
  const now = new Date().toISOString();
  const js = arg("json"); if (js) { writeFileSync(js, JSON.stringify({ builtAt: now, tally: t, foundation: fg, verdicts: vs })); console.log(`書いた: ${js}`); }
  // 2026-12-02 作業員A（AIX の連携の地図の⑤-1・AIX_LINK_TO_INTAKE）: --intake-draft=<md> で入口の統括の表の案（場面ごと・5番以上・竹内さんが AIX の番が半分以上）。人が app/lib/aix-link-intake.ts に写す
  const idr = arg("intake-draft");
  if (idr) {
    const txt = (x: unknown): string => (typeof x === "string" ? x : Array.isArray(x) ? x.map((m) => (m && typeof m === "object" ? String((m as { text?: unknown }).text ?? "") : String(m ?? ""))).join("\n") : x && typeof x === "object" ? String((x as { text?: unknown }).text ?? "") : "");
    const pm = new Map(probs.map((p) => [p.id, p]));
    const rows = buildAixLinkIntakeRows(turns.map((tu, i) => ({ scene: resolveReplyScene({ customerText: txt(pm.get(tu.id)?.customer) }).scene, takeuchi: tu.takeuchi, stage: vs[i].stage })), { source: `試験の写し（答案 ${days}日・${now.slice(0, 10)}）` });
    writeFileSync(idr, ["# AIX_LINK_INTAKE_TABLE の案（作業員A の晩の仕事・入れるのは統括役の決めの後・推して足さない）", "", "```ts", ...rows.map((r) => `  ${JSON.stringify(r)},`), "```", ""].join("\n"));
    console.log(`書いた: ${idr}（${rows.length}行）`);
  }
  const gf = arg("gaps"); if (gf) { writeFileSync(gf, JSON.stringify(aixLinkGapsOf(t, now))); console.log(`書いた: ${gf}`); }
  // 2026-12-01 作業員A: --write で exam-cache の直下に { gaps }（gap-intake が読む口・scripts/lib/layer-gap-files）
  if (process.argv.includes("--write")) { const f = join(examCacheRoot(), LAYER_GAP_FILES.aixLink); writeFileSync(f, JSON.stringify({ builtAt: now, gaps: toIntakeGaps(aixLinkGapsOf(t, now)) })); console.log(`書いた: ${f}`); }
}
