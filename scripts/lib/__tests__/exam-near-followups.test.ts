// 近い番の後ろの読みを台本が先に控える（scripts/lib/exam-near-followups.ts）のテスト（DB も LLM も使わない）
// 実行: npx tsx --env-file=.env.local scripts/lib/__tests__/exam-near-followups.test.ts（全 PASS で exit 0・app/lib の読み込みに URL が要る・DB は読まない）
// 確かめる事（2026-11-07 統括役）: 台本が RPC の答えから作った後ろの読みの控えだけで、試験の道（nearKeepShareFor・turnMetaQuery）が on 1回で全部当たる
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { followupUrls } from "../exam-near-followups";
import { installDbSnapshot, keyedKey, reduceKeyedBody } from "../exam-frozen-input";
import { nearFromFocusRows, nearKeepShareFor } from "../../../app/lib/conductor-focus-server";
import { turnMetaQuery, nearOpinionRows, nearMapColsQuery } from "../../../app/lib/conductor-near-opinion-server";

let fail = 0, pass = 0;
function ok(name: string, cond: boolean, detail = "") { if (cond) pass++; else { fail++; console.error(`✗ ${name}${detail ? `\n   ${detail}` : ""}`); } }

const BASE = "https://x.supabase.co";
// RPC（match_conductor_focus）の答え（台本が絞った後の形）: 束の中 6件
const rpc = Array.from({ length: 6 }, (_, i) => ({ source_key: `msg:m${i + 1}`, scene: "S1", focus: i < 4 ? "promise_keep" : "answer", distance: 0.05 + i * 0.02, turn_at: "2026-11-01T00:00:00Z", actual: { aix: i % 2 ? "property_check_result" : null, route: i % 2 ? "aix" : "reply", shape: "R", picker: null } }));

