// scripts/audit-material-priority-hit.ts — MATERIAL_PRIORITY の shadow の当たり（入口が選んだ3つ × 竹内さん本人の一手 × USED_MARKERS）を数える（読むだけ・LLM なし・費用0）
// 2026-11-26 作業員L（竹内さん「統括の連携と優先度・かなり重要」・統括役の頼み）: 本番の判断の記録（digest.mpr のある番）ごとに、その後 24時間の内の
//   最初のこちらの通が竹内さん本人（messages.staff_writer=takeuchi）なら、その一手（AIX の種類・返信は ""）で app/lib/material-priority.priorityHitsOf を当てる。
//   --write で quality_daily に mp:shadow_hit（当たりの割合・n＝決められた番・detail に目印ごとの数と当たった番の会話と時刻）を書く。11/30 の MATERIAL_PRIORITY の組の効く問題はこの当たった番から選ぶ。
//   晩の費用0の仕事で毎晩（前の24時間）・毎朝の1枚にも1行。申込以降とテストの会話は数えない
// 実行: npx tsx --env-file=.env.local scripts/audit-material-priority-hit.ts [--hours=24] [--write] [--writer=all]
//       新旧を並べる: ... --move [--since=ISO] [--writer=takeuchi] [--list]
// 2026-12-21 作業員W2（統括役の頼み・#747 の物差しの作り直し）: --move で新しい目印（app/lib/material-used-move.ts＝優先した材料の中身を実際の一手が使ったか）でも数え、
//   旧の目印（USED_MARKERS＝now_fulfillable は AIX を押したか）と同じ番で並べる。あわせて「選びが1キーに固まる」理由（並びのキーの行がその番に有ったか）を数える。
//   --write は今まで通り旧の目印だけ（mp:shadow_hit・既定の挙動は変えない）。--move は番ごとに DB を読む（夜だけ）
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { priorityHitsOf, FOCUS_FIRST_KEYS, type PriorityHitRow } from "../app/lib/material-priority";
import { moveHitsOf, pickNarrowCause, type MoveHitRow } from "../app/lib/material-used-move";
import { actualMoveAfter, nowFulfillableAt, ackFactsAt } from "./lib/material-move-facts";
import { isTestConversation } from "../app/lib/test-conversations";
import { fetchAllRowsResult } from "./lib/fetch-all-rows";

const POST = new Set(["applying", "application", "screening", "approved", "contract", "closed_won"]);
// 2026-12-15 作業員W1（台帳 #747・統括役の頼み）: 竹内さん本人の番だけでは n が足りない（11/27 の晩は決められた番 0）。
//   --writer=all（既定は今と同じ takeuchi）で、最初のこちらの通がスタッフの誰でも当てる。書く時は scope を all_staff に分ける（今の mp:shadow_hit・scope all は変えない）
export type MpWriter = "takeuchi" | "all";
export function mpWriterOf(argv: readonly string[]): MpWriter { return argv.some((a) => a === "--writer=all") ? "all" : "takeuchi"; }
/** 最初のこちらの通がこの物差しの番か（takeuchi＝竹内さん本人だけ・all＝スタッフの誰でも。書き手の分からない通も all では数える） */
export function mpCountsWriter(staffWriter: string | null, writer: MpWriter): boolean { return writer === "all" ? true : staffWriter === "takeuchi"; }
/** その番の後 24時間の内の最初のこちらの通が竹内さん本人（writer=all はスタッフの誰でも）なら一手（AIX の種類・返信は ""）・違えば null */
export async function takeuchiMoveAfter(sb: SupabaseClient, conv: string, atIso: string, writer: MpWriter = "takeuchi"): Promise<string | null> {
  const t = Date.parse(atIso);
  const { data: m } = await sb.from("messages").select("created_at, is_aix_generated, staff_writer").eq("conversation_id", conv).eq("sender", "staff").gt("created_at", atIso).lt("created_at", new Date(t + 864e5).toISOString()).order("created_at").limit(1);
  const x = ((m ?? []) as Array<{ created_at: string; is_aix_generated: boolean | null; staff_writer: string | null }>)[0];
  if (!x || !mpCountsWriter(x.staff_writer, writer)) return null;
  if (!x.is_aix_generated) return "";
  const xt = Date.parse(x.created_at);
  const { data: a } = await sb.from("aix_usage_logs").select("aix_type").eq("conversation_id", conv).gte("created_at", new Date(xt - 180_000).toISOString()).lte("created_at", new Date(xt + 180_000).toISOString()).limit(1);
  return String(((a ?? []) as Array<{ aix_type: string | null }>)[0]?.aix_type ?? "").split("/")[0] || null;
}
export async function measurePriorityHits(sb: SupabaseClient, sinceIso: string, untilIso: string, writer: MpWriter = "takeuchi") {
  const { data } = await fetchAllRowsResult((f, t) => sb.from("brain_decision_logs").select("conversation_id, created_at, conversation_status, digest").gte("created_at", sinceIso).lt("created_at", untilIso).neq("source", "test").not("digest->>mpr", "is", null).order("id").range(f, t) /* 2026-11-29 作業員L: 1回 1,000行の上限で切れない（前は .limit(3000)） */);
  const rows: PriorityHitRow[] = [];
  for (const r of (data ?? []) as Array<{ conversation_id: string; created_at: string; conversation_status: string | null; digest: Record<string, unknown> | null }>) {
    if (!r.digest || isTestConversation(r.conversation_id) || POST.has(String(r.conversation_status ?? ""))) continue;
    rows.push({ conv: r.conversation_id, at: r.created_at, digest: r.digest, takeuchiAix: await takeuchiMoveAfter(sb, r.conversation_id, r.created_at, writer) });
  }
  return { withMpr: (data ?? []).length, ...priorityHitsOf(rows) };
}

