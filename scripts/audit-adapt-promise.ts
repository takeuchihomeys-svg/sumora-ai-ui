// scripts/audit-adapt-promise.ts — AIX【物件確認した】の下書きに「引き続き〜ピックアップ／探してお送り」の約束が入った割合と、スタッフが消した割合（読むだけ・LLM なし）
//
// 2026-12-16 作業員W1（統括役の頼み・根本の③「古い指示が後の判断を上書き」の型）:
//   10/01 に物件なかった の定型から「引き続き〜ピックアップしてお送りさせて頂きます」を外した（スタッフが68%消す・scripts/audit-check-result-lines.ts）。
//   ところが会話を合わせる道（adaptMessageToConversation）の言い直しが、同じ約束を足したり外したりしていた（#827 の試験 1b08bf79・e0ac64a9・872b13c9）。
//   1通でなく全件で数える: 30日の下書き（aix_generate_log）と実送信の組（scripts/aix-pairs.ts）で、
//   ① 定型（物件なかった）の下書きのうち約束が入った割合 ② 約束の入った下書きをスタッフが消した割合 ③ 約束の無い下書きにスタッフが足した割合
// 実行（重い全件読み＝夜だけ）: npx tsx --env-file=.env.local scripts/audit-adapt-promise.ts [--days=30] [--show=8]
import { createClient } from "@supabase/supabase-js";
import { loadAixPairs, pageAll } from "./aix-pairs";
import { isTestConversation } from "../app/lib/test-conversations";
import { hasPickupPromise, UNAVAILABLE_TEMPLATE_RE } from "../app/lib/adapt-promise";

const arg = (k: string, d: string) => (process.argv.find((a) => a.startsWith(`--${k}=`)) ?? `--${k}=${d}`).split("=").slice(1).join("=");
const DAYS = Number(arg("days", "30")), SHOW = Number(arg("show", "8"));
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");
const mask = (t: string) => t.replace(/[^\s、。！!\n]{1,10}(さん|様)/g, "〈名〉$1").replace(/\n/g, " ⏎ ");
const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : "-");

(async () => {
  const since = new Date(Date.now() - DAYS * 86400_000).toISOString();
  // ① 下書き（送ったかどうかに関係なく・テストの会話は除く）
  const gens = (await pageAll<{ conversation_id: string | null; generated_text: string | null; created_at: string }>((a, b) =>
    sb.from("aix_generate_log").select("conversation_id, generated_text, created_at").eq("action_type", "property_check_result").gte("created_at", since).order("created_at").range(a, b)))
    .filter((g) => g.generated_text && !isTestConversation(g.conversation_id ?? ""));
  const tpl = gens.filter((g) => UNAVAILABLE_TEMPLATE_RE.test(g.generated_text!));
  const tplP = tpl.filter((g) => hasPickupPromise(g.generated_text!));
  const other = gens.filter((g) => !UNAVAILABLE_TEMPLATE_RE.test(g.generated_text!));
  const otherP = other.filter((g) => hasPickupPromise(g.generated_text!));
  console.log(`=== AIX 物件確認した の下書き ${DAYS}日（${since.slice(0, 10)}〜）: ${gens.length}通 ===`);
  console.log(`  物件なかった の定型の下書き ${tpl.length}通 → 約束入り ${tplP.length}（${pct(tplP.length, tpl.length)}）`);
  console.log(`  それ以外の下書き ${other.length}通 → 約束入り ${otherP.length}（${pct(otherP.length, other.length)}）`);

  // ②③ 実送信の組（下書きをスタッフが直した・そのまま送った物だけ＝human は除く）
  const { pairs } = await loadAixPairs(sb, "property_check_result", since);
  const P = pairs.filter((p) => (p.firstOrigin === "edited" || p.firstOrigin === "as_is") && !isTestConversation(p.conv));
  for (const [g, f] of [["物件なかった の定型", (d: string) => UNAVAILABLE_TEMPLATE_RE.test(d)], ["それ以外", (d: string) => !UNAVAILABLE_TEMPLATE_RE.test(d)]] as const) {
    const xs = P.filter((p) => f(p.firstDraft));
    const inD = xs.filter((p) => hasPickupPromise(p.firstDraft));
    const kept = inD.filter((p) => hasPickupPromise(p.first));
    const noD = xs.filter((p) => !hasPickupPromise(p.firstDraft));
    const added = noD.filter((p) => hasPickupPromise(p.first));
    console.log(`\n== 実送信の組・${g}: ${xs.length}組（直した ${xs.filter((p) => p.firstOrigin === "edited").length}・そのまま ${xs.filter((p) => p.firstOrigin === "as_is").length}）`);
    console.log(`  下書きに約束 ${inD.length} → スタッフが残した ${kept.length}・消した ${inD.length - kept.length}（消した割合 ${pct(inD.length - kept.length, inD.length)}）`);
    console.log(`  下書きに約束なし ${noD.length} → スタッフが足した ${added.length}（${pct(added.length, noD.length)}）`);
    for (const p of inD.filter((p) => !hasPickupPromise(p.first)).slice(-SHOW)) console.log(`   消: ${p.conv.slice(0, 8)} 下書き「${mask(p.firstDraft).slice(0, 160)}」→ 送った「${mask(p.first).slice(0, 120)}」`);
    for (const p of kept.slice(-SHOW)) console.log(`   残: ${p.conv.slice(0, 8)} 送った「${mask(p.first).slice(0, 160)}」`);
    for (const p of added.slice(-SHOW)) console.log(`   足: ${p.conv.slice(0, 8)} 送った「${mask(p.first).slice(0, 160)}」`);
  }
})();
