// scripts/audit-await-customer-promise.ts — お客様の材料待ちの確認の約束（台帳 #976・LEDGER_AWAIT_CUSTOMER_PROMISE）の線を実データで確かめる（読むだけ）
//   直近 N日のスタッフの手打ちの文のうち、
//     A: 新しい網（findAwaitCustomerConfirm）に当たる文 → 全部並べて目で読む（誤って約束にする物が0か）。その後の流れ（お客様が材料を送ったか・
//        スタッフが確認の結果を送ったか＝約束を果たしたか）も添える
//     B: 材料の条件付き（〜いただけましたら・頂き次第）＋確認の言い方があるのに A に当たらない文 → 取りこぼしの候補
//   ※ 昼（9〜22時）は流さない（DB の重い読み）。実行: npx tsx --env-file=.env.local scripts/audit-await-customer-promise.ts [--days=90]
import { createClient } from "@supabase/supabase-js";
import { isTestConversation } from "../app/lib/test-conversations";
import { findAwaitCustomerConfirm, customerMaterialArrived } from "../app/lib/await-customer-promise";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
const sp = (s: string) => s.split(/\n|(?<=[。！!？?])/).map((x) => x.trim()).filter(Boolean);
const COND_RE = /(?:頂け|いただけ)(?:ましたら|たら|れば)|(?:頂|いただ)き次第/;
const DECL_RE = /(?:確認|お調べ|問い合わせ)(?:させて(?:頂|いただ)き|いたし|致し)ます/;
const NAME_RE = /[^\s、。！!]{1,12}(?:さん|様)/g; // 表示の時だけ伏せる

(async () => {
  const h = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", hourCycle: "h23" }).format(new Date()));
  if (h >= 9 && h < 22 && !process.argv.includes("--day-ok")) { console.log("昼（9〜22時）は流さない（DB の重い読み）"); return; }
  const since = new Date(Date.now() - Number(arg("days", "90")) * 86_400_000).toISOString();
  type M = { conversation_id: string; sender: string; created_at: string; text: string | null; is_aix_generated: boolean | null };
  const cand: M[] = [];
  for (let from = 0; from < 400_000; from += 1000) {
    const { data, error } = await sb.from("messages").select("conversation_id, sender, created_at, text, is_aix_generated")
      .eq("sender", "staff").gte("created_at", since).or("text.ilike.%いただけ%,text.ilike.%頂け%,text.ilike.%次第%").order("created_at").range(from, from + 999);
    if (error) throw error;
    if (!data?.length) break;
    cand.push(...(data as M[]).filter((m) => !m.is_aix_generated && !isTestConversation(m.conversation_id)));
    if (data.length < 1000) break;
  }
  let nA = 0, nB = 0, aMat = 0, aDone = 0;
  const bLines: string[] = [];
  for (const m of cand) {
    const text = String(m.text ?? "");
    const ss = sp(text);
    const a = findAwaitCustomerConfirm(ss);
    if (a) {
      nA++;
      const { data: after } = await sb.from("messages").select("sender, created_at, text, is_aix_generated").eq("conversation_id", m.conversation_id)
        .gt("created_at", m.created_at).order("created_at").limit(12);
      const mat = (after ?? []).find((x) => x.sender === "customer" && customerMaterialArrived(x.text));
      const done = (after ?? []).find((x) => x.sender === "staff" && (x.is_aix_generated || /確認させて(?:頂|いただ)きました|募集中|募集終了|室内イメージ/.test(String(x.text ?? ""))));
      if (mat) aMat++;
      if (done) aDone++;
      const firstCust = (after ?? []).find((x) => x.sender === "customer");
      console.log(`A ${m.conversation_id.slice(0, 8)} ${m.created_at.slice(0, 16)} 材料=${a.what}｜「${a.sentence.replace(NAME_RE, "〇〇さん").slice(0, 70)}」→ 客「${String(firstCust?.text ?? "（なし）").replace(/\n/g, " ").slice(0, 30)}」・材料 ${mat ? "届いた" : "無し"}・果たした ${done ? "○" : "－"}`);
      continue;
    }
    const s = ss.find((x) => COND_RE.test(x) && DECL_RE.test(x));
    if (s) { nB++; if (bLines.length < 60) bLines.push(`B ${m.conversation_id.slice(0, 8)} ${m.created_at.slice(0, 16)}｜「${s.replace(NAME_RE, "〇〇さん").slice(0, 80)}」`); }
  }
  console.log(bLines.join("\n"));
  console.log(`\n読んだ候補の文 ${cand.length}・A（材料待ちの約束と読む）${nA}（その後お客様が材料を送った ${aMat}・スタッフが果たした ${aDone}）・B（条件付き＋確認なのに A でない）${nB}`);
})();
