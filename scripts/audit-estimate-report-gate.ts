// scripts/audit-estimate-report-gate.ts — 60日の下書きで出口の門が消した「見積作成宣言の繰り返し」を、ESTIMATE_REPORT_NOT_PROMISE の入口
//   （直前のこちらの塊が送った報告だけ）で読み直す（読むだけ・LLM なし・夜だけ・費用0）
//
// 2026-12-23 W2（台帳 #1474・#744・KB 246945a7）: 20732 は物件オススメのカードの締め「🌟最大限割引しました初期費用の御見積書同封させて頂きました！」
//   （送った報告）を旧の見積の語の網が「約束済み」と読み、別の2件への初めての見積の約束を消していた。本番で同じ形が何番あるかを数える。
//   分け方:
//     A 塊が送った報告だけ（スイッチの入口）: 報告の物件が読めた／読めない（読めない時は今まで通り消す）、消した文が報告の物件を指すか（指す時は今まで通り消す）
//     B 塊に本当の約束か混ざり（今まで通り）／C 旧の網に当たらない（旗は本物の記録から＝スイッチは変えない）
//   スタッフの実際の一手（番の後〜次のお客様の発言まで・最大24時間）: 本当の見積の約束の文（台帳の網）か見積書の AIX があれば「消しすぎ」
//   （消した約束が要った）、どちらも無ければ「消してよかった」。今の物件（ブレインの current_properties）は記録に無いので、
//   A のうち「スイッチで残る」は、物件が読めて消した文が報告の物件を指さない番＝上限の見込み
// 実行（22〜9時だけ）: npx tsx --env-file=.env.local scripts/audit-estimate-report-gate.ts [--days=60]
//   名指しの試し（昼も可・狭い読み）: --watch-ids=20732（line_watch_turns の id の会話だけを読む）
import { createClient } from "@supabase/supabase-js";
import { isTestConversation } from "../app/lib/test-conversations";
import { readStaffEstimateReport } from "../app/lib/estimate-report-read";
import { STAFF_ESTIMATE_DECL_RE } from "../app/lib/reply-context";
import { latestStaffBlock } from "../app/lib/done-state";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const DAYS = Number(arg("days", "60"));
const WATCH_IDS = arg("watch-ids", "").split(",").map(Number).filter(Boolean);
if (!WATCH_IDS.length) {
  const h = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", hour12: false }).format(new Date())) % 24;
  if (h >= 9 && h < 22) { console.error("昼（9〜22時）は重い読みをしない"); process.exit(1); }
}
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
const since = new Date(Date.now() - DAYS * 86400_000).toISOString();
const RULE = "見積作成宣言の繰り返し";
const squash = (s: string) => String(s ?? "").normalize("NFKC").replace(/\s+/g, "");
/** 報告の物件の名前（「建物 1203号室」）→ 建物と号室（消した文が同じ物件を指すかを生の字で見る＝AI はカードの見出しの名前を写して書く） */
const buildingOf = (n: string) => squash(n).replace(/[0-9]{2,4}号室$/, "");
const roomOf = (n: string) => squash(n).match(/([0-9]{2,4})号室$/)?.[1] ?? null;

