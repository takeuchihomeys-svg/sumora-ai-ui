// scripts/audit-builtoff-eff.ts — 印はあるのに試験で1度も立っていないスイッチの「効く問題」を、試験の写し（problems.json）に
//   brain-core と同じ純関数を当てて探す（読むだけ・LLM なし・DB なし・個人の情報は出さない＝問題の id と場面の型だけ）
//
// 2026-12-01 作業員C（試験の問題係・統括役の頼み①）: 作業員A の built_off の分け「①なし・印あり 7」
//   （CONDUCTOR_EXCHANGE_LEDGER_BRAIN・CONDUCTOR_EXCHANGE_LEDGER・BRAIN_MESSAGE_PLAN・VIEWED_STATE_LINE・UNANSWERED_ASKS_LINE・
//    VACATE_VIEWING_HOLD_FIRST・MOVE_IN_GENERAL_QUESTION_LINE）は、全作業ツリーの答案（results/*.jsonl）で印が1度も無かった（on で流していない）。
//   答案で探せないので、brain-core が1行を足す条件を写しの会話・台帳に当てて「on にしたら1行が出るはずの問題」を出す＝SWITCH_REACH.eff の案。
//   ⚠ brain-core の中の値（customer-state の物件名・地図の駅・入口の統括が動くか）は写しから作れない物がある＝近い計算（approx の欄に書く）。
//   使い方: npx tsx scripts/audit-builtoff-eff.ts [--problems=<problems.json>] [--json]
import { readFileSync } from "fs";
import { moveInGeneralQuestionLine } from "../app/lib/move-in-general-question";
import { unansweredAsks, unansweredLine, customerAsksOf } from "../app/lib/unanswered-asks";
import { openPromises, PROMISE_READ_KIND_JA } from "../app/lib/promise-read";
import { buildExchangeLedger, exchangeLedgerLine } from "../app/lib/exchange-ledger";
import { viewedStateLine } from "../app/lib/viewed-state-line";
import { vacateViewingHoldFirstLine, holdNgNamesFrom } from "../app/lib/week-scene-materials";
import { buildActionLedger } from "../app/lib/action-ledger";
import { buildSentConfirmedNote } from "../app/lib/sent-confirmed";
import { isViewingConfirmedAck } from "../app/lib/viewing-confirmed-ack";
import { analyzeSubstance } from "../app/lib/reply-context";
import { closedThanksLine, layoutAskLine, farOtherFirstLine, guarantorWordingLine } from "../app/lib/decisions-1103";

type Ctx = { s: string; t: string | null; aix?: boolean; ago: number; q?: unknown; img?: unknown };
type LRow = { ago: number; row: Record<string, unknown> };
type Prob = { id: string; type: string; at: string; customer: string; context: Ctx[]; ledger?: Record<string, LRow[]> | null };

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const file = arg("problems") ?? "scripts/brain-exam/problems.json";
const probs = JSON.parse(readFileSync(file, "utf8")) as Prob[];

/** 1問の会話（新しい順）・AIX の行・番の時刻 */
function sceneOf(p: Prob) {
  const atMs = Date.parse(p.at);
  const msgs = p.context.map((m) => ({ sender: m.s === "customer" ? "customer" : "staff", text: m.t ?? "", created_at: new Date(atMs - m.ago * 60_000).toISOString(), is_aix_generated: !!m.aix, quoted: !!m.q }))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const aix = (p.ledger?.aix_usage_logs ?? []).map((r) => r.row).filter((r) => !!r.aix_type)
    .map((r) => ({ aix_type: String(r.aix_type), created_at: String(r.created_at), sent_at: (r.sent_at as string | null) ?? null, check_pattern: (r.check_pattern as string | null) ?? null, line_message_id: (r.line_message_id as string | null) ?? null, property_names: (r.property_names as string[] | null) ?? null }))
    .filter((r) => Date.parse(r.sent_at ?? r.created_at) <= atMs);
  return { atMs, msgs, aix };
}

type Hit = { sw: string; ids: string[]; approx?: string };
const hits: Record<string, string[]> = {};
const add = (sw: string, id: string) => { (hits[sw] ??= []).push(id); };

