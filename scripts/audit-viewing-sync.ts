// scripts/audit-viewing-sync.ts — 内覧の記録を会話にそろえる（#883）の shadow の数え（書かない・LLM なし・22時〜翌9時だけ）
// 2026-11-29 作業員A（竹内さんの決め 11/29「会話から自動で記録・更新」・統括役「まず shadow で数日・数を朝の1枚に・見てから on」）:
//   内覧の話がある会話（予定の行がある・前の21日に内覧の AIX を送った・会話の状態が内覧）ごとに planViewingSyncFor で
//   「作るはずの行・時刻を直すはずの行・重なりで消すはずの行」を数え、--write の時だけ quality_daily viewing_sync:* に書く（数と会話の先頭8字だけ）
// 実行（22時以降）: npx tsx --env-file=.env.local scripts/audit-viewing-sync.ts [--days=21] [--write] [--out=<json>]
import { requireFreeMemMb } from "./lib/free-mem-guard";
import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { planViewingSyncFor } from "../app/lib/viewing-sync-server";
import { countViewingSync, type ViewingSyncAction } from "../app/lib/viewing-sync";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => process.argv.includes(`--${k}`);
export function nightOk(nowMs = Date.now()): boolean { const h = new Date(nowMs + 9 * 3600e3).getUTCHours(); return h >= 22 || h < 9; }

async function main() {
  if (!nightOk()) { console.log("昼（JST 9〜22時）は流さない: 22時以降に流す"); return; }
  // 2026-12-28 統括役（#1997・12/27 の晩に空き 825MB で待たずに落ちた）: --wait-min の分だけ空きの memory を待つ（無ければ今まで通り待たない）
  await requireFreeMemMb(undefined, { waitMin: Number(arg("wait-min", "0")) || 0, label: "#883 内覧の記録の shadow" });
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  const days = Number(arg("days", "21")) || 21;
  const since = new Date(Date.now() - days * 86400e3).toISOString();
  const yday = new Date(Date.now() + 9 * 3600e3 - 86400e3).toISOString().slice(0, 10);
  const ids = new Set<string>();
  const { data: v } = await sb.from("viewings").select("conversation_id").eq("status", "scheduled").gte("viewing_date", yday).limit(1000);
  for (const r of (v ?? []) as Array<{ conversation_id: string }>) ids.add(r.conversation_id);
  const { data: a } = await sb.from("aix_usage_logs").select("conversation_id").in("aix_type", ["meeting_place", "viewing_invite"]).not("sent_at", "is", null).gte("sent_at", since).limit(1000);
  for (const r of (a ?? []) as Array<{ conversation_id: string | null }>) if (r.conversation_id) ids.add(r.conversation_id);
  const { data: c } = await sb.from("conversations").select("id").eq("status", "viewing").gte("updated_at", since).limit(1000);
  for (const r of (c ?? []) as Array<{ id: string }>) ids.add(r.id);
  const plans: Array<{ conv: string; plan: ViewingSyncAction[]; source: string | null }> = [];
  let failed = 0;
  for (const id of ids) {
    try { const p = await planViewingSyncFor(id); if (p) plans.push({ conv: id.slice(0, 8), plan: p.plan, source: p.conv?.source ?? null }); }
    catch { failed++; }
  }
  const cnt = countViewingSync(plans.map((p) => p.plan));
  const pick = (k: ViewingSyncAction["kind"]) => plans.filter((p) => p.plan.some((x) => x.kind === k)).map((p) => p.conv);
  console.log(`内覧の記録の shadow（#883・書かない）: 会話 ${ids.size}（読めない ${failed}）・そろえる会話 ${cnt.conversations}・作る行 ${cnt.insert}・時刻を直す行 ${cnt.update_time}・重なりで消す行 ${cnt.dedupe_rows}・出所 ${Object.entries(cnt.bySource).map(([k, n]) => `${k} ${n}`).join("・") || "—"}`);
  for (const p of plans.filter((x) => x.plan.length).slice(0, 20)) console.log(`- ${p.conv}: ${p.plan.map((x) => x.kind === "insert" ? `作る ${x.ymd} ${x.time ?? "時刻なし"}（${x.source}）` : x.kind === "update_time" ? `時刻 ${x.ymd} ${x.from ?? "なし"}→${x.to}（${x.source}）` : `重なり ${x.ymd} ${x.drop.length}行`).join("／")}`);
  const out = arg("out"); if (out) writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), counts: cnt, plans }, null, 1));
  if (flag("write")) {
    const day = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10); const src = "scripts/audit-viewing-sync.ts（作業員A・#883・shadow）";
    const rows = [
      { day, scope: "all", metric: "viewing_sync:conversations", value: cnt.conversations, n: ids.size, detail: { failed }, source: src },
      { day, scope: "all", metric: "viewing_sync:insert", value: cnt.insert, n: ids.size, detail: { convs: pick("insert").slice(0, 30), bySource: cnt.bySource }, source: src },
      { day, scope: "all", metric: "viewing_sync:update_time", value: cnt.update_time, n: ids.size, detail: { convs: pick("update_time").slice(0, 30) }, source: src },
      { day, scope: "all", metric: "viewing_sync:dedupe_rows", value: cnt.dedupe_rows, n: ids.size, detail: { convs: pick("dedupe").slice(0, 30) }, source: src },
    ];
    const { error } = await sb.from("quality_daily").upsert(rows, { onConflict: "day,metric,scope" });
    console.log(error ? `書けない: ${error.message}` : `quality_daily に ${rows.length}行`);
  }
}
if (require.main === module) main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
