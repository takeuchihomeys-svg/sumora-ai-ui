// scripts/map-tree-build.ts — 地図の木（#2004・scripts/lib/map-tree.ts）を竹内さん本人の番の表から組む（夜の鎖・LLM 0・本文なし・会話 id は書かない）
//
// 2026-12-28 作業員W1（台帳 #2004・統括役 12/28 12時台「①〜③（LLM 0・昼は要る列だけを 200行ずつ）で進めてください」
//   「それまでは、晩の json と quality_daily の route:map_tree の1行で進めてください。書き手は1か所にして、OK の後に表へ差し替えられる形にしてください」）:
//   読む: 竹内さんの番の表 conductor_turn_vectors の要る列だけ（writer＝takeuchi の行・本文・situation・埋め込みは読まない・会話は頭8字にして持つ）。
//         DB は JST 22〜8時だけ読む（昼は --rows=<jsonl> の写しで確かめる＝昼の全件読みをしない決まり）。
//         一手（reply:<意図>／aix:<種類>）は全部の記録（<exam-cache>/full-record/turns.jsonl）の番に W2 の tableTurnLinksOf（送信の時刻 ±2分）で結んで読み、
//         本人と確かめた一手だけ4段目に入れる（labelNoiseOf・KB 584dd29b）。申込30日は表の outcome.win.apply30（全部の記録の番の結果を W2 の fill-turn-backdata が写した物）。
//   書く（書き手は writeMapTree の1か所）:
//     --write      … <exam-cache>/map-tree/tree.json（と日付の写し tree-YYYYMMDD.json）と quality_daily の1日1行（metric route:map_tree・scope all・
//                    value＝厚い節の割合・n＝木に入った番・detail＝数と厚い節）。JST 22〜8時の外は何も書かない（昼の書き込みをしない決まり）。
//                    2026-12-28 #2004 ⑦（竹内さん 12/28 13時台「作ってよい」・DDL は app/api/migrate-schema/route.ts・当てるのは統括役）: 表 map_tree_nodes が
//                    ある時だけ、表にも1節1行（本線の全部の節＋同じ晩の追客の枝 <exam-cache>/map-tree/followup.json〔W2 #2002 (a)〕の節）。表が無い時は上の2つだけ。
//     --out=<path> … 木の json だけをその場所へ（昼の確かめ用・DB には書かない）
//     --hit        … 2026-12-28 #2012 ②: 枝ごとの判断の当たり（本番の見張り line_watch_turns の竹内さん本人の番を木と同じ行に結んで数える・scripts/lib/map-tree-hit.ts）を
//                    出すだけ（DB には書かない）。昼（JST 9〜22時）は見張りを 200行ずつ・2秒あけて読む。--write の夜は --hit が無くても数えて
//                    quality_daily route:map_tree_branch_hit に1日1行（書き手は writeMapTree の1か所）
//     --snapshot   … 2026-12-28 #2004 ④: 試験の写し app/lib/map-tree-snapshot.ts（問題集 scripts/brain-exam/problems.json の会話を除いて組んだ木・
//                    読む側が使う物だけ・DB には書かない＝昼も --rows の写しで作れる・station-expect-build --snapshot と同じ考え）
// #1963 A3（2026-12-28 作業員W2・統括役 12/28 18時台「本線（お客様の発言への一手）の率には混ぜず、turn=followup／after_other の別の欄で並べてください。
//   鍵が無い行の数は1字も変わらないこと（試験で止める）」・19時台「この頭から W1 の4本…を分けてください」）:
//   表の行は番の型（actual.turn・正本 scripts/lib/turn-row-kind）も読み、木・1行・表 map_tree_nodes・逆算の道の物差しには本線の行だけを渡す（mapTreeTableSplitOf）。
//   追客・ほかの後の行（A3）は数だけ出力と木の json の src に付ける（A3 の行が無い晩は今と1字も同じ）。木の列 MAP_TREE_TABLE_COLS は変えない（読む列は MAP_TREE_READ_COLS）
// 実行: npx tsx --env-file=.env.local scripts/map-tree-build.ts [--rows=<jsonl>] [--dir=<full-record>] [--write] [--out=<path>] [--snapshot] [--problems=<problems.json>] [--thin-convs=3] [--quiet]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { examCacheRoot } from "./lib/llm-cassette";
import { fetchAllRows } from "./lib/fetch-all-rows";
import { tableTurnLinksOf } from "./lib/turn-backdata";
import { turnKeyMs } from "./lib/rag-vector-compare";
import { labelNoiseOf, type OutcomeTurn } from "./lib/turn-outcomes";
import {
  buildMapTree, mapTreeByConvInOf, mapTreeFollowupOf, mapTreeLinesOf, mapTreeNodeRecordsOf, mapTreeQualityRow, mapTreeSnapshotFileOf, mapTreeSnapshotOf, writeMapTreeNodes,
  type MapTreeBuild, type MapTreeNodesClient, type MapTreeRow,
} from "./lib/map-tree";
import { examConvsOf } from "./lib/station-expect-table";
import { MAP_TREE_ACT_NOISE, MAP_TREE_METRIC, MAP_TREE_THIN_CONVS, MAP_TREE_THIN_N, mapTreeDayOf } from "../app/lib/map-tree-key";
import { MAIN_ROUTE, ROUTE_NODES } from "../app/lib/apply-route-map";
import { stationExpectMapFpOf } from "../app/lib/station-expect";
import { nightWriteOk } from "./station-expect-build";
import { MAP_TREE_HIT_WATCH_COLS, mapTreeHitLinesOf, mapTreeHitOf, mapTreeHitQualityRow, mapTreeHitTurnsOf, type MapTreeHit } from "./lib/map-tree-hit";
import type { WatchTurn } from "./lib/reply-match-daily";
import { isNoLineTestConversation, isTestConversation } from "../app/lib/test-conversations";
import { TURN_ROW_SELECT, a3CountsOf, a3NoteOf, a3TotalOf, splitTurnRows, withoutTurn, type A3Counts } from "./lib/turn-row-kind";
import { mapTreeKnownOf } from "./lib/map-time-cut";

