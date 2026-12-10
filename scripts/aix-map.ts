// scripts/aix-map.ts — AIX の地図を表に書き出す（読みだけ・DB/LLM なし・2026-12-10 作業員D）
//   正本は app/lib/aix-map.ts（＋aix-pickers・aix-catalog・action-ledger）。表は exam-cache/aix-map.md（L2・C が読む）
//   使い方: npx tsx scripts/aix-map.ts [--out=<md>]
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { aixMapRows, aixMapGaps } from "../app/lib/aix-map";
import { examCacheRoot } from "./lib/llm-cassette";

const out = process.argv.find((a) => a.startsWith("--out="))?.slice(6) ?? join(examCacheRoot(), "aix-map.md");
const rows = aixMapRows();
const g = aixMapGaps(rows);
const esc = (s: string) => s.replace(/\|/g, "／").replace(/\n/g, " ");
const lines: string[] = [
  `# AIX の地図（${new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 16)} JST・正本 app/lib/aix-map.ts・${rows.length}行）`, "",
  "ブレインの知り方: catalog＝catalogBlockForBrain に値まで出る（場面と切替で絞る）／button＝ボタンだけ／no＝知らない", "",
  "| ボタン | ピッカーの段 | 値 | 生成される物（文の型） | 残る物（記録・台帳） | ブレインの材料への届き方 | おすすめ・初期値の決め方 | どこで | ブレインの知り方 |",
  "|---|---|---|---|---|---|---|---|---|",
];
let prev = "";
for (const r of rows) {
  const head = r.aixType !== prev; prev = r.aixType;
  lines.push(`| ${head ? `${esc(r.button)}（${r.aixType}）` : ""} | ${esc(r.tier)} | ${esc(r.options.slice(0, 12).join("/"))} | ${head ? esc(r.generates) : "〃"} | ${head ? esc([r.ledger ? `台帳 ${r.ledger}` : "台帳なし", ...r.records].join("・")) : "〃"} | ${head ? esc(r.material) : "〃"} | ${r.recommend.source}: ${esc(r.recommend.reads)}${r.recommend.note ? `（${esc(r.recommend.note)}）` : ""} | ${esc(r.recommend.where)} | ${r.brainKnows} |`);
}
lines.push("", `## 抜け（2）`, "",
  `### ブレインが知らない選び肢（${g.brainUnknown.length}）`, g.brainUnknown.join("・"), "",
  `### おすすめが決め打ち（regex・メニューからは regex）（${g.regexRecommend.length}）`, g.regexRecommend.join("・"), "",
  `### 生成の中身（選んだ値）がブレインの材料に無い（${g.notInMaterial.length}）`, g.notInMaterial.join("・"), "");
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, lines.join("\n"));
console.log(`書いた: ${out}（${rows.length}行・知らない ${g.brainUnknown.length}・決め打ち ${g.regexRecommend.length}・材料に無い ${g.notInMaterial.length}）`);
