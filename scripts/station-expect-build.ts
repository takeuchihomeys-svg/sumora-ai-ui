// scripts/station-expect-build.ts — 駅の想定の表（app/lib/station-expect.ts）を竹内さん本人の全部の記録から作る（夜の鎖・LLM 0・本文なし・会話 id は書かない）
//
// 2026-12-28 作業員W1（台帳 #1964・統括役 12/28 10〜11時台の決め）:
//   読む: <exam-cache>/full-record の turns.jsonl・convs.jsonl（節目の日）・summary.json（記録を作った時刻・地図の版）。夜の鎖の full-record-turns が毎晩作り直す。
//         quality_daily の backdata:map:next1 の一番新しい日の detail（1行だけ・W2 の朝の数の use_line＝1手先の段）。読めない時は ⓪-2 の決めの駅×場面。
//         2026-12-29 #1964（fb3df722 ②）: 同じ1行から素朴な基準の門の数（gate1＝その段の当たりと素朴な基準・朝の数の日）も写す（--level の時も朝の数で測る）。
//   書く（どちらも無い時は数を出すだけ）:
//     --write    … quality_daily に1日1行の上書き（day＝JST の今日・metric route:station_expect・scope all・value＝表の駅の行の数・n＝数えた番・
//                  source station-expect-build・detail＝表）。台本の中の門で JST 22〜8時の外は書かない（昼の書き込みをしない決まり）。
//     --snapshot … app/lib/station-expect-snapshot.ts（試験の写し・問題集 scripts/brain-exam/problems.json の会話を除いて作る＝問題の会話の後の数が混ざらない）。
//                  builtAt は記録の時刻（同じ記録なら同じ写し）。
// 実行: npx tsx --env-file=.env.local scripts/station-expect-build.ts [--dir=<full-record>] [--write] [--snapshot] [--problems=<problems.json>] [--level=駅|駅×場面]
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { examCacheRoot } from "./lib/llm-cassette";
import { buildStationExpectTable, examConvsOf, level1FromYardstick, next1GateOf, type ExpectTurn } from "./lib/station-expect-table";
import type { Milestones } from "./lib/turn-outcomes";
import { MAIN_ROUTE, ROUTE_NODES } from "../app/lib/apply-route-map";
import { actJa } from "../app/lib/route-map-extras";
import { STATION_EXPECT_METRIC, stationExpectMapFpOf, stationExpectMovesOpenOf, stationExpectNextOpenOf, type StationExpectTable } from "../app/lib/station-expect";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const has = (k: string) => argv.includes(`--${k}`);
const jstDay = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);
const jstHour = (ms: number) => new Date(ms + 9 * 3_600_000).getUTCHours();
/** 書いてよい時刻（JST 22〜8時・ほかの夜の台本と同じ門） */
export const nightWriteOk = (ms: number) => jstHour(ms) >= 22 || jstHour(ms) < 9;

