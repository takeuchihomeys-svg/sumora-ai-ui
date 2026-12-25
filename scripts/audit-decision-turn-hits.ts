// scripts/audit-decision-turn-hits.ts — 竹内さんの決め8行（設計知見 74bae3ff の軸で分かれる見込みの行）が本番の N 日で何番に当たるかを数える（読むだけ・LLM なし・費用0）
//
// 2026-12-24 作業員W1（#1600・統括役 12/24「軸の9行は、今日は竹内さんに聞きません。22時以降に、9行それぞれが30日で何番に当たるかを数えてください（費用0）。
//   その数の多い順に、明日の昼に統括役が予想付きでまとめて聞きます」・3696fe20 は 69491851 を採るので外す＝聞くのは残りの8行）。
//   当て方は scripts/lib/decision-turn-hits.ts（純関数・試験 scripts/lib/__tests__/decision-turn-hits.test.ts）。網は目安（決定論の語の網・LLM の読みではない）。
// 読む物（試験の会話は除く・数えるのは 対象外: でない番だけ）:
//   ① line_watch_turns（N＋14日・前の14日は「前の番で押した AIX」に使うだけ）: 会話・番の時刻・場面・窓で押した AIX・書き手（verdict_detail.staff_writer）
//   ② messages（その会話の N＋30日）: 送り手・本文・時刻・AIX の文か・画像／ファイル／引用／物件の印（本文は網に当てるだけで出さない）
// 実行（夜だけ 22〜8時 JST・12/24 の実測で 44日の番 1,021行・129会話・発言 7,803行＝読み 約20回）:
//   npx tsx --env-file=.env.local scripts/audit-decision-turn-hits.ts [--days=30] [--json=<道>]
//   顧客名・本文は出さない（数と会話の id8 だけ）。--json も数だけ
import { writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { fetchAllRows } from "./lib/fetch-all-rows";
import { isTestConversation, isNoLineTestConversation } from "../app/lib/test-conversations";
import { buildHitTurns, countDecisionHits, DECISION_HITS, type DecisionCount, type HitMsg, type WatchTurnRow } from "./lib/decision-turn-hits";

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
const AXIS_JA: Record<string, string> = { stage: "段", role: "役目", property_state: "物件の状態" };
const fmt = (o: Record<string, number>) => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join("・") || "-";

type TurnDb = { conversation_id: string; customer_turn_at: string; scene_key: string | null; staff_aix: unknown; writer: string | null };
type MsgDb = HitMsg & { conversation_id: string };

async function main() {
  const t0 = Date.now();
  const sinceMs = t0 - days * 864e5;
  const turnSince = new Date(sinceMs - 14 * 864e5).toISOString();
  const msgSince = new Date(sinceMs - 30 * 864e5).toISOString();
  let reads = 0;

  // ① 番（前の14日も読む＝前の番の AIX）
  const turnsDb = await fetchAllRows<TurnDb>((a, b) => { reads++; return sb.from("line_watch_turns")
    .select("conversation_id, customer_turn_at, scene_key, staff_aix, writer:verdict_detail->>staff_writer")
    .gte("customer_turn_at", turnSince).order("customer_turn_at").order("id").range(a, b); }, { label: "line_watch_turns" });
  const rows: WatchTurnRow[] = turnsDb.filter((r) => notTest(r.conversation_id));

  // ② 発言（会話20件ずつ）
  const convs = [...new Set(rows.filter((r) => Date.parse(r.customer_turn_at) >= sinceMs).map((r) => r.conversation_id))];
  const msgsByConv = new Map<string, HitMsg[]>();
  for (let i = 0; i < convs.length; i += 20) {
    const chunk = convs.slice(i, i + 20);
    const part = await fetchAllRows<MsgDb>((a, b) => { reads++; return sb.from("messages")
      .select("conversation_id, sender, text, created_at, is_aix_generated, image_url, file_url, quoted_message_id, referenced_property_id")
      .in("conversation_id", chunk).gte("created_at", msgSince).order("created_at").order("id").range(a, b); }, { label: "messages" });
    for (const m of part) { const l = msgsByConv.get(m.conversation_id); if (l) l.push(m); else msgsByConv.set(m.conversation_id, [m]); }
  }

  // 番を作って数える（対象外: の番は数えない・前の番の AIX には使う）
  const all = buildHitTurns(rows, msgsByConv, sinceMs, t0);
  const turns = all.filter((t) => !String(t.scene ?? "").startsWith("対象外"));
  const counts = countDecisionHits(turns);
  const nT = turns.filter((t) => t.writer === "takeuchi").length;
  const sec = Math.round((Date.now() - t0) / 100) / 10;

  console.log(`竹内さんの決め8行の当たり（${days}日・番 ${turns.length}（対象外を除く・全部 ${all.length}）・会話 ${new Set(turns.map((t) => t.conv)).size}・竹内さんの番 ${nT}・読み ${reads}回・${sec}秒）`);
  console.log("  当たる番の多い順（網は目安・語の網）。軸＝その行が分かれる見込みの軸の値ごとの番。スタッフ＝窓で実際にした事（手打ちの「全力」「新着」・文か AIX の「内覧」・押した AIX）");
  counts.forEach((c: DecisionCount, i) => {
    console.log(`${i + 1}. ${c.kb}（${AXIS_JA[c.axis] ?? c.axis}）${c.title}`);
    console.log(`   当たる番 ${c.n}（竹内さん ${c.nTakeuchi}）｜軸: ${fmt(c.byAxis)}｜竹内さんの番の軸: ${fmt(c.byAxisTakeuchi)}`);
    console.log(`   スタッフ: 全力 ${c.practice.zenryoku}（${pct(c.practice.zenryoku, c.n)}）・新着 ${c.practice.shinchaku}（${pct(c.practice.shinchaku, c.n)}）・内覧 ${c.practice.viewing}（${pct(c.practice.viewing, c.n)}）・AIX ${fmt(c.practice.aix)}`);
    console.log(`   会話: ${c.convs.join(" ") || "-"}`);
  });
  const jsonPath = arg("json");
  if (jsonPath) {
    writeFileSync(jsonPath, JSON.stringify({ at: new Date(t0).toISOString(), days, turns: turns.length, turnsAll: all.length, takeuchiTurns: nT, reads, sec, rows: DECISION_HITS.length, counts }, null, 2));
    console.log(`json: ${jsonPath}（数と会話の id8 だけ）`);
  }
}

main().catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); });
