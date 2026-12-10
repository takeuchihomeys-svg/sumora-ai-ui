// scripts/audit-read-to-use.ts — ブレインの読み→使い先の連携のボトルネックを型ごとに数える（LLM なし・費用 0・本番 DB は読むだけ）
//
// 2026-12-10 作業員F（竹内さん 12/10 KB P1「この連携の部分ちゃんとおこなうように 変なボトルネックとなっている部分がある可能性もある
//   その点も含めて徹底的に改善するようにする」・統括役の頼み）。分け方は scripts/lib/read-to-use.ts（純関数）。
//   ① 素の読み（digest.la＝LLM の AIX）と最終が違った番を、勝った決まり（decision_source の最後）ごとに。スタッフの実際の一手（actual_*）が
//      素の読みと同じ＝「読めていたのに別の物が勝った」／最終と同じ＝決まりが正しく直した
//   ② 組み立て（digest.tm）と最終の AIX の食い違い（組み立ては返信1通なのに最終は AIX・その逆）
//   ③ 2つの用の番（digest.tc に返信・約束・AIX のうち2種以上）を1通（single）にした番と、その中でスタッフが AIX を送った番
//   ④ 影が赤なのにそのまま出た（机 not_aix→最終 AIX・門 unsafe→そのまま）＝ scripts/lib/shadow-red-sent.ts を期間だけ延ばして
//   ⑥⑦ 2026-12-10 統括役の最優先: ブレインの後ろの書き換えの台帳（scripts/lib/brain-override-ledger.ts）ごとに、書き換えた番と実送信での正誤（⑥ ブレイン側・⑦ 文の出口と最終チェック）
//   ⑤ 画面のピッカーのおすすめ（page.tsx の20通の語の写し）と、スタッフの実際の選び・ブレインの読んだ質問（digest.q）の食い違い
//   会話 id は頭8字だけ。文は出さない（質問の話題の語だけ）。テストの会話は除く。
// 実行（重い読み＝夜 22時〜8時だけ）:
//   npx tsx --env-file=.env.local scripts/audit-read-to-use.ts [--days=30] [--json=scripts/.replay-out/read-to-use-<日>.json]
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { isTestConversation } from "../app/lib/test-conversations";
import { countShadowRedSent, shadowRedSentLine } from "./lib/shadow-red-sent";
import { OVERRIDE_LEDGER, ledgerOfDs, ledgerOfExit, winnerSeg, judgeEdit, draftBased, KEPT_LINE, DROPPED_LINE } from "./lib/brain-override-ledger";
import { aixKey, winnerRule, parseTc, twoPurposeKinds, planFinalClash, pickerPropertyCheck, pickerEstimate, pickerApplication, pickerPropertySend, pickerGreeting, questionTopic, bump, topN, type Tally, type Msg } from "./lib/read-to-use";

const arg = (k: string, d: string) => (process.argv.find((a) => a.startsWith(`--${k}=`)) ?? "").split("=")[1] || d;
const DAYS = Number(arg("days", "30"));
const JSON_OUT = arg("json", "");

type Row = { conversation_id: string; created_at: string; suggested_action: string | null; suggested_reply_mode: string | null; decision_source: string | null; actual_aix_type: string | null; actual_check_pattern: string | null; actual_at: string | null; la: string | null; tm: string | null; tc: string | null; q: string[] | null };

/** 最終の AIX（返信の道の番は action が残っていても AIX ではない＝初回の guard:first_contact が auto_reply＋action の形） */
const finalAixOf = (r: Pick<Row, "suggested_action" | "suggested_reply_mode">): string | null => (r.suggested_reply_mode === "aix" ? r.suggested_action : null);
const POST_APPLY = new Set(["applying", "application", "screening", "contract", "approved", "closed_won", "closed_lost", "lost"]);

