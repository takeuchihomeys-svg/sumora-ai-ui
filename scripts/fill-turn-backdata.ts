// scripts/fill-turn-backdata.ts — 近い過去の番の表（conductor_turn_vectors）のバックデータの列を埋める（台帳 #1764・夜だけ・LLM 0・本文は書かない）
//
// 2026-12-26 作業員W2（竹内さん 12/26 0時「列を足していい。その形で進めて…バックデータをちゃんと整える形で」・統括役 12/26 0時台の頼み 1）:
//   列の作り方は scripts/lib/turn-backdata.ts（純関数・試験 scripts/lib/__tests__/turn-backdata.test.ts）。ここは読む・結ぶ・書くだけ。
//   実行: npx tsx --env-file=.env.local scripts/fill-turn-backdata.ts [--pin=<写しの dir>] [--apply] [--limit=1500] [--refill] [--force-day] [--lift [--split=<ISO の時刻・無ければ結末が分かる番の真ん中>]] [--brier] [--late-send] [--rec=<今の全部の記録の dir>] [--no-rec]
//     --late-send（#1966・2026-12-28・#1996 で読み替え）: 遅い返事の行（送信の時刻 ±2分で結んだ番が、お客様の通から7日より後）だけを作る（版が同じでも・ほかの行は触らない・数と駅と結末を出す）。
//     --lift（#878 ③ の下準備）: 5つのメーターの札ごとの結末を前と後の期間で照らして出す（数だけ・書かない）。
//     --brier（#878 ③ の次）: 会話で前と後に分け、前だけで学んで、駅だけ／駅＋メーターで後の会話の結末の Brier を比べる（数だけ・書かない）。
//     --a3（#1963 A3・2026-12-28 作業員W2・統括役 18時台の OK）: 追客・ほかの後の行（鍵 actual.turn のある行・正本 scripts/lib/turn-row-kind）だけを埋める。
//       付けなければ本線の行（鍵の無い行）だけを埋める＝A3 の行が入っても本線の動き（埋める行・順・上限・結びの取り合い）は今と1字も同じ。鍵が読めない行（unknown）はどちらでも埋めない。
//     既定は数えるだけ（書かない）。--apply の時だけ表の列を書く（source_key ごとの update・今の読みの列は触らない）。
//     同じ版（backdata_src）の行は飛ばす（--refill で埋め直す）。1回の上限 --limit（既定 1500・最大 5000）。
//     ただし結末がまだ決まっていない行（won・lost 以外・番から90日の内）は、前に埋めてから20時間たったら埋め直す（台帳が後から進む）。
//     夜だけ（JST 22時〜翌9時・DB の重い読みの決まり）。昼に流す時は --force-day（統括役の OK の時だけ）。
//   読む: conductor_turn_vectors（鍵・会話・時刻・版だけ）・messages（その会話の通＝種類の判定にだけ使う・書かない・出さない）・deal_outcomes・
//         手元の印の5つの表（property_pickup_completions・line_tasks・calendar_events・aix_action_items・aix_usage_logs の種類と時刻と段だけ）・
//         brain_decision_logs（id・時刻と、digest のうち grasp に入れる欄だけ＝app/lib/grasp-dictionary.graspSelectOf。文の欄は数・有る無しにしてから捨てる）
//         2026-12-26 #878（@4）: 5つのメーター（scripts/lib/turn-meters）のために、行動台帳を組み直す列も読む＝messages の is_aix_generated・line_message_id、
//         line_tasks の result、aix_usage_logs の check_pattern・line_message_id・generated_text・property_names・estimate_sent・template_name・prop_statuses。
//         どれも台帳の判定にだけ使い、表には札と数だけを書く（文・物件名は書かない・出さない）
//         2026-12-26 #745（@5）: 申込から逆算した計画（scripts/lib/turn-backplan）のために、登録の条件の入居の時期をその時点の値で読む＝
//         conversations の property_customer_id・property_customers の move_in_time と created_at・property_condition_history の move_in_time の行。
//         入居の時期は「入居まで何日」と読みの出所にしてから捨てる（文は書かない・出さない）
//   写し: full-record-pin（turns・turn-outcomes・turn-pickers・pin.json）。--pin が無ければ一番新しい写し
//   出す物: 数だけ（会話の id も出さない）
//   2026-12-28 作業員W2（#1966・統括役 12/28 2〜3時台「記録の番に当たらない 18 行の直し（送信の時刻±2分で結ぶ）」「結ぶ物差しは、今夜の守り…と同じ ±2分にそろえてください」
//     「7日の窓を広げる形にはしないでください。遅い返信を別の番に結ぶ恐れがあるからです」）: 1回目（matchRowsToTurns・7日の窓）で結べない行は、作る時に
//     送信の時刻 ±2分の写しの番に結ぶ（rag-vector-compare.sendLinksOf・1回目で取られた番には結ばない・2回目の取り合いは差の小さい組から＝表の並びに依らない）。
//     2回目は表の全部の行で1回だけ決める（この回に作る行は messages の送信の通の時刻・作らない行は表の outcome.at）。毎朝の点検と地図の物差しは
//     同じ sendLinksOf を outcome.at で行う（matchRowsToTurnsBySend）。12/28 の表では 18行（16会話・お客様の通から 7.8〜28.3日後の返事）が全部、送信と同じ時刻の番に結べる。
//   2026-12-28 作業員W2（#1996・統括役 12/28 9時台「送信の時刻（source_key の通の時刻）の ±2分で結ぶ形にしてください」「fill・流れの物差し（flowCheckOf）・audit は
//     同じ結びの関数を呼ぶ（正本は1つ）」「2段のまま fill だけそろえる形にはしません」）: 上の2段（1回目＋2回目）は正本 turn-backdata.tableTurnLinksOf に置き換えた
//     （送信の時刻 ±2分の番だけ・送信の時刻が無い行だけお客様の通から7日の内・毎朝の点検の埋まりと流れ・地図の物差しと同じ関数）。先に表の outcome.at で結び（数と
//     --late-send の候補）、通を読んだ後に、この回に作る行は送信の通の時刻で結び直す（表の全部の行で1回だけ）。--late-send は遅い返事（結んだ番がお客様の通から7日より後）の行だけ作る。
//   2026-12-28 作業員W2（#1961 A2 ⑤・統括役 12/28 2時台「送信から2分より離れた番には結ばず、写しに番が無い扱いにする形でよいです」）:
//     結んだ写しの番が表の行の送信から2分より離れていれば結ばない（turn-backdata.turnNearSendOf）。写しにその行の番が無い時、matchRowsToTurns は
//     行の時刻の後の最初の番（7日の内）に結ぶため（12/28 の A2 で新しく入った 11行が 10〜91時間後の番に結ばれた・前からの 1,449行は 0行）。数は「番の時刻と送信が2分より離れた」に出す
//   2026-12-28 作業員W2（#2002 ③・統括役 12/28 13時台の OK「写しを毎晩取り直さない、で賛成です。fill が「写しに番の無い行だけ、今の記録の番で埋める（送信の時刻 ±2分・
//     出どころの札を分ける）」形で OK」・竹内さん 12/28「駅なし 94番…を、表の作り手の側で埋める（一回の書き換えでなく、毎晩の作り直しでも残る形で）」を統括役が頼み）:
//     駅なしの 94行のうち 86 は #1961 ④ で記録に入れた 5〜7月の夜の送信で、12/25 の写しに番が無い（写しを作った後に記録に入った番の型）。
//     写しの番が無い（結べない・送信から2分より離れた）行だけ、今の全部の記録（--rec・既定 <exam-cache>/full-record）の番を同じ正本 tableTurnLinksOf と
//     同じ送信の時刻で結び、turn-backdata.pinOrRecTurnOf（送信の時刻 ±2分・送信の時刻が読めない行は結ばない）で確かめて作る。出どころは backdata_src の rec:<地図の版>-<記録の日>
//     （写しの行は pin: のまま）。rec の行は写しの版と違う＝毎晩作り直す（記録は毎晩作り直すので、その晩の記録に合わせる）。版が同じでも「写しに番が無く今の記録に番がある行」は作る。
//     材料の切り替え: 同じ会話の番と後の駅＝今の記録・行き先の印＝recWinOf（その場で turnOutcomeOf・今の記録の置き場の turn-outcomes.jsonl は 12/25 の古い物で番の n がずれる）・
//     ピッカー＝空（今の記録に無い・AIX の番で空の数を出す）。地図の版が写しと違う記録は使わない（駅の名が違う恐れ）。--late-send の時と --no-rec の時は使わない（今まで通り写しだけ）
//   2026-12-27 作業員W2（#1941 (b)・統括役 12/27 23時台「fill は書き手1つのまま、その出どころを読んで、llm の札の行は残し、ほかの行は網 v2 にします」）:
//     札の出どころの列 route_substate_src（scripts/lib/turn-substate-src.ts・DDL は竹内さんの OK の後）。スイッチ BACKDATA_SUBSTATE_KEEP（既定 off＝今まで通り網 v1・列は読まない・書かない）。
//     on: 表の出どころが llm:<回> で札が一覧にある行は札を残し、ほかの行は網 v2（出どころ net_v2）。表の版の網の印は sub:v2keep（on にした最初の1回は全部の行を埋め直す）。
//     止める: on なのに列が無い／列に llm の行があるのに off のまま --apply（網 v1 で上書きして戻すため）／列の確かめが読めない。
//     1回だけの取り込み: BACKDATA_SUBSTATE_KEEP=on で --substate-import=<2b の結果 jsonl> --substate-net=<2a の網の控え json> --substate-run=<回> [--apply]
//       （route_substate と route_substate_src の2列だけ・今の札が 2a の控えと同じ行だけ・書く前の札を exam-cache/substate-import に控える）
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { MAP_PIN_DIR } from "./lib/route-map-version";
import { turnKeyMs } from "./lib/rag-vector-compare";
import { fetchAllRows } from "./lib/fetch-all-rows";
import {
  BACKDATA_COLS, backdataOf, backdataSrcOf, episodeOf, fillCountsOf, pinOrRecTurnOf, recWinOf, ROW_TURN_MAX_DAYS, rowSendMsOf, tableTurnLinksOf, turnNearSendOf, TURN_SEND_MAX_MS,
  type BackdataCols, type BdDeal, type BdEvent, type BdMsg, type BdPick, type BdTurn, type BdWin,
} from "./lib/turn-backdata";
import type { Milestones } from "./lib/turn-outcomes";
import { laterStationsOf, moveInAsOfTurn, planHitsOf, registeredMoveInAsOf, turnBackplanOf, type CondHistoryRow, type TurnBackplan } from "./lib/turn-backplan";
import { GRASP_MISS_JA, digestFromSelected, graspOfTurn, graspSelectOf, type GraspDecision, type GraspMiss } from "../app/lib/grasp-dictionary";
import type { LedgerAixRow, LedgerTask } from "../app/lib/action-ledger";
import { aixFollowupLines, aixFollowupSummaryOf, liftSplitOf, meterFactsOf, meterLiftOf, meterScoresOf, turnAixFollowupOf, turnMetersOf, turnSilentWhyOf, viewedAsOf, type AixFollowup, type SilentWhy, type TurnMeters } from "./lib/turn-meters";
import { convSplitOf, meterBrierOf, scoreAucOf, type BrierSample } from "./lib/meter-brier";
import {
  SUBSTATE_SRC_COLUMN, SUBSTATE_SRC_LLM_PREFIX, SUBSTATE_WHY_JA, isLlmSrc, substateColumnGuardOf, substateGuardOf, substateImportPlanOf, substateKeepModeOf,
  type ImportLlmRow, type ImportNetRow, type SubstateMode, type SubstateWhy,
} from "./lib/turn-substate-src";
import { A3_KIND_JA, TURN_ROW_SELECT, a3CountsOf, a3NoteOf, a3TotalOf, splitTurnRows, withoutTurn } from "./lib/turn-row-kind";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => process.argv.includes(`--${k}`);
const APPLY = flag("apply"), REFILL = flag("refill"), FORCE_DAY = flag("force-day"), BRIER = flag("brier");
// 2026-12-26 作業員W2（台帳 #1801）: --aix-followup の時だけ、AIX の続きの通が台帳の窓 ±3分の外になる所を数えて出す（数だけ・表には書かない・付けなければ動きは今まで通り）。
//   表の全部の番で数える時は --refill と一緒に（--apply を付けなければ書かない）: fill-turn-backdata.ts --refill --aix-followup
const AIX_FOLLOWUP = flag("aix-followup");
// #1966（12/28）: 送信の時刻 ±2分で結べる行だけを作る（付けなければ動きは今まで通り＝結べない行の2回目の結びは、ふだんの埋め直しの中でも行う）
const LATE_SEND = flag("late-send");
// #1963 A3（12/28）: 追客・ほかの後の行だけを埋める（付けなければ本線の行だけ＝今まで通り）
const A3 = flag("a3");
// #2002 ③（12/28）: 写しに番が無い行だけ今の全部の記録の番で埋める（既定で入れる・--no-rec で今まで通り写しだけ・--late-send の時は使わない）
const NO_REC = flag("no-rec");
// #1941 (b): 1回だけの取り込み（BACKDATA_SUBSTATE_KEEP=on の時だけ・付けなければ動きは今まで通り）
const SUB_IMPORT = arg("substate-import");
const LIMIT = Math.min(5000, Math.max(1, Number(arg("limit", "1500")) || 1500));
const CHUNK = 15;

