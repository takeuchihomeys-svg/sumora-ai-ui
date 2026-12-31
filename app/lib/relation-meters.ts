// app/lib/relation-meters.ts — お客様ごとの関係の地図の ②信頼 と ④打った手と効き（台帳 #878・数え方は作業員L・2026-11-30）
//   純関数・LLM なし・DB なし。まだどこにも配線していない（ブレインへの1行は #878 ④ で既定 off・段階で読む・印付きにしてから）。
//   重みは付けない＝「高い・低い」を決めない。数（守った約束・返事の速さ・深い質問・手の後の反応）だけを出し、
//   重みは deal_outcomes で申込に届いた合図を照らして決める（#878 ③・人の勘で決めない）。申込以降の会話には使わない（呼ぶ側で外す）。
//   材料: 行動台帳（action-ledger の entries＝約束の履行 fulfilledBy・手の後の最初の反応 customerReactionAfter）と会話の通。
//   2026-12-26 作業員W2（統括役の決め②・台帳 #878）: ④の手の反応は actionSendsOf（下）が正本。台帳 ⑦ の反応が none でも手の後にお客様の通があれば、
//   その最初の通で分け直す（返事なしの誤りだけ消す・台帳 ⑦ の決まりは変えない）。作業員A の effectStuckOf と scripts の turn-meters も同じ関数を呼ぶ。
import { staffKindOf, type LedgerEntry, type LedgerKind } from "./action-ledger";
import { analyzeSubstance, classifyCustomerResponse, type StaffTurn } from "./reply-context";

export type MeterMsg = { sender: string; text?: string | null; createdAt?: string | null };
const ms = (s: string | null | undefined) => (s ? Date.parse(s) : NaN);
const median = (xs: number[]): number | null => { if (!xs.length) return null; const a = [...xs].sort((x, y) => x - y); const m = a.length >> 1; return a.length % 2 ? a[m] : Math.round((a[m - 1] + a[m]) / 2); };

/** 約束の種類（行動台帳で promised になり、同じ系の done で果たされる物） */
export const PROMISE_KINDS: ReadonlySet<LedgerKind> = new Set<LedgerKind>(["pickup_declared", "confirmation_promised", "estimate_declared"]);
/** 約束を果たすまでの目安（これを超えて果たした＝遅れ・果たさないまま超えた＝期日過ぎ）。数え方の線で、重みではない */
export const PROMISE_DUE_MS = 3 * 86_400_000;
/** 深い質問の話題（決める前に聞く事）。数えるのは「どの話題まで聞いてきたか」だけ */
export const DEEP_TOPICS: ReadonlyArray<{ key: string; ja: string; re: RegExp }> = [
  { key: "cost", ja: "費用", re: /初期費用|費用|見積|敷金|礼金|仲介手数料|総額/ },
  { key: "screening", ja: "審査", re: /審査|保証会社|保証人|在籍確認/ },
  { key: "contract", ja: "契約", re: /契約|更新料|解約|違約金/ },
  { key: "move_in", ja: "入居日", re: /入居(?:日|可能日|時期)|いつから住め|鍵(?:の)?(?:受け渡し|渡し)/ },
  { key: "viewing", ja: "内覧", re: /内覧|内見|見学/ },
  // 2026-11-30 照らし（a59bedf9）: 「申し込み中の所は」は物件の状態で、申込の問いではない
  { key: "apply", ja: "申込", re: /(?:申込|申し込み|申し込む)(?!中|が入|済)/ },
];
/** 2026-11-30 照らし（7d5c6008）: お客様の催促（返事を待たせた合図）。信頼の数の取りこぼしだった */
export const CHASE_RE = /(?:ご)?(?:返答|返信|連絡|お返事)(?:は)?まだ|まだ(?:でしょうか|ですか)|どうなりました(?:か|でしょうか)|(?:その後|あれから)(?:いかが|どう)/;
/** 同じ種類の約束・手をまとめる窓（1回の宣言・1回の送りが2行に割れていた 72dd34a6・bfde8950） */
export const SAME_ACT_MS = 30 * 60_000;
const isQuestion = (t: string) => /[?？]|ですか|ますか|でしょうか|教えて/.test(t);

