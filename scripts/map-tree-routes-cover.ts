// scripts/map-tree-routes-cover.ts — 逆算の道（#2003・app/lib/map-tree-routes.ts）の物差しを竹内さん本人の番の表から数える（夜の鎖・LLM 0・本文なし・会話 id は書かない）
//
// 2026-12-28 作業員W1（台帳 #2003・統括役 12/28 16時台「quality_daily の名 route:map_tree_routes で良いです。晩の鎖（NIGHT_JOBS）にも入れてください。置く順は地図の木の後です」）:
//   読む: 地図の木（scripts/map-tree-build.ts）と同じ表と列（conductor_turn_vectors の要る列だけ・writer＝takeuchi・本文・situation・埋め込みは読まない・会話は頭8字にして持つ）。
//         DB は JST 22〜8時だけ読む（昼は --rows=<jsonl> の写しで確かめる＝昼の全件読みをしない決まり）。
//         一手は結ばない（道は駅・場面・お客様の通と次の駅だけで決まる＝木の1〜3段目は一手に依らない・全部の記録の大きなファイルを読まない）。
//   数える: 会話を1つずつ外して木を作り直し、外した会話の番ごとに道を k=1〜5 通り出して、実際の次の駅（1手先）と2手先が道に入るか（scripts/lib/map-tree-routes-cover.ts）。
//         素朴な基準（駅の段だけの道）と、木の当てはまり（buildMapTree の fit.next2・1つだけ予想）を同じ行に並べる。
//         2026-12-29 #2003 手5: 道の当てはめ（app/lib/map-tree-route-fit.ts）も同じ外し方で数え、線の組ごとの行を足す（detail の fit・value は今まで通り k=3 の1手先）。
//   書く: --write       … quality_daily の1日1行（metric route:map_tree_routes・scope all・value＝k=3 の1手先の入る割合・n＝道のある番・detail＝k ごとの数）。
//                        2026-12-29（統括役「申込へ直に外した…を (d) で別の数として毎晩出してください」）: 同じ upsert で2本目の行
//                        route:map_tree_routes_apply_out（value＝申込へ直に行った番のうち申込への道を数で外した割合・n＝申込へ直に行った番・detail＝線の組ごと）。
//                        JST 22〜8時の外は書かない（昼の書き込みをしない決まり）
//         --json=<path> … 数の json だけをその場所へ（会話 id も本文も入らない・DB には書かない）
// #1963 A3（2026-12-28 作業員W2・統括役 12/28 18時台「本線（お客様の発言への一手）の率には混ぜず…鍵が無い行の数は1字も変わらないこと（試験で止める）」）:
//   木と同じく番の型（actual.turn）も読み、物差しには本線の行だけを渡す（map-tree-build の mapTreeTableSplitOf・正本 scripts/lib/turn-row-kind）。
//   追客・ほかの後の行（A3）は数だけ出力と1行の src に付ける（A3 の行が無い晩は今と1字も同じ）
// 2026-12-31 作業員W1（台帳 #2098・KB b1092e9e）: value と detail の正は時刻をそろえた数え（番ごとに、本番がその番の時に読めた表＝切りの時刻
//   scripts/lib/map-time-cut.ts だけで木を作る・札もそこまでに分かった物だけ）。会話を1つずつ外す古い数えは参考として同じ晩に数え、
//   1日1行の detail.loo と朝の行の最後の1行に並べる（新旧の差を毎朝見られる）。表の列に next_at を足した（MAP_TREE_TABLE_COLS）
// 実行: npx tsx --env-file=.env.local scripts/map-tree-routes-cover.ts [--rows=<jsonl>] [--write] [--json=<path>] [--k-max=5] [--thin-convs=3] [--quiet]
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { fetchAllRows } from "./lib/fetch-all-rows";
import { buildMapTree } from "./lib/map-tree";
import { MAP_TREE_ROUTES_METRIC, mapTreeRoutesApplyOutQualityRow, mapTreeRoutesCoverLinesOf, mapTreeRoutesCoverLooRefOf, mapTreeRoutesCoverOfRows, mapTreeRoutesCoverQualityRow, type MapTreeFit2Ref } from "./lib/map-tree-routes-cover";
import { MAP_TREE_READ_COLS, mapTreeRowsOf, mapTreeTableSplitOf, mapVersionOf, type MapTreeTableRow } from "./map-tree-build";
import { a3NoteOf, a3TotalOf } from "./lib/turn-row-kind";
import { MAP_TREE_THIN_CONVS, MAP_TREE_THIN_N } from "../app/lib/map-tree-key";
import { MAP_TREE_ROUTES_K_MAX } from "../app/lib/map-tree-routes";
import { MAIN_ROUTE, ROUTE_NODES } from "../app/lib/apply-route-map";
import { stationExpectMapFpOf } from "../app/lib/station-expect";
import { nightWriteOk } from "./station-expect-build";

