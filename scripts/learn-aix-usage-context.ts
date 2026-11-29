// scripts/learn-aix-usage-context.ts — AIX の種類ごとの「使う時・前提・隣の AIX との境目・竹内さんの実際の使い方」の表を本番の記録から作る（台帳 #688・読むだけ・LLM なし）
// 2026-11-30 作業員A（統括役の頼み）: 竹内さん本人（messages.staff_writer='takeuchi'・sure）の AIX の送信と手打ちの返信を「動き」とし、
//   動きの前の通（お客様の通の種類・こちらの前の通の種類・直前の AIX）と、30日以内にあった AIX（前提）を数える（app/lib/aix-usage-context.ts の決まった計算）。
//   申込へを押した後の動き（申込以降）とテストの会話は数えない。数だけを app/lib/aix-usage-context-learned.ts に書く（本文・名前・物件名は書かない）。
// 実行（22時〜翌8時・DB の全件読み）: npx tsx --env-file=.env.local scripts/learn-aix-usage-context.ts [--days=200] [--write]
import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { isTestConversation } from "../app/lib/test-conversations";
import { contextOf, buildUsageProfiles, OURS_KIND_VERSION, type Decision } from "../app/lib/aix-usage-context";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const P = (s: string) => Date.parse(s);
const DAY = 86_400_000;
export function nightOk(nowMs = Date.now()): boolean { const h = new Date(nowMs + 9 * 3600e3).getUTCHours(); return h >= 22 || h < 8; }

type Usage = { conversation_id: string; aix_type: string | null; line_message_id: string | null; created_at: string; sent_at: string | null };
type Msg = { conversation_id: string; sender: string; text: string | null; created_at: string; line_message_id: string | null; is_aix_generated: boolean | null; staff_writer: string | null; staff_writer_confidence: string | null };

