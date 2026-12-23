// scripts/audit-aix-aim-nudge.ts — AIX_BRAIN_AIM_NUDGE（aix-aim-nudge.ts）を竹内さん本人の AIX の2通目に当てる（読むだけ・LLM なし）
// 2026-12-09 作業員L2（台帳 #796・87e7dba6）。
//   対象: 60日の aix_usage_logs（送った物）のうち、その送信の文（±3分の AIX の通）が全部 staff_writer=takeuchi の物。
//     定型の見積書・聞き取り・申込の案内・集合場所は外す（87e7dba6 の 194通と同じ外し方）。締めの行（ご査収・お気軽に）がある通だけ数える。
//   その時の地図の駅: 送信の5分前で切った customer-state（段階は aix_usage_logs.conversation_status）→ apply-route-map.locateApplyRoute。
//     ⚠ 本番の生成はブレインの meta.apply_route.node を読む。brain_decision_logs の digest.ar は 11/23 から（竹内さん本人の AIX の送信はそれより前）なので、ここは決まった計算で作り直す
//   数える物: ①竹内さんが一言を入れた番（内覧・申込）で、狙いから同じ向きを選べた割合 ②竹内さんが入れなかった番で添えてしまった数（誤り）
//   本文はファイルに出さない。画面に出す前後の文は maskPII＋短く（id8）。
// 実行: npx tsx --env-file=.env.local scripts/audit-aix-aim-nudge.ts [--days=60 | --since=2026-10-10] [--cache=<写しの json（本文入り・scratchpad に置く・git に入れない）>] [--show=20]
//   [--write-verdict=det-aim-nudge-<日付>] [--force]: 当て直しの判定の1行を係の結果の置き場（exam-queue/results）に書く（scripts/lib/det-audit-verdict.ts）
// 2026-12-24 作業員W1（統括役の頼み・束F/G の分け1の口）:
//   ① aix_usage_logs の読みは .limit(3000) だった＝1回 1,000行で静かに切れる（12/24 は60日で 1,063行＝新しい方が抜けていた）→ .range で全部読む
//   ② 悪化の線: 竹内さんが誘いを入れなかった通に添えた（誤添え）・竹内さんと違う向きを添えた。直った＝竹内さんと同じ一言を添えた。線は誤添え0
//      （12/05 の決め: 出口の決定論＝文の後に1行足すだけ・LLM の要求は変えない＝Claude の確かめ不要）
import { createClient } from "@supabase/supabase-js";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { loadCustomerStateInput } from "../app/lib/customer-state-server";
import { resolveCustomerState } from "../app/lib/customer-state";
import { locateApplyRoute } from "../app/lib/apply-route-map";
import { resolveAimNudgeKind, applyAimNudge, prevSecondInviteOf, HAS_VIEWING_INVITE_RE, HAS_APPLY_PUSH_RE, type AimNudgeKind } from "../app/lib/aix-aim-nudge";
import { maskPII } from "../app/lib/pii-mask";
import { fetchAllRows } from "./lib/fetch-all-rows";
import { examCacheRoot } from "./lib/llm-cassette";
import { detResultOf, writeDetResult, type DetWorse } from "./lib/det-audit-verdict";
import { join } from "node:path";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const DAYS = Number(arg("days", "60")), SINCE = arg("since"), CACHE = arg("cache"), SHOW = Number(arg("show", "20"));
const WRITE = arg("write-verdict"), FORCE = process.argv.includes("--force");
const EXCL = new Set(["estimate_sheet", "condition_hearing", "application_push", "meeting_place"]);
const CLOSING = /ご査収ください|お気軽にお申し付けください|お気軽にご連絡ください/;
type Row = { conv: string; type: string; at: string; status: string | null; texts: string[]; turn: string; node?: string | null; branch?: string | null; viewSched?: boolean };
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");