for (const p of probs) {
  const { atMs, msgs, aix } = sceneOf(p);
  const turnAt = (msgs[0]?.created_at ? Date.parse(msgs[0].created_at) : atMs) + 1;
  // MOVE_IN_GENERAL_QUESTION_LINE: 番の文（連投の先頭の引用も）。物件名（customer-state）は写しに無い＝渡さない
  const lead: typeof msgs = []; for (const m of msgs) { if (m.sender !== "customer") break; lead.push(m); }
  if (moveInGeneralQuestionLine({ text: p.customer, quoted: lead.some((m) => m.quoted) })) add("MOVE_IN_GENERAL_QUESTION_LINE", p.id);
  // UNANSWERED_ASKS_LINE: brain-core と同じ（問いと約束 7日）
  try {
    const asks = unansweredAsks({ msgs, aix, nowMs: turnAt });
    const proms = openPromises({ msgs, aix, nowMs: turnAt, days: 7 } as never).map((x) => ({ kindJa: PROMISE_READ_KIND_JA[x.kind], sentence: x.sentence, at: x.at, overdue: !x.waiting && x.elapsedH > 24 }));
    if (unansweredLine(asks, proms)) add("UNANSWERED_ASKS_LINE", p.id);
  } catch { /* 読めない問題は数えない */ }
  // CONDUCTOR_EXCHANGE_LEDGER(_BRAIN): 照らし合わせの残りの1行（ブレインの側は UNANSWERED_ASKS_LINE が off の時の形）
  try {
    const line = exchangeLedgerLine(buildExchangeLedger({ msgs: msgs as never, aix: aix as never, nowMs: turnAt }));
    if (line) { add("CONDUCTOR_EXCHANGE_LEDGER_BRAIN", p.id); add("CONDUCTOR_EXCHANGE_LEDGER", p.id); }
  } catch { /* */ }
  // BRAIN_MESSAGE_PLAN: 指示文の欄（全問で出る）。部品が2つ以上の番（お客様の今の番の問いが2つ以上）を効く問題の案にする
  if (customerAsksOf(p.customer, p.at).length >= 2) add("BRAIN_MESSAGE_PLAN", p.id);
  // 行動台帳（内覧の約束・内覧済み）
  try {
    const led = buildActionLedger({
      recentAixRows: (p.ledger?.aix_usage_logs ?? []).map((r) => r.row).filter((r) => Date.parse(String(r.sent_at ?? r.created_at)) <= atMs) as never,
      messages: [...msgs].reverse().map((m) => ({ sender: m.sender, text: m.text, createdAt: m.created_at, isAix: m.is_aix_generated, lineMessageId: null })) as never,
      lastCustomerAt: msgs.find((m) => m.sender === "customer")?.created_at ?? null,
      now: atMs,
    } as never);
    const f = led.facts;
    // VIEWED_STATE_LINE: brain-core は地図の駅が viewed の時だけ＝ここでは「内覧済み（内覧のお礼）が台帳にある」で近似
    if (f.viewingDone && viewedStateLine({ msgs, viewedAt: f.viewingDone.thankedAt, nowMs: atMs })) add("VIEWED_STATE_LINE", p.id);
    // VACATE_VIEWING_HOLD_FIRST: 内覧の約束が7日以内・その場所が送った退去予定の部屋
    const sent = (p.ledger?.sent_properties ?? []).map((r) => r.row);
    const props = sent.map((r) => ({ name: `${r.property_name ?? ""} ${r.room_no ?? ""}`.trim(), vacating: r.recruitment_status === "move_out_planned" || /退去予定/.test(String(r.sheet_vacancy ?? "")) }));
    if (props.some((x) => x.vacating) && vacateViewingHoldFirstLine({ appointment: f.viewingAppointment, props, nowMs: atMs, holdNgNames: holdNgNamesFrom(msgs.filter((m) => m.sender !== "customer").map((m) => m.text), props) })) add("VACATE_VIEWING_HOLD_FIRST", p.id);
    // 2026-12-01 作業員C（統括役の頼み②・作業員L の built_off）: SENT_CONFIRMED_NOTE（送った物件の確認済みの1行）
    if (buildSentConfirmedNote(led.entries as never, atMs)) add("SENT_CONFIRMED_NOTE", p.id);
    // VIEWING_CONFIRMED_ACK_WAIT: 内覧が決まった後の了承だけの番（brain-core と同じ判定）
    if (msgs[0]?.sender === "customer") {
      const lastStaff = msgs.find((m) => m.sender !== "customer" && !!m.text.trim() && !/^\s*\[(?:画像|動画|スタンプ|ファイル)\]\s*$/.test(m.text))?.text ?? null;
      const ackOnly = !!p.customer.trim() && analyzeSubstance(p.customer, [p.customer]).isAckOnly;
      if (isViewingConfirmedAck({ viewingConfirmed: f.viewingFlow?.stage === "confirmed" || !!f.viewingAppointment, customerTurnText: p.customer, customerAckOnly: ackOnly, lastStaffText: lastStaff })) add("VIEWING_CONFIRMED_ACK_WAIT", p.id);
    }
  } catch (e) { if (process.argv.includes("--debug")) console.warn(p.id, String(e).slice(0, 120)); }
  // 竹内さんの決定 No.15・17・19・20 の1行（brain-core と同じ: お客様の番の文と直前のこちらの文字の通）
  if (msgs[0]?.sender === "customer") {
    const lastStaffTxt = msgs.find((m) => m.sender !== "customer" && !!m.text.trim())?.text ?? null;
    if (closedThanksLine(p.customer, lastStaffTxt)) add("BRAIN_CLOSED_THANKS_NO_REPLY", p.id);
    if (layoutAskLine(p.customer)) add("BRAIN_LAYOUT_ASK_TEMPORARY", p.id);
    if (farOtherFirstLine(p.customer)) add("BRAIN_FAR_OTHER_FIRST", p.id);
    if (guarantorWordingLine(p.customer)) add("BRAIN_GUARANTOR_WORDING", p.id);
  }
  // SITUATION_TIMELINE_WIDE: 窓（20通）の外にもお客様の発言がある番（試験はテストの会話に写した通だけ＝写しの30通まで）
  if (p.context.filter((m) => m.s === "customer").length > p.context.slice(-20).filter((m) => m.s === "customer").length) add("SITUATION_TIMELINE_WIDE", p.id);
}