export type TrustMeter = {
  promises: { kept: number; late: number; overdue: number; open: number };
  /** 新着を見張る約束（出次第お送り）＝期日の無い約束。果たした数・待っている数だけ */
  watch: { kept: number; open: number };
  /** お客様の催促の通の数 */
  chases: number;
  /** こちらの通の後、お客様が返すまでの分（直近10回の中央値） */
  replyMedianMin: number | null; replyN: number;
  /** 深い質問の話題（出た順） */
  deepTopics: string[];
};
export function trustMeterOf(i: { entries: readonly LedgerEntry[]; msgs: readonly MeterMsg[]; nowMs: number }): TrustMeter {
  const promises = { kept: 0, late: 0, overdue: 0, open: 0 }, watch = { kept: 0, open: 0 };
  const lastOfKind = new Map<string, number>();
  for (const e of i.entries) {
    if (e.status !== "promised" || !PROMISE_KINDS.has(e.kind)) continue;
    const t = ms(e.at);
    if (!Number.isFinite(t)) continue;
    const prev = lastOfKind.get(e.kind); lastOfKind.set(e.kind, t);
    if (prev != null && t - prev <= SAME_ACT_MS) continue; // 同じ約束の言い直し
    const done = e.fulfilledBy != null ? i.entries[e.fulfilledBy] : null;
    // 2026-11-30 照らし（bfde8950）: 新着を見張る約束は期日が無い＝遅れ・期日過ぎに数えない
    if (e.kind === "pickup_declared" && (e.detail.watch || e.detail.pickupKind === "new_arrival")) { if (done) watch.kept++; else watch.open++; continue; }
    if (done) { const d = ms(done.at); if (Number.isFinite(d) && d - t > PROMISE_DUE_MS) promises.late++; else promises.kept++; continue; }
    if (i.nowMs - t > PROMISE_DUE_MS) promises.overdue++; else promises.open++;
  }
  const msgs = [...i.msgs].filter((m) => Number.isFinite(ms(m.createdAt))).sort((a, b) => ms(a.createdAt) - ms(b.createdAt));
  const gaps: number[] = [];
  for (let k = 0; k < msgs.length; k++) {
    if (msgs[k].sender === "customer") continue;
    if (k + 1 < msgs.length && msgs[k + 1].sender !== "customer") continue; // こちらの続く通は最後の1通から
    const nx = msgs.slice(k + 1).find((m) => m.sender === "customer");
    if (nx) gaps.push(Math.round((ms(nx.createdAt) - ms(msgs[k].createdAt)) / 60_000));
  }
  const recent = gaps.slice(-10);
  const deepTopics: string[] = [];
  for (const m of msgs) {
    if (m.sender !== "customer") continue;
    const t = m.text ?? "";
    if (!isQuestion(t)) continue;
    for (const d of DEEP_TOPICS) if (d.re.test(t) && !deepTopics.includes(d.ja)) deepTopics.push(d.ja);
  }
  const chases = msgs.filter((m) => m.sender === "customer" && CHASE_RE.test(m.text ?? "")).length;
  return { promises, watch, chases, replyMedianMin: median(recent), replyN: recent.length, deepTopics };
}

/** 打った手（行動台帳の done）。並びは出す順 */
export const ACTION_KINDS: ReadonlyArray<{ kind: LedgerKind; ja: string }> = [
  { kind: "properties_sent", ja: "物件を送った" }, { kind: "estimate_sent", ja: "見積を送った" },
  { kind: "viewing_invited", ja: "内覧に誘った" }, { kind: "meeting_place_sent", ja: "待ち合わせを送った" },
  { kind: "confirmation_reported", ja: "確認の結果を伝えた" }, { kind: "cost_explained", ja: "費用を説明した" },
  { kind: "guarantor_explained", ja: "保証会社を案内した" },
];
/** 手の後の最初の反応の分け（分けるだけ・重みではない） */
export function reactionGroupOf(r: string | null | undefined): "進んだ" | "止まった" | "返事なし" | "その他" {
  if (!r || r === "none") return "返事なし";
  if (r === "positive" || r === "question" || r === "answer") return "進んだ";
  if (r === "concern" || r === "decline" || r === "property_pass") return "止まった";
  return "その他";
}

/** お客様の通（時刻順・本文は手の反応の分け直しにだけ使う・返さない） */
type CustMsg = { t: number; text: string };
const customerMsgsOf = (msgs: readonly MeterMsg[]): CustMsg[] =>
  msgs.filter((m) => m.sender === "customer" && Number.isFinite(ms(m.createdAt))).map((m) => ({ t: ms(m.createdAt), text: m.text ?? "" })).sort((a, b) => a.t - b.t);
/**
 * ④ 手1つの反応（2026-12-26 作業員W2・台帳 #878・統括役の決め②「返事なしの誤りだけ消す」）:
 *   台帳 ⑦ の customerReactionAfter はそのまま読む。none でも手の後にお客様の通があれば、その最初の通を ⑦ と同じ分け方
 *   （analyzeSubstance → classifyCustomerResponse・手の種類は staffKindOf）でこの手への反応にする＝間にスタッフの別の通があっても。
 *   近い過去の番の表（979番）で none の 971 が全部「お客様の通の前にスタッフの別の通（手から3分より後）」だった。本番のお客様の1会話で見た 10件は、
 *   間の通の多くが同じ AIX の続きの通（送ってから2〜5分・台帳の窓 3分の外）。⑦ は「最後のスタッフの通への反応」の決まりで返信の材料にはそれで良いが、
 *   ④は「手への反応」を数える＝目的が違う。⑦ の決まりは変えない（メーターの側で数え直す）。お客様の通がまだ無い手だけが返事なし（none）
 */
