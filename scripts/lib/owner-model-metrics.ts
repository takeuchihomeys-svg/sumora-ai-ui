// scripts/lib/owner-model-metrics.ts — 竹内さんの考えの当たりの物差し2本（#1600・純関数＋軽い読み・LLM なし）
//
// 2026-12-24 作業員W1（統括役の決め 12/24 17時台「2本とも作る・書く所は self-improve の reply_match の所・朝の報告の 2. 外れ に1行・形は案の通り・
//   おすすめを付けた問い・付けない問いを分けて出す」・竹内さんの決め KB 20a19fea・6241d4b1・台帳 #1600・#1608）。
//   PDCA の段（竹内さんの決め KB d746ec63）: 2本とも C（確かめ）の数。朝の1行と quality_daily の detail.pdca に「C」を添える。
//   ① owner_model:question_hit … 14日の窓（答えの日）で、聞く前に ai_verdict に「予想:」を書き、統括役が owner_verdict（当たり／外れ:軸／外れ:原則／はみ出し）を付けた問いの当たり率。
//        はみ出しも分母に入れる（scripts/lib/takeuchi-model.ts の questionHitRate と同じ数え方）。4つ以外の owner_verdict は数えずに badVerdict へ。
//        おすすめあり＝recommended が空でない か options に「おすすめ」がある（60日の問いでは options の印は全部 recommended にもあった）。
//        おすすめなし＝統括役が 12/25 から3問に1問、予想は ai_verdict に書いたまま竹内さんには見せずに聞く問い（見せない当たり率）。
//        答えの数え方は isOwnerAnswered（status='answered' かつ answer が空でない かつ answered_at がある）。ai_verdict の後ろの注も読む（parseVerdictText）
//   ② owner_model:takeuchi_turn … 竹内さん本人の番の14日の窓。一手＝返信と AIX の組の本当の一致で数えた番（growth:combo:本当の一致・comboNetOf の judged）、
//        文＝見張りの判定 same／same_meaning（na と未判定は分母に入れない・reply_match と同じ・試しの会話は外す）、両方＝両方で数えた番のうち両方当たった割合。どれも SE（pt）付き。
//        組の数え（combo-daily の readWatchTurns）は判定のある番だけを拾うので、一手の番は文の番の中にある（両方の番の鍵は会話の頭8字＋customer_turn_at で同じ列）
//   12/24 の実物: 1日の reply_match（竹内さん）は 12/10〜23 の14日のうち7日が0番・残りも1〜7番（12/10 の13番だけ10以上・quality_daily）＝読めない日が続いていた。
//   窓の物差しで読めるようにし、見張りは流れの点検の owner_turn_metric_readable（n<10 が3日続いたら赤）
import type { SupabaseClient } from "@supabase/supabase-js";
import { parseVerdictText, isOwnerAnswered } from "../../app/lib/second-takeuchi-records";
import { OWNER_VERDICTS } from "./takeuchi-model";
import { isTestConversation } from "../../app/lib/test-conversations";
import { fetchAllRows } from "./fetch-all-rows";

export const OWNER_MODEL_WINDOW_DAYS = 14;
export const OWNER_MODEL_TARGET = 90;
/** PDCA の段（KB d746ec63）: 2本とも C＝確かめ */
export const OWNER_MODEL_PDCA = { stage: "C", word: "確かめ" } as const;
const D = 86_400_000;

export type RateSe = { n: number; hit: number; rate: number | null; se: number | null };
/** 割合（%・1桁）と標準誤差（pt・1桁） */
export function rateSe(hit: number, n: number): RateSe {
  if (!n) return { n: 0, hit: 0, rate: null, se: null };
  const p = hit / n;
  return { n, hit, rate: Math.round(p * 1000) / 10, se: Math.round(Math.sqrt((p * (1 - p)) / n) * 1000) / 10 };
}