/** 旧と新の目印を同じ番で並べる（--move）・選びの狭さの理由も数える */
const AIX_FIRST = ["check_promise_flow", "pickup_promise_flow", "aix_boundary"];
const STATION = ["station_state", "route_backplan"];
export type NarrowStat = { picked: number; one: number; presentHist: Record<string, number>; absentTop: Record<string, number>; focus: Record<string, number> };
export async function measureMoveHits(sb: SupabaseClient, sinceIso: string, untilIso: string, writer: MpWriter = "all") {
  const { data } = await fetchAllRowsResult((f, t) => sb.from("brain_decision_logs").select("conversation_id, created_at, conversation_status, digest").gte("created_at", sinceIso).lt("created_at", untilIso).neq("source", "test").not("digest->>mpr", "is", null).order("id").range(f, t));
  const oldRows: PriorityHitRow[] = [];
  const newRows: MoveHitRow[] = [];
  const narrow: NarrowStat = { picked: 0, one: 0, presentHist: {}, absentTop: {}, focus: {} };
  for (const r of (data ?? []) as Array<{ conversation_id: string; created_at: string; conversation_status: string | null; digest: Record<string, unknown> | null }>) {
    if (!r.digest || isTestConversation(r.conversation_id) || POST.has(String(r.conversation_status ?? ""))) continue;
    const m = String(r.digest.mpr ?? "").split("|");
    const keys = m[3] ? m[3].split(",").filter(Boolean) : [];
    if (!keys.length) continue;
    // 選びの狭さ: digest.fc の頭＝入口の重点・mtk＝その番の材料の印（AIX の番かは記録に無いので、AIX の番の3つも並びに入れて「有れば選べた」の上限で見る）
    narrow.picked++;
    if (keys.length === 1) narrow.one++;
    const focus = String(r.digest.fc ?? "").split(/[:|]/)[0] || null;
    narrow.focus[focus ?? "-"] = (narrow.focus[focus ?? "-"] ?? 0) + 1;
    const nc = pickNarrowCause({ focus, saysAix: true, marks: String(r.digest.mtk ?? "").split(",").filter(Boolean), focusKeys: FOCUS_FIRST_KEYS, aixKeys: AIX_FIRST, stationKeys: STATION });
    narrow.presentHist[String(nc.present.length)] = (narrow.presentHist[String(nc.present.length)] ?? 0) + 1;
    for (const k of nc.absent) narrow.absentTop[k] = (narrow.absentTop[k] ?? 0) + 1;
    // 実際の一手（新）と旧の目印（同じ番・同じ書き手で並べる）
    const mv = await actualMoveAfter(sb, r.conversation_id, r.created_at);
    if (!mv || !mpCountsWriter(mv.writer, writer)) continue;
    oldRows.push({ conv: r.conversation_id, at: r.created_at, digest: r.digest, takeuchiAix: mv.move.aix === "aix_unknown" ? null : mv.move.aix });
    const facts = {
      now_fulfillable: keys.includes("now_fulfillable") ? await nowFulfillableAt(sb, r.conversation_id, r.created_at) : null,
      ack_confirm: keys.includes("ack_confirm") ? await ackFactsAt(sb, r.conversation_id, r.created_at) : null,
    };
    newRows.push({ conv: r.conversation_id, at: r.created_at, keys, facts, move: mv.move });
  }
  return { withMpr: (data ?? []).length, old: priorityHitsOf(oldRows), neu: moveHitsOf(newRows), narrow };
}

