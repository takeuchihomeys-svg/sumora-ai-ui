// scripts/lib/rag-vector-compare.ts — 統括の判断の引き方の比べ A2〜A7（台帳 #1726・P0・純関数・LLM 0・DB 0・本文なし・会話 id は頭8字だけ）
//
// 2026-12-25 作業員W2（統括役 12/25 10時台の順 ④「#1726 A2〜A7（埋め込み）」・竹内さん「ちゃんと地図もたせてRAGするとどうなる　ここ細部にこだわって
//   一番質上がる最善の方法を徹底的にみつける AIXブレインによるれんけいしたRAGと地図の連携」・KB ccd50d9a）:
//   理解の書面 ① 形＝分かれ道（同じ番に引き方を並べて比べる・順に行う手ではない）。A6 だけ合流（混ぜ）で、重みは当てはめる組で決めて取っておいた組で測る。
//   ② 前提: 近い過去の番の表（conductor_turn_vectors・竹内さんの番 1,226行・07/30〜）の埋め込みがある番だけで比べ、A0/A1 も同じ番で数え直す（同じ分母）。
//      埋め込みの文はその番より前の物だけ（場面・進み・直前のこちら・開いている約束・送った物・お客様の文＝turnSituationText／V2・正解の列 actual は別）。
//      候補はその番より前・ほかの会話の番だけ。行き先の割合はその番の時刻までに窓が閉じた番だけ（#1726 A1 と同じ）。
//      本番のブレインの一手（line_watch_turns.brain_action）は 09/06 から・道とボタンまで（返信の型は記録に無い＝"auto_reply" だけ）。
//      A5 の「AIX の辞書で押せる物」（台帳 #1726 の A5）は #688 の辞書の作り直し待ち＝まだ入れていない（ブレインの一手だけ）。
//      A7＝決定の版（台帳 #1726「決まりが変わる前の事例を軽く・KB の決定の日付」）: 竹内さんの決定（P0/P1・【決定】【絶対・最優先】・札 竹内さんの決定）を
//      題と札の言葉で手に結び、事例の時刻とその番の時刻の間にその手の決定があった数だけ γ 倍で軽くする（決定はその番の時刻までの物だけ）。
//      A7r＝新しい事例を重く（半減期）＝決定の日付が時間の古さ以上に効くかを見る対照。
//      ※ 12/25 11時台の版で A7 を「統括の判断書 v1＝測れない」と書いたのは台帳の読み違い（W2）。台帳の定義に直した。
//   ③ 入れ物: 比べの行 EvalRec は A0/A1 の形のまま＝ここは VecRec で A2〜A7 を足す。表は比べる方法が全部そろう番だけで数える。
//   ④ 言い直し: 地図だけ（A1）・文の近さだけ（A2）・地図で絞って文の近さで並べる（A3）・＋手元の材料（A4）・＋ブレインの一手（A5）・混ぜる（A6）・
//      決まりが変わる前の事例を軽く（A7）を同じ番で比べ、竹内さんの一手に一番当たる引き方を #1720 統括の判断 v1 の作り方にする。
import { BACKOFF, GRAINS, GRAIN_OF, MAP_LEVELS, missTypeCore, seededRandom, type CmpTurn, type EvalRec, type Grain, type MapLevel, type MissType } from "./rag-map-compare";
import { OUTCOME_LABELS, OUTCOME_WINDOW_H, turnOutcomeOf, type Milestones, type OutcomeLabel, type TurnOutcome } from "./turn-outcomes";
import { groupOfConv } from "./fit-loop";

export const VEC_METHODS = ["A0", "A1", "A2v1", "A2", "A3", "A4", "A5", "B", "A6", "A7", "A7r"] as const;
export type VMethod = (typeof VEC_METHODS)[number];
export const VEC_METHOD_NOTE: Readonly<Record<VMethod, string>> = {
  A0: "引かない（その番より前の竹内さんの番の全体の多さ）",
  A1: "地図の位置（駅＋分かれ道＋場面＋合図→少なければ上の段へ・#1726 の A1）",
  A2v1: "文の近さだけ（埋め込み v1＝場面・段階・直前のこちら・お客様の文）",
  A2: "文の近さだけ（埋め込み v2＝v1＋開いている約束・送った物）",
  A3: "地図で絞って文の近さ（v2）で並べる（事例が足りなければ上の段へ・最後は A2・足りない枠は全体の近い事例→地図の多さで埋める）",
  A4: "A3＋手元の材料（進みが同じ・この会話の竹内さんの前の一手が同じ事例を重く）",
  A5: "A4＋本番のブレインの一手（道とボタン・09/06 から・AIX の辞書で押せる物は #688 待ち）",
  B: "本番のブレインの一手だけ（道とボタン・返信の型は A4 の並び・参考）",
  A6: "点数を混ぜる（A1 の割合・A2・A4・ブレイン・重みは当てはめる組で決めて取っておいた組で測る）",
  A7: "A4＋決定の版（その手の竹内さんの決定より前の事例を γ 倍で軽く・KB の決定の日付）",
  A7r: "A4＋新しい事例を重く（半減期・A7 の対照）",
};

