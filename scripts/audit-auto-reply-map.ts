// scripts/audit-auto-reply-map.ts — 自動返信の地図（#880）の毎朝の数え（LLM なし・22時〜翌9時だけ・記録だけ）
// 2026-11-29 作業員A（竹内さん 11/29「つくってよい」・統括役の頼み③）:
//   ① 任せられる度（#811・quality_daily の deleg:* の一番新しい日）＝そのまま送れた列（駅を決める）
//   ② 見張り（line_watch_turns・30日）の同じ意味（same・same_meaning）＝並べる列（直す所の見つけ方・駅は決めない）。
//      見張りの場面のキー（返信:質問 等）は任せられる度の場面と名前が違うので、お客様の番の文から resolveReplyScene で同じ場面にそろえる
//      （audit-split-reply-aix と同じ関数）。AIX の番（scene_key が AIX:・スタッフがすぐ AIX を押した）と申込以降（対象外:申込以降・conv_status）は外す
//   ③ app/lib/auto-reply-map.ts（純関数）で場面ごとの駅にし、--write の時だけ quality_daily に automap:* を書く（数だけ・本文は書かない）
//   ⚠ 地図は記録だけ。送る・送らないは変えない（自動送信は off の決まりのまま）
// 実行（22時以降）: npx tsx --env-file=.env.local scripts/audit-auto-reply-map.ts [--days=30] [--write]
import { requireFreeMemMb } from "./lib/free-mem-guard";
import { createClient } from "@supabase/supabase-js";
import { resolveReplyScene } from "../app/lib/reply-scene";
import { isPostApplyStatus } from "../app/lib/llm-alt-provider";
import { autoReplyMap, inputsFromDeleg, autoMapMetricRows, autoMapLines, moveDaysOf, missCauseOf, addCause, handLabelKey, causeWithHandLabel, type CauseCount, type DelegDayRow } from "../app/lib/auto-reply-map";
import { readFileSync } from "node:fs";
import { join } from "node:path";
// 2026-11-29 作業員A（統括役の決め③）: 「スタッフだけの事実」を本文で読み分けた手の印（無ければ空＝staff_only のまま）
const HAND: Record<string, string> = (() => { try { return (JSON.parse(readFileSync(join(__dirname, "lib", "automap-hand-labels.json"), "utf8")) as { labels?: Record<string, string> }).labels ?? {}; } catch { return {}; } })();

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => process.argv.includes(`--${k}`);
const SAME = new Set(["same", "same_meaning"]);
const JUDGED = new Set(["same", "same_meaning", "partial", "different"]);


/** 営業時間（JST 9〜22時）は DB の全件読みをしない（feedback_no_heavy_db_business_hours） */
export function nightOk(nowMs = Date.now()): boolean { const h = new Date(nowMs + 9 * 3600e3).getUTCHours(); return h >= 22 || h < 9; }

