// scripts/refresh-desired-area-old-read-1209.ts — 古い読みのまま書かれた desired_area に、今の読みで増える駅を足す（作業員D・2026-12-09・統括役の頼み）
//   なぜ: e7bd4f611（12/08 13:50 JST・竹内さんの決め 12/08「難波は地下鉄なんばも含める」）より前に DESIRED_AREA_STATIONS_STORE で書いた行は、
//         元の言い方に御堂筋線などがあっても「なんば」が入っていない（f216afb9 で見つけた・count-desired-area-store の見張り）。
//   対象: other_requests に「エリアの元の言い方」の1行があり、desired_area を最後に書いた時（property_condition_history の desired_area の行）が --before より前の行。
//         写しの行（status=merged）は外す。
//   守る事: 足すだけ（今の駅は1つも消さない・並びもそのまま・増えた駅を後ろに足す）。元の言い方の1行も other_requests も変えない。
//   既定は書かない（dry）。--apply は 22時〜8時だけ・--out=<前後の JSON> が要る・数えた時と同じ desired_area の行だけ書く（条件付き update）・history に1行
// 使い方: npx tsx --env-file=.env.local scripts/refresh-desired-area-old-read-1209.ts [--before=2026-12-08T04:50:19Z] [--apply --out=<json>]
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { desiredAreaStationsOf, AREA_ORIGINAL_NOTE_HEAD, AREA_UNREAD_NOTE_HEAD } from "../app/lib/desired-area-stations";
import { loadStationTokenIndex } from "../app/lib/desired-area-stations-server";
import { isMergedStatus } from "../app/lib/customer-merged";

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!) as SupabaseClient;
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=").slice(1).join("=");
const apply = process.argv.includes("--apply");
// 本番の段（12/09 朝）: STORE・AREA_TOWN_STATIONS・STATION_AROUND_ADJ・AREA_PLAN_MORE_FORMS が all（backfill-desired-area-stations-1208 と同じ）
const ENV = { DESIRED_AREA_STATIONS_STORE: "on", AREA_TOWN_STATIONS: "on", STATION_AROUND_ADJ: "on", AREA_PLAN_MORE_FORMS: "on" };
type Row = { id: string; desired_area: string | null; other_requests: string | null; status: string | null };

/** 足すだけの新しい desired_area（今の駅の並びはそのまま・増えた駅を後ろに）。増えなければ null */
export function addOnlyArea(stored: string, reread: ReadonlyArray<string>, unreadLine: string): { area: string; added: string[] } | null {
  const cur = stored.split("・").map((s) => s.trim()).filter(Boolean);
  const have = new Set(cur);
  const added = [...new Set(reread)].filter((s) => s && !have.has(s) && !unreadLine.includes(s));
  return added.length ? { area: [...cur, ...added].join("・"), added } : null;
}