/** 表の要る列（本文・situation・situation_v2・埋め込みは読まない） */
export const MAP_TREE_TABLE_COLS = [
  "conversation_id", "turn_at", "map_version", "route_node", "scene", "customer_kind", "next_customer_kind", "act_kind", "aix_type",
  "outcome_stage", "outcome", "direction", "later:direction_detail->later",
  // 2026-12-31 #2098（KB b1092e9e）: お客様の次の通の時刻（一手の後の返事・止まりの札が分かった時刻＝時刻をそろえた数え scripts/lib/map-time-cut.ts）
  "next_at",
] as const;
/** 表の1行（DB から読んだ行・昼の写しの行は会話が conv＝頭8字） */
export type MapTreeTableRow = {
  conversation_id?: string | null; conv?: string | null; writer?: string | null;
  turn_at: string | null; map_version?: string | null; route_node: string | null; scene: string | null;
  customer_kind: string | null; next_customer_kind: string | null; act_kind: string | null; aix_type: string | null;
  outcome_stage: string | null;
  /** 2026-12-31 #2098: days（節目までの日数）と viewing_held も読む（札が分かった時刻） */
  outcome: { at?: string | null; win?: { apply30?: boolean | null } | null; viewing_held?: boolean | null; days?: { viewing?: number | null; applied?: number | null; won?: number | null; lost?: number | null } | null } | null;
  /** 実際に変わった駅（n）と番からの日数（d・0.1日に丸め＝札が分かった時刻） */
  direction: string | null; later: Array<{ n?: string | null; d?: number | null } | null> | null;
  /** 2026-12-31 #2098: お客様の次の通の時刻（昼の写しには無い事がある＝返事の札は48時間で分かった事にする） */
  next_at?: string | null;
};
type FullTurn = OutcomeTurn & { scope?: string | null };
/**
 * DB から読む列（#1963 A3）: 木の列に番の型（actual.turn）を足す。木の列 MAP_TREE_TABLE_COLS は変えない
 *   （返信＋AIX の当たりの BOTH_HIT_TABLE_COLS は木の列の後ろに型の列を自分で足す＝木の列に足すと2回になる）
 */
