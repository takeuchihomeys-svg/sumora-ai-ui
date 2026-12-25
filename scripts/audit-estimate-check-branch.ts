// scripts/audit-estimate-check-branch.ts — 見積の番を、竹内さんの決めの分かれ道（a092eb66・3504ca83・72696e93・7b18f795・a95995dd）に当てて分ける（台帳 #1729 A・記録だけ・LLM 0・DB に書かない）
//
// 2026-12-25 作業員W1（統括役 12/25「22時以降 #1729 A（25番を物件の出どころと送った日で分ける読み・記録だけ）」
//   「interested 駅に混ざっている印（確認が済んだ／送った物件に触れただけ）を、決めの分かれ道 72696e93・a092eb66・3504ca83 で分ける」）:
//   使い方: npx tsx --env-file=.env.local scripts/audit-estimate-check-branch.ts [--examples=3] [--json=<path>] [--force-day] [--full-record=<dir>]
//   ■ 見張りの組（既定）: line_watch_turns のブレインの AIX が見積書の番（判定あり・na を除く・aix_verdict が same／other／not_pressed）・その番の判断（digest・decision_source）・
//          外れの会話の押した AIX と番の時刻（scripts/aix-miss-layers.ts と同じ読み・skip の形は app/lib/aix-miss-layer で付ける）
//          skip＝ブレイン 見積書 → 実際は 物件確認した が先（skip・skip_back・skip_quiet の形を分けて出す）／same＝ブレイン 見積書＝スタッフも 見積書（誤って変える数の見張り）
//          番の最後のお客様の発言の時刻で切る（その後のこちらの確認は入れない）
//   ■ 竹内さんの全部の記録（--full-record=<W2 の exam-cache/full-record>・7/11〜・竹内さん本人の番）: 費用の番（合図「費用を気にする」か場面 cost・範囲の中）で、
//          その番の手と72時間の後の手（turn-outcomes の near72）のうち最初の 見積書／物件確認した を読む（返信の約束はその前に挟まってよい）。
//          確認が先／見積書が先 の2組。会話は頭8字から conversations の id を引く（1つに決まらない頭は数えない）。竹内さんの最初の通の5秒前で切る
//          見張りの直近の外れはほとんど従業員の番＝竹内さんの決めの物差しはこちら（feedback_all_history_not_window）
//   出す物: 分かれ道×書き手・送った日の箱・新しさの箱・出どころ（こちらが送った／持ち込み）×見積る部屋の選び方・部屋の状況・駅・判断の出所・
//          お客様の出し直し・線の日数×新しさの数え方3つの表・例（会話の頭8字と番の時刻 JST）。本文・物件名は出さない
//   夜（JST 22〜8時）だけ（会話ごとに customer-state の 7本を読むので重い・--force-day で外す）。読みが1つでも落ちたらそこで止める（統括役「5xx か時間切れが1つでも出たら止める」）
//   竹内さんの試しの会話 YUMA（reference_yuma_test_account）は数えない
import { createClient } from "@supabase/supabase-js";
import { writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fetchAllRowsResult } from "./lib/fetch-all-rows";
import { aixMissLayerOf, aixKeyOf } from "../app/lib/aix-miss-layer";
import { watchMissInput, watchWriterOf, WATCH_WRITERS, type WatchMissRow, type DecisionRow, type PressRow, type WatchWriter } from "./lib/aix-miss-watch";
import { BRAIN_CHECK_PATTERN_VALUES } from "../app/lib/brain-check-pattern";
import { loadCustomerStateInput, CUSTOMER_STATE_MESSAGE_LIMIT } from "../app/lib/customer-state-server";
import { resolveCustomerState } from "../app/lib/customer-state";
import { focusRoomForEstimateAsk } from "../app/lib/focused-estimate-request";
import { isCheckAndEstimatePromise } from "../app/lib/estimate-check-first";
import { estimateBranchOf, branchSweep, lastStaffTextOf, ageBucketOf, isCostTurn, firstEstimateCheckOf, AGE_BUCKETS, ESTIMATE_BRANCHES, BRANCH_NOTE, FRESH_VARIANTS, BRANCH_FRESH_DAYS,
  type BranchSample, type EstimateBranch, type NearAct } from "./lib/estimate-check-branch";

