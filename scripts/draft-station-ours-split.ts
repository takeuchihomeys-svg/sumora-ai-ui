// scripts/draft-station-ours-split.ts — 駅（hearing・viewing_arrange・estimate）× こちらの前の通の種類（v4）で、竹内さん本人の一手が 7割以上で決まる組を
//   STATION_OURS_SPLIT_LINE（既定 off）の表の案に、届かない組を竹内さんの決めの質問の下書きにする（作業員A・2026-12-01・統括役の頼み・D の audit-fix-pattern-spread の続き）
//   ファイルだけ読む（DB なし・LLM なし）。元: --exam（試験の写し・正解の最初の一手）か --from=<audit-route-progress-takeuchi の json>[,…]（今夜の本番の照らし）
// 実行: npx tsx scripts/draft-station-ours-split.ts (--exam [--cwd=<exam-night>] | --from=<json>[,<json>]) [--stations=hearing,viewing_arrange,estimate] [--min=5] [--out=<md>] [--json=<file>]
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { gapKeyOf, type Gap } from "./lib/gap-types";
import { subdivideGap, type GapTurn } from "./lib/gap-subdivide";
import { gapTurnOfRow, type RpRow } from "./audit-branch-wide";
import { latestRoutes } from "./audit-exam-route-misread";
import { gapTurnOfProblem } from "./gap-subdivide-stations";
import { stationOursDraftMd, type StationOursGroup } from "../app/lib/route-station-ours-split";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;

if (require.main === module) {
  const stations = arg("stations", "hearing,viewing_arrange,estimate").split(",").filter(Boolean);
  const minN = Number(arg("min", "5")) || 5;
  const by = new Map<string, GapTurn[]>(); let src = "";
  const add = (node: string | null, branch: string | null, t: GapTurn) => { if (!node || branch || !stations.includes(node)) return; by.set(node, [...(by.get(node) ?? []), t]); };
  if (process.argv.includes("--exam")) {
    const cwd = arg("cwd", process.cwd());
    const raw = JSON.parse(readFileSync(join(cwd, "scripts", "brain-exam", "problems.json"), "utf8"));
    const probs = (Array.isArray(raw) ? raw : raw.problems ?? Object.values(raw)) as Array<Parameters<typeof gapTurnOfProblem>[0] & { id: string }>;
    const routes = latestRoutes(join(cwd, "scripts", "brain-exam", "results"), Date.now() - 30 * 864e5);
    for (const p of probs) { const r = routes.get(p.id); const t = gapTurnOfProblem(p); if (r && t) add(r.node, r.branch, t); }
    src = "試験の写し（正解の最初の一手・ブレインの読んだ駅）";
  } else {
    const seen = new Set<string>();
    for (const f of arg("from").split(",").filter(Boolean)) {
      if (!existsSync(f)) { console.log(`無い: ${f}`); continue; }
      for (const r of JSON.parse(readFileSync(f, "utf8")) as RpRow[]) { const k = `${r.conv}|${r.at}`; if (seen.has(k)) continue; seen.add(k); add(r.node, r.branch, gapTurnOfRow(r)); }
    }
    src = "本番の照らし（6/1 以降・竹内さん本人の番）";
  }
  const groups: StationOursGroup[] = [];
  for (const st of stations) {
    const ts = by.get(st) ?? [];
    const g0 = { source: "found_gap" as const, foundation: "route.now", scene: null, station: st, cause: "misread" as const, what: `駅×前の通の種類 ${st}`, count: ts.length, convs: [], examIds: [], firstSeen: "", lastSeen: "" };
    const plan = subdivideGap({ ...g0, key: gapKeyOf(g0) } as Gap, ts, { axes: ["ours"], minN });
    const ax = plan.axis?.axis === "ours" ? plan.axis : null;
    for (const gr of ax?.groups ?? []) {
      const decided = gr.n >= minN && gr.share >= 0.7;
      const named = new Set((ax?.groups ?? []).map((x) => x.value).filter((v) => v !== "その他"));
      const acts = ts.filter((t) => (gr.value === "その他" ? !named.has(String(t.axes.ours ?? "その他")) : t.axes.ours === gr.value)).map((t) => t.act);
      const c = new Map<string, number>(); for (const a of acts) c.set(a, (c.get(a) ?? 0) + 1);
      groups.push({ station: st, ours: gr.value, n: gr.n, top: gr.top, share: gr.share, decided, split: [...c].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join("・"), source: src });
    }
    console.log(`■ ${st}（${ts.length}番）: 前の通で分けない時 ${ax ? Math.round(ax.base * 100) : "-"}% → 分けて ${ax ? Math.round(ax.split * 100) : "-"}%`);
  }
  const md = stationOursDraftMd(groups, { builtAt: new Date().toISOString(), src });
  console.log(md);
  const out = arg("out"); if (out) { writeFileSync(out, md); console.log(`書いた: ${out}`); }
  const js = arg("json"); if (js) { writeFileSync(js, JSON.stringify({ src, groups })); console.log(`書いた: ${js}`); }
}
