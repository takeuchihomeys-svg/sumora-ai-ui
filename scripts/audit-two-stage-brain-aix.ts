// scripts/audit-two-stage-brain-aix.ts — B21（2段の約束化）がブレインの AIX を返信（約束）に書き換えた番を、TWO_STAGE_KEEP_BRAIN_AIX で戻したら
//   「直る番・悪くなる番」がいくつかを30日の実送信で数える（読むだけ・LLM なし・夜だけ）
// 2026-12-11 作業員F（統括役 01:11・竹内さん「ブレイン基準で連携して判断していくように」）:
//   read-to-use ⑥ の B21 は「実際まだ 217」で、スタッフが手打ちの返信をした番が数えに入っていなかった（actual_at は AIX を押した時だけ）。
//   ここでは番の後〜次のお客様の発言まで（最大24時間）のこちらの一手を messages と aix_usage_logs で見る:
//     直る＝スタッフがブレインの AIX と同じ AIX を押した／悪くなる＝スタッフは手打ちの返信だけ（約束の返信が正しかった）／他＝別の AIX・一手なし
// 2026-12-12 作業員R1（悪くなる51番の目読み）: 同じ番（同じ最後のお客様の発言）の判断の行が2〜3本ある（朝の見直し等）→「重複を除く」を出す。
//   「直る」のうち約束→AIX（約束が要った番）を分け、線「お客様の新しい発言なし」（TWO_STAGE_KEEP_AIX_NO_CUSTOMER_TURN）の数も出す。
// 実行: npx tsx --env-file=.env.local scripts/audit-two-stage-brain-aix.ts [--days=30] [--examples=6]
import { createClient } from "@supabase/supabase-js";
import { isTestConversation } from "../app/lib/test-conversations";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const DAYS = Number(arg("days", "30"));
const EXAMPLES = Number(arg("examples", "6"));
{
  const h = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", hour12: false }).format(new Date())) % 24;
  if (h >= 9 && h < 22) { console.error("昼（9〜22時）は重い読みをしない"); process.exit(1); }
}
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, (process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)!);
const since = new Date(Date.now() - DAYS * 86400_000).toISOString();
const mask = (t: string) => String(t ?? "").replace(/[^\s、。！!？?]{1,12}(さん|様)/g, "〇〇$1").replace(/\s+/g, " ");
/** 手打ちの文が約束（探す・確認する）か。約束でない手打ちは結果・答え（人だけが知る事を手で書いた＝AIX の中身の事が多い） */
const PROMISE_TXT_RE = /ピックアップ(?:して|させて)|お送りさせて頂きます|確認(?:させて頂きます|出来次第|でき次第|しご連絡)|出次第|お調べ/;
const key = (s: string | null | undefined) => (s ? String(s).split("/")[0].trim() || null : null);
const POST_APPLY = new Set(["applying", "application", "screening", "contract", "approved", "closed_won", "closed_lost", "lost"]);

