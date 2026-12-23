// scripts/audit-ledger-sagasu-promise.ts — 台帳の LEDGER_SAGASU_PROMISE（「探させて頂きます」も探す約束）の off/on の全件監査（LLM なし・費用 0・読むだけ）
// 2026-12-23 作業員W2（統括役の頼み C・竹内さんの決め fb9b0e79・台帳 #1488）
//   スタッフの通のうち「探させて」を含む物だけを読み（ilike・軽い）、classifyStaffTextFacts の off/on の違いを全部出す。
//   違った通は約束の文・カレンダーの時期（classifyPickupPromiseTiming）・送信時の記録（sent_facts）の有無も出す＝目で読む（件数だけ見ない）。
//   送信時の記録がある通は、記録が正（on にしても過去の台帳は変わらない）＝「記録あり」と出す。お名前は伏せる（maskPII）
// 実行: npx tsx --env-file=.env.local scripts/audit-ledger-sagasu-promise.ts [--days=60]
import { createClient } from "@supabase/supabase-js";
import { classifyStaffTextFacts } from "../app/lib/action-ledger";
import { classifyPickupPromiseTiming } from "../app/lib/promise-timing";
import { maskPII } from "../app/lib/pii-mask";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const DAYS = Number(arg("days", "60"));
const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY が無い");
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", key, { auth: { persistSession: false } });

type Msg = { id: string; conversation_id: string; sender: string; text: string | null; created_at: string; line_message_id: string | null };
const kindsOf = (text: string, at: string, on: boolean) => {
  process.env.LEDGER_SAGASU_PROMISE = on ? "on" : "off";
  return classifyStaffTextFacts(text, at);
};

(async () => {
  const since = new Date(Date.now() - DAYS * 86_400_000).toISOString();
  const rows: Msg[] = [];
  for (let off = 0; ; off += 1000) {
    const { data, error } = await sb.from("messages").select("id, conversation_id, sender, text, created_at, line_message_id")
      .neq("sender", "customer").gte("created_at", since).ilike("text", "%探させて%").order("created_at").range(off, off + 999);
    if (error) throw new Error(error.message);
    rows.push(...((data ?? []) as Msg[])); if (!data || data.length < 1000) break;
  }
  const names = new Map<string, string | null>();
  let changed = 0, recorded = 0, worse = 0;
  const lines: string[] = [];
  for (const r of rows) {
    const t = String(r.text ?? "");
    const offK = kindsOf(t, r.created_at, false).map((e) => `${e.kind}/${e.status}`);
    const onE = kindsOf(t, r.created_at, true);
    const onK = onE.map((e) => `${e.kind}/${e.status}`);
    if (offK.join("|") === onK.join("|")) continue;
    changed++;
    // 足すだけか（off の行を消していないか）
    const dropped = offK.filter((k) => !onK.includes(k));
    if (dropped.length) worse++;
    if (!names.has(r.conversation_id)) {
      const { data } = await sb.from("conversations").select("customer_name").eq("id", r.conversation_id).maybeSingle();
      names.set(r.conversation_id, (data as { customer_name?: string | null } | null)?.customer_name ?? null);
    }
    // 台帳の読みと同じ当て方: line_message_id の一致、無ければ送信時刻 ±2分の staff_text の記録
    const at = Date.parse(r.created_at);
    const { data: recs } = await sb.from("sent_facts").select("line_message_id, sent_at").eq("conversation_id", r.conversation_id).eq("origin", "staff_text")
      .gte("sent_at", new Date(at - 120_000).toISOString()).lte("sent_at", new Date(at + 120_000).toISOString()).limit(20);
    const rl = (recs ?? []) as Array<{ line_message_id: string | null }>;
    const rec = r.line_message_id && rl.some((x) => x.line_message_id === r.line_message_id) ? true : rl.some((x) => !x.line_message_id);
    if (rec) recorded++;
    const p = onE.find((e) => e.kind === "pickup_declared");
    const sentence = String(p?.detail?.sentence ?? p?.evidence ?? "");
    lines.push(`--- ${r.conversation_id.slice(0, 8)} ${r.created_at.slice(0, 16)} 記録${rec ? "あり（台帳は変わらない）" : "なし"}  off=[${offK.join(",")}] → on=[${onK.join(",")}]${dropped.length ? `  ✗消えた=${dropped.join(",")}` : ""}`);
    lines.push(`    約束の文: ${maskPII(sentence, [names.get(r.conversation_id)]).replace(/\s+/g, " ").slice(0, 140)}`);
    lines.push(`    時期: ${classifyPickupPromiseTiming(sentence).timing}`);
  }
  console.log(`${DAYS}日 スタッフの「探させて」を含む通 ${rows.length}・off/on で台帳が変わる通 ${changed}（送信時の記録あり ${recorded}＝過去の台帳は変わらない）・off の行が消えた通 ${worse}`);
  for (const l of lines) console.log(l);
})();