const arg = (k: string) => (process.argv.find((a) => a.startsWith(`--${k}=`)) ?? "").split("=").slice(1).join("=");
const EXAMPLES = Number(arg("examples") || 3);
const JSON_OUT = arg("json");
const FULL_DIR = arg("full-record");
const FORCE_DAY = process.argv.includes("--force-day");
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");
const fail = (m: string): never => { console.error(`止めた: ${m}`); process.exit(1); };
const jst = (t: number) => new Date(t + 9 * 3_600_000).toISOString().slice(5, 16).replace("T", " ");
const YUMA_CONV = "dd34f5b0-03bf-4dfb-a598-a4d18ebb8df7";
const DAY = 86_400_000;
const SWEEP_DAYS = [3, 5, 7, 10, 14, 21];

type Set2 = "skip" | "same";
/** 番ごとの読みの頼み（会話の id・切る時刻・組・印） */
type Ask = { conv: string; cut: number; set: Set2; form: string; writer: WatchWriter; ds: string; station: string };
type Rec = { set: Set2; form: string; writer: WatchWriter; conv: string; at: number; via: string; origin: string; roomStatus: string; branch: EstimateBranch; branchTwoStage: EstimateBranch; branchNote: EstimateBranch;
  ageDays: number | null; sentAgeDays: number | null; sharedRecent: boolean; station: string; ds: string; truncated: boolean };
type Labels = { title: string; skip: string; same: string };

/** 会話ごとに customer-state を1回読み、番ごとにその時刻で切って見積る部屋を決め、分かれ道に当てる */
async function replay(asks: readonly Ask[]): Promise<{ recs: Rec[]; samples: Array<BranchSample & { rec: Rec }>; unreadable: number }> {
  const recs: Rec[] = [];
  const samples: Array<BranchSample & { rec: Rec }> = [];
  let unreadable = 0;
  const byConv = new Map<string, Ask[]>();
  for (const a of asks) { const xs = byConv.get(a.conv) ?? []; xs.push(a); byConv.set(a.conv, xs); }
  for (const [conv, as] of byConv) {
    let base: Awaited<ReturnType<typeof loadCustomerStateInput>>;
    try { base = await loadCustomerStateInput(conv); } catch (e) { return fail(`customer-state（${conv.slice(0, 8)}）: ${e instanceof Error ? e.message : String(e)}`); }
    if (!base) { unreadable += as.length; continue; }
    const oldest = base.messages.length ? Date.parse(base.messages[0].createdAt) : NaN;
    for (const p of as) {
      const cut = p.cut;
      if (!Number.isFinite(cut)) { unreadable++; continue; }
      const full = base.messages.length >= CUSTOMER_STATE_MESSAGE_LIMIT;
      if (full && Number.isFinite(oldest) && oldest > cut) { unreadable++; continue; } // 600通より前の番（その時の会話が手元に無い）
      const le = (s: string | null | undefined) => !s || Date.parse(s) <= cut;
      const msgs = base.messages.filter((m) => le(m.createdAt));
      const st = resolveCustomerState({ ...base, now: cut, messages: msgs, aixRows: base.aixRows.filter((x) => le(x.sent_at ?? x.created_at)),
        recordedFacts: base.recordedFacts.filter((f) => le(f.sent_at)), sentProperties: base.sentProperties.filter((x) => le(x.sent_at)), viewingHistory: base.viewingHistory.filter((v) => le(v.created_at)),
        lineTasks: (base.lineTasks ?? []).filter((x) => le(x.created_at)), brainPhase: null, brainPhaseUpdatedAt: null, brainSituation: null, brainProperty: null, isPostApply: false, statusManualBackAt: null });
      const room = focusRoomForEstimateAsk(st, msgs.map((m) => ({ sender: m.sender, created_at: m.createdAt })), { lastSend: true });
      const via = st.focusKey ? "主のお部屋" : room ? "一番新しく送った1部屋" : "無し";
      const ce = isCheckAndEstimatePromise(lastStaffTextOf(msgs.map((m) => ({ sender: m.sender, text: m.text }))));
      const br = room ? { sentByUs: room.sentByUs, events: room.events } : null;
      const b = estimateBranchOf({ room: br, nowMs: cut, checkAndEstimatePromise: ce });
      const rec: Rec = { set: p.set, form: p.form, writer: p.writer, conv: conv.slice(0, 8), at: cut, via, origin: room ? (room.sentByUs ? "こちらが送った" : "持ち込み") : "-", roomStatus: room?.status ?? "-",
        branch: b.branch, branchTwoStage: estimateBranchOf({ room: br, nowMs: cut, checkAndEstimatePromise: ce, variant: "two_stage" }).branch, branchNote: estimateBranchOf({ room: br, nowMs: cut, checkAndEstimatePromise: ce, variant: "note" }).branch,
        ageDays: b.ageDays, sentAgeDays: b.sentAgeDays, sharedRecent: !!room?.events.some((e) => e.kind === "customer_shared" && Date.parse(e.at) <= cut && cut - Date.parse(e.at) < BRANCH_FRESH_DAYS * DAY),
        station: p.station, ds: p.ds, truncated: full && Number.isFinite(oldest) && oldest > cut - 30 * DAY };
      recs.push(rec);
      samples.push({ set: p.set, writer: p.writer, room: br, nowMs: cut, checkAndEstimatePromise: ce, rec });
    }
  }
  return { recs, samples, unreadable };
}

