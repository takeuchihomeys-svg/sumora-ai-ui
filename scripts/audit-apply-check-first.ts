// 読むだけ（LLM なし・DB は読むだけ）: 申込の意思の番（isApplyIntentTurn）で、スタッフが「申込の案内」より先に
//   管理会社で確かめた（空き・入居時期・番手）かを、物件を送ってからの日数・入居時期のずれの候補ごとに数える。
// 2026-12-13 作業員W3（竹内さんの決め KB a2b2056b「確かめるのが基本」・統括役の頼み）: 線（何日か）を推測で決めず、実送信から数えるための道具。
//   npx tsx --env-file=.env.local scripts/audit-apply-check-first.ts [--days=60] [--list] [--line=<日>] [--json=<path>]
// 個人の値は出さない（会話 id は頭8字・お客様／スタッフの文は先頭だけ・4桁以上の数字は伏せる）
import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { isApplyIntentTurn } from "../app/lib/apply-info-state";
import { isTestConversation } from "../app/lib/test-conversations";
import { classifyStaffAfterApplyIntent, applyCheckFirstSignalOf, WIDE_APPLY_RE, type StaffAfterApplyKind } from "../app/lib/apply-check-first";

const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const DAYS = Number(arg("days") ?? 60);
const LIST = process.argv.includes("--list");
const LINE = arg("line") ? Number(arg("line")) : null; // 日数の線を試す（既定は使わない）
const mask = (s: string | null | undefined, n = 50) => String(s ?? "").replace(/[0-9０-９]{4,}/g, "#").replace(/\s+/g, " ").slice(0, n);

type Msg = { id: string; conversation_id: string; sender: string; text: string | null; created_at: string; is_aix_generated: boolean | null };
export type Row = { net: "intent" | "wide"; conv: string; at: string; gapDays: number | null; moveIn: string | null; leadDays: number | null; vacateInSent: boolean; vacateOpen: boolean; rank2: boolean; staff: StaffAfterApplyKind; signal: string[]; cust: string; staffHead: string };