const readJsonl = <T>(p: string): T[] => readFileSync(p, "utf8").split(/\r?\n/).filter((l) => l.trim()).map((l) => JSON.parse(l) as T);

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
  const has = (k: string) => argv.includes(`--${k}`);
  const nowMs = Date.now();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  const sb = url && key ? createClient(url, key, { auth: { persistSession: false } }) : null;
  const rowsPath = arg("rows");
  type ReadRow = MapTreeTableRow & { turn?: string | null };
  let read: ReadRow[];
  if (rowsPath) read = readJsonl<ReadRow>(rowsPath);
  else {
    if (!sb) throw new Error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY が要る（--env-file=.env.local）・昼は --rows=<jsonl> の写しで");
    if (!nightWriteOk(nowMs)) throw new Error("昼（JST 9〜22時）は表を全部読まない: --rows=<jsonl> の写しを渡す");
    const sel: string = MAP_TREE_READ_COLS.join(", ");
    read = await fetchAllRows<ReadRow>((a, z) => sb.from("conductor_turn_vectors").select(sel).eq("writer", "takeuchi").order("source_key").range(a, z).overrideTypes<ReadRow[], { merge: false }>(), { label: "conductor_turn_vectors" });
  }
  // #1963 A3: 物差しは本線の行だけ（木と同じ分け・A3 の数は出力と src に付けるだけ）
  const { table, a3 } = mapTreeTableSplitOf(read);
  const thinConvs0 = Number(arg("thin-convs", String(MAP_TREE_THIN_CONVS)));
  const thinConvs = Number.isFinite(thinConvs0) && thinConvs0 >= 1 ? thinConvs0 : MAP_TREE_THIN_CONVS;
  const kMax0 = Number(arg("k-max", String(MAP_TREE_ROUTES_K_MAX)));
  const { rows } = mapTreeRowsOf(table, []);
  const mapFp = stationExpectMapFpOf(ROUTE_NODES, MAIN_ROUTE);
  const t0 = Date.now();
  const kMax = Number.isFinite(kMax0) ? kMax0 : MAP_TREE_ROUTES_K_MAX;
  // 正＝時刻をそろえた数え（#2098）・参考＝会話を1つずつ外す古い数え（同じ行で数えて並べる）
  const c = mapTreeRoutesCoverOfRows(rows, { nowMs, thinN: MAP_TREE_THIN_N, thinConvs, mapFp, kMax, cut: "time" });
  const ms = Date.now() - t0;
  const t1 = Date.now();
  const cLoo = mapTreeRoutesCoverOfRows(rows, { nowMs, thinN: MAP_TREE_THIN_N, thinConvs, mapFp, kMax, cut: "loo" });
  const msLoo = Date.now() - t1;
  const fitB = buildMapTree(rows, { thinN: MAP_TREE_THIN_N, thinConvs, mapVersion: mapVersionOf(table, null), mapFp }).fit;
  const n2 = fitB.next2;
  const fit2: MapTreeFit2Ref = { naive: n2.naive.pct, treeDirect: n2.treeDirect.pct, treeChain: n2.treeChain.pct, n: n2.naive.n, cut: fitB.cut };
  if (!has("quiet")) {
    for (const l of mapTreeRoutesCoverLinesOf(c, fit2, cLoo)) console.log(l);
    console.log(`- 読んだ行 ${table.length}（${rowsPath ? "写し" : "DB"}）・数えにかかった時間 ${ms}ms（参考の1つ抜き ${msLoo}ms）${a3NoteOf(a3)}`);
  }
  const day = new Date(nowMs + 9 * 3_600_000).toISOString().slice(0, 10);
  const builtAt = new Date(nowMs).toISOString();
  const src = { rows: rowsPath ? "file" : "db", writer: "takeuchi", table: table.length, thinN: MAP_TREE_THIN_N, thinConvs, ...(a3TotalOf(a3) ? { a3 } : {}) };
  const row = mapTreeRoutesCoverQualityRow(c, day, builtAt, { src, fit2, loo: mapTreeRoutesCoverLooRefOf(cLoo) });
  const ao = mapTreeRoutesApplyOutQualityRow(c, day, builtAt, { src, cut: c.cut, looCells: (cLoo.fit ?? []).map((f) => ({ share: f.share, outMinN: f.outMinN, n: f.n, applyOut: f.applyOut, applyFit: f.applyFit, applyOutAt: f.applyOutAt })) });
  const out = arg("json");
  if (out) { mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, JSON.stringify(row.detail)); console.log(`書いた: ${out}`); }
  if (has("write")) {
    if (!sb) throw new Error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY が要る（--env-file=.env.local）");
    if (!nightWriteOk(nowMs)) { console.log("書かない: JST 22〜8時の外（昼の書き込みをしない決まり）"); return; }
    const { error } = await sb.from("quality_daily").upsert([row, ao], { onConflict: "day,metric,scope" });
    if (error) throw new Error(`quality_daily ${MAP_TREE_ROUTES_METRIC}・${ao.metric}: ${error.message}`);
    console.log(`書いた: quality_daily ${day} ${MAP_TREE_ROUTES_METRIC}（k=3 の1手先 ${row.value ?? "—"}%・道のある番 ${row.n}・${JSON.stringify(row.detail).length}字）`);
    console.log(`書いた: quality_daily ${day} ${ao.metric}（申込へ直に外した ${ao.value ?? "—"}%・申込へ直に行った番 ${ao.n}・${JSON.stringify(ao.detail).length}字）`);
  }
}

if (process.argv[1] && /map-tree-routes-cover\.ts$/.test(process.argv[1].replace(/\\/g, "/"))) {
  main().catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); });
}
