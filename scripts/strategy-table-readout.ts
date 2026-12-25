// scripts/strategy-table-readout.ts — 作戦の表の読み出し（台帳 #1681 段1・2026-12-25 作業員W1・読むだけ・DB も LLM も使わない・費用0）
//
// 材料: <exam-cache>/full-record/turns.jsonl（W2 #1682 の全部の記録の表・押した AIX の重複を落とした後）。本文・名前は無い（会話は頭8字）。出力にも会話の id は出さない。
// 出力: <exam-cache>/strategy-table/summary.json・leaves.json（葉ごと・W2 の名簿 #1676 の材料）・holes.json（表の穴）＋日付つきの写し
//   主の物差しは「次の駅に N 日以内に進んだか」（STRATEGY_MEASURE・統括役 12/25）・10件未満の葉には順位を付けない
// 実行: npx tsx scripts/strategy-table-readout.ts [--in=<turns.jsonl>] [--out=<dir>] [--days=7] [--min-rank=10] [--no-write]
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync, copyFileSync } from "node:fs";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { readoutOf, strategyMorningLine, signalSyncProblems, type FullTurn } from "./lib/strategy-readout";
import { STRATEGY_HOLE_JA, STRATEGY_LEAVES, STRATEGY_MEASURE, STRATEGY_SIGNALS, type StrategyHole } from "../app/lib/strategy-table";
import { SIGNALS } from "./lib/full-record-turns";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const has = (k: string) => argv.includes(`--${k}`);
const jstDay = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);
const pct = (x: number | null) => (x == null ? "—" : `${Math.round(x * 1000) / 10}%`);

function main() {
  const src = arg("in") || join(examCacheRoot(), "full-record", "turns.jsonl");
  if (!existsSync(src)) { console.error(`全部の記録の表が無い: ${src}（W2 の scripts/full-record-turns.ts を先に）`); process.exit(1); }
  const turns: FullTurn[] = readFileSync(src, "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l) as FullTurn);
  const days = Number(arg("days")) || STRATEGY_MEASURE.days;
  const minRankN = Number(arg("min-rank")) || STRATEGY_MEASURE.minRankN;
  const r = readoutOf(turns, { days, minRankN });
  const line = strategyMorningLine(r);
  const holesJa = Object.fromEntries(Object.entries(r.holes).sort((a, b) => b[1] - a[1]).map(([k, v]) => [`${k}（${STRATEGY_HOLE_JA[k as StrategyHole] ?? k}）`, v]));
  const used = r.leaves.filter((l) => l.n > 0).length;
  const signalSync = signalSyncProblems(SIGNALS, STRATEGY_SIGNALS);
  const summary = {
    generatedAt: new Date().toISOString(),
    source: { file: src.replace(/\\/g, "/").split("/").slice(-2).join("/"), mtime: statSync(src).mtime.toISOString(), turns: turns.length },
    measure: r.measure, turnsIn: r.turnsIn, sure: r.sure, coverage: r.coverage,
    holes: holesJa, pushByStation: r.pushByStation, stationMoves: r.stationMoves, byStation: r.byStation,
    note: "順位（leaves.json の rank）は駅をまたぐと駅の進みやすさが混ざる。葉の比べは byStation（同じ駅の中・10件未満は順位なし）で。葉に入る割合は表の当てはまり（表は同じ記録から作った＝標本の中）で、ブレインが同じ葉を選ぶかは段2〜3 の影の比べで数える",
    leaves: { total: STRATEGY_LEAVES.length, used, ranked: r.leaves.filter((l) => l.rank != null).length, unused: r.leaves.filter((l) => l.n === 0).map((l) => l.leaf) },
    morningLine: line,
    // 2026-12-25 W1（#1696）: 地図と違う一手の駅ごとの数・作戦の表に無い合図・合図の名の揃い
    mapDisagree: r.mapDisagree, unknownSignals: r.unknownSignals, signalSync,
  };
  if (!has("no-write")) {
    const dir = arg("out") || join(examCacheRoot(), "strategy-table");
    mkdirSync(dir, { recursive: true });
    const day = jstDay(Date.now()).replace(/-/g, "");
    const files: Array<[string, unknown]> = [["summary", summary], ["leaves", r.leaves], ["holes", { holes: holesJa, top: r.topHoles }]];
    for (const [name, body] of files) {
      const dated = join(dir, `${name}-${day}.json`);
      writeFileSync(dated, `${JSON.stringify(body, null, 1)}\n`);
      copyFileSync(dated, join(dir, `${name}.json`));
    }
    console.log(`書いた: ${dir}（summary・leaves・holes と日付つきの写し）`);
  }
  console.log(`\n■ ${line}`);
  console.log(`  地図と違う一手（駅ごと・対象の番で分かれ道なし・agree のある番 ${r.mapDisagree.withAgree}）: ${r.mapDisagree.rows.map((x) => `${x.name} ${x.bad}/${x.n}${x.arms ? "〔腕〕" : ""}`).join("・")}`);
  if (signalSync.length) console.log(`  ⚠ 合図の名が揃っていない（全部の記録の表→作戦の表）: ${signalSync.join("・")}`);
  console.log(`  対象の番 ${r.turnsIn}（確かな番 ${r.sure}）・葉に入った ${r.coverage.matched}（${pct(r.coverage.all)}）・確かな番で ${r.coverage.matchedSure}（${pct(r.coverage.sure)}）・使われた葉 ${used}/${STRATEGY_LEAVES.length}`);
  console.log(`  穴: ${Object.entries(holesJa).map(([k, v]) => `${k} ${v}`).join("・")}`);
  console.log(`  穴の多い型（駅|分かれ道|一手）:`);
  for (const h of r.topHoles.slice(0, 15)) console.log(`    ${h.n}\t${h.kind}\t${h.station ?? "-"}|${h.branch ?? "-"}|${h.act ?? "-"}`);
  console.log(`  葉（番の多い順・主の物差し＝${r.measure.days}日以内に次の駅へ・順位は ${r.measure.minRankN}件以上）:`);
  for (const l of r.leaves.filter((x) => x.n > 0)) console.log(`    ${l.leaf}\t${l.push}\tn=${l.n}（確か ${l.nSure}）\t進んだ ${l.advanced}/${l.advN}（${pct(l.advRate)}）\t順位 ${l.rank ?? "—"}`);
  console.log(`  駅ごとの 進める／待つ／穴: ${Object.entries(r.pushByStation).map(([s, v]) => `${s} ${v.進める}/${v.待つ}/${v.穴}`).join("・")}`);
  console.log(`  駅の中の比べ（${r.measure.days}日以内に次の駅へ・${r.measure.minRankN}件以上の葉だけ順位）:`);
  for (const [st, xs] of Object.entries(r.byStation).sort((a, b) => b[1].reduce((s, x) => s + x.n, 0) - a[1].reduce((s, x) => s + x.n, 0))) {
    console.log(`    ${st}: ${xs.filter((x) => x.n >= 3).map((x) => `${x.leaf}(${x.push}) ${x.advanced}/${x.advN}=${pct(x.advRate)}${x.rank ? `#${x.rank}` : ""}`).join("・")}`);
  }
}
main();