async function main() {
  if (!nightOk()) { console.log("DB の全件読みは 22時〜翌8時だけ"); return; }
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  const days = Number(arg("days", "200")) || 200;
  const since = new Date(Date.now() - days * DAY).toISOString();
  async function pageAll<T>(table: string, cols: string, apply: (q: any) => any): Promise<T[]> { // eslint-disable-line @typescript-eslint/no-explicit-any
    const out: T[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await apply(sb.from(table).select(cols)).order("created_at", { ascending: true }).range(from, from + 999);
      if (error) throw new Error(`${table}: ${error.message}`);
      out.push(...((data ?? []) as T[]));
      if (!data || data.length < 1000) break;
    }
    return out;
  }
  const usages = (await pageAll<Usage>("aix_usage_logs", "conversation_id, aix_type, line_message_id, created_at, sent_at", (q) => q.gte("created_at", since))).filter((u) => u.conversation_id && u.aix_type && !isTestConversation(u.conversation_id));
  const msgs = (await pageAll<Msg>("messages", "conversation_id, sender, text, created_at, line_message_id, is_aix_generated, staff_writer, staff_writer_confidence", (q) => q.gte("created_at", new Date(P(since) - 30 * DAY).toISOString()))).filter((m) => !isTestConversation(m.conversation_id));
  const byConv = new Map<string, Msg[]>(); const byLm = new Map<string, Msg>();
  for (const m of msgs) { (byConv.get(m.conversation_id) ?? byConv.set(m.conversation_id, []).get(m.conversation_id)!).push(m); if (m.line_message_id) byLm.set(m.line_message_id, m); }
  const usesByConv = new Map<string, Usage[]>();
  for (const u of usages) (usesByConv.get(u.conversation_id) ?? usesByConv.set(u.conversation_id, []).get(u.conversation_id)!).push(u);
  const isTakeuchi = (m: Msg | undefined) => m?.staff_writer === "takeuchi" && m.staff_writer_confidence === "sure";

  const ds: Decision[] = [];
  let skippedPostApply = 0, noTurn = 0;
  const decide = (conv: string, at: string, action: string) => {
    const prior = (byConv.get(conv) ?? []).filter((x) => P(x.created_at) < P(at) - 1000);
    const li = prior.map((x) => x.sender).lastIndexOf("customer");
    if (li < 0 || P(at) - P(prior[li].created_at) > 3 * DAY) { noTurn++; return; }
    let i = li; const parts: string[] = [];
    while (i >= 0 && prior[i].sender === "customer") { parts.unshift(prior[i].text ?? ""); i--; }
    const custAt = prior[li].created_at;
    const uses = usesByConv.get(conv) ?? [];
    if (uses.some((u) => u.aix_type === "application_push" && P(u.created_at) < P(at) - 60_000 && P(at) - P(u.created_at) < 60 * DAY)) { skippedPostApply++; return; }
    const prevOurs = i >= 0 ? prior[i].text : null;
    const prevAix = [...uses].reverse().find((u) => P(u.created_at) < P(custAt) && P(custAt) - P(u.created_at) < 14 * DAY)?.aix_type ?? null;
    const priors = [...new Set(uses.filter((u) => P(u.created_at) < P(at) - 60_000 && P(at) - P(u.created_at) < 30 * DAY).map((u) => u.aix_type!))];
    ds.push({ action, ctx: contextOf({ customerText: parts.join("\n"), prevOursText: prevOurs, prevAix }), gapMin: Math.round((P(at) - P(custAt)) / 60_000), priors });
  };
  // AIX の送信（竹内さん本人）
  for (const u of usages) {
    const m = u.line_message_id ? byLm.get(u.line_message_id) : undefined;
    if (!isTakeuchi(m)) continue;
    decide(u.conversation_id, m!.created_at, u.aix_type!);
  }
  // 手打ちの返信（竹内さん本人・お客様の通の直後の1通目・AIX の文ではない）
  for (const [conv, list] of byConv) {
    for (let k = 1; k < list.length; k++) {
      const m = list[k];
      if (m.sender === "customer" || list[k - 1].sender !== "customer" || m.is_aix_generated || !isTakeuchi(m)) continue;
      if ((usesByConv.get(conv) ?? []).some((u) => Math.abs(P(u.created_at) - P(m.created_at)) < 10 * 60_000)) continue; // 同じ時に AIX があれば AIX の番
      decide(conv, m.created_at, "返信");
    }
  }
  const profiles = buildUsageProfiles(ds);
  const replies = ds.filter((d) => d.action === "返信").length;
  console.log(`竹内さんの動き ${ds.length}（AIX ${ds.length - replies}・返信 ${replies}）・申込以降で除いた ${skippedPostApply}・前のお客様の通が無い ${noTurn}・表にした AIX ${Object.keys(profiles).length}種`);
  for (const [k, p] of Object.entries(profiles)) console.log(`- ${k}: ${p.n}回・お客様 ${p.cust.map(([a, b]) => `${a}${Math.round(b * 100)}`).join("/")}・前提 ${p.priors.map(([a, b]) => `${a}${Math.round(b * 100)}`).join("/") || "なし"}・境目 ${p.neighbors.map((x) => `${x.ctx}(${x.n}):${Math.round(x.self * 100)}|${x.others.map(([a, b]) => `${a}${Math.round(b * 100)}`).join(",")}`).join(" ／ ")}`);
  if (process.argv.includes("--write")) {
    const genAt = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 16).replace("T", " ");
    const body = `// app/lib/aix-usage-context-learned.ts — 生成物（scripts/learn-aix-usage-context.ts が作る・手で直さない・台帳 #688）
// 作った時: ${genAt} JST・${days}日・竹内さん本人の動き ${ds.length}（AIX ${ds.length - replies}・返信 ${replies}）・申込以降とテストの会話は除く。数だけ（本文・名前・物件名は無い）
import type { UsageProfile } from "./aix-usage-context";

export const AIX_USAGE_CONTEXT_GENERATED_AT = "${genAt}";
/** 作った時の分け方の版（aix-usage-context.OURS_KIND_VERSION） */
export const AIX_USAGE_CONTEXT_KIND_VERSION = "${OURS_KIND_VERSION}";
export const AIX_USAGE_CONTEXT: Readonly<Record<string, UsageProfile>> = ${JSON.stringify(profiles, null, 1)};
`;
    writeFileSync(join(__dirname, "..", "app", "lib", "aix-usage-context-learned.ts"), body);
    console.log("書いた: app/lib/aix-usage-context-learned.ts");
  }
}
if (require.main === module) main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