export const MAP_TREE_READ_COLS = [...MAP_TREE_TABLE_COLS, TURN_ROW_SELECT] as const;
/** 読んだ行（番の型つき）→ 木に入れる本線の行（鍵の欄を外す・並びは元のまま）と A3 の数（純関数・木と逆算の道の物差しが呼ぶ） */
export function mapTreeTableSplitOf(read: ReadonlyArray<MapTreeTableRow & { turn?: unknown }>): { table: MapTreeTableRow[]; a3: A3Counts } {
  const split = splitTurnRows(read, (r) => r.turn);
  return { table: split.main.map((r) => withoutTurn(r)), a3: a3CountsOf(split) };
}

/** 表の行 → 木の行（純関数）。一手は結んだ全部の記録の番から・本人と確かめた一手だけ actOwn。結びの数も返す */
export function mapTreeRowsOf(rows: readonly MapTreeTableRow[], turns: readonly FullTurn[]): { rows: MapTreeRow[]; link: { rows: number; linked: number; send: number; fallback: number; unmatched: Record<string, number> } } {
  const own = rows.filter((r) => !r.writer || r.writer === "takeuchi");
  const conv8 = own.map((r) => String(r.conversation_id ?? r.conv ?? "").slice(0, 8));
  const links = tableTurnLinksOf(own.map((r, i) => ({ conversation_id: conv8[i], turn_at: r.turn_at, outcome: r.outcome })), turns);
  const rowTurn = new Map<number, FullTurn>();
  for (const t of turns) {
    const ms = Date.parse(t.at);
    if (!Number.isFinite(ms)) continue;
    const ri = links.byTurn.get(turnKeyMs(t.conv, ms));
    if (ri !== undefined) rowTurn.set(ri, t);
  }
  const out: MapTreeRow[] = own.map((r, ri): MapTreeRow => {
    const t = rowTurn.get(ri) ?? null;
    const act = t?.act ? String(t.act) : null;
    const noise: string[] = t ? labelNoiseOf(t) : [];
    const ap = r.outcome?.win?.apply30;
    const lat = (Array.isArray(r.later) ? r.later : []).filter((x): x is { n: string; d?: number | null } => !!x && typeof x.n === "string" && x.n !== "");
    const later = lat.map((x) => x.n);
    const atMs = Date.parse(String(r.turn_at ?? ""));
    const ap30 = typeof ap === "boolean" ? ap : null;
    const nextAt = Date.parse(String(r.next_at ?? ""));
    return {
      conv: conv8[ri], atMs,
      station: r.route_node ?? null, scene: r.scene ?? null, ck: r.customer_kind ?? null, nck: r.next_customer_kind ?? null,
      act, actOwn: !!act && !noise.some((x) => MAP_TREE_ACT_NOISE.includes(x)),
      actKind: r.act_kind ?? null, aixType: r.aix_type ?? null, later,
      stage: r.outcome_stage ?? null, ap30,
      direction: r.direction ?? null, linked: !!t, origin: "takeuchi",
      // 2026-12-31 #2098（KB b1092e9e）: 札が分かった時刻（時刻をそろえた数えが切りの時刻までに分かった札だけを使う・scripts/lib/map-time-cut.ts）
      known: mapTreeKnownOf({
        atMs, laterD: lat.map((x) => (typeof x.d === "number" ? x.d : null)), stage: r.outcome_stage ?? null, ap30, nck: r.next_customer_kind ?? null,
        nextAtMs: Number.isFinite(nextAt) ? nextAt : null, outcome: r.outcome,
      }),
    };
  });
  return { rows: out, link: { rows: own.length, linked: rowTurn.size, send: links.linked.send, fallback: links.linked.fallback, unmatched: { ...links.unmatched } } };
}