// ─── 決定の版（A7）───────────────────────────────────────────────────────
export type DecisionEvent = { id8: string; atMs: number; acts: string[] };
/** 竹内さんの決定か（段 P0/P1 で、題が【決定】【絶対・最優先】か札に 竹内さんの決定・訂正・承認・指示） */
export function isOwnerDecision(title: string | null | undefined, tags: ReadonlyArray<string> | null | undefined, priority: number | null | undefined): boolean {
  if (priority === null || priority === undefined || priority > 1) return false;
  const t = String(title ?? "");
  return /^\s*【(決定|絶対・最優先)】/.test(t) || (tags ?? []).some((x) => /^竹内さんの(決定|訂正|承認|指示)$/.test(x));
}
/** 決定の題と札の言葉 → その決定が「いつ使うか」を変える手（決まった言葉だけ・当たらなければ空＝A7 に使わない） */
export const DECISION_ACT_WORDS: ReadonlyArray<readonly [RegExp, readonly string[]]> = [
  [/見積|初期費用|費用の内訳|場面:初期費用/, ["aix:estimate_sheet", "reply:invite_estimate", "aix:cost_explain", "aix:cost_breakdown"]],
  [/内覧|場面:内覧/, ["aix:viewing_invite", "reply:invite_viewing", "reply:ask_schedule", "aix:meeting_place", "aix:greeting_viewing"]],
  [/待ち合わせ|集合場所/, ["aix:meeting_place"]],
  [/物件確認|空き(の)?確認|確認の約束|確かめる約束|確認した/, ["aix:property_check_result", "reply:promise"]],
  [/ピックアップ|物件を送|送った物件|物件出し|オススメ|おすすめ/, ["aix:property_recommendation", "aix:property_send"]],
  [/条件(の)?ヒアリング|ヒアリング/, ["aix:condition_hearing"]],
  [/申込|申し込み|場面:申込/, ["aix:application_push", "reply:invite_apply"]],
  [/探す約束|約束/, ["reply:promise"]],
  [/電話/, ["aix:phone_call"]],
  [/保証/, ["aix:guarantor_info"]],
];
export function decisionActsOf(title: string | null | undefined, tags: ReadonlyArray<string> | null | undefined): string[] {
  const text = `${title ?? ""} ${(tags ?? []).join(" ")}`;
  const out = new Set<string>();
  for (const [re, acts] of DECISION_ACT_WORDS) if (re.test(text)) for (const a of acts) out.add(a);
  return [...out].sort();
}
/** 手ごとの決定の時刻（昇順） */
export function decisionTimesByAct(ds: ReadonlyArray<DecisionEvent>): Map<string, number[]> {
  const m = new Map<string, number[]>();
  for (const d of ds) if (Number.isFinite(d.atMs)) for (const a of d.acts) { if (!m.has(a)) m.set(a, []); m.get(a)!.push(d.atMs); }
  for (const xs of m.values()) xs.sort((a, b) => a - b);
  return m;
}
/** 昇順の xs のうち lo < x ≤ hi の数 */
export function countBetween(xs: ReadonlyArray<number>, lo: number, hi: number): number {
  const ub = (v: number) => { let a = 0, b = xs.length; while (a < b) { const m = (a + b) >> 1; if (xs[m] <= v) a = m + 1; else b = m; } return a; };
  return hi <= lo ? 0 : Math.max(0, ub(hi) - ub(lo));
}
export const turnKeyMs = (conv: string, atMs: number) => `${conv}|${atMs}`;

// ─── 表の行と番を結ぶ（表の turn_at＝竹内さんの送信の直前のお客様の通の塊の最初の時刻・conductor-turn-vectors-server 107行）───────────
// turn_at の正本は app/lib/conductor-turn-vectors.ts の TurnVectorRow（同じ列・2027-01-02 #2252）
// #1996 から表の行の結びの正本は rowTurnLinksOf（送信の時刻 ±2分・下）。ここは、その中の送信の時刻が無い行と、お客様の通の時刻しか無い比べ（#1726 の比べ・上書きの数え直し・道の比べ）だけ
/** 行（会話の頭8字・お客様の塊の時刻）→ その後の最初の竹内さんの番（maxDays まで）。同じ番に2行なら近い方（時刻の遅い方）。返すのは 番の鍵→行の番号 */
export function matchRowsToTurns(rows: ReadonlyArray<{ conv: string; atMs: number }>, turns: ReadonlyArray<{ conv: string; at: string }>, maxDays = 7): { byTurn: Map<string, number>; noConv: number; outside: number } {
  const byConv = new Map<string, number[]>();
  for (const t of turns) { const ms = Date.parse(t.at); if (!Number.isFinite(ms)) continue; if (!byConv.has(t.conv)) byConv.set(t.conv, []); byConv.get(t.conv)!.push(ms); }
  for (const xs of byConv.values()) xs.sort((a, b) => a - b);
  const byTurn = new Map<string, number>();
  let noConv = 0, outside = 0;
  rows.forEach((r, ri) => {
    const xs = byConv.get(r.conv);
    if (!xs) { noConv++; return; }
    const at = xs.find((x) => x >= r.atMs - 1000);
    if (at === undefined || at - r.atMs > maxDays * 86_400_000) { outside++; return; }
    const k = turnKeyMs(r.conv, at);
    const prev = byTurn.get(k);
    if (prev === undefined || rows[prev].atMs < r.atMs) byTurn.set(k, ri);
  });
  return { byTurn, noConv, outside };
}
// ─── 送信の時刻で結ぶ部品（#1966・2026-12-28 作業員W2・統括役「送信の時刻±2分で結ぶ」「7日の窓を広げる形にはしないでください」・訳は turn-backdata の注）───
/**
 * 候補の行を、送信の時刻 ±maxMs の取られていない番に結ぶ（行の番号 → 番の時刻）。表の行の結びの正本 rowTurnLinksOf（下）の中で使う。
 * 取り合い（同じ会話の2行の送信が同じ番の ±maxMs）は差の小さい組から決める＝表の並びに依らない
 *   （表は source_key＝送信の通の id の順で、時刻と関係ない。並びで決めると、送信ちょうどの行が負けて1分離れた行が番を取る恐れ）。
 * 同じ差は 送信の前の行 → 前の番 → 行の番号 の順。送信の時刻が無い（NaN）行は結ばない。taken＝ほかの道で取られた番（取られた番には結ばない）。
 * minMs（#1996）＝この時刻より前の番には結ばない（行のお客様の通の1秒前＝matchRowsToTurns と同じ線・記録にその行の番が無い時に前の番を取らない）。無い・NaN＝線なし。
 */
