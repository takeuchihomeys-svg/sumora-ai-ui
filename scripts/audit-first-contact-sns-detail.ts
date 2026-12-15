// scripts/audit-first-contact-sns-detail.ts — FIRST_CONTACT_SNS_DETAIL_CHECK の当て（読むだけ・LLM なし・書かない）
// 2026-12-15 作業員W1（統括役の頼み）: 直近の初回の判断（decision_source が guard:first_contact で始まる番）のうち、
//   お客様の文だけで物件の詳細を求めた番（first-contact-sns-detail.isFirstContactSnsDetailAsk）を、
//   条件ヒアリングが残る形（guard:first_contact+keep_hearing＝FIRST_CONTACT_KEEP_HEARING・FIRST_CONTACT_HEARING_FROM_REPLY の後もここに入る）と
//   そうでない形（guard:first_contact）に分けて数える。スタッフの実際の AIX（actual_aix_type）も並べる。
// 実行: npx tsx --env-file=.env.local scripts/audit-first-contact-sns-detail.ts [--days=30]
//   ⚠ 本番 DB の読み＝夜だけ（22〜8時）。--anytime で外す
import { createClient } from "@supabase/supabase-js";
import { isFirstContactSnsDetailAsk } from "../app/lib/first-contact-sns-detail";
import { isConditionFormMessage } from "../app/lib/reply-context";
import { TEST_CONVERSATION_IDS } from "../app/lib/test-conversations";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const DAYS = Number(arg("days", "30"));
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, (process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)!);
const mask = (s: string) => s.replace(/[^\s、。！!]{1,10}(?:さん|様)/g, "〇〇さん").replace(/https?:\/\/\S+/g, "<URL>").replace(/0\d{1,3}-?\d{2,4}-?\d{3,4}/g, "<番号>").replace(/\s+/g, " ");

(async () => {
  const jst = new Date(Date.now() + 9 * 3600_000).getUTCHours();
  if (jst >= 9 && jst < 22 && !process.argv.includes("--anytime")) { console.error("営業時間（9〜22時 JST）は流さない"); process.exit(2); }
  const since = new Date(Date.now() - DAYS * 864e5).toISOString();
  type Row = { conversation_id: string; created_at: string; decision_source: string | null; actual_aix_type: string | null };
  const rows: Row[] = [];
  for (let off = 0; ; off += 1000) {
    const { data, error } = await sb.from("brain_decision_logs").select("conversation_id, created_at, decision_source, actual_aix_type").gte("created_at", since).like("decision_source", "guard:first_contact%").order("created_at").range(off, off + 999);
    if (error) throw error;
    rows.push(...((data ?? []) as Row[])); if ((data ?? []).length < 1000) break;
  }
  const test = new Set(TEST_CONVERSATION_IDS);
  const seen = new Set<string>();
  const tally: Record<string, { n: number; hit: number; acts: Record<string, number>; list: string[] }> = {};
  for (const r of rows) {
    if (test.has(r.conversation_id)) continue;
    const key = `${r.conversation_id}|${r.created_at.slice(0, 16)}`; if (seen.has(key)) continue; seen.add(key);
    const { data: ms } = await sb.from("messages").select("sender, text, created_at").eq("conversation_id", r.conversation_id).lte("created_at", new Date(Date.parse(r.created_at) + 1000).toISOString()).order("created_at", { ascending: false }).limit(30);
    const msgs = ((ms ?? []) as Array<{ sender: string; text: string | null }>);
    const cust = msgs.filter((m) => m.sender === "customer").map((m) => m.text ?? "");
    const form = cust.some((t) => isConditionFormMessage(t));
    const kind = (r.decision_source ?? "").includes("keep_hearing") ? "条件ヒアリングが残る（keep_hearing）" : "guard:first_contact";
    tally[kind] ??= { n: 0, hit: 0, acts: {}, list: [] };
    const x = tally[kind]; x.n++;
    if (!isFirstContactSnsDetailAsk(cust, form)) continue;
    x.hit++; const act = r.actual_aix_type ?? "返信"; x.acts[act] = (x.acts[act] ?? 0) + 1;
    x.list.push(`  ${r.conversation_id.slice(0, 8)} ${r.created_at.slice(5, 16)} 実→${act} 客「${mask(cust.slice().reverse().join(" ／ ")).slice(0, 120)}」`);
  }
  console.log(`初回の判断（${DAYS}日・guard:first_contact で始まる ${rows.length} 行・重なりを除いた番 ${seen.size}）のうち、文だけで物件の詳細を求めた番:`);
  for (const [k, v] of Object.entries(tally)) {
    console.log(`${k}: 初回の番 ${v.n}・物件の詳細の依頼 ${v.hit}・実際: ${Object.entries(v.acts).map(([a, n]) => `${a} ${n}`).join("・") || "—"}`);
    if (v.list.length) console.log(v.list.join("\n"));
  }
})().catch((e) => { console.error(e); process.exit(1); });
