// scripts/audit-reply-echo.ts — 返信の下書きがオウム返し／こちらの前の文の繰り返しになっている番を数え、誤り 0 の線を探す（読むだけ・LLM なし）
//   2026-12-10 作業員C（竹内さんの決め 8f2f88aa・統括役の頼み）。重い読み（line_watch_turns 30日＋会話ごとの messages）＝22時以降に流す。
//   番: line_watch_turns の draft_last があり、スタッフの動き（staff_aix／staff_texts）が記録された番（申込以降は外す）
//   測り: app/lib/reply-echo.replyEchoOf（下書きの中身のうち、こちらの直前の送信とお客様の今の文に既にある割合）
//   答え: スタッフが AIX を送った番＝繰り返しの返信は要らなかった側／スタッフが文だけ送り、その文が繰り返しでない（新しい中身がある）番＝返信が要った側（誤り）
//   線ごとに「印が立つ番・そのうち AIX・そのうちスタッフが新しい中身の文だけ（誤り）・スタッフ自身も繰り返しの文」を出す
// 実行: npx tsx --env-file=.env.local scripts/audit-reply-echo.ts [--days=30] [--json=out.json] [--samples=5]
import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { replyEchoOf } from "../app/lib/reply-echo";
import { isTestConversation } from "../app/lib/test-conversations";

const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");
const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const DAYS = Number(arg("days", "30"));
const JSON_OUT = arg("json", "");
const SAMPLES = Number(arg("samples", "5"));
const POST_APPLY = /applied|applying|screening|contract|moved|申込|審査|契約/;
const id8 = (s: string) => s.slice(0, 8);

type Turn = { conversation_id: string; customer_turn_at: string; customer_last_at: string | null; conv_status: string | null; draft_last: string | null; staff_texts: Array<{ text?: string }> | null; staff_aix: Array<{ aix_type?: string; type?: string }> | unknown[] | null };
type Msg = { sender: string; text: string | null; created_at: string };

(async () => {
  const since = new Date(Date.now() - DAYS * 86_400_000).toISOString();
  const turns: Turn[] = [];
  for (let f = 0; f < 200_000; f += 1000) {
    const { data, error } = await sb.from("line_watch_turns").select("conversation_id, customer_turn_at, customer_last_at, conv_status, draft_last, staff_texts, staff_aix").gte("customer_turn_at", since).not("draft_last", "is", null).order("customer_turn_at").range(f, f + 999);
    if (error) throw new Error(error.message);
    turns.push(...((data ?? []) as Turn[]));
    if ((data ?? []).length < 1000) break;
  }
  const useful = turns.filter((t) => !isTestConversation(t.conversation_id) && !POST_APPLY.test(t.conv_status ?? "")
    && ((Array.isArray(t.staff_aix) && t.staff_aix.length > 0) || (Array.isArray(t.staff_texts) && t.staff_texts.length > 0)));
  const convs = [...new Set(useful.map((t) => t.conversation_id))];
  const msgsBy = new Map<string, Msg[]>();
  for (let i = 0; i < convs.length; i += 20) {
    const part = convs.slice(i, i + 20);
    const { data, error } = await sb.from("messages").select("conversation_id, sender, text, created_at").in("conversation_id", part).gte("created_at", new Date(Date.parse(since) - 14 * 86_400_000).toISOString()).order("created_at").limit(20_000);
    if (error) throw new Error(error.message);
    for (const m of (data ?? []) as Array<Msg & { conversation_id: string }>) { const a = msgsBy.get(m.conversation_id) ?? []; a.push(m); msgsBy.set(m.conversation_id, a); }
  }
  type Row = { conv: string; at: string; draft: string; prevStaff: string; customerNow: string; vsEither: number; vsStaff: number; coreLen: number; staffAix: boolean; staffText: string; staffEcho: number };
  const rows: Row[] = [];
  for (const t of useful) {
    const ms = msgsBy.get(t.conversation_id) ?? [];
    const turnAt = Date.parse(t.customer_turn_at);
    const lastAt = Date.parse(t.customer_last_at ?? t.customer_turn_at);
    const before = ms.filter((m) => Date.parse(m.created_at) < turnAt);
    const prevStaff = [...before].reverse().find((m) => m.sender !== "customer")?.text ?? "";
    const customerNow = ms.filter((m) => m.sender === "customer" && Date.parse(m.created_at) >= turnAt && Date.parse(m.created_at) <= lastAt).map((m) => m.text ?? "").join("\n");
    if (!prevStaff || !customerNow) continue;
    const e = replyEchoOf({ draft: t.draft_last ?? "", prevStaff, customerNow }, 2);
    const staffAix = Array.isArray(t.staff_aix) && t.staff_aix.length > 0;
    const staffText = (Array.isArray(t.staff_texts) ? t.staff_texts : []).map((x) => String((x as { text?: string }).text ?? "")).join("\n");
    const staffEcho = staffText ? replyEchoOf({ draft: staffText, prevStaff, customerNow }, 2).vsEither : 0;
    rows.push({ conv: id8(t.conversation_id), at: t.customer_turn_at, draft: t.draft_last ?? "", prevStaff, customerNow, vsEither: e.vsEither, vsStaff: e.vsStaff, coreLen: e.coreLen, staffAix, staffText, staffEcho });
  }
  console.log(`番 ${turns.length}（申込前・スタッフの動きあり・前の送信とお客様の文が読めた番 ${rows.length}）`);
  console.log("線\t印\tAIX\t文だけ(新しい中身・誤り)\t文だけ(スタッフも繰り返し)");
  const lines = [0.6, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95];
  const table: Array<Record<string, number>> = [];
  for (const L of lines) {
    const hit = rows.filter((r) => r.coreLen >= 6 && r.vsEither >= L);
    const aix = hit.filter((r) => r.staffAix).length;
    const textOnly = hit.filter((r) => !r.staffAix);
    const wrong = textOnly.filter((r) => r.staffEcho < L).length;
    const staffEchoToo = textOnly.length - wrong;
    table.push({ line: L, hit: hit.length, aix, wrong, staffEchoToo });
    console.log(`${L}\t${hit.length}\t${aix}\t${wrong}\t${staffEchoToo}`);
  }
  const show = (title: string, rs: Row[]) => { console.log(`\n■ ${title}（${rs.length}）`); for (const r of rs.slice(0, SAMPLES)) console.log(`  ${r.conv} ${r.at.slice(0, 16)} 近さ ${r.vsEither}｜下書き「${r.draft.replace(/\n/g, "⏎").slice(0, 70)}」｜スタッフ ${r.staffAix ? "AIX" : `文「${r.staffText.replace(/\n/g, "⏎").slice(0, 60)}」`}`); };
  show("近さ 0.8 以上で AIX を送った番", rows.filter((r) => r.coreLen >= 6 && r.vsEither >= 0.8 && r.staffAix));
  show("近さ 0.8 以上でスタッフが新しい中身の文だけ（誤りの候補）", rows.filter((r) => r.coreLen >= 6 && r.vsEither >= 0.8 && !r.staffAix && r.staffEcho < 0.8));
  show("近さ 0.8 以上でスタッフも繰り返しの文", rows.filter((r) => r.coreLen >= 6 && r.vsEither >= 0.8 && !r.staffAix && r.staffEcho >= 0.8));
  if (JSON_OUT) writeFileSync(JSON_OUT, JSON.stringify({ days: DAYS, n: rows.length, table, rows: rows.map(({ prevStaff, customerNow, ...r }) => ({ ...r, prevLen: prevStaff.length, custLen: customerNow.length })) }, null, 1));
})().catch((e) => { console.error(e); process.exit(1); });