async function pull(): Promise<Row[]> {
  const since = SINCE ? new Date(SINCE).toISOString() : new Date(Date.now() - DAYS * 864e5).toISOString();
  const logs = await fetchAllRows<{ conversation_id: string; aix_type: string; sent_at: string; conversation_status: string | null }>((a, b) =>
    sb.from("aix_usage_logs").select("conversation_id, aix_type, sent_at, conversation_status").gte("sent_at", since).not("sent_at", "is", null).order("sent_at").order("id").range(a, b), { label: "aix_usage_logs", enabled: true });
  const rows: Row[] = [];
  const stCache = new Map<string, Awaited<ReturnType<typeof loadCustomerStateInput>>>();
  for (const a of (logs ?? []).filter((x) => !EXCL.has(x.aix_type))) {
    const t0 = Date.parse(a.sent_at);
    const { data: ms } = await sb.from("messages").select("sender, text, created_at, staff_writer, is_aix_generated").eq("conversation_id", a.conversation_id)
      .gte("created_at", new Date(t0 - 3 * 864e5).toISOString()).lte("created_at", new Date(t0 + 3 * 60e3).toISOString()).order("created_at");
    const mine = (ms ?? []).filter((m) => m.is_aix_generated && m.sender !== "customer" && Math.abs(Date.parse(m.created_at) - t0) <= 3 * 60e3 && (m.text ?? "").trim() && !(m.text ?? "").startsWith("["));
    if (!mine.length || !mine.every((m) => m.staff_writer === "takeuchi")) continue;
    const before = (ms ?? []).filter((m) => Date.parse(m.created_at) < t0 - 3 * 60e3);
    let i = before.length - 1; const turn: string[] = [];
    while (i >= 0 && before[i].sender === "customer") { turn.unshift(before[i].text ?? ""); i--; }
    const r: Row = { conv: a.conversation_id, type: a.aix_type, at: a.sent_at, status: a.conversation_status ?? null, texts: mine.map((m) => m.text ?? ""), turn: turn.join("\n").slice(-600) };
    if (!stCache.has(r.conv)) { try { stCache.set(r.conv, await loadCustomerStateInput(r.conv)); } catch { stCache.set(r.conv, null); } }
    const base = stCache.get(r.conv);
    if (base) {
      const cut = t0 - 5 * 60e3; const le = (s: string | null | undefined) => !s || Date.parse(s) <= cut;
      const st = resolveCustomerState({ ...base, now: cut, messages: base.messages.filter((m) => le(m.createdAt)), aixRows: base.aixRows.filter((x) => le(x.sent_at ?? x.created_at)),
        recordedFacts: base.recordedFacts.filter((f) => le(f.sent_at)), sentProperties: base.sentProperties.filter((p) => le(p.sent_at)), viewingHistory: base.viewingHistory.filter((v) => le(v.created_at)),
        lineTasks: (base.lineTasks ?? []).filter((x) => le(x.created_at)), brainPhase: null, brainPhaseUpdatedAt: null, brainSituation: null,
        status: r.status ?? base.status, isPostApply: r.status === "applying" ? base.isPostApply : false, statusManualBackAt: null });
      const loc = locateApplyRoute({ stage: st.stage, searching: st.searching, ledger: { propertiesSentCount: st.properties.filter((p) => p.sentByUs).length, pickupPromisedUnfulfilled: false, estimateSent: false, conditionAsked: false }, customerTurnText: r.turn, nowMs: cut });
      r.node = loc.node; r.branch = loc.branch; r.viewSched = !!st.upcomingViewing;
    }
    rows.push(r);
    await new Promise((res) => setTimeout(res, 40));
  }
  return rows;
}