/** 地図の版（表の行で一番多い map_version・無ければ全部の記録の版） */
export function mapVersionOf(rows: readonly MapTreeTableRow[], fallback: string | null): string | null {
  const m = new Map<string, number>();
  for (const r of rows) if (r.map_version) m.set(r.map_version, (m.get(r.map_version) ?? 0) + 1);
  let best: string | null = null, bv = 0;
  for (const k of [...m.keys()].sort()) { const v = m.get(k) ?? 0; if (v > bv) { bv = v; best = k; } }
  return best ?? fallback;
}

/** 木の json（作った時刻・読んだ物・木）。本文も会話 id も入らない */
export function mapTreeJsonOf(b: MapTreeBuild, builtAt: string, src: Record<string, unknown>): string {
  return JSON.stringify({ built_at: builtAt, src, ...b });
}

/**
 * 書き手（1か所）: 木の json（既定の置き場と日付の写し）と quality_daily の1日1行と、表 map_tree_nodes（表がある時だけ・#2004 ⑦）。
 * 表には本線の全部の節と、同じ晩の追客の枝（W2 の followup.json・同じ版・同じ地図の指紋の時だけ）の節を同じ組（day・built_at）で入れる。表に書けない時は投げる
 */
async function writeMapTree(sb: SupabaseClient, b: MapTreeBuild, builtAt: string, nowMs: number, json: string, hit: MapTreeHit | null = null): Promise<string[]> {
  // 表の1組の日＝作った時刻の JST の日（読み手 map-tree-server が同じ mapTreeDayOf で引く・builtAt は nowMs の時刻）
  const day = mapTreeDayOf(builtAt) ?? new Date(nowMs + 9 * 3_600_000).toISOString().slice(0, 10);
  const dir = join(examCacheRoot(), "map-tree");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "tree.json"), json);
  writeFileSync(join(dir, `tree-${day.replace(/-/g, "")}.json`), json);
  // #2004 ⑦: 表 map_tree_nodes（表がある時だけ）。追客の枝は W2 の晩の段が先に書いた json を読む（無い・古い晩は本線だけ）
  // 2026-12-28 #2003（竹内さんの OK 問い 5a11a98c・KB 008d55cd）: 表を quality_daily より先に書く＝列 by_conv に今晩の組を書けた時だけ、quality_daily の detail の節から
  //   会話で数えた申込を外して印 byConvIn を置く（正本は列の1つ・読む側 map-tree-server が同じ組の列から付ける）。表が無い・列が無い（DDL の前）・表に書けない晩は
  //   今まで通り detail の節に入れる。表に書けない時は quality_daily を書いてから投げる（ブレインが読む1行を表の失敗で止めない＝今までと同じ結果）
  const fp = join(dir, "followup.json");
  const fu = mapTreeFollowupOf(existsSync(fp) ? readFileSync(fp, "utf8") : null, { nowMs, mapFp: b.mapFp });
  const recs = mapTreeNodeRecordsOf(b, { day, builtAt, followup: "nodes" in fu ? fu : null });
  let w: { wrote: number; skipped?: string; noCols?: string[] } | null = null;
  let tableErr: unknown = null;
  try { w = await writeMapTreeNodes(sb as unknown as MapTreeNodesClient, recs.rows, builtAt); } catch (e) { tableErr = e; }
  const byConvIn = mapTreeByConvInOf(w);
  const row = mapTreeQualityRow(b, day, builtAt, { byConvIn });
  const { error } = await sb.from("quality_daily").upsert(row, { onConflict: "day,metric,scope" });
  if (error) throw new Error(`quality_daily: ${error.message}`);
  const out = [`書いた: ${join(dir, "tree.json")}（${json.length}字）`, `書いた: quality_daily ${day} ${MAP_TREE_METRIC}（厚い節 ${row.value}%・木に入った番 ${row.n}・${JSON.stringify(row.detail).length}字・会話で数えた申込は${byConvIn ? "表の列 by_conv" : " detail の節"}）`];
  if (tableErr || !w) throw tableErr instanceof Error ? tableErr : new Error(String(tableErr));
  out.push(w.skipped
    ? `表 map_tree_nodes: 書かない（${w.skipped}・晩の json と quality_daily の1行だけ）`
    : `書いた: map_tree_nodes ${day}（本線 ${recs.rows.length - recs.followup}節・追客の枝 ${recs.followup}節${"why" in fu ? `（${fu.why}）` : ""}${recs.dropped ? `・捨てた節 ${recs.dropped}` : ""}${w.noCols?.length ? `・まだ無い列は書かない ${w.noCols.join(",")}` : ""}）`);
  // #2012 ②: 枝ごとの判断の当たり（見張りを読めた晩だけ・木と同じ日と作った時刻）
  if (hit) {
    const hr = mapTreeHitQualityRow(hit, day, builtAt);
    const { error: he } = await sb.from("quality_daily").upsert(hr, { onConflict: "day,metric,scope" });
    if (he) throw new Error(`quality_daily ${hr.metric}: ${he.message}`);
    out.push(`書いた: quality_daily ${day} ${hr.metric}（当たり ${hr.value ?? "—"}%・数えた番 ${hr.n}・厚い節 ${Object.keys(hit.cells).length}・${JSON.stringify(hr.detail).length}字）`);
  }
  return out;
}