// ─── 2026-12-11 作業員C（統括役の頼み・竹内さん 12/11 自転車の距離・実物 38ca976f）: 「置き換え」の形 --replace --id=<1件> ───
//   足すだけでは、前の読み（電車の分の107駅）が残る。受信の時と同じ純関数（form-area-raw.keepFormAreaNote＋areaRangeForWrite＋commute-mode-guard）で
//   raw_format_text の⑤を読み直し、desired_area・desired_area_note・area_mode・通勤の欄を置き換える案を出す。既定は dry（前後の差だけ）。
//   --apply は --out が要る・数えた時と同じ desired_area の行だけ書く（条件付き update）・history に欄ごとに1行。昼は --daytime-small（1行）で
import { keepFormAreaNote, areaRangeForWrite } from "../app/lib/form-area-raw";
import { analyzeSumoraForm } from "../app/lib/condition-format";
import { guardCommuteMode } from "../app/lib/commute-mode-guard";
type ReplaceRow = { id: string; raw_format_text: string | null; desired_area: string | null; desired_area_note: string | null; area_mode: string | null; commute_station: string | null; commute_minutes: number | null };
/** 置き換えの案（純関数）。読めなければ null。env は本番の段（FORM_AREA_NOTE ほか） */
export function replacePlanOf(r: ReplaceRow, env: Record<string, string | undefined>): { patch: Record<string, unknown>; stationsBefore: string[]; stationsAfter: string[]; added: string[]; removed: string[] } | null {
  const text = r.raw_format_text ?? "";
  const parsed: Record<string, unknown> = { desired_area: r.desired_area, area_mode: r.area_mode, commute_station: r.commute_station, commute_minutes: r.commute_minutes };
  const kept = keepFormAreaNote(parsed, text, env, (ft) => areaRangeForWrite(analyzeSumoraForm(ft).values.area, env));
  const cmg = guardCommuteMode(parsed, text, env);
  if (!kept && !cmg.dropped) return null;
  const patch: Record<string, unknown> = {};
  if (kept) {
    if (parsed.desired_area !== r.desired_area) patch.desired_area = parsed.desired_area;
    if (parsed.desired_area_note !== undefined && parsed.desired_area_note !== r.desired_area_note) patch.desired_area_note = parsed.desired_area_note;
    if (parsed.desired_area_note_fp !== undefined) patch.desired_area_note_fp = parsed.desired_area_note_fp;
    if ((parsed.area_mode === "station" || parsed.area_mode === "ward") && parsed.area_mode !== r.area_mode) patch.area_mode = parsed.area_mode;
  }
  if (cmg.dropped && (r.commute_station != null || r.commute_minutes != null)) { patch.commute_station = null; patch.commute_minutes = null; }
  const split = (s: unknown) => String(s ?? "").split("・").map((x) => x.trim()).filter(Boolean);
  const b = split(r.desired_area), a = "desired_area" in patch ? split(patch.desired_area) : b;
  return { patch, stationsBefore: b, stationsAfter: a, added: a.filter((x) => !b.includes(x)), removed: b.filter((x) => !a.includes(x)) };
}
async function replaceOne(id: string) {
  const { data, error } = await db.from("property_customers").select("id, raw_format_text, desired_area, desired_area_note, area_mode, commute_station, commute_minutes").eq("id", id).maybeSingle();
  if (error || !data) throw new Error(`読めない: ${error?.message ?? "行が無い"}`);
  const r = data as ReplaceRow;
  // 本番の段（12/11）: FORM_AREA_NOTE は本番で on（38ca976f の desired_area_note がこの経路で書かれている）。台本は段の表を読まないので env で渡す
  const env = { ...process.env, ...ENV, FORM_AREA_NOTE: "on" } as Record<string, string | undefined>;
  const p = replacePlanOf(r, env);
  if (!p || !Object.keys(p.patch).length) { console.log(`${id.slice(0, 8)}: 置き換える物なし（フォームの⑤に言い方が無い・今と同じ）`); return; }
  console.log(`${id.slice(0, 8)}: 駅 ${p.stationsBefore.length} → ${p.stationsAfter.length}（増 ${p.added.length}・消 ${p.removed.length}）`);
  console.log(`  増えた駅: ${p.added.join("・") || "なし"}`);
  console.log(`  消えた駅: ${p.removed.join("・") || "なし"}`);
  for (const [k, v] of Object.entries(p.patch)) if (k !== "desired_area") console.log(`  ${k}: ${JSON.stringify((r as Record<string, unknown>)[k] ?? null)} → ${JSON.stringify(v)}`);
  if (!apply) { console.log("（書いていない・--apply --out=<json>（昼は --daytime-small）で書く）"); return; }
  writeFileSync(arg("out")!, JSON.stringify({ id, before: r, patch: p.patch, added: p.added, removed: p.removed }, null, 1));
  const { data: up, error: e3 } = await db.from("property_customers").update(p.patch).eq("id", id).eq("desired_area", r.desired_area as string).select("id");
  if (e3) throw new Error(`書けず: ${e3.message}`);
  if (!(up ?? []).length) { console.warn("数えた後に desired_area が書き換わっていたので書かなかった"); return; }
  for (const [k, v] of Object.entries(p.patch)) {
    if (k === "desired_area_note_fp") continue;
    await db.from("property_condition_history").insert({ property_customer_id: id, changed_field: k, old_value: (r as Record<string, unknown>)[k] == null ? null : String((r as Record<string, unknown>)[k]), new_value: v == null ? null : String(v), source_message_id: "refresh_area_replace_1211" });
  }
  console.log(`書いた（前後は ${arg("out")}）`);
}

