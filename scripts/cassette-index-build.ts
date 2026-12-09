// scripts/cassette-index-build.ts — 近い録音の索引（llm-cassette の _index）を今までの録音から作る（2026-12-09 作業員L2・統括役の頼み）
//   先に _index を作る（その後に録った物は録るたびに足される）→ 今までの録音を全部読んで足す → 最後に _built.txt（これがあると EXAM_CASSETTE_NEAR_INDEX=on で引く）
//   重なりは読む時に外す。--rebuild で _index を消して作り直す。DB は読まない（手元の録音のファイルだけ）
// 実行: npx tsx scripts/cassette-index-build.ts [--dir=<録音の置き場>] [--rebuild]
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_CASSETTE_DIR, NEAR_INDEX_DIR, NEAR_INDEX_BUILT, appendNearIndex, type CassetteEntry } from "./lib/llm-cassette";

const dir = process.argv.find((a) => a.startsWith("--dir="))?.slice(6) || process.env.LLM_CASSETTE_DIR || DEFAULT_CASSETTE_DIR;
const idx = join(dir, NEAR_INDEX_DIR);
if (process.argv.includes("--rebuild") && existsSync(idx)) rmSync(idx, { recursive: true, force: true });
mkdirSync(idx, { recursive: true });
const t0 = Date.now();
let n = 0, bad = 0;
for (const sub of readdirSync(dir)) {
  if (sub === NEAR_INDEX_DIR) continue;
  let files: string[] = [];
  try { files = readdirSync(join(dir, sub)).filter((f) => f.endsWith(".json")); } catch { continue; }
  for (const f of files) {
    try { const e = JSON.parse(readFileSync(join(dir, sub, f), "utf8")) as CassetteEntry; appendNearIndex(dir, e); n++; } catch { bad++; }
  }
}
writeFileSync(join(idx, NEAR_INDEX_BUILT), JSON.stringify({ at: new Date().toISOString(), entries: n, unreadable: bad }));
console.log(`索引を作った: ${dir} の録音 ${n}個（読めない ${bad}）・${Math.round((Date.now() - t0) / 1000)}秒`);
