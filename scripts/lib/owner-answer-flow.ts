// scripts/lib/owner-answer-flow.ts — 竹内さんが答えた問いの台帳の行が動いているか（答えたのに止まっている行を毎朝赤に）
// 2026-12-26 統括役（竹内さん 12/26 20時前「つくってよい（基本竹内で）／抜けないないようにちゃんと実行と反映していくように／これループで強化」・
//   20時台「最優先で整える／かんりょうするまでちゃんとおこなう」・KB 79dca53b（輪の P0）・4b0a6d3c ③）:
//   12/26 20:20 の本番: 7日に答えた問いの台帳の行のうち、答えから24時間を過ぎても動いていない行が5本（#1727・#1723・#1720、
//   答えが出たのに答え待ちのままの #1463・#1491）。答えは確認事項の表に入るが、行を動かす人に届く道が無かった。
//   動いた＝段が閉じた（on・done・dropped・passed）か、答えの後に進みの時刻（progress_at）か next_step の [MM/DD HH:MM] の書き込みがある。
//   柱の行（【絶対・柱】の入れ物）は見ない（中の子の行が動く）。
//   12/26 20:30 の本番で直した（規則6・数えの誤り）: 仕分けの道具が書く印（柱の外から柱の子へ・同じ型が届いた・並べ・作業の前に読む決まり・
//   1人1つの片付け）まで「動いた」に数え、5本が全部緑に見えた（例 #1463 は 12/26 16:38 の「柱の外から柱 #1778 の子へ」だけ）。
//   動きでない印は数えない。作業員の【12/25 22:38 W1】【12/25 11時 W1】の形の書き込みは数える（#1727 の答えの後の進み）。

const H = 3_600_000;
export const ANSWER_MOVE_GRACE_H = 24;
const CLOSED = new Set(["on", "done", "dropped", "passed"]);

export type AnswerItemFact = {
  q8: string;
  answeredAt: string;
  item: { id: number; stage: string; owner: string | null; progressAt: string | null; lastStampAt: string | null; pillar: boolean };
};
export type AnswerMoveVerdict = { state: "ok" | "bad" | "unknown"; why: string; stall?: "owner_stalled" };