export type OwnerQRow = { recommended?: string | null; options?: unknown; ai_verdict?: string | null; owner_verdict?: string | null; answered_at?: string | null; status?: string | null; answer?: string | null };
export type QuestionHit = RateSe & { miss: { axis: number; principle: number }; outside: number };
/** delegated＝竹内さんが「推奨で（オススメで）」と任せた問い（owner_verdict「任せた」・KB 7349b51e: 当たりの数には入れない＝分母にも入れない・形の誤りでもない）。前の版の行は無い＝0 */
export type QuestionHitMetric = { all: QuestionHit; withRec: QuestionHit; noRec: QuestionHit; pending: number; unparsed: number; badVerdict: number; delegated?: number };
/** 竹内さんが任せた問いの印（KB 7349b51e・2026-12-28 統括役 #2009）。OWNER_VERDICTS の4つとは別に数える */
export const OWNER_VERDICT_DELEGATED = "任せた";
/** おすすめを見せて聞いた問いか（recommended が空でない・または選択肢に「おすすめ」「オススメ」の印）。
 *  2026-12-28 統括役（#2009）: 12/28 13時台の決め（KB 7349b51e）から選択肢の印はカタカナの「（オススメ）」＝ひらがなだけを見ると、
 *  recommended を空にして選択肢だけに印を付けた問いを「おすすめなし」に数えてしまう。「推奨」は見ない（○×の決まった2つは推奨なしの問いにも付いていた＝見せていない） */
export function askedWithRecommendation(r: Pick<OwnerQRow, "recommended" | "options">): boolean {
  if (String(r.recommended ?? "").trim()) return true;
  try { return /おすすめ|オススメ/.test(typeof r.options === "string" ? r.options : JSON.stringify(r.options ?? "")); } catch { return false; }
}
/** ① 問いの当たり率（答えの日が [fromMs, toMs) の竹内さんの答え） */
export function questionHitMetric(rows: ReadonlyArray<OwnerQRow>, fromMs: number, toMs: number): QuestionHitMetric {
  const mk = () => ({ n: 0, hit: 0, miss: { axis: 0, principle: 0 }, outside: 0 });
  const acc = { all: mk(), withRec: mk(), noRec: mk() };
  let pending = 0, unparsed = 0, badVerdict = 0, delegated = 0;
  for (const r of rows) {
    if (!isOwnerAnswered(r)) continue;
    const at = Date.parse(String(r.answered_at));
    if (!(at >= fromMs && at < toMs)) continue;
    if (!parseVerdictText(r.ai_verdict)) { if (String(r.ai_verdict ?? "").trim()) unparsed++; continue; }
    const ov = String(r.owner_verdict ?? "").trim();
    if (!ov) { pending++; continue; }
    if (ov === OWNER_VERDICT_DELEGATED) { delegated++; continue; }
    if (!(OWNER_VERDICTS as string[]).includes(ov)) { badVerdict++; continue; }
    for (const a of [acc.all, askedWithRecommendation(r) ? acc.withRec : acc.noRec]) {
      a.n++;
      if (ov === "当たり") a.hit++;
      else if (ov === "外れ:軸") a.miss.axis++;
      else if (ov === "外れ:原則") a.miss.principle++;
      else a.outside++;
    }
  }
  const fin = (a: ReturnType<typeof mk>): QuestionHit => ({ ...rateSe(a.hit, a.n), miss: a.miss, outside: a.outside });
  return { all: fin(acc.all), withRec: fin(acc.withRec), noRec: fin(acc.noRec), pending, unparsed, badVerdict, delegated };
}

export type TurnMove = { conv: string; at: string; hit: boolean };
export type TurnText = { conv: string; at: string; verdict: string | null };
export type TakeuchiTurnMetric = { move: RateSe; text: RateSe; both: RateSe };
const TEXT_HIT = new Set(["same", "same_meaning"]);
/** 番の鍵: 会話の頭8字＋お客様の番の時刻（ms）。組の数え（combo-daily）は line_watch_turns の customer_turn_at をそのまま持つので、時刻はそろう */
const turnKey = (conv: string, at: string) => `${conv.slice(0, 8)}|${Date.parse(at)}`;
/** ② 竹内さん本人の番（一手＝組の本当の一致で数えた番・文＝見張りの判定のある番・両方＝両方で数えた番） */
export function takeuchiTurnMetric(moves: ReadonlyArray<TurnMove>, texts: ReadonlyArray<TurnText>): TakeuchiTurnMetric {
  const textHit = new Map<string, boolean>();
  for (const t of texts) if (t.verdict && t.verdict !== "na") textHit.set(turnKey(t.conv, t.at), TEXT_HIT.has(t.verdict));
  let bn = 0, bh = 0;
  for (const m of moves) {
    const th = textHit.get(turnKey(m.conv, m.at));
    if (th == null) continue;
    bn++;
    if (th && m.hit) bh++;
  }
  return { move: rateSe(moves.filter((m) => m.hit).length, moves.length), text: rateSe([...textHit.values()].filter(Boolean).length, textHit.size), both: rateSe(bh, bn) };
}