(async () => {
  type Ex = { id: string; conversation_id: string; created_at: string; ge: Array<{ rule?: string; before?: string }> | null };
  let convs: string[] | null = null;
  if (WATCH_IDS.length) {
    const { data: wt, error: we } = await sb.from("line_watch_turns").select("conversation_id").in("id", WATCH_IDS);
    if (we) throw we;
    convs = [...new Set(((wt ?? []) as Array<{ conversation_id: string }>).map((w) => w.conversation_id))];
  }
  const hits: Ex[] = [];
  let scanned = 0;
  for (let from = 0; ; from += 1000) {
    let q = sb.from("ai_reply_examples").select("id, conversation_id, created_at, ge:reply_context_snapshot->postprocess->gateEdits")
      .gte("created_at", since).eq("entry_source", "line_reply").not("reply_context_snapshot", "is", null);
    if (convs) q = q.in("conversation_id", convs);
    const { data, error } = await q.order("created_at").range(from, from + 999);
    if (error) throw error;
    scanned += (data ?? []).length;
    for (const r of (data ?? []) as Ex[]) if (Array.isArray(r.ge) && r.ge.some((e) => e?.rule === RULE) && !isTestConversation(r.conversation_id)) hits.push(r);
    if (!data || data.length < 1000) break;
  }
  console.log(`出口の門の「${RULE}」（${DAYS}日・下書き ${scanned}・消しのあった下書き ${hits.length}）`);
  type Cls = "A_named_other" | "A_named_same" | "A_unnamed" | "B_promise_or_mixed" | "C_not_legacy";
  const CLS_JA: Record<Cls, string> = {
    A_named_other: "A 報告だけ・物件が読めて消した文は別の物件か物件なし（スイッチで残る見込み）",
    A_named_same: "A 報告だけ・消した文が報告の物件を指す（今まで通り消す）",
    A_unnamed: "A 報告だけ・報告の物件が読めない（今まで通り消す）",
    B_promise_or_mixed: "B 塊に本当の約束か混ざり（今まで通り）",
    C_not_legacy: "C 旧の網に当たらない（旗は本物の記録から・今まで通り）",
  };
  const tally = new Map<Cls, { over: number; ok: number; ex: string[] }>();
  const seen = new Set<string>();
  for (const r of hits) {
    const { data: before } = await sb.from("messages").select("id, sender, text, created_at").eq("conversation_id", r.conversation_id).lte("created_at", r.created_at).order("created_at", { ascending: false }).limit(40);
    const lastCust = (before ?? []).find((m) => m.sender === "customer" && String(m.text ?? "").trim());
    const dk = `${r.conversation_id}:${lastCust?.id ?? r.created_at}`;
    if (seen.has(dk)) continue; // 同じ番の下書きの作り直しは1つに
    seen.add(dk);
    const lines = [...(before ?? [])].reverse().map((m) => ({ sender: m.sender === "customer" ? "customer" as const : "staff" as const, text: String(m.text ?? ""), t: Number.isFinite(Date.parse(m.created_at)) ? Date.parse(m.created_at) : null }));
    const block = latestStaffBlock(lines).text ?? "";
    const read = readStaffEstimateReport(block);
    const deleted = (r.ge ?? []).filter((e) => e?.rule === RULE).map((e) => String(e.before ?? ""));
    let cls: Cls;
    if (!read.legacy) cls = "C_not_legacy";
    else if (!read.reportOnly) cls = "B_promise_or_mixed";
    else if (!read.names.length) cls = "A_unnamed";
    else {
      const same = deleted.some((d) => { const sd = squash(d); return read.names.some((n) => { const b = buildingOf(n), rm = roomOf(n); return (b.length >= 3 && sd.includes(b)) || (!!rm && sd.includes(`${rm}号室`)); }); });
      cls = same ? "A_named_same" : "A_named_other";
    }
    // スタッフの実際の一手（番の後〜次のお客様の発言まで・最大24時間）
    const t = Date.parse(r.created_at);
    const { data: after } = await sb.from("messages").select("sender, text, created_at, is_aix_generated").eq("conversation_id", r.conversation_id).gt("created_at", r.created_at).lte("created_at", new Date(t + 24 * 3600_000).toISOString()).order("created_at").limit(40);
    const nextCust = (after ?? []).find((m) => m.sender === "customer");
    const until = nextCust ? Date.parse(nextCust.created_at) : t + 24 * 3600_000;
    const staffPromise = (after ?? []).some((m) => m.sender !== "customer" && !m.is_aix_generated && Date.parse(m.created_at) <= until && STAFF_ESTIMATE_DECL_RE.test(String(m.text ?? "")));
    const { count: estAix } = await sb.from("aix_usage_logs").select("id", { count: "exact", head: true }).eq("conversation_id", r.conversation_id).eq("aix_type", "estimate_sheet").gt("created_at", r.created_at).lte("created_at", new Date(until).toISOString());
    const over = staffPromise || (estAix ?? 0) > 0;
    const c = tally.get(cls) ?? { over: 0, ok: 0, ex: [] };
    if (over) c.over++; else c.ok++;
    if (c.ex.length < 6) c.ex.push(`${r.conversation_id.slice(0, 8)} ${r.created_at.slice(5, 16)}Z 報告${read.reports.length}・名前${read.names.length}・${over ? (staffPromise ? "スタッフ約束" : "見積書AIX") : "一手に見積なし"}`);
    tally.set(cls, c);
  }
  console.log(`番（同じ番の作り直しを1つに）: ${seen.size}`);
  for (const cls of Object.keys(CLS_JA) as Cls[]) {
    const c = tally.get(cls);
    if (!c) { console.log(`  ${CLS_JA[cls]}: 0`); continue; }
    console.log(`  ${CLS_JA[cls]}: ${c.over + c.ok}番（消しすぎ＝スタッフは見積の約束か見積書 ${c.over}・消してよかった ${c.ok}）`);
    for (const e of c.ex) console.log(`      ${e}`);
  }
  const a = tally.get("A_named_other");
  console.log(`→ スイッチで残る見込み（上限）${a ? a.over + a.ok : 0}番のうち、直る（消しすぎだった）${a?.over ?? 0}・残しすぎの恐れ（スタッフの一手に見積なし）${a?.ok ?? 0}`);

  // ── 2) 本番の番（line_watch_turns）: ai_reply_examples はスタッフがこの道具で送った番だけ（20732 の 12/07 03:41 の下書きは無い）＝取りこぼしを別に数える。
  //   スタッフの一手（staff_texts）に本当の見積の約束があり、下書き（draft_last）に見積の約束が無い番を、直前のこちらの塊が送った報告だけかで分ける
  //   （報告だけ＝門が staff_promised で約束の文を消した恐れのある番の上限。消した文そのものは記録に無い）
  type Wt = { id: number; conversation_id: string; customer_turn_at: string; draft_last: string | null; staff_texts: Array<{ text?: string }> | null };
  const wts: Wt[] = [];
  for (let from = 0; ; from += 1000) {
    let q = sb.from("line_watch_turns").select("id, conversation_id, customer_turn_at, draft_last, staff_texts").gte("customer_turn_at", since);
    if (convs) q = q.in("conversation_id", convs);
    const { data, error } = await q.order("id").range(from, from + 999);
    if (error) throw error;
    wts.push(...((data ?? []) as Wt[]));
    if (!data || data.length < 1000) break;
  }
  const cand = wts.filter((w) => !isTestConversation(w.conversation_id) && !!w.draft_last && !STAFF_ESTIMATE_DECL_RE.test(w.draft_last)
    && (w.staff_texts ?? []).some((x) => STAFF_ESTIMATE_DECL_RE.test(String(x?.text ?? ""))));
  let rOnly = 0, rNamed = 0, legacyOther = 0, notLegacy = 0;
  const exR: string[] = [];
  for (const w of cand) {
    const { data: before } = await sb.from("messages").select("sender, text, created_at").eq("conversation_id", w.conversation_id).lt("created_at", w.customer_turn_at).order("created_at", { ascending: false }).limit(40);
    const lines = [...(before ?? [])].reverse().map((m) => ({ sender: m.sender === "customer" ? "customer" as const : "staff" as const, text: String(m.text ?? ""), t: Number.isFinite(Date.parse(m.created_at)) ? Date.parse(m.created_at) : null }));
    const read = readStaffEstimateReport(latestStaffBlock(lines).text ?? "");
    if (!read.legacy) { notLegacy++; continue; }
    if (!read.reportOnly) { legacyOther++; continue; }
    rOnly++;
    if (read.names.length) rNamed++;
    if (exR.length < 10) exR.push(`${w.id}（${w.conversation_id.slice(0, 8)}）報告${read.reports.length}・名前${read.names.length}`);
  }
  console.log(`\n本番の番（${DAYS}日・${wts.length}番）: スタッフは見積の約束・下書きに見積の約束なし ${cand.length}番 → 直前の塊が送った報告だけ ${rOnly}（物件が読めた ${rNamed}＝スイッチで直りうる上限）・本当の約束か混ざり ${legacyOther}・旧の網に当たらない ${notLegacy}`);
  if (exR.length) console.log(`  報告だけの番: ${exR.join("｜")}`);
})().catch((e) => { console.error(e); process.exit(1); });
