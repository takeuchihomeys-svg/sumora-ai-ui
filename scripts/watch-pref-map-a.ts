// scripts/watch-pref-map-a.ts — こだわりの地図の (a) 3つのスイッチ（PREF_MAP_WRITE_ARBITER・PREF_MAP_JUDGE・PREF_MAP_TIERS）の本番の働きを1日分数える見張り
//   （作業員C・2026-12-09・統括役の頼み・audit-pref-map-a の --live 版。明日の朝と埋め戻しの後の朝に流す）
//
//   止めた数（arbiter）・外した数（judge）・段が変わった数（tiers）と、前後の文（id8・maskPII）を出す。LLM なし。DB は読むだけ（--off-on-error の時だけ rollout_overrides を書く）。
//   --hours=24（既定）・--since=<ISO>・--samples=8・--out=<json>
//   --off-on-error: 誤りが1つでもあったスイッチを rollout_overrides で off に戻す（理由を残す）。誤り 0 なら何もしない
//   読み: 見張りの番（窓の1日前から開いた番・materials の brain だけ）／窓の property_condition_history・property_pickups／対象のお客様の行だけ＝軽い
//   注意: arbiter の印は開いている番（お客様の通の後・こちらの送信の前）がある時だけ付く（12/09 の7日で自動の書き込みの 88%）。
//         本番で関所を通る書き手は brain_bridge・condition_brain の2つ（generate-draft-bg-async・property-brain-core）。窓の中のその2つの書き込みの数も出す
import { createClient } from "@supabase/supabase-js";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { arbiterSkipsOf, arbiterLiveOutcome, judgeLiveOutcome, offTargets, countText, type ArbiterSkipMark, type HistLite, type SwitchCount } from "./lib/watch-pref-map-a-core";
import { mapForAudit, tiersReplay, itemJa, type PcRow } from "./lib/audit-pref-map-a-core";
import { buildConditionTiers } from "../app/lib/condition-tiers";
import { maskPII } from "../app/lib/pii-mask";
import { enterSwitchStage } from "../app/lib/switch-stage";
import { useProdStages } from "./lib/prod-stages";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const HOURS = Number(arg("hours", "24")) || 24;
const since = arg("since") || new Date(Date.now() - HOURS * 3600_000).toISOString();
const SAMPLES = Number.isFinite(Number(arg("samples", "8"))) ? Number(arg("samples", "8")) : 8;
const OFF_ON_ERROR = argv.includes("--off-on-error");
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "");
const nowIso = new Date().toISOString();
const PC_COLS = "id,status,created_at,desired_area,floor_plan,rent_max,rent_min,building_age,walk_minutes,initial_cost_limit,move_in_time,preferences,ng_points,floor_area_min,condition_tiers";
const id8 = (s: unknown) => String(s ?? "").slice(0, 8);
const short = (s: unknown, n = 60) => maskPII(String(s ?? "")).replace(/\s+/g, " ").slice(0, n);

async function pcsOf(ids: string[]): Promise<Map<string, PcRow>> {
  const out = new Map<string, PcRow>();
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await sb.from("property_customers").select(PC_COLS).in("id", ids.slice(i, i + 100));
    if (error) throw error;
    for (const r of (data ?? []) as PcRow[]) out.set(r.id, r);
  }
  return out;
}

async function arbiter() {
  const { data, error } = await sb.from("line_watch_turns").select("conversation_id, customer_turn_at, brain:materials->brain").gte("customer_turn_at", new Date(Date.parse(since) - 86400_000).toISOString()).limit(3000); // 番は印より前に開く＝1日前から読み、印の時刻で窓に絞る
  if (error) throw error;
  const marks: ArbiterSkipMark[] = [];
  for (const t of (data ?? []) as Array<{ conversation_id: string; customer_turn_at: string; brain: unknown }>) marks.push(...arbiterSkipsOf(t.conversation_id, t.customer_turn_at, { brain: t.brain }).filter((m) => m.at >= since));
  const { data: hist, error: he } = await sb.from("property_condition_history").select("property_customer_id,changed_field,new_value,source_message_id,created_at").gte("created_at", since).order("created_at").limit(3000);
  if (he) throw he;
  const later = (hist ?? []) as HistLite[];
  const gated = later.filter((h) => ["brain_bridge", "condition_brain"].includes(String(h.source_message_id ?? "").split(":")[0])).length;
  const pcs = await pcsOf([...new Set(marks.map((m) => m.customerId))]);
  const rows = marks.flatMap((m) => m.fields.map((f) => {
    const r = arbiterLiveOutcome(m, f, later, pcs.get(m.customerId)?.[f.field]);
    return { at: m.at.slice(0, 16), conv: id8(m.conv), pc: id8(m.customerId), writer: m.writer, field: f.field, before: short(f.current, 40), stopped: short(f.proposed, 40), now: short(pcs.get(m.customerId)?.[f.field], 40), reason: f.reason, ...r };
  }));
  const wrong = rows.filter((r) => /誤り候補/.test(r.outcome)).length;
  const c: SwitchCount = { name: "PREF_MAP_WRITE_ARBITER", acted: rows.length, wrong, note: `止めた欄 ${rows.length}（印のある番 ${marks.length}／読めた番 ${(data ?? []).length}）・窓の関所を通る書き込み（brain_bridge・condition_brain）${gated}` };
  return { c, rows };
}

