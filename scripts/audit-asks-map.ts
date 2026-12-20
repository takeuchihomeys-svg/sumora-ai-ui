// scripts/audit-asks-map.ts — お客様の頼み事の地図を数える（作業員D・2026-12-01・統括役の頼み・読むだけ・LLM なし・晩の仕事）
//   数え方は scripts/lib/asks-map.ts（問いの切り出しと照らしは A の unanswered-asks のまま）。
//   既定は試験の写し（problems.json の context と AIX の記録・ファイルだけ）。--db は本番の会話（申込の前・テストでない・前の --days 日・--n 件まで）を夜だけ読む。
//   書く物: <exam-cache>/asks-map.json（gaps は gap-intake・morning は朝の1枚が読む）。お客様の文は出さない（数だけ）。
//   実行: npx tsx scripts/audit-asks-map.ts [--cwd=<exam-night>] [--write]
//         npx tsx --env-file=.env.local scripts/audit-asks-map.ts --db [--days=30] [--n=200] [--write]
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { examCacheRoot } from "./lib/llm-cassette";
import { asksMapOf, asksMapTally, asksMapGaps, asksMapLines, type AskLeaf } from "./lib/asks-map";
import { isDaytimeJst } from "./lib/relation-weight";
import { isTestConversation } from "../app/lib/test-conversations";
import { isPostApplyStatus } from "../app/lib/llm-alt-provider";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => process.argv.includes(`--${k}`);
// 2026-12-09 作業員L2（統括役の頼み・費用の細分化）: ASKS_COST_LEAF=on（既定 off）で費用の問いを葉に分けて数える（聞き返しは同じ葉だけ）
//   晩の仕事（scripts/lib/exam-night-jobs.ts）は 12/09 から --cost-leaf を付けて回す（統括役の OK・費用0・1週見る）。env の ASKS_COST_LEAF=on でも同じ
// 2026-12-12 作業員R1: 聞き返しを厳しく照らす（scripts/lib/asks-map.ts の sameThingStrict・14日）。
//   12/12 統括役の決め: 晩の仕事で既定 on（30日で減るのは数え違いの3だけ・足す番0）。止める: ASKS_REASK_STRICT=off か --reask-loose
const REASK_STRICT = (process.env.ASKS_REASK_STRICT ?? "").trim().toLowerCase() !== "off" && !process.argv.includes("--reask-loose");
const COST_LEAF = (process.env.ASKS_COST_LEAF ?? "").trim().toLowerCase() === "on" || process.argv.includes("--cost-leaf");

(async () => {
  const day = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
  const maps: AskLeaf[][] = [];
  let source = "試験の写し";
  if (flag("db")) {
    if (isDaytimeJst(Date.now()) && !flag("allow-day")) { console.error("昼（JST 9〜22時）は DB を読まない（試験の写しは --db を外す）"); process.exitCode = 2; return; }
    source = "本番の会話";
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
    const since = new Date(Date.now() - (Number(arg("days", "30")) || 30) * 86_400_000).toISOString();
    const { data: convs } = await sb.from("conversations").select("id, status, updated_at").gte("updated_at", since).order("updated_at", { ascending: false }).limit(Number(arg("n", "200")) || 200);
    for (const c of (convs ?? []) as Array<{ id: string; status: string | null }>) {
      if (isTestConversation(c.id) || isPostApplyStatus(c.status)) continue;
      const { data: ms } = await sb.from("messages").select("sender, text, created_at, is_aix_generated").eq("conversation_id", c.id).order("created_at", { ascending: true }).limit(600);
      const { data: ax } = await sb.from("aix_usage_logs").select("aix_type, created_at, sent_at").eq("conversation_id", c.id).limit(300);
      const msgs = ((ms ?? []) as Array<{ sender: string; text: string | null; created_at: string; is_aix_generated: boolean | null }>).map((m) => ({ sender: m.sender, text: m.text, at: m.created_at, isAix: !!m.is_aix_generated }));
      if (!msgs.length) continue;
      const aix = ((ax ?? []) as Array<{ aix_type: string | null; created_at: string; sent_at: string | null }>).filter((a) => a.aix_type).map((a) => ({ aix_type: String(a.aix_type), at: a.sent_at ?? a.created_at }));
      const { data: dov } = await sb.from("deal_outcomes").select("applied_at").eq("conversation_id", c.id).not("applied_at", "is", null).order("applied_at", { ascending: true }).limit(1);
      const appliedAt = ((dov ?? [])[0] as { applied_at?: string } | undefined)?.applied_at ?? null; // 2026-12-02 未明: 申込の後の区間の切れ目（成約の記録）
      maps.push(asksMapOf({ costLeaf: COST_LEAF, reaskStrict: REASK_STRICT, msgs, aix, nowMs: Date.parse(msgs[msgs.length - 1].at), appliedAt }));
    }
  } else {
    const cwd = arg("cwd", process.cwd());
    const raw = JSON.parse(readFileSync(join(cwd, "scripts", "brain-exam", "problems.json"), "utf8"));
    const probs = (Array.isArray(raw) ? raw : raw.problems ?? Object.values(raw)) as Array<{ at: string; context?: Array<{ s: string; t: string; ago: number; aix?: boolean }>; ledger?: { aix_usage_logs?: Array<{ row?: { aix_type?: string; created_at?: string; sent_at?: string | null } }> } }>;
    for (const p of probs) {
      const atMs = Date.parse(p.at); if (!Number.isFinite(atMs)) continue;
      const msgs = (p.context ?? []).map((m) => ({ sender: m.s, text: m.t, at: new Date(atMs - m.ago * 60_000).toISOString(), isAix: !!m.aix }));
      const aix = (p.ledger?.aix_usage_logs ?? []).map((x) => x.row).filter((r): r is { aix_type: string; created_at: string; sent_at?: string | null } => !!r?.aix_type && !!r.created_at).map((r) => ({ aix_type: r.aix_type, at: r.sent_at ?? r.created_at }));
      maps.push(asksMapOf({ costLeaf: COST_LEAF, reaskStrict: REASK_STRICT, msgs, aix, nowMs: atMs }));
    }
  }
  const t = asksMapTally(maps);
  const gaps = asksMapGaps(t, day);
  const lines = asksMapLines(t);
  console.log(`${lines[0]}（${source}）`); for (const l of lines.slice(1)) console.log(l);
  console.log(`穴 ${gaps.length}: ${gaps.map((g) => `${g.what}（${g.count}）`).join("・")}`);
  const morning = `- お客様の頼み事の地図（${source}・会話 ${t.convs}・葉 ${t.leaves}）: 答え漏れ ${Object.values(t.byTopic).reduce((a, c) => a + c.stale, 0)}・約束の抜け ${Object.values(t.byTopic).reduce((a, c) => a + c.lapsed, 0)}・聞き返し ${Object.values(t.byTopic).reduce((a, c) => a + c.reAsked, 0)}`;
  console.log(morning);
  if (flag("write")) { const f = join(examCacheRoot(), "asks-map.json"); writeFileSync(f, JSON.stringify({ at: new Date().toISOString(), day, source, tally: t, gaps, morning }, null, 1)); console.log(`書いた: ${f}`); }
})().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