function reactionWith(e: LedgerEntry, cust: readonly CustMsg[]): string {
  const r = e.customerReactionAfter;
  if (r && r !== "none") return r;
  const t = ms(e.at);
  const c = Number.isFinite(t) ? cust.find((x) => x.t > t) : undefined;
  if (!c) return "none";
  const staffTurn: StaffTurn = { kind: staffKindOf(e) ?? "other", source: "ledger", evidence: e.evidence };
  return classifyCustomerResponse(analyzeSubstance(c.text, undefined, { staffAskedQuestion: e.kind === "question_asked" }), staffTurn).kind;
}
export type ActionSend = { e: LedgerEntry; atMs: number; reaction: string; group: ReturnType<typeof reactionGroupOf> };
// 2026-11-30 照らし（bfde8950・72dd34a6）: 間にお客様の通が無い同じ種類の手は1回の送り（反応は後の方）
function sendsWith(entries: readonly LedgerEntry[], kind: LedgerKind, cust: readonly CustMsg[]): ActionSend[] {
  const all = entries.filter((e) => e.kind === kind && e.status === "done" && Number.isFinite(ms(e.at))).sort((x, y) => ms(x.at) - ms(y.at));
  const es = all.filter((e, k) => { const nx = all[k + 1]; return !nx || cust.some((c) => c.t > ms(e.at) && c.t <= ms(nx.at)); });
  return es.map((e) => { const reaction = reactionWith(e, cust); return { e, atMs: ms(e.at), reaction, group: reactionGroupOf(reaction) }; });
}
/** ④ の数え方の正本: 種類 kind の打った手を送りにまとめ、送りごとの反応と分けを付ける（時刻順）。actionEffectOf・作業員A の effectStuckOf・scripts/lib/turn-meters が呼ぶ */
export function actionSendsOf(i: { entries: readonly LedgerEntry[]; msgs: readonly MeterMsg[]; kind: LedgerKind }): ActionSend[] {
  return sendsWith(i.entries, i.kind, customerMsgsOf(i.msgs));
}

export type ActionEffectRow = { kind: LedgerKind; ja: string; n: number; moved: number; stopped: number; silent: number; other: number; replyMedianMin: number | null };
export function actionEffectOf(i: { entries: readonly LedgerEntry[]; msgs: readonly MeterMsg[] }): ActionEffectRow[] {
  const cust = customerMsgsOf(i.msgs);
  const out: ActionEffectRow[] = [];
  for (const a of ACTION_KINDS) {
    const es = sendsWith(i.entries, a.kind, cust);
    if (!es.length) continue;
    const row: ActionEffectRow = { kind: a.kind, ja: a.ja, n: es.length, moved: 0, stopped: 0, silent: 0, other: 0, replyMedianMin: null };
    const gaps: number[] = [];
    for (const s of es) {
      const g = s.group;
      if (g === "進んだ") row.moved++; else if (g === "止まった") row.stopped++; else if (g === "返事なし") row.silent++; else row.other++;
      if (g !== "返事なし") { const nx = cust.find((c) => c.t > s.atMs); if (nx != null) gaps.push(Math.round((nx.t - s.atMs) / 60_000)); }
    }
    row.replyMedianMin = median(gaps);
    out.push(row);
  }
  return out;
}

const minJa = (m: number | null) => (m == null ? "不明" : m < 60 ? `${m}分` : m < 1440 ? `${Math.round(m / 60)}時間` : `${Math.round(m / 1440)}日`);
/** 事実の1行（何をするかは書かない）。数が無ければ空 */
export function relationMeterLine(t: TrustMeter, fx: readonly ActionEffectRow[]): string {
  const p = t.promises;
  const parts: string[] = [];
  if (p.kept + p.late + p.overdue + p.open) parts.push(`約束: 守った${p.kept}・遅れ${p.late}・期日過ぎ${p.overdue}・まだ${p.open}`);
  if (t.watch.kept + t.watch.open) parts.push(`新着の見張りの約束: 送った${t.watch.kept}・待っている${t.watch.open}`);
  if (t.chases) parts.push(`お客様の催促: ${t.chases}回`);
  if (t.replyN) parts.push(`返事の速さ: 中央${minJa(t.replyMedianMin)}（直近${t.replyN}回）`);
  if (t.deepTopics.length) parts.push(`聞いてきた話題: ${t.deepTopics.join("・")}`);
  if (fx.length) parts.push(`手の後の反応: ${fx.map((r) => `${r.ja}${r.n}回（進んだ${r.moved}・止まった${r.stopped}・返事なし${r.silent}${r.other ? `・その他${r.other}` : ""}）`).join("／")}`);
  return parts.length ? `【関係の数（事実だけ）】${parts.join("｜")}` : "";
}
