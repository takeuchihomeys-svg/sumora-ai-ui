// scripts/count-ack-head-addon.ts — 了承の頭＋条件の言い足しの番（q567 の形）が実送信にどれだけあるかと、スタッフの最初の手（読むだけ・LLM なし・DB に書かない）
// 2026-12-09 作業員F（統括役の頼み・ACK_HEAD_ADDON_ASK）。
//   お客様の発言を ack-head-addon-ask.ackHeadAddOnOf で絞る（1通の中の頭＋言い足し・または了承だけの1通の直後の同じ番の言い足しの1通）→
//   次のスタッフの手（6時間以内・次のお客様の発言まで）を 聞き返し（？・でしょうか）／探す約束（ピックアップ・お探し）／受けだけ／AIX に分ける。
//   その番のブレインの判断（brain_decision_logs の一番近い行）も並べる。会話 id は頭8字・本文は伏せた先頭だけ。YUMA などテストの会話は外す。
//   昼（9〜22時 JST）は --days=3 まで（--daytime-ok で越える）。
// 使い方: npx tsx --env-file=.env.local scripts/count-ack-head-addon.ts [--days=90] [--show] [--json=<out>]
import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { ackHeadAddOnOf } from "../app/lib/ack-head-addon-ask";
import { isTestConversation } from "../app/lib/test-conversations";
import { maskExamText } from "./lib/brain-exam-mask";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const days = Number(arg("days", "90"));
const SHOW = process.argv.includes("--show");
const hourJst = (new Date().getUTCHours() + 9) % 24;
if (hourJst >= 9 && hourJst < 22 && days > 3 && !process.argv.includes("--daytime-ok")) {
  console.error(`昼（JST ${hourJst}時）は --days=3 まで（重い読みは22時以降）`); process.exit(1);
}
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
type Msg = { conversation_id: string; sender: string; text: string | null; created_at: string; is_aix_generated: boolean | null };

/** スタッフの最初の手の分け方 */
export function staffMoveOf(ms: ReadonlyArray<{ text: string | null; is_aix_generated: boolean | null }>): "aix" | "ask_back" | "pickup_promise" | "receive" | "none" {
  if (!ms.length) return "none";
  if (ms[0].is_aix_generated || /^\s*\[画像\]/.test(ms[0].text ?? "")) return "aix";
  const t = ms.filter((m) => !m.is_aix_generated).map((m) => m.text ?? "").join("\n");
  if (/[?？]|でしょうか|ますか/.test(t)) return "ask_back";
  if (/ピックアップ|お探し|探させて|お送りさせて/.test(t)) return "pickup_promise";
  return "receive";
}

async function main() {
  const since = new Date(Date.now() - days * 86400_000).toISOString();
  const cands: Msg[] = [];
  // 希望の言い方がある通だけ読む（全件は読まない）
  for (const pat of ["%がいい%", "%が良い%", "%希望%", "%欲しい%", "%ほしい%", "%だと嬉しい%"]) {
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sb.from("messages").select("conversation_id, sender, text, created_at, is_aix_generated")
        .eq("sender", "customer").gte("created_at", since).ilike("text", pat).order("created_at", { ascending: true }).range(from, from + 999);
      if (error) throw error;
      cands.push(...(data as Msg[]));
      if (!data || data.length < 1000) break;
    }
  }
  const seen = new Set<string>();
  const out: Array<Record<string, unknown>> = [];
  for (const c of cands) {
    const key = `${c.conversation_id}|${c.created_at}`;
    if (seen.has(key) || isTestConversation(c.conversation_id)) continue;
    seen.add(key);
    const t0 = Date.parse(c.created_at);
    // 同じ番の前の通（30分以内・こちらの送信を挟まない）を足して1つの番にする
    const { data: around } = await sb.from("messages").select("conversation_id, sender, text, created_at, is_aix_generated").eq("conversation_id", c.conversation_id)
      .gte("created_at", new Date(t0 - 30 * 60_000).toISOString()).lte("created_at", new Date(t0 + 6 * 3600_000).toISOString()).order("created_at", { ascending: true }).limit(60);
    const ms = (around ?? []) as Msg[];
    const idx = ms.findIndex((m) => m.created_at === c.created_at && m.sender === "customer");
    if (idx < 0) continue;
    let s = idx; while (s - 1 >= 0 && ms[s - 1].sender === "customer") s--;
    const turnText = ms.slice(s, idx + 1).map((m) => m.text ?? "").join("\n");
    const d = ackHeadAddOnOf(turnText);
    if (!d) continue;
    const after = ms.slice(idx + 1);
    const nextCust = after.findIndex((m) => m.sender === "customer");
    const staff = (nextCust < 0 ? after : after.slice(0, nextCust)).filter((m) => m.sender !== "customer");
    const move = staffMoveOf(staff);
    const { data: brain } = await sb.from("brain_decision_logs").select("suggested_action, suggested_reply_mode, decision_source").eq("conversation_id", c.conversation_id)
      .gte("created_at", c.created_at).lte("created_at", new Date(t0 + 3 * 3600_000).toISOString()).order("created_at", { ascending: true }).limit(1);
    const b = (brain as Array<{ suggested_action: string | null; suggested_reply_mode: string | null; decision_source: string | null }> | null)?.[0] ?? null;
    out.push({
      conv: c.conversation_id.slice(0, 8), at: c.created_at, move,
      brain: b ? `${b.suggested_reply_mode ?? "?"}/${b.suggested_action ?? "-"}（${b.decision_source ?? "-"}）` : null,
      customer: maskExamText(turnText, null).slice(0, 120),
      staff: staff.slice(0, 2).map((m) => `${m.is_aix_generated ? "【AIX】" : ""}${maskExamText(String(m.text ?? ""), null).slice(0, 100)}`),
    });
  }
  const by: Record<string, number> = {};
  for (const r of out) by[String(r.move)] = (by[String(r.move)] ?? 0) + 1;
  if (SHOW) for (const r of out) console.log(`${r.conv} ${r.at} ${r.move} brain=${r.brain}\n  客: ${String(r.customer).replace(/\s+/g, " ")}\n  ${(r.staff as string[]).map((x) => x.replace(/\s+/g, " ")).join("\n  ")}`);
  console.log(`\n候補 ${cands.length} → 了承の頭＋条件の言い足しの番 ${out.length}（会話 ${new Set(out.map((r) => r.conv)).size}）`);
  console.log(`スタッフの最初の手: ${Object.entries(by).map(([k, v]) => `${k} ${v}`).join("・")}`);
  const j = arg("json"); if (j) writeFileSync(j, JSON.stringify(out, null, 1));
}
main().catch((e) => { console.error(e); process.exit(1); });