(async () => {
  type R = { conversation_id: string; created_at: string; suggested_action: string | null; suggested_reply_mode: string | null; decision_source: string | null; conversation_status: string | null; la: string | null };
  const rows: R[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from("brain_decision_logs").select("conversation_id, created_at, suggested_action, suggested_reply_mode, decision_source, conversation_status, la:digest->>la")
      .gte("created_at", since).order("created_at").range(from, from + 999);
    if (error) throw error;
    rows.push(...((data ?? []) as R[]));
    if (!data || data.length < 1000) break;
  }
  // 対象: 素の読み（la）が AIX・最終が返信・勝った決まりが2段の約束（two_stage）・初回の守り（first_contact）でない・申込の後でない
  const target = rows.filter((r) => !isTestConversation(r.conversation_id) && !POST_APPLY.has(String(r.conversation_status ?? ""))
    && key(r.la) && r.suggested_reply_mode !== "aix" && /two_stage/.test(r.decision_source ?? "") && !/first_contact/.test(r.decision_source ?? ""));
  const cnt = { fixed: 0, worse: 0, content: 0, otherAix: 0, none: 0 };
  const bySrc: Record<string, typeof cnt> = {};
  const exF: string[] = [], exW: string[] = [];
  const line: Record<string, Record<string, number>> = {};
  const seen = new Set<string>();
  const uniq = { fixedNow: 0, promiseThenAix: 0, worse: 0, content: 0, otherAix: 0, none: 0, dup: 0 };
  const noCustLine = { fixedNow: 0, promiseThenAix: 0, worse: 0, content: 0, otherAix: 0, none: 0 };
  for (const r of target) {
    const t = Date.parse(r.created_at);
    const end = new Date(t + 24 * 3600_000).toISOString();
    const { data: ms } = await sb.from("messages").select("sender, text, created_at, is_aix_generated").eq("conversation_id", r.conversation_id).gt("created_at", r.created_at).lte("created_at", end).order("created_at").limit(50);
    const nextCust = (ms ?? []).find((m) => m.sender === "customer");
    const until = nextCust ? Date.parse(nextCust.created_at) : t + 24 * 3600_000;
    const { data: ax } = await sb.from("aix_usage_logs").select("aix_type, created_at, sent_at").eq("conversation_id", r.conversation_id).gt("created_at", r.created_at).lte("created_at", new Date(until).toISOString()).order("created_at").limit(10);
    const staffText = (ms ?? []).filter((m) => m.sender !== "customer" && !m.is_aix_generated && Date.parse(m.created_at) <= until && String(m.text ?? "").trim().length > 10);
    const raw = key(r.la)!;
    const tag = `${r.conversation_id.slice(0, 8)} ${r.created_at.slice(5, 16)}Z ${raw} ds=${String(r.decision_source).slice(0, 50)}`;
    const src = String(r.decision_source ?? "").match(/two_stage_promise\(([^)]+)\)/)?.[1] ?? "other";
    const b = (bySrc[src] ??= { fixed: 0, worse: 0, content: 0, otherAix: 0, none: 0 });
    const k: keyof typeof cnt = (ax ?? []).some((a) => key(a.aix_type) === raw) ? "fixed" : (ax ?? []).length ? "otherAix"
      : staffText.some((m) => PROMISE_TXT_RE.test(m.text ?? "")) ? "worse" : staffText.length ? "content" : "none";
    cnt[k]++; b[k]++;
    // 線の当て（12/11 目読み）: 「直る」を、AIX の前にこちらが約束の文を打った（約束→AIX＝今の決まりどおり）か、すぐ AIX かに分け、
    // 番の直前のこちらの文がすでに約束か（約束済み）で割る。約束済み×すぐ AIX が多く、約束済みでない×約束が多ければ線は「約束済み」
    const firstAx = (ax ?? []).find((a) => key(a.aix_type) === raw);
    const promiseFirst = k === "fixed" && staffText.some((m) => PROMISE_TXT_RE.test(m.text ?? "") && firstAx && Date.parse(m.created_at) < Date.parse(firstAx.created_at));
    const { data: pv } = await sb.from("messages").select("sender, text, created_at, is_aix_generated").eq("conversation_id", r.conversation_id).lt("created_at", r.created_at).neq("sender", "customer").order("created_at", { ascending: false }).limit(1);
    const promised = !!pv?.[0] && PROMISE_TXT_RE.test(pv[0].text ?? "") && t - Date.parse(pv[0].created_at) < 6 * 3600_000;
    // 約束済みを2つに割る: 約束の後にお客様の発言が無い（会話の最後がこちらの約束＝同じ頼みの約束済み）／後にお客様が条件を足した・変えた
    let custAfter = false;
    if (promised) {
      const { count } = await sb.from("messages").select("id", { count: "exact", head: true }).eq("conversation_id", r.conversation_id).eq("sender", "customer").gt("created_at", pv![0].created_at).lte("created_at", r.created_at);
      custAfter = (count ?? 0) > 0;
    }
    const lk = (k === "fixed" ? (promiseFirst ? "約束→AIX" : "すぐAIX") : k === "worse" ? "約束" : k) + (promised ? (custAfter ? "|約束済み・後に客" : "|約束が最後") : "|未約束");
    line[src] ??= {}; line[src][lk] = (line[src][lk] ?? 0) + 1;
    {
      const { data: lastMs } = await sb.from("messages").select("id, sender, text").eq("conversation_id", r.conversation_id).lte("created_at", r.created_at).order("created_at", { ascending: false }).limit(20);
      const meaningful = (lastMs ?? []).filter((m) => String(m.text ?? "").trim());
      const lastCust = meaningful.find((m) => m.sender === "customer");
      const dk = `${r.conversation_id}:${lastCust?.id ?? r.created_at}`;
      if (seen.has(dk)) uniq.dup++;
      else {
        seen.add(dk);
        const u: keyof typeof noCustLine = k === "fixed" ? (promiseFirst ? "promiseThenAix" : "fixedNow") : k;
        uniq[u]++;
        if (meaningful[0] && meaningful[0].sender !== "customer") noCustLine[u]++;
      }
    }
    const lineEx = process.argv.find((x) => x.startsWith("--line-ex="))?.slice(10);
    if (lineEx && `${src}:${lk}` === lineEx) {
      const nx = staffText.find((m) => PROMISE_TXT_RE.test(m.text ?? "")) ?? staffText[0];
      const { data: lc } = await sb.from("messages").select("text").eq("conversation_id", r.conversation_id).lte("created_at", r.created_at).eq("sender", "customer").order("created_at", { ascending: false }).limit(1);
      console.log(`  線の例 ${tag}
      前のこちら(${pv?.[0]?.created_at?.slice(5, 16) ?? "-"})「${mask(pv?.[0]?.text ?? "").slice(0, 80)}」
      客「${mask(lc?.[0]?.text ?? "").slice(0, 70)}」
      次のこちら(${nx?.created_at?.slice(5, 16) ?? "-"})「${mask(nx?.text ?? "").slice(0, 80)}」`);
    }
    if (k === "fixed" && exF.length < EXAMPLES) {
      // --detail: 番の前の直近のこちらの文（約束済みか）・お客様の今の文（お礼・了承か・条件か）を伏せて出す（目読み用）
      if (process.argv.includes("--detail")) {
        const { data: prev } = await sb.from("messages").select("sender, text, created_at").eq("conversation_id", r.conversation_id).lte("created_at", r.created_at).order("created_at", { ascending: false }).limit(12);
        const cust = (prev ?? []).filter((m) => m.sender === "customer").slice(0, 2).reverse().map((m) => mask(m.text ?? "").slice(0, 70)).join(" ／ ");
        const staff = (prev ?? []).find((m) => m.sender !== "customer");
        exF.push(`${tag}\n      客「${cust}」\n      前のこちら(${staff ? staff.created_at.slice(5, 16) : "-"})「${mask(staff?.text ?? "").slice(0, 90)}」\n      押した ${(ax ?? []).map((a) => a.aix_type).join(",")}`);
      } else exF.push(tag);
    }
    if (k === "worse" && exW.length < EXAMPLES) exW.push(`${tag}「${mask(staffText[0].text ?? "").slice(0, 50)}」`);
  }
  console.log(`TWO_STAGE_KEEP_BRAIN_AIX の当て（${DAYS}日・ブレインの判断 ${rows.length}）: 対象 ${target.length}番`);
  console.log(`  直る（スタッフがブレインと同じ AIX）${cnt.fixed}・悪くなる（スタッフは約束の返信）${cnt.worse}・手打ちの中身（結果・答え＝AIX の中身を手で）${cnt.content}・別の AIX ${cnt.otherAix}・一手なし ${cnt.none}`);
  for (const [s2, v] of Object.entries(bySrc).sort((a, c) => (c[1].fixed + c[1].worse) - (a[1].fixed + a[1].worse))) console.log(`  2段 ${s2}: 直る ${v.fixed}・悪くなる ${v.worse}・中身 ${v.content}・別の AIX ${v.otherAix}・なし ${v.none}`);
  console.log(`  重複を除く（同じ番の判断の行を1つに）: すぐ AIX ${uniq.fixedNow}・約束→AIX（約束が要った） ${uniq.promiseThenAix}・約束の返信だけ ${uniq.worse}・手打ちの中身 ${uniq.content}・別の AIX ${uniq.otherAix}・なし ${uniq.none}（重複 ${uniq.dup}）`);
  console.log(`  線 お客様の新しい発言なし（TWO_STAGE_KEEP_AIX_NO_CUSTOMER_TURN）: すぐ AIX ${noCustLine.fixedNow}・約束→AIX ${noCustLine.promiseThenAix}・約束 ${noCustLine.worse}・手打ち ${noCustLine.content}・別の AIX ${noCustLine.otherAix}・なし ${noCustLine.none}`);
  for (const [s2, v] of Object.entries(line)) console.log(`  線 ${s2}: ${Object.entries(v).sort().map(([x, n]) => `${x} ${n}`).join("・")}`);
  for (const e of exF) console.log("  直る例 " + e);
  for (const e of exW) console.log("  悪くなる例 " + e);
})().catch((e) => { console.error(e); process.exit(1); });
