// scripts/backfill-viewing-lapsed-done.ts — 2026-12-09 作業員D（統括役の頼み・KB 00a691b7）
//   viewing_history の lapsed（日付経過・実施は未確認）のうち、実施の手がかり（その日を言うスタッフのお礼・AIX 内覧後の挨拶）
//   がある行を done（actual_date=予定日）に直す。判定は cron と同じ app/lib/viewing-lapse-done.ts の1か所。
// 既定は見るだけ（何も書かない）。書く時は --apply（22時〜8時だけ・統括役の OK の後）。
//   条件付きの更新（status='lapsed' の時だけ）。前後は --out の JSON に残す（消さない）。
//   npx tsx --env-file=.env.local scripts/backfill-viewing-lapsed-done.ts [--list] [--exclude=<id8,…>] [--apply --out=<json>]
import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { decideLapsedOrDone, type LapseStaffMsg, type LapseAixLog } from "../app/lib/viewing-lapse-done";

const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "");
const arg = (k: string, d = "") => (process.argv.find((a) => a.startsWith(`--${k}=`)) ?? `--${k}=${d}`).split("=").slice(1).join("=");
const APPLY = process.argv.includes("--apply");
const LIST = process.argv.includes("--list");
const OUT = arg("out", "");
/** 目読みで決まらなかった行（id の頭8文字・カンマ区切り）は書かない（例: 12/09 の dd081467,23c7ed79＝その日の内覧はあったがこの部屋を見たかは文から分からない） */
const EXCLUDE = arg("exclude", "").split(",").map((s) => s.trim()).filter(Boolean);

function jstHour(): number { return Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", hourCycle: "h23" }).format(new Date())); }

async function main() {
  if (APPLY) {
    const h = jstHour();
    if (h >= 8 && h < 22) throw new Error(`--apply は 22時〜8時だけ（今 JST ${h}時）`);
    if (!OUT) throw new Error("--apply には --out=<前後を残す json> が要る");
  }
  const { data: rows, error } = await sb.from("viewing_history").select("id, conversation_id, scheduled_date, status, actual_date, updated_at, property_name, created_at").eq("status", "lapsed").limit(2000);
  if (error) throw new Error(error.message);
  const cands = (rows ?? []).filter((r) => r.conversation_id && r.scheduled_date) as Array<{ id: string; conversation_id: string; scheduled_date: string; status: string; actual_date: string | null; updated_at: string | null; property_name: string | null; created_at: string | null }>;
  const cids = [...new Set(cands.map((r) => r.conversation_id))];
  const msgs: LapseStaffMsg[] = [];
  const aix: LapseAixLog[] = [];
  for (let i = 0; i < cids.length; i += 50) {
    const part = cids.slice(i, i + 50);
    // スタッフの文（お礼と「この部屋は見られなくなった」の両方を読むので全部・1000行ずつ）
    for (let off = 0; ; off += 1000) {
      const m = await sb.from("messages").select("conversation_id, text, created_at").eq("sender", "staff").in("conversation_id", part).order("id").range(off, off + 999);
      if (m.error) throw new Error(m.error.message);
      msgs.push(...((m.data ?? []) as LapseStaffMsg[]));
      if ((m.data ?? []).length < 1000) break;
    }
    const a = await sb.from("aix_usage_logs").select("conversation_id, aix_type, app_sub_mode, created_at").eq("aix_type", "greeting_viewing").in("conversation_id", part).limit(5000);
    if (a.error) throw new Error(a.error.message);
    aix.push(...((a.data ?? []) as LapseAixLog[]));
  }
  const dec = decideLapsedOrDone(cands, msgs, aix);
  const excluded = dec.filter((d) => d.to === "done" && EXCLUDE.some((p) => d.id.startsWith(p)));
  const done = dec.filter((d) => d.to === "done" && !excluded.includes(d));
  if (EXCLUDE.length) console.log(`  --exclude で書かない: ${excluded.map((d) => d.id.slice(0, 8)).join(", ") || "（当たり無し）"}`);
  const byWhy = done.reduce<Record<string, number>>((o, d) => { o[d.why] = (o[d.why] ?? 0) + 1; return o; }, {});
  const recent = (days: number) => { const from = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10); return [cands.filter((r) => r.scheduled_date >= from).length, done.filter((d) => d.scheduled_date >= from).length]; };
  console.log(`lapsed ${cands.length}行（会話 ${cids.length}）→ done にする ${done.length}行 ${JSON.stringify(byWhy)}・lapsed のまま ${cands.length - done.length}行`);
  for (const d of [30, 60]) { const [a, b] = recent(d); console.log(`  直近${d}日: lapsed ${a}行 → done ${b}行`); }
  const kept = dec.filter((d) => d.why === "property_unavailable");
  if (kept.length) console.log(`  お礼はあるが、この行の部屋は見られなくなっていた（lapsed のまま）: ${kept.map((d) => d.id.slice(0, 8)).join(", ")}`);
  if (LIST) for (const d of done) console.log(`  ${d.id.slice(0, 8)} ${d.conversation_id.slice(0, 8)} ${d.scheduled_date} ${d.why}`);
  if (!APPLY) { console.log("（見るだけ。書く時は 22時〜8時に --apply --out=<json>・統括役の OK の後）"); return; }
  const before = new Map(cands.map((r) => [r.id, r]));
  const log: Array<Record<string, unknown>> = [];
  let written = 0;
  for (const d of done) {
    const b = before.get(d.id)!;
    const after = { status: "done", actual_date: d.scheduled_date.slice(0, 10), updated_at: new Date().toISOString() };
    const { data: up, error: upErr } = await sb.from("viewing_history").update(after).eq("id", d.id).eq("status", "lapsed").select("id");
    const n = (up ?? []).length; written += n;
    log.push({ id: d.id, why: d.why, before: { status: b.status, actual_date: b.actual_date, updated_at: b.updated_at }, after, written: n, error: upErr?.message ?? null });
  }
  writeFileSync(OUT, JSON.stringify({ at: new Date().toISOString(), written, rows: log }, null, 2));
  console.log(`書いた ${written}/${done.length}行（前後: ${OUT}）`);
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
