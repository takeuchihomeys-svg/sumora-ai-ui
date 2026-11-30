// scripts/audit-weak-stations.ts — 弱い駅（内覧の予定・見積・入居が先・延期・他社で内覧）を、本番の番で 駅×こちらの前の通（v4）×竹内さんの一手 に分けて数える
//   （台帳 #687・統括役の決め 11/30・読むだけ・LLM なし・22時〜翌8時だけ・数と id8 だけ）
// 2026-11-30 作業員A: 番＝ブレインの判断（brain_decision_logs.digest.ar の駅）の後の、竹内さん本人のこちらの塊（24時間の内）。一手＝塊の最初の AIX、無ければ返信の締めの読み（replyAsMove）か「返信」。
//   駅ごとに gap-subdivide.scoreAxes で 分けた時に一手が一番決まる軸 を出す（細分化の案の元）。
// 実行: npx tsx --env-file=.env.local scripts/audit-weak-stations.ts [--days=60] [--json=<file>]
import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { isTestConversation } from "../app/lib/test-conversations";
import { parseAr, replyAsMove } from "../app/lib/route-misread-move";
import { oursKindOf } from "../app/lib/aix-usage-context";
import { customerIntentOf } from "../app/lib/aix-meaning-learn";
import { matchSubstateOf } from "../app/lib/turn-aims-after";
import { scoreAxes, type GapTurn } from "./lib/gap-subdivide";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const P = (s: string) => Date.parse(s);
export function nightOk(nowMs = Date.now()): boolean { const h = new Date(nowMs + 9 * 3600e3).getUTCHours(); return h >= 22 || h < 8; }
/** 数える駅（統括役が挙げた弱い駅の上位） */
export const WEAK_STATIONS: ReadonlySet<string> = new Set(["pickup", "viewing_scheduled", "estimate", "分:move_in_later", "分:postponed", "分:other_agent_viewing", "分:condition_change", "分:screening_concern"]);
export const stationKeyOf = (node: string | null, branch: string | null) => (branch ? `分:${branch}` : node ?? "");

type M = { conversation_id: string; sender: string; text: string | null; created_at: string; staff_writer: string | null; staff_writer_confidence: string | null };
type U = { conversation_id: string; aix_type: string | null; created_at: string };

