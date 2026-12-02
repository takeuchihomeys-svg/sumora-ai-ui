// scripts/handoff-drafts.ts — 朝の自己改善の後に、弱さ×数の上位から作業員ごとに1通ずつ「渡しの文の下書き」を作る（作業員L・2026-12-01・LLM なし・送らない）
//   読む: <exam-cache>/gap-intake.json（gaps＝弱さ×数の順）・completeness.json（分野の弱さ）・handoffs.jsonl（渡し済み・7日）・A の晩の置き場の json の "key"（細分化の案の有無）。
//   --db の時だけ: work_items の開いた行の題と、設計知見（system_design_thinking の現行・直近30日）の題を読んで二重を除く（数百行・読むだけ）。
//   書く: <exam-cache>/handoff-drafts-<日>.md（統括役が読んでから送る）。送った後は scripts/handoff-log.ts で handoffs.jsonl に1行。
//   実行: npx tsx --env-file=.env.local scripts/handoff-drafts.ts [--db] [--per=1]
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { handoffDraftsOf, handoffTitlesOf } from "./lib/handoff-drafts";
import { weakOfCompleteness, WEAK_UNKNOWN } from "./lib/gap-intake";
import { FOUNDATION_N } from "./lib/foundation-table";
import type { Gap } from "./lib/gap-types";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const C = examCacheRoot();
const rd = <T>(f: string): T | null => { try { return JSON.parse(readFileSync(join(C, f), "utf8")) as T; } catch { return null; } };

(async () => {
  const day = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
  const gi = rd<{ at?: string; gaps?: Gap[] }>("gap-intake.json");
  if (!gi?.gaps?.length) { console.log("gap-intake.json に穴が無い（晩の集めがまだ）"); return; }
  if (gi.at && Date.now() - Date.parse(gi.at) > 36 * 3_600_000) console.log(`⚠ gap-intake.json が古い（${gi.at}）`);
  const weak = weakOfCompleteness(rd<{ domain?: Parameters<typeof weakOfCompleteness>[0] }>("completeness.json")?.domain);
  let handoffTitles: string[] = [];
  try { handoffTitles = handoffTitlesOf(readFileSync(join(C, "handoffs.jsonl"), "utf8"), Date.now()); } catch { /* まだ無い */ }
  const subdivided = new Set<string>();
  try { for (const d of readdirSync(C).filter((f) => /^night-a-/.test(f)).sort().slice(-2)) for (const f of readdirSync(join(C, d)).filter((x) => x.endsWith(".json"))) for (const m of readFileSync(join(C, d, f), "utf8").matchAll(/"key":\s*"([^"]+)"/g)) subdivided.add(m[1]); } catch { /* 無い */ }
  let ledgerTitles: string[] = [], kbTitles: string[] = [];
  if (process.argv.includes("--db")) {
    const { createClient } = await import("@supabase/supabase-js");
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
    const { data: wi } = await sb.from("work_items").select("title").in("stage", ["todo", "building", "built_off", "testing", "passed", "blocked", "waiting_owner"]).limit(2000);
    ledgerTitles = ((wi ?? []) as Array<{ title: string | null }>).map((r) => r.title ?? "").filter(Boolean);
    const { data: kb } = await sb.from("system_design_thinking").select("title").eq("is_current", true).gte("created_at", new Date(Date.now() - 30 * 86_400_000).toISOString()).limit(2000);
    kbTitles = ((kb ?? []) as Array<{ title: string | null }>).map((r) => r.title ?? "").filter(Boolean);
  }
  const r = handoffDraftsOf(gi.gaps, {
    foundationOwner: new Map(FOUNDATION_N.map((f) => [f.id, f.owner])), ledgerTitles, kbTitles, handoffTitles, subdivided,
    weakOf: (d) => (d != null && d in weak ? weak[d] : WEAK_UNKNOWN), maxPerOwner: Number(arg("per", "1")) || 1,
  });
  const md = [`# 渡しの文の下書き（${day}・弱さ×数の上位から作業員ごとに・統括役が読んでから送る）`, "",
    `- 元: gap-intake.json（${gi.gaps.length}穴・${gi.at ?? "-"}）・台帳 ${ledgerTitles.length}行・設計知見 ${kbTitles.length}行（--db の時だけ）・渡し済み ${handoffTitles.length}件`, "",
    ...r.drafts.flatMap((d) => [`## ${d.to}`, "", "```", d.text, "```", ""]),
    `## 外した穴（${r.skipped.length}・上から10）`, ...r.skipped.slice(0, 10).map((s) => `- ${s.key.slice(0, 50)}: ${s.why}`)].join("\n");
  const out = join(C, `handoff-drafts-${day}.md`);
  writeFileSync(out, md);
  console.log(`- 渡しの文の下書き: ${r.drafts.length}通（${r.drafts.map((d) => d.to).join("・") || "なし"}）・外した ${r.skipped.length} → ${out}`);
})().catch((e) => { console.error(e); process.exitCode = 1; });
