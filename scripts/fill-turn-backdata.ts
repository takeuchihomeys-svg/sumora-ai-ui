// scripts/fill-turn-backdata.ts — 近い過去の番の表（conductor_turn_vectors）のバックデータの列を埋める（台帳 #1764・夜だけ・LLM 0・本文は書かない）
//
// 2026-12-26 作業員W2（竹内さん 12/26 0時「列を足していい。その形で進めて…バックデータをちゃんと整える形で」・統括役 12/26 0時台の頼み 1）:
//   列の作り方は scripts/lib/turn-backdata.ts（純関数・試験 scripts/lib/__tests__/turn-backdata.test.ts）。ここは読む・結ぶ・書くだけ。
//   実行: npx tsx --env-file=.env.local scripts/fill-turn-backdata.ts [--pin=<写しの dir>] [--apply] [--limit=1500] [--refill] [--force-day] [--lift [--split=<ISO の時刻・無ければ結末が分かる番の真ん中>]] [--brier]
//     --lift（#878 ③ の下準備）: 5つのメーターの札ごとの結末を前と後の期間で照らして出す（数だけ・書かない）。
//     --brier（#878 ③ の次）: 会話で前と後に分け、前だけで学んで、駅だけ／駅＋メーターで後の会話の結末の Brier を比べる（数だけ・書かない）。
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
import { createClient } from "@supabase/supabase-js";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { MAP_PIN_DIR } from "./lib/route-map-version";
import { matchRowsToTurns, turnKeyMs } from "./lib/rag-vector-compare";
import { fetchAllRows } from "./lib/fetch-all-rows";
import {
  BACKDATA_COLS, backdataOf, backdataSrcOf, episodeOf, fillCountsOf,
  type BackdataCols, type BdDeal, type BdEvent, type BdMsg, type BdPick, type BdTurn, type BdWin,
} from "./lib/turn-backdata";
import { laterStationsOf, moveInAsOfTurn, planHitsOf, registeredMoveInAsOf, turnBackplanOf, type CondHistoryRow, type TurnBackplan } from "./lib/turn-backplan";
import { GRASP_MISS_JA, digestFromSelected, graspOfTurn, graspSelectOf, type GraspDecision, type GraspMiss } from "../app/lib/grasp-dictionary";
import type { LedgerAixRow, LedgerTask } from "../app/lib/action-ledger";
import { aixFollowupLines, aixFollowupSummaryOf, liftSplitOf, meterFactsOf, meterLiftOf, meterScoresOf, turnAixFollowupOf, turnMetersOf, turnSilentWhyOf, viewedAsOf, type AixFollowup, type SilentWhy, type TurnMeters } from "./lib/turn-meters";
import { convSplitOf, meterBrierOf, scoreAucOf, type BrierSample } from "./lib/meter-brier";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => process.argv.includes(`--${k}`);
const APPLY = flag("apply"), REFILL = flag("refill"), FORCE_DAY = flag("force-day"), BRIER = flag("brier");
// 2026-12-26 作業員W2（台帳 #1801）: --aix-followup の時だけ、AIX の続きの通が台帳の窓 ±3分の外になる所を数えて出す（数だけ・表には書かない・付けなければ動きは今まで通り）。
//   表の全部の番で数える時は --refill と一緒に（--apply を付けなければ書かない）: fill-turn-backdata.ts --refill --aix-followup
const AIX_FOLLOWUP = flag("aix-followup");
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

type TableRow = { source_key: string; conversation_id: string; turn_at: string; backdata_src: string | null; backdata_at: string | null; outcome_stage: string | null };
type PinTurn = BdTurn & { n: number };

