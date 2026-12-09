// scripts/watch-brain-override.ts — 毎朝の見張り①「上書きの検出」（読むだけ・DB に書かない）
//   前日（JST）の line_watch_turns の番ごとに、ブレインの答え（brain_decision_logs の digest）と実際の下書きを比べ、
//   何が上書きしたか（決め打ちの決まり・✨の欄・T3・最終の点検の直し・書き手）の上位を出す。判定は app/lib/override-watch.ts。
//   使い方: npx tsx --env-file=.env.local scripts/watch-brain-override.ts [--date=2026-12-09] [--json=<出力>] [--list]
//   朝の自己改善の報告には最後の1行（【上書きの検出 …】）をそのまま貼る。
//   --exclude-matched: 実際の一手と合っている上書き（override-watch の MATCHED_OVERRIDES）を報告から外す（既定は外さない・外した数は別に出す）
import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { detectOverrides, summarizeOverrides, overrideReportLine, isMatchedOverride, type WatchTurn, type Override } from "../app/lib/override-watch";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const jstYesterday = () => new Date(Date.now() + 9 * 3600e3 - 864e5).toISOString().slice(0, 10);
const day = arg("date") ?? jstYesterday();
const from = new Date(`${day}T00:00:00+09:00`).toISOString();
const to = new Date(Date.parse(from) + 864e5).toISOString();
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");

(async () => {
  const { data: rows, error } = await sb.from("line_watch_turns")
    .select("id, conversation_id, customer_turn_at, customer_last_at, draft_last, draft_last_at, final_check, materials")
    .gte("customer_turn_at", from).lt("customer_turn_at", to).not("draft_last", "is", null).order("id");
  if (error) throw new Error(error.message);
  const all: Override[] = [];
  for (const r of rows ?? []) {
    const cid = r.conversation_id as string;
    const until = (r.draft_last_at as string | null) ?? to;
    const [{ data: staff }, { data: logs }] = await Promise.all([
      sb.from("messages").select("text, created_at").eq("conversation_id", cid).eq("sender", "staff").lt("created_at", r.customer_turn_at).order("created_at", { ascending: false }).limit(2),
      sb.from("brain_decision_logs").select("decision_source, digest, created_at").eq("conversation_id", cid).gte("created_at", r.customer_turn_at).lte("created_at", until).order("created_at", { ascending: false }).limit(1),
    ]);
    const lg = logs?.[0] as { decision_source: string | null; digest: Record<string, unknown> | null } | undefined;
    const fc = (r.final_check ?? {}) as { revision_count?: number; confidence?: { fc_removed?: { e?: Array<{ x: string; w?: string[]; r: string[] }> } } };
    const mat = (r.materials ?? {}) as { reply?: { generated?: { caller?: string }; spec?: { tier?: string } } };
    const t: WatchTurn = {
      id: r.id as number, c8: cid.slice(0, 8),
      caller: mat.reply?.generated?.caller ?? null, tier: mat.reply?.spec?.tier ?? null,
      draft: String(r.draft_last ?? ""),
      prevStaff: (staff ?? []).map((m) => String(m.text ?? "")).reverse(),
      fcRevisions: Number(fc.revision_count ?? 0),
      fcRemoved: fc.confidence?.fc_removed?.e ?? [],
      brain: lg ? { ds: lg.decision_source, rw: (lg.digest?.rw as string | undefined) ?? null, rc: (lg.digest?.rc as string | undefined) ?? null } : null,
    };
    all.push(...detectOverrides(t));
  }
  const excl = process.argv.includes("--exclude-matched");
  const matched = all.filter((o) => isMatchedOverride(o));
  const counted = excl ? all.filter((o) => !isMatchedOverride(o)) : all;
  const s = summarizeOverrides(rows?.length ?? 0, counted);
  if (excl) console.log(`  （実際の一手と合っている上書き ${matched.length} を外した）`);
  console.log(`上書きの検出 ${day}（JST）: 番 ${s.turns}・食い違い ${s.hitTurns}・段 ${JSON.stringify(s.byStage)}`);
  for (const x of s.top) console.log(`  ${x.n}  ${x.by}  例 ${x.ids.join(",")}`);
  if (process.argv.includes("--list")) for (const o of all) console.log(`  - #${o.id} ${o.c8} [${o.stage}] ${o.by}: ${o.what}`);
  const json = arg("json");
  if (json) writeFileSync(json, JSON.stringify({ day, summary: s, overrides: all }, null, 1));
  console.log(overrideReportLine(day, s));
})().catch((e) => { console.error(String(e?.message ?? e)); process.exit(1); });
