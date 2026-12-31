// scripts/map-followup-build.ts — 地図の木の追客の枝（#2002 (a)・scripts/lib/map-followup.ts）を全部の記録の番から組む（夜の鎖・LLM 0・DB は書くだけ・本文なし・会話 id は書かない）
//
// 2026-12-28 作業員W2（台帳 #2002 (a)・統括役 12/28 13時台「形は案のとおり（…晩の json と quality_daily route:map_followup の1行）」「数え台本は scripts/ に純関数＋試験」・
//   W1 と1通で合わせた形「あなたの晩の段が先に <exam-cache>/map-tree/followup.json を書き、私の書き手がそれを読む形」「鎖の順番は、あなたの段を私の map-tree-build の前に」）:
//   読む: 全部の記録の表（<exam-cache>/full-record の turns.jsonl・convs.jsonl の節目・summary.json の作った時刻と地図の版）と、あれば本線の木（<exam-cache>/map-tree/tree.json・
//         駅の根が本線に無い節を数えるだけ）。DB は読まない（昼も夜も同じ物を数える）。
//   書く:
//     --write      … <exam-cache>/map-tree/followup.json（と日付の写し followup-YYYYMMDD.json）と quality_daily の1日1行（metric route:map_followup・scope all・
//                    value＝厚い節の割合・n＝枝に入った番・detail＝数と厚い節）。JST 22〜8時の外は何も書かない（昼の書き込みをしない決まり＝nightWriteOk）。
//                    全部の記録の表が同じ晩の物でない時（作って MAP_TREE_FOLLOWUP_MAX_AGE_HOURS を超えた）も書かない（古い記録に今の時刻を付けて W1 の「同じ晩」の門を通さない）。
//                    表 map_tree_nodes へは書かない（書き手は W1 の map-tree-build の1か所・同じ晩にこの json を読む）。
//     --out=<path> … 枝の json だけをその場所へ（昼の確かめ用・DB にも置き場にも書かない）
// 実行: npx tsx --env-file=.env.local scripts/map-followup-build.ts [--dir=<full-record>] [--write] [--out=<path>] [--quiet]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { examCacheRoot } from "./lib/llm-cassette";
import { MAIN_ROUTE, ROUTE_NODES } from "../app/lib/apply-route-map";
import { mapTreeFreshOf } from "../app/lib/map-tree-key";
import { stationExpectMapFpOf } from "../app/lib/station-expect";
import { MAP_TREE_FOLLOWUP_MAX_AGE_HOURS } from "./lib/map-tree";
import {
  buildFollowupBranch, followupJsonOf, followupLinesOf, followupMilestonesOf, followupOrphansOf, followupQualityRow, followupRootsOf,
  FOLLOWUP_JSON, FOLLOWUP_METRIC, type FollowupBuild, type FollowupTurn,
} from "./lib/map-followup";
import type { Milestones } from "./lib/turn-outcomes";
import { nightWriteOk } from "./station-expect-build";

/** 書く前の門（純関数）: 夜だけ・全部の記録の表が同じ晩の物（作って MAP_TREE_FOLLOWUP_MAX_AGE_HOURS の内）の時だけ。書かない時は訳 */
export function followupWriteGateOf(nowMs: number, recordAt: string | null | undefined): { ok: true } | { ok: false; why: string } {
  if (!nightWriteOk(nowMs)) return { ok: false, why: "JST 22〜8時の外（昼の書き込みをしない決まり）" };
  const f = mapTreeFreshOf(recordAt ?? null, nowMs, MAP_TREE_FOLLOWUP_MAX_AGE_HOURS);
  return f.fresh ? { ok: true } : { ok: false, why: `全部の記録の表が同じ晩の物でない（${f.hours === null ? "作った時刻が読めない" : `${f.hours}時間前`}・線 ${MAP_TREE_FOLLOWUP_MAX_AGE_HOURS}時間）` };
}

/** 書き手（1か所）: 晩の json（置き場と日付の写し）と quality_daily の1日1行。表 map_tree_nodes へは W1 の map-tree-build がこの json から入れる */
async function writeFollowup(sb: SupabaseClient, b: FollowupBuild, builtAt: string, nowMs: number, json: string): Promise<string[]> {
  const day = new Date(nowMs + 9 * 3_600_000).toISOString().slice(0, 10);
  const dir = join(examCacheRoot(), "map-tree");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, FOLLOWUP_JSON), json);
  writeFileSync(join(dir, `followup-${day.replace(/-/g, "")}.json`), json);
  const row = followupQualityRow(b, day, builtAt);
  const { error } = await sb.from("quality_daily").upsert(row, { onConflict: "day,metric,scope" });
  if (error) throw new Error(`quality_daily: ${error.message}`);
  return [`書いた: ${join(dir, FOLLOWUP_JSON)}（${json.length}字）`, `書いた: quality_daily ${day} ${FOLLOWUP_METRIC}（厚い節 ${row.value}%・枝に入った番 ${row.n}・${JSON.stringify(row.detail).length}字）`];
}

const readJsonl = <T>(p: string): T[] => readFileSync(p, "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l) as T);

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
  const has = (k: string) => argv.includes(`--${k}`);
  const nowMs = Date.now();
  const dir = arg("dir", join(examCacheRoot(), "full-record"));
  const turns = readJsonl<FollowupTurn>(join(dir, "turns.jsonl"));
  const convs = readJsonl<{ conv?: unknown; milestones?: Milestones | null }>(join(dir, "convs.jsonl"));
  const summary = JSON.parse(readFileSync(join(dir, "summary.json"), "utf8")) as { at?: string; mapVersion?: string };
  const b = buildFollowupBranch(turns, {
    milestones: followupMilestonesOf(convs), snapshotMs: Date.parse(String(summary.at ?? "")), mapVersion: summary.mapVersion ?? null, mapFp: stationExpectMapFpOf(ROUTE_NODES, MAIN_ROUTE),
  });
  const treePath = join(examCacheRoot(), "map-tree", "tree.json");
  const roots = followupRootsOf(existsSync(treePath) ? readFileSync(treePath, "utf8") : null);
  if (!has("quiet")) for (const l of followupLinesOf(b, { orphans: followupOrphansOf(b.nodes, roots) })) console.log(l);
  const builtAt = new Date(nowMs).toISOString();
  const json = followupJsonOf(b, builtAt, { record_at: summary.at ?? null, turns: turns.length, convs: convs.length });
  const out = arg("out");
  if (out) { mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, json); console.log(`書いた: ${out}（${json.length}字）`); }
  if (has("write")) {
    const gate = followupWriteGateOf(nowMs, summary.at);
    if (!gate.ok) { console.log(`書かない: ${gate.why}`); return; }
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
    if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY が要る（--env-file=.env.local）");
    const sb = createClient(url, key, { auth: { persistSession: false } });
    for (const l of await writeFollowup(sb, b, builtAt, nowMs, json)) console.log(l);
  }
}

if (process.argv[1] && /map-followup-build\.ts$/.test(process.argv[1].replace(/\\/g, "/"))) {
  main().then(() => { process.exitCode = 0; }).catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exitCode = 1; }); // process.exit は使わない（Windows の 0xC0000409 の落ち・13330ed0b と同じ・晩の鎖で書いた後に落ちた 5回）
}