async function main() {
  const h = jstHour();
  if (!(h >= 22 || h < 9) && !FORCE_DAY) throw new Error(`夜だけ（JST 22時〜翌9時）。今は ${h}時。昼に流すのは --force-day（統括役の OK の時だけ）`);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY が要る（--env-file=.env.local）");
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const nowMs = Date.now();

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
  const src = backdataSrcOf(pinName);
  console.log(`写し ${pinName}（地図の版 ${mapVersion ?? "なし"}）: 番 ${turns.length}・行き先 ${outcomes.length}・ピッカー ${pickers.length}／版 ${src}`);

  // ── 表の行と番を結ぶ ──
  const rows = await fetchAllRows<TableRow>((a, b) => sb.from("conductor_turn_vectors").select("source_key, conversation_id, turn_at, backdata_src, backdata_at, outcome_stage").order("source_key").range(a, b), { label: "conductor_turn_vectors" });
  const lite = rows.map((r) => ({ conv: r.conversation_id.slice(0, 8), atMs: Date.parse(r.turn_at) }));
  const { byTurn, noConv, outside } = matchRowsToTurns(lite, turns);
  const turnOfRow = new Map<number, PinTurn>();
  for (const t of turns) { const ri = byTurn.get(turnKeyMs(t.conv, Date.parse(t.at))); if (ri !== undefined) turnOfRow.set(ri, t); }
  const c8Full = new Map<string, Set<string>>();
  for (const r of rows) { const c = r.conversation_id.slice(0, 8); if (!c8Full.has(c)) c8Full.set(c, new Set()); c8Full.get(c)!.add(r.conversation_id); }
  const c8Clash = [...c8Full.values()].filter((s) => s.size > 1).length;
  const sameVer = rows.filter((r) => r.backdata_src === src).length;
  console.log(`表の行 ${rows.length}（会話 ${c8Full.size}・頭8字の重なり ${c8Clash}）: 番に結べた ${turnOfRow.size}・会話が写しに無い ${noConv}・7日の内に番が無い ${outside}・同じ番の2行目 ${rows.length - turnOfRow.size - noConv - outside}／同じ版で埋まっている ${sameVer}`);

  // 同じ版でも、結末がまだ決まっていない行（won・lost 以外・番から 90日の内）は1日おきに結末を埋め直す（台帳が後から進む＝毎朝の点検の outcome_drift を増やさない）
  const stale = (r: TableRow) => r.backdata_src === src && !REFILL && r.outcome_stage !== "won" && r.outcome_stage !== "lost" && nowMs - Date.parse(r.turn_at) <= 90 * 86_400_000 && nowMs - (Date.parse(r.backdata_at ?? "") || 0) >= 20 * 3_600_000;
  const todo = rows.map((r, i) => ({ r, i })).filter(({ r }) => REFILL || r.backdata_src !== src || stale(r)).slice(0, LIMIT);
  console.log(`埋める行 ${todo.length}（版が違う・まだ ${rows.filter((r) => r.backdata_src !== src).length}／結末の埋め直し ${rows.filter(stale).length}／上限 ${LIMIT}）`);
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

  // ── 作る ──
  const built: Array<{ key: string; conv: string; cols: BackdataCols }> = [];
  let noSend = 0, sendFar = 0;
  const graspWhy = new Map<GraspMiss, number>();
  const why4By = new Map<string, SilentWhy>(); // ④の返事なしの訳（--brier の時だけ・鍵は source_key・数だけ）
  const fuOf: Array<{ conv: string; fu: AixFollowup | null }> = []; // #1801（--aix-followup の時だけ・数だけ）
  for (const { r, i } of todo) {
    const msgs = msgsBy.get(r.conversation_id) ?? [];
    const sendId = r.source_key.startsWith("msg:") ? r.source_key.slice(4) : "";
    const sendIdx = msgs.findIndex((m) => m.id === sendId);
    if (sendIdx < 0) noSend++;
    const turn = turnOfRow.get(i) ?? null;
    if (turn && sendIdx >= 0 && Math.abs(msgs[sendIdx].atMs - Date.parse(turn.at)) > 2 * 60_000) sendFar++;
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
    const later = turn ? (postApply ? [] : laterStationsOf(turn, turnsByConv.get(turn.conv) ?? [], { appliedAtMs: msOf(ep?.applied_at ?? null) })) : undefined;
    const cols = backdataOf({
      nowMs, src, mapVersion, msgs, sendIdx, turn, sameConvTurns: turn ? turnsByConv.get(turn.conv) ?? [] : [], pickOf,
      win: turn ? winOf.get(`${turn.conv}|${turn.n}`) ?? null : null, deals: dealsBy.get(r.conversation_id) ?? [], events: evsBy.get(r.conversation_id) ?? [],
      grasp: g.cell, meters, plan: turn ? plan : undefined, later, moveInDays: moveIn ? moveIn.days : undefined,
    });
    built.push({ key: r.source_key, conv: r.conversation_id, cols });
  }
  const fc = fillCountsOf(built.map((b) => b.cols));
  const pct = (n: number) => `${((100 * n) / Math.max(1, built.length)).toFixed(1)}%`;
  console.log(`作った ${built.length}行（送信の通が見つからない ${noSend}・番の時刻と送信が2分より離れた ${sendFar}）`);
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