function jstHour(ms = Date.now()): number { return (new Date(ms).getUTCHours() + 9) % 24; }
function latestPinDir(): string {
  const root = join(examCacheRoot(), MAP_PIN_DIR);
  if (!existsSync(root)) throw new Error(`写しが無い: ${root}`);
  const ds = readdirSync(root).filter((n) => statSync(join(root, n)).isDirectory() && existsSync(join(root, n, "turns.jsonl")));
  if (!ds.length) throw new Error(`写しが無い: ${root}`);
  ds.sort((a, b) => (a.split("-").pop() ?? "").localeCompare(b.split("-").pop() ?? "") || a.localeCompare(b));
  return join(root, ds[ds.length - 1]);
}
const readJsonl = <T>(file: string): T[] => (existsSync(file) ? readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l) as T) : []);
const chunks = <T>(xs: readonly T[], n: number): T[][] => { const out: T[][] = []; for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n)); return out; };
const msOf = (v: unknown): number | null => (typeof v === "string" && v ? (Number.isFinite(Date.parse(v)) ? Date.parse(v) : null) : null);
const tally = (xs: ReadonlyArray<string | null | undefined>) => { const m = new Map<string, number>(); for (const x of xs) m.set(x ?? "(空)", (m.get(x ?? "(空)") ?? 0) + 1); return [...m].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join("・"); };

type TableRow = { source_key: string; conversation_id: string; turn_at: string; backdata_src: string | null; backdata_at: string | null; outcome_stage: string | null; /** #1966: --late-send の数え（作る前の駅）にだけ使う */ route_node?: string | null; /** #1996: 結びの送信の時刻（この回に作らない行の outcome.at・tableTurnLinksOf） */ outcome?: unknown; /** #1941 (b): on で列がある時だけ読む */ route_substate?: string | null; route_substate_src?: string | null };
type PinTurn = BdTurn & { n: number; nextCustH?: number | null; next?: { kind: string; h: number } | null };

/** #2002 ③: 今の全部の記録（turns・convs の節目・summary の作った時刻と地図の版）。名は <地図の版>-<記録の日>（写しの名と同じ形） */
type RecCtx = { name: string; src: string; mapVersion: string; turns: PinTurn[]; byKey: Map<string, PinTurn>; byConv: Map<string, PinTurn[]>; milestones: Map<string, Milestones>; snapshotMs: number };
/** 今の全部の記録を読む。ファイルが無い・作った時刻が読めない・地図の版が写しと違う（駅の名が違う恐れ）時は使わない（訳を出して null） */
function loadRec(dir: string, pinMapVersion: string | null, subMode: SubstateMode): RecCtx | null {
  const tf = join(dir, "turns.jsonl"), cf = join(dir, "convs.jsonl"), sf = join(dir, "summary.json");
  if (![tf, cf, sf].every((f) => existsSync(f))) { console.log(`今の記録: 使わない（${dir} に turns・convs・summary のどれかが無い）`); return null; }
  const summary = JSON.parse(readFileSync(sf, "utf8")) as { at?: string; mapVersion?: string };
  const snapshotMs = Date.parse(summary.at ?? "");
  const mv = typeof summary.mapVersion === "string" && summary.mapVersion ? summary.mapVersion : null;
  if (!Number.isFinite(snapshotMs)) { console.log("今の記録: 使わない（summary.json の作った時刻 at が読めない）"); return null; }
  if (!mv || mv !== pinMapVersion) { console.log(`今の記録: 使わない（地図の版 ${mv ?? "なし"} が写しの版 ${pinMapVersion ?? "なし"} と違う＝駅の名が違う恐れ）`); return null; }
  const turns = readJsonl<PinTurn>(tf);
  const byKey = new Map<string, PinTurn>(), byConv = new Map<string, PinTurn[]>();
  for (const t of turns) {
    const ms = Date.parse(t.at);
    if (!Number.isFinite(ms)) continue;
    byKey.set(turnKeyMs(t.conv, ms), t);
    if (!byConv.has(t.conv)) byConv.set(t.conv, []);
    byConv.get(t.conv)!.push(t);
  }
  const milestones = new Map<string, Milestones>(readJsonl<{ conv: string; milestones?: Milestones }>(cf).map((c) => [c.conv, c.milestones ?? ({} as Milestones)] as const));
  const name = `${mv}-${new Date(snapshotMs + 9 * 3_600_000).toISOString().slice(0, 10).replace(/-/g, "")}`;
  return { name, src: backdataSrcOf(name, subMode, "rec"), mapVersion: mv, turns, byKey, byConv, milestones, snapshotMs };
}

