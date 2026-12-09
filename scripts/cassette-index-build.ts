// scripts/cassette-index-build.ts — 近い録音の索引（llm-cassette の _index）を今までの録音から作る・足す（2026-12-09 作業員L2・統括役の頼み）
//   1. 先に _index を作る（その後に録った物は録るたびに足される）
//   2. 今ある索引の行の重なりを外して書き直す（2026-12-09: 足し直しを回すたびに行が倍になっていた）
//   3. 今までの録音を全部読み、索引に無い鍵だけ足す → 最後に _built.txt（これがあると EXAM_CASSETTE_NEAR_INDEX=on で引く）
//   --rebuild で _index を消して作り直す。DB は読まない（手元の録音のファイルだけ）
// 実行: npx tsx scripts/cassette-index-build.ts [--dir=<録音の置き場>] [--rebuild]
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_CASSETTE_DIR, NEAR_INDEX_DIR, NEAR_INDEX_BUILT, appendNearIndex, type CassetteEntry } from "./lib/llm-cassette";
import { dedupeIndexText } from "./lib/cassette-index";

const dir = process.argv.find((a) => a.startsWith("--dir=") )?.slice(6) || process.env.LLM_CASSETTE_DIR || DEFAULT_CASSETTE_DIR;
const idx = join(dir, NEAR_INDEX_DIR);
if (process.argv.includes("--rebuild") && existsSync(idx)) rmSync(idx, { recursive: true, force: true });
mkdirSync(idx, { recursive: true });
const t0 = Date.now();
// 2. 重なりを外す・今ある鍵
const have = new Set<string>();
let before = 0, after = 0;
for (const f of readdirSync(idx).filter((x) => x.endsWith(".jsonl"))) {
  const p = join(idx, f);
  const r = dedupeIndexText(readFileSync(p, "utf8"));
  before += r.before; after += r.keys.length;
  for (const k of r.keys) have.add(k);
  if (r.before !== r.keys.length) { writeFileSync(`${p}.tmp`, r.text); renameSync(`${p}.tmp`, p); }
}
// 3. 無い鍵だけ足す
let n = 0, added = 0, bad = 0;
for (const sub of readdirSync(dir)) {
  if (sub === NEAR_INDEX_DIR) continue;
  let files: string[] = [];
  try { files = readdirSync(join(dir, sub)).filter((f) => f.endsWith(".json")); } catch { continue; }
  for (const f of files) {
    n++;
    if (have.has(f.slice(0, -5))) continue;
    try { const e = JSON.parse(readFileSync(join(dir, sub, f), "utf8")) as CassetteEntry; appendNearIndex(dir, e); have.add(e.key); added++; } catch { bad++; }
  }
}
writeFileSync(join(idx, NEAR_INDEX_BUILT), JSON.stringify({ at: new Date().toISOString(), entries: have.size, added, unreadable: bad }));
console.log(`索引: 録音 ${n}個・重なりを外した ${before}→${after}行・新しく足した ${added}（読めない ${bad}）・${Math.round((Date.now() - t0) / 1000)}秒`);