function report(recs: readonly Rec[], samples: ReadonlyArray<BranchSample & { rec: Rec }>, unreadable: number, L: Labels): void {
  console.log(`\n━━ ${L.title}`);
  console.log(`  読めた番 ${recs.length}・読めない ${unreadable}（会話が無い・600通より前）・前の30日が手元に足りない番 ${recs.filter((r) => r.truncated).length}`);
  const cell = (xs: readonly Rec[]) => `${WATCH_WRITERS.map((w) => String(xs.filter((r) => r.writer === w).length).padStart(4)).join(" ")} |${String(xs.length).padStart(4)}`;
  const head = `${"".padEnd(44)}  ${L.skip}（竹内 従業 不明 | 計）   ${L.same}（竹内 従業 不明 | 計）`;
  const both = (xs: readonly Rec[]) => `${cell(xs.filter((r) => r.set === "skip"))}      ${cell(xs.filter((r) => r.set === "same"))}`;
  const table = (title: string, keys: readonly string[], pick: (r: Rec) => string) => {
    console.log(`\n■ ${title}\n${head}`);
    const ks = [...keys, ...[...new Set(recs.map(pick))].filter((k) => !keys.includes(k)).sort()];
    for (const k of ks) { const xs = recs.filter((r) => pick(r) === k); if (xs.length) console.log(`  ${k.slice(0, 44).padEnd(44)}${both(xs)}`); }
    console.log(`  ${"計".padEnd(44)}${both(recs)}`);
  };
  table(`分かれ道（新しさ＝estimate-check-first・${BRANCH_FRESH_DAYS}日・上から先に当たった物）`, ESTIMATE_BRANCHES.map((b) => BRANCH_NOTE[b]), (r) => BRANCH_NOTE[r.branch]);
  table("番の形 × 分かれ道の先の手", [], (r) => `${r.form}:${r.branch === "fresh" ? "決めは見積書が先" : r.branch === "no_room" ? "部屋が分からない" : "決めは確認が先"}`);
  table("送った日（こちらが送った一番新しい日からの日数）", AGE_BUCKETS, (r) => ageBucketOf(r.sentAgeDays));
  table("新しさ（送った・確かめて空き・退去予定の一番新しい日からの日数）", AGE_BUCKETS, (r) => ageBucketOf(r.ageDays));
  table("出どころ × 見積る部屋の選び方", [], (r) => `${r.origin}:${r.via}`);
  table("見積る部屋の状況（その時の customer-state の部屋の段・確認が済んだ＝available 等）", [], (r) => r.roomStatus);
  table("駅（見張り＝その番の digest.ar の駅・全部の記録＝W2 の表の駅）", [], (r) => r.station);
  table("判断の出所（brain_decision_logs.decision_source・全部の記録は無し）", [], (r) => r.ds);
  table("お客様が7日以内に出し直した部屋（customer_shared・aa2c50ef の送り返しと 72696e93 の7日が向き違いになり得る番）× 分かれ道", [], (r) => `出し直し=${r.sharedRecent}:${r.branch}`);
  table("新しさの数え方の違い（ecf→two_stage→note の分かれ道が違う番だけ）", [], (r) => (r.branch === r.branchTwoStage && r.branch === r.branchNote ? "3つとも同じ" : `${r.branch}→${r.branchTwoStage}→${r.branchNote}`));
  for (const [name, xs] of [["全部", samples], ["竹内さんの番だけ", samples.filter((s) => s.writer === "竹内さん")]] as const) {
    console.log(`\n■ 線の表（${name}・決めが「確認が先」と言う番: ${L.skip}で当たる／${L.same}で変えてしまう・部屋が分からない番は数えない）`);
    console.log(`  数え方     日数   ${L.skip} 当たる/計   ${L.same} 変えてしまう/計   部屋が分からない`);
    for (const r of branchSweep(xs, SWEEP_DAYS, FRESH_VARIANTS)) console.log(`  ${r.variant.padEnd(10)} ${String(r.days).padStart(3)}日   ${`${r.skipCaught}/${r.skipN}`.padStart(10)}   ${`${r.sameFlipped}/${r.sameN}`.padStart(16)}   ${String(r.noRoom).padStart(8)}`);
  }
  console.log(`\n■ 例（組:分かれ道ごとに ${EXAMPLES} つ・会話の頭8字 番の時刻 JST・竹内さんの番を先に）`);
  const groups = [...new Set(recs.map((r) => `${r.set}:${r.branch}`))].sort();
  for (const g of groups) {
    const xs = recs.filter((r) => `${r.set}:${r.branch}` === g).sort((a, b) => (a.writer === "竹内さん" ? 0 : 1) - (b.writer === "竹内さん" ? 0 : 1) || b.at - a.at).slice(0, EXAMPLES);
    console.log(`  ${g.padEnd(22)} ${xs.map((r) => `${r.conv} ${jst(r.at)}（${r.writer}・${r.form}・送って${r.sentAgeDays === null ? "-" : Math.round(r.sentAgeDays)}日）`).join(" / ")}`);
  }
}

