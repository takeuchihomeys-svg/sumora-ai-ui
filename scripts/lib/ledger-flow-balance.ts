// scripts/lib/ledger-flow-balance.ts — 台帳の流入と流出・一度も進まない未着手を数える（台帳 #2233 S1・KB 5e943e64・4ef50198・LLM 0・DB 0・純関数）
//
// 2027-01-01 統括役（竹内さん 01/01 18〜19時台「根本的原因のところを見つけた後はちゃんと連携して改善できるように」
//   「途中で放棄したら何も改善できひんから、この未着手とかじゃなくてちゃんと改善するまでやるように徹底的に」「中途半端にやめてしまうっていうところを絶対やめるように」）。
//   本番の DB の実物（01/01 19時）: 開いた行 1,356（未着手 648・一度も進んでいない 491・14日越え 218）。30日で作った 1,101 に対し閉じた約 360
//   ＝作る速さが閉じる速さの約3倍。投げ出しの見張り（abandoned_work_items）は building・testing・blocked だけを見て、未着手を数えていなかった。
// 理解の書面（直す前・#2233 の 19時台の行）:
//   ① 形＝数える手（流れの点検の1行ずつ）。流入と流出は「作る側が閉じる側を上回っていないか」、未着手は「作った所で止まった行」
//   ② 前提: 入口＝流れの点検が頁で全部読む台帳の行（pillarLedgerFacts と同じ読み・新しい読みを足さない）。閉じた時刻は done＝done_at（無ければ updated_at）・dropped＝updated_at。
//      例外: 今日は途中の日なので流入と流出の比べは「昨日までの7日」。進みの印は progress_at（人が1行足すと動く・段を変えない更新では動かない）
//   ③ 入れ物: 流れの点検の行（FlowRow）2つ。赤の時は新しい台帳の行を作らず #2233 に結ぶ（ledgerItem）
//   ④ 言い直し: 行を作っても閉じなければ未着手が毎日増える。作る速さと閉じる速さを毎回見せ、一度も進まない未着手を持ち主ごとに出して、束ねる・始める・理由つき dropped のどれかに入れさせる
import type { PillarLedgerRow } from "./pillar-intake";
import { isReopenedDone, redoStampsOf } from "./redetect-guard";

const D = 86_400_000;
const JST = 9 * 3_600_000;
export const FLOW_BALANCE_DAYS = 7;
export const UNTOUCHED_TODO_DAYS = 14;

const jstDay = (ms: number) => new Date(ms + JST).toISOString().slice(0, 10);
const ms = (s: string | null | undefined) => { const v = s ? Date.parse(s) : NaN; return Number.isFinite(v) ? v : null; };

export type FlowBalanceRow = Pick<PillarLedgerRow, "id" | "stage" | "created_at" | "done_at" | "updated_at" | "progress_at"> & Partial<Pick<PillarLedgerRow, "next_step">>;
export type FlowBalance = {
  days: number;
  /** 昨日までの days 日（JST の日・今日は途中なので入れない） */
  created: number; closed: number; done: number; dropped: number;
  /** 今開いている行（done・dropped でない）＋済んだのに開いた扱いの行（reopened） */
  open: number;
  /** 2027-01-01 作業員W1（#2235 問3）: 済んだのに同じ題の出し直しが来て、スイッチが本番で on でない＝開いた扱いの行（redetect-guard の印） */
  reopened: number;
  /**
   * 2027-01-01 作業員W1（#2235・統括役 22時前の選択 イ）: 済んだ行が同じ題の赤でまた開き直された行（段 todo・done_at 空・頭に「[MM/DD HH:MM 再発]」）のうち、
   * 再発の1行が昨日までの days 日と今日にある行。開き直すと done_at が空になる＝その行は閉じた数から外れ、開いた数に入る（閉じた数が戻る）。その戻りの数
   */
  redone: number;
  /** 古い日から順 */
  perDay: Array<{ day: string; created: number; closed: number }>;
  /** 昨日から遡って「作った > 閉じた」が続いた日数 */
  overRun: number;
};