/**
 * 1回だけの取り込み（#1941 (b)・統括役 12/27 23時台「表に書くのは (b) が tsc 0 になってから」）: 2b の LLM の札（sk と札だけの手元の結果）と 2a の網 v2 の控えから、
 *   表の route_substate と route_substate_src の2列だけを書く（文は書かない・ほかの列は触らない）。計画は turn-substate-src.substateImportPlanOf（純関数）。
 *   書くのは「今の表の札が 2a を読んだ時の札と同じ行」だけ（間に誰かが書いた行は飛ばす）。書く前の札と出どころは exam-cache/substate-import に控える（戻せるように）。
 */
async function importSubstates(sb: SupabaseClient, o: { llmFile: string; netFile: string; run: string; apply: boolean }): Promise<void> {
  if (!o.netFile || !existsSync(o.netFile) || !existsSync(o.llmFile)) throw new Error("--substate-import=<2b の結果 jsonl> と --substate-net=<2a の網の控え json> が要る（どちらも手元のファイル）");
  const plan = substateImportPlanOf({ run: o.run, llm: readJsonl<ImportLlmRow>(o.llmFile), net: JSON.parse(readFileSync(o.netFile, "utf8")) as ImportNetRow[] });
  console.log(`取り込みの計画（回 ${o.run}）: 書く行 ${plan.rows.length}（llm ${plan.llm}（うち new の型の名から ${plan.llmFromNew}）・網 v2 ${plan.net}）／一覧に無い LLM の札 ${plan.llmNotCatalog}・同じ行に違う答え ${plan.llmConflict}・網の控えに無い LLM の行 ${plan.llmOutside}・一覧に無い網の札 ${plan.netUnknown}`);
  type CurRow = { source_key: string; route_substate: string | null; route_substate_src: string | null };
  const cur = new Map<string, CurRow>();
  const curSelect: string = `source_key, route_substate, ${SUBSTATE_SRC_COLUMN}`;
  for (const part of chunks(plan.rows.map((r) => r.sk), 200)) {
    const { data, error } = await sb.from("conductor_turn_vectors").select(curSelect).in("source_key", part).overrideTypes<CurRow[], { merge: false }>();
    if (error) throw new Error(`今の表の札を読めない（止める）: ${error.message.slice(0, 120)}`);
    for (const r of data ?? []) cur.set(r.source_key, r);
  }
  const missing = plan.rows.filter((r) => !cur.has(r.sk)).length;
  const moved = plan.rows.filter((r) => { const c = cur.get(r.sk); return !!c && (c.route_substate ?? null) !== r.before; }).length;
  const same = plan.rows.filter((r) => { const c = cur.get(r.sk); return !!c && (c.route_substate ?? null) === r.label && (c.route_substate_src ?? null) === r.src; }).length;
  const todo = plan.rows.filter((r) => { const c = cur.get(r.sk); return !!c && (c.route_substate ?? null) === r.before && !((c.route_substate ?? null) === r.label && (c.route_substate_src ?? null) === r.src); });
  console.log(`今の表: 無い行 ${missing}・2a の後に札が変わった行 ${moved}（書かない）・もう同じ ${same}・書く ${todo.length}（札が替わる ${todo.filter((r) => r.before !== r.label).length}・出どころだけ ${todo.filter((r) => r.before === r.label).length}）`);
  if (!o.apply) { console.log("書いていない（--apply で route_substate と route_substate_src の2列だけ書く）"); return; }
  const dir = join(examCacheRoot(), "substate-import");
  mkdirSync(dir, { recursive: true });
  const bak = join(dir, `${o.run}-before-${new Date().toISOString().replace(/[:.]/g, "-")}.jsonl`);
  writeFileSync(bak, todo.map((r) => JSON.stringify({ sk: r.sk, label: cur.get(r.sk)?.route_substate ?? null, src: cur.get(r.sk)?.route_substate_src ?? null })).join("\n") + "\n", "utf8");
  let ok = 0, skip = 0, ng = 0;
  for (const part of chunks(todo, 4)) {
    const res = await Promise.all(part.map((r) => {
      const q = sb.from("conductor_turn_vectors").update({ route_substate: r.label, [SUBSTATE_SRC_COLUMN]: r.src }).eq("source_key", r.sk);
      return (r.before === null ? q.is("route_substate", null) : q.eq("route_substate", r.before)).select("source_key");
    }));
    for (const x of res) { if (x.error) ng++; else if (!x.data || !x.data.length) skip++; else ok++; }
  }
  console.log(`書いた ${ok}行・書く時に今の札が控えと違って書かなかった ${skip}・書けない ${ng}／書く前の控え ${bak}`);
  if (ng) process.exitCode = 1;
}