/** 見張りの組（ブレインが見積書を出した番） */
async function watchAsks(): Promise<Ask[]> {
  const { data: turns, error: te } = await fetchAllRowsResult<WatchMissRow>((from, to) => sb.from("line_watch_turns")
    .select("id, conversation_id, customer_turn_at, customer_last_at, brain_at, brain_analyzed_msg_ts, staff_first_at, staff_aix, decision_id, verdict, aix_verdict:verdict_detail->>aix_verdict, reason:verdict_detail->>reason, brain_aix:verdict_detail->>brain_aix, vd_staff_aix:verdict_detail->staff_aix, writer:verdict_detail->>staff_writer, should_be:verdict_detail->should_be, blocks:materials->brain->blocks")
    .not("verdict", "is", null).neq("verdict", "na").ilike("verdict_detail->>brain_aix", "%estimate%").in("verdict_detail->>aix_verdict", ["same", "other", "not_pressed"]).order("id").range(from, to), { max: 5_000, label: "line_watch_turns（ブレイン 見積書の番）" });
  if (te || !turns) return fail(`line_watch_turns: ${te?.message}`);
  const mine = turns.filter((t) => t.conversation_id !== YUMA_CONV && aixKeyOf(t.brain_aix) === "estimate_sheet");
  const ids = [...new Set(mine.map((t) => t.decision_id).filter((v): v is string => !!v))];
  const decisions = new Map<string, DecisionRow & { decision_source: string | null }>();
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    const { data, error } = await fetchAllRowsResult<DecisionRow & { decision_source: string | null }>((from, to) => sb.from("brain_decision_logs").select("id, digest, suggested_next_steps, decision_source").in("id", chunk).order("id").range(from, to), { max: 1_000, label: "brain_decision_logs（見積書の番の判断）" });
    if (error || !data) return fail(`brain_decision_logs: ${error?.message}`);
    for (const d of data) decisions.set(d.id, d);
  }
  const missConvs = [...new Set(mine.filter((t) => t.aix_verdict !== "same").map((t) => t.conversation_id))];
  const minTurn = Math.min(...mine.map((t) => Date.parse(t.customer_turn_at)).filter(Number.isFinite));
  const since = new Date(minTurn - 15 * DAY).toISOString();
  const presses = new Map<string, PressRow[]>();
  const turnsAt = new Map<string, string[]>();
  for (let i = 0; i < missConvs.length; i += 50) {
    const chunk = missConvs.slice(i, i + 50);
    const { data, error } = await fetchAllRowsResult<PressRow>((from, to) => sb.from("aix_usage_logs").select("id, conversation_id, aix_type, check_pattern, created_at, pickup_type:picker_choices->>pickup_type").in("conversation_id", chunk).gte("created_at", since).order("id").range(from, to), { max: 20_000, label: "aix_usage_logs（外れの会話）" });
    if (error || !data) return fail(`aix_usage_logs: ${error?.message}`);
    for (const p of data) { const a = presses.get(p.conversation_id) ?? []; a.push(p); presses.set(p.conversation_id, a); }
    const { data: ta, error: tae } = await fetchAllRowsResult<{ id: string; conversation_id: string; customer_turn_at: string }>((from, to) => sb.from("line_watch_turns").select("id, conversation_id, customer_turn_at").in("conversation_id", chunk).order("id").range(from, to), { max: 20_000, label: "line_watch_turns（外れの会話の番の時刻）" });
    if (tae || !ta) return fail(`line_watch_turns（番の時刻）: ${tae?.message}`);
    for (const r of ta) { const a = turnsAt.get(r.conversation_id) ?? []; a.push(r.customer_turn_at); turnsAt.set(r.conversation_id, a); }
  }
  // 組を決める（skip＝外れの形が skip* で実際の最初の AIX が 物件確認した・same＝スタッフも見積書）
  const vocab = new Set<string>([...BRAIN_CHECK_PATTERN_VALUES, "available", "unavailable", "alternative"]);
  const asks: Ask[] = [];
  const missShape = new Map<string, number>();
  for (const t of mine) {
    const d = t.decision_id ? decisions.get(t.decision_id) ?? null : null;
    const ds = String(d?.decision_source ?? "（無し）").slice(0, 48);
    const ar = d?.digest && typeof (d.digest as Record<string, unknown>).ar === "string" ? String((d.digest as Record<string, unknown>).ar) : "";
    const station = ar.split("|")[0]?.trim() || "（駅の印なし）";
    const cut = Date.parse(t.customer_last_at ?? t.customer_turn_at);
    if (t.aix_verdict === "same") { asks.push({ conv: t.conversation_id, cut, set: "same", form: "same", writer: watchWriterOf(t.writer), ds, station }); continue; }
    const b = watchMissInput(t, d, presses.get(t.conversation_id) ?? [], vocab, { turnsAt: turnsAt.get(t.conversation_id) ?? [] });
    if (!b) continue;
    const m = aixMissLayerOf(b.input);
    const key = `${m.directionSub}→${m.firstAix ?? "-"}`;
    missShape.set(key, (missShape.get(key) ?? 0) + 1);
    if (m.directionSub.startsWith("skip") && m.firstAix === "property_check_result") asks.push({ conv: t.conversation_id, cut, set: "skip", form: m.directionSub, writer: b.writer, ds, station });
  }
  console.log(`ブレイン 見積書の番 ${mine.length}（same ${mine.filter((t) => t.aix_verdict === "same").length}・外れ ${mine.filter((t) => t.aix_verdict !== "same").length}）・判断 ${decisions.size}・組 skip ${asks.filter((p) => p.set === "skip").length}（${["skip", "skip_back", "skip_quiet"].map((f) => `${f} ${asks.filter((p) => p.form === f).length}`).join("・")}）・same ${asks.filter((p) => p.set === "same").length}`);
  console.log(`  外れの形（形→実際の最初の AIX・多い順に10）: ${[...missShape].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, v]) => `${k} ${v}`).join("・")}`);
  return asks;
}

