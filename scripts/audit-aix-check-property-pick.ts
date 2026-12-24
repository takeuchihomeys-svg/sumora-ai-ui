// scripts/audit-aix-check-property-pick.ts — AIX【物件確認した】の「どの物件の確認か」の外れを型ごとに数える（読むだけ・LLM なし・費用0）
//
// 2026-12-24 作業員W1（#1627・竹内さんの決め d2ea9e87「AIXの物件確認したの物件判断する部分かなり弱いので強化する」・提案タブ 0af039d7）
//   d2ea9e87「直す前に本番で外れの型を数える（スタッフが物件を選び直した・名前を直した・生成を使わなかった番を、型ごとに）。それから直す」
//   型の決め方は scripts/lib/check-property-pick.ts（純関数・試験 scripts/lib/__tests__/check-property-pick.test.ts）。
// 読む物（N 日・試験の会話は除く）:
//   ① 送った AIX【物件確認した】（aix_usage_logs）: 先入れ（prefill）・送った物件名・送った文
//   ② 生成（aix_generate_log・action_type=property_check_result）: 生成した時の画面の物件名（conditions_snapshot.property_names）・生成の文
//   ③ ほかの AIX の送信（aix_usage_logs の時刻と種類だけ）
//   ④ 手打ちの確認の結果（messages・スタッフ・AIX の送信の前後3分でない通・findConfirmReportSentence が当たる通）
// 実行（重い読み・夜だけ 22〜8時 JST）: npx tsx --env-file=.env.local scripts/audit-aix-check-property-pick.ts [--days=30] [--list] [--json=<道>]
//   顧客名・本文は出さない（会話は id8）。--list は物件名を画面に出す（ファイルに残さない）。--json は数だけ
import { writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { fetchAllRows } from "./lib/fetch-all-rows";
import { isTestConversation, isNoLineTestConversation } from "../app/lib/test-conversations";
import { findConfirmReportSentence } from "../app/lib/action-ledger";
import {
  classifySend, fieldTextMismatch, genChangeFor, genSessions, sessionUse, manualWithoutAix, manualReportKind,
  SEND_KIND_JA, SESSION_USE_JA, type CheckSendRow, type CheckGenRow, type SendKind, type SessionUse, type PrefillUseLike, type TimedRow,
} from "./lib/check-property-pick";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const has = (k: string) => process.argv.includes(`--${k}`);
const days = Number(arg("days") ?? 30) || 30;
const jstHour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", hour12: false }).format(new Date())) % 24;
if (jstHour >= 8 && jstHour < 22 && !has("force-day")) {
  console.error(`今は JST ${jstHour}時。重い読みは 22〜8時だけ（--force-day は統括役の許しがある時だけ）`);
  process.exit(2);
}
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
const notTest = (cid: string | null | undefined) => !!cid && !isTestConversation(cid) && !isNoLineTestConversation(cid);
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 1000) / 10}%` : "-");
const id8 = (s: string) => String(s ?? "").slice(0, 8);
const ms = (s: string) => Date.parse(s);
const jstWeek = (iso: string) => { const d = new Date(ms(iso) + 9 * 3600_000); const day = d.getUTCDay(); const mon = new Date(d.getTime() - ((day + 6) % 7) * 86400_000); return `${mon.getUTCMonth() + 1}/${mon.getUTCDate()}週`; };

type SendDb = { id: string; conversation_id: string; created_at: string; sent_at: string | null; check_pattern: string | null; property_names: string[] | null; prefill: Record<string, PrefillUseLike> | null; generated_text: string | null; was_edited: boolean | null };
type GenDb = { id: string; conversation_id: string; created_at: string; check_pattern: string | null; generated_text: string | null; pn: unknown };
type AixDb = { conversation_id: string; created_at: string; aix_type: string };
type MsgDb = { id: string; conversation_id: string; created_at: string; text: string | null; is_aix_generated: boolean | null };

async function main() {
  const t0 = Date.now();
  let reads = 0; // 読みの回数（頁ごとに1回・統括役 12/24「かかった秒と読みの回数を台帳 #1627 と結果の報告に書く」）
  const since = new Date(Date.now() - days * 864e5).toISOString();
  const genSince = new Date(Date.now() - (days + 1) * 864e5).toISOString();

  // ① 送った AIX【物件確認した】
  const sendsDb = await fetchAllRows<SendDb>((a, b) => (reads++, sb.from("aix_usage_logs")
    .select("id, conversation_id, created_at, sent_at, check_pattern, property_names, prefill, generated_text, was_edited")
    .eq("aix_type", "property_check_result").gte("created_at", since).order("created_at").order("id").range(a, b)), { label: "aix_usage_logs(check)" });
  const sends: Array<CheckSendRow & { edited: boolean | null }> = sendsDb.filter((r) => notTest(r.conversation_id)).map((r) => ({
    id: r.id, conversation_id: r.conversation_id, at: r.sent_at ?? r.created_at, check_pattern: r.check_pattern,
    property_names: r.property_names, prefill: r.prefill, text: r.generated_text, edited: r.was_edited,
  }));
  // ② 生成
  const gensDb = await fetchAllRows<GenDb>((a, b) => (reads++, sb.from("aix_generate_log")
    .select("id, conversation_id, created_at, check_pattern, generated_text, pn:conditions_snapshot->property_names")
    .eq("action_type", "property_check_result").gte("created_at", genSince).order("created_at").order("id").range(a, b)), { label: "aix_generate_log(check)" });
  const gens: CheckGenRow[] = gensDb.filter((r) => notTest(r.conversation_id)).map((r) => ({
    id: r.id, conversation_id: r.conversation_id, at: r.created_at, check_pattern: r.check_pattern,
    names: Array.isArray(r.pn) ? (r.pn as unknown[]).map((x) => String(x ?? "")).filter(Boolean) : null, text: r.generated_text,
  }));
  // ③ ほかの AIX の送信
  const aixDb = await fetchAllRows<AixDb>((a, b) => (reads++, sb.from("aix_usage_logs").select("conversation_id, created_at, aix_type")
    .gte("created_at", genSince).order("created_at").order("id").range(a, b)), { label: "aix_usage_logs(all)" });
  const allAix = aixDb.filter((r) => notTest(r.conversation_id));
  const otherAix: TimedRow[] = allAix.filter((r) => r.aix_type !== "property_check_result").map((r) => ({ conversation_id: r.conversation_id, at: r.created_at }));
  const checkSends: TimedRow[] = sends.map((s) => ({ conversation_id: s.conversation_id, at: s.at }));
  // ④ 手打ちの確認の結果（広い網で読んで、台帳と同じ見分け findConfirmReportSentence で絞る）
  //   統括役 12/24「日付の範囲（30日）を先に付けてから ilike を当てる。表の全部に ilike を当てない」: EXPLAIN（12/24）で idx_messages_created_at の範囲（約4,700行）を
  //   先に引き、sender と ilike はその行だけに当たる形（Bitmap Index Scan→Filter）を確かめた。gte を外したり or を先の読みに移したりしない
  const msgDb = await fetchAllRows<MsgDb>((a, b) => (reads++, sb.from("messages").select("id, conversation_id, created_at, text, is_aix_generated")
    .eq("sender", "staff").gte("created_at", since)
    .or("text.ilike.%確認%,text.ilike.%調べ%,text.ilike.%との事%,text.ilike.%とのこと%,text.ilike.%募集%,text.ilike.%申込%,text.ilike.%問い合わせ%,text.ilike.%交渉%")
    .order("created_at").order("id").range(a, b)), { label: "messages(staff)" });
  const aixByConv = new Map<string, number[]>();
  for (const r of allAix) aixByConv.set(r.conversation_id, [...(aixByConv.get(r.conversation_id) ?? []), ms(r.created_at)]);
  const nearAix = (cid: string, at: string) => (aixByConv.get(cid) ?? []).some((x) => Math.abs(x - ms(at)) <= 3 * 60_000);
  const manual: Array<TimedRow & { kind: "availability" | "other"; flagged: boolean }> = [];
  for (const m of msgDb) {
    if (!notTest(m.conversation_id) || nearAix(m.conversation_id, m.created_at)) continue;
    const s = findConfirmReportSentence(m.text ?? "");
    if (!s) continue;
    manual.push({ conversation_id: m.conversation_id, at: m.created_at, kind: manualReportKind(s), flagged: m.is_aix_generated === true });
  }

  // ---- ① 送った AIX の型 ----
  const kinds = new Map<SendKind, number>();
  const byPattern = new Map<string, Map<SendKind, number>>();
  const bySource = new Map<string, Map<SendKind, number>>();
  const byWeek = new Map<string, { n: number; miss: number; fix: number }>();
  const listOut: string[] = [];
  let multi = 0, mismatch = 0, mismatchBase = 0, edited = 0;
  const MISS = new Set<SendKind>(["A4_other_room", "A5_other_property", "A6_cleared", "B1_staff_filled", "B2a_empty_text_has_name", "B2b_empty_no_name", "B2c_empty_server_filled"]);
  const FIX = new Set<SendKind>(["A2_format_only", "A3_room_added_or_removed"]);
  const bump = (m: Map<string, Map<SendKind, number>>, k: string, kind: SendKind) => { const x = m.get(k) ?? new Map<SendKind, number>(); x.set(kind, (x.get(kind) ?? 0) + 1); m.set(k, x); };
  const sorted = [...sends].sort((a, b) => ms(a.at) - ms(b.at));
  const prevAt = new Map<string, string>();
  const gch = { withGen: 0, noGen: 0, regen: 0, lastDiff: 0, lastBase: 0, textChanged: 0, textBase: 0 };
  for (const s of sorted) {
    const v = classifySend(s);
    kinds.set(v.kind, (kinds.get(v.kind) ?? 0) + 1);
    bump(byPattern, s.check_pattern ?? "-", v.kind);
    if (v.source) bump(bySource, v.source, v.kind);
    const w = byWeek.get(jstWeek(s.at)) ?? { n: 0, miss: 0, fix: 0 };
    w.n++; if (MISS.has(v.kind)) w.miss++; if (FIX.has(v.kind)) w.fix++;
    byWeek.set(jstWeek(s.at), w);
    if ((s.property_names ?? []).length >= 2) multi++;
    if (s.edited) edited++;
    const mm = fieldTextMismatch(s);
    if (mm !== null) { mismatchBase++; if (mm) mismatch++; }
    const c = genChangeFor(s, gens, prevAt.get(s.conversation_id) ?? null);
    prevAt.set(s.conversation_id, s.at);
    if (c.gens) gch.withGen++; else gch.noGen++;
    if (c.regenOtherProperty) gch.regen++;
    if (c.lastGenFieldDiffers !== null) { gch.lastBase++; if (c.lastGenFieldDiffers) gch.lastDiff++; }
    if (c.textNameChanged !== null) { gch.textBase++; if (c.textNameChanged) gch.textChanged++; }
    if (has("list") && (MISS.has(v.kind) || FIX.has(v.kind) || mm || c.regenOtherProperty || c.lastGenFieldDiffers || c.textNameChanged)) {
      listOut.push(`${v.kind}\t${s.check_pattern ?? "-"}\t${id8(s.conversation_id)}\t${id8(s.id)}\t先入れ=${v.preValue ?? "-"}(${v.source ?? "-"})\t送った欄=${v.finalValue ?? "空"}\t記録=${(s.property_names ?? []).join("・") || "空"}${mm ? "\t欄と文が違う" : ""}${c.regenOtherProperty ? "\t生成し直しで物件を変えた" : ""}${c.lastGenFieldDiffers ? "\t最後の生成と欄が違う" : ""}${c.textNameChanged ? "\t文で物件名を直した" : ""}`);
    }
  }
  const N = sends.length;
  console.log(`AIX【物件確認した】の送信 ${N}通（${days}日・会話 ${new Set(sends.map((s) => s.conversation_id)).size}・試験の会話を除く）`);
  console.log(`  物件が2件以上の送信 ${multi}・文を直して送った（was_edited）${edited}（${pct(edited, N)}）`);
  console.log("\n① 物件名の欄の型（送った1通ごと）");
  for (const k of Object.keys(SEND_KIND_JA) as SendKind[]) console.log(`  ${SEND_KIND_JA[k]}: ${kinds.get(k) ?? 0}（${pct(kinds.get(k) ?? 0, N)}）`);
  const missN = [...kinds.entries()].filter(([k]) => MISS.has(k)).reduce((a, [, v]) => a + v, 0);
  const fixN = [...kinds.entries()].filter(([k]) => FIX.has(k)).reduce((a, [, v]) => a + v, 0);
  console.log(`  → 当たり（そのまま）${kinds.get("A1_kept") ?? 0}（${pct(kinds.get("A1_kept") ?? 0, N)}）・名前を直した ${fixN}（${pct(fixN, N)}）・外れ（選び直し・消した・先入れなし）${missN}（${pct(missN, N)}）`);
  console.log(`  欄の物件と送った文の物件名が違う: ${mismatch}／比べられた ${mismatchBase}（${pct(mismatch, mismatchBase)}）`);
  console.log("\n  確認の型ごと（多い順）  型 | 送信 | そのまま | 直した | 選び直し(A4+A5) | 消した | 先入れなし→人 | 空のまま(B2a/B2b/B2c)");
  for (const [p, m] of [...byPattern.entries()].sort((a, b) => [...b[1].values()].reduce((x, y) => x + y, 0) - [...a[1].values()].reduce((x, y) => x + y, 0))) {
    const g = (k: SendKind) => m.get(k) ?? 0;
    const tot = [...m.values()].reduce((x, y) => x + y, 0);
    console.log(`  ${p} | ${tot} | ${g("A1_kept")} | ${g("A2_format_only") + g("A3_room_added_or_removed")} | ${g("A4_other_room") + g("A5_other_property")} | ${g("A6_cleared")} | ${g("B1_staff_filled")} | ${g("B2a_empty_text_has_name")}/${g("B2b_empty_no_name")}/${g("B2c_empty_server_filled")}`);
  }
  console.log("\n  先入れの出所ごと  出所 | 先入れ | そのまま | 直した | 選び直し | 消した");
  for (const [src, m] of bySource) {
    const g = (k: SendKind) => m.get(k) ?? 0;
    const tot = [...m.values()].reduce((x, y) => x + y, 0);
    console.log(`  ${src} | ${tot} | ${g("A1_kept")}（${pct(g("A1_kept"), tot)}） | ${g("A2_format_only") + g("A3_room_added_or_removed")} | ${g("A4_other_room") + g("A5_other_property")} | ${g("A6_cleared")}`);
  }
  console.log("\n  週ごと  週 | 送信 | 外れ | 直した");
  for (const [wk, w] of [...byWeek.entries()]) console.log(`  ${wk} | ${w.n} | ${w.miss}（${pct(w.miss, w.n)}） | ${w.fix}`);

  // ---- 生成の後 ----
  console.log(`\n② 送る前の生成と送った物（60分以内・前の送信より後の生成）`);
  console.log(`  生成の記録あり ${gch.withGen}・無し ${gch.noGen}`);
  console.log(`  生成し直しで物件を変えた: ${gch.regen}（${pct(gch.regen, gch.withGen)}）`);
  console.log(`  最後の生成の欄と送った欄の物件が違う: ${gch.lastDiff}／比べられた ${gch.lastBase}（${pct(gch.lastDiff, gch.lastBase)}）`);
  console.log(`  最後の生成の文と送った文で物件名が違う（文で直した）: ${gch.textChanged}／比べられた ${gch.textBase}（${pct(gch.textChanged, gch.textBase)}）`);

  // ---- 生成を使わなかった ----
  const sessions = genSessions(gens.filter((g) => ms(g.at) >= ms(since)));
  const use = new Map<SessionUse, number>();
  const unusedByPattern = new Map<string, number>();
  for (const s of sessions) {
    const u = sessionUse(s, { checkSends, manualReports: manual, otherAix });
    use.set(u, (use.get(u) ?? 0) + 1);
    if (u !== "used") { const p = s.gens[s.gens.length - 1].check_pattern ?? "-"; unusedByPattern.set(p, (unusedByPattern.get(p) ?? 0) + 1); }
  }
  console.log(`\n③ 生成の回 ${sessions.length}（60分以内に続いた生成を1回・送信は回の後120分まで見る）`);
  for (const k of Object.keys(SESSION_USE_JA) as SessionUse[]) console.log(`  ${SESSION_USE_JA[k]}: ${use.get(k) ?? 0}（${pct(use.get(k) ?? 0, sessions.length)}）`);
  console.log(`  使わなかった回の確認の型: ${[...unusedByPattern.entries()].sort((a, b) => b[1] - a[1]).map(([p, n]) => `${p} ${n}`).join("・") || "-"}`);

  // ---- 手打ち ----
  const genRows: TimedRow[] = gens.map((g) => ({ conversation_id: g.conversation_id, at: g.at }));
  const noAix = manual.filter((m) => manualWithoutAix(m, genRows, checkSends));
  const av = noAix.filter((m) => m.kind === "availability").length;
  console.log(`\n④ 手打ちの確認の結果 ${manual.length}通（AIX の送信の前後3分を除く・印 is_aix_generated=true ${manual.filter((m) => m.flagged).length}）`);
  console.log(`  AIX を開かず手打ち（前120分に生成なし）: ${noAix.length}（募集状況 ${av}・それ以外 ${noAix.length - av}）`);
  console.log(`  比べ: AIX【物件確認した】の送信 ${N} に対して手打ち ${noAix.length}（AIX を使った割合 ${pct(N, N + noAix.length)}）`);

  const sec = Math.round((Date.now() - t0) / 100) / 10;
  console.log(`\n読み ${reads}回・${sec}秒（1回でも 5xx・時間切れなら、そこで止まり exit 1）`);
  if (has("list")) { console.log("\n--list（id8・物件名は画面だけ）"); for (const l of listOut) console.log("  " + l); }
  const jsonPath = arg("json");
  if (jsonPath) {
    writeFileSync(jsonPath, JSON.stringify({
      days, since, reads, sec, sends: N, multi, edited, kinds: Object.fromEntries(kinds), mismatch, mismatchBase,
      byPattern: Object.fromEntries([...byPattern].map(([k, m]) => [k, Object.fromEntries(m)])),
      bySource: Object.fromEntries([...bySource].map(([k, m]) => [k, Object.fromEntries(m)])),
      byWeek: Object.fromEntries(byWeek), genChange: gch, sessions: sessions.length, sessionUse: Object.fromEntries(use),
      unusedByPattern: Object.fromEntries(unusedByPattern), manual: manual.length, manualNoAix: noAix.length, manualNoAixAvailability: av,
    }, null, 1));
    console.log(`\n数だけを ${jsonPath} に書いた`);
  }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
