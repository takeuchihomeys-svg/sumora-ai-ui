// scripts/audit-estimate-second-appeal-count.ts — 見積書の2通目の推す点の数の出口（ESTIMATE_SECOND_APPEAL_COUNT）を本番の実送信に当てる（読むだけ・LLM なし・書かない）
//   2026-12-12 作業員R3（台帳 #120・統括役の案A）: スタッフが送った見積書の2通目で「作り直させる」通が何通あるか（誤った作り直しが0になる線か）を数え、
//   当たった通は目で読めるように本文を出す（名前は伏せ・会話は頭8文字）。営業時間（9〜22時）は流さない。
// 実行: npx tsx --env-file=.env.local scripts/audit-estimate-second-appeal-count.ts [--days=30] [--show=20]
import { createClient } from "@supabase/supabase-js";
import { checkEstimateSecondAppealCount } from "../app/lib/estimate-second-appeal-count";
import { isEstimateCard } from "../app/lib/estimate-second-message";

const arg = (k: string, d: string) => (process.argv.find((a) => a.startsWith(`--${k}=`)) ?? `--${k}=${d}`).split("=")[1];
const DAYS = Number(arg("days", "30"));
const SHOW = Number(arg("show", "20"));
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");
type Msg = { conversation_id: string; sender: string; text: string | null; created_at: string };

(async () => {
  const jst = new Date(Date.now() + 9 * 3600_000).getUTCHours();
  if (jst >= 9 && jst < 22 && !process.argv.includes("--anytime")) { console.error("営業時間（9〜22時 JST）は流さない"); process.exit(2); }
  const from = new Date(Date.now() - DAYS * 86_400_000).toISOString();
  const { data: logs, error } = await sb.from("aix_usage_logs").select("conversation_id, sent_at").eq("aix_type", "estimate_sheet").not("sent_at", "is", null).gte("sent_at", from).limit(2000);
  if (error) throw error;
  const hist: Record<number, number> = {};
  const over: Array<{ conv: string; at: string; n: number; text: string }> = [];
  let seen = 0;
  for (const l of logs ?? []) {
    const t0 = Date.parse(String(l.sent_at));
    const { data: ms } = await sb.from("messages").select("conversation_id, sender, text, created_at").eq("conversation_id", l.conversation_id)
      .gte("created_at", new Date(t0 - 60_000).toISOString()).lte("created_at", new Date(t0 + 10 * 60_000).toISOString()).order("created_at").limit(20);
    const staff = ((ms ?? []) as Msg[]).filter((m) => m.sender === "staff" && m.text && !/^\s*\[(?:画像|動画)\]/.test(m.text));
    const first = staff.find((m) => isEstimateCard(m.text)) ?? null;
    const second = staff.find((m) => m !== first && !isEstimateCard(m.text) && Date.parse(m.created_at) >= t0 - 60_000);
    if (!second?.text) continue;
    seen++;
    const c = checkEstimateSecondAppealCount(second.text, first?.text ?? null, {});
    hist[c.n] = (hist[c.n] ?? 0) + 1;
    if (c.over) over.push({ conv: String(l.conversation_id).slice(0, 8), at: second.created_at.slice(5, 16), n: c.n, text: second.text.replace(/[^\s、。！!]{1,10}(?:さん|様)/g, "〇〇さん").replace(/\s+/g, " ").slice(0, 200) });
  }
  console.log(`見積書 AIX ${logs?.length ?? 0} 回・2通目を見つけた ${seen} 通（${DAYS}日）`);
  console.log(`推す点の数の分かれ: ${Object.entries(hist).sort((a, b) => Number(a[0]) - Number(b[0])).map(([k, v]) => `${k}個 ${v}`).join("・")}`);
  console.log(`作り直させる通（上限 2＋1 を超える）: ${over.length}（誤った作り直しかは下の本文を目で読む）`);
  for (const o of over.slice(0, SHOW)) console.log(`  ${o.conv} ${o.at} ${o.n}個 「${o.text}」`);
})().catch((e) => { console.error(e); process.exit(1); });