export function sendLinksOf(cands: ReadonlyArray<{ ri: number; conv: string; sendMs: number; minMs?: number }>, turnsByConv: ReadonlyMap<string, ReadonlyArray<number>>, taken: (conv: string, ms: number) => boolean, maxMs: number): Map<number, number> {
  const pairs: Array<{ ri: number; conv: string; ms: number; gap: number; send: number }> = [];
  for (const c of cands) {
    if (!Number.isFinite(c.sendMs)) continue;
    for (const x of turnsByConv.get(c.conv) ?? []) {
      const gap = Math.abs(x - c.sendMs);
      if (gap <= maxMs && !(c.minMs !== undefined && x < c.minMs) && !taken(c.conv, x)) pairs.push({ ri: c.ri, conv: c.conv, ms: x, gap, send: c.sendMs });
    }
  }
  pairs.sort((a, b) => a.gap - b.gap || a.send - b.send || a.ms - b.ms || a.ri - b.ri);
  const out = new Map<number, number>(), used = new Set<string>();
  for (const p of pairs) {
    const k = turnKeyMs(p.conv, p.ms);
    if (out.has(p.ri) || used.has(k)) continue;
    out.set(p.ri, p.ms);
    used.add(k);
  }
  return out;
}
// ─── 表の行と記録の番の結びの正本（#1996・2026-12-28 作業員W2・統括役 12/28 9時台「送信の時刻（source_key の通の時刻）の ±2分で結ぶ形にしてください」
//     「fill・流れの物差し（flowCheckOf）・audit は同じ結びの関数を呼ぶ（正本は1つ）」・統括役 12/28 9時台「残っている本当の穴（結びの正本が2つあり、
//     12/25 の写しで点検と fill が 11行食い違う）を直す、あなたの案で進めてください。2段のまま fill だけそろえる形にはしません」）───
//   表の行は竹内さんの1つの送信（source_key）から作り、記録の番の時刻はその番の竹内さんの最初の送信の時刻＝行の送信そのものの番は送信の時刻で引ける
//   （12/28 の全部の記録で 1,578行とも差 0秒）。お客様の通から7日の内の最初の番（matchRowsToTurns）で結ぶと、記録にその行の番が無い時に後の別の番に結び
//   （12/25 の写しで 11行・送信から 10〜91時間後の番）、7日より遅い返事は結べない（12/28 の 18行）。前の2段（#1966 の matchRowsToTurnsBySend＝1回目は7日の窓・
//   結べない行だけ送信 ±2分）は、離れた番への結びを点検で「表にある」と数え、埋める台本は守り（turn-backdata.turnNearSendOf）で外す＝点検と台本が食い違っていた。
//   だから送信の時刻がある行は送信 ±maxMs の番だけに結ぶ（1回だけ・取り合いは近い方から・お客様の通より前の番には結ばない）。
//   送信の時刻が無い行（表の outcome がまだ無い・送信の通が見つからない）だけ、今まで通りお客様の通から maxDays の内の最初の番に結ぶ（送信で取られた番には結ばない）。
//   表の行の形で呼ぶ入口は turn-backdata.tableTurnLinksOf（送信の時刻の読み方と線 TURN_SEND_MAX_MS・ROW_TURN_MAX_DAYS をそこで1つに）。
export type RowTurnLinks = {
  /** 番の鍵（turnKeyMs）→ 行の番号 */
  byTurn: Map<string, number>;
  /** 結んだ行の数: send＝送信の時刻 ±maxMs の番・fallback＝送信の時刻が無い行をお客様の通から maxDays の内の最初の番に */
  linked: { send: number; fallback: number };
  /** 送信の時刻で結んだ行のうち、結んだ番がお客様の通から maxDays より後の行（お客様の通の窓では結べない遅い返事・#1966 の 18行の型）の番号（昇順） */
  lateRows: number[];
  /**
   * 結べない行の訳（和＝行の数 − 結んだ行）: noConv＝会話が記録に無い・noSendAt＝送信の時刻が無く、お客様の通からの番も無い（送信で取られた番を含む）・
   * noTurnNear＝送信 ±maxMs（お客様の通より後）に記録の番が無い（記録にその行の番が無い）・collision＝その番を、送信により近い別の行に取られた
   */
  unmatched: { noConv: number; noSendAt: number; noTurnNear: number; collision: number };
};
/** 表の行と記録の番の結び（正本・純関数）。rows の conv は記録と同じ頭8字・atMs＝お客様の通の時刻・sendMs＝行の送信の時刻（無い＝NaN）。表の行からは turn-backdata.tableTurnLinksOf で呼ぶ */
export function rowTurnLinksOf(rows: ReadonlyArray<{ conv: string; atMs: number; sendMs: number }>, turns: ReadonlyArray<{ conv: string; at: string }>, maxMs: number, maxDays: number): RowTurnLinks {
  const byConv = new Map<string, number[]>();
  for (const t of turns) { const ms = Date.parse(t.at); if (!Number.isFinite(ms)) continue; const l = byConv.get(t.conv); if (l) l.push(ms); else byConv.set(t.conv, [ms]); }
  for (const xs of byConv.values()) xs.sort((a, b) => a - b);
  const out: RowTurnLinks = { byTurn: new Map(), linked: { send: 0, fallback: 0 }, lateRows: [], unmatched: { noConv: 0, noSendAt: 0, noTurnNear: 0, collision: 0 } };
  // 1) 送信の時刻がある行: 送信 ±maxMs の番（1回だけ・取り合いは差の小さい組から・お客様の通の1秒前より前の番には結ばない）
  const cands: Array<{ ri: number; conv: string; sendMs: number; minMs: number }> = [];
  rows.forEach((r, ri) => { if (byConv.has(r.conv) && Number.isFinite(r.sendMs)) cands.push({ ri, conv: r.conv, sendMs: r.sendMs, minMs: r.atMs - 1000 }); });
  const links = sendLinksOf(cands, byConv, () => false, maxMs);
  for (const [ri, ms] of [...links].sort((a, b) => a[0] - b[0])) {
    out.byTurn.set(turnKeyMs(rows[ri].conv, ms), ri);
    out.linked.send++;
    if (ms - rows[ri].atMs > maxDays * 86_400_000) out.lateRows.push(ri);
  }
  // 2) 送信の時刻が無い行だけ: お客様の通から maxDays の内の最初の番（matchRowsToTurns と同じ線・1) で取られた番には結ばない）
  const noSend: number[] = [];
  rows.forEach((r, ri) => { if (byConv.has(r.conv) && !Number.isFinite(r.sendMs)) noSend.push(ri); });
  if (noSend.length) {
    const fb = matchRowsToTurns(noSend.map((ri) => rows[ri]), turns, maxDays);
    for (const [k, j] of fb.byTurn) { if (out.byTurn.has(k)) continue; out.byTurn.set(k, noSend[j]); out.linked.fallback++; }
  }
  // 結べない行の訳（送信 ±maxMs・お客様の通より後に番があれば、近い別の行に取られた）
  const linkedRows = new Set(out.byTurn.values());
  rows.forEach((r, ri) => {
    if (linkedRows.has(ri)) return;
    const xs = byConv.get(r.conv);
    if (!xs) out.unmatched.noConv++;
    else if (!Number.isFinite(r.sendMs)) out.unmatched.noSendAt++;
    else if (xs.some((x) => Math.abs(x - r.sendMs) <= maxMs && !(x < r.atMs - 1000))) out.unmatched.collision++;
    else out.unmatched.noTurnNear++;
  });
  return out;
}

