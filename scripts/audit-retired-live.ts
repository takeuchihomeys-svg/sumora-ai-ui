// scripts/audit-retired-live.ts — 「退役」と読まれているのに、コードが今も読み既定 off・本番も off のスイッチを数えて分ける（記録だけ・LLM なし・費用0）
// 2027-01-02 作業員W1（統括役の頼み・#2266 の続き・KB 9e0ef8e5）。計算は scripts/lib/retired-live.ts（訳と型はそちらの頭）
//   材料: スイッチの一生の控え（<exam-cache>/realmiss-candidates/switch-life-*.json の新しい物）・全部 on の組の候補（同じ所の YYYYMMDD.json の新しい物）・
//         本番の env の控え（<exam-cache>/exam-queue/prod-env.json）・コードの読み（stage-coverage.scanStageReach）・段の名簿（STAGED_SWITCHES）・
//         前提の表（exam-env-check.SWITCH_PREREQ）・開いた台帳の行（名前で絞った軽い読み・--no-db で読まない）
//   書かない（台帳にも DB にも）。--json=<file> で表を書く
// 実行: npx tsx --env-file=.env.local scripts/audit-retired-live.ts [--life=<json>] [--cand=<json>] [--no-db] [--json=<file>] [--top=20]
import { createClient } from "@supabase/supabase-js";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { scanStageReach } from "./lib/stage-coverage";
import { scanCodeDefaults } from "./lib/rule-code-drift";
import { SWITCH_PREREQ } from "./lib/exam-env-check";
import { STAGED_SWITCHES } from "../app/lib/switch-stage";
import { classifyRetiredLive, groupDeadChildren, openMentionsOf, readsAsDefaultOn, retiredLiveFix, retiredLiveLine, retiredLiveOf, RETIRED_LIVE_KINDS, type OpenRow, type RetiredLiveLife } from "./lib/retired-live";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => process.argv.includes(`--${k}`);
const readJson = <T>(f: string): T => JSON.parse(readFileSync(f, "utf8")) as T;
const newest = (dir: string, re: RegExp) => { const f = readdirSync(dir).filter((x) => re.test(x)).sort().pop(); if (!f) throw new Error(`${dir} に ${re} が無い`); return join(dir, f); };

async function main() {
  const candDir = join(examCacheRoot(), "realmiss-candidates");
  const lifeF = arg("life") || newest(candDir, /^switch-life-\d+\.json$/);
  const candF = arg("cand") || newest(candDir, /^\d{8}\.json$/);
  const life = readJson<{ rows: RetiredLiveLife[] }>(lifeF).rows;
  const cand = readJson<{ on: string[] }>(candF);
  const prod = (() => { try { return readJson<{ env?: Record<string, string> }>(join(examCacheRoot(), "exam-queue", "prod-env.json")).env ?? {}; } catch { return {}; } })();
  const reach = scanStageReach(["app/lib", "app/api"]);
  const reads = new Set([...reach.envRead, ...reach.stagedRead]);
  const live = retiredLiveOf(life, reads);
  // 開いた台帳の行: 名前で絞って読む（20本ずつ・題か次の手に名前が出る行だけ）
  const open: OpenRow[] = [];
  if (!flag("no-db")) {
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)!, { auth: { persistSession: false } });
    const seen = new Set<number>();
    for (let i = 0; i < live.length; i += 20) {
      const part = live.slice(i, i + 20).map((r) => r.sw);
      const { data, error } = await sb.from("work_items").select("id, stage, switch_name, title, next_step").not("stage", "in", "(dropped,done)").or(part.map((n) => `title.ilike.%${n}%,next_step.ilike.%${n}%`).join(",")).limit(500);
      if (error) throw new Error(`work_items: ${error.message}`);
      for (const w of (data ?? []) as OpenRow[]) if (!seen.has(w.id)) { seen.add(w.id); open.push(w); }
    }
  }
  // 親が効いている＝本番の env が on/all か、コードの既定が on（例: TWO_MESSAGE_AFTER_AIX_T_DRAFT は !== "off" で既定 on）
  const codeDefaults = scanCodeDefaults(["app/lib", "app/api"]).defaults;
  const srcs: string[] = []; const walk = (d: string) => { for (const f of readdirSync(d)) { if (f === "__tests__" || f === "node_modules") continue; const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.tsx?$/.test(f)) srcs.push(readFileSync(p, "utf8")); } };
  walk("app/lib");
  const parentOn = (n: string) => ["on", "all"].includes(String(prod[n] ?? "").trim().toLowerCase()) || codeDefaults.get(n) === "on" || srcs.some((s) => s.includes(n) && readsAsDefaultOn(n, s));
  const dead = groupDeadChildren(new Set(cand.on), parentOn, SWITCH_PREREQ);
  const rows = classifyRetiredLive(live, openMentionsOf(live.map((r) => r.sw), open), dead, new Set(STAGED_SWITCHES.map((s) => s.name)));
  console.log(retiredLiveLine(rows, dead));
  console.log(`  材料: 一生 ${lifeF.split(/[\\/]/).pop()}・組 ${candF.split(/[\\/]/).pop()}（on ${cand.on.length}）・開いた行 ${flag("no-db") ? "読まない" : `${open.length}`}`);
  const top = Math.max(1, Number(arg("top", "20")) || 20);
  for (const k of RETIRED_LIVE_KINDS) {
    const xs = rows.filter((r) => r.kind === k); if (!xs.length) continue;
    console.log(`\n■ ${k} ${xs.length}（直す道: ${retiredLiveFix(k)}）`);
    for (const r of xs.slice(0, top)) console.log(`  - ${r.sw}（台帳 #${r.ledgerId ?? "-"}${r.listed ? "・段の名簿" : "・env だけ"}）${r.children.length ? ` 子: ${r.children.join(",")}` : ""}${r.openTitle.length ? ` 題: #${r.openTitle.join(",#")}${r.rename.length ? `（付け替えの候補 #${r.rename.join(",#")}）` : ""}` : ""}${r.openNext.length ? ` 次の手: #${r.openNext.join(",#")}` : ""}`);
    if (xs.length > top) console.log(`  …ほか ${xs.length - top}`);
  }
  if (arg("json")) { writeFileSync(arg("json"), JSON.stringify({ at: new Date().toISOString(), life: lifeF, cand: candF, line: retiredLiveLine(rows, dead), dead, rows }, null, 1)); console.log(`\n書いた: ${arg("json")}`); }
}
if (require.main === module) main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