/** 閉じた時刻（done は done_at・無ければ updated_at／dropped は updated_at／それ以外は null） */
export function closedAtOf(r: Pick<FlowBalanceRow, "stage" | "done_at" | "updated_at">): number | null {
  if (r.stage === "done") return ms(r.done_at) ?? ms(r.updated_at);
  if (r.stage === "dropped") return ms(r.updated_at);
  return null;
}

export function ledgerFlowBalance(rows: ReadonlyArray<FlowBalanceRow>, nowMs: number, days = FLOW_BALANCE_DAYS): FlowBalance {
  const today = jstDay(nowMs);
  const dayList: string[] = [];
  for (let i = days; i >= 1; i--) dayList.push(jstDay(nowMs - i * D));
  const inWin = new Set(dayList);
  const per = new Map(dayList.map((d) => [d, { day: d, created: 0, closed: 0 }]));
  let done = 0, dropped = 0, open = 0, reopened = 0, redone = 0;
  const since = nowMs - days * D;
  for (const r of rows) {
    if (r.stage !== "done" && r.stage !== "dropped") { open++; if (redoStampsOf(r.next_step, nowMs).some((t) => t >= since)) redone++; }
    else if (isReopenedDone(r)) { open++; reopened++; }
    const c = ms(r.created_at);
    if (c != null) { const d = jstDay(c); if (inWin.has(d) && d !== today) per.get(d)!.created++; }
    const z = closedAtOf(r);
    if (z != null) {
      const d = jstDay(z);
      if (inWin.has(d) && d !== today) { per.get(d)!.closed++; if (r.stage === "done") done++; else dropped++; }
    }
  }
  const perDay = dayList.map((d) => per.get(d)!);
  let overRun = 0;
  for (let i = perDay.length - 1; i >= 0; i--) { if (perDay[i].created > perDay[i].closed) overRun++; else break; }
  const created = perDay.reduce((s, x) => s + x.created, 0);
  return { days, created, closed: done + dropped, done, dropped, open, reopened, redone, perDay, overRun };
}

/** bundled＝束1本に数えた束の中の行の数（束の行の時だけ） */
export type UntouchedTodo = { id: number; title: string; owner: string | null; origin: string | null; ageDays: number; bundled?: number };
type UntouchedRow = Pick<PillarLedgerRow, "id" | "stage" | "title" | "owner" | "origin" | "created_at" | "progress_at"> & Partial<Pick<PillarLedgerRow, "parent_id">>;
/** 束の行（「束: 」で始まる題・作り中の段） */
const isOpenBundle = (r: UntouchedRow | undefined): r is UntouchedRow => !!r && /^束[:：]\s/.test((r.title ?? "").trim()) && !["on", "passed", "done", "dropped"].includes(r.stage);

/**
 * 一度も進んでいない未着手（todo・progress_at が無い・作って days 日を越えた）。古い順。
 * 2027-01-01 作業員W1（#2235 問2・統括役の選択 ア）: 束の中の行は束1本として数える（止まった 141本のうち 61本が束 16本の中＝束の数え直しで二重に見えていた）。
 *   束そのものが進んでいなければ、束1本として残す（束が 14日に満たなくても、中の一番古い行の日数で出す＝隠さない）。束が進んだ（progress_at）なら中の行は数えない
 */