/** 前の窓との差（pt）と、2×SE（2つの SE を合わせた物）を超えたか */
export function windowDiff(cur: RateSe | null | undefined, prev: RateSe | null | undefined): { diff: number | null; mark: "🔴" | "🟢" | "" } {
  if (!cur || !prev || cur.rate == null || prev.rate == null) return { diff: null, mark: "" };
  const diff = Math.round((cur.rate - prev.rate) * 10) / 10;
  const se = Math.sqrt((cur.se ?? 0) ** 2 + (prev.se ?? 0) ** 2);
  return { diff, mark: se > 0 && Math.abs(diff) > 2 * se ? (diff < 0 ? "🔴" : "🟢") : "" };
}

const pct = (r: RateSe) => (r.rate == null ? "—" : `${r.rate}%`);
const seOf = (r: RateSe) => (r.se != null ? `・±${r.se}` : "");
const sgn = (d: { diff: number | null; mark: string }) => (d.diff == null ? "—" : `${d.diff >= 0 ? "+" : ""}${d.diff}${d.mark}`);
/** 朝の報告「2. 外れ」の1行（形は案の通り・おすすめあり／なしを分ける）。目標までの差は「両方」で見る（竹内さんとの一致90%以上を2週間保つ・12/05） */
export function ownerModelLine(o: { q: QuestionHitMetric; qPrev: QuestionHitMetric | null; turn: TakeuchiTurnMetric | null; turnPrev: { both: RateSe } | null; target?: number }): string {
  const target = o.target ?? OWNER_MODEL_TARGET;
  const q = o.q.all;
  const qPart = `問い ${pct(q)}（${q.n}問${seOf(q)}${o.q.pending ? `・採点待ち ${o.q.pending}` : ""}）〔おすすめあり ${pct(o.q.withRec)}（${o.q.withRec.n}）・なし ${pct(o.q.noRec)}（${o.q.noRec.n}）〕`;
  const t = o.turn;
  const tPart = t ? `竹内さんの番 一手 ${pct(t.move)}（${t.move.n}）・文 ${pct(t.text)}（${t.text.n}）・両方 ${pct(t.both)}（${t.both.n}番${seOf(t.both)}）` : "竹内さんの番 —（組の数えが無い）";
  const dPart = `前の14日との差 問い ${sgn(windowDiff(q, o.qPrev?.all))}・両方 ${sgn(windowDiff(t?.both, o.turnPrev?.both))}`;
  const gap = t?.both.rate != null ? Math.max(0, Math.round((target - t.both.rate) * 10) / 10) : null;
  return `- 竹内さんの考えの当たり（${OWNER_MODEL_PDCA.stage} ${OWNER_MODEL_PDCA.word}・14日）: ${qPart}｜${tPart}｜${dPart}｜目標${target}%まで${gap == null ? " —" : gap === 0 ? " 届いた" : `あと ${gap}pt`}`;
}

