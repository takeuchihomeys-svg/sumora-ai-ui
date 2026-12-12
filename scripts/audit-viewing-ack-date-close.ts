// scripts/audit-viewing-ack-date-close.ts — VIEWING_ACK_DATE_CLOSE（内覧が決まった後の了承の締めに日付）の30日の当て（読むだけ・LLM なし・書かない）
// 2026-12-13 作業員W1（統括役の頼み・②c・竹内さんの決め b9c483c5）
//   line_watch_turns の番ごとに、その時点の台帳（buildActionLedger）と resolveViewingScheduled を作り直し、viewingAckDateCloseOf が締めを出す番（on で変わる番）を数える。
//   変わる番は、スタッフの実送信（staff_texts）と今の下書き（draft_last）を並べて目で読む:
//     合う＝スタッフも同じ日の言い方（本日／明日／M/D）で締めた／スタッフは日付なし＝変わるが外れではない（形の揺れ）／悪くなる＝スタッフと違う日（明日↔本日・別の日付）か内覧の後
// 実行: npx tsx --env-file=.env.local scripts/audit-viewing-ack-date-close.ts [--days=30] [--anytime]
//   ⚠ 本番 DB の読み（会話ごとの文）＝夜だけ（22〜8時）
import { createClient } from "@supabase/supabase-js";
import { buildActionLedger, type LedgerMessage, type LedgerAixRow } from "../app/lib/action-ledger";
import { resolveViewingScheduled } from "../app/lib/done-state";
import { viewingAckDateCloseOf } from "../app/lib/viewing-ack-date-close";
import { TEST_ONLY_CONVERSATION_IDS } from "../app/lib/test-conversations";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const DAYS = Number(arg("days", "30"));
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, (process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)!);
type Turn = { staff_first_at: string | null; conversation_id: string; customer_turn_at: string; customer_last_at: string | null; brain_action: string | null; draft_last: string | null; staff_texts: unknown; staff_aix: unknown; conv_status: string | null };
type Msg = { sender: string; text: string | null; created_at: string; is_aix_generated: boolean | null; line_message_id: string | null };
const mask = (s: string) => s.replace(/[^\s、。！!]{1,10}(?:さん|様)/g, "〇〇さん").replace(/\s+/g, " ");
const dayWord = (s: string) => { const n = s.normalize("NFKC"); const m = n.match(/(本日|今日|明日|[0-9]{1,2}\/[0-9]{1,2}|[0-9]{1,2}月[0-9]{1,2}日)[^。\n]{0,6}何卒/); return m ? m[1].replace("今日", "本日").replace(/([0-9]{1,2})月([0-9]{1,2})日/, "$1/$2") : null; };