const APPROX: Record<string, string> = {
  MOVE_IN_GENERAL_QUESTION_LINE: "物件名（customer-state）を渡していない＝物件名だけで指す番は多めに出る",
  UNANSWERED_ASKS_LINE: "brain-core と同じ計算（窓は写しの30通）",
  CONDUCTOR_EXCHANGE_LEDGER_BRAIN: "UNANSWERED_ASKS_LINE が off の時の形",
  CONDUCTOR_EXCHANGE_LEDGER: "入口の統括が動く番だけ（写しでは見えない）",
  BRAIN_MESSAGE_PLAN: "指示文の欄＝全問に入る。今の番の問いが2つ以上の番を案に",
  VIEWED_STATE_LINE: "地図の駅 viewed を「台帳の内覧済み」で近似",
  VACATE_VIEWING_HOLD_FIRST: "写しの sent_properties の recruitment_status（sheet_vacancy は写しに無い）",
  SENT_CONFIRMED_NOTE: "台帳は写しの会話と AIX の行だけ（sent_facts は渡さない）",
  VIEWING_CONFIRMED_ACK_WAIT: "brain-core と同じ判定",
  BRAIN_CLOSED_THANKS_NO_REPLY: "brain-core と同じ判定",
  BRAIN_LAYOUT_ASK_TEMPORARY: "brain-core と同じ判定",
  BRAIN_FAR_OTHER_FIRST: "brain-core と同じ判定",
  BRAIN_GUARANTOR_WORDING: "brain-core と同じ判定",
  SITUATION_TIMELINE_WIDE: "窓の数（20通）は近似",
};
const out: Hit[] = Object.keys(APPROX).map((sw) => ({ sw, ids: hits[sw] ?? [], approx: APPROX[sw] }));
const typeOf = new Map(probs.map((p) => [p.id, p.type]));
if (process.argv.includes("--json")) console.log(JSON.stringify(out, null, 1));
else {
  console.log(`問題 ${probs.length}（${file}）`);
  for (const h of out) {
    const byType = new Map<string, number>(); for (const id of h.ids) byType.set(typeOf.get(id) ?? "?", (byType.get(typeOf.get(id) ?? "?") ?? 0) + 1);
    console.log(`\n■ ${h.sw}: ${h.ids.length}問（${h.approx}）\n  型: ${[...byType].sort((a, b) => b[1] - a[1]).map(([t, n]) => `${t} ${n}`).join("・")}\n  ${h.ids.join(",")}`);
  }
}