/** ブレインの記録の一手（brain_action）を比べの一手の形に（空＝返信・null＝回っていない）。返信の型は記録に無い */
export function brainActOf(action: string | null | undefined): string | null {
  if (action === null || action === undefined) return null;
  const a = String(action).trim();
  return a ? `aix:${a}` : "reply";
}

// ─── 近さ ─────────────────────────────────────────────────────────────────
export function unitize(v: ArrayLike<number>): Float32Array {
  let s = 0;
  for (let i = 0; i < v.length; i++) s += v[i] * v[i];
  const n = Math.sqrt(s) || 1;
  const out = new Float32Array(v.length);
  for (let i = 0; i < v.length; i++) out[i] = v[i] / n;
  return out;
}
export function dot(a: Float32Array, b: Float32Array): number {
  let s = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) s += a[i] * b[i];
  return s;
}

export type VecCompareOpts = {
  /** 近い事例の数 */ k: number;
  /** 近さの重みの温度（重み＝exp((近さ−一番の近さ)/tau)） */ tau: number;
  /** 地図の段を使う最少の事例の数 */ minPast: number;
  /** 行き先の割合の縮め（A0 の割合へ m 件ぶん寄せる） */ shrink: number;
  /** 材料が同じ事例の重みの足し（進み・前の一手） */ alphaStage: number; alphaPrev: number;
  /** ブレインの一手の足し（点数の和は1） */ betaBrain: number;
  /** 地図で絞った点数（A3〜A5）のうち、この割合より小さい手は使わず足りない枠に回す（遠い事例の名残で3〜4つ目を埋めない） */ minShare: number;
  /** A7: その手の決定1本ごとに事例の重みを γ 倍 */ gammaDecision: number;
  /** A7r: 事例の重みの半減期（日） */ halfLifeDays: number;
};
export const VEC_DEFAULT: VecCompareOpts = { k: 30, tau: 0.05, minPast: 5, shrink: 5, alphaStage: 1, alphaPrev: 1, betaBrain: 0.5, minShare: 0.02, gammaDecision: 0.5, halfLifeDays: 30 };
export type VecInput = { stage: string | null; v1: Float32Array | null; v2: Float32Array | null };
export type MixKey = "A1" | "A2" | "A4" | "brain";
export type VecRec = {
  conv: string; at: string; group: "fit" | "hold"; station: string; scene: string; aim: string[]; near: { next: string[]; prev: string[] };
  truth: Record<Grain, string>; y: TurnOutcome;
  cand: Partial<Record<VMethod, Record<Grain, string[]>>>;
  pred: Partial<Record<VMethod, Partial<Record<OutcomeLabel, number>>>>;
  /** A6 の混ぜの元（返信の型の粒の点数・和は1） */ score: Partial<Record<MixKey, Record<string, number>>>;
  /** A3 が使った段 */ level3: MapLevel | "A2";
  brain: string | null;
};
export type VecRunStats = { evalRecs: number; withVec: number; built: number; fewPast: number; withBrain: number; /** A7 で近い事例のどれかが軽くなった番 */ decisionTouched: number };

