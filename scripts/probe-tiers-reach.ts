// scripts/probe-tiers-reach.ts — 拡張向けの search-params に条件の段（condition_tiers）が乗るかを、本番を直接叩いて数える（読むだけ・DB に触らない）
//
// 2026-12-03 作業員D（統括役の頼み）: ROLLOUT_STALE_OK の on の前と後を同じ物差しで比べる。
//   12/03 17時台の前の数: 70秒おきに6回で null 4/6（1分の控えが切れた後の読み直しが 300ms を越えて段の表が空に戻った）。
//   使い方: npx tsx scripts/probe-tiers-reach.ts --customer=<property_customers.id> [--n=6] [--gap=70] [--base=https://sumora-ai-ui.vercel.app]
//   ・お客様の名前・条件の中身は出さない（段が乗ったか・段の数・かかった時間だけ）
//   ・間を 70秒（1分の控えより長い）空けるのが物差し。間を変えたら前と比べない
export {}; // モジュールにする（他の台本の main・sleep と名前が重ならないように）
const arg = (k: string, d = "") => (process.argv.find((a) => a.startsWith(`--${k}=`)) ?? `=${d}`).split("=").slice(1).join("=");
const customer = arg("customer");
const N = Math.max(1, Math.min(20, Number(arg("n", "6")) || 6));
const GAP = Math.max(5, Math.min(600, Number(arg("gap", "70")) || 70));
const BASE = arg("base", "https://sumora-ai-ui.vercel.app").replace(/\/+$/, "");
if (!/^[0-9a-f-]{36}$/i.test(customer)) { console.error("--customer=<property_customers.id（36字）> が要る"); process.exit(1); }

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function main() {
  console.log(`=== search-params の段の届き（${N}回・${GAP}秒おき・${new Date().toISOString()}）===`);
  let nul = 0, err = 0;
  for (let i = 1; i <= N; i++) {
    const t0 = Date.now();
    let mark = "";
    try {
      const res = await fetch(`${BASE}/api/property-brain/search-params?customerId=${encodeURIComponent(customer)}`, { cache: "no-store" });
      const j = (await res.json()) as { condition_tiers?: { tiers?: unknown[] } | null };
      if (!res.ok) { err++; mark = `ERR ${res.status}`; }
      else if (j.condition_tiers) mark = `段あり（${(j.condition_tiers.tiers ?? []).length}段）`;
      else { nul++; mark = "null（段が抜けた）"; }
    } catch (e) { err++; mark = `ERR ${e instanceof Error ? e.message : String(e)}`; }
    console.log(`  ${String(i).padStart(2)} ${new Date().toISOString().slice(11, 19)}Z ${mark}  ${Date.now() - t0}ms`);
    if (i < N) await sleep(GAP * 1000);
  }
  console.log(`\n結果: null ${nul}/${N}${err ? `・失敗 ${err}` : ""}（12/03 17時台の on の前: null 4/6）`);
}
main().catch((e) => { console.error(e); process.exit(1); });
