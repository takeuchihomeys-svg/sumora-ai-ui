// scripts/audit-pref-map-a.ts — こだわりの地図の (a)（出口の決定論）3つの監査（作業員C・2026-12-09・統括役の頼み・12/11 に流す）
//
//   本番の実物の前後を並べ、「誤って止める・誤って外す」の数と、目で読む前後の文を出す（LLM なし・DB は読むだけ）。
//   --target=arbiter … PREF_MAP_WRITE_ARBITER: 30日の条件の書き込み（自動の書き手の行）を再生。止めた行のうち、値が今も残る＝誤り候補／3日以内に元へ戻った＝正しい候補
//   --target=judge   … PREF_MAP_JUDGE: 30日の保留（verdict=hold）の物件を再生。外す候補に上げたのにスタッフが送った＝誤って外す
//   --target=tiers   … PREF_MAP_TIERS: 30日に物件を出したお客様（--all で全員・22時より後）の段を前後で。「必須なので第二で替えない」にした項目をスタッフが送った物件で外していた＝誤り候補
//   --seed=columns   … 地図を埋め戻しと同じ backfillOf でその場で作る（埋め戻しの前でも数が出る）。無い時は保存の地図だけ（今は0人）
//   --seed-at=old|now … old（既定）＝列の項目の時刻を古くする／now＝埋め戻しを今流した時と同じ（arbiter の決まり2 で止まる行＝埋め戻しの後の恐れ）
//   --days=30・--out=<json>（既定 <exam-cache>/audit-pref-map-a/<target>-<時刻>.json・お客様の条件と発言（伏せた物）が入る＝倉庫に上げない）・--samples=8
//   DB の読み: 対象の行だけ（30日・ID で絞る）＝軽い。--all（全員の段）だけ重い＝22時〜8時に。
//   段の作り（tiers）: 登録の列だけで buildConditionTiers（フォーム・発言は読まない＝API の段とは近いが同じではない・地図の埋め戻しと同じ材料）
import { createClient } from "@supabase/supabase-js";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { mapForAudit, arbiterReplayRow, isAutoWrite, writerOf, judgeReplayRow, tiersReplay, countLine, itemJa, type SeedMode, type HistRow, type PickupRow, type PcRow } from "./lib/audit-pref-map-a-core";
import { buildConditionTiers } from "../app/lib/condition-tiers";
import { HOLD_REASON_CODES } from "../app/lib/property-brain";
import { maskPII } from "../app/lib/pii-mask";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const TARGET = arg("target");
const SEED: SeedMode = arg("seed") === "columns" ? "columns" : "stored";
const DAYS = Number(arg("days", "30")) || 30;
const SAMPLES = Number.isFinite(Number(arg("samples", "8"))) ? Number(arg("samples", "8")) : 8;
const ALL = argv.includes("--all");
if (!["arbiter", "judge", "tiers"].includes(TARGET)) { console.error("--target=arbiter|judge|tiers"); process.exit(2); }
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "");
const since = new Date(Date.now() - DAYS * 86400_000).toISOString();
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
/** 地図の時刻（--seed-at）: old（既定）＝列の項目は「いつ言ったか分からない」とみて古い時刻（決まり2 の「地図の方が新しい」で止めない）。
 *  now＝本番で埋め戻しを流した時と同じ（at＝流した時刻）。過去の書き込みの根拠の発言は全部それより古い＝決まり2 で止まる行が、埋め戻しの後の恐れの数 */
const SEED_AT = arg("seed-at", "old") === "now" ? "now" : "old";
const seedAt = (_pc: PcRow) => (SEED_AT === "now" ? nowIso : "2000-01-01T00:00:00.000Z");

async function arbiter() {
  const { data, error } = await sb.from("property_condition_history").select("id,property_customer_id,changed_field,old_value,new_value,source_message_id,created_at").gt("created_at", since).order("created_at").limit(2000);
  if (error) throw error;
  const all = (data ?? []) as HistRow[];
  const rows = all.filter(isAutoWrite);
  const pcs = await pcsOf([...new Set(rows.map((r) => r.property_customer_id))]);
  const mids = [...new Set(rows.map((r) => writerOf(r.source_message_id).messageId).filter((x): x is string => !!x && /^[0-9a-f-]{36}$/.test(x)))];
  const msgs = new Map<string, { text: string | null; created_at: string | null }>();
  for (let i = 0; i < mids.length; i += 100) {
    const { data: m } = await sb.from("messages").select("id,text,created_at").in("id", mids.slice(i, i + 100));
    for (const x of (m ?? []) as Array<{ id: string; text: string | null; created_at: string | null }>) msgs.set(x.id, x);
  }
  const out = rows.map((h) => {
    const pc = pcs.get(h.property_customer_id) ?? null;
    const map = pc ? mapForAudit(pc, SEED, seedAt(pc)) : null;
    const msg = msgs.get(writerOf(h.source_message_id).messageId ?? "") ?? null;
    const r = arbiterReplayRow({ h, map, msg, later: all, nowValue: pc?.[h.changed_field] });
    return { at: h.created_at.slice(0, 16), pc: id8(h.property_customer_id), writer: writerOf(h.source_message_id).writer, field: h.changed_field, before: short(h.old_value, 40), after: short(h.new_value, 40), now: short(pc?.[h.changed_field], 40), evidence: short(msg?.text, 80), map: map ? map.items.length : 0, ...r };
  });
  return { line: countLine(`PREF_MAP_WRITE_ARBITER（${SEED}${SEED === "columns" ? `・seed-at=${SEED_AT}` : ""}）`, out.map((o) => o.outcome), /誤り候補/), rows: out, extra: `自動の書き手の行 ${rows.length}/${all.length}・地図のある行 ${out.filter((o) => o.map).length}・発言を読めた行 ${out.filter((o) => o.evidence).length}` };
}