export function untouchedTodos(rows: ReadonlyArray<UntouchedRow>, nowMs: number, days = UNTOUCHED_TODO_DAYS): UntouchedTodo[] {
  const byId = new Map(rows.map((r) => [Number(r.id), r]));
  const out = new Map<number, UntouchedTodo>();
  for (const r of rows) {
    if (r.stage !== "todo" || ms(r.progress_at) != null) continue;
    const c = ms(r.created_at);
    if (c == null || nowMs - c < days * D) continue;
    const age = Math.floor((nowMs - c) / D);
    const parent = r.parent_id != null ? byId.get(Number(r.parent_id)) : undefined;
    if (isOpenBundle(parent)) {
      if (ms(parent.progress_at) != null) continue;
      const bid = Number(parent.id);
      const cur = out.get(bid) ?? { id: bid, title: parent.title ?? "", owner: parent.owner ?? null, origin: parent.origin ?? null, ageDays: 0, bundled: 0 };
      out.set(bid, { ...cur, ageDays: Math.max(cur.ageDays, age), bundled: (cur.bundled ?? 0) + 1 });
      continue;
    }
    const id = Number(r.id);
    const cur = out.get(id);
    out.set(id, cur ? { ...cur, ageDays: Math.max(cur.ageDays, age) } : { id, title: r.title ?? "", owner: r.owner ?? null, origin: r.origin ?? null, ageDays: age });
  }
  return [...out.values()].sort((a, b) => b.ageDays - a.ageDays || a.id - b.id);
}

/** 持ち主ごとの数（多い順・持ち主の無い行は「持ち主なし」） */
export function untouchedByOwner(xs: ReadonlyArray<UntouchedTodo>): Array<{ owner: string; n: number }> {
  const m = new Map<string, number>();
  for (const x of xs) { const k = x.owner?.trim() || "持ち主なし"; m.set(k, (m.get(k) ?? 0) + 1); }
  return [...m.entries()].map(([owner, n]) => ({ owner, n })).sort((a, b) => b.n - a.n || a.owner.localeCompare(b.owner));
}

/** 流れの点検の判定（ok＝昨日までの7日で閉じた ≥ 作った） */
export function flowBalanceVerdict(b: FlowBalance | null | undefined): { state: "ok" | "bad" | "unknown"; why: string } {
  if (!b) return { state: "unknown", why: "台帳を読めなかった" };
  const tally = `昨日までの${b.days}日: 作った ${b.created}・閉じた ${b.closed}（done ${b.done}・dropped ${b.dropped}）・今開いている ${b.open}${b.reopened ? `（うち済んだのに開いた扱い ${b.reopened}）` : ""}${b.redone ? `・再発で開き直した ${b.redone}（閉じた数から外れて開いた数に入った）` : ""}`;
  if (b.closed >= b.created) return { state: "ok", why: `${tally}＝開いた行が増えていない` };
  const ratio = b.closed ? Math.round((b.created / b.closed) * 10) / 10 : null;
  return { state: "bad", why: `${tally}＝作る速さが閉じる速さの${ratio != null ? `${ratio}倍` : "上（閉じた 0）"}・作った > 閉じた が ${b.overRun}日続いている＝未着手が毎日増える` };
}

export function untouchedVerdict(xs: ReadonlyArray<UntouchedTodo> | null | undefined, days = UNTOUCHED_TODO_DAYS): { state: "ok" | "bad" | "unknown"; why: string } {
  if (!xs) return { state: "unknown", why: "台帳を読めなかった" };
  if (!xs.length) return { state: "ok", why: `一度も進まないまま${days}日を越えた未着手は 0` };
  const by = untouchedByOwner(xs).slice(0, 5).map((o) => `${o.owner} ${o.n}`).join("・");
  const req = xs.filter((x) => x.origin === "owner_request").length;
  const oldest = xs.slice(0, 3).map((x) => `#${x.id}（${x.ageDays}日）`).join("・");
  const inB = xs.filter((x) => x.bundled).reduce((s, x) => s + (x.bundled ?? 0), 0);
  const nb = xs.filter((x) => x.bundled).length;
  return { state: "bad", why: `一度も進まないまま${days}日を越えた未着手 ${xs.length}本（${by}${req ? `・うち竹内さんの頼み ${req}本` : ""}${nb ? `・うち束 ${nb}本＝中の行 ${inB}本を束1本に数えた` : ""}・古い順 ${oldest}）` };
}