/** 見張りの竹内さん本人の番（判定のある行・全部・audit-reply-match-daily と同じ列と線）。昼（JST 9〜22時）は 200行ずつ・2秒あけて読む（全件読みをしない決まり） */
async function readWatchTurns(sb: SupabaseClient, o: { day: boolean }): Promise<WatchTurn[]> {
  const sel: string = MAP_TREE_HIT_WATCH_COLS.join(", ");
  const page = (a: number, z: number) => sb.from("line_watch_turns").select(sel).not("verdict", "is", null).eq("verdict_detail->>staff_writer", "takeuchi").order("id").range(a, z).overrideTypes<WatchTurn[], { merge: false }>();
  if (!o.day) return fetchAllRows<WatchTurn>(page, { label: "line_watch_turns" });
  const out: WatchTurn[] = [];
  for (let a = 0; ; a += 200) {
    const { data, error } = await page(a, a + 199);
    if (error) throw new Error(`line_watch_turns: ${error.message}`);
    out.push(...(data ?? []));
    if (!data || data.length < 200) break;
    await new Promise((r) => setTimeout(r, 2000));
  }
  return out;
}

const readJsonl = <T>(p: string): T[] => readFileSync(p, "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l) as T);

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
  const has = (k: string) => argv.includes(`--${k}`);
  const nowMs = Date.now();
  const dir = arg("dir", join(examCacheRoot(), "full-record"));
  const turns = readJsonl<FullTurn>(join(dir, "turns.jsonl"));
  const summary = JSON.parse(readFileSync(join(dir, "summary.json"), "utf8")) as { at?: string; mapVersion?: string };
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
  // #1963 A3: 木は本線の行だけで組む（A3 の行が入っても木・1行・表は今と1字も同じ・A3 の数は出力と json の src に付けるだけ）
  const { table, a3 } = mapTreeTableSplitOf(read);
  const thinConvs = Number(arg("thin-convs", String(MAP_TREE_THIN_CONVS)));
  const { rows, link } = mapTreeRowsOf(table, turns);
  const opts = {
    thinN: MAP_TREE_THIN_N, thinConvs: Number.isFinite(thinConvs) && thinConvs >= 1 ? thinConvs : MAP_TREE_THIN_CONVS,
    mapVersion: mapVersionOf(table, summary.mapVersion ?? null), mapFp: stationExpectMapFpOf(ROUTE_NODES, MAIN_ROUTE),
  };
  const b = buildMapTree(rows, opts);
  if (has("snapshot")) {
    // 試験の写し: 問題集の会話（頭8字）を除いてから組む（問題の会話の後の数が混ざらない）
    const ex = examConvsOf(readFileSync(arg("problems", join(process.cwd(), "scripts", "brain-exam", "problems.json")), "utf8"));
    const kept = rows.filter((r) => !ex.has(r.conv));
    const excluded = new Set(rows.filter((r) => ex.has(r.conv)).map((r) => r.conv)).size;
    const file = mapTreeSnapshotFileOf(mapTreeSnapshotOf(buildMapTree(kept, opts), new Date(nowMs).toISOString(), excluded));
    writeFileSync(join(process.cwd(), "app", "lib", "map-tree-snapshot.ts"), file);
    console.log(`書いた: app/lib/map-tree-snapshot.ts（${file.length}字・除いた会話 ${excluded}・残した行 ${kept.length}/${rows.length}）`);
  }
  // 2026-12-28 #2012 ②: 枝ごとの判断の当たり（夜の --write は毎晩・昼は --hit の時だけ数えて出す）。見張りを読めない晩は木だけ書く（訳を1行）
  let hit: MapTreeHit | null = null;
  if (sb && (has("hit") || (has("write") && nightWriteOk(nowMs)))) {
    try {
      const watch = await readWatchTurns(sb, { day: !nightWriteOk(nowMs) });
      hit = mapTreeHitOf(b, mapTreeHitTurnsOf(rows, watch, { nowMs, isTest: (c) => isTestConversation(c) || isNoLineTestConversation(c) }));
    } catch (e) { console.log(`枝ごとの当たり: 見張りを読めない（${e instanceof Error ? e.message : String(e)}）・数えない`); }
  }
  const builtAt = new Date(nowMs).toISOString();
  const src = { rows: rowsPath ? "file" : "db", writer: "takeuchi", record_at: summary.at ?? null, turns: turns.length, link, ...(a3TotalOf(a3) ? { a3 } : {}) };
  if (!has("quiet")) {
    for (const l of mapTreeLinesOf(b)) console.log(l);
    const u = link.unmatched;
    if (hit) for (const l of mapTreeHitLinesOf(hit, b.names)) console.log(l);
    console.log(`- 記録の番に結んだ行 ${link.linked}/${link.rows}（送信の時刻 ${link.send}・送信の時刻なし ${link.fallback}）・結べない ${link.rows - link.linked}（${Object.entries(u).map(([k, v]) => `${k} ${v}`).join("・")}）`);
    if (a3TotalOf(a3)) console.log(`- 木に入れない行${a3NoteOf(a3)}`);
  }
  const json = mapTreeJsonOf(b, builtAt, src);
  const out = arg("out");
  if (out) { mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, json); console.log(`書いた: ${out}（${json.length}字）`); }
  if (has("write")) {
    if (!sb) throw new Error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY が要る（--env-file=.env.local）");
    if (!nightWriteOk(nowMs)) console.log("書かない: JST 22〜8時の外（昼の書き込みをしない決まり）");
    else for (const l of await writeMapTree(sb, b, builtAt, nowMs, json, hit)) console.log(l);
  }
}

if (process.argv[1] && /map-tree-build\.ts$/.test(process.argv[1].replace(/\\/g, "/"))) {
  main().then(() => { process.exitCode = 0; }).catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exitCode = 1; }); // process.exit は使わない（Windows の 0xC0000409 の落ち・13330ed0b と同じ・晩の鎖で書いた後に落ちた 5回）
}
