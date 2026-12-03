// scripts/exam-ledger-facts-set.ts — AIX_PROPERTY_FACTS_LEDGER（売上サポの行が無い物件オススメに台帳の設備の言葉）の効きを測る束を作る（読むだけ・LLM なし）
//
// 2026-12-03 作業員C（統括役の頼み）: 対象は物件オススメの送信のうち
//   ① 送った時刻の3日前までに同じ会話の property_pickups の行が0件 ② その押下の生成ログ（aix_generate_log）の property_details.ledger.lines に「設備:」の行がある
//   ③ aix_usage_logs.generated_text が取れる、の3つがそろう物（新しい順・--limit 件まで・軽い読み＝押下 1件ごとに数行）。
//   写すのは台帳の設備の行（設備・室内設備・共用設備・その他設備）だけ。所在地・号室・金額・名前は写さない。正解は送った文（maskPII・呼び名は YUMA）。
//   置き場は試験の取り置きの根（<倉庫の根>/.claude/exam-cache/ledger-facts-set-1203.json・倉庫に上げない）。報告は会話の頭8字だけ。
// 実行: npx tsx --env-file=.env.local scripts/exam-ledger-facts-set.ts [--days=20] [--limit=30] [--out=<名前.json>]
import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { maskPII } from "../app/lib/pii-mask";
import { piiValueSignal } from "../app/lib/test-pii-guard";
import { NO_LINE_TEST_CONVERSATIONS, YUMA_CONVERSATION_ID } from "../app/lib/test-conversations";

const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");
const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const DAYS = Number(arg("days", "20")), LIMIT = Number(arg("limit", "30"));
const OUT = join(examCacheRoot(), arg("out", "ledger-facts-set-1203.json"));
const EQ_LINE = /^\s*(?:設備|室内設備|共用設備|その他設備)\s*[:：]/;
const testIds = new Set<string>([YUMA_CONVERSATION_ID, ...NO_LINE_TEST_CONVERSATIONS.map((c) => c.id)]);

(async () => {
  const since = new Date(Date.now() - DAYS * 86400_000).toISOString();
  const { data: presses } = await sb.from("aix_usage_logs").select("id, conversation_id, created_at, generated_text")
    .eq("aix_type", "property_recommendation").gte("created_at", since).not("generated_text", "is", null)
    .order("created_at", { ascending: false }).limit(150);
  const items: Array<Record<string, unknown>> = [];
  const drops: Record<string, number> = {};
  const drop = (k: string) => { drops[k] = (drops[k] ?? 0) + 1; };
  for (const p of (presses ?? []) as Array<{ id: string; conversation_id: string; created_at: string; generated_text: string | null }>) {
    if (items.length >= LIMIT) break;
    if (testIds.has(p.conversation_id)) { drop("試験の会話"); continue; }
    const at = Date.parse(p.created_at);
    const { count } = await sb.from("property_pickups").select("id", { count: "exact", head: true }).eq("conversation_id", p.conversation_id)
      .gte("created_at", new Date(at - 3 * 86400_000).toISOString()).lte("created_at", p.created_at);
    if ((count ?? 0) > 0) { drop("売上サポの行あり"); continue; }
    const { data: g } = await sb.from("aix_generate_log").select("generated_at, property_details").eq("conversation_id", p.conversation_id).eq("action_type", "property_recommendation")
      .gte("generated_at", new Date(at - 60 * 60_000).toISOString()).lte("generated_at", new Date(at + 60_000).toISOString()).order("generated_at", { ascending: false }).limit(3);
    let eq: string[] = [];
    for (const r of (g ?? []) as Array<{ property_details?: { ledger?: { lines?: unknown } } | null }>) {
      const lines = Array.isArray(r.property_details?.ledger?.lines) ? (r.property_details!.ledger!.lines as unknown[]).map((l) => String(l ?? "")) : [];
      eq = lines.filter((l) => EQ_LINE.test(l)).map((l) => maskPII(l));
      if (eq.length) break;
    }
    if (!eq.length) { drop("台帳に設備の行なし"); continue; }
    const sent = maskPII(String(p.generated_text ?? "")).replace(/(?<=[、。！!？?・\s」）)】でとのしはがもにく可能な中])[^\s、。！!？?・「」『』（）()【】\n]{1,12}さん/g, "YUMAさん").replace(/^[^\n]{1,12}さん/, "YUMAさん");
    if (piiValueSignal(sent) || eq.some((l) => piiValueSignal(l))) { drop("個人の値"); continue; }
    items.push({ id: `lf${String(items.length + 1).padStart(3, "0")}`, conv8: p.conversation_id.slice(0, 8), pressId: p.id, at: p.created_at, eqLines: eq, sentText: sent });
  }
  writeFileSync(OUT, JSON.stringify({ made: new Date().toISOString(), days: DAYS, by: "作業員C", note: "台帳の設備の行だけ・正解は送った文（伏せ済み）", items }, null, 1));
  console.log(`束 ${items.length}件 → ${OUT}`);
  console.log(`外した: ${Object.entries(drops).map(([k, v]) => `${k} ${v}`).join("・") || "なし"}`);
  console.log(`会話: ${items.map((i) => i.conv8).join(" ")}`);
})().catch((e) => { console.error(e); process.exit(1); });
