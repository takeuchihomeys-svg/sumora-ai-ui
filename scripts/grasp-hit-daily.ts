// scripts/grasp-hit-daily.ts — #2081 (a) AIX-META の朝の数え（LLM 0・本文なし・数と駅の id だけ）
//
// v1（2026-12-29 作業員W2・台帳 #2002 の土台・#2081 (a)・統括役 12/29 22時台「判断書 digest.ar の substate が入る率を、駅ごとに朝の数え（#2081 の (a)）に足してください」）:
//   判断書（brain_decision_logs.digest.ar）に細かい状態が入る率を、駅ごと・書き手ごとに数える（数え方は scripts/lib/digest-substate-rate.ts・純関数・試験あり）。
//   欄×駅の当たり（段・意図・買う合図・気持ち・考え方・駅・外れの4つの訳）は次の版で足す（12/29 夜の手元の数えを台本にする・統括役の OK の後）。
// 使い方（npx tsx --env-file=.env.local の後ろ）:
//   scripts/grasp-hit-daily.ts [--days=14] [--write] [--hit]
//     既定は数えて <exam-cache>/grasp-hit/summary.json と <JST の日>.json に書くだけ（DB には書かない）。
//     --write の時だけ quality_daily に grasp:substate（scope all・employee・takeuchi）と grasp:substate:out_of_map（all）を書く（day・metric・scope で上書き）（統括役 12/29 23時台の OK・朝の回は --write 付き）。
//     書く前に scope の CHECK（quality_daily_scope_chk と同じ名簿 scripts/lib/quality-daily-scope.ts）と照らし、合わない時は投げる。
//   夜だけ（JST 22〜9時・朝の鎖で回す）。読むのは窓の判断（id と digest->>ar だけ・14日で約600行）と見張りの番（decision_id と書き手だけ・約700行）。
//   書き手は見張り line_watch_turns の verdict_detail.staff_writer（decision_id でつなぐ・つながらない判断は「見張りの外」）。
// v2（2026-12-29 23時台・作業員W2・#2081 ■3 の決め ①・数え方は digest-substate-rate.ts の v2）:
//   統括役「隣の駅の9番は、本番の段（ROUTE_SUBSTATE_ALSO_AT）を読んで、本番と同じく「合う」側に数えてください。読み方は env {} でなく、係が読む本番のスイッチの組（prod-env）と同じにします。」
//   本番のスイッチの組＝brain_switch_versions の最新の行（係の prod-env と同じ読み exam-prod-env.parseSwitchText）・段の表＝rollout_overrides。
//   判断ごとに本番と同じ stageOn（会話 id・表が env より先）で ROUTE_SUBSTATE_ALSO_AT を読み、行の alsoOn にする。どちらかが読めない時は止める（本番と同じに数えられない）。
//   申込の後（地図の外）は分母から外し、別の行 grasp:substate:out_of_map に書く。
// v3（2026-12-30・作業員W2・#2081 ■3 の決め ②・数え方は digest-substate-rate.ts の v3）:
//   状態の置き場の正本 app/lib/substate-places.ts の自己点検 (a)〜(c)（コードの表だけ・DB を読まない）を毎朝1行出し、grasp:substate の all の detail.places_check に残す。
//   (d) 合わない判断のうち葉の入る所にはある数（leaf_only）は数え方の中（detail.leaf_only・駅ごと）。
// v4（2026-12-30・作業員W2・#2081 ③・統括役 OK）: 葉に無い合うの置き場を 4→0 にした（葉の表の側）。その数 (b) を --write の時に1行の物差し
//   grasp:substate:places_not_in_leaves（all・値は件数）にも書く（台帳 #2093 の門は value だけを読む）。
// v5（2026-12-30・作業員W2・#2108 案3・統括役 OK）: 家が分かれ道の状態の合わない割合を --write の時に1行の物差し grasp:substate:home_branch_miss（all・値は %）に書く。
//   強い分かれ道が先の数は線の数の外だが、朝の1行（line）と行の detail.stronger に必ず出す（統括役「見張りをごまかさないため」）。
// v6（2026-12-31・作業員W2・台帳 #1965 ①・統括役 12/31 03:27「最初は LLM 0 の物差し ① grasp:hit:<欄> の形と、正解…を決める純関数と試験から」）:
//   --hit の時だけ、把握の欄ごとの当たり（数え方は scripts/lib/grasp-hit.ts・純関数・試験あり）を竹内さんの本線の番の全部（conductor_turn_vectors の writer takeuchi・
//   本線の行だけ＝turn-row-kind.splitTurnRows）で数え、朝の数行と <exam-cache>/grasp-hit/hit-<JST の日>.json に出す。quality_daily に grasp:hit:<辞書の鍵>（scope takeuchi）を書くのは
//   --write と --hit の両方の時だけ（今の朝の鎖の --write の動きは1字も変えない・段の札→駅の表と意図・気持ち・考え方の表を統括役が見て OK した後に鎖へ --hit を足す）。
//   読むのは表の札と駅と時刻と結末の列だけ（本文の列は読まない・会話の id は出さない）。
//   v6 の続き（同日・統括役の答え）: cp は駅の正本の語の集まり（route-record.CP_NODES_OF）で照らす・駅ぴったりの数は detail の exact・ar は参考（独立した正解ではない）。
// v7（2026-12-31・作業員W2・台帳 #1965 ①・統括役 12/31 06時台「朝の鎖の --hit は頼みます」）: 朝の鎖（exam-night-jobs の GRASP_HIT_MORNING_STEP）に --hit を足した＝
//   quality_daily に grasp:hit:<欄>（scope takeuchi）も毎朝書く。当たりの数え（表 conductor_turn_vectors の竹内さんの行の全部の読み）が落ちても、今までの grasp:substate の行は書く
//   （道連れにしない・grasp:hit の行は書かない＝推測で 0 にしない）。落ちた朝は書いた後に終わりの番号 1（朝の鎖の落ちに出る）。
// v8（2026-12-31 23時台・作業員W2・台帳 #2175 ③-3 (a)・数え方は digest-substate-rate.ts の v6）: 判断ごとに本番と同じ stageOn で SUBSTATE_MATCH_ADD も読み、行の addOn にする
//   （隣の駅と両方 on の時だけ足す行の置き場を合う側＝本番の substateAtMatch と同じ入れ子）。detail に段の字（match_add_stage）と覆いが増えた分（add_counted）・見張りの葉
//   （off_station_at＝札@駅・書き手ごと）。自己点検は段が off でない時だけ足す行も (b) に数える（葉に無い所を隠さない）。metric の名は変えない。
import { createClient } from "@supabase/supabase-js";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { fetchAllRows } from "./lib/fetch-all-rows";
import { writeHourOk } from "./lib/auto-forecast";
import { qualityDailyRowProblems } from "./lib/quality-daily-scope";
import { parseSwitchText } from "./lib/exam-prod-env";
import { stageOf, stageOn, type RolloutOverride } from "../app/lib/rollout";
import { DIGEST_SUBSTATE_WINDOW_DAYS, SUBSTATE_PLACES_CHECK_IN, substateRateLineOf, substateRateOf, substateRateQualityRows, writerKindOf, type SubRateIn } from "./lib/digest-substate-rate";
import { substatePlacesCheckOf, substatePlacesLineOf, substatePlacesSummaryOf } from "../app/lib/substate-places";
import { splitTurnRows, TURN_ROW_SELECT } from "./lib/turn-row-kind";
import { GRASP_HIT_TV_COLUMNS, GRASP_HIT_VERSION, graspHitLinesOf, graspHitQualityRows, graspHitTallyOf, graspTurnInOfRow, type GraspHitRow, type TurnVectorRowLite } from "./lib/grasp-hit";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const WRITE = process.argv.includes("--write");
const HIT = process.argv.includes("--hit");

