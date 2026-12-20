// scripts/audit-move-in-later-reach.ts — 分かれ道「入居時期が先」（分:move_in_later）の番で、竹内さんの決め（#737・9e1690b14）と地図の次の一手と実際の一手を数える
//   （2026-12-16 作業員W3・台帳 #737・読むだけ・LLM なし・22時〜翌8時だけ・数と id8 だけ。純関数は scripts/lib/move-in-later-reach.ts）
//   番＝ブレインの判断（brain_decision_logs.digest.ar の分かれ道が move_in_later）の後の、こちらの最初の塊（24時間の内・書き手は全員・竹内さん本人は別に数える）。
//   入居までの日数は brain-core と同じ読み（お客様の未返信の文→無ければ条件の move_in_time・判断の時刻で）。条件の move_in_time は今の値（当時の値ではない＝注）。
// 実行: npx tsx --env-file=.env.local scripts/audit-move-in-later-reach.ts [--days=120] [--json=<file>]
import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { isTestConversation } from "../app/lib/test-conversations";
import { parseAr } from "../app/lib/route-misread-move";
import { resolveConditionMoveIn, moveInEarlyOk, ymdStr } from "../app/lib/contact-promise";
import { nightOk } from "./audit-weak-stations";
import { staffMoveOf, moveInLaterReachSummary, decidedMoveOf, bandOf, type ReachTurn } from "./lib/move-in-later-reach";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const P = (s: string) => Date.parse(s);
type M = { conversation_id: string; sender: string; text: string | null; created_at: string; staff_writer: string | null; staff_writer_confidence: string | null };