const topKBy = (idx: ReadonlyArray<number>, sim: (j: number) => number, k: number): Array<{ j: number; s: number }> =>
  idx.map((j) => ({ j, s: sim(j) })).sort((a, b) => b.s - a.s || a.j - b.j).slice(0, k);
/** 近い事例の点数（返信の型の粒の一手ごと・和は1）。w＝exp((s−s1)/tau)×足し */
export function knnScores(nb: ReadonlyArray<{ j: number; s: number }>, actOf: (j: number) => string, tau: number, extra: (j: number) => number = () => 1): Record<string, number> {
  if (!nb.length) return {};
  const s1 = nb[0].s;
  const out: Record<string, number> = {};
  let sum = 0;
  for (const { j, s } of nb) { const w = Math.exp((s - s1) / tau) * extra(j); out[actOf(j)] = (out[actOf(j)] ?? 0) + w; sum += w; }
  for (const k of Object.keys(out)) out[k] = sum ? out[k] / sum : 0;
  return out;
}
/** 点数→粒ごとの並び（粒にまとめて多い順・minShare 以下の手は使わない・足りなければ fill の順で4つまで） */
export function rankOfScores(sc: Readonly<Record<string, number>>, fill: Readonly<Record<Grain, string[]>>, minShare = 0): Record<Grain, string[]> {
  const out = {} as Record<Grain, string[]>;
  for (const g of GRAINS) {
    const agg = new Map<string, number>();
    for (const [act, v] of Object.entries(sc)) agg.set(GRAIN_OF[g](act), (agg.get(GRAIN_OF[g](act)) ?? 0) + v);
    const xs = [...agg.entries()].filter(([, v]) => v > minShare).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([k]) => k);
    for (const c of fill[g] ?? []) if (!xs.includes(c)) xs.push(c);
    out[g] = xs.slice(0, 4);
  }
  return out;
}
/** ブレインの一手を点数に足す（AIX はその鍵に・返信は今の返信の型の割合で分ける＝返信の中の並びは変えない） */
export function withBrain(sc: Readonly<Record<string, number>>, brain: string | null, beta: number): Record<string, number> {
  const out: Record<string, number> = { ...sc };
  if (!brain || beta <= 0) return out;
  if (brain.startsWith("aix:")) out[brain] = (out[brain] ?? 0) + beta;
  else {
    const rep = Object.entries(out).filter(([a]) => a.startsWith("reply:"));
    const tot = rep.reduce((s, [, v]) => s + v, 0);
    if (tot > 0) for (const [a, v] of rep) out[a] = v + (beta * v) / tot;
    else out["reply:answer"] = (out["reply:answer"] ?? 0) + beta;
  }
  const sum = Object.values(out).reduce((s, v) => s + v, 0);
  for (const k of Object.keys(out)) out[k] = sum ? out[k] / sum : 0;
  return out;
}
/** ブレインの一手だけの点数（返信は A4 の返信の型の割合・無ければ答えるだけ） */
export function brainOnly(brain: string, replyShares: Readonly<Record<string, number>>): Record<string, number> {
  if (brain.startsWith("aix:")) return { [brain]: 1 };
  const rep = Object.entries(replyShares).filter(([a, v]) => a.startsWith("reply:") && v > 0);
  const tot = rep.reduce((s, [, v]) => s + v, 0);
  return tot > 0 ? Object.fromEntries(rep.map(([a, v]) => [a, v / tot])) : { "reply:answer": 1 };
}

/**
 * 比べの行に A2〜A5・B・A7・A7r を足す（純関数）。turns は compareRecords に渡した番（scope=in）・recs はその結果（A0/A1）・vec は 番の鍵（会話|時刻 ms）→ 埋め込み（長さ1）。
 * 候補はその番より前・ほかの会話・埋め込みのある番だけ。A6 は fitMixWeights と applyMix で後から（重みを当てはめる組で決める）。
 * decisions（竹内さんの決定）を渡した時だけ A7 を作る（決定はその番の時刻までの物だけを数える）
 */
