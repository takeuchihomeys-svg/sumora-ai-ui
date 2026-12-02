// scripts/audit-relation-link.ts — 関係の地図の ④つなぎ（届き）と ⑤閉じる（効き）を数える（作業員D・2026-12-01・統括役の頼み・読むだけ・LLM なし・晩の仕事）
//   数え方は scripts/lib/relation-link.ts（純関数）。本文は読まない（digest の鍵・判断の道・AIX の種類と時刻だけ）。
//   ⚠ DB の読みは夜（JST 22時〜翌9時）だけ。昼は止まる（--dry は作り物の数で形だけ）。--write の時だけ quality_daily に書く。
//   実行: npx tsx --env-file=.env.local scripts/audit-relation-link.ts [--days=7] [--write]
//         npx tsx scripts/audit-relation-link.ts --dry
import { createClient } from "@supabase/supabase-js";
import { fetchAllRowsResult } from "./lib/fetch-all-rows";
import { relationLinkOf, relationLinkLines, relationLinkQuality, marksOfDigest, type LinkTurn } from "./lib/relation-link";
import { isDaytimeJst } from "./lib/relation-weight";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => process.argv.includes(`--${k}`);
const SOURCE = "scripts/audit-relation-link.ts（作業員D・#878）";

(async () => {
  if (flag("dry")) {
    const ds = ["a,relation_promise", "relation_deep,relation_effect", "b", null];
    const ts: LinkTurn[] = [
      { marks: ["relation_promise"], decMode: "aix", decAction: "estimate_sheet", staffAix: ["estimate_sheet"] },
      { marks: [], decMode: "reply", decAction: null, staffAix: [] },
      { marks: [], decMode: "reply", decAction: null, staffAix: ["property_check_result"] },
    ];
    console.log(relationLinkLines(relationLinkOf(ds, ts)).join("\n"));
    return;
  }
  if (isDaytimeJst(Date.now()) && !flag("allow-day")) { console.error("昼（JST 9〜22時）は DB を読まない。22時以降に流す（形だけは --dry）"); process.exitCode = 2; return; }
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
  const days = Number(arg("days", "7")) || 7;
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  // ④ 届き: 期間のブレインの記録の digest.mtk
  const decs: unknown[] = [];
  for (let from = 0; from < 30000; from += 1000) {
    const { data, error } = await sb.from("brain_decision_logs").select("digest").gte("created_at", since).order("id").range(from, from + 999);
    if (error) throw new Error(error.message);
    for (const r of (data ?? []) as Array<{ digest: Record<string, unknown> | null }>) decs.push(r.digest?.mtk ?? null);
    if ((data ?? []).length < 1000) break;
  }
  // ⑤ 効き: 竹内さんの番と送る直前の判断（check-conductor と同じ選び方）
  const { data: ws, error: we } = await fetchAllRowsResult((f, t) => sb.from("line_watch_turns").select("id,conversation_id,customer_turn_at,staff_first_at,verdict,verdict_detail").gte("customer_turn_at", since).not("verdict", "is", null).neq("verdict", "na").order("id").range(f, t));
  if (we) throw new Error(String((we as { message?: string }).message ?? we));
  type W = { id: number; conversation_id: string; customer_turn_at: string; staff_first_at: string | null; verdict_detail: { staff_writer?: string; staff_aix?: string[] | null } | null };
  const rows = ((ws ?? []) as W[]).filter((r) => r.verdict_detail?.staff_writer === "takeuchi");
  const byConv = new Map<string, W[]>();
  for (const r of rows) byConv.set(r.conversation_id, [...(byConv.get(r.conversation_id) ?? []), r]);
  const turns: LinkTurn[] = [];
  for (const [c, list] of byConv) {
    const lo = new Date(Math.min(...list.map((w) => Date.parse(w.customer_turn_at))) - 86_400_000).toISOString();
    const { data: bs } = await fetchAllRowsResult((f, t) => sb.from("brain_decision_logs").select("created_at,suggested_action,suggested_reply_mode,digest").eq("conversation_id", c).gte("created_at", lo).order("created_at").order("id").range(f, t));
    const bl = (bs ?? []) as Array<{ created_at: string; suggested_action: string | null; suggested_reply_mode: string | null; digest: Record<string, unknown> | null }>;
    for (const w of list) {
      const until = Date.parse(w.staff_first_at ?? w.customer_turn_at) + 1000;
      const d = [...bl].reverse().find((x) => Date.parse(x.created_at) <= until && Date.parse(x.created_at) >= Date.parse(w.customer_turn_at) - 60_000);
      if (!d) continue;
      turns.push({ marks: marksOfDigest(d.digest?.mtk), decMode: d.suggested_reply_mode, decAction: d.suggested_action, staffAix: w.verdict_detail?.staff_aix ?? [] });
    }
  }
  const s = relationLinkOf(decs, turns);
  console.log(relationLinkLines(s).join("\n"));
  if (flag("write")) {
    const jd = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
    const qd = relationLinkQuality(s, jd, SOURCE);
    const { error } = await sb.from("quality_daily").upsert(qd, { onConflict: "day,metric,scope" });
    if (error) throw new Error(error.message);
    console.log(`書いた: quality_daily ${qd.length}行（${jd}）`);
  }
})().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