async function judge() {
  const { data, error } = await sb.from("property_pickups").select("id,property_customer_id,verdict,reason_codes,sent_at,created_at").gt("created_at", since).eq("verdict", "hold").limit(3000);
  if (error) throw error;
  const rows = (data ?? []) as PickupRow[];
  const pcs = await pcsOf([...new Set(rows.map((r) => r.property_customer_id).filter((x): x is string => !!x))]);
  const out = rows.map((p) => {
    const pc = p.property_customer_id ? pcs.get(p.property_customer_id) ?? null : null;
    const map = pc ? mapForAudit(pc, SEED, seedAt(pc)) : null;
    const r = judgeReplayRow(p, map, (c) => HOLD_REASON_CODES.has(c));
    return { at: p.created_at.slice(0, 16), pc: id8(p.property_customer_id), pickup: String(p.id), sent: !!p.sent_at, map: map ? map.items.map((x) => `${itemJa(x.item)}=${x.strength}`).join("・") : "", ...r };
  });
  return { line: countLine(`PREF_MAP_JUDGE（${SEED}）`, out.map((o) => o.outcome), /誤って外す/), rows: out, extra: `保留 ${rows.length}行・うち送った ${rows.filter((r) => r.sent_at).length}・地図のある行 ${out.filter((o) => o.map).length}` };
}

async function tiers() {
  const { data: pk, error } = await sb.from("property_pickups").select("property_customer_id,reason_codes,sent_at").gt("created_at", since).limit(5000);
  if (error) throw error;
  const sentCodes = new Map<string, string[][]>();
  for (const p of (pk ?? []) as Array<{ property_customer_id: string | null; reason_codes: string[] | null; sent_at: string | null }>) {
    if (!p.property_customer_id) continue;
    if (!sentCodes.has(p.property_customer_id)) sentCodes.set(p.property_customer_id, []);
    if (p.sent_at) sentCodes.get(p.property_customer_id)!.push(p.reason_codes ?? []);
  }
  let pcs: Map<string, PcRow>;
  if (ALL) { // 重い（全員）＝22時〜8時
    pcs = new Map();
    for (let from = 0; ; from += 1000) { const { data } = await sb.from("property_customers").select(PC_COLS).order("id").range(from, from + 999); for (const r of (data ?? []) as PcRow[]) pcs.set(r.id, r); if (!data || data.length < 1000) break; }
  } else pcs = await pcsOf([...sentCodes.keys()]);
  const out = [...pcs.values()].filter((pc) => String(pc.status ?? "") !== "merged").map((pc) => {
    let t: ReturnType<typeof buildConditionTiers> = null;
    try { t = buildConditionTiers({ columns: pc as never }); } catch { t = null; }
    const map = mapForAudit(pc, SEED, seedAt(pc));
    const r = tiersReplay(t, map, sentCodes.get(pc.id) ?? []);
    return { pc: id8(pc.id), map: map ? map.items.map((x) => `${itemJa(x.item)}=${x.strength}`).join("・") : "", ...r, outcome: r.wrong.length ? `${r.outcome}・送った物件で外していた（誤り候補）` : r.outcome };
  });
  return { line: countLine(`PREF_MAP_TIERS（${SEED}）`, out.map((o) => o.outcome), /誤り候補/), rows: out, extra: `お客様 ${out.length}人${ALL ? "（全員）" : `（${DAYS}日に物件を出した人）`}・地図のある人 ${out.filter((o) => o.map).length}・段を作れた人 ${out.filter((o) => o.before2 !== "（段なし）").length}` };
}

(async () => {
  const r = TARGET === "arbiter" ? await arbiter() : TARGET === "judge" ? await judge() : await tiers();
  console.log(r.line); console.log(`  ${r.extra}`);
  const changed = (r.rows as Array<{ outcome: string }>).filter((x) => !/^変わらない|^書く/.test(x.outcome));
  for (const x of changed.slice(0, SAMPLES)) console.log(`  - ${JSON.stringify(x)}`);
  const dir = join(examCacheRoot(), "audit-pref-map-a"); mkdirSync(dir, { recursive: true });
  const file = arg("out") || join(dir, `${TARGET}-${SEED}-${nowIso.replace(/[:.]/g, "-")}.json`);
  writeFileSync(file, JSON.stringify({ target: TARGET, seed: SEED, days: DAYS, all: ALL, at: nowIso, line: r.line, extra: r.extra, changed, rows: r.rows }, null, 1));
  console.log(`  前後の全部: ${file}`);
})().catch((e) => { console.error(e); process.exit(1); });
