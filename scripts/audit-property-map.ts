// scripts/audit-property-map.ts — 物件の地図を試験の写しで数える（読むだけ・LLM なし・DB なし）
//
// 2026-12-01 作業員C（統括役の頼み・竹内さん「細分化して細かくつくってちゃんと連携できていくように」）:
//   試験の写し（problems.json）の会話ごとに物件の地図（scripts/lib/property-map.ts）を作り、葉の段・同じ物件の出し直し・見送った物件の出し直しを数える。
//   物件の取り違えは、手元の答案（scripts/brain-exam/results/*.jsonl）のブレインの current_property と正解（spec.property）を照らし、正解の物件の葉の段ごとに数える。
//   --write: <exam-cache>/property-map.json に数と穴（gap-intake が読む gaps・source=property_map）を書く
//   使い方: npx tsx scripts/audit-property-map.ts [--problems=<problems.json>] [--results=<dir>] [--write]
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { resolvePropertyThreads, type PtMsg, type PtAix, type PtEstimate } from "../app/lib/property-thread";
import { similarity } from "../app/lib/property-name-match";
import { judgeCurrentProperty } from "./lib/brain-exam-score";
import { propertyMapOf, mixupStageOf, PROPERTY_STAGE_JA, type PropertyStage, type PropertyLeaf } from "./lib/property-map";
import { examCacheRoot } from "./lib/llm-cassette";
import { gapKeyOf, type Gap } from "./lib/gap-types";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
type Ctx = { s: string; t: string | null; aix?: boolean; ago: number; lm?: string; q?: string };
type LRow = { ago: number; row: Record<string, unknown> };
type Prob = { id: string; conv: string; at: string; context: Ctx[]; ledger?: Record<string, LRow[]> | null };
const probs = JSON.parse(readFileSync(arg("problems", "scripts/brain-exam/problems.json"), "utf8")) as Prob[];
const spec = new Map((JSON.parse(readFileSync("scripts/brain-exam/spec.json", "utf8")) as Array<{ id: string; property?: string }>).map((s) => [s.id, s]));

function leavesOf(p: Prob): PropertyLeaf[] {
  const atMs = Date.parse(p.at);
  const messages: PtMsg[] = p.context.map((m) => ({ sender: m.s === "customer" ? "customer" : "staff", text: m.t ?? "", created_at: new Date(atMs - m.ago * 60_000).toISOString(), line_message_id: m.lm ?? null, quoted_message_id: m.q ?? null, is_aix_generated: !!m.aix }));
  const aix: PtAix[] = (p.ledger?.aix_usage_logs ?? []).map((r) => r.row as PtAix).filter((r) => Date.parse(String(r.created_at)) <= atMs);
  const estimates: PtEstimate[] = (p.ledger?.estimate_records ?? []).map((r) => r.row as PtEstimate).filter((r) => Date.parse(String(r.created_at)) <= atMs);
  return propertyMapOf(resolvePropertyThreads({ messages, imageLabels: new Map(), aix, estimates })).leaves;
}