(async () => {
  const rows: Row[] = CACHE && existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, "utf8")) : await pull();
  if (CACHE && !existsSync(CACHE)) writeFileSync(CACHE, JSON.stringify(rows));
  const takeuchiKind = (t: string): AimNudgeKind | null => (HAS_APPLY_PUSH_RE.test(t) ? "apply" : HAS_VIEWING_INVITE_RE.test(t) ? "viewing" : null);
  const short = (s: string) => maskPII(s).replace(/\s+/g, " ").slice(-90);
  rows.sort((a, b) => a.at.localeCompare(b.at));
  const prevTexts = new Map<string, { at: number; texts: string[] }[]>();
  //   前の2通目は「竹内さん本人の送信」だけから取る（本番はこの会話のこちらの AIX の通を全部見る）。同じ送信（5分以内）の別の行は前に数えない
  const prevOf = (r: Row) => prevSecondInviteOf((prevTexts.get(r.conv) ?? []).filter((p) => Date.parse(r.at) - p.at > 5 * 60e3).slice().reverse().flatMap((p) => p.texts));
  let finalSame = 0;
  let pop = 0, withNudge = 0, same = 0, sameViewing = 0, nViewing = 0, sameApply = 0, nApply = 0, noNudge = 0, wrongAdd = 0;
  const wrong: string[] = [], missed: string[] = [], reasons = new Map<string, number>();
  const worseCases: DetWorse[] = [], fixedCases: string[] = [];
  const caseId = (r: Row) => `${r.conv.slice(0, 8)} ${r.at.slice(5, 10)} ${r.type}`;
  for (const r of rows) {
    const body = r.texts.find((t) => CLOSING.test(t));
    const prevInvite = prevOf(r);
    const list = prevTexts.get(r.conv) ?? []; list.push({ at: Date.parse(r.at), texts: r.texts }); prevTexts.set(r.conv, list);
    if (!body) continue;
    pop++;
    const tk = takeuchiKind(r.texts.join("\n"));
    const k = resolveAimNudgeKind({ node: r.node, branch: r.branch, customerTurnText: r.turn, viewingScheduled: r.viewSched });
    reasons.set(k.reason.replace(/:.*/, ""), (reasons.get(k.reason.replace(/:.*/, "")) ?? 0) + 1);
    if (tk) {
      withNudge++; if (tk === "viewing") nViewing++; else nApply++;
      const fin = applyAimNudge({ node: r.node, branch: r.branch, customerTurnText: r.turn, body: body.replace(HAS_APPLY_PUSH_RE, "").replace(HAS_VIEWING_INVITE_RE, ""), viewingScheduled: r.viewSched, prevInvite });
      if (fin.added === tk) { finalSame++; fixedCases.push(caseId(r)); }
      else if (fin.added) worseCases.push({ id: caseId(r), why: `違う向き:${fin.added}≠竹内さん${tk}` });
      if (k.kind === tk) { same++; if (tk === "viewing") sameViewing++; else sameApply++; }
      else if (missed.length < SHOW) missed.push(`${r.conv.slice(0, 8)} ${r.at.slice(5, 10)} ${r.type} 駅=${r.node}/${r.branch ?? "-"} 竹内=${tk} 決め=${k.kind ?? "なし"}(${k.reason})`);
    } else {
      noNudge++;
      const a = applyAimNudge({ node: r.node, branch: r.branch, customerTurnText: r.turn, body, viewingScheduled: r.viewSched, prevInvite });
      if (a.added) { wrongAdd++; worseCases.push({ id: caseId(r), why: `誤添え:${a.added}` }); if (wrong.length < SHOW) wrong.push(`${r.conv.slice(0, 8)} ${r.at.slice(5, 10)} ${r.type} 駅=${r.node}/${r.branch ?? "-"} 足した=${a.added}(${a.reason})\n    客: ${short(r.turn) || "（無し）"}\n    竹内さんの2通目: ${short(body)}`); }
    }
  }
  const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : "—");
  console.log(`# AIX_BRAIN_AIM_NUDGE を竹内さん本人の AIX の2通目に当てた（${SINCE ? `${SINCE} から` : `${DAYS}日`}・対象 ${rows.length}通・締めの行がある通 ${pop}）\n`);
  console.log(`① 竹内さんが一言を入れた番 ${withNudge}（内覧 ${nViewing}・申込 ${nApply}）: 同じ向きを選べた ${same}（${pct(same, withNudge)}）＝内覧 ${sameViewing}/${nViewing}・申込 ${sameApply}/${nApply}`);
  console.log(`   うち前の2通目の書き方の門も通して実際に同じ一言を添える番 ${finalSame}（${pct(finalSame, withNudge)}）`);
  console.log(`② 竹内さんが入れなかった番 ${noNudge}: 添えてしまった（誤り） ${wrongAdd}（${pct(wrongAdd, noNudge)}）`);
  console.log(`決めの理由の内訳: ${[...reasons].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join("・")}`);
  console.log(`\n## 誤って添えた番（先頭 ${SHOW}）\n${wrong.join("\n")}`);
  console.log(`\n## 竹内さんが入れたのに選べなかった番（先頭 ${SHOW}）\n${missed.join("\n")}`);
  if (WRITE) {
    const res = detResultOf({
      label: WRITE, owner: arg("owner", "作業員W1"), switch: "AIX_BRAIN_AIM_NUDGE",
      source: `scripts/audit-aix-aim-nudge.ts（${SINCE ? `${SINCE} から` : `${DAYS}日`}・竹内さん本人の AIX の2通目で締めの行がある通 ${pop}／対象 ${rows.length}）`,
      compared: pop, worse: worseCases, fixed: fixedCases,
      line: "竹内さんが誘いを入れなかった通に添えた（誤添え）・竹内さんと違う向きを添えた＝悪化。竹内さんと同じ一言を添えた＝直った。線は誤添え0",
      claudeExempt: "出口の決定論（12/05）: 文の後に1行足すだけ・LLM の要求は変えない",
      note: `竹内さんが入れた番 ${withNudge}・同じ一言を添える ${finalSame}・入れなかった番 ${noNudge}・誤添え ${wrongAdd}`,
    });
    const w = writeDetResult(join(examCacheRoot(), "exam-queue", "results"), res, { force: FORCE });
    console.log(`\n判定の1行を書いた: ${w.file}${w.overwrote ? "（上書き）" : ""}\n  ${res.verdict}`);
  }
})().catch((e) => { console.error(e); process.exit(1); });
