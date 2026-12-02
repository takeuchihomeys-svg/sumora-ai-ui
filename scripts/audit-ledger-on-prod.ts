// scripts/audit-ledger-on-prod.ts — 台帳で on の行を本番の実際と照らす（作業員L・2026-11-30・読むだけ・LLM なし・DB なし）
//   材料はスイッチの一生の表（<exam-cache>/switch-life.json・晩の switch-life --write が作る）。書く物: <exam-cache>/ledger-on-prod.json（朝の1枚の1行・gap-intake が読む穴）
//   実行: npx tsx scripts/audit-ledger-on-prod.ts [--life=<switch-life.json>] [--write]
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { ledgerOnProdMismatches, ledgerOnProdGaps, ledgerOnProdMorningLine, type LifeLedgerRow } from "./lib/ledger-on-prod";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const life = JSON.parse(readFileSync(arg("life", join(examCacheRoot(), "switch-life.json")), "utf8")) as { at?: string; rows?: LifeLedgerRow[] };
const m = ledgerOnProdMismatches(life.rows ?? []);
const day = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
const line = ledgerOnProdMorningLine(m);
console.log(line);
for (const x of m.off) console.log(`  本番 off: #${x.id} ${x.sw}（${x.owner}・台帳 ${x.ledgerStage}・${x.by}）`);
for (const x of m.unknown.slice(0, 10)) console.log(`  読めない: #${x.id} ${x.sw}（${x.owner}）`);
if (process.argv.includes("--write")) writeFileSync(join(examCacheRoot(), "ledger-on-prod.json"), JSON.stringify({ at: new Date().toISOString(), lifeAt: life.at ?? null, ...m, gaps: ledgerOnProdGaps(m, day), morning: line }, null, 1));