// ① 会話ごと（一番新しい問題の時点の地図）
const lastByConv = new Map<string, Prob>();
for (const p of probs) { const c = lastByConv.get(p.conv); if (!c || c.at < p.at) lastByConv.set(p.conv, p); }
const byStage: Record<string, number> = {};
const byOrigin: Record<string, number> = {};
let leavesN = 0, resent = 0, resentAfterPass = 0;
const resentConvs: string[] = [], passConvs: string[] = [];
const resentByStage: Record<string, number> = {};
for (const p of lastByConv.values()) {
  const ls = leavesOf(p);
  for (const l of ls) {
    leavesN++; byStage[l.stage] = (byStage[l.stage] ?? 0) + 1; byOrigin[l.origin ?? "?"] = (byOrigin[l.origin ?? "?"] ?? 0) + 1;
    if (l.resent) { resent++; resentByStage[l.stage] = (resentByStage[l.stage] ?? 0) + 1; resentConvs.push(p.conv.slice(0, 8)); }
    if (l.resentAfterPass) { resentAfterPass++; passConvs.push(p.conv.slice(0, 8)); }
  }
}
// ② 取り違え（答案の current_property と spec.property）
const resDir = arg("results", "scripts/brain-exam/results");
const mix: Record<string, { n: number; miss: number; ids: Set<string> }> = {};
const lastAnswer = new Map<string, string | null>();
if (existsSync(resDir)) for (const f of readdirSync(resDir).filter((x) => x.endsWith(".jsonl"))) {
  for (const line of readFileSync(join(resDir, f), "utf8").split("\n")) {
    if (!line.includes("current_property")) continue;
    try { const o = JSON.parse(line) as { id: string; at?: string; brain?: { current_property?: string | null } }; if (spec.get(o.id)?.property && o.brain && "current_property" in o.brain) lastAnswer.set(`${o.id}|${f}|${o.at ?? ""}`, o.brain.current_property ?? null); } catch { /* 途中の行 */ }
  }
}
const same = (a: string, b: string) => judgeCurrentProperty(a, b, similarity) === true;
const probById = new Map(probs.map((p) => [p.id, p]));
const leafCache = new Map<string, PropertyLeaf[]>();
for (const [k, have] of lastAnswer) {
  const id = k.split("|")[0]; const want = spec.get(id)!.property!; const p = probById.get(id); if (!p) continue;
  if (!leafCache.has(id)) leafCache.set(id, leavesOf(p));
  const st = mixupStageOf(leafCache.get(id)!, want, same);
  const m = (mix[st] ??= { n: 0, miss: 0, ids: new Set() });
  m.n++; if (judgeCurrentProperty(want, have, similarity) !== true) { m.miss++; m.ids.add(id); }
}

const day = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
const gaps: Gap[] = [];
const mk = (what: string, count: number, convs: string[], examIds: string[], station: string | null): Gap => { const g = { source: "property_map" as const, foundation: null, scene: null, station, cause: (what.startsWith("物件の取り違え") ? "misread" : "unknown") as Gap["cause"], what, count, convs: [...new Set(convs)].slice(0, 5), examIds, firstSeen: day, lastSeen: day }; return { ...g, key: gapKeyOf(g) }; };
if (resent) gaps.push(mk("同じ物件の出し直し", resent, resentConvs, [], null));
if (resentAfterPass) gaps.push(mk("見送った物件の出し直し", resentAfterPass, passConvs, [], null));
for (const [st, m] of Object.entries(mix)) if (m.miss) gaps.push(mk(`物件の取り違え（${PROPERTY_STAGE_JA[st as PropertyStage] ?? "地図に無い物件"}）`, m.miss, [], [...m.ids], null));

console.log(`物件の地図（写しの会話 ${lastByConv.size}・葉 ${leavesN}）`);
console.log(`  段: ${Object.entries(byStage).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${PROPERTY_STAGE_JA[k as PropertyStage] ?? k} ${v}`).join("・")}`);
console.log(`  出所: ${Object.entries(byOrigin).map(([k, v]) => `${k === "ours" ? "こちら" : k === "customer" ? "持ち込み" : "不明"} ${v}`).join("・")}`);
console.log(`  同じ物件の出し直し ${resent}（段: ${Object.entries(resentByStage).map(([k, v]) => `${PROPERTY_STAGE_JA[k as PropertyStage]} ${v}`).join("・") || "-"}）・見送った物件の出し直し ${resentAfterPass}`);
console.log(`  取り違え（答案 ${[...lastAnswer.keys()].length}行・正解の物件の葉の段ごと 外れ/行）: ${Object.entries(mix).map(([k, m]) => `${PROPERTY_STAGE_JA[k as PropertyStage] ?? "地図に無い"} ${m.miss}/${m.n}（${[...m.ids].slice(0, 6).join(",")}）`).join("・") || "-"}`);
if (process.argv.includes("--write")) {
  const f = join(examCacheRoot(), "property-map.json");
  writeFileSync(f, JSON.stringify({ day, convs: lastByConv.size, leaves: leavesN, byStage, byOrigin, resent, resentAfterPass, mixups: Object.fromEntries(Object.entries(mix).map(([k, m]) => [k, { n: m.n, miss: m.miss, ids: [...m.ids] }])), gaps }, null, 1));
  console.log(`書いた: ${f}（穴 ${gaps.length}）`);
}