(async () => {
  const jst = new Date(Date.now() + 9 * 3600_000).getUTCHours();
  if (jst >= 9 && jst < 22 && !process.argv.includes("--anytime")) { console.error("営業時間（9〜22時 JST）は流さない"); process.exit(2); }
  const since = new Date(Date.now() - DAYS * 864e5).toISOString();
  const turns: Turn[] = [];
  for (let off = 0; ; off += 1000) {
    const { data, error } = await sb.from("line_watch_turns").select("staff_first_at, conversation_id, customer_turn_at, customer_last_at, brain_action, draft_last, staff_texts, staff_aix, conv_status").gte("customer_turn_at", since).order("customer_turn_at").range(off, off + 999);
    if (error) throw error;
    turns.push(...((data ?? []) as Turn[])); if ((data ?? []).length < 1000) break;
  }
  const test = new Set(TEST_ONLY_CONVERSATION_IDS);
  const use = turns.filter((t) => !test.has(t.conversation_id));
  // 待ち合わせ場所の AIX を送った会話だけ読む（台帳の決まった内覧はそこからしか立たない）
  const { data: mp } = await sb.from("aix_usage_logs").select("conversation_id").eq("aix_type", "meeting_place").not("sent_at", "is", null).gte("sent_at", new Date(Date.now() - (DAYS + 30) * 864e5).toISOString()).limit(5000);
  const meetConvs = new Set((mp ?? []).map((r: { conversation_id: string }) => r.conversation_id));
  const from = new Date(Date.now() - (DAYS + 30) * 864e5).toISOString();
  const M = new Map<string, Msg[]>(), A = new Map<string, LedgerAixRow[]>();
  for (const c of new Set(use.map((t) => t.conversation_id).filter((c) => meetConvs.has(c)))) {
    const ms: Msg[] = [];
    for (let off = 0; ; off += 1000) {
      const { data } = await sb.from("messages").select("sender, text, created_at, is_aix_generated, line_message_id").eq("conversation_id", c).gte("created_at", from).order("created_at").range(off, off + 999);
      ms.push(...((data ?? []) as Msg[])); if ((data ?? []).length < 1000) break;
    }
    M.set(c, ms);
    const { data: ax } = await sb.from("aix_usage_logs").select("aix_type, check_pattern, created_at, sent_at, line_message_id, generated_text").eq("conversation_id", c).not("sent_at", "is", null).gte("sent_at", from).limit(1000);
    A.set(c, (ax ?? []) as LedgerAixRow[]);
  }
  let looked = 0, changed = 0;
  const tally: Record<string, number> = {};
  const lines: string[] = [];
  for (const t of use) {
    const ms0 = M.get(t.conversation_id); if (!ms0) continue;
    const now = Date.parse(t.customer_last_at ?? t.customer_turn_at);
    const ms = ms0.filter((m) => Date.parse(m.created_at) <= now + 1000);
    let k = ms.length - 1; while (k >= 0 && ms[k].sender === "customer") k--;
    const burst = ms.slice(k + 1).map((m) => String(m.text ?? "")).filter(Boolean);
    if (!burst.length) continue;
    looked++;
    const messages: LedgerMessage[] = ms.map((m) => ({ sender: m.sender === "customer" ? "customer" : "staff", text: String(m.text ?? ""), createdAt: m.created_at, isAix: !!m.is_aix_generated, lineMessageId: m.line_message_id }));
    const aix = (A.get(t.conversation_id) ?? []).filter((a) => Date.parse(String(a.sent_at ?? a.created_at)) <= now);
    const ledger = buildActionLedger({ messages, recentAixRows: aix, now });
    const customerText = burst.join("\n");
    const raw = resolveViewingScheduled({ appointment: ledger.facts.viewingAppointment, viewingDone: ledger.facts.viewingDone, thread: null, customerText, nowMs: now });
    const vs = raw.scheduled && t.brain_action === "viewing_invite" ? { scheduled: false, source: null } : raw;
    const close = viewingAckDateCloseOf({ appointment: ledger.facts.viewingAppointment, scheduled: vs, customerText });
    if (!close) continue;
    changed++;
    const staff = (Array.isArray(t.staff_texts) ? (t.staff_texts as unknown[]).map((x) => (typeof x === "string" ? x : String((x as { text?: unknown })?.text ?? ""))) : []).filter(Boolean).join(" ／ ");
    const ours = dayWord(close), theirs = staff ? dayWord(staff) : null;
    const staffAix = Array.isArray(t.staff_aix) ? (t.staff_aix as unknown[]).map((x) => (typeof x === "string" ? x : (x as { aix_type?: string })?.aix_type ?? "")).join(",") : "";
    // スタッフが返した時刻で見る（翌日に返した・内覧の後に返した番は、その時に下書きを送る前提が違う＝時刻の違いで、締めの誤りではない）
    const a0 = ledger.facts.viewingAppointment!;
    const jstDay = (ms: number) => new Date(ms + 9 * 3600_000).toISOString().slice(0, 10);
    const sAt = t.staff_first_at ? Date.parse(t.staff_first_at) : NaN;
    const [hh, mm] = (a0.time ?? "23:59").split(":").map(Number);
    const apptDay = a0.day === "today" ? jstDay(now) : a0.day === "tomorrow" ? jstDay(now + 864e5) : null;
    const apptStart = apptDay ? Date.parse(`${apptDay}T${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:00+09:00`) : NaN;
    const when = !Number.isFinite(sAt) ? "" : Number.isFinite(apptStart) && sAt > apptStart ? "内覧の始まりの後に返した" : jstDay(sAt) !== jstDay(now) ? "翌日以降に返した" : "";
    const k2 = staff && when && theirs !== ours ? `時刻の違い（スタッフは${when}）` : !staff ? (staffAix ? `スタッフは AIX だけ（${staffAix}）` : "スタッフの文なし")
      : theirs === ours ? "合う（同じ日の言い方）"
      : theirs ? "悪くなる（スタッフと違う日）"
      : /ありがとうございました|お時間頂き/.test(staff) ? "悪くなる（内覧の後のお礼）"
      : "スタッフは日付なし";
    tally[k2] = (tally[k2] ?? 0) + 1;
    lines.push(`[${k2}] ${t.conversation_id.slice(0, 8)} ${t.customer_turn_at.slice(5, 16)} 台帳 ${ledger.facts.viewingAppointment?.day}/${ledger.facts.viewingAppointment?.dateMD ?? "-"} ${ledger.facts.viewingAppointment?.time ?? ""}\n    客「${mask(customerText).slice(0, 80)}」\n    締め→「${close}」\n    今の下書き「${mask(t.draft_last ?? "").slice(0, 80)}」\n    スタッフ「${mask(staff).slice(0, 120)}」`);
  }
  console.log(`VIEWING_ACK_DATE_CLOSE の当て（${DAYS}日・見張りの番 ${use.length}・待ち合わせの会話の番 ${looked}・on で締めが変わる番 ${changed}）`);
  for (const [k, v] of Object.entries(tally).sort((a, b) => b[1] - a[1])) console.log(`  ${k}: ${v}`);
  console.log(lines.join("\n"));
})().catch((e) => { console.error(e); process.exit(1); });
