// scripts/audit-night-checks-1130.ts — 11/30 の晩の本番の確かめ2本（読むだけ・LLM なし・22時〜翌8時だけ・数と id8 だけを出す）
// 2026-11-30 作業員A（統括役の決め）
//   --check=floor : #657 ② 御見積書の後にこちらが新しい物件を送った後、お客様の次の番で竹内さん本人が最初に何をしたか
//                   （提案中に戻った側＝見積より前の駅の一手／見積の床のまま＝見積から先の駅の一手）。過半数が前なら ② を入れる
//   --check=other : q102 お客様の「他にありますか」の類の番で、竹内さん本人の塊が 左右／左だけ／右だけ／返信 のどれか（過半数が左右なら材料の1行の案）
// 実行: npx tsx --env-file=.env.local scripts/audit-night-checks-1130.ts --check=floor|other [--days=120]
import { createClient } from "@supabase/supabase-js";
import { isTestConversation } from "../app/lib/test-conversations";
import { floorResetSideOf, sendsAfterEstimate, isOtherAsk, otherAskActOf } from "./lib/night-checks-1130";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const P = (s: string) => Date.parse(s);
export function nightOk(nowMs = Date.now()): boolean { const h = new Date(nowMs + 9 * 3600e3).getUTCHours(); return h >= 22 || h < 8; }
type M = { conversation_id: string; sender: string; text: string | null; created_at: string; staff_writer: string | null; staff_writer_confidence: string | null };
type U = { conversation_id: string; aix_type: string | null; created_at: string };

async function main() {
  if (!nightOk()) { console.log("DB の全件読みは 22時〜翌8時だけ"); return; }
  const check = arg("check"); if (check !== "floor" && check !== "other") { console.log("--check=floor か --check=other"); return; }
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  const since = new Date(Date.now() - (Number(arg("days", "120")) || 120) * 864e5).toISOString();
  async function pageAll<T>(table: string, cols: string): Promise<T[]> {
    const out: T[] = [];
    for (let f = 0; ; f += 1000) { const { data, error } = await sb.from(table).select(cols).gte("created_at", since).order("created_at").range(f, f + 999); if (error) throw new Error(`${table}: ${error.message}`); out.push(...((data ?? []) as T[])); if (!data || data.length < 1000) break; }
    return out;
  }
  const msgs = (await pageAll<M>("messages", "conversation_id, sender, text, created_at, staff_writer, staff_writer_confidence")).filter((m) => !isTestConversation(m.conversation_id));
  const uses = (await pageAll<U>("aix_usage_logs", "conversation_id, aix_type, created_at")).filter((u) => u.aix_type && !isTestConversation(u.conversation_id));
  const byConv = new Map<string, M[]>(); for (const m of msgs) (byConv.get(m.conversation_id) ?? byConv.set(m.conversation_id, []).get(m.conversation_id)!).push(m);
  const usesBy = new Map<string, U[]>(); for (const u of uses) (usesBy.get(u.conversation_id) ?? usesBy.set(u.conversation_id, []).get(u.conversation_id)!).push(u);
  const postApply = (conv: string, at: number) => (usesBy.get(conv) ?? []).some((u) => u.aix_type === "application_push" && P(u.created_at) < at);
  /** お客様の通（at 以降の最初）の後のこちらの塊: 書き手が竹内さん本人か・塊の AIX の種類 */
  const blockAfter = (conv: string, custIdx: number) => {
    const list = byConv.get(conv)!; let k = custIdx; while (k < list.length && list[k].sender === "customer") k++;
    if (k >= list.length) return null;
    const first = list[k]; if (!(first.staff_writer === "takeuchi" && first.staff_writer_confidence === "sure")) return null;
    const start = P(list[custIdx].created_at); let e = k; while (e < list.length && list[e].sender !== "customer") e++;
    const end = e < list.length ? P(list[e].created_at) : Infinity;
    return (usesBy.get(conv) ?? []).filter((u) => P(u.created_at) >= start && P(u.created_at) < end).map((u) => u.aix_type!);
  };
  const tally = new Map<string, string[]>(); const add = (k: string, c: string) => tally.set(k, [...(tally.get(k) ?? []), c.slice(0, 8)]);
  if (check === "floor") {
    for (const [conv, us] of usesBy) {
      const list = byConv.get(conv); if (!list) continue;
      for (const at of sendsAfterEstimate(us.map((u) => ({ aix_type: u.aix_type!, at: u.created_at })))) {
        if (postApply(conv, P(at))) continue;
        const ci = list.findIndex((m) => m.sender === "customer" && P(m.created_at) > P(at) && P(m.created_at) - P(at) < 7 * 864e5);
        if (ci < 0) continue;
        const b = blockAfter(conv, ci); if (!b) continue;
        add(floorResetSideOf(b[0] ?? null), conv);
      }
    }
    console.log("#657 ② 御見積書の後に新しい物件を送った後の、竹内さん本人の次の一手（提案中に戻った側か）:");
  } else {
    for (const [conv, list] of byConv) {
      for (let i = 0; i < list.length; i++) {
        const m = list[i]; if (m.sender !== "customer" || !isOtherAsk(m.text)) continue;
        if (i + 1 < list.length && list[i + 1].sender === "customer") continue; // 束の最後の通で見る
        if (postApply(conv, P(m.created_at))) continue;
        if (!(usesBy.get(conv) ?? []).some((u) => (u.aix_type === "property_send" || u.aix_type === "property_recommendation") && P(u.created_at) < P(m.created_at))) continue; // 物件を送った後だけ
        let s = i; while (s > 0 && list[s - 1].sender === "customer") s--;
        const b = blockAfter(conv, s); if (!b) continue;
        add(otherAskActOf(b), conv);
      }
    }
    console.log("q102 「他にありますか」の類の番の竹内さん本人の一手:");
  }
  const total = [...tally.values()].reduce((a, b) => a + b.length, 0);
  for (const [k, cs] of [...tally].sort((a, b) => b[1].length - a[1].length)) console.log(`- ${k}: ${cs.length}（${total ? Math.round((cs.length / total) * 100) : 0}%・会話 ${new Set(cs).size}・${[...new Set(cs)].slice(0, 6).join(",")}）`);
  console.log(`計 ${total}`);
  // 2026-11-30: 朝の1枚（scripts/morning-a-digest.ts）が読む json
  const json = arg("json"); if (json) { const { writeFileSync } = await import("node:fs"); writeFileSync(json, JSON.stringify({ builtAt: new Date().toISOString(), kind: `night-${check}`, total, tally: Object.fromEntries([...tally].map(([k, cs]) => [k, cs.length])) })); console.log(`書いた: ${json}`); }
}
if (require.main === module) main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
