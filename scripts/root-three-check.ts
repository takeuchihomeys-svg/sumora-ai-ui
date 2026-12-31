// scripts/root-three-check.ts — 根本の3つの点検を外れの型ごとに（台帳 #1654・記録だけ・LLM 0・既定は DB を読まない）
//
// 2026-12-25 作業員W1: 夜の台本の出力2つ（本文なし）を読み、外れの多い型ごとに ①決めたのに届いていない ②材料が届いていない ③古い決まりが上書き を証拠付きで出す。
//   決め方は scripts/lib/root-three.ts（純関数）。台帳 B・P・X・F・D の行は scripts/lib/brain-override-ledger.ts（スイッチの名前と向き＝①の結び目）。
//   --chain=<jsonl>  scripts/reply-miss-chain.ts --json の出力（番ごと: id・at・first・broken・why の札・doubt）
//   --decisions=<json> scripts/check-decisions-reflected.ts --json の出力（builtOff＝作ったが止めたまま・switches つき）。無ければ①は数えない（そう出す）
//   --json=<出力>  型ごとの行（本文なし）／--top=10 --min=3 ／--ledger: ① と ③ の型（5番以上）を台帳に（addFoundGaps・題の頭で重ねない・統括役の了承の後だけ）
// 実行: npx tsx --env-file=.env.local scripts/root-three-check.ts --chain=<jsonl> [--decisions=<json>] [--json=<out>] [--ledger]
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { OVERRIDE_LEDGER } from "./lib/brain-override-ledger";
import { rootThreeOf, checkRootThree, rootThreeLines, rootThreeGapsOf, type ChainRow, type BuiltOffDecision } from "./lib/root-three";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => argv.includes(`--${k}`);

/** 鎖の出力（1行1番）。壊れた行は数えて飛ばす */
export function readChainRows(text: string): { rows: ChainRow[]; bad: number } {
  const rows: ChainRow[] = [];
  let bad = 0;
  for (const l of text.split(/\r?\n/)) {
    if (!l.trim()) continue;
    try {
      const j = JSON.parse(l) as Partial<ChainRow>;
      if (typeof j.id !== "number" || typeof j.first !== "string" || !Array.isArray(j.why)) { bad++; continue; }
      rows.push({ id: j.id, at: String(j.at ?? ""), first: j.first, broken: Array.isArray(j.broken) ? j.broken.map(String) : [], why: j.why.map(String), doubt: !!j.doubt });
    } catch { bad++; }
  }
  return { rows, bad };
}
/** 決めたのに入っていないの出力から、止めたままの決め（スイッチの名前つき）だけ */
export function readBuiltOff(text: string): BuiltOffDecision[] {
  const j = JSON.parse(text) as { builtOff?: Array<{ key?: unknown; p?: unknown; switches?: unknown; ledger?: unknown }> };
  return (j.builtOff ?? []).filter((d) => typeof d.key === "string" && Array.isArray(d.switches))
    .map((d) => ({ key: String(d.key), p: typeof d.p === "number" ? d.p : null, switches: (d.switches as unknown[]).map(String), ledger: Array.isArray(d.ledger) ? (d.ledger as unknown[]).map(Number) : [] }));
}

async function main() {
  const chainFile = arg("chain");
  if (!chainFile || !existsSync(chainFile)) { console.error(`止めた: --chain の出力が無い（${chainFile || "未指定"}）`); process.exit(2); }
  const { rows, bad } = readChainRows(readFileSync(chainFile, "utf8"));
  const decFile = arg("decisions");
  const builtOff = decFile && existsSync(decFile) ? readBuiltOff(readFileSync(decFile, "utf8")) : null;
  const outs = rootThreeOf(rows, OVERRIDE_LEDGER, builtOff ?? [], { top: Number(arg("top", "10")), minN: Number(arg("min", "3")) });
  const errs = checkRootThree(rows, outs);
  console.log(`鎖の番 ${rows.length}（読めない行 ${bad}）・止めたままの決め ${builtOff ? builtOff.length : "読んでいない（①は数えない）"}`);
  for (const l of rootThreeLines(outs, { rows: rows.length, doubt: rows.filter((r) => r.doubt).length })) console.log(l);
  const gaps = rootThreeGapsOf(outs);
  console.log(`台帳の案（① と ③・5番以上）${gaps.length}: ${gaps.map((g) => g.title).join("／") || "なし"}`);
  if (arg("json")) writeFileSync(arg("json"), JSON.stringify({ at: new Date().toISOString(), rows: rows.length, bad, builtOff: builtOff?.length ?? null, outs, gaps }, null, 1));
  if (errs.length) { for (const e of errs) console.error(`自己点検: ${e}`); process.exit(1); }
  if (flag("ledger") && gaps.length) {
    const { createClient } = await import("@supabase/supabase-js");
    const { addFoundGaps } = await import("./lib/found-gap-ledger");
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
    const added = await addFoundGaps(sb, gaps, "作業員W1");
    console.log(`台帳に足した ${added.length}: ${added.map((n) => `#${n}`).join("・") || "なし（同じ題の頭の行を更新）"}`);
  }
}
if (process.argv[1] && /root-three-check\.ts$/.test(process.argv[1].replace(/\\/g, "/"))) void main();
