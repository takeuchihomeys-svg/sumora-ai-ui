// scripts/audit-exam-scene-coverage.ts — 試験の問題を地図の場面で数え、本番の竹内さん本人の番の多さと比べて「問題が足りない場面」を上から並べる（2026-11-29 作業員A・読むだけ・LLM なし・DB は --write の時の書くだけ）
//   入力: scripts/brain-exam/spec.json（全部の問題の会話と番の時刻・手元の problems.json は作業ツリーごとの写しで一部だけ＝使わない・--problems で替える）と照らしの json（--from・audit-route-progress-takeuchi --json）。純関数 scripts/lib/exam-scene-coverage.ts
//   出力: 場面ごとに 本番の竹内さん本人の番・問題の数・不足（本番の割合−問題の割合）。--sub で細かい状態（sub1）まで分ける。照らしの外の問題の数も出す
//   --write: quality_daily の exam:scene_problems:<場面>（scope takeuchi・value＝問題の数・n＝本番の竹内さん本人の番・detail に不足と問題 id の頭）
//   実行: npx tsx --env-file=.env.local scripts/audit-exam-scene-coverage.ts --from=<照らしの json> [--since=2026-09-01] [--problems=<spec.json>] [--sub] [--top=15] [--write]
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { sceneCoverage, type CovProblem, type CovRoute } from "./lib/exam-scene-coverage";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const pc = (x: number) => Math.round(x * 1000) / 10;

(async () => {
  const from = arg("from"); if (!from) throw new Error("--from=<照らしの json> が要る");
  const problems = (JSON.parse(readFileSync(arg("problems", "scripts/brain-exam/spec.json"), "utf8")) as CovProblem[]).filter((p) => p.conv && p.at);
  // 2026-11-29 統括役の頼み（竹内さん「竹内さんご本人の番は過去の LINE みたらよい」）: 窓を広げる時は照らしの json を広い --days で作り、ここで --since=YYYY-MM-DD から数える（本番の番も問題の当たりも同じ窓）
  const since = arg("since") ? Date.parse(arg("since")) : NaN;
  const route = (JSON.parse(readFileSync(from, "utf8")) as CovRoute[]).filter((r) => !Number.isFinite(since) || Date.parse(r.at) >= since);
  const sub = process.argv.includes("--sub"), top = Number(arg("top", "15"));
  const r = sceneCoverage(problems, route, { sub });
  console.log(`### 試験の問題の場面（${sub ? "細かい状態まで" : "駅・分かれ道"}）: 問題 ${problems.length}（照らしに当たった ${r.probMatched}・照らしの外 ${r.outside.length}）・本番の竹内さん本人の番 ${r.prodTotal}（照らし ${route.length}番）`);
  console.log("場面 | 本番の竹内さん本人の番（割合） | 問題（割合） | 不足");
  for (const s of r.scenes.slice(0, top)) console.log(`- ${s.scene} | ${s.prod}（${pc(s.prodShare)}%） | ${s.problems}（${pc(s.probShare)}%） | ${pc(s.deficit)}pt${s.problems === 0 && s.prod > 0 ? "・問題0" : ""}`);
  if (process.argv.includes("--write")) {
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
    const day = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
    const qd = r.scenes.filter((s) => s.prod > 0 || s.problems > 0).map((s) => ({
      day, metric: `exam:scene_problems:${s.scene}`, scope: "takeuchi", value: s.problems, n: s.prod,
      detail: { deficit_pt: pc(s.deficit), prod_share: pc(s.prodShare), prob_share: pc(s.probShare), ids: s.ids.slice(0, 12), sub, outside: r.outside.length },
      source: "scripts/audit-exam-scene-coverage.ts（作業員A・試験の問題の場面）",
    }));
    if (qd.length) { const { error } = await sb.from("quality_daily").upsert(qd, { onConflict: "day,metric,scope" }); console.log(error ? `quality_daily: ${error.message}` : `書いた: quality_daily ${qd.length}行（${day}）`); }
  }
  process.exitCode = 0; // process.exit は使わない（Windows の 0xC0000409 の落ち・13330ed0b と同じ）
})().catch((e) => { console.error(e); process.exitCode = 1; });
