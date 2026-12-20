// scripts/exam-pick-for-switch.ts — スイッチ1つの「効く問題」と「守り」を覚えから自動で出す（台帳 #683・LLM なし・DB なし・費用0・係の既定は変えない）
// 2026-12-16 作業員W1: 計算は scripts/lib/exam-pick-switch.ts。辞書（<exam-cache>/exam-dictionary.json・build-exam-dictionary が作る）・off の基準の置き場・spec の札だけを読む。
// 実行: npx tsx scripts/exam-pick-for-switch.ts --switch=NAME[,NAME2] [--eff=3] [--guard=2] [--hand-eff=q1,q2 --hand-guard=q3]（手で選んだ並びとの比べ）[--json]
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { loadOffPass } from "./lib/exam-worth";
import { readGateExcluded } from "./lib/exam-application-gate";
import { pickForSwitch, pickConductorArgs, compareWithHand, PICK_SOURCE_JA, type PickRow } from "./lib/exam-pick-switch";
import type { ExamDictionary } from "./lib/exam-dictionary";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const list = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);
const dictFile = join(examCacheRoot(), "exam-dictionary.json");
const dict = existsSync(dictFile) ? (JSON.parse(readFileSync(dictFile, "utf8")) as ExamDictionary) : null;
const spec = JSON.parse(readFileSync("scripts/brain-exam/spec.json", "utf8")) as Array<{ id: string; tags?: string[] }>;
const off = loadOffPass(join(examCacheRoot(), "brain-exam-baseline"));
let excluded = new Map<string, string>(); try { excluded = readGateExcluded(); } catch { /* 無ければ空 */ }
const fmt = (r: PickRow) => `${r.id}（${PICK_SOURCE_JA[r.source]}・${r.why}）`;
const out: unknown[] = [];
for (const sw of list(arg("switch"))) {
  const r = pickForSwitch({ sw, dict, spec, off, excluded, maxEff: Number(arg("eff", "3")) || 3, maxGuard: Number(arg("guard", "2")) || 2 });
  out.push(r);
  if (process.argv.includes("--json")) continue;
  console.log(`\n## ${sw}（辞書 ${dict ? dict.builtAt.slice(0, 16) : "なし"}）`);
  console.log(`効く問題: ${r.eff.map(fmt).join("／") || "なし"}`);
  console.log(`守り: ${r.guard.map(fmt).join("／") || "なし"}`);
  if (r.skip.length) console.log(`外した: ${r.skip.map(fmt).join("／")}`);
  for (const n of r.note) console.log(`⚠ ${n}`);
  const a = pickConductorArgs(r); if (a) console.log(`係に積む雛形: ${a}`);
  const he = list(arg("hand-eff")), hg = list(arg("hand-guard"));
  if (he.length || hg.length) {
    console.log("| 問題 | 自動 | 手 | off |");
    for (const c of compareWithHand(r, { eff: he, guard: hg })) { const o = off.get(c.id); console.log(`| ${c.id} | ${c.auto} | ${c.hand} | ${o ? `${o.pass}/${o.n}` : "-"} |`); }
  }
}
if (process.argv.includes("--json")) console.log(JSON.stringify(out, null, 1));
