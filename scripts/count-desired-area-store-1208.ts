// scripts/count-desired-area-store-1208.ts — DESIRED_AREA_STATIONS_STORE を all にした後の見張り（作業員D・2026-12-08 夕・統括役の頼み: 22時と翌8時に数える）
//   数える物: 書いた件数（other_requests に「エリアの元の言い方」が付き、--since 以降に更新された行）・読めなかった駅の行・落ちた駅のある行
//   落ちた駅: 元の言い方をいまの読み（全部 on）で読んだ駅のうち、保存の desired_area にも「読めなかった駅」にも無い物
//   --off-on-drop: 落ちた駅が1つでもあれば rollout_overrides の DESIRED_AREA_STATIONS_STORE を off に戻す（理由を残す）
// 使い方: npx tsx --env-file=.env.local scripts/count-desired-area-store-1208.ts [--since=2026-12-08T07:08:00Z] [--off-on-drop]
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { desiredAreaStationsOf, AREA_ORIGINAL_NOTE_HEAD, AREA_UNREAD_NOTE_HEAD } from "../app/lib/desired-area-stations";
import { loadStationTokenIndex } from "../app/lib/desired-area-stations-server";
import { enterSwitchStage } from "../app/lib/switch-stage";
import { useProdStages } from "./lib/prod-stages";

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!) as SupabaseClient;
/** 読み（desired-area-stations）を変えた main の時刻（git log・書いた後に入った直しで増えた駅は落ちとして数えない）。直しを入れたら足す */
export const READ_CHANGES: Array<[string, string]> = [
  ["19d58900c", "2026-12-08T02:44:34Z"], ["2dbf0cf59", "2026-12-08T03:02:46Z"], ["1437658f0", "2026-12-08T03:29:12Z"], ["e7bd4f611", "2026-12-08T04:50:19Z"],
  ["2a7174648", "2026-12-08T06:00:18Z"], ["114f12932", "2026-12-08T06:48:01Z"], ["6cd5e859b", "2026-12-08T13:15:21Z"],
];
export function laterReadChange(wroteAtIso: string, changes = READ_CHANGES): string | null {
  const t = Date.parse(wroteAtIso);
  const xs = changes.filter(([, at]) => Date.parse(at) > t);
  return xs.length ? xs.map(([h]) => h).join(",") : null;
}
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=").slice(1).join("=");
(async () => {
  // 2026-12-10 作業員L2（統括役の頼み・#1080 の根）: 本番と同じ段（rollout_overrides）で読む。表が読めない・env と表が食い違う時は止める
  enterSwitchStage((await useProdStages({ label: "count-desired-area-store-1208", strict: true })).ctx!);
  const since = arg("since") ?? "2026-12-08T07:08:00Z";
  const idx = await loadStationTokenIndex(db);
  if (!idx) throw new Error("station_map が読めない");
  const { data, error } = await db.from("property_customers").select("id, desired_area, other_requests, updated_at").ilike("other_requests", `%${AREA_ORIGINAL_NOTE_HEAD}%`).gte("updated_at", since);
  if (error) throw new Error(error.message);
  const ON = { DESIRED_AREA_STATIONS_STORE: "on", AREA_TOWN_STATIONS: "on", STATION_AROUND_ADJ: "on" };
  // 2026-12-09 作業員D（統括役の頼み・f216afb9 の件）: updated_at は他の台本（search_mode の補充 等）でも動く＝書いた時刻にならない。
  //   desired_area を書いた時刻は property_condition_history の desired_area の行で見る。書いた後に読みの直し（READ_CHANGES）が入った行は、
  //   今の読みで増えた駅を落ちとして数えない（「後の読みで増えた」として別に出す）。書いた時刻が --since より前の行は数えない
  const ids = (data ?? []).map((r) => r.id);
  const wroteAt = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 100) {
    const { data: hs } = await db.from("property_condition_history").select("property_customer_id, created_at").eq("changed_field", "desired_area").in("property_customer_id", ids.slice(i, i + 100)).order("created_at", { ascending: false });
    for (const h of hs ?? []) if (!wroteAt.has(h.property_customer_id)) wroteAt.set(h.property_customer_id, h.created_at);
  }
  let n = 0, unread = 0, drop = 0, grown = 0, before = 0;
  for (const r of data ?? []) {
    const lines = String(r.other_requests ?? "").split(/\r?\n/);
    const line = lines.find((l) => l.startsWith(AREA_ORIGINAL_NOTE_HEAD));
    if (!line) continue;
    const w = wroteAt.get(r.id) ?? null;
    if (w && Date.parse(w) < Date.parse(since)) { before++; continue; }
    n++;
    const orig = line.slice(AREA_ORIGINAL_NOTE_HEAD.length);
    const ur = lines.find((l) => l.startsWith(AREA_UNREAD_NOTE_HEAD)) ?? "";
    if (ur) unread++;
    const stored = new Set(String(r.desired_area ?? "").split("・"));
    const re = desiredAreaStationsOf(orig, idx, ON);
    const lost = (re?.stations ?? []).filter((s) => !stored.has(s) && !ur.includes(s));
    const later = w ? laterReadChange(w) : null;
    if (lost.length && later) grown++;
    else if (lost.length) drop++;
    console.log(`${String(r.id).slice(0, 8)} ${String(r.updated_at).slice(11, 16)}Z 元の長さ${orig.length} → ${stored.size}駅${ur ? "・読めず有り" : ""}${lost.length ? (later ? `  （後の読みで増えた ${lost.join(",")}・書いた後の直し ${later}）` : `  ★落ち ${lost.join(",")}`) : ""}`);
  }
  console.log(`since ${since}: 書いた ${n}・読めなかった駅の行 ${unread}・落ちた駅のある行 ${drop}・後の読みで増えた行 ${grown}（数えない）・書いたのが since より前の行 ${before}（数えない）`);
  if (drop && process.argv.includes("--off-on-drop")) {
    const { error: e2 } = await db.from("rollout_overrides").update({ stage: "off", set_by: "作業員D", reason: `count-desired-area-store: 落ちた駅のある行 ${drop}（${new Date().toISOString()}）→ off`, updated_at: new Date().toISOString() }).eq("switch_name", "DESIRED_AREA_STATIONS_STORE");
    console.log(e2 ? `off に戻せなかった: ${e2.message}` : "DESIRED_AREA_STATIONS_STORE を off に戻した");
  }
})().catch((e) => { console.error(e); process.exit(1); });
