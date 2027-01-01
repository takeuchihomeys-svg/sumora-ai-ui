// scripts/audit-backdata-daily.ts — バックデータの毎朝の点検（backdata:* を quality_daily に・台帳 #1764 ②・LLM 0・本文なし）
//
// 2026-12-26 作業員W2（竹内さん 12/26 0時「根本的な部分をちゃんと磨いて、改善していくっていう仕組みと土台を整える」・統括役 12/26 0時台の頼み 2）:
//   数え方は scripts/lib/backdata-check.ts（純関数・試験 scripts/lib/__tests__/backdata-check.test.ts）。ここは読む・書くだけ。
//   実行: npx tsx --env-file=.env.local scripts/audit-backdata-daily.ts [--write] [--record=<full-record の dir>]
//     既定は数えるだけ。--write の時だけ quality_daily に backdata:* を書く（day・metric・scope で上書き）。
//   読む: conductor_turn_vectors（鍵・時刻・段と、埋めた列の有る無しを見る列）・deal_outcomes（表の会話だけ）・竹内さんの全部の記録の表（手元 full-record の turns）・
//     今のボタンで読んだ印の数（手元 full-record の now-button-summary.json・#1826・無い日・古い日は行を書かない）
//   軽い読み（行 1,226・台帳 300 ほど）＝朝の鎖で回してよい。落ちた時の赤は流れの点検（improve-flow-bottlenecks の backdata の詰まり）が読む。
//   #1941（2026-12-27 作業員W2）: 流れの物差し backdata:flow:*（記録の番の scope・joined・writerSrc・end も読む・数え方は backdata-check.flowCheckOf・LLM 0・DB の読みは増えない）
//   #1941 ⑧（2026-12-28 作業員W2）: 道のりの物差し backdata:flow:paths:*（表の行の駅・分かれ道・細かい状態・回・向きと deal_outcomes・数え方は backdata-check.flowPathsOf・LLM 0・DB の読みは増えない）
//   #1966 ⓪-0（2026-12-28 作業員W2）: 地図の枝とステータスの物差し backdata:map:*（記録の番の駅 station も読む・数え方は scripts/lib/map-check.ts・赤の線は scripts/lib/map-red.ts・LLM 0・DB の読みは増えない）
//   #1963 A3（2026-12-28 作業員W2・統括役 12/28 18時台の OK）: 表の行は本線（お客様の発言への一手＝鍵 actual.turn の無い行）だけを今までの数え（backdataCheckOf）に渡す
//     （正本 scripts/lib/turn-row-kind の splitTurnRows・A3 の行が入っても本線の backdata:* は1字も変わらない）。追客・ほかの後の行（A3）は backdata-check.a3CheckOf で別に数え、
//     出力の1行と quality_daily backdata:a3:rows の1行に並べる（A3 の行が無い日は出力も行も今と1字も同じ）。
//   #2116（2026-12-30 作業員W2）: 地図の行（backdata:map:*）に「表が前の朝と同じ（動いていない）」の印と ② の減りの読み（印のある朝を除く3朝）を書く前に足す
//     （正本 scripts/lib/map-same.ts・前の7日の読みに n と detail の version・table.fp を足すだけ＝読む行は増えない・LLM 0）。
import { createClient } from "@supabase/supabase-js";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { fetchAllRows, fetchAllRowsResult } from "./lib/fetch-all-rows";
import { BACKDATA_CHECK_COLS, a3CheckOf, a3QualityRow, backdataCheckOf, backdataQualityRows, meterCheckOf, nowButtonQualityRows, NOW_BUTTON_STALE_DAYS, type CheckRow, type NowButtonSummaryFile, type OwnerTurn } from "./lib/backdata-check";
import { TURN_ROW_SELECT, A3_KIND_JA, splitTurnRows, withoutTurn } from "./lib/turn-row-kind";
import type { BdDeal } from "./lib/turn-backdata";
import { backdataFlowVerdict } from "./lib/backdata-red";
import { mapFlowVerdict } from "./lib/map-red";
import { shapeDailyLineOf } from "./lib/map-shape-compare";
import { mapCanonLinesOf } from "./lib/map-check";
import { mapSameDetailOf, mapSameLineOf, mapSameMarkOf, type MapSamePrevRow } from "./lib/map-same";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const WRITE = process.argv.includes("--write");

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY が要る（--env-file=.env.local）");
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const nowMs = Date.now();
  const day = new Date(nowMs + 9 * 3_600_000).toISOString().slice(0, 10);

  // #1966 ④（2026-12-28 作業員W2）: 地図の1つの段（駅×場面）の朝の数が場面を読む＝scene も読む（今ある列・BACKDATA_COLS には入れない＝埋まりの行 backdata:fill:* を増やさない）
  const cols = ["source_key", "conversation_id", "turn_at", "stage", "scene", "backdata_at", "backdata_src", "next_at", "outcome_stage", "route_node", ...BACKDATA_CHECK_COLS.filter((c) => !["next_at", "outcome_stage", "route_node"].includes(c))];
  // 型の直し（2026-12-26 統括役の tsc-remote・動きは同じ）: 組み立てた select の文字は supabase-js の型が読めない（GenericStringError）＝行の型は overrideTypes で付ける（実行では this を返すだけ）
  // #1963 A3: 番の型（actual.turn）も読み、本線の行だけを今までの数えに渡す（鍵の欄は外して渡す＝本線の数えの入力は今と同じ）
  const selectCols: string = [...new Set([...cols, TURN_ROW_SELECT])].join(", ");
  type ReadRow = CheckRow & { turn?: string | null };
  const rowsAll = await fetchAllRows<ReadRow>((a, b) => sb.from("conductor_turn_vectors").select(selectCols).order("source_key").range(a, b).overrideTypes<ReadRow[], { merge: false }>(), { label: "conductor_turn_vectors" });
  const split = splitTurnRows(rowsAll, (r) => r.turn);
  const stripTurn = (r: ReadRow): CheckRow => withoutTurn(r);
  const rows: CheckRow[] = split.main.map(stripTurn);
  const a3Rows: ReadRow[] = [...split.followup, ...split.after_other, ...split.unknown];
  const convs = [...new Set(rows.map((r) => r.conversation_id))];
  const deals = new Map<string, BdDeal[]>();
  for (let i = 0; i < convs.length; i += 50) {
    const ds = await fetchAllRows<BdDeal & { conversation_id: string }>((a, b) => sb.from("deal_outcomes").select("conversation_id, episode_no, started_at, viewing_at, viewing_held_at, applied_at, screening_at, won_at, lost_at, result, max_stage").in("conversation_id", convs.slice(i, i + 50)).order("id").range(a, b), { label: "deal_outcomes" });
    for (const d of ds) { if (!deals.has(d.conversation_id)) deals.set(d.conversation_id, []); deals.get(d.conversation_id)!.push(d); }
  }
  // #1963 A3: A3 の行の会話の台帳（本線の会話に無い会話だけ読み足す・本線の数えに渡す台帳は本線の会話だけ＝今と同じ）
  const a3Deals = new Map<string, BdDeal[]>(deals);
  const a3Convs = [...new Set(a3Rows.map((r) => r.conversation_id))].filter((cv) => !deals.has(cv) && !convs.includes(cv));
  for (let i = 0; i < a3Convs.length; i += 50) {
    const ds = await fetchAllRows<BdDeal & { conversation_id: string }>((a, b) => sb.from("deal_outcomes").select("conversation_id, episode_no, started_at, viewing_at, viewing_held_at, applied_at, screening_at, won_at, lost_at, result, max_stage").in("conversation_id", a3Convs.slice(i, i + 50)).order("id").range(a, b), { label: "deal_outcomes（A3）" });
    for (const d of ds) { if (!a3Deals.has(d.conversation_id)) a3Deals.set(d.conversation_id, []); a3Deals.get(d.conversation_id)!.push(d); }
  }
  // 竹内さんの全部の記録の表（無い日は埋まりの分母を書かない）
  const recDir = arg("record") || join(examCacheRoot(), "full-record");
  const turnsFile = join(recDir, "turns.jsonl");
  let owner: OwnerTurn[] | null = null, recordAt: string | null = null;
  if (existsSync(turnsFile)) {
    // #1941（2026-12-27 作業員W2）: 流れの物差しが番の種類と会話の結末を読む＝scope・joined・writerSrc・end も渡す（欄の無い古い形は流れを書かない）
    // #1966 ⓪-4（2026-12-28 作業員W2）: 作り手の門の印 docsGate・writerLabel も渡す（流れとゴールの手前の「作り漏れ」から、門で外す番と書き手の札の穴を分ける・印の無い記録は null＝今まで通り）
    // #1966 ⓪-4（2026-12-28 作業員W2）: 流れの線の印 flowMark も渡す（地図のゴールの手前を記録で数える・印の無い記録は null＝今まで通り）
    // #1966 ③（2026-12-28 作業員W2）: 番の場面 scene・分かれ道 branch も渡す（枝の正本＝駅×場面を記録で数え直す・後の駅は分かれ道の番を駅に数えない＝laterStationsOf）。
    //   scene は欄が無い時 undefined のまま（古い形の記録は数え直さない＝map-check が欄の有無で分ける）
    owner = readFileSync(turnsFile, "utf8").split(/\r?\n/).filter(Boolean).map((l) => { const o = JSON.parse(l) as OwnerTurn; return { conv: o.conv, at: o.at, scope: o.scope, joined: o.joined, writerSrc: o.writerSrc, end: o.end, scene: o.scene, branch: o.branch ?? null, station: o.station, flowMark: o.flowMark ?? null, docsGate: o.docsGate ?? null, writerLabel: o.writerLabel ?? null, convRow: o.convRow ?? null, windowOut: o.windowOut ?? null }; });
    const sf = join(recDir, "summary.json");
    if (existsSync(sf)) { const s = JSON.parse(readFileSync(sf, "utf8")) as { at?: string }; recordAt = typeof s.at === "string" ? s.at : null; }
  }
  const c = backdataCheckOf({ rows, ownerTurns: owner, recordAt, deals, nowMs });
  const q = backdataQualityRows(c, day);
  // #1963 A3: 追客・ほかの後の行（本線の数に入れない・A3 の行が無い日は出さない・書かない）
  const a3 = a3CheckOf(a3Rows, owner);
  const a3Fill = a3Rows.length ? backdataCheckOf({ rows: a3Rows.map(stripTurn), ownerTurns: null, recordAt, deals: a3Deals, nowMs }) : null;
  const a3Row = a3QualityRow(a3, day, a3Fill ? { filled: a3Fill.filled, fill: a3Fill.fill as Record<string, number> } : null);
  if (a3Row) q.push(a3Row);
  // #1826（2026-12-26 作業員W2）: 夜の now-button-label の印の数（now-button-summary.json・数だけ）。無い・古い日は行を書かない
  const nbFile = join(recDir, "now-button-summary.json");
  let nbf: (NowButtonSummaryFile & { morning?: string }) | null = null;
  try { nbf = existsSync(nbFile) ? (JSON.parse(readFileSync(nbFile, "utf8")) as NowButtonSummaryFile & { morning?: string }) : null; } catch { nbf = null; }
  const nbRows = nowButtonQualityRows(nbf, day, nowMs);
  q.push(...nbRows);
  const cov = c.coverage;
  console.log(`表の行 ${c.rows}・埋めた ${c.filled}（古い版 ${c.oldVersion}）・空 ${c.rows - c.filled}（#1961: 朝の鎖の fill の後は 0 が線）・最後に埋めてから ${c.freshDays ?? "-"}日・表の最後の番から ${c.tableLagDays ?? "-"}日`);
  console.log(cov ? `竹内さんの番 ${cov.owner}（記録 ${cov.recordAt ?? "-"}）のうち表にある ${cov.inTable}（${((100 * cov.inTable) / Math.max(1, cov.owner)).toFixed(1)}%）・無い番: 表の最初より前 ${cov.before}・最後より後 ${cov.after}・間 ${cov.inside}` : "竹内さんの全部の記録の表が無い＝埋まりの分母は書かない");
  console.log(`列ごと: ${BACKDATA_CHECK_COLS.map((k) => `${k} ${c.fill[k]}`).join("・")}`);
  if (a3Row && a3Fill) {
    const at = a3.turns;
    console.log(`A3 の行（#1963・本線の数に入れない）: ${A3_KIND_JA.followup} ${a3.rows.followup}・${A3_KIND_JA.after_other} ${a3.rows.after_other}${a3.rows.unknown ? `・読めない ${a3.rows.unknown}` : ""}・記録の番に結べた ${a3.linked}（型が同じ ${a3.sameKind}・違う ${a3.otherKind}）${at ? `・記録の${A3_KIND_JA.followup}の番 ${at.followup[1]}/${at.followup[0]}・${A3_KIND_JA.after_other}の番 ${at.after_other[1]}/${at.after_other[0]}` : ""}・埋めた ${a3Fill.filled}・列ごと: ${BACKDATA_CHECK_COLS.map((k) => `${k} ${a3Fill.fill[k]}`).join("・")}`);
  }
  const m = c.mismatch;
  console.log(`食い違い（台帳あり ${m.checked}行）: 結末 ${m.outcomeDrift}・駅が申込の前なのに申込済み ${m.afterApply}・駅が内覧の後なのに内覧なし ${m.viewedNoViewing}・段は申込以降なのに駅が申込の前 ${m.stageAfterApply}`);
  const p = c.pickers;
  console.log(`AIX の番 ${p.aixTurns}（9/27 より前 ${p.noneBefore}・ボタンの分からない番 ${p.noRow} を除く ${p.base}）: ボタン＋ピッカーの鍵あり ${p.keyed}（一覧に無い値・ボタン ${p.unknown}）・値なし ${p.empty}・つながらない ${p.unjoined}`);
  const pl = c.plan, ph = pl.hits.all, pc = (a: number, b: number) => (b ? `${((100 * a) / b).toFixed(1)}%（${a}/${b}）` : "-");
  console.log(`逆算の計画（#745）: 今の版で駅が申込の手前の行 ${pl.eligible} のうち計画あり ${pl.filled}（間に合い方 ${Object.entries(pl.outlook).map(([k, n]) => `${k} ${n}`).join("・") || "-"}）／2手先の当たり（全部の行 ${pl.hits.rows}）: 1手先 ${pc(ph.h1, ph.n1)}・2手先 ${pc(ph.h2, ph.n2)}・3駅のどれか ${pc(ph.in3, ph.n2)}`);
  // #1941（2026-12-27 作業員W2）: 流れの物差し（backdata:flow:*）の数（記録の番に scope の欄が無い日・表が空の日は出ない＝行も書かない）
  const fl = c.flow, nz = (o: Record<string, number>) => Object.entries(o).filter(([, n]) => n > 0).map(([k, n]) => `${k} ${n}`).join("・") || "-";
  console.log(fl ? `流れ（#1941・表の始まり ${fl.startAt.slice(0, 10)} 以降・その前の対象の番 ${fl.beforeTable} は数えない）: 対象の番 ${fl.inScope} のうち表にある ${pc(fl.inTable, fl.inScope)}・無い番の理由 ${nz(fl.missing)}／決まりの中 ${pc(fl.rule.inTable, fl.rule.buildable)}／会話 ${fl.convs.n}: 全部ある ${pc(fl.convs.complete, fl.convs.n)}・決まりの中で全部 ${pc(fl.convs.completeRule, fl.convs.n)}・申込まで ${fl.convs.applied}（全部 ${pc(fl.convs.appliedComplete, fl.convs.applied)}・決まりの中 ${pc(fl.convs.appliedCompleteRule, fl.convs.applied)}）／切れ目 ${fl.breaks.total}（${fl.convs.withBreak} 会話・${nz(fl.breaks.byReason)}）／駅と細かい状態が両方 ${pc(fl.key.withSub, fl.key.rows)}` : "流れ（#1941）: 記録の番に scope の欄が無い（古い形）か表が空＝backdata:flow:* は書かない");
  // #1941 ⑧（2026-12-28 作業員W2）: 道のりの物差し（backdata:flow:paths:*）の数（表が空の日は出ない＝行も書かない）
  const pa = c.paths;
  console.log(pa ? `道のり（#1941 ⑧・会話 ${pa.convs}・駅の並びあり ${pa.withPath}・回が2つ以上 ${pa.multiRound}）: 駅の並び ${pa.station.distinct}通り（同じ回で戻る ${pa.station.revisit}・移り ${pa.station.edges}通り）・駅/分かれ道:細かい状態 ${pa.fine.distinct}通り（駅:状態だけ ${pa.fine.nodeSubOnly}）／記録の申込まで ${pc(pa.toApply.reached, pa.toApply.convs)}（道のりが申込・成約の駅に届く ${pa.toApply.pathExit}）／細かい状態の置けない場所 ${pa.places.noFine.length}/${pa.places.total}（その場所の行 ${pa.places.rowsAtNoFine}）` : "道のり（#1941 ⑧）: 表が空＝行は書かない");
  // #1966 ⓪-0（2026-12-28 作業員W2）: 地図の枝とステータスの物差し（backdata:map:*）の数（表が空の日は出ない＝行も書かない）
  // #1966 ③⑤（2026-12-29 作業員W2・統括役 12/29 12時台の決め）: 細い枝と次の駅は決めた段（細い枝＝駅×場面・1手先 駅×場面・2手先 駅）の数＝書く行（q）の value をそのまま出す
  const mp = c.map, gr = mp?.goalFront.record, mq = (k: string) => q.find((r) => r.metric === k);
  // #2098 ⑧（2027-01-01 作業員W2・map-check@3）: value は時刻そろえ・古い数え（その会話を除く）は detail.loo を参考に並べる
  const nxLine = (k: string) => { const r = mq(k); if (!r) return "-"; const lo = r.detail.loo as { value?: unknown; naive?: unknown } | null | undefined; return `${r.value}%（${String(r.detail.value_level ?? "-")}）対 素朴 ${String(r.detail.naive ?? "-")}%（${r.n}番）${lo ? `｜参考 その会話を除く（旧・甘い）${String(lo.value ?? "-")}% 対 ${String(lo.naive ?? "-")}%` : ""}`; };
  console.log(mp ? `地図（#1966 ⓪-0・対象 ${mp.inScope}・申込以降 ${mp.afterApply}）: 駅なし ${pc(mp.noNode.noNode, mp.noNode.n)}（記録には駅 ${mp.noNode.recordHasStation ?? "-"}）・細かい状態なし ${pc(mp.noSub.noSub, mp.noSub.n)}・置けない状態 ${pc(mp.mismatch.mismatch, mp.mismatch.n)}・状態の無い駅 ${mp.nodesNoSub.todo.join("・") || "-"}・正本に無い名前 ${mp.unknown.rows}・細い枝（駅×場面）${mp.canon.thin}/${mp.canon.branches}（その番 ${pc(mp.canon.thinRows, mp.canon.rows)}・駅へ束ねた ${mp.canon.toStation}・記録で埋まる ${mp.canon.record?.toStationFilled ?? "-"}）・ゴールの手前 ${mp.goalFront.rows}番${gr ? `（記録 ${gr.total}${gr.between ? `（流れの線の番 ${gr.between}）` : ""} のうち無い ${gr.missing}＝作り漏れ ${gr.buildMiss}・決まりで外す ${gr.ruleOut}・伏せの線 ${gr.privacy}${gr.label ? `・書き手の札の穴 ${gr.label}` : ""}）` : ""}／次の駅（時刻そろえ・読む段）: 1手先 ${nxLine("backdata:map:next1")}・2手先 ${nxLine("backdata:map:next2")}／申込に届いた ${pc(mp.reach.reached, mp.reach.finished)}／送信から離れた結び ${mp.far?.far ?? "-"}・記録に当たらない行 ${mp.unmatched ? `${mp.unmatched.unmatched}（会話なし ${mp.unmatched.noConv}・送信の時刻なし ${mp.unmatched.noSendAt}・送信 ±2分に番なし ${mp.unmatched.noTurnNear}・近い行に取られた ${mp.unmatched.collision}）・遅い返事を送信の時刻で結んだ ${mp.unmatched.late}・送信の時刻が無くお客様の通で結んだ ${mp.unmatched.fallback}` : "-"}` : "地図（#1966 ⓪-0）: 表が空");
  console.log(nbRows.length ? `今のボタン（#1826・${nbf?.at ?? "-"}）: ${nbf?.morning ?? "-"}` : `今のボタン（#1826）: 印の数が無い・${NOW_BUTTON_STALE_DAYS}日より古い（${nbFile}・夜の scripts/now-button-label.ts の後から）＝行は書かない`);
  // #878（12/26 10時台 統括役の頼み「4本の行に効く数（③温度・⑤見込みの空き・手の反応の「その他」の割合）」）: 数えるだけ（quality_daily には書かない・dry でも出る）
  const mc = meterCheckOf(rows), tl = (o: Record<string, number>) => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join("・") || "-";
  console.log(`5つのメーター（#878・表の行のうちメーターあり ${mc.withMeters}・版 ${tl(mc.versions)}）: ③温度 ${tl(mc.temp)}・無し ${pc(mc.tempNone, mc.withMeters)}（申込の近さ ${tl(mc.apply)}）／⑤見込みの空き ${pc(mc.prospectEmpty, mc.withMeters)}（${tl(mc.prospect)}）／④手の反応 進んだ ${mc.react.moved}・止まった ${mc.react.stopped}・返事なし ${mc.react.silent}・その他 ${mc.react.other}＝その他 ${pc(mc.react.other, mc.react.total)}`);
  // 2026-12-26 作業員W2（統括役 12/26 10:3x「終わったら…②の赤の有無…を work_log に」）: 赤の有無を dry でも出す＝流れの点検と同じ判定（backdata-red.backdataFlowVerdict）に、
  //   書く前の今の数（q）と quality_daily の前の7日の backdata:*（軽い読み・7日×30行ほど）を渡す。読めない時はそう書く（赤なしと書かない）
  const since7 = new Date(nowMs + 9 * 3_600_000 - 7 * 86_400_000).toISOString().slice(0, 10);
  // 2026-12-26 統括役（合流の門 supabase-limit-guard「1000ちょうど」）: .limit(1000) は黙って切れるので頁で読む（7日×30行ほど・読み方だけ変えた）
  // #2116（2026-12-30 作業員W2）: 同じ行の n と detail の version・table.fp（地図の列の指紋）も読む（JSON の道で2つだけ＝detail は全部読まない・行の数は同じ）。型は overrideTypes で付ける
  type PvRow = { day: string; metric: string; value: number; n: number | null; ver: string | null; fp: string | null };
  const pv = await fetchAllRowsResult<PvRow>((a, b) => sb.from("quality_daily").select("day, metric, value, n, ver:detail->>version, fp:detail->table->>fp").like("metric", "backdata:%").gte("day", since7).lt("day", day).order("day").order("metric").range(a, b).overrideTypes<PvRow[], { merge: false }>(), { label: "quality_daily backdata:*" });
  const vd = pv.error ? null : backdataFlowVerdict({ today: day, latest: q, prev: (pv.data ?? []) as Array<{ day: string; metric: string; value: number }> });
  console.log(vd ? `流れの点検の判定（今の数・前の7日 ${(pv.data ?? []).length}行）: ${vd.state === "bad" ? `赤（${vd.why}）` : vd.state === "ok" ? "赤なし" : `？（${vd.why}）`}` : `流れの点検の判定: 前の7日を読めない（${pv.error?.message ?? "?"}）＝赤の有無は分からない`);
  // #2116: 地図の行に「表が前の朝と同じ（動いていない）」の印（前の朝と地図の列の指紋で比べる・指紋の無い前の朝は表の行の数と駅なし・細かい状態なしの番の数と値で）と
  //   ② の減りの読み（印のある朝を除く3朝）を、書く前の今の数（q）の detail に足す（dry でも1行に出す・前の7日を読めない朝は印を付けない）
  const sm = pv.error ? null : mapSameMarkOf(q, (pv.data ?? []) as MapSamePrevRow[], day);
  if (sm) for (const r of q) { const d = mapSameDetailOf(r.metric, sm); if (d) r.detail = { ...r.detail, ...d }; }
  console.log(mapSameLineOf(sm, pv.error ? pv.error.message : null));
  // #1966 ⓪-0: 地図の枝とステータスの赤（流れの点検の map_branches＝作り→#1966・map_foresight＝先読み→#1964 と同じ判定・前の7日の読みは上と同じ）
  const mf = pv.error ? null : { today: day, latest: q, prev: (pv.data ?? []) as Array<{ day: string; metric: string; value: number }> };
  for (const [grp, ja] of [["build", "地図の作り（#1966）"], ["foresight", "地図の先読み（#1964）"]] as const) {
    const mv = mf ? mapFlowVerdict(mf, grp) : null;
    console.log(mv ? `${ja}の判定: ${mv.state === "bad" ? `赤（${mv.why}）` : mv.state === "ok" ? `赤なし（${mv.why}）` : `？（${mv.why}）`}` : `${ja}の判定: 前の7日を読めない＝赤の有無は分からない`);
  }
  // #1966 ④: 1つの段（⓪-2 の決め・駅×場面）の駅ごとの差・strict・使う線（並べて見張る・赤にしない・行は backdata:map:next1・next2 の detail.shape）
  for (const step of [1, 2] as const) { const d = c.map?.nextShape[step - 1]; if (d) console.log(shapeDailyLineOf(d, step)); }
  // #2098 ⑧: ⓪-2 と同じ数え方（その会話を除く・組に分ける）の1つの段は参考に並べる（value・赤・使う線は上の時刻そろえ）
  for (const step of [1, 2] as const) { const d = c.map?.nextShapeLoo[step - 1]; if (d) console.log(`参考 その会話を除く（旧・甘い）: ${shapeDailyLineOf(d, step)}`); }
  // #1966 ③: 枝の正本（駅×場面）の細い枝と記録で数え直した数・札を場面に束ねた一致・記録の番の1つの段（行の detail に足すだけ・value と赤は今のまま）
  if (c.map) for (const line of mapCanonLinesOf(c.map)) console.log(line);
  if (!WRITE) { console.log(`quality_daily には書いていない（--write で ${q.length}行）`); return; }
  const { error } = await sb.from("quality_daily").upsert(q, { onConflict: "day,metric,scope" });
  console.log(error ? `書けない: ${error.message}` : `quality_daily に ${q.length}行（${day}・backdata:*）`);
  if (error) process.exitCode = 1;
}
main().catch((e) => { console.error(`⛔ ${(e as Error).message}`); process.exitCode = 1; });