/** 竹内さんの全部の記録の組（費用の番の最初の 見積書／物件確認した） */
async function fullRecordAsks(dir: string): Promise<Ask[]> {
  const read = (f: string): unknown[] => readFileSync(join(dir, f), "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l) as unknown);
  type FT = { conv: string; n: number; at: string; scope?: string; act: string; signal?: unknown; scene?: unknown; station?: string | null };
  type FO = { conv: string; n: number; near72?: { next?: NearAct[] } };
  type First = NonNullable<ReturnType<typeof firstEstimateCheckOf>>;
  const turns = read("turns.jsonl") as FT[];
  const outs = new Map((read("turn-outcomes.jsonl") as FO[]).map((o) => [`${o.conv}#${o.n}`, o] as const));
  const cost = turns.filter((t) => t.scope === "in" && isCostTurn(t) && t.conv !== YUMA_CONV.slice(0, 8));
  const picked = cost.map((t) => ({ t, first: firstEstimateCheckOf(t.act, outs.get(`${t.conv}#${t.n}`)?.near72?.next) })).filter((x): x is { t: FT; first: First } => !!x.first);
  console.log(`竹内さんの全部の記録: 番 ${turns.length}・費用の番（範囲の中）${cost.length}・72時間に見積書か物件確認したがある ${picked.length}（物件確認した が先 ${picked.filter((x) => x.first.aix === "property_check_result").length}・見積書が先 ${picked.filter((x) => x.first.aix === "estimate_sheet").length}）`);
  const prefixes = [...new Set(picked.map((x) => x.t.conv))];
  const full = new Map<string, string[]>();
  for (let i = 0; i < prefixes.length; i += 20) {
    const chunk = prefixes.slice(i, i + 20);
    const { data, error } = await fetchAllRowsResult<{ id: string }>((from, to) => sb.from("conversations").select("id").or(chunk.map((p) => `id.like.${p}*`).join(",")).order("id").range(from, to), { max: 2_000, label: "conversations（頭8字から）" });
    if (error || !data) return fail(`conversations: ${error?.message}`);
    for (const r of data) { const k = r.id.slice(0, 8); const a = full.get(k) ?? []; a.push(r.id); full.set(k, a); }
  }
  const ambiguous = prefixes.filter((p) => (full.get(p) ?? []).length !== 1);
  console.log(`  会話の頭8字 ${prefixes.length}・1つに決まらない頭 ${ambiguous.length}（数えない）`);
  const hb = (h: number) => (h === 0 ? "その番に AIX" : h <= 6 ? "6時間までに AIX" : h <= 24 ? "24時間までに AIX" : "72時間までに AIX");
  return picked.filter((x) => (full.get(x.t.conv) ?? []).length === 1).map((x) => ({
    conv: (full.get(x.t.conv) ?? [""])[0], cut: Date.parse(x.t.at) - 5_000, set: x.first.aix === "property_check_result" ? "skip" as const : "same" as const,
    form: `${x.t.act.startsWith("aix:") ? "AIX" : x.t.act}→${hb(x.first.h)}`, writer: "竹内さん" as const, ds: "-", station: x.t.station ?? "（駅なし）",
  }));
}

async function main() {
  const h = new Date(Date.now() + 9 * 3_600_000).getUTCHours();
  if (!FORCE_DAY && h >= 8 && h < 22) { console.log(`昼（JST ${h}時）は読まない（夜 22〜8時・--force-day で外す）`); return; }
  const asks = FULL_DIR ? await fullRecordAsks(FULL_DIR) : await watchAsks();
  const { recs, samples, unreadable } = await replay(asks.filter((a) => a.conv !== YUMA_CONV));
  report(recs, samples, unreadable, FULL_DIR
    ? { title: "竹内さんの全部の記録（費用の番・最初の見積書／物件確認した）", skip: "確認が先", same: "見積書が先" }
    : { title: "見張り（ブレインが見積書を出した番）", skip: "skip", same: "same" });
  if (JSON_OUT) {
    writeFileSync(JSON_OUT, recs.map((r) => JSON.stringify({ ...r, at: new Date(r.at).toISOString() })).join("\n") + "\n", "utf8");
    console.log(`\n番ごとの印 ${recs.length}行 → ${JSON_OUT}（会話の頭8字と印だけ・本文と物件名なし）`);
  }
}
main().catch((e) => fail(e instanceof Error ? e.message : String(e)));
