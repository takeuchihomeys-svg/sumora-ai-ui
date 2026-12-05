// scripts/check-area-phrase-gold.ts — 地域の言い方の正解の束（作業員C 12/05・.claude/exam-cache/area-phrase-gold-1205.json）に、
//   条件の段の読み（readArea）を照らす。決まった計算の読みなので LLM は使わない。
//   npx tsx scripts/check-area-phrase-gold.ts [--gold=<path>] [--env=K=V,K=V] [--json=<out>]
//   段の駅＝plan の駅＋phrases の駅（condition-tiers の area.stations と同じ）・区＝plan の足した区＋phrases の区＋書いてある区。
//   書いてある駅（parseAreaWant の stations・列にそのまま残り拡張が読む）も数える。区の中の駅は、区が読めていれば入った物として数える（拡張は区だけの時は地域で検索する）
export {};
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { readArea } from "../app/lib/condition-tiers";
import { parseAreaWant } from "../app/lib/area-want";
import { stationsOfWard, normStation, wardOfStation } from "../app/lib/osaka-geo";
import { stationsOfWardWide } from "../app/lib/area-phrases-more";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const common = (() => { try { return join(execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"]).toString().trim(), "..", ".claude", "exam-cache"); } catch { return ".claude/exam-cache"; } })();
const goldPath = arg("gold") ?? join(common, "area-phrase-gold-1205.json");
if (!existsSync(goldPath)) { console.error("正解の束が無い:", goldPath); process.exit(2); }
const env: Record<string, string> = { ...(process.env as Record<string, string>) };
for (const kv of (arg("env") ?? "").split(",").filter(Boolean)) { const [k, v] = kv.split("="); env[k] = v; }

type Item = { id: string; text: string; status?: string; stationsMust?: string[]; stationsMustNot?: string[]; wardsMust?: string[]; wardsMustNot?: string[] };
const gold = JSON.parse(readFileSync(goldPath, "utf8")) as { items: Item[] };
const nameOf = (s: string): string | null => {
  const ex = s.match(/[（(]例\s*([^）)]+)[）)]/) ?? s.match(/[（(]([^）)]+)[）)]$/);
  const n = ex ? ex[1] : s;
  if (/より|以南|以北|の先/.test(n)) return null;
  return normStation(n.replace(/[（(][^）)]*[）)]/g, "").trim()) || null;
};

const rows: Array<Record<string, unknown>> = [];
let okN = 0;
for (const it of gold.items) {
  const r = readArea(it.text.replace(/^.*実物:\s*/, ""), env);
  const want = parseAreaWant(it.text, "");
  const st = new Set<string>([...(r.plan?.stations ?? []).map((x) => x.station), ...r.phrases.flatMap((h) => h.stations), ...want.stations.map((x) => x.station)].map((s) => normStation(s)));
  const wards = new Set<string>([...(r.plan?.extra?.wards ?? []), ...r.phrases.flatMap((h) => h.wards), ...want.wards]);
  const inWard = new Set<string>([...wards].flatMap((w) => stationsOfWardWide(w, stationsOfWard, wardOfStation)).map((s) => normStation(s)));
  const has = (s: string) => st.has(s) || inWard.has(s);
  const missing = (it.stationsMust ?? []).map(nameOf).filter((s): s is string => !!s && !has(s));
  const wrong = (it.stationsMustNot ?? []).map(nameOf).filter((s): s is string => !!s && st.has(s));
  const wMiss = (it.wardsMust ?? []).filter((w) => !wards.has(w));
  const wWrong = (it.wardsMustNot ?? []).filter((w) => wards.has(w));
  const ok = !missing.length && !wrong.length && !wMiss.length && !wWrong.length;
  if (ok) okN++;
  rows.push({ id: it.id, ok, status: it.status, stations: st.size, plan: r.plan ? `${r.plan.mode}${r.plan.stations.length}` : null, missing, wrong, wMiss, wWrong });
  console.log(`${ok ? "○" : "×"} ${it.id}${it.status === "要確認" ? "(要確認)" : ""} 駅${st.size}${r.plan ? `・plan${r.plan.stations.length}` : ""}${wards.size ? `・区${wards.size}` : ""}${missing.length ? `｜足りない ${missing.join("・")}` : ""}${wrong.length ? `｜入ってはいけない ${wrong.join("・")}` : ""}${wMiss.length ? `｜区が足りない ${wMiss.join("・")}` : ""}${wWrong.length ? `｜区が余計 ${wWrong.join("・")}` : ""}  ${it.text.slice(0, 40)}`);
}
console.log(`\n合う ${okN}/${gold.items.length}（ok の行だけ: ${rows.filter((r) => r.ok && r.status !== "要確認").length}/${rows.filter((r) => r.status !== "要確認").length}）`);
const out = arg("json");
if (out) writeFileSync(out, JSON.stringify(rows, null, 1));
