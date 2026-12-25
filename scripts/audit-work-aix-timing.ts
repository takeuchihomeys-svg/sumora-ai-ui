// scripts/audit-work-aix-timing.ts — 作業の要る AIX（物件確認した・見積書・物件送付・物件オススメ）を竹内さんが「その番で押した（now）」か「返信が先→72時間で押した（later）」かに分け、
//   ブレインが決める時点（お客様の最後の通の1分後）で見える作業の印に当てて数える（台帳 #1731 C・記録だけ・LLM 0・DB に書かない）
//
// 2026-12-25 作業員W1（台帳 #1731「作業の要る AIX は「作業が済んだか（確認・電話の結果がもう来ているか）」を分かれ道にする材料を渡す」）:
//   使い方: npx tsx --env-file=.env.local scripts/audit-work-aix-timing.ts --full-record=<W2 の exam-cache/full-record> [--examples=3] [--json=<path>] [--force-day]
//   読む物: W2 の全部の記録（turns.jsonl・turn-outcomes.jsonl の near72＝竹内さん本人の番・範囲の中）・会話ごとの customer-state の材料（loadCustomerStateInput）・
//          line_tasks（作業の約束・閉じた時刻つき）・property_pickup_completions（済んだピックアップ）
//   番ごとに: 竹内さんの最初の通より前の一番新しいお客様の通の1分後（スタッフの通の5秒前を越えない）で切る → その時に見える作業の印
//          （物件確認した＝その日に送った・確かめた部屋 ba80c252／約束が開いている・物件を出す AIX＝済んだピックアップ／約束が開いている・見積書＝約束が開いている）
//   出す物: AIX ごとの 印 × now／later（返信が先の割合）× 竹内さんの返しの遅れ（30分未満／2時間未満／2時間以上）・約束が開いていた時間・駅・例（会話の頭8字と決める時刻 JST）。
//          本文・物件名・お客様の名前は出さない（印と手の名と数だけ）
//   昼の下調べ（12/25・LLM 0）: 印を見ない時の返信が先の割合は返しの遅れで 物件確認した 60%/22%/11%・物件送付 63%/56%/20% など＝返す時刻で決まる番が多い。
//          この台本で、決める時点で見える印が分ける分（印のある番は返しの遅れに関わらず now が多いか）と、分けられない残り（返す時刻で決まる＝2段の手）を数える
//   夜（JST 22〜8時）だけ（会話ごとに customer-state の 7本を読むので重い・--force-day で外す）。読みが1つでも落ちたらそこで止める。YUMA は数えない
//   AIX の行は customer-state の新しい200行まで（済んだピックアップの後に物件の AIX を押したかの読み）。純関数と試験: scripts/lib/work-aix-timing.ts・scripts/lib/__tests__/work-aix-timing.test.ts
import { createClient } from "@supabase/supabase-js";
import { writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fetchAllRowsResult } from "./lib/fetch-all-rows";
import { convIdsByPrefix } from "./lib/conv-prefix";
import { loadCustomerStateInput, CUSTOMER_STATE_MESSAGE_LIMIT } from "../app/lib/customer-state-server";
import { resolveCustomerState } from "../app/lib/customer-state";
import { focusRoomForEstimateAsk } from "../app/lib/focused-estimate-request";
import { workTargetOf, decisionCutOf, lastCustomerBefore, staffBetween, openTaskAgeH, pickupReadyAt, roomKnownToday, workMarkOf, tallyTiming, laterShare, delayBucketOf,
  WORK_AIX, TASK_OF, SEND_AIX, WORK_MARKS, DELAY_BUCKETS, type NearAct, type TaskLite, type PickupLite, type TimingRow, type TimingCell, type WorkAix, type Timing } from "./lib/work-aix-timing";

const arg = (k: string) => (process.argv.find((a) => a.startsWith(`--${k}=`)) ?? "").split("=").slice(1).join("=");
const EXAMPLES = Number(arg("examples") || 3);
const JSON_OUT = arg("json");
const FULL_DIR = arg("full-record");
const FORCE_DAY = process.argv.includes("--force-day");
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");
const fail = (m: string): never => { console.error(`止めた: ${m}`); process.exit(1); };
const jst = (t: number) => new Date(t + 9 * 3_600_000).toISOString().slice(5, 16).replace("T", " ");
const YUMA_CONV = "dd34f5b0-03bf-4dfb-a598-a4d18ebb8df7";
const H = 3_600_000;