export function vectorRecords(input: { turns: ReadonlyArray<CmpTurn>; recs: ReadonlyArray<EvalRec>; vec: ReadonlyMap<string, VecInput>; brain?: ReadonlyMap<string, string>; decisions?: ReadonlyArray<DecisionEvent>; ms: ReadonlyMap<string, Milestones>; snapshotMs: number }, o: VecCompareOpts = VEC_DEFAULT): { recs: VecRec[]; stats: VecRunStats } {
  const H = 3_600_000;
  const decTimes = input.decisions ? decisionTimesByAct(input.decisions) : null;
  const xs = input.turns.filter((t) => t.act && Number.isFinite(Date.parse(t.at))).slice().sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || (a.n ?? 0) - (b.n ?? 0));
  const atMs = xs.map((t) => Date.parse(t.at));
  const tk = xs.map((t, i) => turnKeyMs(t.conv, atMs[i]));
  const keys = xs.map((t) => Object.fromEntries(BACKOFF.map((L) => [L, MAP_LEVELS[L](t)])) as Record<MapLevel, string>);
  const ys = xs.map((t) => turnOutcomeOf(t, input.ms.get(t.conv), input.snapshotMs));
  const prevAct: Array<string | null> = xs.map(() => null);
  const lastByConv = new Map<string, string>();
  xs.forEach((t, i) => { prevAct[i] = lastByConv.get(t.conv) ?? null; lastByConv.set(t.conv, String(t.act)); });
  const vecOf = (i: number) => input.vec.get(tk[i]) ?? null;
  const withVec = xs.map((_, i) => i).filter((i) => !!vecOf(i)?.v2 || !!vecOf(i)?.v1);
  const recByKey = new Map(input.recs.map((r) => [turnKeyMs(r.conv, Date.parse(r.at)), r] as const));
  const actOf = (j: number) => String(xs[j].act);
  const stats: VecRunStats = { evalRecs: input.recs.length, withVec: 0, built: 0, fewPast: 0, withBrain: 0, decisionTouched: 0 };
  const out: VecRec[] = [];
  // 近さはその番ごとに1回だけ計る（v1・v2 の片方しか無い行は、ある方で比べる）
  const S1 = new Float64Array(xs.length), S2 = new Float64Array(xs.length);
  for (const i of withVec) {
    const r = recByKey.get(tk[i]);
    if (!r) continue;
    stats.withVec++;
    const vi = vecOf(i)!;
    const past = withVec.filter((j) => atMs[j] < atMs[i] && xs[j].conv !== xs[i].conv);
    if (past.length < o.minPast) { stats.fewPast++; continue; }
    for (const j of past) {
      const vj = vecOf(j)!;
      const a = vi.v1 && vj.v1 ? dot(vi.v1, vj.v1) : vi.v2 && vj.v2 ? dot(vi.v2, vj.v2) : -1;
      S1[j] = a;
      S2[j] = vi.v2 && vj.v2 ? dot(vi.v2, vj.v2) : a;
    }
    const s1 = (j: number) => S1[j], s2 = (j: number) => S2[j];
    const fillA0 = r.cand.A0, fillA1 = r.cand.A1;
    // A2v1・A2（文の近さだけ・足りない枠は A0＝引かない の並びで埋める＝地図を混ぜない）
    const nb1 = topKBy(past, s1, o.k), nb2 = topKBy(past, s2, o.k);
    const sc2v1 = knnScores(nb1, actOf, o.tau), sc2 = knnScores(nb2, actOf, o.tau);
    // A3（地図で絞って文の近さで並べる）
    let level3: MapLevel | "A2" = "A2";
    let nb3 = nb2;
    for (const L of BACKOFF) {
      const m = past.filter((j) => keys[j][L] === keys[i][L]);
      if (m.length < o.minPast) continue;
      level3 = L; nb3 = topKBy(m, s2, o.k); break;
    }
    const sc3 = knnScores(nb3, actOf, o.tau);
    // 地図で絞った並びの足りない枠（3〜4つ目）は 全体の近い事例→地図の多さ の順で埋める（12/25 の作りの埋め込みの通しで、絞った中の遠い事例の名残で埋めると
    //   3〜4つ目が A2 より弱かった＝点数 minShare 以下の手は使わずこの並びに回す）
    const fill3 = rankOfScores(sc2, fillA1);
    // A4（＋手元の材料: 進みが同じ・この会話の前の一手が同じ）
    const stI = vi.stage ?? null, pvI = prevAct[i];
    const extra4 = (j: number) => (1 + (stI && vecOf(j)?.stage === stI ? o.alphaStage : 0)) * (1 + (pvI && prevAct[j] === pvI ? o.alphaPrev : 0));
    const sc4 = knnScores(nb3, actOf, o.tau, extra4);
    // A5・B（本番のブレインの一手）
    const brain = input.brain?.get(tk[i]) ?? null;
    if (brain) stats.withBrain++;
    const sc5 = withBrain(sc4, brain, o.betaBrain);
    // A7（決定の版: その手の決定が事例の後・この番の時刻までに n 本あれば γ^n）・A7r（新しさ: 半減期）
    const decN = (j: number) => (decTimes ? countBetween(decTimes.get(actOf(j)) ?? [], atMs[j], atMs[i]) : 0);
    const extra7 = (j: number) => extra4(j) * Math.pow(o.gammaDecision, decN(j));
    const extra7r = (j: number) => extra4(j) * Math.pow(0.5, (atMs[i] - atMs[j]) / (o.halfLifeDays * 24 * H));
    if (decTimes && nb3.some(({ j }) => decN(j) > 0)) stats.decisionTouched++;
    const sc7 = decTimes ? knnScores(nb3, actOf, o.tau, extra7) : null;
    const sc7r = knnScores(nb3, actOf, o.tau, extra7r);
    // A1 の割合（混ぜの元・埋め込みの無い番も含む全部の過去の番から・#1726 A1 と同じ最初の段・どの段も足りなければ全体）
    const allPast: number[] = [];
    for (let j = 0; j < xs.length; j++) if (atMs[j] < atMs[i] && xs[j].conv !== xs[i].conv) allPast.push(j);
    const sharesOf = (m: ReadonlyArray<number>) => { const sc: Record<string, number> = {}; for (const j of m) sc[actOf(j)] = (sc[actOf(j)] ?? 0) + 1 / m.length; return sc; };
    let scA1: Record<string, number> | null = null;
    for (const L of BACKOFF) {
      const m = allPast.filter((j) => keys[j][L] === keys[i][L]);
      if (m.length < o.minPast) continue;
      scA1 = sharesOf(m);
      break;
    }
    if (!scA1) scA1 = sharesOf(allPast);
    // 行き先（近い事例のうち窓が閉じた番・A0 の割合へ縮める）
    const predOf = (nbAll: (lab: OutcomeLabel) => Array<{ j: number; s: number }>, extra: (j: number) => number = () => 1) => {
      const p: Partial<Record<OutcomeLabel, number>> = {};
      for (const lab of OUTCOME_LABELS) {
        const base = r.pred.A0[lab];
        if (base === undefined) continue;
        const nb = nbAll(lab);
        if (!nb.length) { p[lab] = base; continue; }
        const top = nb[0].s;
        let sw = 0, sy = 0;
        for (const { j, s } of nb) { const w = Math.exp((s - top) / o.tau) * extra(j); sw += w; sy += w * (ys[j][lab] ? 1 : 0); }
        p[lab] = (sy + o.shrink * base) / (sw + o.shrink);
      }
      return p;
    };
    const resolved = (pool: ReadonlyArray<number>, lab: OutcomeLabel) => pool.filter((j) => atMs[j] + OUTCOME_WINDOW_H[lab] * H <= atMs[i] && ys[j][lab] !== null);
    const pool3 = level3 === "A2" ? past : past.filter((j) => keys[j][level3 as MapLevel] === keys[i][level3 as MapLevel]);
    out.push({
      conv: r.conv, at: r.at, group: groupOfConv(r.conv), station: r.station, scene: r.scene, aim: r.aim, near: r.near, truth: r.truth, y: r.y,
      cand: {
        A0: r.cand.A0, A1: r.cand.A1,
        A2v1: rankOfScores(sc2v1, fillA0), A2: rankOfScores(sc2, fillA0), A3: rankOfScores(sc3, fill3, o.minShare), A4: rankOfScores(sc4, fill3, o.minShare),
        ...(brain ? { A5: rankOfScores(sc5, fill3, o.minShare), B: rankOfScores(brainOnly(brain, sc4), rankOfScores(sc4, fill3, o.minShare)) } : {}),
        ...(sc7 ? { A7: rankOfScores(sc7, fill3, o.minShare) } : {}), A7r: rankOfScores(sc7r, fill3, o.minShare),
      },
      pred: {
        A0: r.pred.A0, A1: r.pred.A1,
        A2v1: predOf((lab) => topKBy(resolved(past, lab), s1, o.k)), A2: predOf((lab) => topKBy(resolved(past, lab), s2, o.k)),
        A3: predOf((lab) => topKBy(resolved(pool3, lab), s2, o.k)), A4: predOf((lab) => topKBy(resolved(pool3, lab), s2, o.k), extra4),
      },
      score: { A1: scA1, A2: sc2, A4: sc4, ...(brain ? { brain: brainOnly(brain, sc4) } : {}) },
      level3, brain,
    });
    stats.built++;
  }
  return { recs: out, stats };
}