async function mainMove() {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", (process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) ?? "");
  const hours = Number(process.argv.find((a) => a.startsWith("--hours="))?.slice(8) ?? "24") || 24;
  const sinceArg = process.argv.find((a) => a.startsWith("--since="))?.slice(8);
  const until = new Date(), since = sinceArg ? new Date(sinceArg) : new Date(until.getTime() - hours * 3_600_000);
  const writer: MpWriter = process.argv.includes("--writer=takeuchi") ? "takeuchi" : "all";
  const r = await measureMoveHits(sb, since.toISOString(), until.toISOString(), writer);
  const line = (name: string, x: { turns: number; hit: number; miss: number; undecided: number; rate: number | null }) => `${name}: 番 ${x.turns}・当たり ${x.hit}・外れ ${x.miss}・決められない ${x.undecided}・割合 ${x.rate ?? "—"}%`;
  console.log(`MATERIAL_PRIORITY の当たり（${since.toISOString().slice(0, 16)}〜・mpr のある判断 ${r.withMpr}・${writer === "all" ? "スタッフの番" : "竹内さん本人の番"}）`);
  console.log("  " + line("旧の目印（now_fulfillable＝AIX を押したか 等）", r.old));
  console.log(`    目印ごと: ${Object.entries(r.old.byKey).map(([k, v]) => `${k} ${v.hit}/${v.of}`).join("・") || "なし"}`);
  console.log("  " + line("新の目印（優先した材料の中身を実際の一手が使ったか）", r.neu));
  console.log(`    目印ごと: ${Object.entries(r.neu.byKey).map(([k, v]) => `${k} ${v.hit}/${v.of}（決められない ${v.undecided}）`).join("・") || "なし"}`);
  const whyN: Record<string, number> = {};
  for (const e of r.neu.examples) { const k = `${e.key}:${e.used ? "使った" : "使わない"}:${e.why.replace(/（.*$/, "")}`; whyN[k] = (whyN[k] ?? 0) + 1; }
  console.log(`    理由: ${Object.entries(whyN).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join("・")}`);
  const n = r.narrow;
  console.log(`選びの狭さ: 選んだ番 ${n.picked}・1キーだけ ${n.one}`);
  console.log(`  入口の重点: ${Object.entries(n.focus).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join("・")}`);
  console.log(`  並びのキーの行がその番に有った数: ${Object.entries(n.presentHist).sort().map(([k, v]) => `${k}個 ${v}番`).join("・")}`);
  console.log(`  無かったキー（多い順）: ${Object.entries(n.absentTop).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join("・")}`);
  if (process.argv.includes("--list")) for (const e of r.neu.examples.slice(0, 40)) console.log(`  ${e.conv.slice(0, 8)} ${e.at.slice(5, 16)} ${e.key} ${e.used ? "使った" : "使わない"} ${e.why}`);
}

if (require.main === module && process.argv.includes("--move")) mainMove().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });

if (require.main === module && !process.argv.includes("--move")) (async () => {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
  const hours = Number(process.argv.find((a) => a.startsWith("--hours="))?.slice(8) ?? "24") || 24;
  const until = new Date(), since = new Date(until.getTime() - hours * 3_600_000);
  const writer = mpWriterOf(process.argv);
  const r = await measurePriorityHits(sb, since.toISOString(), until.toISOString(), writer);
  console.log(`MATERIAL_PRIORITY の shadow の当たり（前の${hours}時間・mpr のある判断 ${r.withMpr}・${writer === "all" ? "スタッフの番" : "竹内さん本人の番"} ${r.turns}）: 当たり ${r.hit}・外れ ${r.miss}・決められない ${r.undecided}・割合 ${r.rate ?? "—"}%`);
  console.log(`目印ごと: ${Object.entries(r.byKey).map(([k, v]) => `${k} ${v.hit}/${v.of}`).join("・") || "なし"}`);
  if (process.argv.includes("--write")) {
    const day = new Date(until.getTime() + 9 * 3_600_000).toISOString().slice(0, 10);
    const { error } = await sb.from("quality_daily").upsert([{ day, metric: "mp:shadow_hit", scope: writer === "all" ? "all_staff" : "all", value: r.rate, n: r.hit + r.miss, detail: { turns: r.turns, hit: r.hit, miss: r.miss, undecided: r.undecided, withMpr: r.withMpr, byKey: r.byKey, hits: r.hits.slice(0, 200) } }], { onConflict: "day,metric,scope" });
    if (error) throw new Error(error.message);
    console.log(`quality_daily に書いた: mp:shadow_hit（${day}・scope ${writer === "all" ? "all_staff" : "all"}）`);
  }
})().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
