// scripts/audit-closing-by-scene.ts — 土台「決めに行く」の物差しを場面（申込までの地図の駅・分かれ道）で分けて数える（台帳 #766・2026-11-29 作業員A・読むだけ・LLM なし・DB は --write の時の書くだけ）
//   入力: --closing=<scripts/audit-closing-takeuchi.ts --json の出力> と --from=<audit-route-progress-takeuchi.ts --json の照らし>（純関数 scripts/lib/closing-by-scene.ts）
//   場面ごとに: 決めに行った／行くべきだった番の数・竹内さんが決めに行った・ブレインが決めに行った・両方（当たり）・見逃し（竹内さんだけ）・早すぎ（ブレインだけ）・竹内さんが決めに行った番の14日で申込まで
//   --write: quality_daily の route:closing:scene:<場面>（scope takeuchi・value＝竹内さんが決めに行った番のうちブレインも決めに行った割合・detail に内訳）
//   実行: npx tsx --env-file=.env.local scripts/audit-closing-by-scene.ts --closing=<json> --from=<照らしの json> [--min=2] [--write]
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { closingByScene, type ClosingIn, type RouteIn } from "./lib/closing-by-scene";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);

(async () => {
  const cf = arg("closing"), rf = arg("from");
  if (!cf || !rf) throw new Error("--closing=<audit-closing-takeuchi の json> と --from=<照らしの json> が要る");
  const min = Number(arg("min", "2"));
  const closing = JSON.parse(readFileSync(cf, "utf8")) as ClosingIn[];
  const route = JSON.parse(readFileSync(rf, "utf8")) as RouteIn[];
  const out = closingByScene(closing, route);
  const all = out.reduce((a, s) => a + s.n, 0);
  console.log(`### 決めに行くを場面で分けて（決めに行った／行くべきだった番 ${all}・照らし ${route.length}番・n≥${min} の場面）`);
  for (const s of out.filter((x) => x.n >= min)) {
    console.log(`- ${s.scene}: ${s.n}番・竹内さん ${s.takeuchiClose}・ブレイン ${s.brainClose}・両方 ${s.both}・見逃し ${s.missed}・早すぎ ${s.early}・ブレインも決めに行った ${pct(s.both, s.takeuchiClose) ?? "-"}%・竹内さんの後14日で申込 ${s.applied14}/${s.applied14N}`);
  }
  const small = out.filter((x) => x.n < min);
  if (small.length) console.log(`  （n<${min} の場面 ${small.length}: ${small.map((s) => `${s.scene} ${s.n}`).join("・")}）`);
  if (process.argv.includes("--write")) {
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
    const day = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
    const qd = out.filter((x) => x.n >= min).map((s) => ({
      day, metric: `route:closing:scene:${s.scene}`, scope: "takeuchi", value: pct(s.both, s.takeuchiClose), n: s.n,
      detail: { takeuchi_close: s.takeuchiClose, brain_close: s.brainClose, both: s.both, missed: s.missed, early: s.early, applied14: s.applied14, applied14_n: s.applied14N },
      source: "scripts/audit-closing-by-scene.ts（作業員A・#766）",
    }));
    if (qd.length) { const { error } = await sb.from("quality_daily").upsert(qd, { onConflict: "day,metric,scope" }); console.log(error ? `quality_daily: ${error.message}` : `書いた: quality_daily ${qd.length}行（${day}）`); }
    else console.log("書く行なし");
  }
  process.exitCode = 0; // process.exit は使わない（Windows の 0xC0000409 の落ち・13330ed0b と同じ）
})().catch((e) => { console.error(e); process.exitCode = 1; });
