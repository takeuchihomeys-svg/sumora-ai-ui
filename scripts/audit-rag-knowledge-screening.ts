// scripts/audit-rag-knowledge-screening.ts — RAG_KNOWLEDGE_SKIP_SCREENING を本番の番に当てると、ブレインの【関連ナレッジ】から消える番を数える（読むだけ・LLM なし・費用 0）
// 2026-12-12 作業員R3（統括役の頼み・q175）。
//   読む物: line_watch_turns.materials.brain.knIds（その番に実際に入ったナレッジの id の頭8字）・ai_reply_knowledge・その会話のお客様の文（今の番まで）
//   数える物: ①ナレッジの入った番 ②お客様が網に当たる事を書いている番（外さない）③外れる行のある番と行
//            ④悪くなる恐れの番＝外れる行があり、スタッフのその番の送信（staff_texts）が網に当たる（審査の話をしていた＝型が役に立ったかも）
//   出力は会話の id の頭8字・ナレッジの id の頭8字と題の頭だけ（お客様の文は出さない）
// 実行（夜）: npx tsx --env-file=.env.local scripts/audit-rag-knowledge-screening.ts [--days=30]
import { createClient } from "@supabase/supabase-js";
import { dropScreeningKnowledge, knowledgeLineForNet, customerRaisedScreening } from "../app/lib/rag-knowledge-screening";
import { screeningSensitiveSignal } from "../app/lib/screening-sensitive";
import { isTestConversation } from "../app/lib/test-conversations";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const DAYS = Math.max(1, Number(arg("days", "30")) || 30);
/** 悪くなる恐れの線を広く: スタッフがその番に審査・保証の話をした（網の語でなくても） */
const SCREEN_TALK = /審査|保証会社|保証人|名義/;
type Kn = { id: string; title: string | null; content: string | null; category: string | null; conversation_state: string | null };

async function main() {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");
  const from = new Date(Date.now() - DAYS * 86400_000).toISOString();
  const turns: Array<{ conversation_id: string; customer_turn_at: string | null; created_at: string; staff_texts: unknown; materials: any }> = []; // eslint-disable-line @typescript-eslint/no-explicit-any
  for (let off = 0; ; off += 500) {
    const { data, error } = await sb.from("line_watch_turns").select("conversation_id, customer_turn_at, created_at, staff_texts, materials").gte("created_at", from).order("created_at").range(off, off + 499);
    if (error) throw new Error(error.message);
    turns.push(...((data ?? []) as typeof turns).filter((t) => !isTestConversation(t.conversation_id)));
    if ((data ?? []).length < 500) break;
  }
  const idsOf = (t: (typeof turns)[number]): string[] => { const k = t.materials?.brain?.knIds; const a = Array.isArray(k?.ids) ? k.ids : Array.isArray(k) ? k : []; return a.map((x: unknown) => String(x).slice(0, 8)); };
  const withKn = turns.filter((t) => idsOf(t).length);
  const need = new Set(withKn.flatMap(idsOf));
  const kn = new Map<string, Kn>();
  for (let off = 0; ; off += 1000) {
    const { data, error } = await sb.from("ai_reply_knowledge").select("id, title, content, category, conversation_state").order("id").range(off, off + 999);
    if (error) throw new Error(error.message);
    for (const r of (data ?? []) as Kn[]) if (need.has(r.id.slice(0, 8))) kn.set(r.id.slice(0, 8), r);
    if ((data ?? []).length < 1000) break;
  }
  const hitIds = [...kn.values()].filter((k) => screeningSensitiveSignal(knowledgeLineForNet(k))).map((k) => k.id.slice(0, 8));
  const convs = [...new Set(withKn.map((t) => t.conversation_id))];
  const custMsgs = new Map<string, Array<{ at: string; text: string | null }>>();
  for (let i = 0; i < convs.length; i += 40) {
    for (let off = 0; ; off += 1000) {
      const { data, error } = await sb.from("messages").select("conversation_id, created_at, text").in("conversation_id", convs.slice(i, i + 40)).eq("sender", "customer").order("created_at").range(off, off + 999);
      if (error) throw new Error(error.message);
      for (const m of (data ?? []) as Array<{ conversation_id: string; created_at: string; text: string | null }>) { if (!custMsgs.has(m.conversation_id)) custMsgs.set(m.conversation_id, []); custMsgs.get(m.conversation_id)!.push({ at: m.created_at, text: m.text }); }
      if ((data ?? []).length < 1000) break;
    }
  }
  let raised = 0, lose = 0, risky = 0; const loseRows = new Map<string, number>(); const ex: string[] = [];
  for (const t of withKn) {
    const until = t.customer_turn_at ?? t.created_at;
    const texts = (custMsgs.get(t.conversation_id) ?? []).filter((m) => m.at <= until).map((m) => m.text);
    const used = idsOf(t).map((id) => kn.get(id)).filter((k): k is Kn => !!k);
    if (customerRaisedScreening(texts)) { if (used.some((k) => hitIds.includes(k.id.slice(0, 8)))) raised++; continue; }
    const kept = dropScreeningKnowledge(used, texts, true);
    if (kept.length === used.length) continue;
    lose++;
    const gone = used.filter((k) => !kept.includes(k));
    for (const g of gone) loseRows.set(g.id.slice(0, 8), (loseRows.get(g.id.slice(0, 8)) ?? 0) + 1);
    const staff = typeof t.staff_texts === "string" ? t.staff_texts : JSON.stringify(t.staff_texts ?? ""); // 物の配列でも中の文を見る
    const r = !!screeningSensitiveSignal(staff) || SCREEN_TALK.test(staff);
    if (r) risky++;
    ex.push(`${t.conversation_id.slice(0, 8)} ${until.slice(0, 16)} 外れる=${gone.map((g) => g.id.slice(0, 8)).join(",")}${r ? " ⚠スタッフの送信が審査・保証の話" : ""}`);
  }
  console.log(`=== RAG_KNOWLEDGE_SKIP_SCREENING の当て（直近${DAYS}日・本番・番 ${turns.length}）===`);
  console.log(`ナレッジの入った番 ${withKn.length}・使われたナレッジ ${kn.size}行のうち網に当たる ${hitIds.length}行`);
  console.log(`網に当たる行が入った番のうち お客様が審査の事情を書いている（外さない）${raised}番`);
  console.log(`外れる行のある番 ${lose}・そのうちスタッフのその番の送信が審査・保証会社・保証人・名義の話か網に当たる（悪くなる恐れ）${risky}番`);
  for (const [id, c] of [...loseRows].sort((a, b) => b[1] - a[1])) { const k = kn.get(id)!; console.log(`  行 ${id} ×${c} [${k.category ?? "-"}/${k.conversation_state ?? "-"}] ${(k.title ?? "").slice(0, 30)}（当たる語: ${screeningSensitiveSignal(knowledgeLineForNet(k))?.word}）`); }
  for (const e of ex) console.log(`  ${e}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