(async () => {
  if (process.argv.includes("--replace")) {
    const id = arg("id");
    if (!id || !/^[0-9a-f-]{36}$/i.test(id)) throw new Error("--replace には --id=<1件の uuid> が要る");
    if (apply) {
      if (!arg("out")) throw new Error("--apply には --out=<前後の JSON> が要る");
      const h = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", hourCycle: "h23" }).format(new Date()));
      if (h >= 8 && h < 22 && !process.argv.includes("--daytime-small")) throw new Error(`--apply は 22時〜8時だけ（今 ${h}時・1行なので --daytime-small で昼も可）`);
    }
    await replaceOne(id);
    return;
  }
  const before = arg("before") ?? "2026-12-08T04:50:19Z"; // e7bd4f611 の時刻
  if (apply) {
    if (!arg("out")) throw new Error("--apply には --out=<前後の JSON> が要る");
    const h = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", hourCycle: "h23" }).format(new Date()));
    // 2026-12-09 統括役: 書く行が3行以下の軽い書き込みは --daytime-small で昼も可（行の数は数えた後に確かめる）
    if (h >= 8 && h < 22 && !process.argv.includes("--daytime-small")) throw new Error(`--apply は 22時〜8時だけ（今 ${h}時・3行以下なら --daytime-small）`);
  }
  const idx = await loadStationTokenIndex(db);
  if (!idx) throw new Error("station_map が読めない");
  const { data, error } = await db.from("property_customers").select("id, desired_area, other_requests, status").ilike("other_requests", `%${AREA_ORIGINAL_NOTE_HEAD}%`);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as Row[];
  const ids = rows.map((r) => r.id);
  const wroteAt = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 100) {
    const { data: hs, error: e2 } = await db.from("property_condition_history").select("property_customer_id, created_at").eq("changed_field", "desired_area").in("property_customer_id", ids.slice(i, i + 100)).order("created_at", { ascending: false });
    if (e2) throw new Error(e2.message);
    for (const h of hs ?? []) if (!wroteAt.has(h.property_customer_id)) wroteAt.set(h.property_customer_id, h.created_at);
  }
  let merged = 0, noHist = 0, after = 0, target = 0, same = 0, afterGrow = 0;
  const plan: Array<{ id: string; wroteAt: string; before: { desired_area: string | null }; after: { desired_area: string }; added: string[]; original: string }> = [];
  const addedCount: Record<string, number> = {};
  for (const r of rows) {
    if (isMergedStatus(r.status)) { merged++; continue; }
    const lines = String(r.other_requests ?? "").split(/\r?\n/);
    const orig = (lines.find((l) => l.startsWith(AREA_ORIGINAL_NOTE_HEAD)) ?? "").slice(AREA_ORIGINAL_NOTE_HEAD.length);
    const ur = lines.find((l) => l.startsWith(AREA_UNREAD_NOTE_HEAD)) ?? "";
    const w = wroteAt.get(r.id);
    const re = desiredAreaStationsOf(orig, idx, ENV);
    const add = re ? addOnlyArea(String(r.desired_area ?? ""), re.stations, ur) : null;
    if (!w) { noHist++; continue; }
    if (Date.parse(w) >= Date.parse(before)) { after++; if (add) afterGrow++; continue; }
    target++;
    if (!add) { same++; continue; }
    for (const s of add.added) addedCount[s] = (addedCount[s] ?? 0) + 1;
    plan.push({ id: r.id, wroteAt: w, before: { desired_area: r.desired_area }, after: { desired_area: add.area }, added: add.added, original: orig });
  }
  const nAdd = plan.reduce((a, p) => a + p.added.length, 0);
  console.log(`元の言い方のある行 ${rows.length}・写しで外す ${merged}・書いた記録が無い ${noHist}（触らない）・--before（${before}）より後に書いた ${after}（触らない・今の読みで増える行 ${afterGrow}＝参考）`);
  console.log(`対象（${before} より前に書いた行）${target}・増える駅の無い行 ${same}・駅が増える行 ${plan.length}（足す駅 ${nAdd}）`);
  console.log("足す駅の内訳:", JSON.stringify(Object.entries(addedCount).sort((a, b) => b[1] - a[1])));
  for (const p of plan.slice(0, 15)) console.log(`  ${p.id.slice(0, 8)} 書いた ${p.wroteAt.slice(0, 16)}Z 「${p.original.slice(0, 30)}」 +${p.added.join("・")}`);
  if (!apply) { console.log("（書いていない・22時〜8時に --apply --out= で書く）"); return; }
  if (process.argv.includes("--daytime-small") && plan.length > 3) throw new Error(`--daytime-small は3行以下だけ（今 ${plan.length}行）`);
  writeFileSync(arg("out")!, JSON.stringify(plan, null, 1));
  let ok = 0, skipped = 0;
  for (const p of plan) {
    const { data: up, error: e3 } = await db.from("property_customers").update({ desired_area: p.after.desired_area }).eq("id", p.id).eq("desired_area", p.before.desired_area as string).select("id");
    if (e3) { console.warn(`  ${p.id.slice(0, 8)} 書けず: ${e3.message}`); continue; }
    if (!(up ?? []).length) { skipped++; console.warn(`  ${p.id.slice(0, 8)} 数えた後に書き換わっていたので飛ばした`); continue; }
    ok++;
    await db.from("property_condition_history").insert({ property_customer_id: p.id, changed_field: "desired_area", old_value: p.before.desired_area, new_value: p.after.desired_area, source_message_id: "refresh_area_old_read_1209" });
  }
  console.log(`書いた ${ok}/${plan.length}・飛ばした ${skipped}（前後は ${arg("out")}）`);
})().catch((e) => { console.error(e); process.exit(1); });