async function judge() {
  const { data, error } = await sb.from("property_pickups").select("id,property_customer_id,reason_codes,sent_at,created_at").gte("created_at", since).limit(5000);
  if (error) throw error;
  const all = (data ?? []) as Array<{ id: string | number; property_customer_id: string | null; reason_codes: string[] | null; sent_at: string | null; created_at: string }>;
  const rows = all.map((p) => ({ at: p.created_at.slice(0, 16), pc: id8(p.property_customer_id), pickup: String(p.id), sent: !!p.sent_at, codes: (p.reason_codes ?? []).join(","), ...judgeLiveOutcome(p) })).filter((r) => r.outcome !== "触れていない");
  const wrong = rows.filter((r) => /誤って外す/.test(r.outcome)).length;
  const drop = rows.filter((r) => r.outcome.startsWith("外した")).length;
  const c: SwitchCount = { name: "PREF_MAP_JUDGE", acted: rows.length, wrong, note: `外した ${drop}・第二の外れに下げた ${rows.length - drop}・窓のピックアップ ${all.length}` };
  return { c, rows, pickups: all };
}

async function tiers(pickups: Array<{ property_customer_id: string | null; reason_codes: string[] | null; sent_at: string | null }>) {
  const sentCodes = new Map<string, string[][]>();
  for (const p of pickups) {
    if (!p.property_customer_id) continue;
    if (!sentCodes.has(p.property_customer_id)) sentCodes.set(p.property_customer_id, []);
    if (p.sent_at) sentCodes.get(p.property_customer_id)!.push(p.reason_codes ?? []);
  }
  const pcs = await pcsOf([...sentCodes.keys()]);
  const out = [...pcs.values()].filter((pc) => String(pc.status ?? "") !== "merged").map((pc) => {
    let t: ReturnType<typeof buildConditionTiers> = null;
    try { t = buildConditionTiers({ columns: pc as never }); } catch { t = null; }
    const map = mapForAudit(pc, "stored", nowIso);
    const r = tiersReplay(t, map, sentCodes.get(pc.id) ?? []);
    return { pc: id8(pc.id), map: map ? map.items.map((x) => `${itemJa(x.item)}=${x.strength}`).join("・") : "", ...r, outcome: r.wrong.length ? `${r.outcome}・送った物件で外していた（誤り候補）` : r.outcome };
  });
  const rows = out.filter((o) => o.outcome !== "変わらない");
  const c: SwitchCount = { name: "PREF_MAP_TIERS", acted: rows.length, wrong: out.filter((o) => /誤り候補/.test(o.outcome)).length, note: `段が変わった ${rows.length}／お客様 ${out.length}（地図あり ${out.filter((o) => o.map).length}）` };
  return { c, rows };
}

(async () => {
  // 2026-12-10 作業員L2（統括役の頼み・#1080 の根）: 本番と同じ段（rollout_overrides）で読む。表が読めない・env と表が食い違う時は止める
  enterSwitchStage((await useProdStages({ label: "watch-pref-map-a", strict: true })).ctx!);
  console.log(`見張り こだわりの地図 (a)・窓 ${since} 〜 ${nowIso}`);
  const a = await arbiter();
  const j = await judge();
  const t = await tiers(j.pickups);
  const counts = [a.c, j.c, t.c];
  for (const [c, rows] of [[a.c, a.rows], [j.c, j.rows], [t.c, t.rows]] as const) {
    console.log(countText(c));
    for (const x of (rows as unknown[]).slice(0, SAMPLES)) console.log(`  - ${JSON.stringify(x)}`);
  }
  const dir = join(examCacheRoot(), "watch-pref-map-a"); mkdirSync(dir, { recursive: true });
  const file = arg("out") || join(dir, `watch-${nowIso.replace(/[:.]/g, "-")}.json`);
  writeFileSync(file, JSON.stringify({ since, at: nowIso, counts, arbiter: a.rows, judge: j.rows, tiers: t.rows }, null, 1));
  console.log(`  前後の全部: ${file}`);
  const off = offTargets(counts);
  if (!off.length) { console.log("誤り 0 → そのまま"); return; }
  console.log(`誤りのあるスイッチ: ${off.join("・")}`);
  if (!OFF_ON_ERROR) { console.log("（--off-on-error が無いので戻さない）"); return; }
  for (const name of off) {
    const c = counts.find((x) => x.name === name)!;
    const { error } = await sb.from("rollout_overrides").update({ stage: "off", set_by: "見張り watch-pref-map-a", reason: `watch-pref-map-a: ${countText(c)}（${nowIso}・${file}）→ off`, updated_at: nowIso }).eq("switch_name", name);
    console.log(error ? `${name} を off に戻せなかった: ${error.message}` : `${name} を off に戻した`);
  }
})().catch((e) => { console.error(e); process.exit(1); });
