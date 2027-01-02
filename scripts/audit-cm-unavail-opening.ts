// scripts/audit-cm-unavail-opening.ts — AIX【物件確認した】会話を合わせる×物件なかった の、送った通の書き出しの型を数える（読むだけ・LLM 0・台帳 #2218 イ）
//
// 2027-01-02 作業員W2（統括役 01/02「イで進める・晩に読むだけ $0」）: AIX_CM_UNAVAIL_NAME_FIRST（pct:50）を上げるか戻すかの材料。
//   正解＝竹内さんが 12/26 より前に送った通の書き出し。決まりと数え方は scripts/lib/cm-unavail-opening-audit.ts（純関数・試験あり）。
//   出すのは数だけ（本文・物件名・名前は出さない・会話は id の頭8字だけ）。テスト用の会話（YUMA）は数えない。
//   営業時間（JST 9〜22時）は読まない（DB の決まり）。
// 実行: npx tsx --env-file=.env.local scripts/audit-cm-unavail-opening.ts [--since=2026-08-01] [--json=<書き出す道>]
import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { isTestConversation } from "../app/lib/test-conversations";
import { fetchAllRows } from "./lib/fetch-all-rows";
import { caseOf, tallyCases, verdictOfTally, OPENING_TYPES, CM_UNAVAIL_PCT_START, type AuditCase, type SentMsg, type UsageRow } from "./lib/cm-unavail-opening-audit";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const SINCE = arg("since", "2026-08-01T00:00:00+09:00");
const OUT = arg("json", "");

async function main() {
  const hourJst = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", hour12: false }).format(new Date())) % 24;
  if (hourJst >= 9 && hourJst < 22) { console.log(`営業時間（JST ${hourJst}時）は読まない（22時から）`); return; }
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
  // 1回の読みは 1,000行で黙って切れる（PostgREST）→ 頁で最後まで読む（並びは時刻＋id＝頁の境目で抜け・重なりが出ない）
  const us = await fetchAllRows<UsageRow>((a, b) => sb.from("aix_usage_logs")
    .select("conversation_id, created_at, line_message_id, generated_text, was_edited, property_names")
    .eq("aix_type", "property_check_result").eq("check_pattern", "unavailable").eq("conversation_match", true)
    .gte("created_at", new Date(Date.parse(SINCE)).toISOString()).order("created_at", { ascending: true }).order("id", { ascending: true }).range(a, b), { max: 20_000, label: "aix_usage_logs" });
  const presses = us.filter((u) => !isTestConversation(u.conversation_id));
  const ids = [...new Set(presses.map((u) => u.line_message_id).filter((x): x is string => !!x))];
  const byMsg = new Map<string, NonNullable<SentMsg>>();
  for (let i = 0; i < ids.length; i += 100) {
    const msgs = await fetchAllRows<{ line_message_id: string; text: string | null; staff_writer: string | null; staff_writer_confidence: string | null }>((a, b) => sb.from("messages")
      .select("line_message_id, text, staff_writer, staff_writer_confidence").in("line_message_id", ids.slice(i, i + 100)).order("id", { ascending: true }).range(a, b), { max: 5_000, label: "messages" });
    for (const m of msgs) byMsg.set(m.line_message_id, m);
  }
  const cases: AuditCase[] = presses.map((u) => caseOf(u, u.line_message_id ? byMsg.get(u.line_message_id) ?? null : null));
  const t = tallyCases(cases);
  const v = verdictOfTally(t);
  console.log(`押下 ${presses.length}（テストの会話を除く・${SINCE} から）・送った通が見つかった ${cases.filter((c) => c.sentFrom === "message").length}・直さず送った生成の文で代えた ${cases.filter((c) => c.sentFrom === "generated").length}・読めない ${cases.filter((c) => c.sentType === "読めない").length}`);
  console.log(`区切り: ${CM_UNAVAIL_PCT_START}（12/26 JST 0時＝ pct:50 を始めた日）`);
  for (const key of Object.keys(t).sort()) {
    const x = t[key];
    const types = OPENING_TYPES.filter((k) => x.byType[k]).map((k) => `${k} ${x.byType[k]}`).join("・");
    console.log(`- ${key}: ${x.n}件（${types}）・生成と同じ型 ${x.sameAsGen}/${x.withGen}・名前が押した物件と合う ${x.nameMatchesPress}/${x.nameWithPress}・直した ${x.edited}/${x.editedKnown}・生成の文で代えた ${x.fromGenerated}・前置き（お待たせ等）のある通 ${x.preface}`);
  }
  console.log(`判断の材料: ${v.verdict}（${v.why}）`);
  if (OUT) writeFileSync(OUT, JSON.stringify({ at: new Date().toISOString(), since: SINCE, presses: presses.length, tally: t, verdict: v, cases: cases.map((c) => ({ conv8: c.conv8, at: c.at, writer: c.writer, sentType: c.sentType, sentFrom: c.sentFrom, genType: c.genType, nameMatchesPress: c.nameMatchesPress, wasEdited: c.wasEdited, preface: c.preface })) }, null, 1));
}

main().catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); });