async function main() {
  const h = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", hour12: false }).format(new Date()));
  if (h >= 8 && h < 22 && !process.argv.includes("--small")) { console.error("重い読みは 22時〜8時だけ（--small で 1日分だけ試せる）"); process.exit(1); }
  const days = process.argv.includes("--small") ? 1 : DAYS;
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const rows: Row[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from("brain_decision_logs")
      .select("conversation_id, created_at, suggested_action, suggested_reply_mode, decision_source, actual_aix_type, actual_check_pattern, actual_at, la:digest->>la, tm:digest->>tm, tc:digest->>tc, q:digest->q")
      .gte("created_at", since).order("created_at", { ascending: true }).range(from, from + 999);
    if (error) throw new Error(error.message);
    rows.push(...((data ?? []) as Row[]));
    if (!data || data.length < 1000) break;
  }
  const live = rows.filter((r) => !isTestConversation(r.conversation_id));
  const out: Record<string, unknown> = { days, turns: live.length };
  const lines: string[] = [`# ブレインの読み→使い先（${days}日・番 ${live.length}）`];

  // ① 素の読みと最終の食い違い
  const lost: Tally = {}, fixed: Tally = {}, other: Tally = {}, open: Tally = {};
  const lostEx: Record<string, string[]> = {};
  let diff = 0;
  for (const r of live) {
    if (!r.la) continue;
    const raw = aixKey(r.la), fin = aixKey(finalAixOf(r));
    if (raw === fin) continue;
    diff++;
    const rule = winnerRule(r.decision_source);
    if (!r.actual_at) { bump(open, rule); continue; }
    const act = aixKey(r.actual_aix_type);
    if (act === raw) { bump(lost, rule); (lostEx[rule] ??= []).length < 3 && lostEx[rule].push(`${r.conversation_id.slice(0, 8)}:${raw}→${fin}`); }
    else if (act === fin) bump(fixed, rule);
    else bump(other, rule);
  }
  lines.push(`\n## ① 素の読み（LLM の AIX）と最終が違った番 ${diff}（勝った決まりごと・実際の一手がある番）`);
  lines.push(`| 勝った決まり | 読めていたのに負けた（実際＝素の読み） | 決まりが正しかった（実際＝最終） | どちらでもない | 実際がまだ | 例 |`, `|---|---|---|---|---|---|`);
  const rules = new Set([...Object.keys(lost), ...Object.keys(fixed), ...Object.keys(other), ...Object.keys(open)]);
  for (const k of [...rules].sort((a, b) => (lost[b] ?? 0) - (lost[a] ?? 0))) lines.push(`| ${k} | ${lost[k] ?? 0} | ${fixed[k] ?? 0} | ${other[k] ?? 0} | ${open[k] ?? 0} | ${(lostEx[k] ?? []).join(" ")} |`);
  out.raw_vs_final = { diff, lost, fixed, other, open };

  // ② 組み立てと最終の食い違い／③ 2つの用を1通
  const clash: Tally = {}, orders: Tally = {}, two: Tally = {}, twoSingle: Tally = {}, twoSingleStaffAix: Tally = {};
  const clashEx: string[] = [];
  for (const r of live) {
    if (r.tm) bump(orders, r.tm.split(":")[0]);
    const c = planFinalClash(r.tm, finalAixOf(r));
    if (c) { bump(clash, c); if (clashEx.length < 4) clashEx.push(`${r.conversation_id.slice(0, 8)}:${r.tm}/${aixKey(finalAixOf(r))}`); }
    const kinds = twoPurposeKinds(parseTc(r.tc));
    if (!kinds) continue;
    bump(two, kinds);
    if (r.tm?.startsWith("single")) {
      bump(twoSingle, kinds);
      if (r.actual_at && r.actual_aix_type) bump(twoSingleStaffAix, kinds);
    }
  }
  lines.push(`\n## ② 組み立て（tm）と最終の AIX の食い違い`, ...topN(clash).map(([k, v]) => `- ${k}: ${v}`), `- 例: ${clashEx.join(" ")}`);
  lines.push(`- 組み立ての型の数: ${topN(orders).map(([k, v]) => `${k} ${v}`).join("・")}`);
  lines.push(`\n## ③ 2つの用の番（tc に2種以上）→ 1通にした番（うちスタッフは AIX を送った）`);
  for (const [k, v] of topN(two)) lines.push(`- ${k}: ${v}番 → 1通 ${twoSingle[k] ?? 0}（スタッフ AIX ${twoSingleStaffAix[k] ?? 0}）`);
  out.plan = { clash, orders, two, twoSingle, twoSingleStaffAix };

  // ④ 影が赤なのにそのまま出た
  const red = await countShadowRedSent(sb as never, { nowMs: Date.now(), hours: days * 24 });
  lines.push(`\n## ④ 影が赤なのにそのまま出た`, shadowRedSentLine(red, days * 24));
  out.shadow_red = red;
  // ④の2 机 not_aix→最終 AIX の番の全部（C の試験の問題の元・id8 と時刻 UTC・申込以降は外す）
  {
    const deskList: string[] = [];
    for (let from = 0; ; from += 1000) {
      const { data } = await sb.from("brain_decision_logs").select("conversation_id, created_at, suggested_action, suggested_reply_mode, conversation_status, sb:digest->ad->>sb")
        .gte("created_at", since).eq("digest->ad->>sb", "not_aix").order("created_at", { ascending: true }).range(from, from + 999);
      for (const d of (data ?? []) as Array<{ conversation_id: string; created_at: string; suggested_action: string | null; suggested_reply_mode: string | null; conversation_status: string | null }>) {
        if (isTestConversation(d.conversation_id) || POST_APPLY.has(String(d.conversation_status ?? "")) || !finalAixOf(d)) continue;
        deskList.push(`${d.conversation_id.slice(0, 8)} ${d.created_at.slice(0, 19)}Z ${aixKey(d.suggested_action)}`);
      }
      if (!data || data.length < 1000) break;
    }
    lines.push(`- 机 not_aix→最終 AIX の番（申込以降・テストを除く）${deskList.length}番:`, ...deskList.map((x) => `  - ${x}`));
    out.desk_red_list = deskList;
  }

  // ⑤ ピッカーのおすすめ
  const { data: logs } = await sb.from("aix_usage_logs").select("conversation_id, aix_type, check_pattern, app_sub_mode, picker_choices, created_at")
    .gte("created_at", since).in("aix_type", ["property_check_result", "estimate_sheet", "application_push", "property_send", "greeting_viewing"]).limit(3000);
  const pk: Record<string, Tally> = {};
  const pcMiss: Tally = {};
  const pcEx: string[] = [];
  for (const l of (logs ?? []) as Array<{ conversation_id: string; aix_type: string; check_pattern: string | null; app_sub_mode: string | null; picker_choices: Record<string, unknown> | null; created_at: string }>) {
    if (isTestConversation(l.conversation_id)) continue;
    const { data: m } = await sb.from("messages").select("sender, text").eq("conversation_id", l.conversation_id).lt("created_at", l.created_at).order("created_at", { ascending: false }).limit(20);
    const last20 = ((m ?? []) as Msg[]).reverse();
    const t = (pk[l.aix_type] ??= {});
    if (l.aix_type === "property_check_result") {
      const sug = pickerPropertyCheck(last20) ?? "(なし)";
      const act = l.check_pattern ?? "(なし)";
      bump(t, `おすすめ ${sug} → 実際 ${act}`);
      const before = live.filter((r) => r.conversation_id === l.conversation_id && r.created_at <= l.created_at).pop();
      const qt = before?.q?.length ? questionTopic(before.q) : null;
      if (qt && sug !== "(なし)" && qt !== sug) { bump(pcMiss, `質問 ${qt} ／ おすすめ ${sug}`); if (pcEx.length < 4) pcEx.push(l.conversation_id.slice(0, 8)); }
    } else if (l.aix_type === "estimate_sheet") bump(t, `おすすめ ${pickerEstimate(last20)}`);
    else if (l.aix_type === "application_push") bump(t, `おすすめ ${pickerApplication(last20)} → 実際 ${l.app_sub_mode ?? "(なし)"}`);
    else if (l.aix_type === "property_send") bump(t, `おすすめ ${pickerPropertySend(last20)} → 実際 ${String((l.picker_choices ?? {}).pickup_type ?? (l.picker_choices ?? {}).new_arrival_apply ?? "(なし)")}`);
    else bump(t, `おすすめ ${pickerGreeting(last20)}`);
  }
  lines.push(`\n## ⑤ 画面のピッカーのおすすめ（page.tsx の両側20通の語）と実際`);
  for (const [k, t] of Object.entries(pk)) lines.push(`- ${k}: ${topN(t, 8).map(([a, v]) => `${a} ${v}`).join("・")}`);
  lines.push(`- 管理会社に確認した: ブレインの読んだ質問の話題とおすすめが違った ${Object.values(pcMiss).reduce((a, b) => a + b, 0)}（${topN(pcMiss).map(([a, v]) => `${a} ${v}`).join("・")}）例 ${pcEx.join(" ")}`);
  const { data: apl } = await sb.from("action_pattern_logs").select("action_type, source").gte("created_at", since).like("action_type", "%submode%").limit(2000);
  lines.push(`- ピッカーの予測の記録（action_pattern_logs の *submode）: ${(apl ?? []).length} 行（AIX の送信 ${(logs ?? []).length} 通に対して）`);
  out.picker = { pk, pcMiss, aplRows: (apl ?? []).length };

  // ⑥ ブレインの後ろの書き換えの台帳（ブレイン側）: decision_source の勝った決まりごとに、書き換えた番と実送信での正誤
  //   2026-12-10 統括役の最優先（竹内さん「変なルールとぶつかっておかしくなっているのか？」）。台帳は scripts/lib/brain-override-ledger.ts
  {
    type B = { fired: number; changed: number; right: number; wrong: number; other: number; open: number; ex: string[] };
    const by: Record<string, B> = {};
    const unknown: Tally = {};
    const z = (): B => ({ fired: 0, changed: 0, right: 0, wrong: 0, other: 0, open: 0, ex: [] });
    for (const r of live) {
      const row = ledgerOfDs(r.decision_source);
      const raw = r.la ? aixKey(r.la) : null, fin = aixKey(finalAixOf(r));
      // ds が llm のままで素の読みと最終が違う番＝tcLeadAix・aix_follows_contract（AIX→AIX）の跡（rw@llm）
      const key = row ? `${row.id} ${row.name}` : (raw && raw !== fin ? "B01/B20 rw@llm（tcLeadAix・aix_follows_contract AIX→AIX）" : null);
      if (!key) { const seg = winnerSeg(r.decision_source); if (seg !== "llm") bump(unknown, seg); continue; }
      const b = (by[key] ??= z());
      b.fired++;
      if (raw === null || raw === fin) continue; // 素の読みが無い・同じ＝書き換えていない
      b.changed++;
      if (!r.actual_at) { b.open++; continue; }
      const act = aixKey(r.actual_aix_type);
      if (act === fin) b.right++;
      else if (act === raw) { b.wrong++; if (b.ex.length < 4) b.ex.push(`${r.conversation_id.slice(0, 8)} ${r.created_at.slice(5, 16)}Z ${raw}→${fin}`); }
      else b.other++;
    }
    lines.push(`\n## ⑥ ブレインの後ろの書き換え（ブレイン側・台帳 ${OVERRIDE_LEDGER.filter((x) => x.layer === "brain").length} 行）: 当たった番・書き換えた番（素の読み≠最終）と実送信での正誤`);
    lines.push(`| 台帳 | 当たった | 書き換えた | 正しかった（実際＝最終） | 外れ（実際＝素の読み） | どちらでもない | 実際まだ | 外れの例 |`, `|---|---|---|---|---|---|---|---|`);
    for (const [k, b] of Object.entries(by).sort((a, c) => c[1].wrong - a[1].wrong || c[1].changed - a[1].changed)) lines.push(`| ${k} | ${b.fired} | ${b.changed} | ${b.right} | ${b.wrong} | ${b.other} | ${b.open} | ${b.ex.join("・")} |`);
    lines.push(`- 台帳に無い勝った決まり（足す候補）: ${topN(unknown, 20).map(([k, v]) => `${k} ${v}`).join("・") || "なし"}`);
    lines.push(`- 跡が DB に無い行（数えられない）: ${OVERRIDE_LEDGER.filter((x) => x.trace === "none" || x.trace === "log").map((x) => x.id).join("・")}`);
    out.override_brain = { by, unknown };
  }

  // ⑦ ブレインの後ろの書き換え（文の出口・最終チェック）: 送った番の控え（ai_reply_examples の exitEdits）で、消した文・足した文をスタッフの送った文と比べる
  {
    type X = { turns: number; right: number; wrong: number; unsure: number; ex: string[] };
    const by: Record<string, X> = {};
    const unknown: Tally = {};
    let examples = 0, withEdits = 0, judged = 0;
    type C8 = { turns: number; viewBrain: number; viewDropped: number; h4: number; h4StaffNo: number; h4StaffYes: number; ex: string[] };
    const cellTally: Record<string, C8> = {};
    const VIEW_RE = /内覧|内見|ご案内させて/;
    const CONF_RE = /確認(?:させて|出来次第|でき次第|しご連絡)/;
    for (let from = 0; ; from += 500) {
      const { data, error } = await sb.from("ai_reply_examples")
        .select("conversation_id, created_at, ai_draft, sent_reply, edits:reply_context_snapshot->postprocess->exitEdits, bdir:reply_context_snapshot->>brainReplyDirection, cell:reply_context_snapshot->turnPair->>ruleId, misses:reply_context_snapshot->turnContract->misses")
        .gte("created_at", since).not("ai_draft", "is", null).not("sent_reply", "is", null).order("created_at", { ascending: true }).range(from, from + 499);
      if (error) { lines.push(`- ⑦ 読めない: ${error.message}`); break; }
      for (const e of (data ?? []) as Array<{ conversation_id: string | null; created_at: string; ai_draft: string; sent_reply: string; edits: Array<{ exit: string; gen?: number; removed?: string[]; added?: string[] }> | null; bdir: string | null; cell: string | null; misses: string[] | null }>) {
        if (!e.conversation_id || isTestConversation(e.conversation_id)) continue;
        examples++;
        // ⑧ 54f412ce の型（PAIR_MATRIX の型が方向の先頭に立ち、ブレインの方向の内覧を落とす・H4 の確認の約束が残る）を型ごとに
        {
          const cell = e.cell || "(型なし)";
          const c8 = (cellTally[cell] ??= { turns: 0, viewBrain: 0, viewDropped: 0, h4: 0, h4StaffNo: 0, h4StaffYes: 0, ex: [] });
          c8.turns++;
          if (e.bdir && VIEW_RE.test(e.bdir)) { c8.viewBrain++; if (!VIEW_RE.test(e.ai_draft) && VIEW_RE.test(e.sent_reply)) { c8.viewDropped++; if (c8.ex.length < 4) c8.ex.push(`${e.conversation_id.slice(0, 8)} ${e.created_at.slice(5, 16)}Z`); } }
          if (Array.isArray(e.misses) && e.misses.some((m) => String(m).startsWith("H4")) && CONF_RE.test(e.ai_draft)) { c8.h4++; if (CONF_RE.test(e.sent_reply)) c8.h4StaffYes++; else c8.h4StaffNo++; }
        }
        if (!Array.isArray(e.edits) || !e.edits.length) continue;
        withEdits++;
        if (!draftBased(e.ai_draft, e.sent_reply)) continue; // スタッフが下書きと別の文を書いた番は判定しない
        judged++;
        for (const ed of e.edits) {
          const row = ledgerOfExit(ed.exit);
          if (!row) bump(unknown, ed.exit);
          const key = row ? `${row.id} ${row.name}` : `? ${ed.exit}`;
          const x = (by[key] ??= { turns: 0, right: 0, wrong: 0, unsure: 0, ex: [] });
          x.turns++;
          const j = judgeEdit(ed.removed ?? [], ed.added ?? [], e.sent_reply);
          x.right += j.right; x.wrong += j.wrong; x.unsure += j.unsure;
          if (j.wrong && x.ex.length < 4) x.ex.push(`${e.conversation_id.slice(0, 8)} ${e.created_at.slice(5, 16)}Z`);
        }
      }
      if (!data || data.length < 500) break;
    }
    lines.push(`\n## ⑦ ブレインの後ろの書き換え（文の出口・最終チェック）: 送った番 ${examples}・書き換えあり ${withEdits}・下書きを元に送った番で判定 ${judged}`);
    lines.push(`- 判定: 消した文をスタッフも送らなかった・足した文をスタッフも送った＝正しい／逆＝外れ（文の2字の組の含まれ ${KEPT_LINE} 以上で残った・${DROPPED_LINE} 以下で無い・間は不明）`);
    lines.push(`| 台帳 | 番 | 正しかった文 | 外れた文 | 不明 | 外れの例 |`, `|---|---|---|---|---|---|`);
    for (const [k, x] of Object.entries(by).sort((a, c) => c[1].wrong - a[1].wrong || c[1].turns - a[1].turns)) lines.push(`| ${k}${OVERRIDE_LEDGER.find((r) => k.startsWith(r.id + " "))?.safety ? "（安全）" : ""} | ${x.turns} | ${x.right} | ${x.wrong} | ${x.unsure} | ${x.ex.join("・")} |`);
    lines.push(`- 台帳に無い出口（足す候補）: ${topN(unknown, 20).map(([k, v]) => `${k} ${v}`).join("・") || "なし"}`);
    out.override_exit = { examples, withEdits, judged, by, unknown };
    lines.push(`
## ⑧ 生成の前の型（PAIR_MATRIX の ruleId・台帳 P02）がブレインの方向を上書きした番（54f412ce の型・送った番 ${examples}）`);
    lines.push(`| 型 | 番 | ブレインの方向に内覧 | うち下書きに内覧が無くスタッフは内覧を送った | H4（本質に無い確認の約束）が下書きに残った | うちスタッフは確認を送らなかった | スタッフも確認を送った | 例 |`, `|---|---|---|---|---|---|---|---|`);
    for (const [k, c] of Object.entries(cellTally).sort((a, b) => (b[1].viewDropped + b[1].h4StaffNo) - (a[1].viewDropped + a[1].h4StaffNo) || b[1].turns - a[1].turns).slice(0, 25)) lines.push(`| ${k} | ${c.turns} | ${c.viewBrain} | ${c.viewDropped} | ${c.h4} | ${c.h4StaffNo} | ${c.h4StaffYes} | ${c.ex.join("・")} |`);
    out.cell_override = cellTally;
  }

  console.log(lines.join("\n"));
  if (JSON_OUT) { mkdirSync(dirname(JSON_OUT), { recursive: true }); writeFileSync(JSON_OUT, JSON.stringify(out, null, 2)); }
}
main().catch((e) => { console.error(e); process.exit(1); });
