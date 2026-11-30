// scripts/audit-implicit-move-back.ts — 「戻す」の記録が無い戻りの shadow（台帳 #882・竹内さんの決定 11/29 b12dfc4b・書かない・22時〜翌9時だけ）
// 2026-11-29 作業員A: 今は探し直しの段なのに申込の線（deepseekSafeCutoff）が null の会話を拾い、implicitMoveBackAt で「戻すはずの時刻」と根拠を出す。
//   会話の先頭8字・時刻・根拠だけを出す（本文は出さない）。--write の時だけ quality_daily implicit_move_back:* に数を書く。DB の線（deepseek_cutoff_at）は書かない
// 実行（22時以降）: npx tsx --env-file=.env.local scripts/audit-implicit-move-back.ts [--days=120] [--write]
import { createClient } from "@supabase/supabase-js";
import { loadPostApplyFacts, deepseekSafeCutoff } from "../app/lib/post-apply";
import { implicitMoveBackAt, BROWSE_STATUSES } from "../app/lib/implicit-move-back";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => process.argv.includes(`--${k}`);
export function nightOk(nowMs = Date.now()): boolean { const h = new Date(nowMs + 9 * 3600e3).getUTCHours(); return h >= 22 || h < 9; }

async function main() {
  if (!nightOk()) { console.log("昼（JST 9〜22時）は流さない: 22時以降に流す"); return; }
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  const days = Number(arg("days", "120")) || 120;
  const since = new Date(Date.now() - days * 86400e3).toISOString();
  // 申込の記録（申込へ）がある会話のうち、今は探し直しの段の物
  const { data: pushes } = await sb.from("aix_usage_logs").select("conversation_id").eq("aix_type", "application_push").gte("created_at", since).limit(1000);
  const ids = [...new Set(((pushes ?? []) as Array<{ conversation_id: string | null }>).map((r) => r.conversation_id).filter((x): x is string => !!x))];
  const rows: Array<{ conv: string; backAt: string | null; basis: string | null; cancelAt: string | null; stageAt: string | null }> = [];
  let browse = 0, cutNull = 0;
  for (const id of ids) {
    const f = await loadPostApplyFacts(sb as never, id);
    if (!BROWSE_STATUSES.has(String(f.status ?? ""))) continue;
    browse++;
    if (deepseekSafeCutoff(f) !== null) continue; // 線が引けている＝今の決まりで読めている
    cutNull++;
    const appAt = [f.applicationPushAt, f.idDocumentAt, f.applicationFormAt].filter((x): x is string => !!x).sort().at(-1) ?? null;
    const { data: ms } = await sb.from("messages").select("created_at, sender, text").eq("conversation_id", id).gte("created_at", appAt ?? since).order("created_at").limit(1000);
    const { data: sh } = await sb.from("conversation_stage_history").select("changed_at, to_status").eq("conversation_id", id).order("changed_at").limit(200);
    const mb = implicitMoveBackAt({
      status: f.status, isPostApply: f.isPostApply, statusManualBackAt: f.statusManualBackAt, deepseekCutoffAt: f.deepseekCutoffAt, applicationAt: appAt,
      messages: ((ms ?? []) as Array<{ created_at: string; sender: string; text: string | null }>).map((m) => ({ at: m.created_at, sender: m.sender, text: m.text })),
      stageHistory: ((sh ?? []) as Array<{ changed_at: string; to_status: string | null }>).map((h) => ({ at: h.changed_at, toStatus: h.to_status })),
    });
    rows.push({ conv: id.slice(0, 8), backAt: mb?.backAt ?? null, basis: mb?.basis ?? null, cancelAt: mb?.cancelAt ?? null, stageAt: mb?.stageAt ?? null });
  }
  const picked = rows.filter((r) => r.backAt);
  console.log(`戻すの記録が無い戻りの shadow（#882・書かない）: 申込へのある会話 ${ids.length}・今は探し直しの段 ${browse}・申込の線が null ${cutNull}・戻すはずの会話 ${picked.length}`);
  for (const r of rows) console.log(`- ${r.conv}: ${r.backAt ? `戻す ${r.backAt.slice(0, 16)}（${r.basis}・取りやめの文 ${r.cancelAt?.slice(0, 16) ?? "—"}・段階 ${r.stageAt?.slice(0, 16) ?? "—"}）` : "戻さない（取りやめの文も段階の記録も無い）"}`);
  if (flag("write")) {
    const day = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10); const src = "scripts/audit-implicit-move-back.ts（作業員A・#882・shadow）";
    const { error } = await sb.from("quality_daily").upsert([
      { day, scope: "all", metric: "implicit_move_back:candidates", value: picked.length, n: cutNull, detail: { convs: picked.map((r) => r.conv).slice(0, 30) }, source: src },
      { day, scope: "all", metric: "implicit_move_back:no_evidence", value: cutNull - picked.length, n: cutNull, detail: { convs: rows.filter((r) => !r.backAt).map((r) => r.conv).slice(0, 30) }, source: src },
    ], { onConflict: "day,metric,scope" });
    console.log(error ? `書けない: ${error.message}` : "quality_daily に 2行");
  }
}
if (require.main === module) main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