async function main() {
  const nowMs = Date.now();
  if (!writeHourOk(nowMs)) { console.log("夜だけ（JST 22〜9時・朝の鎖で回す）"); process.exit(1); }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY が要る（--env-file=.env.local）");
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const days = Math.max(1, Math.min(60, Number(arg("days", String(DIGEST_SUBSTATE_WINDOW_DAYS))) || DIGEST_SUBSTATE_WINDOW_DAYS));
  const day = new Date(nowMs + 9 * 3_600_000).toISOString().slice(0, 10);
  const since = new Date(nowMs - days * 86_400_000).toISOString();
  // 見張りの番は判断より少し前に始まる（お客様の通の時刻）＝1日広く読む
  const watchSince = new Date(nowMs - (days + 1) * 86_400_000).toISOString();

  // 本番のスイッチの組と段の表（隣の駅を本番と同じに読む・v2）
  const { data: sv, error: svErr } = await sb.from("brain_switch_versions").select("hash, switches").order("last_seen_at", { ascending: false }).limit(1);
  const { data: ov, error: ovErr } = await sb.from("rollout_overrides").select("*");
  if (svErr || !sv?.length || ovErr || !ov?.length) throw new Error(`本番のスイッチの組か段の表が読めない（${svErr?.message ?? ovErr?.message ?? "0行"}）＝本番と同じ段で数えられないので止めた`);
  const prodEnv = parseSwitchText(String((sv[0] as { switches?: unknown }).switches ?? ""));
  const overrides = ov as RolloutOverride[];
  const alsoAtStage = overrides.find((o) => o.switch_name === "ROUTE_SUBSTATE_ALSO_AT")?.stage ?? (prodEnv.ROUTE_SUBSTATE_ALSO_AT ? `env:${prodEnv.ROUTE_SUBSTATE_ALSO_AT}` : "off（既定）");
  // v8（#2175 ③-3 (a)）: 足す行の段の字（detail.match_add_stage）と、どこかの会話で on か（自己点検 (b) に足す行も数える）
  const matchAddStage = overrides.find((o) => o.switch_name === "SUBSTATE_MATCH_ADD")?.stage ?? (prodEnv.SUBSTATE_MATCH_ADD ? `env:${prodEnv.SUBSTATE_MATCH_ADD}` : "off（既定）");
  const matchAddAny = stageOf("SUBSTATE_MATCH_ADD", prodEnv, overrides, { kind: "off" }).kind !== "off";

  const decisions = await fetchAllRows<{ id: string; conversation_id: string | null; ar: string | null }>((a, b) =>
    sb.from("brain_decision_logs").select("id, conversation_id, ar:digest->>ar").gte("created_at", since).order("created_at", { ascending: true }).range(a, b), { label: "brain_decision_logs" });
  const watch = await fetchAllRows<{ decision_id: string | null; staff_writer: string | null }>((a, b) =>
    sb.from("line_watch_turns").select("decision_id, staff_writer:verdict_detail->>staff_writer").gte("customer_turn_at", watchSince).not("decision_id", "is", null).order("customer_turn_at", { ascending: true }).range(a, b), { label: "line_watch_turns" });
  // 1つの判断に見張りの番が2つ以上ある時は、書き手の字がある方を取る
  const writerBy = new Map<string, string | null>();
  for (const w of watch) {
    const id = w.decision_id ? String(w.decision_id) : "";
    if (!id) continue;
    if (!writerBy.has(id) || (!writerBy.get(id) && w.staff_writer)) writerBy.set(id, w.staff_writer ?? null);
  }
  const rows: SubRateIn[] = decisions.map((d) => ({
    ar: d.ar, writer: writerKindOf(writerBy.get(String(d.id)) ?? null, writerBy.has(String(d.id))),
    alsoOn: stageOn("ROUTE_SUBSTATE_ALSO_AT", d.conversation_id ?? null, prodEnv, overrides, { kind: "off" }),
    // v8（#2175 ③-3 (a)）: 足す行の段も本番と同じ読み方で（入れ子＝alsoOn と両方 true の時だけ合う側）
    addOn: stageOn("SUBSTATE_MATCH_ADD", d.conversation_id ?? null, prodEnv, overrides, { kind: "off" }),
  }));
  const rate = substateRateOf(rows);
  const line = substateRateLineOf(rate, days);
  console.log(line);
  // v3: 状態の置き場の正本の自己点検（コードの表だけ）
  const placesCheck = substatePlacesCheckOf({ ...SUBSTATE_PLACES_CHECK_IN, matchAddOn: matchAddAny });
  const placesLine = substatePlacesLineOf(placesCheck);
  console.log(placesLine);
  console.log(`隣の駅の段（本番の組 ${(sv[0] as { hash?: string }).hash ?? "-"}・表）: ${alsoAtStage}`);
  console.log(`足す行の段（#2175 ③-3 (a)・SUBSTATE_MATCH_ADD）: ${matchAddStage}`);

  const dir = join(examCacheRoot(), "grasp-hit");
  mkdirSync(dir, { recursive: true });
  const out = { at: new Date(nowMs).toISOString(), day, window_days: days, decisions: decisions.length, watch_rows: watch.length, also_at_stage: alsoAtStage, match_add_stage: matchAddStage, prod_env_hash: (sv[0] as { hash?: string }).hash ?? null, line, substate: rate, places_line: placesLine, places_check: substatePlacesSummaryOf(placesCheck), note: "数と駅の id だけ（会話 id・本文・名前なし）・LLM 0" };
  writeFileSync(join(dir, `${day}.json`), JSON.stringify(out, null, 1));
  writeFileSync(join(dir, "summary.json"), JSON.stringify(out, null, 1));
  console.log(`書いた: ${join(dir, "summary.json")}`);

  // v6（#1965 ①）: 把握の欄ごとの当たり（--hit の時だけ・竹内さんの本線の番の全部）
  let hitRows: GraspHitRow[] = [];
  let hitFailed: string | null = null;
  if (HIT) {
    try {
      const tv = await fetchAllRows<TurnVectorRowLite>((a, b) =>
        sb.from("conductor_turn_vectors").select(`${GRASP_HIT_TV_COLUMNS.join(", ")}, ${TURN_ROW_SELECT}`).eq("writer", "takeuchi").order("turn_at", { ascending: true }).range(a, b).overrideTypes<TurnVectorRowLite[], { merge: false }>(), { label: "conductor_turn_vectors" }); // 2026-12-31 統括役（tsc）: 列の字が string のため型の読み手が読めない＝fill-turn-backdata と同じ受け方
      const split = splitTurnRows(tv, (r) => r.turn);
      const tally = graspHitTallyOf(split.main.map(graspTurnInOfRow), nowMs);
      for (const l of graspHitLinesOf(tally)) console.log(l);
      const outside = split.followup.length + split.after_other.length + split.unknown.length;
      console.log(`  本線の外の行（追客・ほかの後・鍵の読めない行）${outside} は数えない`);
      hitRows = graspHitQualityRows(tally, day);
      writeFileSync(join(dir, `hit-${day}.json`), JSON.stringify({ at: new Date(nowMs).toISOString(), day, version: GRASP_HIT_VERSION, rows_read: tv.length, outside_main: outside, tally, rows: hitRows }, null, 1));
      // 独立した正解でない欄（ar・detail.independent false）は見出しの当たりに混ぜず「参考」に分けて出す（#1965 統括役 12/31 の足し④）
      const head = hitRows.filter((r) => r.detail.independent !== false), ref = hitRows.filter((r) => r.detail.independent === false);
      console.log(`書いた: ${join(dir, `hit-${day}.json`)}（行の案 ${hitRows.length}: ${head.map((r) => `${r.metric} ${r.value}`).join("・") || "-"}${ref.length ? `／参考（独立した正解ではない）${ref.map((r) => `${r.metric} ${r.value}`).join("・")}` : ""}）`);
    } catch (e) {
      // v7（#1965・朝の鎖に --hit）: 当たりの数えが落ちても grasp:substate は書く（道連れにしない）。grasp:hit の行は書かない・終わりの番号 1 は書いた後
      hitFailed = (e instanceof Error ? e.message : String(e)).slice(0, 200);
      hitRows = [];
      console.log(`把握の欄ごとの当たりは数えられなかった（${hitFailed}）＝grasp:hit は書かない・grasp:substate は書く`);
    }
  }

  if (!WRITE) { console.log(`quality_daily には書いていない（--write で grasp:substate を書く${HIT ? "・grasp:hit は --write と --hit の両方の時" : ""}）`); if (hitFailed) process.exit(1); return; }
  const q = [...substateRateQualityRows(rate, day, days, { alsoAtStage, matchAddStage, placesCheck: substatePlacesSummaryOf(placesCheck) }), ...(WRITE && HIT ? hitRows : [])];
  // 書く前の照らし（DB の CHECK quality_daily_scope_chk と同じ名簿・同じ鍵の2行）
  const bad = qualityDailyRowProblems(q);
  if (bad.badScope.length || bad.dupKeys.length) throw new Error(`quality_daily の行が CHECK に合わない: ${JSON.stringify(bad)}`);
  const { error } = await sb.from("quality_daily").upsert(q, { onConflict: "day,metric,scope" });
  if (error) throw new Error(`quality_daily: ${error.message}`);
  console.log(`quality_daily に書いた: ${q.length}行（${day}・grasp:substate と grasp:substate:out_of_map と grasp:substate:places_not_in_leaves と grasp:substate:home_branch_miss${HIT && hitRows.length ? `・${hitRows.map((r) => r.metric).join("・")}` : ""}）`);
  // v7: 当たりの数えが落ちた朝は、grasp:substate を書いた後に終わりの番号 1（朝の鎖の落ちに出る・grasp:hit の行は無い）
  if (hitFailed) process.exit(1);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); });