async function main() {
  if (!nightOk()) { console.log("DB の全件読みは 22時〜翌8時だけ"); return; }
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  const days = Number(arg("days", "120")) || 120; const since = new Date(Date.now() - days * 864e5).toISOString();
  async function pageAll<T>(table: string, cols: string, apply: (q: any) => any = (q) => q, col = "created_at"): Promise<T[]> { // eslint-disable-line @typescript-eslint/no-explicit-any
    const out: T[] = [];
    for (let f = 0; ; f += 1000) { const { data, error } = await apply(sb.from(table).select(cols).gte(col, since)).order(col).range(f, f + 999); if (error) throw new Error(`${table}: ${error.message}`); out.push(...((data ?? []) as T[])); if (!data || data.length < 1000) break; }
    return out;
  }
  const logs = (await pageAll<{ conversation_id: string; created_at: string; ar: string | null }>("brain_decision_logs", "conversation_id, created_at, ar:digest->>ar", (q) => q.like("digest->>ar", "%|move_in_later%")))
    .filter((l) => !isTestConversation(l.conversation_id) && parseAr(l.ar)?.branch === "move_in_later");
  const convs = [...new Set(logs.map((l) => l.conversation_id))];
  const msgs: M[] = []; const uses: Array<{ conversation_id: string; aix_type: string | null; created_at: string }> = [];
  for (let i = 0; i < convs.length; i += 50) {
    const ids = convs.slice(i, i + 50);
    msgs.push(...await pageAll<M>("messages", "conversation_id, sender, text, created_at, staff_writer, staff_writer_confidence", (q) => q.in("conversation_id", ids)));
    uses.push(...await pageAll<{ conversation_id: string; aix_type: string | null; created_at: string }>("aix_usage_logs", "conversation_id, aix_type, created_at", (q) => q.in("conversation_id", ids)));
  }
  const pcs: Array<{ conversation_id: string | null; move_in_time: string | null }> = [];
  for (let i = 0; i < convs.length; i += 100) { const { data } = await sb.from("property_customers").select("conversation_id, move_in_time").in("conversation_id", convs.slice(i, i + 100)); pcs.push(...((data ?? []) as typeof pcs)); }
  const mvOf = new Map(pcs.filter((p) => p.conversation_id).map((p) => [p.conversation_id!, p.move_in_time]));
  const byConv = new Map<string, M[]>(); for (const m of msgs) (byConv.get(m.conversation_id) ?? byConv.set(m.conversation_id, []).get(m.conversation_id)!).push(m);
  const turns: Array<ReachTurn & { at: string; firstAix: string | null }> = []; const seen = new Set<string>();
  for (const l of logs) {
    const list = byConv.get(l.conversation_id); if (!list) continue;
    const at = P(l.created_at);
    const k = list.findIndex((m) => m.sender !== "customer" && P(m.created_at) >= at && P(m.created_at) - at <= 864e5);
    if (k < 1 || list[k - 1].sender !== "customer") continue;
    const key = `${l.conversation_id}|${list[k].created_at}`; if (seen.has(key)) continue; seen.add(key);
    let s = k - 1; while (s > 0 && list[s - 1].sender === "customer") s--;
    const cust = list.slice(s, k).map((m) => m.text ?? "").join("\n");
    let e = k; const ours: string[] = []; while (e < list.length && list[e].sender !== "customer") { ours.push(list[e].text ?? ""); e++; }
    const end = e < list.length ? P(list[e].created_at) : Infinity;
    const firstAix = uses.filter((u) => u.conversation_id === l.conversation_id && u.aix_type && P(u.created_at) >= P(list[s].created_at) && P(u.created_at) < end).sort((a, b) => P(a.created_at) - P(b.created_at))[0]?.aix_type ?? null;
    const nowIso = l.created_at; const field = mvOf.get(l.conversation_id) ?? null;
    const mvT = resolveConditionMoveIn(cust, { nowIso, setAtIso: nowIso });
    const mv = mvT.kind === "future" ? mvT : resolveConditionMoveIn(field, { nowIso });
    const d = mv.kind === "future" ? Math.round((Date.parse(`${ymdStr(mv.start.ymd)}T00:00:00+09:00`) - at) / 864e5) : null;
    const earlyOk = moveInEarlyOk(cust) || moveInEarlyOk(field, { field: true });
    turns.push({ conv8: l.conversation_id.slice(0, 8), days: d, earlyOk, staff: staffMoveOf(firstAix, ours.join("\n")), takeuchi: list[k].staff_writer === "takeuchi" && list[k].staff_writer_confidence === "sure", at: list[k].created_at, firstAix });
  }
  const sm = moveInLaterReachSummary(turns), smT = moveInLaterReachSummary(turns.filter((t) => t.takeuchi));
  console.log(`分:move_in_later の判断 ${logs.length}回・会話 ${convs.length}・こちらの塊が続いた番 ${sm.n}（竹内さん本人 ${sm.nTakeuchi}）・${days}日`);
  const pr = (lab: string, x: typeof sm) => console.log(`  ${lab}: 読めた一手 ${x.judged}（other ${x.other}）・off の地図（時期の約束）と一致 ${x.offAgree}/${x.judged}・決め（on）と一致 ${x.onAgree}/${x.judged}・on で一手が変わる番 ${x.flips}/${x.n}・早めでもよい ${x.earlyOk}`);
  pr("全員", sm); pr("竹内さん本人", smT);
  for (const [b, v] of Object.entries(sm.byBand)) console.log(`  入居まで ${b}: ${v.n}番（探す ${v.search}・時期の約束 ${v.tell}・other ${v.other}）`);
  for (const t of turns) console.log(`   ${t.conv8} ${t.at.slice(0, 10)} 入居まで ${t.days ?? "不明"}日${t.earlyOk ? "・早めでも可" : ""}（${bandOf(t.days)}）→ 決め ${decidedMoveOf(t.days, t.earlyOk)}・実際 ${t.staff}${t.firstAix ? `（AIX ${t.firstAix}）` : ""}${t.takeuchi ? "・竹内さん" : ""}`);
  const json = arg("json"); if (json) { writeFileSync(json, JSON.stringify({ builtAt: new Date().toISOString(), days, summary: sm, takeuchi: smT, turns: turns.map(({ conv8, at, days: d, earlyOk, staff, takeuchi, firstAix }) => ({ conv8, at, days: d, earlyOk, staff, takeuchi, firstAix })) })); console.log(`書いた: ${json}`); }
}
if (require.main === module) main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
