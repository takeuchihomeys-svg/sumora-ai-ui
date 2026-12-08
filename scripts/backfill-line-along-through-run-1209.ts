// scripts/backfill-line-along-through-run-1209.ts — 「〇〇線沿線」に直通の別の線の駅が混ざった desired_area の数えと直し（作業員D・2026-12-09・竹内さんの決め 12/09）
//   数え: 全お客様のエリアの元の言い方（other_requests の「エリアの元の言い方: 」の行・無ければ desired_area）を、
//     LINE_ALONG_NO_THROUGH_RUN の off／on で読み比べ、駅が変わる人を出す（直通の相手の線の駅が混ざっている人）。
//   直し: 駅の列挙に書き換え済みの行（DESIRED_AREA_STATIONS_STORE）で、今の desired_area が off の読みと同じ（人が後で変えていない）行だけ、
//     on の読みに書き換える。条件付きの update（.eq("desired_area", 前)）・消さない・property_condition_history に1行（source_message_id で印）。
//   まだ言い方のままの行は書き換えない（読む所で直るため）。既定は書かない（--dry-run と同じ）。--apply --out=<json> の時だけ書く。重い読みなので 22時〜翌8時。
// 使い方: npx tsx --env-file=.env.local scripts/backfill-line-along-through-run-1209.ts [--apply --out=<json>]
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { desiredAreaStationsOf, AREA_ORIGINAL_NOTE_HEAD } from "../app/lib/desired-area-stations";
import { loadStationTokenIndex } from "../app/lib/desired-area-stations-server";
import { readAreaPhrases } from "../app/lib/area-phrases";

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!) as SupabaseClient;
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=").slice(1).join("=");
const apply = process.argv.includes("--apply");
const SOURCE = "backfill_line_along_through_run_1209";
const BASE_ENV = { DESIRED_AREA_STATIONS_STORE: "on", AREA_TOWN_STATIONS: "on", STATION_AROUND_ADJ: "on", AREA_PLAN_MORE_FORMS: "on" };
type Row = { id: string; desired_area: string | null; other_requests: string | null };

const readWith = (text: string, idx: NonNullable<Awaited<ReturnType<typeof loadStationTokenIndex>>>, on: boolean) => {
  // alongLineNames は process.env を見る（stagedOnGlobal）ので、ここで切り替える
  process.env.LINE_ALONG_NO_THROUGH_RUN = on ? "on" : "off";
  return desiredAreaStationsOf(text, idx, { ...BASE_ENV, LINE_ALONG_NO_THROUGH_RUN: on ? "on" : "off" });
};

const phraseLineStations = (text: string, on: boolean) => {
  process.env.LINE_ALONG_NO_THROUGH_RUN = on ? "on" : "off";
  process.env.AREA_PLAN_MORE_FORMS = "on";
  return [...new Set(readAreaPhrases(text).filter((h) => h.kind === "line").flatMap((h) => h.stations))];
};

(async () => {
  if (apply && !arg("out")) throw new Error("--apply には --out=<前後の JSON> が要る");
  const idx = await loadStationTokenIndex(db);
  if (!idx) throw new Error("station_map が読めない");
  const rows: Row[] = [];
  for (let f = 0; f < 20000; f += 1000) {
    const { data, error } = await db.from("property_customers").select("id, desired_area, other_requests").not("desired_area", "is", null).order("id").range(f, f + 999);
    if (error) throw new Error(error.message);
    rows.push(...((data ?? []) as Row[]));
    if ((data ?? []).length < 1000) break;
  }
  let lineWriters = 0;
  const mixed: Array<{ id: string; original: string; stored: boolean; beforeN: number; afterN: number; dropped: string[] }> = [];
  const plan: Array<{ id: string; before: { desired_area: string }; after: { desired_area: string }; original: string; dropped: string[] }> = [];
  const skipped: Array<{ id: string; why: string }> = [];
  for (const r of rows) {
    const da = String(r.desired_area ?? "").trim();
    if (!da) continue;
    const note = String(r.other_requests ?? "").split(/\r?\n/).find((l) => l.startsWith(AREA_ORIGINAL_NOTE_HEAD));
    const original = note ? note.slice(AREA_ORIGINAL_NOTE_HEAD.length).trim() : da;
    if (!/線/.test(original) || !/(沿い|沿線|付近|周辺|近辺|辺り|あたり)/.test(original)) continue;
    lineWriters++;
    // 第一の段の読み（readAreaPhrases の線の語）で off／on を比べる（区が混ざる等で desired_area が言い方のままの人もここで数える）
    const tierOff = phraseLineStations(original, false), tierOn = new Set(phraseLineStations(original, true));
    const dropped = tierOff.filter((s) => !tierOn.has(s));
    if (!dropped.length) continue;
    mixed.push({ id: r.id, original, stored: !!note, beforeN: tierOff.length, afterN: tierOn.size, dropped });
    if (!note) continue; // 言い方のままの行は読む所で直る
    const off = readWith(original, idx, false), on = readWith(original, idx, true);
    if (!off || !on) { skipped.push({ id: r.id, why: "駅の列挙に読めない" }); continue; }
    if (da !== off.area) { skipped.push({ id: r.id, why: "今の desired_area が off の読みと違う（人が変えた・触らない）" }); continue; }
    plan.push({ id: r.id, before: { desired_area: da }, after: { desired_area: on.area }, original, dropped });
  }
  process.env.LINE_ALONG_NO_THROUGH_RUN = "off";
  console.log(`沿線・付近の言い方の人: ${lineWriters}`);
  console.log(`第一の段に直通の別の線の駅が混ざる人: ${mixed.length}（駅の列挙に書き換え済み ${mixed.filter((m) => m.stored).length}・言い方のまま ${mixed.filter((m) => !m.stored).length}）`);
  for (const m of mixed) console.log(`  ${m.id.slice(0, 8)} ${m.stored ? "書換済" : "言い方"} 駅 ${m.beforeN}→${m.afterN}（外す: ${m.dropped.join("・")}）「${m.original.slice(0, 50)}」`);
  console.log(`書き換える行: ${plan.length}・触らない行: ${skipped.length}`);
  for (const s of skipped) console.log(`  触らない ${s.id.slice(0, 8)}: ${s.why}`);
  if (arg("out")) writeFileSync(arg("out")!, JSON.stringify({ at: new Date().toISOString(), apply, plan, skipped, mixed }, null, 1));
  if (!apply) { console.log("（書いていない・--apply --out=<json> で書く）"); return; }
  let done = 0;
  for (const p of plan) {
    const { data, error } = await db.from("property_customers").update(p.after).eq("id", p.id).eq("desired_area", p.before.desired_area).select("id");
    if (error || !(data ?? []).length) { console.log(`  書けず ${p.id.slice(0, 8)}: ${error?.message ?? "前の値が変わっていた"}`); continue; }
    await db.from("property_condition_history").insert({ property_customer_id: p.id, changed_field: "desired_area", old_value: p.before.desired_area, new_value: p.after.desired_area, source_message_id: SOURCE });
    done++;
  }
  console.log(`書いた: ${done}/${plan.length}・前後: ${arg("out")}`);
})().catch((e) => { console.error(e); process.exit(1); });