async function main() {
  const since = new Date(Date.now() - DAYS * 86_400_000).toISOString();
  const cands: Msg[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from("messages").select("id, conversation_id, sender, text, created_at, is_aix_generated")
      .eq("sender", "customer").gte("created_at", since)
      .or("text.ilike.%申込%,text.ilike.%申し込%,text.ilike.%抑え%,text.ilike.%押さえ%,text.ilike.%審査%,text.ilike.%契約%,text.ilike.%にしよう%,text.ilike.%に決め%")
      .order("created_at", { ascending: true }).range(from, from + 999);
    if (error) throw error;
    cands.push(...((data ?? []) as Msg[]));
    if (!data || data.length < 1000) break;
  }
  // isApplyIntentTurn に加えて、W2 の3件（C1）で見つかった言い方（押さえといて・申し込みだけお願い・〇〇にしようと思います）も拾う＝網の広さの確かめ（どちらで拾ったかを出す）
  const wide = (t: string | null) => WIDE_APPLY_RE.test(String(t ?? "").normalize("NFKC"));
  const turns = cands.filter((m) => !isTestConversation(m.conversation_id) && (isApplyIntentTurn(m.text) || wide(m.text)));
  // 同じ会話で24時間以内の続きの申込の意思は1番にまとめる（最初の1通）
  const seen = new Map<string, number>();
  const uniq = turns.filter((m) => { const t = Date.parse(m.created_at), p = seen.get(m.conversation_id); if (p != null && t - p < 86_400_000) return false; seen.set(m.conversation_id, t); return true; });
  const rows: Row[] = [];
  for (const m of uniq) {
    const t = Date.parse(m.created_at);
    const [{ data: sp }, { data: after }, { data: before }, { data: pc }] = await Promise.all([
      sb.from("sent_properties").select("sent_at").eq("conversation_id", m.conversation_id).lt("sent_at", m.created_at).order("sent_at", { ascending: false }).limit(1),
      sb.from("messages").select("sender, text, created_at, is_aix_generated").eq("conversation_id", m.conversation_id).gt("created_at", m.created_at).lt("created_at", new Date(t + 24 * 3600_000).toISOString()).order("created_at", { ascending: true }).limit(12),
      sb.from("messages").select("sender, text, created_at").eq("conversation_id", m.conversation_id).lt("created_at", m.created_at).gte("created_at", new Date(t - 30 * 86_400_000).toISOString()).order("created_at", { ascending: false }).limit(40),
      (async () => { const { data: c } = await sb.from("conversations").select("line_user_id").eq("id", m.conversation_id).limit(1); const lu = (c ?? [])[0]?.line_user_id; return lu ? await sb.from("property_customers").select("move_in_time").eq("line_user_id", lu).limit(1) : { data: [] as Array<{ move_in_time: string | null }> }; })(),
    ]);
    const lastSent = (sp ?? [])[0]?.sent_at as string | undefined;
    const staffMsgs = ((after ?? []) as Msg[]).filter((x) => x.sender !== "customer");
    // スタッフの最初の番（お客様の次の発言の前まで）
    const firstTurn: Msg[] = [];
    for (const x of (after ?? []) as Msg[]) { if (x.sender === "customer" && firstTurn.length) break; if (x.sender !== "customer") firstTurn.push(x); }
    const staff = classifyStaffAfterApplyIntent(firstTurn.map((x) => ({ text: x.text, isAix: !!x.is_aix_generated })));
    const sig = applyCheckFirstSignalOf({
      customerText: m.text, nowIso: m.created_at, lastSentAt: lastSent ?? null,
      moveInRaw: ((pc ?? [])[0]?.move_in_time as string | null) ?? null,
      recentStaffTexts: ((before ?? []) as Msg[]).filter((x) => x.sender !== "customer").map((x) => x.text ?? ""),
    }, { staleDays: LINE });
    rows.push({ net: isApplyIntentTurn(m.text) ? "intent" : "wide", conv: m.conversation_id.slice(0, 8), at: m.created_at.slice(0, 16), gapDays: sig.gapDays, moveIn: sig.moveInLabel, leadDays: sig.leadDays, vacateInSent: sig.vacateInSent, vacateOpen: sig.vacateOpen, rank2: sig.rank2,
      staff, signal: sig.reasons, cust: mask(m.text), staffHead: mask(firstTurn.find((x) => (x.text ?? "").length > 8)?.text ?? staffMsgs[0]?.text, 70) });
  }
  const bucket = (g: number | null) => g == null ? "送付なし" : g <= 1 ? "0-1日" : g <= 3 ? "2-3日" : g <= 7 ? "4-7日" : g <= 14 ? "8-14日" : g <= 30 ? "15-30日" : "31日-";
  const kinds: StaffAfterApplyKind[] = ["check_result", "check_promise", "apply_guide", "other", "none"];
  const tab = (name: string, key: (r: Row) => string) => {
    const g = new Map<string, Record<string, number>>();
    for (const r of rows) { const k = key(r); const o = g.get(k) ?? Object.fromEntries(kinds.map((x) => [x, 0])); o[r.staff]++; g.set(k, o); }
    console.log(`\n■ ${name}（スタッフの最初の番: 確かめた結果／確かめる約束／申込の案内／その他／無し）`);
    for (const [k, o] of [...g.entries()].sort()) console.log(`  ${k.padEnd(14)} ${kinds.map((x) => `${x}=${o[x]}`).join(" ")}  計${Object.values(o).reduce((a, b) => a + b, 0)}`);
  };
  console.log(`申込の意思の番（${DAYS}日・テストの会話を除く・同じ会話の24時間以内はまとめた）: ${rows.length}番`);
  tab("網（isApplyIntentTurn／広げた網だけ）", (r) => r.net);
  tab("物件を送ってからの日数", (r) => bucket(r.gapDays));
  tab("入居の始まりまでの日数（property_customers.move_in_time・今の値）", (r) => r.leadDays == null ? "読めない" : r.leadDays <= 30 ? "30日以内" : r.leadDays <= 60 ? "31-60日" : "61日-");
  tab("直近30日のスタッフの文に退去予定", (r) => r.vacateInSent ? "あり" : "なし");
  tab("退去予定の後に確かめた結果を送っていない（vacateOpen）", (r) => r.vacateOpen ? "未確定" : r.vacateInSent ? "確かめ済み" : "退去予定なし");
  tab("番手（2番手）の言葉", (r) => r.rank2 ? "あり" : "なし");
  tab(`分かれ道の印（日数の線 ${LINE ?? "なし"}）`, (r) => r.signal.length ? `開く(${r.signal.join("+")})` : "開かない");
  if (LIST) { console.log("\n■ 一覧"); for (const r of rows) console.log(`  ${r.net === "wide" ? "[広]" : "    "}${r.conv} ${r.at} 送付から${r.gapDays ?? "-"}日 入居 ${r.moveIn ?? "-"}(${r.leadDays ?? "-"}日) 退去予定${r.vacateOpen ? "○未" : r.vacateInSent ? "○済" : "-"} 番手${r.rank2 ? "○" : "-"} → ${r.staff} ｜印 ${r.signal.join("+") || "-"}｜客「${r.cust}」｜スタッフ「${r.staffHead}」`); }
  if (arg("json")) writeFileSync(arg("json")!, JSON.stringify(rows, null, 1));
}
main().catch((e) => { console.error(e); process.exitCode = 1; });