// ─── A6 混ぜ（重みは当てはめる組だけで決める）──────────────────────────────────────
export type MixWeights = Record<MixKey, number>;
export function mixScores(r: VecRec, w: MixWeights): Record<string, number> {
  const out: Record<string, number> = {};
  for (const k of ["A1", "A2", "A4", "brain"] as const) {
    const sc = r.score[k];
    if (!sc || !w[k]) continue;
    for (const [a, v] of Object.entries(sc)) out[a] = (out[a] ?? 0) + w[k] * v;
  }
  return out;
}
const EMPTY_FILL: Record<Grain, string[]> = { path: [], button: [], kind: [] };
const hitOf = (r: VecRec, m: VMethod, g: Grain, k: number) => !!r.cand[m] && r.cand[m]![g].slice(0, k).includes(r.truth[g]);
/** 重みの網（当てはめる組の 返信の型の1つ目＋2つ目 が一番高い組・同じなら重みの和が小さい方）。recs は当てはめる組だけを渡す */
export function fitMixWeights(recs: ReadonlyArray<VecRec>, grid: ReadonlyArray<number> = [0, 0.5, 1, 2]): { w: MixWeights; kind1: number | null; kind2: number | null; tried: number } {
  let best: { w: MixWeights; v: number; sum: number; k1: number; k2: number } | null = null;
  let tried = 0;
  for (const a of grid) for (const b of grid) for (const c of grid) for (const d of grid) {
    if (a + b + c + d === 0) continue;
    tried++;
    const w = { A1: a, A2: b, A4: c, brain: d };
    let k1 = 0, k2 = 0;
    for (const r of recs) {
      const cand = rankOfScores(mixScores(r, w), r.cand.A1 ?? r.cand.A0 ?? EMPTY_FILL);
      if (cand.kind.slice(0, 1).includes(r.truth.kind)) k1++;
      if (cand.kind.slice(0, 2).includes(r.truth.kind)) k2++;
    }
    const v = k1 + k2, sum = a + b + c + d;
    if (!best || v > best.v || (v === best.v && sum < best.sum)) best = { w, v, sum, k1, k2 };
  }
  const n = recs.length;
  return { w: best?.w ?? { A1: 1, A2: 0, A4: 0, brain: 0 }, kind1: n && best ? Math.round((best.k1 / n) * 1000) / 10 : null, kind2: n && best ? Math.round((best.k2 / n) * 1000) / 10 : null, tried };
}
/** A6 の候補を全部の行に足す（重みは当てはめる組で決めた物） */
export function applyMix(recs: VecRec[], w: MixWeights): void {
  for (const r of recs) r.cand.A6 = rankOfScores(mixScores(r, w), r.cand.A1 ?? r.cand.A0 ?? EMPTY_FILL);
}