export type OwnerModelRow = { day: string; metric: string; scope: string; value: number | null; n: number; detail: Record<string, unknown> };
/** quality_daily に書く行（day は朝の報告の主の日・scope は問い all／竹内さんの番 takeuchi） */
export function ownerModelRows(day: string, q: QuestionHitMetric, turn: TakeuchiTurnMetric | null): OwnerModelRow[] {
  const base = { window: OWNER_MODEL_WINDOW_DAYS, pdca: OWNER_MODEL_PDCA.stage };
  const qd = (x: QuestionHit) => ({ ...base, hit: x.hit, se: x.se, miss: x.miss, outside: x.outside });
  const rows: OwnerModelRow[] = [
    { day, metric: "owner_model:question_hit", scope: "all", value: q.all.rate, n: q.all.n, detail: { ...qd(q.all), pending: q.pending, unparsed: q.unparsed, bad_verdict: q.badVerdict, delegated: q.delegated ?? 0 } },
    { day, metric: "owner_model:question_hit:with_rec", scope: "all", value: q.withRec.rate, n: q.withRec.n, detail: qd(q.withRec) },
    { day, metric: "owner_model:question_hit:no_rec", scope: "all", value: q.noRec.rate, n: q.noRec.n, detail: qd(q.noRec) },
  ];
  if (turn) rows.push(
    { day, metric: "owner_model:takeuchi_turn", scope: "takeuchi", value: turn.both.rate, n: turn.both.n, detail: { ...base, hit: turn.both.hit, se: turn.both.se, move: turn.move, text: turn.text } },
    { day, metric: "owner_model:takeuchi_turn:move", scope: "takeuchi", value: turn.move.rate, n: turn.move.n, detail: { ...base, hit: turn.move.hit, se: turn.move.se } },
    { day, metric: "owner_model:takeuchi_turn:text", scope: "takeuchi", value: turn.text.rate, n: turn.text.n, detail: { ...base, hit: turn.text.hit, se: turn.text.se } },
  );
  return rows;
}
/** quality_daily の前の窓の行（owner_model:takeuchi_turn）から両方の RateSe を戻す（無ければ null） */
export function bothFromRow(r: { value: number | string | null; n: number | null; detail?: unknown } | null | undefined): { both: RateSe } | null {
  if (!r || r.value == null || !r.n) return null;
  const d = (r.detail && typeof r.detail === "object" ? r.detail : {}) as { hit?: unknown; se?: unknown };
  const rate = Number(r.value);
  if (!Number.isFinite(rate)) return null;
  return { both: { n: r.n, hit: typeof d.hit === "number" ? d.hit : Math.round((rate / 100) * r.n), rate, se: typeof d.se === "number" ? d.se : null } };
}

// ─── 読む（朝の自己改善が使う・軽い読みだけ） ──────────────────────────────────────────────

// ── 返信の完成の目安（2026-12-24 竹内さんの決め・owner_questions e63bb2f8・台帳 #1634／#1600・PDCA の C 確かめ）──────────────
//   完成＝直近4週間（28日・主の日まで・約40番）の竹内さんとの一致（quality_daily reply_match scope=takeuchi）が 90% 以上。
//   2週間（約20番）の窓は ±9点揺れ、本当は85%でも約4割の確率で90%以上に見えるので使わない。28日は日ごとの行を番の数で重みづけする。
//   窓の番が30番未満の時は「番が少ない」と添えて判定しない（統括役の頼み 12/24 19時半）。owner_model の14日の窓（上）はそのまま
export const COMPLETION_TARGET_PCT = 90;
export const COMPLETION_WINDOW_DAYS = 28;
export const COMPLETION_MIN_N = 30;
export type ReplyCompletion = { from: string; to: string; days: number; hit: number; n: number; rate: number | null; se: number | null; state: "reached" | "not_yet" | "thin"; gapPt: number | null };
/** 28日の窓の初めの日（主の日を含めて span 日・日付の文字で数える＝読む側と数える側で同じ線） */
export function replyCompletionFrom(mainDay: string, span = COMPLETION_WINDOW_DAYS): string {
  return new Date(Date.parse(`${mainDay}T00:00:00Z`) - (span - 1) * D).toISOString().slice(0, 10);
}
/** 28日の重みづけの一致（純）。rows は日ごとの reply_match（takeuchi）の行（value は % か文字・n は番の数）。主の日の行は今の回の数で上書きして渡す */
export function replyCompletionOf(rows: ReadonlyArray<{ day: string; value: number | string | null; n: number | string | null }>, mainDay: string, span = COMPLETION_WINDOW_DAYS): ReplyCompletion {
  const from = replyCompletionFrom(mainDay, span);
  const byDay = new Map<string, { v: number; n: number }>();
  for (const r of rows) {
    if (r.day < from || r.day > mainDay || byDay.has(r.day)) continue;
    const n = Number(r.n ?? 0), v = r.value == null || r.value === "" ? NaN : Number(r.value);
    if (n > 0 && Number.isFinite(v)) byDay.set(r.day, { v, n });
  }
  let hit = 0, n = 0;
  for (const x of byDay.values()) { hit += (x.v / 100) * x.n; n += x.n; }
  const rs = rateSe(Math.round(hit), n);
  const rate = n ? Math.round((1000 * hit) / n) / 10 : null;
  const state = n < COMPLETION_MIN_N || rate == null ? "thin" : rate >= COMPLETION_TARGET_PCT ? "reached" : "not_yet";
  return { from, to: mainDay, days: byDay.size, hit: Math.round(hit), n, rate, se: rs.se, state, gapPt: rate == null ? null : Math.round((COMPLETION_TARGET_PCT - rate) * 10) / 10 };
}
/** 朝の報告の完成の1行（形は統括役の頼みの通り） */
export function replyCompletionLine(c: ReplyCompletion): string {
  const head = `- 返信の完成の目安: 竹内さんとの一致 直近4週間 ${c.rate == null ? "—" : `${c.rate}%`}（${c.n}番${c.se != null ? `・±${c.se}` : ""}）／目標${COMPLETION_TARGET_PCT}%`;
  const tail = c.state === "thin" ? `番が少ない（${COMPLETION_MIN_N}番から判定・判定しない）` : c.state === "reached" ? "目標に届いた（完成の目安）" : `まだ（あと ${c.gapPt}pt）`;
  return `${head}｜${OWNER_MODEL_PDCA.stage} ${OWNER_MODEL_PDCA.word}: ${tail}（${c.from.slice(5)}〜${c.to.slice(5)}・番のある日 ${c.days}）`;
}