async function main() {
  if (!nightOk()) { console.log("昼（JST 9〜22時）は流さない: 22時以降に流す"); return; }
  await requireFreeMemMb(undefined, { label: "#880 自動返信の地図" });
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  // ① 任せられる度の一番新しい日
  const { data: d0 } = await sb.from("quality_daily").select("day").like("metric", "deleg:as_is:%").order("day", { ascending: false }).limit(1);
  const delegDay = d0?.[0]?.day as string | undefined;
  if (!delegDay) { console.log("任せられる度（deleg:*）がまだ無い"); return; }
  const { data: dr } = await sb.from("quality_daily").select("metric, value, n, detail").like("metric", "deleg:%").eq("day", delegDay);
  // ② 見張りの同じ意味（1,000行ずつ全部読む）
  const days = Number(arg("days", "30")) || 30;
  const since = new Date(Date.now() - days * 86400e3).toISOString();
  type W = { conversation_id: string; customer_turn_at: string; customer_last_at: string | null; verdict: string | null; scene_key: string | null; conv_status: string | null; staff_aix: unknown; verdict_detail: unknown };
  const ws: W[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from("line_watch_turns").select("id, conversation_id, customer_turn_at, customer_last_at, verdict, scene_key, conv_status, staff_aix, verdict_detail").gte("customer_turn_at", since).order("id").range(from, from + 999);
    if (error) throw error; ws.push(...((data ?? []) as W[])); if (!data || data.length < 1000) break;
  }
  const replyTurns = ws.filter((w) => JUDGED.has(String(w.verdict)) && /^返信:/.test(String(w.scene_key ?? "")) && !isPostApplyStatus(w.conv_status)
    && !(Array.isArray(w.staff_aix) && (w.staff_aix as Array<{ burst?: boolean }>).some((a) => a?.burst)));
  // お客様の番の文（会話ごとに1回読む）
  const byConv = new Map<string, W[]>(); for (const w of replyTurns) byConv.set(w.conversation_id, [...(byConv.get(w.conversation_id) ?? []), w]);
  const sm = new Map<string, { judged: number; same: number }>();
  const causes = new Map<string, CauseCount>(); // ② 外れの原因（見張りの判定の中身から・missCauseOf）
  const bump = (scene: string, same: boolean) => { const c = sm.get(scene) ?? { judged: 0, same: 0 }; c.judged++; if (same) c.same++; sm.set(scene, c); };
  for (const [conv, xs] of byConv) {
    const lo = xs.reduce((a, w) => (w.customer_turn_at < a ? w.customer_turn_at : a), xs[0].customer_turn_at);
    const { data: ms } = await sb.from("messages").select("sender, text, created_at").eq("conversation_id", conv).eq("sender", "customer").gte("created_at", new Date(Date.parse(lo) - 60e3).toISOString()).order("created_at").limit(1000);
    const cm = (ms ?? []) as Array<{ text: string | null; created_at: string }>;
    for (const w of xs) {
      const a = Date.parse(w.customer_turn_at) - 1000, b = Date.parse(w.customer_last_at ?? w.customer_turn_at) + 1000;
      const text = cm.filter((m) => { const t = Date.parse(m.created_at); return t >= a && t <= b; }).map((m) => m.text ?? "").join("\n");
      const scene = resolveReplyScene({ customerText: text }).scene;
      bump(scene, SAME.has(String(w.verdict))); bump("全体", SAME.has(String(w.verdict)));
      if (!SAME.has(String(w.verdict))) { const h = causeWithHandLabel(missCauseOf(w.verdict_detail), HAND[handLabelKey(w.conversation_id, w.customer_turn_at)]); addCause(causes, scene, h.cause, h.materialKind); addCause(causes, "全体", h.cause, h.materialKind); }
    }
  }
  // ③ 地図
  const map = autoReplyMap(inputsFromDeleg((dr ?? []) as DelegDayRow[], sm, causes));
  const all = causes.get("全体"); if (all) console.log(`外れの原因（見張り・${days}日・返信の番）: 材料が届かない ${all.material}（${Object.entries(all.materialKinds ?? {}).map(([k, v]) => `${k} ${v}`).join("・") || "種類は未読"}）・読み違い ${all.misread}・AIX の番（自動にしない番）${all.aix}・スタッフだけの事実（未読）${all.staff_only}・言い回し ${all.style}`);
  console.log(`任せられる度 ${delegDay}・見張りの返信の番 ${replyTurns.length}（${days}日）`);
  for (const l of autoMapLines(map)) console.log(l);
  if (flag("write")) {
    const day = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10); const src = "scripts/audit-auto-reply-map.ts（作業員A・#880）";
    // その駅にいる日数（場面ごと・前の日々の automap:scene:<場面> から）
    const { data: prev } = await sb.from("quality_daily").select("day, metric, value").like("metric", "automap:scene:%").lt("day", day).gte("day", new Date(Date.now() - 60 * 86400e3).toISOString().slice(0, 10));
    const hist = new Map<string, Array<{ day: string; stationNo: number }>>();
    for (const r of (prev ?? []) as Array<{ day: string; metric: string; value: number }>) { const s = r.metric.slice("automap:scene:".length); hist.set(s, [...(hist.get(s) ?? []), { day: r.day, stationNo: Number(r.value) }]); }
    const rows = autoMapMetricRows(map).map((r) => ({ day, scope: "all", metric: r.metric, value: r.value, n: r.n, detail: r.detail, source: src }));
    for (const c of map.cells) rows.push({ day, scope: "all", metric: `automap:move_days:${c.scene}`, value: moveDaysOf([...(hist.get(c.scene) ?? []), { day, stationNo: c.station.no }]), n: c.n, detail: { station: c.station.key }, source: src });
    const { error } = await sb.from("quality_daily").upsert(rows, { onConflict: "day,metric,scope" });
    console.log(error ? `書けない: ${error.message}` : `quality_daily に ${rows.length}行`);
  }
}
if (require.main === module) main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
