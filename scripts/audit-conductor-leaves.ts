// scripts/audit-conductor-leaves.ts — 統括の層の外れを葉（重点の選び・5つの判断・確認の順・材料の優先）に分けて数える（作業員A・2026-12-01・統括役の頼み）
//   ファイルだけ読む（DB なし・LLM なし）。元: 試験の答案（--days・既定 14）と正解。
//   統括の層の決め方は L の exam-miss-layer（todo-old-1124 の 8d6e3c027）と同じ: 道が外れ・材料の不足なし・統括の重点が指す道＝ブレインの外れた道で正解と違う。
//   葉: 重点の選び（重点 × 番の型で細かく）／確認の順（番の型が答えを先にする型なのに AIX が正解 等）／材料の優先（MATERIAL_PRIORITY の並べ替えが動いた番）。
//   --aix=<audit-aix-linkage の json> で「AIX の番を返信に・統括も返信と読んだ」番も同じ葉で数える
// 実行: npx tsx scripts/audit-conductor-leaves.ts [--cwd=<exam-night>] [--days=14] [--aix=<json>] [--json=<file>]
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";
import { conductorLeafOf } from "./lib/gap-layer-subdivide";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
type RC = "reply" | "aix" | "promise";
const routeClassOf = (c: string | null | undefined): RC | null => { const s = String(c ?? "").trim(); return !s ? null : s.startsWith("返信") ? "reply" : s.startsWith("AIX") ? "aix" : s.startsWith("2段") ? "promise" : null; };
// L の FOCUS_ROUTE と同じ
const FOCUS_ROUTE: Record<string, RC | null> = { answer: "reply", relation: "reply", ease: "reply", promise_make: "promise", promise_keep: "aix", propose: "aix", close: null };
/** 番の型（check_order の type）が先にする道（答えを先＝返信・確認を先＝約束）。決めない型は null */
export function orderRouteOf(type: string | null | undefined): RC | null {
  const t = String(type ?? "");
  if (/^T2_question_fact|^T8_cost/.test(t)) return "reply";
  if (/^T4_property_shared|^T10_result_ready/.test(t)) return "promise";
  return null;
}
type Row = { id: string; at?: string; error?: unknown; score?: { pass?: boolean | null; path?: boolean | null } | null; path?: { code?: string | null; ok?: boolean | null } | null; brain?: Record<string, unknown> | null };

/** 1行の統括の葉（統括の層でなければ null）。重点の選びは「重点:◯◯×型:◯◯」まで細かく */
export function conductorLeafOfRow(r: Row, accept: readonly string[], force = false): { leaf: string; detail: string } | null {
  const b = (r.brain ?? {}) as { material_missing?: unknown[]; conductor_focus?: { focus?: string | null }; check_order?: { type?: string | null }; check_order_type?: string | null; material_marks?: Record<string, number> };
  const focus = b.conductor_focus?.focus ?? null;
  const got = routeClassOf(r.path?.code), want = new Set(accept.map(routeClassOf).filter((x): x is RC => !!x));
  const led = focus ? FOCUS_ROUTE[focus] ?? null : null;
  const isConductor = force || (!!led && !!got && led === got && !want.has(led) && !(Array.isArray(b.material_missing) && b.material_missing.length));
  if (!isConductor) return null;
  const type = b.check_order?.type ?? b.check_order_type ?? null;
  const ord = orderRouteOf(type);
  const leaf = conductorLeafOf({
    focusOk: led ? want.has(led) : null,
    decisions: {},
    checkOrderOk: ord ? want.has(ord) : null,
    priorityOk: b.material_marks?.material_priority_moved ? false : null,
  });
  return { leaf: leaf?.where ?? "分からない", detail: `重点:${focus ?? "-"}×型:${type ?? "-"}` };
}

if (require.main === module) {
  const cwd = arg("cwd", process.cwd()); const days = Number(arg("days", "14")) || 14;
  const raw = JSON.parse(readFileSync(join(cwd, "scripts", "brain-exam", "problems.json"), "utf8"));
  const probs = (Array.isArray(raw) ? raw : raw.problems ?? Object.values(raw)) as Array<{ id: string; accept?: string[] }>;
  const acc = new Map(probs.map((p) => [p.id, p.accept ?? []]));
  const dir = join(cwd, "scripts", "brain-exam", "results");
  const leaves: Record<string, number> = {}, details: Record<string, number> = {}; let rows = 0, conductor = 0;
  const latest = new Map<string, Row>();
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".jsonl"))) {
    const fp = join(dir, f); if (statSync(fp).mtimeMs < Date.now() - days * 864e5) continue;
    for (const l of readFileSync(fp, "utf8").split("\n")) {
      if (!l) continue; let r: Row; try { r = JSON.parse(l); } catch { continue; }
      if (!r.brain || !acc.has(r.id)) continue; rows++;
      const p = latest.get(r.id); if (!p || String(p.at ?? "") < String(r.at ?? "")) latest.set(r.id, r);
      if (r.error || !r.score || r.score.pass !== false || r.score.path === true || r.path?.ok === true) continue;
      const v = conductorLeafOfRow(r, acc.get(r.id) ?? []);
      if (!v) continue; conductor++;
      leaves[v.leaf] = (leaves[v.leaf] ?? 0) + 1; details[v.detail] = (details[v.detail] ?? 0) + 1;
    }
  }
  console.log(`統括の層の外れ（答案 ${days}日・${rows}回）: ${conductor}回`);
  console.log(`- 葉: ${Object.entries(leaves).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join("・")}`);
  console.log(`- 重点×番の型（上位）: ${Object.entries(details).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, n]) => `${k} ${n}`).join("／")}`);
  // AIX の番を返信に・統括も返信と読んだ番
  const ax = arg("aix"); const aixLeaves: Record<string, number> = {}; const aixDetails: Record<string, number> = {};
  if (ax && existsSync(ax)) {
    const vs = (JSON.parse(readFileSync(ax, "utf8")).verdicts ?? []) as Array<{ id: string; stage: string }>;
    for (const v of vs.filter((x) => x.stage.includes("統括も返信と読んだ"))) {
      const r = latest.get(v.id); if (!r) continue;
      const lf = conductorLeafOfRow(r, acc.get(v.id) ?? [], true);
      if (!lf) continue; aixLeaves[lf.leaf] = (aixLeaves[lf.leaf] ?? 0) + 1; aixDetails[lf.detail] = (aixDetails[lf.detail] ?? 0) + 1;
    }
    console.log(`AIX の番を返信に・統括も返信と読んだ番: 葉 ${Object.entries(aixLeaves).map(([k, n]) => `${k} ${n}`).join("・")}／${Object.entries(aixDetails).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join("／")}`);
  }
  const js = arg("json"); if (js) { writeFileSync(js, JSON.stringify({ days, rows, conductor, leaves, details, aixLeaves, aixDetails })); console.log(`書いた: ${js}`); }
}
