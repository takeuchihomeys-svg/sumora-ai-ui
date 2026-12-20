// scripts/backfill-desired-area-stations-1208.ts — 前から入っている desired_area を駅の列挙に直す補充（作業員D・2026-12-08 夜・統括役の頼み）
//   DESIRED_AREA_STATIONS_STORE は書く時だけ効くので、16:08 より前の「難波周辺」「本庄西周辺・天六・中津」は条件がもう一度書かれるまで元の言い方のまま。
//   決まりは書く口と同じ storeDesiredAreaStations（本番の段: STORE・AREA_TOWN_STATIONS・STATION_AROUND_ADJ・AREA_PLAN_MORE_FORMS が all）。
//   既定は書かない（--dry と同じ）。--apply の時だけ書く: 前後を JSON に残し（--out）、property_condition_history に1行（消さない・他の欄は触らない）
// 使い方: npx tsx --env-file=.env.local scripts/backfill-desired-area-stations-1208.ts [--apply --out=<json>] [--limit=N]
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { storeDesiredAreaStations, desiredAreaStationsOf, AREA_ORIGINAL_NOTE_HEAD } from "../app/lib/desired-area-stations";
import { loadStationTokenIndex } from "../app/lib/desired-area-stations-server";
import { parseAreaWant } from "../app/lib/area-want";
import { areaTownPendingWords } from "../app/lib/area-town-words";
import { enterSwitchStage } from "../app/lib/switch-stage";
import { useProdStages } from "./lib/prod-stages";

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!) as SupabaseClient;
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=").slice(1).join("=");
const apply = process.argv.includes("--apply");
const ENV = { DESIRED_AREA_STATIONS_STORE: "on", AREA_TOWN_STATIONS: "on", STATION_AROUND_ADJ: "on", AREA_PLAN_MORE_FORMS: "on" };
type Row = { id: string; desired_area: string | null; other_requests: string | null; area_mode: string | null; updated_at: string };

