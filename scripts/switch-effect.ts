// scripts/switch-effect.ts — 全部 on の組からスイッチごとの効き（#1704）の晩の控えを作る・足し上げを見る（費用0・LLM なし・DB なし）
//
// 2026-12-25 作業員W2（台帳 #1704）。決まりは scripts/lib/switch-effect.ts・読み書きは scripts/lib/switch-effect-files.ts。
//   ふだんは本物の外れの表の比べ（realmiss-table-run の全部 on の組の終わり・--compare）と朝の audit-night-results が控えを作る＝手で回さなくてよい。
// 実行（表の結果のある作業ツリーで）:
//   npx tsx scripts/switch-effect.ts --build-all [--results=<dir>]   控えの無い全部 on の組から作る
//   npx tsx scripts/switch-effect.ts --build=<全部 on の label>       1つ作り直す（上書き）
//   npx tsx scripts/switch-effect.ts --show [--nights=14]             足し上げと判定（揺れる問題・参考の問題はここでは除かない＝朝の audit-night-results が除く）
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { buildMissingNights, buildNightFromResults, nightEffectLine, readNightEffects, writeNightEffect } from "./lib/switch-effect-files";
import { aggregateSwitchEffect, switchEffectLine } from "./lib/switch-effect";

const args = process.argv.slice(2);
const arg = (k: string, d = "") => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => args.includes(`--${k}`);
const results = arg("results", join("scripts", "brain-exam", "results"));

function main() {
  const cache = examCacheRoot();
  if (arg("build")) {
    for (const lb of arg("build").split(",").map((x) => x.trim()).filter(Boolean)) {
      const r = buildNightFromResults(results, lb);
      if ("skip" in r) { console.log(`${lb}: 作れない（${r.skip}）`); continue; }
      console.log(`${nightEffectLine(r.ne)} → ${writeNightEffect(cache, r.ne)}`);
    }
  }
  if (flag("build-all")) {
    const b = buildMissingNights(results, cache);
    console.log(`控えの無い全部 on の組から作った ${b.built.length}（${b.built.join(",") || "なし"}）・作れない ${b.skipped.length}${b.skipped.length ? `（${b.skipped.slice(0, 6).map((s) => `${s.label} ${s.why}`).join("・")}）` : ""}`);
  }
  if (flag("show")) {
    const nights = readNightEffects(cache, Date.now(), Number(arg("nights", "14")) || 14);
    const agg = aggregateSwitchEffect(nights);
    console.log(switchEffectLine(agg));
    console.log("（揺れる問題・参考の問題はここでは除いていない＝朝の audit-night-results が揺れの元と #1640 の参考で除く）");
    for (const n of agg.nights) console.log(`  ${n.night.slice(5)}: ${n.main} × ${n.on}・比べた ${n.compared}・候補 ${n.onN}（印なし ${n.unmarked}）・印の立たない動き 良 ${n.unexplained.better.join(",") || "0"}／悪 ${n.unexplained.worse.join(",") || "0"}`);
    for (const s of agg.skipped) console.log(`  寄せない: ${s.on}（${s.night.slice(5)}）${s.why}`);
    for (const r of agg.rows.filter((x) => x.touched > 0 || x.verdict === "寄せられない")) console.log(`  ${r.verdict}｜${r.sw}｜${r.why}`);
    const nr = agg.rows.filter((x) => x.verdict === "届いていない").map((x) => x.sw);
    console.log(`  届いていない ${nr.length}本: ${nr.slice(0, 20).join(",")}${nr.length > 20 ? " ほか" : ""}`);
    const um = agg.rows.filter((x) => x.verdict === "測れない"); // 2027-01-02 W1（#2267 決め2）: 効きなしに数えない別の欄
    console.log(`  測れない ${um.length}本（効きなしに数えない）: ${um.slice(0, 12).map((x) => x.sw).join(",")}${um.length > 12 ? " ほか" : ""}`);
    console.log(`  印なし ${agg.counts["印なし"]}本（一番新しい晩の候補）`);
  }
  if (!arg("build") && !flag("build-all") && !flag("show")) console.log("使い方: --build-all ／ --build=<label> ／ --show（頭の説明）");
  process.exitCode = 0;
}
main();