// ─── 表（比べる方法が全部そろう番だけ＝同じ分母）────────────────────────────────────
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);
export const commonOf = (recs: ReadonlyArray<VecRec>, methods: ReadonlyArray<VMethod>) => recs.filter((r) => methods.every((m) => !!r.cand[m]));
export function vecHitTable(recs: ReadonlyArray<VecRec>, methods: ReadonlyArray<VMethod>): { n: number; hit: Partial<Record<VMethod, Record<Grain, Array<number | null>>>> } {
  const xs = commonOf(recs, methods);
  const hit: Partial<Record<VMethod, Record<Grain, Array<number | null>>>> = {};
  for (const m of methods) {
    const row = {} as Record<Grain, Array<number | null>>;
    for (const g of GRAINS) row[g] = [1, 2, 3, 4].map((k) => pct(xs.filter((r) => hitOf(r, m, g, k)).length, xs.length));
    hit[m] = row;
  }
  return { n: xs.length, hit };
}
export type VecBrierRow = { n: number; base: number | null; by: Partial<Record<VMethod, number>>; skillVsA0: Partial<Record<VMethod, number>> };
export function vecBrierTable(recs: ReadonlyArray<VecRec>, methods: ReadonlyArray<VMethod>): Record<OutcomeLabel, VecBrierRow> {
  const out = {} as Record<OutcomeLabel, VecBrierRow>;
  const ms = methods.filter((m) => recs.some((r) => r.pred[m]));
  for (const lab of OUTCOME_LABELS) {
    const xs = recs.filter((r) => r.y[lab] !== null && ms.every((m) => r.pred[m]?.[lab] !== undefined));
    const by: Partial<Record<VMethod, number>> = {}, sk: Partial<Record<VMethod, number>> = {};
    if (xs.length) for (const m of ms) by[m] = Math.round((xs.reduce((s, r) => s + (r.pred[m]![lab]! - (r.y[lab] ? 1 : 0)) ** 2, 0) / xs.length) * 10000) / 10000;
    for (const m of ms) if (by.A0 && by[m] !== undefined) sk[m] = Math.round((1 - by[m]! / by.A0) * 1000) / 10;
    out[lab] = { n: xs.length, base: xs.length ? pct(xs.filter((r) => r.y[lab]).length, xs.length) : null, by, skillVsA0: sk };
  }
  return out;
}
/** 会話で束ねたブートストラップ（mA−mB の当たりの差・粒 g・上位 k）。同じ種で同じ幅 */
export function vecDiffCI(recs: ReadonlyArray<VecRec>, mA: VMethod, mB: VMethod, g: Grain, k: number, B = 1000, seed = 1225): { n: number; diff: number | null; lo: number | null; hi: number | null } {
  const xs = commonOf(recs, [mA, mB]);
  const stat = (ys: ReadonlyArray<VecRec>) => (ys.length ? ((ys.filter((r) => hitOf(r, mA, g, k)).length - ys.filter((r) => hitOf(r, mB, g, k)).length) / ys.length) * 100 : null);
  const by = new Map<string, VecRec[]>();
  for (const r of xs) { if (!by.has(r.conv)) by.set(r.conv, []); by.get(r.conv)!.push(r); }
  const groups = [...by.values()];
  const d = stat(xs);
  if (!groups.length) return { n: 0, diff: null, lo: null, hi: null };
  const rnd = seededRandom(seed);
  const vals: number[] = [];
  for (let b = 0; b < B; b++) {
    const ys: VecRec[] = [];
    for (let i = 0; i < groups.length; i++) ys.push(...groups[Math.floor(rnd() * groups.length)]);
    const v = stat(ys);
    if (v !== null) vals.push(v);
  }
  vals.sort((a, b) => a - b);
  const q = (p: number) => (vals.length ? Math.round(vals[Math.min(vals.length - 1, Math.max(0, Math.floor(p * vals.length)))] * 10) / 10 : null);
  return { n: xs.length, diff: d === null ? null : Math.round(d * 10) / 10, lo: q(0.025), hi: q(0.975) };
}
export function vecMissTable(recs: ReadonlyArray<VecRec>, m: VMethod): Array<{ type: MissType; n: number; pct: number | null }> {
  const c = new Map<MissType, number>();
  for (const r of recs) { const t = r.cand[m] ? missTypeCore(r.cand[m]!.kind[0], r.truth.kind, r.aim, r.near) : null; if (t) c.set(t, (c.get(t) ?? 0) + 1); }
  const tot = [...c.values()].reduce((s, x) => s + x, 0);
  return [...c.entries()].sort((a, b) => b[1] - a[1]).map(([type, n]) => ({ type, n, pct: pct(n, tot) }));
}
/** 駅ごとの 返信の型の上位2つ（方法ごと・多い駅から top 個） */
export function vecStationTable(recs: ReadonlyArray<VecRec>, methods: ReadonlyArray<VMethod>, top = 8): Array<{ station: string; n: number; kind2: Partial<Record<VMethod, number | null>> }> {
  const xs = commonOf(recs, methods);
  const by = new Map<string, VecRec[]>();
  for (const r of xs) { if (!by.has(r.station)) by.set(r.station, []); by.get(r.station)!.push(r); }
  return [...by.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, top).map(([station, ys]) => ({
    station, n: ys.length, kind2: Object.fromEntries(methods.map((m) => [m, pct(ys.filter((r) => hitOf(r, m, "kind", 2)).length, ys.length)])) as Partial<Record<VMethod, number | null>>,
  }));
}