async function main() {
  const h = jstHour();
  if (!(h >= 22 || h < 9) && !FORCE_DAY) throw new Error(`夜だけ（JST 22時〜翌9時）。今は ${h}時。昼に流すのは --force-day（統括役の OK の時だけ）`);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY が要る（--env-file=.env.local）");
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const nowMs = Date.now();

  // ── 札の出どころ（#1941 (b)・スイッチ BACKDATA_SUBSTATE_KEEP 既定 off）──
  //   列があるかを先に確かめる（無い＝DDL の前＝今まで通り網 v1）。llm の行があるのに off のまま書く時・on なのに列が無い時は止める（静かに網 v1 へ戻さない）
  const SUB_MODE = substateKeepModeOf(process.env);
  const probe = await sb.from("conductor_turn_vectors").select(SUBSTATE_SRC_COLUMN).limit(1);
  const hasSrcCol = !probe.error;
  if (probe.error && !(probe.error.code === "42703" || /does not exist/i.test(probe.error.message))) throw new Error(`札の出どころの列を確かめられない（止める）: ${probe.error.message.slice(0, 120)}`);
  let llmRows = 0, srcRows = 0;
  if (hasSrcCol) {
    const c = await sb.from("conductor_turn_vectors").select("source_key", { count: "exact", head: true }).like(SUBSTATE_SRC_COLUMN, `${SUBSTATE_SRC_LLM_PREFIX}%`);
    if (c.error) throw new Error(`札の出どころが llm の行を数えられない（止める）: ${c.error.message.slice(0, 120)}`);
    llmRows = c.count ?? 0;
    const a = await sb.from("conductor_turn_vectors").select("source_key", { count: "exact", head: true }).not(SUBSTATE_SRC_COLUMN, "is", null);
    if (a.error) throw new Error(`札の出どころの入った行を数えられない（止める）: ${a.error.message.slice(0, 120)}`);
    srcRows = a.count ?? 0;
  }
  console.log(`札の出どころ: スイッチ ${SUB_MODE}・列 ${hasSrcCol ? "あり" : "なし（今まで通り網 v1）"}・出どころの入った行 ${srcRows}（llm ${llmRows}）`);
  const colStop = substateColumnGuardOf({ mode: SUB_MODE, hasColumn: hasSrcCol });
  if (colStop) throw new Error(colStop);
  const keepStop = substateGuardOf({ mode: SUB_MODE, hasColumn: hasSrcCol, srcRows, llmRows, apply: APPLY });
  if (keepStop) throw new Error(keepStop);
  if (SUB_IMPORT) {
    if (SUB_MODE !== "on") throw new Error("取り込み（--substate-import）は BACKDATA_SUBSTATE_KEEP=on の時だけ（off のまま書くと次の fill が網 v1 で戻す）");
    await importSubstates(sb, { llmFile: SUB_IMPORT, netFile: arg("substate-net"), run: arg("substate-run"), apply: APPLY });
    return;
  }

  // ── 写し ──
  const pinDir = arg("pin") || latestPinDir();
  const pinName = basename(pinDir);
  const pinMeta = existsSync(join(pinDir, "pin.json")) ? (JSON.parse(readFileSync(join(pinDir, "pin.json"), "utf8")) as { v?: string }) : {};
  const mapVersion = typeof pinMeta.v === "string" && pinMeta.v ? pinMeta.v : null;
  const turns = readJsonl<PinTurn>(join(pinDir, "turns.jsonl"));
  const outcomes = readJsonl<{ conv: string; n: number } & BdWin>(join(pinDir, "turn-outcomes.jsonl"));
  const pickers = readJsonl<{ conv: string; n: number; key: string | null; status: string }>(join(pinDir, "turn-pickers.jsonl"));
  const winOf = new Map(outcomes.map((o) => [`${o.conv}|${o.n}`, { reply24: o.reply24 ?? null, viewing14: o.viewing14 ?? null, apply30: o.apply30 ?? null, stop7: o.stop7 ?? null } as BdWin]));
  const pickBy = new Map(pickers.map((p) => [`${p.conv}|${p.n}`, { key: p.key ?? null, status: String(p.status ?? "") } as BdPick]));
  const pickOf = (u: BdTurn) => pickBy.get(`${u.conv}|${u.n}`) ?? null;
  const turnsByConv = new Map<string, PinTurn[]>();
  for (const t of turns) { if (!turnsByConv.has(t.conv)) turnsByConv.set(t.conv, []); turnsByConv.get(t.conv)!.push(t); }
  const src = backdataSrcOf(pinName, SUB_MODE);
  console.log(`写し ${pinName}（地図の版 ${mapVersion ?? "なし"}）: 番 ${turns.length}・行き先 ${outcomes.length}・ピッカー ${pickers.length}／版 ${src}`);
  // #2002 ③: 今の全部の記録（写しに番が無い行だけに使う・--late-send と --no-rec の時は使わない）
  const rec = LATE_SEND || NO_REC ? null : loadRec(arg("rec") || join(examCacheRoot(), "full-record"), mapVersion, SUB_MODE);
  if (rec) console.log(`今の記録 ${rec.name}: 番 ${rec.turns.length}・会話の節目 ${rec.milestones.size}（写しに番が無い行だけに使う・行き先の印はその場で作る・ピッカーは無い）／版 ${rec.src}`);

  // ── 表の行と番を結ぶ ──
  // #1941 (b): on で列がある時だけ今の札と出どころも読む（off は今まで通りの列だけ）
  // #1963 A3: 番の型（actual.turn）も読み、本線の行（既定）か A3 の行（--a3）だけを残す（鍵の欄は外す＝後の動きは今と同じ入力）
  const rowSelect: string = `source_key, conversation_id, turn_at, backdata_src, backdata_at, outcome_stage, route_node, outcome${SUB_MODE === "on" && hasSrcCol ? `, route_substate, ${SUBSTATE_SRC_COLUMN}` : ""}, ${TURN_ROW_SELECT}`;
  const rowsAll = await fetchAllRows<TableRow & { turn?: string | null }>((a, b) => sb.from("conductor_turn_vectors").select(rowSelect).order("source_key").range(a, b).overrideTypes<Array<TableRow & { turn?: string | null }>, { merge: false }>(), { label: "conductor_turn_vectors" });
  const rowSplit = splitTurnRows(rowsAll, (r) => r.turn);
  const a3Counts = a3CountsOf(rowSplit);
  const rows: TableRow[] = (A3 ? [...rowSplit.followup, ...rowSplit.after_other] : rowSplit.main).map(withoutTurn);
  if (A3) console.log(`A3 の行だけ埋める（--a3・#1963）: ${A3_KIND_JA.followup} ${a3Counts.followup}・${A3_KIND_JA.after_other} ${a3Counts.after_other}${a3Counts.unknown ? `・読めない ${a3Counts.unknown}（埋めない）` : ""}・本線の行 ${rowSplit.main.length} は埋めない`);
  else if (a3TotalOf(a3Counts)) console.log(`本線の行だけ埋める${a3NoteOf(a3Counts)}（A3 の行は --a3 で埋める）`);
  // #1996（12/28）: 行と番の結びは正本 tableTurnLinksOf（送信の時刻 ±2分の番・送信の時刻が無い行だけお客様の通から7日の内・毎朝の点検の埋まりと流れ・地図の物差しと同じ1つの関数）。
  //   ここは表の outcome.at で先に結ぶ（数と --late-send の候補だけ）。作る行の結びは、通を読んだ後に送信の通の時刻で結び直す（下の links）
  const pre = tableTurnLinksOf(rows, turns);
  const preLinked = new Set(pre.byTurn.values()), preLate = new Set(pre.lateRows);
  // #2002 ③: 写しに番が無く、今の記録に番がある行（表の outcome.at で結ぶ・同じ正本）。版が同じでも作る（作る時は送信の通の時刻で結び直す）
  const preRec = rec ? tableTurnLinksOf(rows, rec.turns) : null;
  const recNeed = new Set(preRec ? [...preRec.byTurn.values()].filter((ri) => !preLinked.has(ri)) : []);
  const pinTurnByKey = new Map<string, PinTurn>(), pinConvs = new Set<string>();
  for (const t of turns) { const ms = Date.parse(t.at); if (!Number.isFinite(ms)) continue; pinTurnByKey.set(turnKeyMs(t.conv, ms), t); pinConvs.add(t.conv); }
  const c8Full = new Map<string, Set<string>>();
  for (const r of rows) { const c = r.conversation_id.slice(0, 8); if (!c8Full.has(c)) c8Full.set(c, new Set()); c8Full.get(c)!.add(r.conversation_id); }
  const c8Clash = [...c8Full.values()].filter((s) => s.size > 1).length;
  const sameVer = rows.filter((r) => r.backdata_src === src).length;
  const pu = pre.unmatched;
  console.log(`表の行 ${rows.length}（会話 ${c8Full.size}・頭8字の重なり ${c8Clash}）: 番に結べた ${preLinked.size}（送信の時刻 ±${TURN_SEND_MAX_MS / 60_000}分 ${pre.linked.send}・うち遅い返事 ${pre.lateRows.length}・送信の時刻が無くお客様の通から${ROW_TURN_MAX_DAYS}日の内 ${pre.linked.fallback}）・会話が写しに無い ${pu.noConv}・送信 ±${TURN_SEND_MAX_MS / 60_000}分に番が無い ${pu.noTurnNear}・番を近い行に取られた ${pu.collision}・送信の時刻が無い ${pu.noSendAt}／同じ版で埋まっている ${sameVer}`);

  // 同じ版でも、結末がまだ決まっていない行（won・lost 以外・番から 90日の内）は1日おきに結末を埋め直す（台帳が後から進む＝毎朝の点検の outcome_drift を増やさない）
  const stale = (r: TableRow) => r.backdata_src === src && !REFILL && r.outcome_stage !== "won" && r.outcome_stage !== "lost" && nowMs - Date.parse(r.turn_at) <= 90 * 86_400_000 && nowMs - (Date.parse(r.backdata_at ?? "") || 0) >= 20 * 3_600_000;
  // #1966→#1996: --late-send は遅い返事の行（表の outcome.at で結んだ番がお客様の通から7日より後）と、まだ結べない行のうち会話が写しにある行だけ読む（版が同じでも読む・作るのは送信の通の時刻で結び直して遅い返事の行だけ）
  const todo = rows.map((r, i) => ({ r, i })).filter(({ r, i }) => (LATE_SEND ? preLate.has(i) || (!preLinked.has(i) && pinConvs.has(r.conversation_id.slice(0, 8))) : REFILL || r.backdata_src !== src || stale(r) || recNeed.has(i))).slice(0, LIMIT);
  console.log(LATE_SEND ? `埋める候補 ${todo.length}（--late-send・遅い返事の行と、まだ結べない行のうち会話が写しにある行・送信の通の時刻で結び直して遅い返事の行だけ作る／上限 ${LIMIT}）` : `埋める行 ${todo.length}（版が違う・まだ ${rows.filter((r) => r.backdata_src !== src).length}／結末の埋め直し ${rows.filter(stale).length}／上限 ${LIMIT}）`);
  if (rec) console.log(`  うち写しに番が無く今の記録に番がある行（#2002 ③） ${todo.filter(({ i }) => recNeed.has(i)).length}（表の全部で ${recNeed.size}・前に今の記録で作った行 ${rows.filter((r) => String(r.backdata_src ?? "").includes("|rec:")).length}）`);
  if (!todo.length) { console.log("埋める行なし（同じ版で全部埋まっている・結末の埋め直しも無い）"); return; }
  const convIds = [...new Set(todo.map(({ r }) => r.conversation_id))];

  // ── 読む（会話ごと・種類と時刻だけを手元に） ──
  const msgsBy = new Map<string, BdMsg[]>(), dealsBy = new Map<string, BdDeal[]>(), evsBy = new Map<string, BdEvent[]>(), decBy = new Map<string, GraspDecision[]>();
  const pushEv = (c: string, e: BdEvent) => { if (!evsBy.has(c)) evsBy.set(c, []); evsBy.get(c)!.push(e); };
  // #878 の5つのメーター（行動台帳をその番の時点で組み直す材料・会話ごと）
  const axBy = new Map<string, LedgerAixRow[]>(), tkBy = new Map<string, LedgerTask[]>();
  // #745（@5）: 登録の条件の入居の時期（会話ごと・今の値と作った時刻と move_in_time の変更の行＝その時点の値で切る）
  const pcBy = new Map<string, { current: string | null; createdAt: string | null; history: CondHistoryRow[] }>();
  let nPc = 0;
  const graspSelect = graspSelectOf();
  // 型の直し（2026-12-26 統括役の tsc-remote・動きは同じ）: 組み立てた select の文字は supabase-js の型が読めない（ParserError）＝string に広げ、行の型は overrideTypes で付ける（実行では this を返すだけ）
  type DecRow = Record<string, unknown> & { id: string | number; conversation_id: string; created_at: string; analyzed_msg_ts: string | null };
  const decSelect: string = `id, conversation_id, created_at, analyzed_msg_ts, ${graspSelect}`;
  let nMsg = 0, nEv = 0, nDec = 0;
  for (const cs of chunks(convIds, CHUNK)) {
    const ms = await fetchAllRows<{ id: string; conversation_id: string; sender: string; text: string | null; created_at: string; is_aix_generated: boolean | null; line_message_id: string | null }>((a, b) => sb.from("messages").select("id, conversation_id, sender, text, created_at, is_aix_generated, line_message_id").in("conversation_id", cs).order("created_at").order("id").range(a, b), { label: "messages" });
    for (const m of ms) { const at = msOf(m.created_at); if (at === null) continue; if (!msgsBy.has(m.conversation_id)) msgsBy.set(m.conversation_id, []); msgsBy.get(m.conversation_id)!.push({ id: m.id, sender: m.sender, text: m.text, atMs: at, isAix: !!m.is_aix_generated, lineMessageId: m.line_message_id ?? null }); nMsg++; }
    const ds = await fetchAllRows<BdDeal & { conversation_id: string }>((a, b) => sb.from("deal_outcomes").select("conversation_id, episode_no, started_at, ended_at, viewing_at, viewing_held_at, applied_at, screening_at, won_at, lost_at, result, max_stage").in("conversation_id", cs).order("id").range(a, b), { label: "deal_outcomes" });
    for (const d of ds) { if (!dealsBy.has(d.conversation_id)) dealsBy.set(d.conversation_id, []); dealsBy.get(d.conversation_id)!.push(d); }
    const pk = await fetchAllRows<{ conversation_id: string; created_at: string | null; finished_at: string | null; status: string | null }>((a, b) => sb.from("property_pickup_completions").select("conversation_id, created_at, finished_at, status").in("conversation_id", cs).order("created_at").range(a, b), { label: "property_pickup_completions" });
    for (const r of pk) { pushEv(r.conversation_id, { s: "pick", ty: "pickup", st: r.status ?? null, t0: msOf(r.created_at), t1: msOf(r.finished_at), due: null, n: null }); nEv++; }
    const tk = await fetchAllRows<{ conversation_id: string; task_type: string | null; status: string | null; created_at: string | null; completed_at: string | null; result: string | null }>((a, b) => sb.from("line_tasks").select("conversation_id, task_type, status, created_at, completed_at, result").in("conversation_id", cs).order("created_at").range(a, b), { label: "line_tasks" });
    for (const r of tk) {
      pushEv(r.conversation_id, { s: "task", ty: r.task_type ?? null, st: r.status ?? null, t0: msOf(r.created_at), t1: msOf(r.completed_at), due: null, n: null }); nEv++;
      if (r.task_type && r.status) { if (!tkBy.has(r.conversation_id)) tkBy.set(r.conversation_id, []); tkBy.get(r.conversation_id)!.push({ task_type: r.task_type, status: r.status, created_at: r.created_at, completed_at: r.completed_at, result: r.result ?? null }); }
    }
    const cal = await fetchAllRows<{ conversation_id: string; event_type: string | null; start_at: string | null; created_at: string | null; is_done: boolean | null; done_at: string | null }>((a, b) => sb.from("calendar_events").select("conversation_id, event_type, start_at, created_at, is_done, done_at").in("conversation_id", cs).order("created_at").range(a, b), { label: "calendar_events" });
    for (const r of cal) { pushEv(r.conversation_id, { s: "cal", ty: r.event_type ?? null, st: r.is_done ? "done" : "open", t0: msOf(r.created_at), t1: msOf(r.done_at), due: msOf(r.start_at), n: null }); nEv++; }
    const fl = await fetchAllRows<{ conversation_id: string; action: string | null; status: string | null; created_at: string | null; notified_at: string | null; done_at: string | null; updated_at: string | null }>((a, b) => sb.from("aix_action_items").select("conversation_id, action, status, created_at, notified_at, done_at, updated_at").in("conversation_id", cs).order("created_at").range(a, b), { label: "aix_action_items" });
    // 退けた（dismissed）行は done_at が無い＝退けた時は updated_at で読む
    for (const r of fl) { pushEv(r.conversation_id, { s: "flag", ty: r.action ?? null, st: r.status ?? null, t0: msOf(r.created_at), t1: r.status === "dismissed" ? msOf(r.updated_at) : msOf(r.done_at), due: null, n: msOf(r.notified_at) }); nEv++; }
    // 2026-12-26 #878: 5つのメーターの行動台帳を組み直す列も読む（generated_text・property_names は台帳の判定にだけ使い、表には書かない・出さない）
    const ax = await fetchAllRows<LedgerAixRow & { conversation_id: string }>((a, b) => sb.from("aix_usage_logs").select("conversation_id, aix_type, check_pattern, created_at, sent_at, line_message_id, generated_text, property_names, estimate_sent, template_name, prop_statuses").in("conversation_id", cs).order("created_at").range(a, b), { label: "aix_usage_logs" });
    for (const r of ax) {
      pushEv(r.conversation_id, { s: "aix", ty: r.aix_type ?? null, st: r.sent_at ? "sent" : "unsent", t0: msOf(r.created_at), t1: msOf(r.sent_at ?? null), due: null, n: null }); nEv++;
      const { conversation_id: c, ...row } = r;
      if (!axBy.has(c)) axBy.set(c, []); axBy.get(c)!.push(row);
    }
    // 2026-12-26 #745（@5）: 登録の条件の入居の時期（その時点の値で切る・値は「入居まで何日」と出所にしてから捨てる・出さない）
    const cv = await fetchAllRows<{ id: string; property_customer_id: string | null }>((a, b) => sb.from("conversations").select("id, property_customer_id").in("id", cs).order("id").range(a, b), { label: "conversations" });
    const pcIds = [...new Set(cv.map((c) => c.property_customer_id).filter((x): x is string => !!x))];
    if (pcIds.length) {
      const pcs = await fetchAllRows<{ id: string; move_in_time: string | null; created_at: string | null }>((a, b) => sb.from("property_customers").select("id, move_in_time, created_at").in("id", pcIds).order("id").range(a, b), { label: "property_customers" });
      const hs = await fetchAllRows<CondHistoryRow & { property_customer_id: string }>((a, b) => sb.from("property_condition_history").select("property_customer_id, changed_field, old_value, new_value, created_at").in("property_customer_id", pcIds).eq("changed_field", "move_in_time").order("created_at").range(a, b), { label: "property_condition_history" });
      const pcById = new Map(pcs.map((p) => [p.id, p]));
      for (const c of cv) {
        const p = c.property_customer_id ? pcById.get(c.property_customer_id) : undefined;
        if (!p) continue;
        pcBy.set(c.id, { current: p.move_in_time ?? null, createdAt: p.created_at ?? null, history: hs.filter((h) => h.property_customer_id === p.id) });
        nPc++;
      }
    }
    // その時の把握（#1769）: 判断の記録は grasp に入れる欄だけ取る（digest が null の行は取らない）。文の欄（q・prop・timeline・concern）は数・有る無し・話題の札にしてから捨てる
    const bd = await fetchAllRows<DecRow>((a, b) => sb.from("brain_decision_logs").select(decSelect).in("conversation_id", cs).not("digest", "is", null).order("created_at").order("id").range(a, b).overrideTypes<DecRow[], { merge: false }>(), { label: "brain_decision_logs" });
    for (const d of bd) {
      const at = msOf(d.created_at); if (at === null) continue;
      if (!decBy.has(d.conversation_id)) decBy.set(d.conversation_id, []);
      decBy.get(d.conversation_id)!.push({ id: String(d.id), createdMs: at, msgMs: msOf(d.analyzed_msg_ts), digest: digestFromSelected(d) });
      nDec++;
    }
  }
  console.log(`読んだ: 会話 ${convIds.length}・通 ${nMsg}（種類の判定にだけ使う）・相談の台帳 ${[...dealsBy.values()].reduce((s, x) => s + x.length, 0)}・手元の印の出来事 ${nEv}・判断の記録 ${nDec}（grasp の欄だけ）・登録の条件のある会話 ${nPc}（入居の時期の読みにだけ使う）`);

  // #1996（12/28）: 作る行の結びを決め直す（正本 tableTurnLinksOf・表の全部の行で1回だけ・毎朝の点検と地図の物差しと同じ関数・取り合いは送信に近い方から）。
  //   送信の時刻は、この回に作る行は送信の通の時刻（見つからなければ NaN＝お客様の通から7日の内の結び）・作らない行は表の outcome.at
  const todoRows = new Set(todo.map(({ i }) => i));
  const sendMsOfRow = (r: TableRow, ri: number): number => {
    if (!todoRows.has(ri)) return rowSendMsOf(r.outcome);
    const sendId = r.source_key.startsWith("msg:") ? r.source_key.slice(4) : "";
    return (msgsBy.get(r.conversation_id) ?? []).find((x) => x.id === sendId)?.atMs ?? Number.NaN;
  };
  const links = tableTurnLinksOf(rows, turns, sendMsOfRow);
  const turnOfRow = new Map<number, PinTurn>();
  for (const [k, ri] of links.byTurn) { const t = pinTurnByKey.get(k); if (t) turnOfRow.set(ri, t); }
  const lateOfRow = new Set(links.lateRows);
  // #2002 ③: 今の記録の番の結び（同じ正本・同じ送信の時刻・表の全部の行で1回だけ）。使うのは写しの番が無い行だけ（下の pinOrRecTurnOf）
  const recLinks = rec ? tableTurnLinksOf(rows, rec.turns, sendMsOfRow) : null;
  const recTurnOfRow = new Map<number, PinTurn>();
  if (rec && recLinks) for (const [k, ri] of recLinks.byTurn) { const t = rec.byKey.get(k); if (t) recTurnOfRow.set(ri, t); }

  // ── 作る ──
  const built: Array<{ key: string; conv: string; cols: BackdataCols }> = [];
  const subWhy = new Map<SubstateWhy, number>(); // #1941 (b): on の時の札の決め方（数だけ）
  let noSend = 0, sendFar = 0, lateSend = 0;
  // #2002 ③: 今の記録で作った行・写しにも今の記録にも番が無い行・送信の通が見つからず今の記録では結ばない行・AIX の番でピッカーが空（数だけ）
  let recUsed = 0, recNoTurn = 0, recNoSendAt = 0, recPickEmpty = 0;
  const recRows: Array<{ nodeBefore: string | null; nodeAfter: string | null; direction: string | null }> = [];
  // #1966: 送信の時刻で結んだ行の数え（駅・分かれ道・scope・作る前と後の駅と結末・お客様の通から送信までの日数・数だけ）
  const lateRows: Array<{ station: string | null; branch: string | null; scope: string | null; nodeBefore: string | null; nodeAfter: string | null; stageBefore: string | null; stageAfter: string | null; direction: string | null; days: number }> = [];
  const graspWhy = new Map<GraspMiss, number>();
  const why4By = new Map<string, SilentWhy>(); // ④の返事なしの訳（--brier の時だけ・鍵は source_key・数だけ）
  const fuOf: Array<{ conv: string; fu: AixFollowup | null }> = []; // #1801（--aix-followup の時だけ・数だけ）
  for (const { r, i } of todo) {
    const msgs = msgsBy.get(r.conversation_id) ?? [];
    const sendId = r.source_key.startsWith("msg:") ? r.source_key.slice(4) : "";
    const sendIdx = msgs.findIndex((m) => m.id === sendId);
    if (sendIdx < 0) noSend++;
    // #1961（12/28）: 送信から2分より離れた番には結ばない＝写しに番が無い扱い（写しにこの行の番が無く、行の時刻の後の別の番に結んだ恐れ・違う駅を書くより駅なしで残す）
    // #1996（12/28）: 結んだ番は上の正本の結び（送信の時刻 ±2分）＝送信の時刻がある行は作りの上で守りの内。遅い返事＝結んだ番がお客様の通から7日より後（#1966 の 18行の型）
    const linked: PinTurn | null = turnOfRow.get(i) ?? null;
    const late = lateOfRow.has(i);
    if (late) lateSend++;
    if (LATE_SEND && !late) continue;
    const pinTurn = turnNearSendOf(linked, sendIdx >= 0 ? msgs[sendIdx].atMs : Number.NaN);
    if (linked && !pinTurn) sendFar++;
    // #2002 ③: 写しに番が無い行だけ今の記録の番（送信の時刻 ±2分・送信の時刻が読めない行は結ばない）。出どころで写しと今の記録の材料を切り替える
    const pr = pinOrRecTurnOf(pinTurn, recTurnOfRow.get(i) ?? null, sendIdx >= 0 ? msgs[sendIdx].atMs : Number.NaN);
    const turn = pr.turn, fromRec = pr.from === "rec" && !!rec;
    if (fromRec) recUsed++;
    else if (!turn && rec) { if (sendIdx < 0) recNoSendAt++; else recNoTurn++; }
    const sameConv: PinTurn[] = turn ? ((fromRec && rec ? rec.byConv : turnsByConv).get(turn.conv) ?? []) : [];
    // その時の把握: 束（表の turn_at〜送信）のお客様の通を読み、送信より前に作られた判断（無い番は null・理由を数える）
    const g = graspOfTurn(decBy.get(r.conversation_id) ?? [], Date.parse(r.turn_at), sendIdx >= 0 ? msgs[sendIdx].atMs : Number.NaN);
    graspWhy.set(g.why, (graspWhy.get(g.why) ?? 0) + 1);
    // その番の時点の5つのメーター（#878・送信より前の通・AIX・やること・内覧だけ・申込以降は作らない）
    const sendMs = sendIdx >= 0 ? msgs[sendIdx].atMs : Number.NaN;
    const meters: TurnMeters | null = sendIdx >= 0 ? turnMetersOf({
      sendMs, msgs, aix: axBy.get(r.conversation_id) ?? [], tasks: tkBy.get(r.conversation_id) ?? [],
      node: turn?.station ?? null, branch: turn?.branch ?? null, postApply: turn?.scope === "post_apply", viewedAt: viewedAsOf(dealsBy.get(r.conversation_id), sendMs),
    }) : null;
    // ④の返事なしの訳（--brier の時だけ・メーターには入れない・内覧は使わない）
    const why4 = BRIER && sendIdx >= 0 ? turnSilentWhyOf({
      sendMs, msgs, aix: axBy.get(r.conversation_id) ?? [], tasks: tkBy.get(r.conversation_id) ?? [],
      node: turn?.station ?? null, branch: turn?.branch ?? null, postApply: turn?.scope === "post_apply", viewedAt: null,
    }) : null;
    if (why4) why4By.set(r.source_key, why4);
    // #1801（--aix-followup の時だけ・数だけ・内覧は使わない）
    if (AIX_FOLLOWUP && sendIdx >= 0) fuOf.push({ conv: r.conversation_id, fu: turnAixFollowupOf({
      sendMs, msgs, aix: axBy.get(r.conversation_id) ?? [], tasks: tkBy.get(r.conversation_id) ?? [],
      node: turn?.station ?? null, branch: turn?.branch ?? null, postApply: turn?.scope === "post_apply", viewedAt: null,
    }) });
    // その番の時点の申込から逆算した計画（#745・材料と同じ部品・送信より前の事実だけ）と、その番より後に実際に変わった駅（後の事実＝当たりを数える側）
    const postApply = turn?.scope === "post_apply";
    const pcInfo = pcBy.get(r.conversation_id) ?? null;
    const moveIn = sendIdx >= 0 && !postApply ? moveInAsOfTurn({ sendMs, msgs, registered: pcInfo ? registeredMoveInAsOf(pcInfo, sendMs) : null }) : null;
    const plan: TurnBackplan | null = moveIn ? turnBackplanOf({
      sendMs, msgs, aix: axBy.get(r.conversation_id) ?? [], tasks: tkBy.get(r.conversation_id) ?? [],
      node: turn?.station ?? null, branch: turn?.branch ?? null, postApply, viewedAt: viewedAsOf(dealsBy.get(r.conversation_id), sendMs), moveIn,
    }) : null;
    const ep = turn ? episodeOf(dealsBy.get(r.conversation_id) ?? [], Date.parse(turn.at)) : null;
    const later = turn ? (postApply ? [] : laterStationsOf(turn, sameConv, { appliedAtMs: msOf(ep?.applied_at ?? null) })) : undefined;
    const cols = backdataOf({
      nowMs, src: fromRec && rec ? rec.src : src, mapVersion: fromRec && rec ? rec.mapVersion : mapVersion, msgs, sendIdx, turn, sameConvTurns: sameConv, pickOf: fromRec ? () => null : pickOf,
      win: turn ? (fromRec && rec ? recWinOf(turn, rec.milestones.get(turn.conv), rec.snapshotMs) : winOf.get(`${turn.conv}|${turn.n}`) ?? null) : null, deals: dealsBy.get(r.conversation_id) ?? [], events: evsBy.get(r.conversation_id) ?? [],
      grasp: g.cell, meters, plan: turn ? plan : undefined, later, moveInDays: moveIn ? moveIn.days : undefined,
      substate: SUB_MODE === "on" ? { mode: "on", current: { label: r.route_substate ?? null, src: r.route_substate_src ?? null } } : undefined,
    });
    built.push({ key: r.source_key, conv: r.conversation_id, cols });
    if (fromRec) {
      recRows.push({ nodeBefore: r.route_node ?? null, nodeAfter: cols.route_node ?? null, direction: cols.direction ?? null });
      if (cols.act_kind === "aix" || cols.act_kind === "both") recPickEmpty++;
    }
    if (late && turn) lateRows.push({ station: turn.station ?? null, branch: turn.branch ?? null, scope: turn.scope ?? null, nodeBefore: r.route_node ?? null, nodeAfter: cols.route_node ?? null, stageBefore: r.outcome_stage ?? null, stageAfter: cols.outcome_stage ?? null, direction: cols.direction ?? null, days: Math.round(((sendMs - Date.parse(r.turn_at)) / 86_400_000) * 10) / 10 });
    if (SUB_MODE === "on") { const w: SubstateWhy = isLlmSrc(r.route_substate_src) ? (isLlmSrc(cols.route_substate_src) ? "llm_kept" : "llm_bad") : "net_v2"; subWhy.set(w, (subWhy.get(w) ?? 0) + 1); }
  }
  const fc = fillCountsOf(built.map((b) => b.cols));
  const pct = (n: number) => `${((100 * n) / Math.max(1, built.length)).toFixed(1)}%`;
  console.log(`作った ${built.length}行（送信の通が見つからない ${noSend}・番の時刻と送信が2分より離れた ${sendFar}（結ばない＝写しに番が無い扱い・#1961）・遅い返事（送信の時刻で結んだ番がお客様の通から${ROW_TURN_MAX_DAYS}日より後・#1966）${lateSend}）`);
  if (rec) {
    console.log(`今の記録で作った行（写しに番が無い行だけ・#2002 ③・出どころ ${rec.src}）: ${recUsed}（駅あり ${recRows.filter((x) => x.nodeAfter).length}・申込以降 ${recRows.filter((x) => x.direction === "申込以降").length}・AIX の番でピッカーが空 ${recPickEmpty}）／写しにも今の記録にも番が無い ${recNoTurn}・送信の通が見つからず今の記録では結ばない ${recNoSendAt}`);
    if (recRows.length) console.log(`  駅 作る前→作った後: ${tally(recRows.map((x) => `${x.nodeBefore ?? "なし"}→${x.nodeAfter ?? "なし"}`))}／向き ${tally(recRows.map((x) => x.direction))}`);
  }
  if (lateRows.length) {
    // #1966: 結ばれた番の駅と結末（統括役「結ばれた番の駅と結末も見てください」・数だけ・会話の id は出さない）
    console.log(`  遅い返事の ${lateRows.length}行（送信の時刻で結んだ番がお客様の通から7日より後）: 番の駅 ${tally(lateRows.map((x) => x.station))}／分かれ道 ${tally(lateRows.map((x) => x.branch))}／scope ${tally(lateRows.map((x) => x.scope))}`);
    console.log(`  駅 作る前→作った後: ${tally(lateRows.map((x) => `${x.nodeBefore ?? "なし"}→${x.nodeAfter ?? "なし"}`))}／向き ${tally(lateRows.map((x) => x.direction))}`);
    console.log(`  結末 作る前→作った後: ${tally(lateRows.map((x) => `${x.stageBefore ?? "なし"}→${x.stageAfter ?? "なし"}`))}`);
    console.log(`  お客様の通から送信までの日数: ${lateRows.map((x) => x.days).sort((a, b) => a - b).join(", ")}`);
  }
  if (SUB_MODE === "on") console.log(`細かい状態の札（#1941 (b)・出どころ）: ${[...subWhy].map(([w, n]) => `${SUBSTATE_WHY_JA[w]} ${n}`).join("・") || "なし"}`);
  console.log(`列ごとの埋まり: ${BACKDATA_COLS.map((c) => `${c} ${fc[c]}（${pct(fc[c])}）`).join("・")}`);
  console.log(`結末: ${tally(built.map((b) => b.cols.outcome_stage))}`);
  console.log(`一手の道: ${tally(built.map((b) => b.cols.act_kind))}／向き: ${tally(built.map((b) => b.cols.direction))}`);
  console.log(`お客様の束: ${tally(built.map((b) => b.cols.customer_kind))}／次の通: ${tally(built.map((b) => b.cols.next_customer_kind))}`);
  console.log(`手元の印あり ${built.filter((b) => (b.cols.staff_at_hand ?? []).length > 0).length}: ${tally(built.flatMap((b) => (b.cols.staff_at_hand ?? []).map((x) => x.split(":")[0])))}`);
  {
    const cells = built.map((b) => b.cols.grasp).filter((c): c is NonNullable<BackdataCols["grasp"]> => c !== null);
    const med = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
    const byName = new Map<string, number>();
    for (const c of cells) for (const k of Object.keys(c.f)) byName.set(k, (byName.get(k) ?? 0) + 1);
    console.log(`その時の把握（grasp）: ${[...graspWhy].sort((a, b) => b[1] - a[1]).map(([w, n]) => `${GRASP_MISS_JA[w]} ${n}`).join("・")}／欄の数の中央値 ${med(cells.map((c) => Object.keys(c.f).length)) ?? "-"}・判断から送信までの分の中央値 ${med(cells.map((c) => c.lag_min)) ?? "-"}`);
    console.log(`grasp の名前ごとの埋まり（作れた ${cells.length} 行のうち）: ${[...byName].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join("・")}`);
  }
  {
    // #878: その番の時点の5つのメーターの埋まり（数だけ・札の中身は出さない）
    const mt = built.map((b) => b.cols.direction_detail?.meters).filter((m): m is TurnMeters => !!m);
    const n = (f: (m: TurnMeters) => boolean) => mt.filter(f).length;
    console.log(`5つのメーター（#878・その番の時点）: 作れた ${mt.length}行（申込以降・送信の通が無い・番に結べない行は無し）／①進み ${n((m) => !!m.progress)}・②信頼 約束あり ${n((m) => m.trust.kept + m.trust.late + m.trust.overdue + m.trust.open > 0)}・返事の速さあり ${n((m) => m.trust.reply_n > 0)}・催促あり ${n((m) => m.trust.chases > 0)}・深い質問あり ${n((m) => m.trust.deep.length > 0)}・③温度 ${n((m) => !!m.temp)}（${tally(mt.map((m) => m.temp?.t ?? null))}）・④打った手 ${n((m) => m.acts.length > 0)}・⑤見込み ${n((m) => !!m.prospect)}（${tally(mt.map((m) => m.prospect ? m.prospect.tier ?? "外す" : null))}）`);
  }
  // #1801（--aix-followup の時だけ・数だけ・会話の id も本文も出さない）
  if (AIX_FOLLOWUP) for (const l of aixFollowupLines(aixFollowupSummaryOf(fuOf))) console.log(l);
  {
    // #745: その番の時点の逆算の計画（数だけ）と、2手先の当たり（全部の行で・正本 backplan-hit.thickHitsOf・申込準備と申込は同じ「申込へ」）
    const ps = built.map((b) => b.cols.direction_detail?.plan).filter((p): p is TurnBackplan => !!p);
    const pc = (a: number, b: number) => (b ? `${((100 * a) / b).toFixed(1)}%（${a}/${b}）` : "-");
    console.log(`逆算の計画（#745・その番の時点）: 作れた ${ps.length}行／道: ${tally(ps.map((p) => p.path))}／間に合い方: ${tally(ps.map((p) => p.outlook))}／入居の読み: ${tally(ps.map((p) => p.mi_src))}／入居まで何日が埋まった行（計画の無い行も） ${built.filter((b) => b.cols.direction_detail?.days_to_move_in != null).length}`);
    const hits = planHitsOf(built.map((b) => b.cols)); // 今回埋める行で（版が上がった晩は表の全部・毎朝の backdata:plan:hit2 は表の全部）
    console.log(`2手先の当たり（今回埋める行・太い道・申込準備と申込は同じ）: 1手先 ${pc(hits.all.h1, hits.all.n1)}・2手先 ${pc(hits.all.h2, hits.all.n2)}・2つ目の変わり目が この先3駅のどれか ${pc(hits.all.in3, hits.all.n2)}／道ごとの2手先: ${Object.entries(hits.byPath).map(([k, h]) => `${k} ${pc(h.h2, h.n2)}`).join("・")}`);
    console.log(`  駅ごとの2手先: ${Object.entries(hits.byNode).filter(([, h]) => h.n2 > 0).sort((a, b) => b[1].n2 - a[1].n2).map(([k, h]) => `${k} ${pc(h.h2, h.n2)}`).join("・")}`);
  }
  if (flag("lift")) {
    // #878 ③ の下準備（重みは決めない）: 札ごとの結末（apply30・viewing14・stop7・reply24）を前と後の期間で照らす。数だけ（会話の id も出さない）
    // 境目: --split が無ければ、その結末が分かる番の時刻の真ん中（liftSplitOf・決めた日で切ると後の期間が少なすぎた）
    const sp = arg("split"), fixed = sp ? Date.parse(sp) : null;
    for (const label of ["apply30", "viewing14", "stop7", "reply24"] as const) {
      const raw = built.flatMap((b) => {
        const m = b.cols.direction_detail?.meters, w = b.cols.outcome?.win, at = msOf(b.cols.outcome?.at ?? null);
        const y = w ? w[label] : null;
        return m && typeof y === "boolean" && at !== null ? [{ facts: meterFactsOf(m), y, at }] : [];
      });
      const split = liftSplitOf(raw.map((s) => s.at), fixed);
      const L = meterLiftOf(raw.map((s) => ({ facts: s.facts, y: s.y, late: s.at >= split })));
      const hold = L.cells.filter((c) => c.holds === true), flip = L.cells.filter((c) => c.holds === false);
      const sg = (x: number | null) => (x === null ? "-" : `${x >= 0 ? "+" : ""}${x}`);
      const day = Number.isFinite(split) ? new Date(split + 9 * 3_600_000).toISOString().slice(0, 10) : "-";
      console.log(`照らす ${label}（境目 ${day}）: 前の期間 ${L.inN}番（${L.inRate ?? "-"}%）・後の期間 ${L.outN}番（${L.outRate ?? "-"}%）／両方で向きが同じ札 ${hold.length}・逆 ${flip.length}（雑音だけなら同じ向きと逆はほぼ同じ数）`);
      for (const c of hold.slice(0, 8)) console.log(`  ${c.fact}=${c.value}: 前 ${c.inRate}%（${sg(c.inDiff)}・${c.inN}番）／後 ${c.outRate}%（${sg(c.outDiff)}・${c.outN}番）`);
      for (const c of flip.slice(0, 3)) console.log(`  （逆）${c.fact}=${c.value}: 前 ${sg(c.inDiff)}（${c.inN}番）・後 ${sg(c.outDiff)}（${c.outN}番）`);
    }
  }
  if (BRIER) {
    // #878 ③ の次: メーターを足すと駅だけより後の会話の結末をよく当てられるか（scripts/lib/meter-brier.ts・会話で前と後に分ける・前だけで学ぶ・数だけ・会話の id は出さない）
    const sg = (x: number | null) => (x === null ? "-" : `${x >= 0 ? "+" : ""}${x}`);
    // --since=<ISO>: その時刻より後の番だけ（期間をそろえて比べる時）
    const sinceArg = arg("since"), since = sinceArg ? Date.parse(sinceArg) : Number.NEGATIVE_INFINITY;
    if (sinceArg) console.log(`当てる: ${sinceArg} より後の番だけ`);
    {
      // ④の返事なしの訳（番ごとの数の合計＝同じ手は番ごとに数え直す・行動台帳 ⑦ の決まりで none になった手を分ける）
      //   2026-12-26（turn-meters@2）: メーターの ④ はこの none のうちお客様の通がある手（staffBetween・ほか）をその通で分け直している＝下の学ばない並びの ④ は直した後の数
      const ws = [...why4By.values()], sum = (k: keyof SilentWhy) => ws.reduce((a, w) => a + w[k], 0);
      console.log(`④の台帳の返事なしの訳（${ws.length}番の合計）: 手 ${sum("n")}・返事なし ${sum("silent")}（お客様の通がまだ無い ${sum("noCustomerYet")}・お客様の通の前にスタッフの別の通 ${sum("staffBetween")}・ほか ${sum("other")}＝メーターはこの2つを分け直す）・進んだ ${sum("moved")}・返事なしが1つ以上ある番 ${ws.filter((w) => w.silent > 0).length}`);
    }
    for (const label of ["apply30", "viewing14", "stop7", "reply24"] as const) {
      const rowsL = built.flatMap((b) => {
        const m = b.cols.direction_detail?.meters, w = b.cols.outcome?.win, at = msOf(b.cols.outcome?.at ?? null);
        const y = w ? w[label] : null;
        return m && typeof y === "boolean" && at !== null && at >= since ? [{ conv: b.conv, at, node: b.cols.route_node ?? "none", m, y }] : [];
      });
      const xs: BrierSample[] = rowsL.map((r) => ({ conv: r.conv, at: r.at, node: r.node, facts: meterFactsOf(r.m), y: r.y }));
      const R = meterBrierOf(xs);
      const late = convSplitOf(xs);
      const L = meterLiftOf(xs.map((s) => ({ facts: s.facts, y: s.y, late: late.has(s.conv) })));
      console.log(`当てる ${label}: 前の会話 ${R.inConv}（${R.inN}番・${R.inRate ?? "-"}%）・後の会話 ${R.outConv}（${R.outN}番・${R.outRate ?? "-"}%）／Brier 定数 ${R.m0 ?? "-"}・駅だけ ${R.m1 ?? "-"}（${sg(R.skill1)}%・λ ${R.lambda1 ?? "-"}）・駅＋メーター ${R.m2 ?? "-"}（${sg(R.skill2)}%・λ ${R.lambda2 ?? "-"}）／メーターで ${sg(R.diff21.d)}（95% ${R.diff21.lo ?? "-"}〜${R.diff21.hi ?? "-"}・負が良い）`);
      console.log(`  並びの当たり AUC: 駅だけ ${R.auc1 ?? "-"}・駅＋メーター ${R.auc2 ?? "-"}／メーターで ${sg(R.aucDiff21.d)}（95% ${R.aucDiff21.lo ?? "-"}〜${R.aucDiff21.hi ?? "-"}・正が良い）`);
      console.log(`  1つ抜くと Brier: ${R.drop.map((d) => `${d.g} ${sg(d.worse)}`).join("・")}（正＝抜くと悪くなる）・AUC: ${R.drop.map((d) => `${d.g} ${sg(d.aucWorse)}`).join("・")}（正＝抜くと並びが悪くなる）／会話で分けた照らし 同じ向き ${L.cells.filter((c) => c.holds === true).length}・逆 ${L.cells.filter((c) => c.holds === false).length}`);
      // 学ばない並び（設計の向き・全部の番・前と後に分けない・stop7 は「温かいほど止まらない」が設計＝1 − AUC で出す）
      const scores = rowsL.map((r) => ({ conv: r.conv, y: r.y, sc: meterScoresOf(r.m) }));
      const names = Object.keys(scores[0]?.sc ?? {});
      const flipS = label === "stop7";
      const cells = names.map((nm) => {
        const a = scoreAucOf(scores.map((x) => ({ conv: x.conv, score: x.sc[nm], y: x.y })));
        const f4 = (v: number | null) => (v === null ? null : Math.round((flipS ? 1 - v : v) * 1000) / 1000);
        return `${nm} ${f4(a.auc) ?? "-"}（${(flipS ? f4(a.hi) : f4(a.lo)) ?? "-"}〜${(flipS ? f4(a.lo) : f4(a.hi)) ?? "-"}・${a.n}番）`;
      });
      console.log(`  学ばない並び（設計の向き・AUC・0.5＝当てずっぽう${flipS ? "・止まりは逆向き＝1 − AUC" : ""}）: ${cells.join("・")}`);
    }
  }
  if (!APPLY) { console.log("書いていない（--apply で書く）"); return; }

  // ── 書く（source_key ごと・4つずつ） ──
  let ok = 0, ng = 0; const errs = new Map<string, number>();
  for (const part of chunks(built, 4)) {
    const res = await Promise.all(part.map((b) => sb.from("conductor_turn_vectors").update(b.cols).eq("source_key", b.key)));
    for (const x of res) { if (x.error) { ng++; errs.set(x.error.message.slice(0, 80), (errs.get(x.error.message.slice(0, 80)) ?? 0) + 1); } else ok++; }
  }
  console.log(`書いた ${ok}行・書けない ${ng}${errs.size ? `（${[...errs].map(([m, n]) => `${m} ${n}`).join("・")}）` : ""}`);
  if (ng) process.exitCode = 1;
}
main().catch((e) => { console.error(`⛔ ${(e as Error).message}`); process.exitCode = 1; });
