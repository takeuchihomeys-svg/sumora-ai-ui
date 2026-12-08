// scripts/count-desired-area-store-1208.ts — DESIRED_AREA_STATIONS_STORE を all にした後の見張り（作業員D・2026-12-08 夕・統括役の頼み: 22時と翌8時に数える）
//   数える物: 書いた件数（other_requests に「エリアの元の言い方」が付き、--since 以降に更新された行）・読めなかった駅の行・落ちた駅のある行
//   落ちた駅: 元の言い方をいまの読み（全部 on）で読んだ駅のうち、保存の desired_area にも「読めなかった駅」にも無い物
//   --off-on-drop: 落ちた駅が1つでもあれば rollout_overrides の DESIRED_AREA_STATIONS_STORE を off に戻す（理由を残す）
// 使い方: npx tsx --env-file=.env.local scripts/count-desired-area-store-1208.ts [--since=2026-12-08T07:08:00Z] [--off-on-drop]
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { desiredAreaStationsOf, AREA_ORIGINAL_NOTE_HEAD, AREA_UNREAD_NOTE_HEAD } from "../app/lib/desired-area-stations";
import { loadStationTokenIndex } from "../app/lib/desired-area-stations-server";

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!) as SupabaseClient;
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=").slice(1).join("=");
(async () => {
  const since = arg("since") ?? "2026-12-08T07:08:00Z";
  const idx = await loadStationTokenIndex(db);
  if (!idx) throw new Error("station_map が読めない");
  const { data, error } = await db.from("property_customers").select("id, desired_area, other_requests, updated_at").ilike("other_requests", `%${AREA_ORIGINAL_NOTE_HEAD}%`).gte("updated_at", since);
  if (error) throw new Error(error.message);
  const ON = { DESIRED_AREA_STATIONS_STORE: "on", AREA_TOWN_STATIONS: "on", STATION_AROUND_ADJ: "on" };
  let n = 0, unread = 0, drop = 0;
  for (const r of data ?? []) {
    const lines = String(r.other_requests ?? "").split(/\r?\n/);
    const line = lines.find((l) => l.startsWith(AREA_ORIGINAL_NOTE_HEAD));
    if (!line) continue;
    n++;
    const orig = line.slice(AREA_ORIGINAL_NOTE_HEAD.length);
    const ur = lines.find((l) => l.startsWith(AREA_UNREAD_NOTE_HEAD)) ?? "";
    if (ur) unread++;
    const stored = new Set(String(r.desired_area ?? "").split("・"));
    const re = desiredAreaStationsOf(orig, idx, ON);
    const lost = (re?.stations ?? []).filter((s) => !stored.has(s) && !ur.includes(s));
    if (lost.length) drop++;
    console.log(`${String(r.id).slice(0, 8)} ${String(r.updated_at).slice(11, 16)}Z 元の長さ${orig.length} → ${stored.size}駅${ur ? "・読めず有り" : ""}${lost.length ? `  ★落ち ${lost.join(",")}` : ""}`);
  }
  console.log(`since ${since}: 書いた ${n}・読めなかった駅の行 ${unread}・落ちた駅のある行 ${drop}`);
  if (drop && process.argv.includes("--off-on-drop")) {
    const { error: e2 } = await db.from("rollout_overrides").update({ stage: "off", set_by: "作業員D", reason: `count-desired-area-store: 落ちた駅のある行 ${drop}（${new Date().toISOString()}）→ off`, updated_at: new Date().toISOString() }).eq("switch_name", "DESIRED_AREA_STATIONS_STORE");
    console.log(e2 ? `off に戻せなかった: ${e2.message}` : "DESIRED_AREA_STATIONS_STORE を off に戻した");
  }
})().catch((e) => { console.error(e); process.exit(1); });
