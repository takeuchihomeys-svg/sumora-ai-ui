// scripts/audit-draft-time-words.ts — AI の下書きの季節・日付の語の取り違えを数える（読むだけ・LLM なし・DB に書かない・夜の読み）
//
// 2026-12-10 作業員L2（竹内さん 12/10 夕「日付把握していない等も含めて根本的な部分の土台」・aya ae321772 の
//   9/23「年明けに連絡します」→ 12/10 の下書き「年明けにご連絡ありがとうございます」）。PROMPT_TIME_WORDS_LEDGER の効き目の物差し。
//   数える物: ai_reply_examples（30日・AI の下書きとスタッフが送った文）。
//   ①下書きに時の語 W があり、送った文に W が無い番（候補）
//   ②そのうち W が「前の日のお客様／こちらの発言」にだけあり、今日の発言に無い番（古い発言の時の語を今日の事として写した＝aya の型）
//   ③「先程／先ほど」で、こちらの最後の発言が3時間より前（既に出口の決定論 fixStaleRecentReference がある型・残りの数え）
//   語ごと・型ごとの数と、--show=N で伏せた抜き出し（名前は〇〇さん・maskPII）。
// 実行: npx tsx --env-file=<鍵のある .env> scripts/audit-draft-time-words.ts [--days=30] [--show=0]
import { createClient } from "@supabase/supabase-js";
import { isTestConversation } from "../app/lib/test-conversations";
import { maskPII } from "../app/lib/pii-mask";
import { jstDayStartMs } from "../app/lib/jst-date";

const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const DAYS = Number(arg("days", "30"));
const SHOW = Number(arg("show", "0"));
// 2026-12-11 作業員L2（C の頼み）: --exam＝試験で再現できる番だけ。試験の「今」はその番のお客様の発言の時刻（brain-exam の at）なので、
//   何日前かはお客様の今の発言の日から数え、写した語は「その日より前のお客様の発言」にだけある物・申込以降（申込の言葉がある会話）は外す
const EXAM = process.argv.includes("--exam");
const APPLY_RE = /申し?込み?(?:たい|ます|します|させて|致します|いたします|をお願い)|申込書|申込者|記入欄|審査に(?:通|出)|入居申込/;

/** 下書きで数える時の語（季節・月・週・日・先日／先程） */
const WORDS = ["年明け", "年始", "年末", "年内", "来年", "再来月", "来月", "今月", "月末", "月初", "上旬", "中旬", "下旬", "再来週", "来週", "今週", "週末", "週明け",
  "明後日", "明日", "本日", "今日", "お盆", "GW", "ゴールデンウィーク", "連休", "正月", "先日", "先程", "先ほど"];
const MONTH_RE = /([0-9０-９]{1,2})月/g;
const wordsIn = (t: string): string[] => {
  const s = new Set<string>();
  for (const w of WORDS) if (t.includes(w)) s.add(w);
  for (const m of t.matchAll(MONTH_RE)) s.add(`${m[1]}月`);
  return [...s];
};
const mask = (t: string) => maskPII(t).replace(/\s+/g, " ").replace(/[^\s！!、。｜「」]{1,6}さん/g, "〇〇さん");

(async () => {
  const since = new Date(Date.now() - DAYS * 86400e3).toISOString();
  const ex: Array<{ conversation_id: string; sent_at: string; ai_draft: string; sent_reply: string | null }> = [];
  for (let f = 0; ; f += 1000) {
    const { data, error } = await sb.from("ai_reply_examples").select("conversation_id, sent_at, ai_draft, sent_reply").gte("sent_at", since).not("ai_draft", "is", null).order("sent_at").range(f, f + 999);
    if (error) throw new Error(error.message);
    ex.push(...((data ?? []) as typeof ex)); if ((data ?? []).length < 1000) break;
  }
  const real = ex.filter((e) => !isTestConversation(e.conversation_id) && e.ai_draft);
  const cand = real.map((e) => ({ e, dropped: wordsIn(e.ai_draft).filter((w) => !(e.sent_reply ?? "").includes(w)) })).filter((x) => x.dropped.length > 0);
  const byWord: Record<string, { cand: number; oldEcho: number }> = {};
  let oldEchoTurns = 0, staleRecent = 0;
  const shows: string[] = [];
  for (const { e, dropped } of cand) {
    const t = Date.parse(e.sent_at);
    const { data } = await sb.from("messages").select("sender, text, created_at").eq("conversation_id", e.conversation_id).lt("created_at", e.sent_at).order("created_at", { ascending: false }).limit(30);
    const ms = ((data ?? []) as Array<{ sender: string; text: string | null; created_at: string }>).filter((m) => m.text);
    const lastCust = ms.find((m) => m.sender === "customer");
    if (EXAM) {
      if (!lastCust || ms.some((m) => m.sender === "customer" && APPLY_RE.test(m.text ?? ""))) continue;
    }
    const today = jstDayStartMs(EXAM ? Date.parse(lastCust!.created_at) : t);
    const todayText = ms.filter((m) => Date.parse(m.created_at) >= today).map((m) => m.text).join("\n");
    const oldMsgs = ms.filter((m) => Date.parse(m.created_at) < today && (!EXAM || m.sender === "customer"));
    let echoHere = false;
    for (const w of dropped) {
      byWord[w] = byWord[w] ?? { cand: 0, oldEcho: 0 };
      byWord[w].cand++;
      if (w === "先程" || w === "先ほど") continue;
      const old = oldMsgs.find((m) => (m.text ?? "").includes(w));
      if (old && !todayText.includes(w)) {
        byWord[w].oldEcho++; echoHere = true;
        if (shows.length < SHOW) {
          const days = Math.round((today - jstDayStartMs(Date.parse(old.created_at))) / 86400e3);
          shows.push(`${e.conversation_id.slice(0, 8)} ${e.sent_at.slice(0, 16)}${EXAM ? ` at=${lastCust!.created_at.slice(0, 16)}` : ""}｜語「${w}」← ${days}日前の${old.sender === "customer" ? "お客様" : "こちら"}「${mask(old.text ?? "").slice(0, 50)}」｜下書き: ${mask(e.ai_draft).slice(0, 90)}｜送った: ${mask(e.sent_reply ?? "").slice(0, 60)}`);
        }
      }
    }
    if (echoHere) oldEchoTurns++;
    if (dropped.some((w) => w === "先程" || w === "先ほど")) {
      const lastStaff = ms.find((m) => m.sender === "staff");
      if (lastStaff && t - Date.parse(lastStaff.created_at) > 3 * 3600e3) staleRecent++;
    }
  }
  console.log(`=== ${DAYS}日・AI の下書き ${real.length}（テスト会話を除く）${EXAM ? "・--exam（お客様の今の発言の日から・お客様の発言だけ・申込の言葉のある会話を外す）" : ""}`);
  console.log(`① 下書きに時の語があり送った文に無い番: ${cand.length}`);
  console.log(`② うち前の日の発言の時の語を写した番（aya の型）: ${oldEchoTurns}`);
  console.log(`③ 「先程」でこちらの最後の発言が3時間より前: ${staleRecent}`);
  console.log("語ごと（候補／前の日の発言の写し）:");
  for (const [w, v] of Object.entries(byWord).sort((a, b) => b[1].cand - a[1].cand)) console.log(`  ${w}: ${v.cand}／${v.oldEcho}`);
  for (const s of shows) console.log(s);
})().catch((e) => { console.error(e); process.exit(1); });
