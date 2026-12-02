// scripts/audit-asks-gap-subdivide.ts — 頼み事の地図の答え漏れ・約束の抜けを1件ずつ細分化（作業員D・2026-12-01 夜・統括役の頼み・読むだけ・LLM なし）
//   本番の会話（申込の前・テストでない・前の --days 日・--n 件）を会話ごとに軽く読む（夜だけ）。葉は scripts/lib/asks-map.ts と同じ数え方。
//   元の分け方は scripts/lib/asks-gap-subdivide.ts。同じ形が3件以上の物を gap-intake の穴の形で <exam-cache>/asks-gap-subdivide.json に書く。
//   お客様の文は出さない（会話は頭8字・種類・状態・こちらの応じ方の印だけ）。
//   実行: npx tsx --env-file=.env.local scripts/audit-asks-gap-subdivide.ts [--days=30] [--n=200] [--min=3] [--write]
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { examCacheRoot } from "./lib/llm-cassette";
import { asksMapOf } from "./lib/asks-map";
import { causeOf, responseOf, patternsOf, countingWhyOf, type GapItem, type GapCause } from "./lib/asks-gap-subdivide";
import { gapKeyOf, type Gap, type GapCause as GC } from "./lib/gap-types";
import { isDaytimeJst } from "./lib/relation-weight";
import { isTestConversation } from "../app/lib/test-conversations";
import { isPostApplyStatus } from "../app/lib/llm-alt-provider";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => process.argv.includes(`--${k}`);
const MOVED_ON = /申込|申し込み|決めました|決めます|内覧(?:したい|希望|お願い)|内見(?:したい|希望)/;
const GAP_CAUSE: Record<GapCause, GC | null> = { 数え方: "counting", 会話が止まった: null, "AIX の番を返信": "aix_turn_as_reply", 材料が届いていない: "material", 読み違い: "misread" };

(async () => {
  if (isDaytimeJst(Date.now()) && !flag("allow-day")) { console.error("昼（JST 9〜22時）は DB を読まない"); process.exitCode = 2; return; }
  const day = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
  const since = new Date(Date.now() - (Number(arg("days", "30")) || 30) * 86_400_000).toISOString();
  const { data: convs } = await sb.from("conversations").select("id, status, updated_at").gte("updated_at", since).order("updated_at", { ascending: false }).limit(Number(arg("n", "200")) || 200);
  const items: GapItem[] = [];
  for (const c of (convs ?? []) as Array<{ id: string; status: string | null }>) {
    if (isTestConversation(c.id) || isPostApplyStatus(c.status)) continue;
    const { data: ms } = await sb.from("messages").select("sender, text, created_at, is_aix_generated").eq("conversation_id", c.id).order("created_at", { ascending: true }).limit(600);
    const msgs = ((ms ?? []) as Array<{ sender: string; text: string | null; created_at: string; is_aix_generated: boolean | null }>).map((m) => ({ sender: m.sender, text: m.text, at: m.created_at, isAix: !!m.is_aix_generated }));
    if (!msgs.length) continue;
    const { data: ax } = await sb.from("aix_usage_logs").select("aix_type, created_at, sent_at").eq("conversation_id", c.id).limit(300);
    const aix = ((ax ?? []) as Array<{ aix_type: string | null; created_at: string; sent_at: string | null }>).filter((a) => a.aix_type).map((a) => ({ aix_type: String(a.aix_type), at: a.sent_at ?? a.created_at }));
    const { data: dov } = await sb.from("deal_outcomes").select("applied_at").eq("conversation_id", c.id).not("applied_at", "is", null).order("applied_at", { ascending: true }).limit(1);
      const appliedAt = ((dov ?? [])[0] as { applied_at?: string } | undefined)?.applied_at ?? null; // 2026-12-02 未明: 申込の後の区間の切れ目（成約の記録）
      for (const leaf of asksMapOf({ msgs, aix, nowMs: Date.parse(msgs[msgs.length - 1].at), appliedAt })) {
      if (leaf.state !== "stale" && leaf.state !== "lapsed") continue;
      const end = new Date(Date.parse(leaf.at) + 3 * 86_400_000).toISOString();
      const ours = msgs.filter((m) => m.sender !== "customer" && m.at > leaf.at && m.at <= end).map((m) => ({ at: m.at, text: String(m.text ?? ""), isAix: m.isAix }));
      const cust = msgs.filter((m) => m.sender === "customer" && m.at > (ours[0]?.at ?? leaf.at));
      const after = { ours, aix: aix.filter((a) => a.at > leaf.at && a.at <= end), custAfter: cust.length, customerMovedOn: cust.some((m) => MOVED_ON.test(String(m.text ?? ""))) };
      { const cause = causeOf(leaf, after); items.push({ conv: c.id.slice(0, 8), topic: leaf.topic, state: leaf.state, cause, response: responseOf(after), ...(cause === "数え方" ? { why: countingWhyOf(after, leaf) ?? "-" } : {}) }); }
    }
  }
  if (flag("list")) for (const x of items) console.log(`  ${x.conv} ${x.topic} ${x.state} ${x.cause}${x.why ? "（" + x.why + "）" : ""} ${x.response}`);
  const pats = patternsOf(items, Number(arg("min", "3")) || 3);
  const by: Record<string, number> = {}; for (const x of items) by[x.cause] = (by[x.cause] ?? 0) + 1;
  console.log(`答え漏れ ${items.filter((x) => x.state === "stale").length}・約束の抜け ${items.filter((x) => x.state === "lapsed").length}（元ごと: ${Object.entries(by).map(([k, v]) => `${k} ${v}`).join("・")}）`);
  { const w: Record<string, number> = {}; for (const x of items) if (x.why) w[x.why] = (w[x.why] ?? 0) + 1; console.log(`数え方の訳: ${Object.entries(w).map(([k, v]) => `${k} ${v}`).join("・")}`); }
  for (const p of pats) console.log(`- ${p.type}・${p.cause}: ${p.n}件（持ち場の案 ${p.owner}・こちらの応じ方 ${p.response}・会話 ${p.convs.join(",")}）`);
  const gaps: Gap[] = pats.filter((p) => GAP_CAUSE[p.cause]).map((p) => { const g = { source: "found_gap" as const, foundation: "n.asks", scene: null, station: null, cause: GAP_CAUSE[p.cause]!, what: `頼み事の${p.type}・${p.cause}`, count: p.n, convs: p.convs, examIds: [], firstSeen: day, lastSeen: day }; return { ...g, key: gapKeyOf(g) }; });
  if (flag("write")) { const f = join(examCacheRoot(), "asks-gap-subdivide.json"); writeFileSync(f, JSON.stringify({ at: new Date().toISOString(), day, items: items.length, byCause: by, patterns: pats, gaps, morning: `- 頼み事の漏れの細分化（本番30日）: 答え漏れ ${items.filter((x) => x.state === "stale").length}・約束の抜け ${items.filter((x) => x.state === "lapsed").length}（${Object.entries(by).map(([k, v]) => `${k} ${v}`).join("・") || "なし"}）・gap-intake へ ${gaps.filter((g) => g.cause !== "counting").length}` }, null, 1)); console.log(`書いた: ${f}`); }
})().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