(async () => {
  const now = Date.parse("2026-11-07T03:00:00Z");
  const fus = await followupUrls(BASE, "match_conductor_focus", rpc, now);
  // 2026-12-28 作業員W2（#1890）: 番のベクトルの表は2つ（状況の文の頭5件・地図の鍵の列＝線 0.3 の行全部）。線 0.2 の頭5件が同じ URL の時は重ねない
  // 2026-12-30 作業員W1（#2003 L2 の3段目）: 地図の鍵の列は2つの形（今の形・次の駅の札 later を足した形＝BRAIN_ROUTE_FIT が on の番の試験の道）をいつも控える
  const colsOf = (later: boolean) => fus.filter((f) => decodeURIComponent(f.url).includes("route_node,route_substate") && decodeURIComponent(f.url).includes("later:direction_detail->later") === later);
  ok("後ろの読みを4つ作る（keep の表・番のベクトルの表の状況の文・地図の鍵の列の2つの形）", fus.length === 4 && fus.some((f) => f.name === "takeuchi_compose_examples") && fus.filter((f) => f.name === "conductor_turn_vectors").length === 3
    && colsOf(false).length === 1 && colsOf(true).length === 1 && new Set(fus.map((f) => f.url)).size === fus.length, JSON.stringify(fus));
  ok("地図の鍵の列の今の形は試験の道の off の URL と同じ・later の形は on の URL と同じ（同じ関数で作る）",
    decodeURIComponent(colsOf(false)[0]?.url ?? "").endsWith("select=source_key,route_node,route_substate,situation&source_key=in.(msg:m1,msg:m2,msg:m3,msg:m4,msg:m5,msg:m6)")
    && decodeURIComponent(colsOf(true)[0]?.url ?? "").endsWith("select=source_key,route_node,route_substate,situation,turn_at,later:direction_detail->later&source_key=in.(msg:m1,msg:m2,msg:m3,msg:m4,msg:m5,msg:m6)"), JSON.stringify(fus.map((f) => decodeURIComponent(f.url))));
  {
    // 線 0.2 の外（0.25）の行が頭5件に入る答え: 文の側の頭5件（線 0.2 の内だけ）は別の URL ＝足す
    const far = [{ ...rpc[0], source_key: "msg:far", distance: 0.25 }, ...rpc.slice(0, 4)].sort((a, b) => a.distance - b.distance);
    const f2 = await followupUrls(BASE, "match_conductor_focus", far, now);
    const metas = f2.filter((f) => f.name === "conductor_turn_vectors" && !decodeURIComponent(f.url).includes("route_node"));
    ok("線 0.2 の外の行が混ざる答え: 状況の文の読みは2つ（今の形の頭5件・文の側の頭5件）", metas.length === 2 && metas.some((f) => decodeURIComponent(f.url).includes("msg:far")) && metas.some((f) => !decodeURIComponent(f.url).includes("msg:far")), JSON.stringify(f2));
  }
  {
    // 控えの欄の絞り: 駅・細かい状態は決まった id だけ・読みに無い欄は足さない（今の控えは1字も変わらない）
    const old = reduceKeyedBody("conductor_turn_vectors", JSON.stringify([{ source_key: "msg:a", situation: "x" }]), {});
    const withCols = JSON.parse(reduceKeyedBody("conductor_turn_vectors", JSON.stringify([{ source_key: "msg:a", route_node: "pickup", route_substate: "new:初期費用の確認", situation: "x" }, { source_key: "msg:b", route_node: "Pickup-1", route_substate: "pickup_waiting", situation: "y" }]), {})) as Array<Record<string, unknown>>;
    ok("控え: 列の無い読みは今と同じ形（route の欄を足さない）", old === JSON.stringify([{ source_key: "msg:a", turn_at: null, situation: null }]), old);
    ok("控え: 駅・細かい状態は決まった id だけ残す（形の違う値・new の名前は null・状況の文は一番近い番の要約だけ）", withCols[0].route_node === "pickup" && withCols[0].route_substate === null && withCols[1].route_node === null && withCols[1].route_substate === "pickup_waiting" && withCols[0].situation === null && withCols[1].situation === null, JSON.stringify(withCols));
  }
  ok("別の RPC からは作らない・空なら作らない", (await followupUrls(BASE, "match_templates", rpc, now)).length === 0 && (await followupUrls(BASE, "match_conductor_focus", [], now)).length === 0);

  // 台本が書く控え（同じ鍵）
  const dir = mkdtempSync(join(tmpdir(), "near-fu-"));
  const day = "2026-11-07"; mkdirSync(join(dir, day), { recursive: true });
  const keepRows = ["m1", "m2", "m3", "m4", "m5"].map((m, i) => ({ message_id: m, keep: i < 4 }));
  for (const fu of fus) {
    const isMap = decodeURIComponent(fu.url).includes("route_node");
    const body = fu.name === "takeuchi_compose_examples" ? reduceKeyedBody(fu.name, JSON.stringify(keepRows))
      : isMap ? reduceKeyedBody(fu.name, JSON.stringify(rpc.map((r, i) => ({ source_key: r.source_key, route_node: i < 3 ? "pickup" : "proposing", route_substate: i === 0 ? "pickup_waiting" : null, situation: "お客様: x" }))), { "msg:m1": "伏せた要約" })
      : reduceKeyedBody(fu.name, JSON.stringify(rpc.slice(0, 5).map((r) => ({ source_key: r.source_key, situation: "お客様: x" }))), { "msg:m1": "伏せた要約" });
    writeFileSync(join(dir, day, `k-${keyedKey(fu.url, "GET", "", [])}.json`), JSON.stringify({ status: 200, contentType: "application/json", contentRange: null, body, at: "x", table: fu.name }));
  }

  // 試験の道（公開キー・控えだけで動くか）: 中の fetch が呼ばれたら当たっていない
  const orig = globalThis.fetch;
  let inner = 0;
  globalThis.fetch = (async () => { inner++; return new Response("[]", { status: 200, headers: { "content-type": "application/json" } }); }) as typeof fetch;
  try {
    process.env.EXAM_DB_SNAPSHOT_DAY = day;
    installDbSnapshot({ dir, excludeIds: () => ["lane-conv"], keyHint: () => "q999" });
    const sb = createClient(BASE, "anon-key", { auth: { persistSession: false, autoRefreshToken: false } });
    const near = nearFromFocusRows(rpc, "S1");
    const share = await nearKeepShareFor(sb as never, near?.ids ?? []);
    ok("文の統括: keep の読みが控えに当たる（4/5＝0.8・中の fetch を呼ばない）", share === 0.8 && inner === 0, `share=${share} inner=${inner}`);
    const rows0 = nearOpinionRows(rpc, now);
    const { data } = await turnMetaQuery(sb as never, rows0.slice(0, 5).map((h) => h.source_key));
    const meta = (data ?? []) as Array<{ source_key: string; situation: string | null }>;
    ok("入口の意見: 状況の文の読みが控えに当たる（一番近い番だけ要約・中の fetch を呼ばない）", meta.length === 5 && meta[0].situation === "伏せた要約" && meta[1].situation === null && inner === 0, JSON.stringify(meta).slice(0, 200) + ` inner=${inner}`);
    // #1890: 地図の鍵の列の読みも控えに当たる（駅・細かい状態が残る・中の fetch を呼ばない）
    const { data: cols } = await nearMapColsQuery(sb as never, rows0.map((h) => h.source_key));
    const cs = (cols ?? []) as unknown as Array<{ source_key: string; route_node: string | null; route_substate: string | null; situation: string | null }>; // 2026-12-31 統括役（tsc）: select の字が ParserError の型になる＝unknown を挟む
    ok("地図の鍵: 列の読みが控えに当たる（6行・駅と細かい状態が残る・状況の文は一番近い番の要約だけ）", cs.length === 6 && cs[0].route_node === "pickup" && cs[0].route_substate === "pickup_waiting" && cs[3].route_node === "proposing" && cs[0].situation === "伏せた要約" && cs[1].situation === null && inner === 0, JSON.stringify(cs).slice(0, 300) + ` inner=${inner}`);
  } finally { globalThis.fetch = orig; delete process.env.EXAM_DB_SNAPSHOT_DAY; rmSync(dir, { recursive: true, force: true }); }
  console.log(`${pass} pass / ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();