// ── 2026-12-28 統括役（台帳 #1970・#1601 の型 T5「物差しの数え方が割れる」× 返信）: 28日の一致は今の判定から数える ──
//   前の形は「主の日だけ今の回の数・前の27日は quality_daily の日ごとの行（その日の朝に1回書いた数）」。self-improve が数え直すのは
//   前の前の日まで（確定の見直し）なので、後から付いた判定・直った書き手が28日の数に入らなかった。
//   実物（12/28 05時・読むだけ）: 12/27 の朝の 72.5%（37/51）は、今の line_watch_turns では 37/54＝68.5%。
//     ・12/23 23:45 の判定し直しで 12/06・12/10・12/12 に外れが3番増えた（日ごとの行は前のまま）
//     ・11/29 の4番（一致）は端末の書き手で従業員に直った（日ごとの行は竹内さんの4番のまま）
//   直し: 28日の番を line_watch_turns から1回で読み（時刻・判定・会話の3列・顧客の文は読まない）、replyMatchDaysOf で日ごとの行にして
//   replyCompletionOf（重みづけは今のまま）に渡す。日ごとの行の足し算は replyCompletionGapOf で差だけ見る（quality_daily
//   reply_match_28d:snapshot_gap＝今と日ごとの行の差の大きさ pt・型の帳面 T5 × 返信の物差し）。読めない時は今まで通り日ごとの行で数え、detail.src に出す
export type TurnVerdict = { at: string; verdict: string | null; conv?: string | null };
export type ReplyMatchDay = { day: string; value: number; n: number; hit: number };
/** 番の判定から日ごとの一致の行（純）: JST の日・判定の無い番と na は数えない・same／same_meaning が一致（measureDay と同じ線）・試しの会話は外す・新しい日から */
export function replyMatchDaysOf(turns: ReadonlyArray<TurnVerdict>): ReplyMatchDay[] {
  const by = new Map<string, { hit: number; n: number }>();
  for (const t of turns) {
    if (!t.verdict || t.verdict === "na" || (t.conv && isTestConversation(t.conv))) continue;
    const ms = Date.parse(t.at);
    if (!Number.isFinite(ms)) continue;
    const day = new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);
    const x = by.get(day) ?? { hit: 0, n: 0 };
    x.n += 1;
    if (t.verdict === "same" || t.verdict === "same_meaning") x.hit += 1;
    by.set(day, x);
  }
  return [...by.entries()].sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0)).map(([day, x]) => ({ day, hit: x.hit, n: x.n, value: (100 * x.hit) / x.n }));
}
export type ReplyCompletionGap = { gapPt: number | null; nDiff: number; hitDiff: number; daysDiffer: string[] };
/** 今の判定の28日と日ごとの行の28日の差（純）: gapPt＝今−日ごとの行（pt・1桁）・番と一致の数の差・番か一致の数が違う日（窓の中だけ） */
export function replyCompletionGapOf(now: ReplyCompletion, snap: ReplyCompletion, nowDays: ReadonlyArray<{ day: string; n: number; hit: number }>,
  snapRows: ReadonlyArray<{ day: string; value: number | string | null; n: number | string | null }>): ReplyCompletionGap {
  const inWin = (d: string) => d >= now.from && d <= now.to;
  const a = new Map<string, string>(), b = new Map<string, string>();
  for (const r of nowDays) if (inWin(r.day) && !a.has(r.day)) a.set(r.day, `${r.n}/${r.hit}`);
  for (const r of snapRows) {
    if (!inWin(r.day) || b.has(r.day)) continue;
    const n = Number(r.n ?? 0), v = r.value == null || r.value === "" ? NaN : Number(r.value);
    b.set(r.day, n > 0 && Number.isFinite(v) ? `${n}/${Math.round((v / 100) * n)}` : "0/0");
  }
  const daysDiffer = [...new Set([...a.keys(), ...b.keys()])].filter((d) => (a.get(d) ?? "0/0") !== (b.get(d) ?? "0/0")).sort();
  return { gapPt: now.rate == null || snap.rate == null ? null : Math.round((now.rate - snap.rate) * 10) / 10, nDiff: now.n - snap.n, hitDiff: now.hit - snap.hit, daysDiffer };
}
/** 28日の窓の竹内さんの番の判定を読む（判定のある番だけ・読むのは時刻・判定・会話の3列・1,000行で切れないよう頁で読む） */
export async function readReplyMatchTurns(sb: SupabaseClient, mainDay: string, span = COMPLETION_WINDOW_DAYS): Promise<TurnVerdict[]> {
  const fromIso = new Date(Date.parse(`${replyCompletionFrom(mainDay, span)}T00:00:00+09:00`)).toISOString();
  const toIso = new Date(Date.parse(`${mainDay}T00:00:00+09:00`) + D).toISOString();
  const rows = await fetchAllRows<{ conversation_id: string; customer_turn_at: string; verdict: string | null }>((f, t) => sb.from("line_watch_turns")
    .select("conversation_id, customer_turn_at, verdict").eq("verdict_detail->>staff_writer", "takeuchi").not("verdict", "is", null).neq("verdict", "na")
    .gte("customer_turn_at", fromIso).lt("customer_turn_at", toIso).order("id").range(f, t), { label: "line_watch_turns（28日の一致）" });
  return rows.map((r) => ({ at: r.customer_turn_at, verdict: r.verdict, conv: r.conversation_id }));
}

