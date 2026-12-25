// scripts/fill-turn-backdata.ts — 近い過去の番の表（conductor_turn_vectors）のバックデータの列を埋める（台帳 #1764・夜だけ・LLM 0・本文は書かない）
//
// 2026-12-26 作業員W2（竹内さん 12/26 0時「列を足していい。その形で進めて…バックデータをちゃんと整える形で」・統括役 12/26 0時台の頼み 1）:
//   列の作り方は scripts/lib/turn-backdata.ts（純関数・試験 scripts/lib/__tests__/turn-backdata.test.ts）。ここは読む・結ぶ・書くだけ。
//   実行: npx tsx --env-file=.env.local scripts/fill-turn-backdata.ts [--pin=<写しの dir>] [--apply] [--limit=1500] [--refill] [--force-day]
//     既定は数えるだけ（書かない）。--apply の時だけ表の列を書く（source_key ごとの update・今の読みの列は触らない）。
//     同じ版（backdata_src）の行は飛ばす（--refill で埋め直す）。1回の上限 --limit（既定 1500・最大 5000）。
//     ただし結末がまだ決まっていない行（won・lost 以外・番から90日の内）は、前に埋めてから20時間たったら埋め直す（台帳が後から進む）。
//     夜だけ（JST 22時〜翌9時・DB の重い読みの決まり）。昼に流す時は --force-day（統括役の OK の時だけ）。
//   読む: conductor_turn_vectors（鍵・会話・時刻・版だけ）・messages（その会話の通＝種類の判定にだけ使う・書かない・出さない）・deal_outcomes・
//         手元の印の5つの表（property_pickup_completions・line_tasks・calendar_events・aix_action_items・aix_usage_logs の種類と時刻と段だけ）・
//         brain_decision_logs（id・時刻と、digest のうち grasp に入れる欄だけ＝app/lib/grasp-dictionary.graspSelectOf。文の欄は数・有る無しにしてから捨てる）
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
  BACKDATA_COLS, backdataOf, backdataSrcOf, fillCountsOf,
  type BackdataCols, type BdDeal, type BdEvent, type BdMsg, type BdPick, type BdTurn, type BdWin,
} from "./lib/turn-backdata";
import { GRASP_MISS_JA, digestFromSelected, graspOfTurn, graspSelectOf, type GraspDecision, type GraspMiss } from "../app/lib/grasp-dictionary";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => process.argv.includes(`--${k}`);
const APPLY = flag("apply"), REFILL = flag("refill"), FORCE_DAY = flag("force-day");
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
  const graspSelect = graspSelectOf();
  // 型の直し（2026-12-26 統括役の tsc-remote・動きは同じ）: 組み立てた select の文字は supabase-js の型が読めない（ParserError）＝string に広げ、行の型は overrideTypes で付ける（実行では this を返すだけ）
  type DecRow = Record<string, unknown> & { id: string | number; conversation_id: string; created_at: string; analyzed_msg_ts: string | null };
  const decSelect: string = `id, conversation_id, created_at, analyzed_msg_ts, ${graspSelect}`;
  let nMsg = 0, nEv = 0, nDec = 0;
  for (const cs of chunks(convIds, CHUNK)) {
    const ms = await fetchAllRows<{ id: string; conversation_id: string; sender: string; text: string | null; created_at: string }>((a, b) => sb.from("messages").select("id, conversation_id, sender, text, created_at").in("conversation_id", cs).order("created_at").order("id").range(a, b), { label: "messages" });
    for (const m of ms) { const at = msOf(m.created_at); if (at === null) continue; if (!msgsBy.has(m.conversation_id)) msgsBy.set(m.conversation_id, []); msgsBy.get(m.conversation_id)!.push({ id: m.id, sender: m.sender, text: m.text, atMs: at }); nMsg++; }
    const ds = await fetchAllRows<BdDeal & { conversation_id: string }>((a, b) => sb.from("deal_outcomes").select("conversation_id, episode_no, started_at, ended_at, viewing_at, viewing_held_at, applied_at, screening_at, won_at, lost_at, result, max_stage").in("conversation_id", cs).order("id").range(a, b), { label: "deal_outcomes" });
    for (const d of ds) { if (!dealsBy.has(d.conversation_id)) dealsBy.set(d.conversation_id, []); dealsBy.get(d.conversation_id)!.push(d); }
    const pk = await fetchAllRows<{ conversation_id: string; created_at: string | null; finished_at: string | null; status: string | null }>((a, b) => sb.from("property_pickup_completions").select("conversation_id, created_at, finished_at, status").in("conversation_id", cs).order("created_at").range(a, b), { label: "property_pickup_completions" });
    for (const r of pk) { pushEv(r.conversation_id, { s: "pick", ty: "pickup", st: r.status ?? null, t0: msOf(r.created_at), t1: msOf(r.finished_at), due: null, n: null }); nEv++; }
    const tk = await fetchAllRows<{ conversation_id: string; task_type: string | null; status: string | null; created_at: string | null; completed_at: string | null }>((a, b) => sb.from("line_tasks").select("conversation_id, task_type, status, created_at, completed_at").in("conversation_id", cs).order("created_at").range(a, b), { label: "line_tasks" });
    for (const r of tk) { pushEv(r.conversation_id, { s: "task", ty: r.task_type ?? null, st: r.status ?? null, t0: msOf(r.created_at), t1: msOf(r.completed_at), due: null, n: null }); nEv++; }
    const cal = await fetchAllRows<{ conversation_id: string; event_type: string | null; start_at: string | null; created_at: string | null; is_done: boolean | null; done_at: string | null }>((a, b) => sb.from("calendar_events").select("conversation_id, event_type, start_at, created_at, is_done, done_at").in("conversation_id", cs).order("created_at").range(a, b), { label: "calendar_events" });
    for (const r of cal) { pushEv(r.conversation_id, { s: "cal", ty: r.event_type ?? null, st: r.is_done ? "done" : "open", t0: msOf(r.created_at), t1: msOf(r.done_at), due: msOf(r.start_at), n: null }); nEv++; }
    const fl = await fetchAllRows<{ conversation_id: string; action: string | null; status: string | null; created_at: string | null; notified_at: string | null; done_at: string | null; updated_at: string | null }>((a, b) => sb.from("aix_action_items").select("conversation_id, action, status, created_at, notified_at, done_at, updated_at").in("conversation_id", cs).order("created_at").range(a, b), { label: "aix_action_items" });
    // 退けた（dismissed）行は done_at が無い＝退けた時は updated_at で読む
    for (const r of fl) { pushEv(r.conversation_id, { s: "flag", ty: r.action ?? null, st: r.status ?? null, t0: msOf(r.created_at), t1: r.status === "dismissed" ? msOf(r.updated_at) : msOf(r.done_at), due: null, n: msOf(r.notified_at) }); nEv++; }
    const ax = await fetchAllRows<{ conversation_id: string; aix_type: string | null; created_at: string | null; sent_at: string | null }>((a, b) => sb.from("aix_usage_logs").select("conversation_id, aix_type, created_at, sent_at").in("conversation_id", cs).order("created_at").range(a, b), { label: "aix_usage_logs" });
    for (const r of ax) { pushEv(r.conversation_id, { s: "aix", ty: r.aix_type ?? null, st: r.sent_at ? "sent" : "unsent", t0: msOf(r.created_at), t1: msOf(r.sent_at), due: null, n: null }); nEv++; }
    // その時の把握（#1769）: 判断の記録は grasp に入れる欄だけ取る（digest が null の行は取らない）。文の欄（q・prop・timeline・concern）は数・有る無し・話題の札にしてから捨てる
    const bd = await fetchAllRows<DecRow>((a, b) => sb.from("brain_decision_logs").select(decSelect).in("conversation_id", cs).not("digest", "is", null).order("created_at").order("id").range(a, b).overrideTypes<DecRow[], { merge: false }>(), { label: "brain_decision_logs" });
    for (const d of bd) {
      const at = msOf(d.created_at); if (at === null) continue;
      if (!decBy.has(d.conversation_id)) decBy.set(d.conversation_id, []);
      decBy.get(d.conversation_id)!.push({ id: String(d.id), createdMs: at, msgMs: msOf(d.analyzed_msg_ts), digest: digestFromSelected(d) });
      nDec++;
    }
  }
  console.log(`読んだ: 会話 ${convIds.length}・通 ${nMsg}（種類の判定にだけ使う）・相談の台帳 ${[...dealsBy.values()].reduce((s, x) => s + x.length, 0)}・手元の印の出来事 ${nEv}・判断の記録 ${nDec}（grasp の欄だけ）`);

  // ── 作る ──
  const built: Array<{ key: string; cols: BackdataCols }> = [];
  let noSend = 0, sendFar = 0;
  const graspWhy = new Map<GraspMiss, number>();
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
    const cols = backdataOf({
      nowMs, src, mapVersion, msgs, sendIdx, turn, sameConvTurns: turn ? turnsByConv.get(turn.conv) ?? [] : [], pickOf,
      win: turn ? winOf.get(`${turn.conv}|${turn.n}`) ?? null : null, deals: dealsBy.get(r.conversation_id) ?? [], events: evsBy.get(r.conversation_id) ?? [],
      grasp: g.cell,
    });
    built.push({ key: r.source_key, cols });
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