/** 確認事項の source_ref から台帳の行の id（「#1771」「work_items#1727」の # の後・数字だけの「1630」） */
export function ledgerIdsOfRef(ref: string | null | undefined): number[] {
  const s = String(ref ?? "");
  const out = new Set<number>();
  for (const m of s.matchAll(/#\s?(\d{3,5})(?!\d)/g)) out.add(Number(m[1]));
  const bare = /^\s*(\d{3,5})\s*$/.exec(s);
  if (bare) out.add(Number(bare[1]));
  return [...out];
}

/** 動きでない書き込み: 印の後ろの中身の頭（仕分け・束への届き・並べ・1人1つの片付け・並びを下げた）か、印の中の名札（作業の前に読む決まりの添付・1人1つで止めた） */
export const BOOKKEEPING_NOTE_RE = /^\s*(?:柱の外から.{0,40}?の子へ|同じ型が届いた[:：]|並べ[:：]|【1人1つの片付け】)|^[^\n]{0,80}並びを.{0,6}(?:下げ|上げ)/;
export const BOOKKEEPING_LABEL_RE = /作業の前に読む決まり|1人1つ/; // 「[12/26 01:01 作業員W2・1人1つで todo へ]」「[12/26 00:44 統括役・1人1つ]」＝止めた所の印
// [MM/DD HH:MM 名札] と【MM/DD HH:MM 名札】【MM/DD H時(半) 名札】
const STAMP_A = /\[(\d{1,2})\/(\d{1,2}) (\d{1,2}):(\d{2})([^\]\n]*)\]?/g;
const STAMP_B = /【(\d{1,2})\/(\d{1,2}) (\d{1,2})(?::(\d{2})|時(半)?)([^】\n]*)】/g;

export type StampNote = { atMs: number; label: string; body: string; bookkeeping: boolean };

/** next_step の書き込みの印を全部（時刻 JST→UTC・年は nowMs の年・60日より先は前の年・中身は次の印まで） */
export function stampNotesOf(text: string | null | undefined, nowMs: number): StampNote[] {
  const s = String(text ?? "");
  const y = new Date(nowMs + 9 * H).getUTCFullYear();
  const hits: Array<{ i: number; end: number; mo: number; d: number; h: number; mi: number; label: string }> = [];
  for (const m of s.matchAll(STAMP_A)) hits.push({ i: m.index ?? 0, end: (m.index ?? 0) + m[0].length, mo: +m[1], d: +m[2], h: +m[3], mi: +m[4], label: m[5] ?? "" });
  for (const m of s.matchAll(STAMP_B)) hits.push({ i: m.index ?? 0, end: (m.index ?? 0) + m[0].length, mo: +m[1], d: +m[2], h: +m[3], mi: m[4] != null ? +m[4] : m[5] ? 30 : 0, label: m[6] ?? "" });
  hits.sort((a, b) => a.i - b.i);
  return hits.map((x, k) => {
    let at = Date.UTC(y, x.mo - 1, x.d, x.h - 9, x.mi);
    if (at - nowMs > 60 * 24 * H) at = Date.UTC(y - 1, x.mo - 1, x.d, x.h - 9, x.mi);
    const body = s.slice(x.end, k + 1 < hits.length ? hits[k + 1].i : s.length);
    return { atMs: at, label: x.label, body, bookkeeping: BOOKKEEPING_NOTE_RE.test(body) || BOOKKEEPING_LABEL_RE.test(x.label) };
  });
}

/** 動きの書き込みの一番新しい時刻（ISO）。仕分けの道具の印は数えない */
export function latestStampOf(text: string | null | undefined, nowMs: number): string | null {
  let best = -Infinity;
  for (const n of stampNotesOf(text, nowMs)) if (!n.bookkeeping && n.atMs > best) best = n.atMs;
  return Number.isFinite(best) ? new Date(best).toISOString() : null;
}

/**
 * 2027-01-02 統括役（流れの点検 03:40 の後・作業員W1 の #2264 の下見で見つけた・KB 79dca53b・9e0ef8e5）: 答え待ち（waiting_owner）の行の blocker が、
 *   答えの出た問いの頭8字を書いている組。問いの source_ref が別の行（親）だけを指していても、待っていた行を拾う。
 *   実物: #2026（SECOND_PREF_CHILD・found_gap）は blocker に「#1899 と同じ: …と問い 6c91bf92 の答え」と書いて待っていたが、問い 6c91bf92 の source_ref は
 *   親 #1899 だけだった。答え（12/30 19時台「その順で良い」）の後も 01/02 04時まで答え待ちのままで、この点検にも ② の点検（竹内さんの頼みの行だけを見る）にも当たらなかった。
 *   next_step は読まない（古い一節の問いの id で拾わない＝#2264 と同じ教え）。頭8字は16進の8字だけ数える。
 */
export function blockerQuestionPairs(
  rows: ReadonlyArray<{ id: number; stage: string; blocker: string | null }>,
  q8s: ReadonlyArray<string>,
): Array<{ q8: string; item: number }> {
  const qs = [...new Set(q8s.map((q) => String(q ?? "").toLowerCase()).filter((q) => /^[0-9a-f]{8}$/.test(q)))];
  const out: Array<{ q8: string; item: number }> = [];
  for (const r of rows) {
    if (r.stage !== "waiting_owner") continue;
    const b = String(r.blocker ?? "").toLowerCase();
    if (!b) continue;
    for (const q of qs) if (new RegExp(`(?<![0-9a-f])${q}(?![0-9a-f])`).test(b)) out.push({ q8: q, item: r.id });
  }
  return out;
}

/**
 * 2027-01-02 統括役（#2026 の続き・作業員W1 の #2264 の下見・KB 79dca53b・9e0ef8e5）: 段を問わず、閉じていない行の blocker が、答えの出た（answered）か
 *   閉じた（obsolete）問いの頭8字だけを待ったまま残っている行。開いた問いも書いていれば待ちは続いているので数えない。答えから ANSWER_MOVE_GRACE_H 時間は待つ
 *   （答えを行に移す間）。頭8字は確認事項にある id だけ数える（設計知見の id やコミットの字は数えない）。
 *   01/02 04時台の本番: 14本（#7・#313・#479・#675・#790・#799・#803・#880＝e78ef770 は 12/28 に答え済み・#1445 は5問とも答え済み・#1464・#1640・#1771・#1899・#2131）。
 *   #1445・#1464 は古い blocker の「竹内さん」の字のせいで、#2264 の読みで全部 on の組から外れる所だった。
 */
export type QuestionStatusFact = { q8: string; status: string; answeredAt: string | null };
export type StaleBlockerRow = { id: number; stage: string; owner: string | null; q8s: string[] };
export function staleQuestionBlockers(
  rows: ReadonlyArray<{ id: number; stage: string; owner: string | null; blocker: string | null }>,
  qs: ReadonlyArray<QuestionStatusFact>,
  nowMs: number,
): StaleBlockerRow[] {
  const by = new Map(qs.map((q) => [String(q.q8 ?? "").toLowerCase(), q] as const));
  const out: StaleBlockerRow[] = [];
  for (const r of rows) {
    if (CLOSED.has(r.stage)) continue;
    const b = String(r.blocker ?? "").toLowerCase();
    if (!b) continue;
    const named = [...new Set([...b.matchAll(/(?<![0-9a-f])([0-9a-f]{8})(?![0-9a-f])/g)].map((m) => m[1]).filter((q) => by.has(q)))];
    if (!named.length) continue;
    if (named.some((q) => by.get(q)?.status === "open")) continue;
    const closed = named.filter((q) => {
      const x = by.get(q);
      if (!x || (x.status !== "answered" && x.status !== "obsolete")) return false;
      return !x.answeredAt || nowMs - Date.parse(x.answeredAt) > ANSWER_MOVE_GRACE_H * H;
    });
    if (closed.length === named.length) out.push({ id: r.id, stage: r.stage, owner: r.owner, q8s: closed });
  }
  return out.sort((a, b) => a.id - b.id);
}
/** 流れの点検の判定: blocker が答えの出た（か閉じた）問いだけを待ったままの行があれば赤 */
export function staleBlockerVerdict(f: { rows: ReadonlyArray<StaleBlockerRow> } | null | undefined): AnswerMoveVerdict {
  if (!f) return { state: "unknown", why: "台帳の blocker か確認事項を読めなかった" };
  if (!f.rows.length) return { state: "ok", why: "閉じていない行の blocker に、答えの出た（か閉じた）問いだけを待ったままの物は無い" };
  const list = f.rows.slice(0, 8).map((r) => `#${r.id} ${r.stage}（${r.q8s.join("・")}）`).join("・");
  return { state: "bad", why: `blocker が答えの出た（か閉じた）問いだけを待ったままの行 ${f.rows.length}: ${list}${f.rows.length > 8 ? ` ほか${f.rows.length - 8}` : ""}`, stall: "owner_stalled" };
}

/** 答えの後に動いたか */
export function movedAfterAnswer(f: AnswerItemFact): boolean {
  const ans = Date.parse(f.answeredAt);
  if (CLOSED.has(f.item.stage)) return true;
  if (f.item.progressAt && Date.parse(f.item.progressAt) >= ans) return true;
  if (f.item.lastStampAt && Date.parse(f.item.lastStampAt) >= ans) return true;
  return false;
}

const md = (iso: string) => new Date(Date.parse(iso) + 9 * H).toISOString().slice(5, 16).replace("-", "/").replace("T", " ");

/** 流れの点検の判定: 答えから24時間を過ぎて動いていない行があれば赤（行ごとに一番新しい答えで見る） */
export function answerMoveVerdict(facts: ReadonlyArray<AnswerItemFact> | null | undefined, nowMs: number): AnswerMoveVerdict {
  if (!facts) return { state: "unknown", why: "確認事項の答えか台帳の行を読めなかった" };
  const live = facts.filter((f) => !f.item.pillar);
  // 行ごとに一番新しい答え（同じ行に答えが何本もある時は、最後の答えの後に動いたかで見る）
  const byItem = new Map<number, AnswerItemFact>();
  for (const f of live) { const cur = byItem.get(f.item.id); if (!cur || Date.parse(f.answeredAt) > Date.parse(cur.answeredAt)) byItem.set(f.item.id, f); }
  const items = [...byItem.values()];
  if (!items.length) return { state: "ok", why: "7日に答えた問いで台帳の行につながる物は無い" };
  const stuck = items.filter((f) => !movedAfterAnswer(f) && nowMs - Date.parse(f.answeredAt) > ANSWER_MOVE_GRACE_H * H)
    .sort((a, b) => Date.parse(a.answeredAt) - Date.parse(b.answeredAt));
  const waiting = items.filter((f) => !movedAfterAnswer(f) && nowMs - Date.parse(f.answeredAt) <= ANSWER_MOVE_GRACE_H * H).length;
  if (stuck.length) {
    const still = stuck.filter((f) => f.item.stage === "waiting_owner").length;
    const list = stuck.slice(0, 6).map((f) => `#${f.item.id} ${f.item.owner ?? "持ち主なし"} ${f.item.stage}・${md(f.answeredAt)} の答え（${f.q8}）から${Math.floor((nowMs - Date.parse(f.answeredAt)) / H)}時間`).join("／");
    return {
      state: "bad",
      why: `竹内さんが答えたのに${ANSWER_MOVE_GRACE_H}時間を過ぎても動いていない行 ${stuck.length}${still ? `（うち答えが出たのに答え待ちのまま ${still}）` : ""}: ${list}${stuck.length > 6 ? ` ほか${stuck.length - 6}` : ""}${waiting ? `・答えから${ANSWER_MOVE_GRACE_H}時間以内でまだ動いていない ${waiting}` : ""}`,
      stall: "owner_stalled",
    };
  }
  return { state: "ok", why: `7日に答えた問いの台帳の行 ${items.length}本は、答えの後に動いた${waiting ? `（答えから${ANSWER_MOVE_GRACE_H}時間以内でまだ動いていない ${waiting}）` : ""}` };
}
