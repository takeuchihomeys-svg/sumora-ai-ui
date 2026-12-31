// scripts/exam-problem-strategy.ts — 今ある試験の問題に作戦の欄（作戦の表の葉・駅・めがけた所・次の1〜2手・結末）を費用0で付ける（LLM なし・DB なし・本番に書かない）
//
// 2026-12-25 作業員W2（台帳 #1708 段2 ①②・作戦の表 #1681 と組）: 材料は全部の記録の表（<exam-cache>/full-record/turns.jsonl・#1682）だけ。
//   付け方と欄の意味は scripts/lib/exam-strategy-fields.ts（試験 scripts/lib/__tests__/exam-strategy-fields.test.ts）。
//   書く物: --apply の時だけ spec.json の欄（problems.json は書かない＝問題の中身の hash を変えない）。前に付けた欄は、表に番が見つからなくなっても消さない。
//   数え（葉ごとの竹内さん本人の問題の数・20問に足りない葉＝測れない・欄の無い訳）は <exam-cache>/problem-strategy-plan.json（朝の1行 morning）。
//   正解が従業員の番の問題（writer:"employee"）は数えない（竹内さんの作戦の欄は付かない）。
//
// 使い方（npx tsx の後ろ・env は要らない）:
//   下見: scripts/exam-problem-strategy.ts [--in=<turns.jsonl>] [--tol=5] [--verbose]
//   書く: … --apply
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { leafCoverageOf, loadStrategyIndex, strategyFieldsOf, LEAF_MIN_PROBLEMS, STRATEGY_FIELD_KEYS, STRATEGY_MATCH_TOL_MIN, STRATEGY_TURNS_FILE, type ExamStrategyFields } from "./lib/exam-strategy-fields";
import { STRATEGY_LEAVES } from "../app/lib/strategy-table";

const args = process.argv.slice(2);
const arg = (k: string, d = "") => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => args.includes(`--${k}`);
const SPEC_FILE = "scripts/brain-exam/spec.json";
export const STRATEGY_PLAN_FILE = () => join(examCacheRoot(), "problem-strategy-plan.json");

type SpecRow = Record<string, unknown> & { id: string; conv?: string; at?: string; writer?: string };
/** 欄の無い訳を短い札に（数えるため） */
export function whyKey(why: string): string {
  if (why.startsWith("会話が全部の記録の表に無い")) return "会話が表に無い";
  if (why.startsWith("この時刻の後に竹内さんの番が無い")) return "後に竹内さんの番が無い";
  if (why.startsWith("時刻の合う竹内さんの番が無い")) return "時刻の合う番が無い";
  return "その他";
}

function main() {
  const file = arg("in") || STRATEGY_TURNS_FILE(examCacheRoot());
  const loaded = loadStrategyIndex(file);
  if (!loaded.idx) { console.error(loaded.why); process.exit(1); }
  const tol = Number(arg("tol")) || STRATEGY_MATCH_TOL_MIN;
  const spec = JSON.parse(readFileSync(SPEC_FILE, "utf8")) as SpecRow[];
  const fieldsOf = new Map<string, ExamStrategyFields>();
  const why: Record<string, string[]> = {};
  let employee = 0, changed = 0, kept = 0;
  for (const s of spec) {
    if (s.writer === "employee") { employee++; continue; }
    const f = strategyFieldsOf(s, loaded.idx, tol);
    if ("why" in f) {
      (why[whyKey(f.why)] ??= []).push(s.id);
      if (STRATEGY_FIELD_KEYS.some((k) => s[k] !== undefined)) kept++;
      continue;
    }
    fieldsOf.set(s.id, f);
    if (STRATEGY_FIELD_KEYS.some((k) => JSON.stringify(s[k] ?? null) !== JSON.stringify((f as Record<string, unknown>)[k] ?? null))) changed++;
  }
  const own = spec.length - employee;
  const fields = [...fieldsOf.values()];
  const inLeaf = fields.filter((f) => f.strategy.leaf);
  const push = { 進める: inLeaf.filter((f) => f.strategy.push === "進める").length, 待つ: inLeaf.filter((f) => f.strategy.push === "待つ").length };
  const holes: Record<string, number> = {};
  for (const f of fields) if (!f.strategy.leaf) holes[f.strategy.hole ?? "?"] = (holes[f.strategy.hole ?? "?"] ?? 0) + 1;
  const cov = leafCoverageOf(fields, STRATEGY_LEAVES.map((l) => l.id));
  const whyN = Object.fromEntries(Object.entries(why).map(([k, v]) => [k, v.length]));
  const morning = `- 試験の作戦の欄（#1708・全部の記録の表 ${loaded.idx.record}）: 竹内さん本人の問題 ${fields.length}/${own} に欄（葉に入った ${inLeaf.length}＝進める ${push.進める}・待つ ${push.待つ}／葉の外 ${fields.length - inLeaf.length}）・欄なし ${own - fields.length}（${Object.entries(whyN).map(([k, v]) => `${k} ${v}`).join("・") || "なし"}）・葉で${LEAF_MIN_PROBLEMS}問以上 ${cov.measurable.length}/${STRATEGY_LEAVES.length}（足りない葉は「測れない」）`;
  console.log(`■ ${morning.slice(2)}`);
  console.log(`  書き手が従業員の問題 ${employee}（数えない）・欄が変わる問題 ${changed}・表に番が見つからないが前の欄を残す問題 ${kept}`);
  console.log(`  葉の外の訳: ${Object.entries(holes).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join("・") || "なし"}`);
  console.log(`  葉ごとの問題（多い順・${LEAF_MIN_PROBLEMS}問に足りない葉は＊）: ${Object.entries(cov.byLeaf).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}${v < LEAF_MIN_PROBLEMS ? "＊" : ""}`).join("・")}`);
  if (flag("verbose")) for (const [k, ids] of Object.entries(why)) console.log(`  欄なし（${k}）: ${ids.join(",")}`);
  const plan = { at: new Date().toISOString(), record: loaded.idx.record, tolMin: tol, problems: spec.length, employee, own, withFields: fields.length, inLeaf: inLeaf.length, push, holes, none: whyN, leaves: cov.byLeaf, short: cov.short, minPerLeaf: LEAF_MIN_PROBLEMS, morning };
  if (!flag("no-write")) { writeFileSync(STRATEGY_PLAN_FILE(), `${JSON.stringify(plan, null, 1)}\n`); console.log(`  数え: ${STRATEGY_PLAN_FILE()}`); }
  if (!flag("apply")) { console.log("\n（--apply で spec.json に欄を書く。今は書かない）"); return; }
  if (!changed) { console.log("書く物なし（欄は今のまま）"); return; }
  const out = spec.map((s) => { const f = fieldsOf.get(s.id); return f ? { ...s, ...f } : s; });
  writeFileSync(SPEC_FILE, JSON.stringify(out, null, 1));
  console.log(`書いた: spec.json の作戦の欄 ${changed}問（problems.json は書かない＝問題の中身の hash は変えない）`);
}
if (process.argv[1] && /exam-problem-strategy\.ts$/.test(process.argv[1].replace(/\\/g, "/"))) main();