async function main() {
  if (!nightOk()) { console.log("DB の全件読みは 22時〜翌8時だけ"); return; }
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  const days = Number(arg("days", "60")) || 60; const since = new Date(Date.now() - days * 864e5).toISOString();
  async function pageAll<T>(table: string, cols: string, apply: (q: any) => any = (q) => q): Promise<T[]> { // eslint-disable-line @typescript-eslint/no-explicit-any
    const out: T[] = [];
    for (let f = 0; ; f += 1000) { const { data, error } = await apply(sb.from(table).select(cols).gte("created_at", since)).order("created_at").range(f, f + 999); if (error) throw new Error(`${table}: ${error.message}`); out.push(...((data ?? []) as T[])); if (!data || data.length < 1000) break; }
    return out;
  }
  const logs = (await pageAll<{ conversation_id: string; created_at: string; ar: string | null }>("brain_decision_logs", "conversation_id, created_at, ar:digest->>ar", (q) => q.not("digest->>ar", "is", null))).filter((l) => !isTestConversation(l.conversation_id));
  const msgs = (await pageAll<M>("messages", "conversation_id, sender, text, created_at, staff_writer, staff_writer_confidence")).filter((m) => !isTestConversation(m.conversation_id));
  const uses = (await pageAll<U>("aix_usage_logs", "conversation_id, aix_type, created_at")).filter((u) => u.aix_type);
  // 2026-11-30: ピックアップの駅の分かれ目の候補（竹内さんの決め 11/26: 送れる候補が揃っているか）＝その時点で作られていてまだ送っていないピックアップの行
  const picks = await pageAll<{ conversation_id: string | null; created_at: string; sent_at: string | null }>("property_pickups", "conversation_id, created_at, sent_at", (q) => q.not("conversation_id", "is", null));
  const picksBy = new Map<string, Array<{ created_at: string; sent_at: string | null }>>(); for (const k of picks) (picksBy.get(k.conversation_id!) ?? picksBy.set(k.conversation_id!, []).get(k.conversation_id!)!).push(k);
  const candsAt = (conv: string, t: number) => ((picksBy.get(conv) ?? []).filter((k) => P(k.created_at) <= t && (!k.sent_at || P(k.sent_at) > t)).length ? "揃っている" : "無い");
  const byConv = new Map<string, M[]>(); for (const m of msgs) (byConv.get(m.conversation_id) ?? byConv.set(m.conversation_id, []).get(m.conversation_id)!).push(m);
  const usesBy = new Map<string, U[]>(); for (const u of uses) (usesBy.get(u.conversation_id) ?? usesBy.set(u.conversation_id, []).get(u.conversation_id)!).push(u);
  const turnsBy = new Map<string, GapTurn[]>(); const seen = new Set<string>();
  for (const l of logs) {
    const loc = parseAr(l.ar); if (!loc) continue;
    const st = stationKeyOf(loc.node, loc.branch); if (!WEAK_STATIONS.has(st)) continue;
    const list = byConv.get(l.conversation_id); if (!list) continue;
    const at = P(l.created_at);
    // 判断の後の最初のこちらの通（24時間の内）が竹内さん本人の塊の頭
    const k = list.findIndex((m) => m.sender !== "customer" && P(m.created_at) >= at && P(m.created_at) - at <= 864e5);
    if (k < 1 || list[k - 1].sender !== "customer") continue;
    const first = list[k]; if (!(first.staff_writer === "takeuchi" && first.staff_writer_confidence === "sure")) continue;
    const key = `${l.conversation_id}|${first.created_at}`; if (seen.has(key)) continue; seen.add(key);
    let s = k - 1; while (s > 0 && list[s - 1].sender === "customer") s--;
    const custText = list.slice(s, k).map((m) => m.text ?? "").join("\n");
    const prevOurs = s > 0 ? list[s - 1].text : null;
    let e = k; const ours: string[] = []; while (e < list.length && list[e].sender !== "customer") { ours.push(list[e].text ?? ""); e++; }
    const end = e < list.length ? P(list[e].created_at) : Infinity;
    const aix = (usesBy.get(l.conversation_id) ?? []).filter((u) => P(u.created_at) >= P(list[s].created_at) && P(u.created_at) < end).map((u) => u.aix_type!);
    const act = aix[0] ? `AIX:${aix[0]}` : (() => { const m = replyAsMove(ours.join("\n")); return m ? `返信（${m} の働き）` : "返信"; })();
    const prevAix = (usesBy.get(l.conversation_id) ?? []).filter((u) => P(u.created_at) < P(list[s].created_at)).at(-1)?.aix_type ?? "なし";
    (turnsBy.get(st) ?? turnsBy.set(st, []).get(st)!).push({ conv: l.conversation_id.slice(0, 8), act, axes: { ours: oursKindOf(prevOurs), cust: customerIntentOf(custText), substate: matchSubstateOf(custText)?.id ?? null, prevAix, cands: candsAt(l.conversation_id, P(first.created_at)) } });
  }
  const out: Record<string, unknown> = {};
  console.log(`弱い駅の 駅×前の通（v4）×竹内さんの一手（${days}日・竹内さん本人の番）:`);
  for (const [st, ts] of [...turnsBy].sort((a, b) => b[1].length - a[1].length)) {
    const c = new Map<string, Map<string, number>>();
    for (const t of ts) { const o = String(t.axes.ours); const m = c.get(o) ?? new Map<string, number>(); m.set(t.act, (m.get(t.act) ?? 0) + 1); c.set(o, m); }
    console.log(`\n■ ${st}（${ts.length}番）`);
    for (const [o, m] of [...c].sort((a, b) => [...b[1].values()].reduce((x, y) => x + y, 0) - [...a[1].values()].reduce((x, y) => x + y, 0))) {
      const n = [...m.values()].reduce((x, y) => x + y, 0);
      console.log(`  - 前の通 ${o}（${n}）: ${[...m].sort((a, b) => b[1] - a[1]).map(([a, k]) => `${a} ${k}（${Math.round((k / n) * 100)}%）`).join("・")}`);
    }
    const sc = scoreAxes(ts).slice(0, 2);
    console.log(`  分ける軸の案: ${sc.map((s) => `${s.axis}（${Math.round(s.base * 100)}%→${Math.round(s.split * 100)}%）`).join("・") || "なし"}`);
    out[st] = { n: ts.length, axes: sc, convs: [...new Set(ts.map((t) => t.conv))].slice(0, 10) };
  }
  const json = arg("json"); if (json) { writeFileSync(json, JSON.stringify({ builtAt: new Date().toISOString(), days, stations: out })); console.log(`書いた: ${json}`); }
}
if (require.main === module) main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
