// scripts/find-decision-turns.ts — 竹内さんの決定 No.15/17/19/20 の場面の問題の候補を、竹内さん本人の過去の LINE から拾う（読むだけ・LLM なし・費用0・作業員L・2026-11-29）
//   計算は scripts/lib/decision-turns.ts。9〜22時は全件読みをしない（--convs=<頭8字,…> の時だけ昼も可）。
//   出力: <exam-cache>/decision-turns.json（会話の id・番の時刻・決定・竹内さんの一手の種類だけ。本文・名前は書かない）
//   行動台帳（sent_facts）を写す問題は 9/14 以降の番だけ（scripts/lib/exam-ledger-floor.ts の関所が写しの時に効く）
// 実行: npx tsx --env-file=.env.local scripts/find-decision-turns.ts [--since=2026-09-01] [--max-conv=400] [--convs=...] [--force]
import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { fetchAllRows } from "./lib/fetch-all-rows";
import { decisionTurnsOf, type DecisionTurn, type DtMsg, type DtAix } from "./lib/decision-turns";
import { TEST_CONVERSATION_IDS } from "../app/lib/test-conversations";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
(async () => {
  const since = arg("since", "2026-09-01"), sinceIso = new Date(Date.parse(`${since}T00:00:00+09:00`)).toISOString();
  const maxConv = Number(arg("max-conv", "400")) || 400;
  const CONVS = arg("convs").split(",").map((x) => x.trim()).filter(Boolean);
  const h = (new Date().getUTCHours() + 9) % 24;
  if (h >= 9 && h < 22 && !CONVS.length && !process.argv.includes("--force")) { console.log("営業時間（9〜22時）は全件読みをしない（--convs で会話を絞るか、夜に流す）"); return; }
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
  const skip = new Set<string>(TEST_CONVERSATION_IDS);
  let convs: string[] = [];
  if (CONVS.length) {
    for (const p of CONVS) { const { data } = await sb.from("conversations").select("id").like("id", `${p}%`).limit(1); const id = (data?.[0] as { id?: string } | undefined)?.id; if (id) convs.push(id); }
  } else {
    const tk = await fetchAllRows<{ conversation_id: string }>((f, t) => sb.from("messages").select("conversation_id").eq("sender", "staff").eq("staff_writer", "takeuchi").gte("created_at", sinceIso).order("id").range(f, t), { label: "竹内さんの通" });
    convs = [...new Set(tk.map((r) => r.conversation_id))].filter((c) => !skip.has(c)).slice(0, maxConv);
  }
  const out: DecisionTurn[] = [];
  for (const c of convs) {
    const [m, a, d] = await Promise.all([
      sb.from("messages").select("sender, text, created_at, staff_writer, is_aix_generated").eq("conversation_id", c).gte("created_at", sinceIso).order("created_at").limit(1000),
      sb.from("aix_usage_logs").select("aix_type, sent_at, created_at").eq("conversation_id", c).gte("created_at", sinceIso).limit(500),
      sb.from("deal_outcomes").select("applied_at, screening_at").eq("conversation_id", c),
    ]);
    const applied = ((d.data ?? []) as Array<{ applied_at: string | null; screening_at: string | null }>).map((x) => Date.parse(x.applied_at ?? x.screening_at ?? "")).filter(Number.isFinite).sort((x, y) => x - y)[0];
    out.push(...decisionTurnsOf(c, (m.data ?? []) as DtMsg[], (a.data ?? []) as DtAix[], { sinceMs: Date.parse(sinceIso), ...(applied ? { appliedMs: applied } : {}) }));
  }
  const by = (k: string) => out.filter((x) => x.decision === k);
  const file = arg("json") || join(examCacheRoot(), "decision-turns.json");
  writeFileSync(file, JSON.stringify({ at: new Date().toISOString(), since, convs: convs.length, turns: out.map((x) => ({ ...x, conv: x.conv })) }, null, 1));
  console.log(`決定の場面の候補（${since}〜・会話 ${convs.length}）: ${["n15", "n17", "n19", "n20"].map((k) => `${k} ${by(k).length}（一手 ${[...new Set(by(k).map((x) => x.act))].slice(0, 4).join("/")}）`).join("・")} → ${file}`);
})();