const readJsonl = <T>(p: string): T[] => readFileSync(p, "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l) as T);

/** 1行の要約（数と段だけ・駅の名前は地図の名前） */
function summaryLines(t: StationExpectTable): string[] {
  const rows = Object.entries(t.rows);
  const cells = Object.keys(t.cells["駅×場面"] ?? {}).length;
  const f = t.fit, g = t.gate1;
  const gate = `1手先の素朴な基準の門 ${stationExpectNextOpenOf(t) ? "開く" : "閉じる（次の駅の割合を出さない）"}（${g ? `${g.level} ${g.hit}% 対 素朴 ${g.naive}%・${g.from}・朝の数 ${g.day}` : "朝の数なし＝測っていない"}）`;
  // 2026-12-31 #2098: 正＝時刻をそろえた（その番の時に本番が読めた表だけ）・参考＝その会話を除く古い数え（fitLoo）
  const L = t.fitLoo;
  const fit = f ? `申込30日の Brier（${f.apply30.cut === "time" ? `時刻をそろえた・読めない ${f.apply30.noPred ?? 0}` : "その会話を除く"}）全部 ${f.apply30.base}・駅 ${f.apply30.station}・駅×場面 ${f.apply30.stationScene}・駅×一手 ${f.apply30.stationMove}（${f.apply30.n}番/${f.apply30.convs}会話）`
    + (L ? `｜参考 その会話を除く（旧）全部 ${L.apply30.base}・駅 ${L.apply30.station}・駅×場面 ${L.apply30.stationScene}・駅×一手 ${L.apply30.stationMove}（${L.apply30.n}番）` : "") : "当てはまり 無し";
  return [
    `駅の想定の表: 記録 ${t.record.from}〜${t.record.to}・数えた番 ${t.record.turns}/${t.record.convs}会話・駅の行 ${rows.length}・駅×場面のマス ${cells}・一手 ${rows.reduce((a, [, r]) => a + r.mv.length, 0)}・1手先の段 ${t.level1}（${t.level1From}）${t.excludedConvs ? `・除いた会話 ${t.excludedConvs}` : ""}`,
    `  ${fit}`,
    `  ${gate}`,
    `  一手ごとの次の駅の門 ${stationExpectMovesOpenOf(t) ? "開く" : "閉じる（一手ごとの次の駅を出さない）"}（${t.gateMv ? `${t.gateMv.level} ${t.gateMv.hit}% 対 素朴 ${t.gateMv.naive}%・${t.gateMv.from}・朝の数 ${t.gateMv.day}` : "駅×一手の朝の数なし＝測っていない"}）`,
    ...rows.slice(0, 12).map(([k, r]) => `  ${k} 番${r.n}/会話${r.c}｜次（${r.nxN}）${r.nx.slice(0, 3).map(([y, c]) => `${y} ${Math.round((c / Math.max(1, r.nxN)) * 100)}%`).join("・")}｜申込30日 ${r.ap[1] ? Math.round((r.ap[0] / r.ap[1]) * 100) : "-"}%（${r.ap[1]}）｜一手 ${r.mv.length}`),
  ];
}

async function main(): Promise<void> {
  const dir = arg("dir", join(examCacheRoot(), "full-record"));
  const turns = readJsonl<ExpectTurn>(join(dir, "turns.jsonl"));
  const convs = readJsonl<{ conv: string; milestones?: Milestones }>(join(dir, "convs.jsonl"));
  const summary = JSON.parse(readFileSync(join(dir, "summary.json"), "utf8")) as { at?: string; mapVersion?: string };
  const milestones = new Map(convs.map((c) => [c.conv, c.milestones ?? {}] as const));
  const snapshotAt = String(summary.at ?? new Date().toISOString());
  const mapFp = stationExpectMapFpOf(ROUTE_NODES, MAIN_ROUTE);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  const sb = url && key ? createClient(url, key, { auth: { persistSession: false } }) : null;
  // 1手先の段: --level が先・次に W2 の朝の数（1行だけ）・読めなければ既定。素朴な基準の門の数は --level の時も同じ朝の数の1行から写す（#1964・fb3df722 ②）
  const lvArg = arg("level");
  let lv = level1FromYardstick(null);
  let morning: { day?: unknown; detail?: unknown } | null = null;
  if (sb) {
    const { data, error } = await sb.from("quality_daily").select("day, detail").eq("metric", "backdata:map:next1").eq("scope", "all").order("day", { ascending: false }).limit(1);
    if (!error && data?.length) morning = data[0] as { day?: unknown; detail?: unknown };
  }
  if (lvArg === "駅" || lvArg === "駅×場面") lv = { level1: lvArg, from: "引数 --level" };
  else if (morning) lv = level1FromYardstick(morning.detail);
  const nowMs = Date.now();
  const gate1 = morning ? next1GateOf(morning.detail, lv.level1, morning.day, nowMs) : null;
  const base = { turns, milestones, snapshotAt, nodes: ROUTE_NODES, actName: actJa, mapFp, mapV: summary.mapVersion ?? null, level1: lv.level1, level1From: lv.from, gate1 };
  const table = buildStationExpectTable({ ...base, builtAt: new Date(nowMs).toISOString() });
  if (!has("quiet")) for (const l of summaryLines(table)) console.log(l);
  if (has("write")) {
    if (!sb) throw new Error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY が要る（--env-file=.env.local）");
    if (!nightWriteOk(nowMs)) console.log("書かない: JST 22〜8時の外（昼の書き込みをしない決まり）");
    else {
      const row = { day: jstDay(nowMs), metric: STATION_EXPECT_METRIC, scope: "all", value: Object.keys(table.rows).length, n: table.record.turns, source: "station-expect-build", detail: table };
      const { error } = await sb.from("quality_daily").upsert(row, { onConflict: "day,metric,scope" });
      if (error) throw new Error(`quality_daily: ${error.message}`);
      console.log(`書いた: quality_daily ${row.day} ${STATION_EXPECT_METRIC}（駅の行 ${row.value}・番 ${row.n}・${JSON.stringify(table).length}字）`);
    }
  }
  if (has("snapshot")) {
    const ex = examConvsOf(readFileSync(arg("problems", join(process.cwd(), "scripts", "brain-exam", "problems.json")), "utf8"));
    const snap = buildStationExpectTable({ ...base, builtAt: snapshotAt, excludeConvs: ex });
    for (const l of summaryLines(snap)) console.log(`（写し）${l}`);
    const out = `// app/lib/station-expect-snapshot.ts — 駅の想定の表の試験の写し（自動で作った表・手で直さない）
// 作り方: npx tsx --env-file=.env.local scripts/station-expect-build.ts --snapshot（W2 の全部の記録から問題集の会話を除いて作る・本文も会話 id も入れない）
// 読む所: app/lib/station-expect-server.ts（試験の回だけ・本番は quality_daily の表）。地図の駅の id・名前・本線が変わったら作り直す（試験 station-expect-server.test.ts が止める）
export const STATION_EXPECT_SNAPSHOT: unknown = ${JSON.stringify(snap, null, 1)};
`;
    writeFileSync(join(process.cwd(), "app", "lib", "station-expect-snapshot.ts"), out);
    console.log(`書いた: app/lib/station-expect-snapshot.ts（${out.length}字）`);
  }
}

if (process.argv[1] && /station-expect-build\.ts$/.test(process.argv[1].replace(/\\/g, "/"))) {
  main().then(() => { process.exitCode = 0; }).catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exitCode = 1; }); // process.exit は使わない（Windows の 0xC0000409 の落ち・13330ed0b と同じ・晩の鎖で書いた後に落ちた 5回）
}