type FT = { conv: string; n: number; at: string; scope?: string; act: string; station?: string | null };
type FO = { conv: string; n: number; near72?: { next?: NearAct[] | null } | null };
/** 番ごとの読みの頼み（会話の id・竹内さんの最初の通の時刻・作業の要る AIX・now／later・駅） */
type Ask = { conv: string; staffFirst: number; target: WorkAix; timing: Timing; station: string };
type Rec = TimingRow & { conv: string; at: number; station: string; openTaskH: number | null; knownToday: boolean; pickupReady: boolean; delayH: number | null; focus: string };
type Side = { tasks: Map<string, TaskLite[]>; pickups: Map<string, PickupLite[]> };

const readJsonl = <T,>(p: string): T[] => readFileSync(p, "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l) as T);

async function asksFrom(dir: string): Promise<Ask[]> {
  const turns = readJsonl<FT>(join(dir, "turns.jsonl"));
  const outs = new Map(readJsonl<FO>(join(dir, "turn-outcomes.jsonl")).map((o) => [`${o.conv}#${o.n}`, o] as const));
  const inScope = turns.filter((t) => t.scope === "in" && t.conv !== YUMA_CONV.slice(0, 8));
  const picked = inScope.flatMap((t) => { const w = workTargetOf(t.act, outs.get(`${t.conv}#${t.n}`)?.near72?.next); return w ? [{ t, w }] : []; });
  console.log(`竹内さんの全部の記録: 番 ${turns.length}・範囲の中 ${inScope.length}・作業の要る AIX の番 ${picked.length}（${WORK_AIX.map((k) => `${k} ${picked.filter((x) => x.w.target === k).length}`).join("・")}）`);
  const pr = await convIdsByPrefix(sb, picked.map((x) => x.t.conv));
  if (pr.error) return fail(`conversations: ${pr.error}`);
  console.log(`  会話の頭8字 ${pr.ids.size + pr.ambiguous.length + pr.missing.length + pr.rejected.length}・1つに決まらない頭 ${pr.ambiguous.length}・無い頭 ${pr.missing.length}・形の違う頭 ${pr.rejected.length}（どれも数えない）`);
  return picked.filter((x) => pr.ids.has(x.t.conv)).map((x) => ({ conv: pr.ids.get(x.t.conv) ?? "", staffFirst: Date.parse(x.t.at), target: x.w.target, timing: x.w.timing, station: x.t.station ?? "（駅なし）" }));
}

/** 作業の約束（line_tasks）と済んだピックアップを会話の束ごとに読む */
async function readSide(convs: readonly string[]): Promise<Side> {
  const side: Side = { tasks: new Map(), pickups: new Map() };
  const put = <T,>(m: Map<string, T[]>, k: string, v: T) => { const a = m.get(k) ?? []; a.push(v); m.set(k, a); };
  for (let i = 0; i < convs.length; i += 50) {
    const chunk = convs.slice(i, i + 50);
    const { data: tk, error: te } = await fetchAllRowsResult<TaskLite & { conversation_id: string }>((from, to) => sb.from("line_tasks").select("conversation_id, task_type, status, created_at, completed_at, resolved_at")
      .in("conversation_id", chunk).order("id").range(from, to), { max: 20_000, label: "line_tasks（作業の約束）" });
    if (te || !tk) return fail(`line_tasks: ${te?.message}`);
    for (const r of tk) put(side.tasks, r.conversation_id, r);
    const { data: pk, error: pe } = await fetchAllRowsResult<PickupLite & { conversation_id: string }>((from, to) => sb.from("property_pickup_completions").select("conversation_id, status, finished_at")
      .in("conversation_id", chunk).order("group_id").range(from, to), { max: 50_000, label: "property_pickup_completions（済んだピックアップ）" });
    if (pe || !pk) return fail(`property_pickup_completions: ${pe?.message}`);
    for (const r of pk) put(side.pickups, r.conversation_id, r);
  }
  console.log(`  作業の約束 ${[...side.tasks.values()].reduce((s, a) => s + a.length, 0)}行・済んだピックアップ ${[...side.pickups.values()].reduce((s, a) => s + a.length, 0)}行（${convs.length}会話）`);
  return side;
}

/** 会話ごとに customer-state を1回読み、番ごとに決める時刻で切って作業の印を出す */
async function replay(asks: readonly Ask[], side: Side): Promise<{ recs: Rec[]; unreadable: number; followUp: number }> {
  const recs: Rec[] = [];
  let unreadable = 0;
  let followUp = 0;
  const byConv = new Map<string, Ask[]>();
  for (const a of asks) { const xs = byConv.get(a.conv) ?? []; xs.push(a); byConv.set(a.conv, xs); }
  for (const [conv, as] of byConv) {
    let base: Awaited<ReturnType<typeof loadCustomerStateInput>>;
    try { base = await loadCustomerStateInput(conv); } catch (e) { return fail(`customer-state（${conv.slice(0, 8)}）: ${e instanceof Error ? e.message : String(e)}`); }
    if (!base) { unreadable += as.length; continue; }
    const oldest = base.messages.length ? Date.parse(base.messages[0].createdAt) : NaN;
    const tasks = side.tasks.get(conv) ?? [];
    const pickups = side.pickups.get(conv) ?? [];
    const sendAt = base.aixRows.filter((x) => SEND_AIX.has(String(x.aix_type ?? ""))).map((x) => Date.parse(String(x.sent_at ?? x.created_at ?? ""))).filter((t) => Number.isFinite(t));
    for (const a of as) {
      if (!Number.isFinite(a.staffFirst)) { unreadable++; continue; }
      const custLast = lastCustomerBefore(base.messages, a.staffFirst);
      if (staffBetween(base.messages, custLast, a.staffFirst)) { followUp++; continue; }
      const cut = decisionCutOf(custLast, a.staffFirst);
      if (base.messages.length >= CUSTOMER_STATE_MESSAGE_LIMIT && Number.isFinite(oldest) && oldest > cut) { unreadable++; continue; } // 600通より前の番
      const le = (s: string | null | undefined) => !s || Date.parse(s) <= cut;
      let knownToday = false;
      let focus = "-";
      if (a.target === "property_check_result") {
        const msgs = base.messages.filter((m) => le(m.createdAt));
        const st = resolveCustomerState({ ...base, now: cut, messages: msgs, aixRows: base.aixRows.filter((x) => le(x.sent_at ?? x.created_at)),
          recordedFacts: base.recordedFacts.filter((f) => le(f.sent_at)), sentProperties: base.sentProperties.filter((x) => le(x.sent_at)), viewingHistory: base.viewingHistory.filter((v) => le(v.created_at)),
          lineTasks: (base.lineTasks ?? []).filter((x) => le(x.created_at)), brainPhase: null, brainPhaseUpdatedAt: null, brainSituation: null, brainProperty: null, isPostApply: false, statusManualBackAt: null });
        const room = focusRoomForEstimateAsk(st, msgs.map((m) => ({ sender: m.sender, created_at: m.createdAt })), { lastSend: true });
        focus = st.focusKey ? "主のお部屋" : room ? "一番新しく送った1部屋" : "無し";
        knownToday = !!room && roomKnownToday(room.events, cut);
      }
      const openTaskH = openTaskAgeH(tasks, TASK_OF[a.target], cut);
      const pickupReady = SEND_AIX.has(a.target) && pickupReadyAt(pickups, sendAt, cut);
      const delayH = custLast === null ? null : (a.staffFirst - custLast) / H;
      recs.push({ target: a.target, timing: a.timing, mark: workMarkOf(a.target, { knownToday, pickupReady, openTaskH }), delay: delayBucketOf(delayH),
        conv: conv.slice(0, 8), at: cut, station: a.station, openTaskH, knownToday, pickupReady, delayH, focus });
    }
  }
  return { recs, unreadable, followUp };
}

function report(recs: readonly Rec[], unreadable: number, followUp: number): void {
  console.log(`\n━━ 作業の要る AIX: その番で押す（now）／返信が先→72時間で押す（later）× 決める時点の作業の印（竹内さんの全部の記録）`);
  console.log(`  読めた番 ${recs.length}・読めない ${unreadable}（会話が無い・600通より前）・追客の番 ${followUp}（数えない）・竹内さんの返しの遅れが分からない番 ${recs.filter((r) => r.delay === "-").length}`);
  const cell = (c: TimingCell | undefined) => `${String(c?.now ?? 0).padStart(4)}${String(c?.later ?? 0).padStart(5)}${laterShare(c).padStart(6)}`;
  for (const k of WORK_AIX) {
    const xs = recs.filter((r) => r.target === k);
    console.log(`\n■ ${k}（${xs.length}番・各欄 now later 返信が先%）  印 ／ 計 ／ 返しの遅れ ${DELAY_BUCKETS.join(" ／ ")}`);
    const byMark = tallyTiming(xs, (r) => r.mark);
    const byMarkDelay = tallyTiming(xs, (r) => `${r.mark}|${r.delay}`);
    const byDelay = tallyTiming(xs, (r) => r.delay);
    for (const m of WORK_MARKS) {
      const c = byMark.get(m);
      if (c) console.log(`  ${m.padEnd(14)} ${cell(c)}  ／${DELAY_BUCKETS.map((d) => cell(byMarkDelay.get(`${m}|${d}`))).join("  ／")}`);
    }
    console.log(`  ${"計".padEnd(14)} ${cell(tallyTiming(xs, () => "計").get("計"))}  ／${DELAY_BUCKETS.map((d) => cell(byDelay.get(d))).join("  ／")}`);
  }

  const ageBox = (h: number | null) => (h === null ? "開いていない" : h < 6 ? "6時間未満" : h < 24 ? "24時間未満" : h < 72 ? "72時間未満" : "72時間以上");
  console.log(`\n■ 約束が開いていた時間（作ってから決める時刻まで）× now／later（AIX ごと）`);
  for (const k of WORK_AIX) {
    const by = tallyTiming(recs.filter((r) => r.target === k && r.openTaskH !== null), (r) => ageBox(r.openTaskH));
    console.log(`  ${k.padEnd(24)} ${["6時間未満", "24時間未満", "72時間未満", "72時間以上"].map((b) => `${b} ${cell(by.get(b))}`).join("  ／ ")}`);
  }

  console.log(`\n■ 作業の印なしの番の駅 × now／later（多い順）`);
  const byStation = tallyTiming(recs.filter((r) => r.mark === "作業の印なし"), (r) => `${r.target}@${r.station}`);
  for (const [s, c] of [...byStation].sort((a, b) => b[1].now + b[1].later - (a[1].now + a[1].later)).slice(0, 15)) console.log(`  ${s.padEnd(40)} ${cell(c)}`);

  console.log(`\n■ 物件確認した の部屋の選び方 × その日に分かる部屋（部屋が無いと印は付かない）`);
  const byFocus = tallyTiming(recs.filter((r) => r.target === "property_check_result"), (r) => `${r.focus}:その日に分かる=${r.knownToday}`);
  for (const [s, c] of [...byFocus].sort((a, b) => (a[0] < b[0] ? -1 : 1))) console.log(`  ${s.padEnd(36)} ${cell(c)}`);

  console.log(`\n■ 例（AIX と印ごとに ${EXAMPLES} つ・会話の頭8字 決める時刻 JST・later を先に）`);
  for (const k of WORK_AIX) for (const m of WORK_MARKS) {
    const xs = recs.filter((r) => r.target === k && r.mark === m).sort((a, b) => (a.timing === "later" ? 0 : 1) - (b.timing === "later" ? 0 : 1) || b.at - a.at).slice(0, EXAMPLES);
    if (xs.length) console.log(`  ${`${k}:${m}`.padEnd(40)} ${xs.map((r) => `${r.conv} ${jst(r.at)}（${r.timing}・${r.delay}）`).join(" / ")}`);
  }
}

async function main() {
  const h = new Date(Date.now() + 9 * 3_600_000).getUTCHours();
  if (!FORCE_DAY && h >= 8 && h < 22) { console.log(`昼（JST ${h}時）は読まない（夜 22〜8時・--force-day で外す）`); return; }
  if (!FULL_DIR) return fail("--full-record=<W2 の exam-cache/full-record> を付けてください");
  const asks = (await asksFrom(FULL_DIR)).filter((a) => a.conv && a.conv !== YUMA_CONV);
  const side = await readSide([...new Set(asks.map((a) => a.conv))]);
  const { recs, unreadable, followUp } = await replay(asks, side);
  report(recs, unreadable, followUp);
  if (JSON_OUT) {
    writeFileSync(JSON_OUT, recs.map((r) => JSON.stringify({ ...r, at: new Date(r.at).toISOString() })).join("\n") + "\n", "utf8");
    console.log(`\n番ごとの印 ${recs.length}行 → ${JSON_OUT}（会話の頭8字と印・手の名だけ・本文なし）`);
  }
}
main().catch((e) => fail(e instanceof Error ? e.message : String(e)));
