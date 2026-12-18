// scripts/audit-mixed-promise-result.ts — 【物件確認した】の要対応を「本文で済み」（done_by=staff_text）で閉じた過去の行に
//   MIXED_PROMISE_RESULT_SPLIT（1通に確認の約束と結果が混ざり、物件が別なら残す）を当て、残す側に移る件数と、その後スタッフが押したかを出す（読むだけ・LLM なし）
// 2026-12-18 作業員W1（竹内さんの決め「中身で分ける」）
// 実行: npx tsx --env-file=.env.local scripts/audit-mixed-promise-result.ts [--days=90] [--show=1]
import { createClient } from "@supabase/supabase-js";
import { isTestConversation } from "../app/lib/test-conversations";
import { staffTextFulfillsAixItem } from "../app/lib/aix-item-cleanup";
import { splitMixedPromiseResult } from "../app/lib/mixed-promise-result";

const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");
const arg = (k: string, d: string) => (process.argv.find((a) => a.startsWith(`--${k}=`)) ?? `--${k}=${d}`).split("=")[1];
const DAYS = Number(arg("days", "90"));
const SHOW = arg("show", "1") === "1";
const ms = (s: string | null | undefined) => (s ? new Date(s).getTime() : NaN);
const jst = (s: string) => new Date(ms(s) + 9 * 3600e3).toISOString().slice(5, 16).replace("T", " ");
const one = (s: unknown, n = 120) => String(s ?? "").replace(/\s+/g, " ").slice(0, n);
const CHECK = new Set(["property_check_result", "property_check"]);
const PROP = new Set([...CHECK, "property_send", "property_recommendation", "estimate_sheet"]);
const ON = { MIXED_PROMISE_RESULT_SPLIT: "on" }, OFF = { MIXED_PROMISE_RESULT_SPLIT: "off" };

(async () => {
  const since = new Date(Date.now() - DAYS * 864e5).toISOString();
  const { data: items, error } = await sb.from("aix_action_items").select("id, conversation_id, action, check_pattern, done_at, done_by, brain_analyzed_msg_ts")
    .eq("status", "done").eq("done_by", "staff_text").in("action", [...CHECK]).gte("created_at", since).order("created_at");
  if (error) throw error;
  let total = 0, moved = 0, movedPressed = 0, movedPressedCheck = 0;
  const whys: Record<string, number> = {};
  for (const it of (items ?? []).filter((x) => !isTestConversation(String(x.conversation_id)))) {
    const cid = String(it.conversation_id), done = ms(it.done_at);
    const { data: msgs } = await sb.from("messages").select("text, created_at, is_aix_generated").eq("conversation_id", cid).eq("sender", "staff")
      .lte("created_at", new Date(done + 5000).toISOString()).gte("created_at", new Date(done - 3600e3).toISOString()).order("created_at", { ascending: false }).limit(10);
    const m = (msgs ?? []).find((x) => !x.is_aix_generated && staffTextFulfillsAixItem({ action: it.action, check_pattern: it.check_pattern }, x.text, OFF).done);
    if (!m) continue;
    total++;
    const on = staffTextFulfillsAixItem({ action: it.action, check_pattern: it.check_pattern }, m.text, ON);
    const offR = staffTextFulfillsAixItem({ action: it.action, check_pattern: it.check_pattern }, m.text, OFF);
    const sp = offR.done ? splitMixedPromiseResult(m.text ?? "", (offR as { evidence: string }).evidence) : null;
    if (sp?.mixed) whys[sp.why] = (whys[sp.why] ?? 0) + 1;
    if (on.done) continue;
    moved++;
    const { data: after } = await sb.from("aix_usage_logs").select("aix_type, created_at").eq("conversation_id", cid).gt("created_at", new Date(done).toISOString()).lte("created_at", new Date(done + 7 * 864e5).toISOString());
    const p = (after ?? []).filter((u) => PROP.has(u.aix_type));
    if (p.length) movedPressed++;
    if (p.some((u) => CHECK.has(u.aix_type))) movedPressedCheck++;
    if (SHOW) console.log(`\n${cid.slice(0, 8)} 済${jst(it.done_at)} why=${sp?.why} 結果名=${sp?.reportName ?? "-"} 約束名=${(sp?.promiseNames ?? []).join("/") || "-"} → 後で押=${p.map((u) => `${u.aix_type}@${jst(u.created_at)}`).join(",") || "なし"}\n   約束「${one(sp?.promise)}」\n   結果「${one((offR as { evidence?: string }).evidence)}」`);
  }
  console.log(`\n本文で済み（物件確認した）${total} 件（${DAYS}日）: 混ざりの判定 ${JSON.stringify(whys)}`);
  console.log(`残す側に移る ${moved} 件・うち7日以内に物件確認した/物件/見積を押した ${movedPressed}（物件確認した ${movedPressedCheck}）`);
})().catch((e) => { console.error(e); process.exit(1); });

// --all=1: 要対応の有無に関わらず、全スタッフ手打ちの「結果の報告」の通に当てて、混ざり・別の物件と分けた通と、その後（7日・次の客の発言を問わず）物件確認したを押したかを出す（線の広さを見る）
if (arg("all", "0") === "1") (async () => {
  const since = new Date(Date.now() - DAYS * 864e5).toISOString();
  const rows: Array<{ conversation_id: string; text: string | null; created_at: string }> = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from("messages").select("conversation_id, text, created_at").eq("sender", "staff").eq("is_aix_generated", false).gte("created_at", since).like("text", "%確認%").order("created_at").range(from, from + 999);
    if (error) throw error;
    rows.push(...((data ?? []) as typeof rows));
    if (!data || data.length < 1000) break;
  }
  const res: Record<string, { n: number; pressed: number }> = {};
  for (const m of rows) {
    if (isTestConversation(String(m.conversation_id))) continue;
    const off = staffTextFulfillsAixItem({ action: "property_check_result" }, m.text, OFF);
    if (!off.done) continue;
    const full = (m.text ?? "");
    const sp = splitMixedPromiseResult(full, (off as { evidence: string }).evidence);
    if (!sp.mixed) continue;
    const t = ms(m.created_at);
    const { data: after } = await sb.from("aix_usage_logs").select("aix_type").eq("conversation_id", m.conversation_id).gt("created_at", m.created_at).lte("created_at", new Date(t + 7 * 864e5).toISOString());
    const pressed = (after ?? []).some((u) => CHECK.has(u.aix_type));
    const k = `${sp.same ? "済み" : "残す"}:${sp.why}`;
    (res[k] ??= { n: 0, pressed: 0 }).n++; if (pressed) res[k].pressed++;
    if (SHOW && !sp.same) console.log(`  [残す] ${String(m.conversation_id).slice(0, 8)} ${jst(m.created_at)} ${sp.why} 結果名=${sp.reportName ?? "-"} 約束「${one(sp.promise, 70)}」 押=${pressed ? "あり" : "なし"}`);
  }
  console.log(`\n全通（${rows.length} 通の「確認」を含む手打ち）: ${JSON.stringify(res)}`);
})().catch((e) => { console.error(e); process.exit(1); });