(async () => {
  // 2026-12-10 作業員L2（統括役の頼み・#1080 の根）: 本番と同じ段（rollout_overrides）で読む。表が読めない・env と表が食い違う時は止める
  enterSwitchStage((await useProdStages({ label: "backfill-desired-area-stations-1208", strict: true })).ctx!);
  if (apply && !arg("out")) throw new Error("--apply には --out=<前後の JSON> が要る");
  const idx = await loadStationTokenIndex(db);
  if (!idx) throw new Error("station_map が読めない");
  const rows: Row[] = [];
  for (let f = 0; f < 20000; f += 1000) {
    const { data, error } = await db.from("property_customers").select("id, desired_area, other_requests, area_mode, updated_at").not("desired_area", "is", null).order("id").range(f, f + 999);
    if (error) throw new Error(error.message);
    rows.push(...((data ?? []) as Row[]));
    if ((data ?? []).length < 1000) break;
  }
  const lim = Number(arg("limit") ?? 0) || rows.length;
  let target = 0, already = 0, toStations = 0, townNote = 0, dropRows = 0, dropStations = 0;
  const keep: Record<string, number> = {};
  const samples: string[] = [], dropSamples: string[] = [], keepSamples: Record<string, string[]> = {};
  const plan: Array<{ id: string; before: Pick<Row, "desired_area" | "other_requests" | "area_mode">; after: Record<string, unknown> }> = [];
  for (const r of rows.slice(0, lim)) {
    const da = String(r.desired_area ?? "").trim();
    if (!da) continue;
    target++;
    if (String(r.other_requests ?? "").split(/\r?\n/).some((l) => l.startsWith(AREA_ORIGINAL_NOTE_HEAD))) { already++; continue; }
    const s = storeDesiredAreaStations({ desired_area: da }, { other_requests: r.other_requests }, idx, ENV);
    if (s.changed && s.kind !== "town_pending") {
      toStations++;
      const after = String(s.updates.desired_area).split("・");
      // 落ちる駅: 元の言い方の読みで出た駅（token に寄せた物）のうち、新しい列挙にも「読めなかった駅」にも無い物
      const want = parseAreaWant(da, null).stations.map((x) => String(x.station ?? "").replace(/駅$/, "")).filter(Boolean);
      const lost = [...new Set(want)].filter((w) => !after.includes(w) && !after.some((a) => a.replace(/駅$/, "") === w) && !s.unread.includes(w) && !(w === "難波" && after.includes("なんば")) && !(w === "なんば" && after.includes("難波")));
      if (lost.length) { dropRows++; dropStations += lost.length; if (dropSamples.length < 10) dropSamples.push(`${r.id.slice(0, 8)}「${da.slice(0, 40)}」→ ${after.join("・").slice(0, 60)}（落ち ${lost.join("・")}）`); }
      if (samples.length < 10) samples.push(`${r.id.slice(0, 8)}「${da.slice(0, 40)}」→ ${after.join("・").slice(0, 80)}${s.unread.length ? `（読めなかった駅 ${s.unread.join("・")}）` : ""}`);
      plan.push({ id: r.id, before: { desired_area: r.desired_area, other_requests: r.other_requests, area_mode: r.area_mode }, after: s.updates });
      continue;
    }
    if (s.changed && s.kind === "town_pending") {
      townNote++;
      // 統括役の了承（12/08 夜）: 町の要確認の1行も一緒に足す（desired_area は変えない・other_requests だけ）
      plan.push({ id: r.id, before: { desired_area: r.desired_area, other_requests: r.other_requests, area_mode: r.area_mode }, after: { other_requests: (s.updates as Record<string, unknown>).other_requests } });
    }
    const why = desiredAreaStationsOf(da, idx, ENV)?.area === da ? "もう駅の列挙（変えなくてよい）" : /[区市郡]/.test(da) ? "区・市" : areaTownPendingWords(da).length ? "町（表にある・要確認）" : /町/.test(da) ? "町の字を含む（表に無い町・駅名の町）" : /(周辺|付近|辺り|あたり|近辺|近く|界隈|エリア|方面|沿い|沿線|圏内|以内)/.test(da) ? "周辺・沿線などの言い方" : "その他（読めない語・駅と区の混ざり等）";
    keep[why] = (keep[why] ?? 0) + 1;
    (keepSamples[why] ??= []).length < 3 && keepSamples[why].push(`${r.id.slice(0, 8)}「${da.slice(0, 40)}」`);
  }
  console.log(`desired_area のある行 ${target}・もう直した行（元の言い方の1行あり）${already}・駅の列挙に変わる ${toStations}・変えない ${target - already - toStations}（うち町の要確認の1行だけ足す ${townNote}）・落ちる駅のある行 ${dropRows}（駅 ${dropStations}）`);
  console.log("変えない理由:", JSON.stringify(keep));
  for (const [k, v] of Object.entries(keepSamples)) console.log(`  変えない ${k}: ${v.join(" ／ ")}`);
  console.log("前後の見本:"); for (const x of samples) console.log(`  ${x}`);
  if (dropSamples.length) { console.log("落ちる駅の見本:"); for (const x of dropSamples) console.log(`  ${x}`); }
  if (!apply) { console.log("（書いていない・--apply --out= で書く）"); return; }
  writeFileSync(arg("out")!, JSON.stringify(plan, null, 1));
  let ok = 0, skipped = 0;
  for (const p of plan) {
    // 数えた時と同じ値の行だけ書く（desired_area と other_requests の両方が数えた時のまま＝その間に書き換わった行は飛ばす）
    let q = db.from("property_customers").update(p.after).eq("id", p.id).eq("desired_area", p.before.desired_area as string);
    q = p.before.other_requests == null ? q.is("other_requests", null) : q.eq("other_requests", p.before.other_requests);
    const { data, error } = await q.select("id");
    if (error) { console.warn(`  ${p.id.slice(0, 8)} 書けず: ${error.message}`); continue; }
    if (!(data ?? []).length) { skipped++; console.warn(`  ${p.id.slice(0, 8)} 数えた後に書き換わっていたので飛ばした`); continue; }
    ok++;
    if ("desired_area" in p.after) await db.from("property_condition_history").insert({ property_customer_id: p.id, changed_field: "desired_area", old_value: p.before.desired_area, new_value: String(p.after.desired_area), source_message_id: "backfill_area_stations_1208" });
    await db.from("property_condition_history").insert({ property_customer_id: p.id, changed_field: "other_requests", old_value: p.before.other_requests, new_value: String(p.after.other_requests ?? ""), source_message_id: "backfill_area_stations_1208" });
  }
  console.log(`書いた ${ok}/${plan.length}・飛ばした ${skipped}（前後は ${arg("out")}）`);
})().catch((e) => { console.error(e); process.exit(1); });