/** 14日の窓（主の日の次の JST 0時で切る・combo-daily の comboDaily(day, 14) と同じ線） */
export function ownerModelWindow(day: string, span = OWNER_MODEL_WINDOW_DAYS): { fromMs: number; toMs: number } {
  const toMs = Date.parse(`${day}T00:00:00+09:00`) + D;
  return { fromMs: toMs - span * D, toMs };
}
/** 問いの行（答えの日が [fromMs, toMs) の答え済み・数十行） */
export async function readOwnerQuestions(sb: SupabaseClient, fromMs: number, toMs: number): Promise<OwnerQRow[]> {
  const { data, error } = await sb.from("owner_questions").select("recommended, options, ai_verdict, owner_verdict, answered_at, status, answer").eq("status", "answered")
    .gte("answered_at", new Date(fromMs).toISOString()).lt("answered_at", new Date(toMs).toISOString()).order("answered_at").order("id").range(0, 999);
  if (error) throw new Error(`owner_questions: ${error.message}`);
  return (data ?? []) as OwnerQRow[];
}
/** 竹内さん本人の番の見張りの判定（14日で数十番・判定の無い番も読み、takeuchiTurnMetric が分母から外す）。試しの会話（YUMA）は数えない（組の数え readWatchTurns と同じ） */
export async function readTakeuchiTurnTexts(sb: SupabaseClient, fromMs: number, toMs: number): Promise<TurnText[]> {
  const { data, error } = await sb.from("line_watch_turns").select("conversation_id, customer_turn_at, verdict").eq("verdict_detail->>staff_writer", "takeuchi")
    .gte("customer_turn_at", new Date(fromMs).toISOString()).lt("customer_turn_at", new Date(toMs).toISOString()).order("customer_turn_at").order("id").range(0, 999);
  if (error) throw new Error(`line_watch_turns: ${error.message}`);
  return ((data ?? []) as Array<{ conversation_id: string; customer_turn_at: string; verdict: string | null }>).filter((r) => !isTestConversation(r.conversation_id))
    .map((r) => ({ conv: r.conversation_id, at: r.customer_turn_at, verdict: r.verdict }));
}
