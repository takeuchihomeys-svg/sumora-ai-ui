// scripts/desired-area-stations-backfill.ts — desired_area を駅の表（station_map）の token の列挙に直す（1人だけ・作業員D・2026-12-08）
//
// 竹内さんの依頼（12/08）の実例の1人だけ。全件の書き戻しはしない（統括役の決め）。本番に出た後に統括役が回す。
//   --dry   （既定）前と後を見せるだけ（DB に書かない）
//   --write  property_customers を書き、property_condition_history に old→new を残す（desired_area が前と同じ時だけ書く）
//   --id=<uuid か頭8字>（既定 f216afb9）
// 使い方: npx tsx --env-file=.env.local scripts/desired-area-stations-backfill.ts --dry
//   スイッチ DESIRED_AREA_STATIONS_STORE はこの1人には on として当てる（明示の書き戻しなので）
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { storeDesiredAreaStations } from "../app/lib/desired-area-stations";
import { loadStationTokenIndex } from "../app/lib/desired-area-stations-server";
import { recordConditionHistory } from "../app/lib/condition-history";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const write = process.argv.includes("--write");
const idArg = (arg("id") ?? "f216afb9").toLowerCase();
const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error("NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY が無い（--env-file で渡す）"); process.exit(1); }
const db = createClient(url, key) as SupabaseClient;

async function main() {
  const q = db.from("property_customers").select("id, desired_area, other_requests, area_mode");
  const { data, error } = /^[0-9a-f-]{36}$/.test(idArg)
    ? await q.eq("id", idArg)
    : await q.gte("id", `${idArg.padEnd(8, "0")}-0000-0000-0000-000000000000`).lte("id", `${idArg.padEnd(8, "f")}-ffff-ffff-ffff-ffffffffffff`);
  if (error) throw new Error(error.message);
  if (!data || data.length !== 1) { console.error(`1人に決まらない（${data?.length ?? 0}件）。--id=<uuid> で渡す`); process.exit(1); }
  const row = data[0] as { id: string; desired_area: string | null; other_requests: string | null; area_mode: string | null };
  const idx = await loadStationTokenIndex(db);
  if (!idx) { console.error("station_map を読めない"); process.exit(1); }
  const r = storeDesiredAreaStations<Record<string, unknown>>({ desired_area: row.desired_area ?? "" }, { other_requests: row.other_requests }, idx, { DESIRED_AREA_STATIONS_STORE: "on" });
  console.log(`対象: ${row.id.slice(0, 8)}（駅の表 ${idx.size} token）`);
  console.log(`前 desired_area: ${row.desired_area}`);
  console.log(`前 area_mode: ${row.area_mode}`);
  console.log(`前 other_requests:\n${row.other_requests ?? "(なし)"}`);
  if (!r.changed) { console.log("→ 変えない（当たらない・もう列挙・表に無い）"); return; }
  console.log(`後 desired_area（${r.to!.split("・").length}）: ${r.to}`);
  console.log(`後 area_mode: ${String(r.updates.area_mode ?? row.area_mode)}`);
  console.log(`後 other_requests:\n${r.updates.other_requests}`);
  if (r.unread.length) console.log(`読めなかった駅: ${r.unread.join("・")}`);
  if (!write) { console.log("（--dry: 書いていない）"); return; }
  const upd = { desired_area: r.updates.desired_area, other_requests: r.updates.other_requests, ...(r.updates.area_mode ? { area_mode: r.updates.area_mode } : {}), updated_at: new Date().toISOString() };
  const { data: done, error: e2 } = await db.from("property_customers").update(upd).eq("id", row.id).eq("desired_area", row.desired_area ?? "").select("id");
  if (e2) throw new Error(e2.message);
  if (!done?.length) { console.error("書いていない（読んだ後に desired_area が変わった）。もう一度 --dry から"); process.exit(1); }
  await recordConditionHistory(db, row.id, row as unknown as Record<string, unknown>, upd, "other");
  console.log("→ 書いた（履歴に old→new）");
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
