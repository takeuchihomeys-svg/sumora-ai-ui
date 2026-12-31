// scripts/lib/exam-strategy-fields.ts — 試験の問題に作戦の欄（作戦の表の葉・駅・めがけた所・次の1〜2手・結末）を全部の記録から費用0で付ける（純関数＋表を読むだけ・DB/LLM なし・本文なし）
//
// 2026-12-25 作業員W2（台帳 #1708 段2 ①②・作戦の表 #1681 と組・統括役 12/25 4時「#1681（作戦の表）と組。W1 の表の葉 id が main に入ってから」）:
//   材料は全部の記録の表（<exam-cache>/full-record/turns.jsonl・#1682・竹内さんの番だけ・会話は頭8字・本文なし）。結末 end と番の後の最初の節目 next は、
//   その表が deal_outcomes を会話ごとに合わせ済み（full-record-turns.convEndOf・nextMilestoneOf）＝ここで DB を読まない。
//   問題（spec.json の conv・at＝お客様の最後の通）を、同じ会話の番のうち「番の時刻 − 返しの遅れ quietH」がお客様の最後の通に一番近い番に当てる。
//     quietH は 0.1時間に丸めてある（±3分）。12/25 の下見（spec 658問・表 2,179番）: 当たった 420問の差は p50 1.4分・p99 3.0分・最大 3.9分 → 5分で切る。
//     当たらない問題（会話が表に無い 74・この時刻の後に竹内さんの番が無い 91・時刻の合う番が無い 48・近いが外 8・従業員の番 17）は欄を付けない＝「測れない」。
//   欄（spec.json の ExamSpec・scripts/brain-exam-add.ts）:
//     strategy＝作戦の表の葉（matchStrategyLeaf: 番より前の列＝駅・分かれ道・合図と、竹内さんの一手 act で選ぶ）。葉に入らない番は leaf=null と穴の種類（strategyHoleOf）。
//       申込以降（post_apply）・時刻で送った挨拶（timed_greeting）の番は作戦の表の外（このツールは申込まで）＝leaf=null・hole="scope:<範囲>"
//     station＝番の駅（地図 apply-route-map）・aimStation＝竹内さんの一手がめがけた所（全部の記録の aim＝aimOfAct の言葉の先頭: 見積・内覧・申込で押さえる・確かめる・探す約束 等）
//     nextMoves＝竹内さんのこの番と次の番の一手（同じ会話の次の番が NEXT_MOVE_MAX_H 以内の時だけ2つ目）
//     outcome＝会話の結末（成約・申込・内覧・止まった）と番の後の最初の節目（内覧・申込・成約と番からの時間）
//   どの欄も problemHash（brain-exam-baseline・exam-writer-labels）と specHashOf（SPEC_KEYS の外）に入れない＝付けても前の取り置き・共有の置き場を作り直さない。
//   足す入口（brain-exam-add --add／--add-batch・realmiss-add-watch）は欄を付けられない問題を断る（strategyGateRefusal・止める EXAM_ADD_STRATEGY_GATE=off）。
//     正解が従業員の番（writer:"employee"）は竹内さんの作戦の欄が付かない問題として通す（合否の数えに入らない問題・#450）。
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { matchStrategyLeaf, strategyHoleOf } from "../../app/lib/strategy-table";

/** 全部の記録の表の1番（使う欄だけ） */
export type StrategyTurnRow = {
  conv: string; n: number; at: string; scope: string; quietH?: number | null; nextTurnH?: number | null;
  station: string | null; branch: string | null; signal?: readonly string[] | null; act: string | null; aim?: readonly string[] | null;
  next?: { kind?: string | null; h?: number | null } | null; end?: string | null;
};
/** 作戦（葉）の欄 */
export type ExamStrategy = {
  /** 作戦の表の葉 id（入らない番は null） */ leaf: string | null;
  /** 作戦 id（STRATEGIES のキー） */ id: string | null;
  /** 考え方（advance・wait・check・cheap・show） */ mode: string | null;
  /** 進める／待つ */ push: string | null;
  /** 葉に入らない訳（strategyHoleOf の種類・範囲の外は scope:<範囲>）。入った時は null */ hole: string | null;
  /** 当てた番（全部の記録の表の番の番号 n・会話の中の順）と、お客様の最後の通との差（分）・表を作った日 */ turn: number; dMin: number; record: string | null;
};
export type ExamOutcome = { end: string | null; next: { kind: string; h: number } | null };
export type ExamStrategyFields = { strategy: ExamStrategy; station: string | null; aimStation: string | null; nextMoves: string[]; outcome: ExamOutcome };
/** 欄の名（spec.json の ExamSpec と同じ・hash から外す名前の正本） */
export const STRATEGY_FIELD_KEYS = ["strategy", "station", "aimStation", "nextMoves", "outcome"] as const;

export const STRATEGY_MATCH_TOL_MIN = 5;
/** 次の番の一手を「次の1〜2手」に入れる間（それより後の番は別の場面） */
export const NEXT_MOVE_MAX_H = 14 * 24;
export const STRATEGY_TURNS_FILE = (root: string) => join(root, "full-record", "turns.jsonl");

export type StrategyIndex = { byConv: Map<string, StrategyTurnRow[]>; record: string | null; turns: number };
/** 表の番を会話（頭8字）ごとに番の順へ */
export function indexStrategyTurns(turns: readonly StrategyTurnRow[], record: string | null = null): StrategyIndex {
  const byConv = new Map<string, StrategyTurnRow[]>();
  for (const t of turns) {
    if (!t || typeof t.conv !== "string" || !t.conv) continue;
    const a = byConv.get(t.conv) ?? [];
    a.push(t);
    byConv.set(t.conv, a);
  }
  for (const a of byConv.values()) a.sort((x, y) => x.n - y.n || Date.parse(x.at) - Date.parse(y.at));
  return { byConv, record, turns: turns.length };
}

/** 問題（conv・at）に当たる番。当たらなければ訳 */
export function turnForProblem(p: { conv?: string | null; at?: string | null }, idx: StrategyIndex, tolMin = STRATEGY_MATCH_TOL_MIN): { t: StrategyTurnRow; i: number; dMin: number } | { why: string } {
  const conv = String(p.conv ?? "").slice(0, 8);
  const pAt = Date.parse(String(p.at ?? ""));
  if (!conv || !Number.isFinite(pAt)) return { why: "問題に会話か時刻が無い" };
  const ts = idx.byConv.get(conv);
  if (!ts?.length) return { why: "会話が全部の記録の表に無い（竹内さんの番の無い会話）" };
  let best: { t: StrategyTurnRow; i: number; dMin: number } | null = null;
  for (let i = 0; i < ts.length; i++) {
    const t = ts[i];
    const at = Date.parse(t.at);
    if (!Number.isFinite(at) || at < pAt - 60_000) continue; // 番はお客様の通の後（同じ秒の揺れは1分まで）
    const lastCust = at - (Number(t.quietH) || 0) * 3_600_000;
    const dMin = Math.abs(lastCust - pAt) / 60_000;
    if (!best || dMin < best.dMin) best = { t, i, dMin };
  }
  if (!best) return { why: "この時刻の後に竹内さんの番が無い（ほかのスタッフが返した・返していない）" };
  if (best.dMin > tolMin) return { why: `時刻の合う竹内さんの番が無い（一番近い番まで ${Math.round(best.dMin)}分＞${tolMin}分）` };
  return best;
}

/** 問題の作戦の欄（当たらなければ訳） */
export function strategyFieldsOf(p: { conv?: string | null; at?: string | null }, idx: StrategyIndex, tolMin = STRATEGY_MATCH_TOL_MIN): ExamStrategyFields | { why: string } {
  const hit = turnForProblem(p, idx, tolMin);
  if ("why" in hit) return hit;
  const { t, i, dMin } = hit;
  const conv = idx.byConv.get(String(p.conv ?? "").slice(0, 8)) ?? [];
  const turn = { station: t.station ?? null, branch: t.branch ?? null, signals: [...(t.signal ?? [])], act: t.act ?? null };
  let strategy: ExamStrategy;
  if (t.scope !== "in") strategy = { leaf: null, id: null, mode: null, push: null, hole: `scope:${t.scope}`, turn: t.n, dMin: r1(dMin), record: idx.record };
  else {
    const m = matchStrategyLeaf(turn);
    strategy = m
      ? { leaf: m.leaf.id, id: m.leaf.strategy, mode: m.leaf.mode, push: m.leaf.push, hole: null, turn: t.n, dMin: r1(dMin), record: idx.record }
      : { leaf: null, id: null, mode: null, push: null, hole: strategyHoleOf(turn) ?? "move_not_in_table", turn: t.n, dMin: r1(dMin), record: idx.record };
  }
  const nx = conv[i + 1];
  const gapH = nx ? (Date.parse(nx.at) - Date.parse(t.at)) / 3_600_000 : null;
  const nextMoves = [t.act, ...(nx?.act && gapH != null && Number.isFinite(gapH) && gapH <= NEXT_MOVE_MAX_H ? [nx.act] : [])].filter((x): x is string => !!x);
  const next = t.next?.kind && typeof t.next.h === "number" ? { kind: t.next.kind, h: t.next.h } : null;
  return { strategy, station: t.station ?? null, aimStation: t.aim?.[0] ?? null, nextMoves, outcome: { end: t.end ?? null, next } };
}

/** 表を読む（無い・読めない時は null と訳） */
export function loadStrategyIndex(file: string): { idx: StrategyIndex | null; why: string | null } {
  if (!existsSync(file)) return { idx: null, why: `全部の記録の表が無い（${file}・scripts/full-record-turns.ts を先に）` };
  try {
    const rows = readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l) as StrategyTurnRow);
    const record = new Date(statSync(file).mtimeMs + 9 * 3_600_000).toISOString().slice(0, 10);
    return { idx: indexStrategyTurns(rows, record), why: null };
  } catch (e) { return { idx: null, why: `全部の記録の表を読めない（${String(e).slice(0, 80)}）` }; }
}

export const strategyGateOn = (env: Record<string, string | undefined>) => String(env.EXAM_ADD_STRATEGY_GATE ?? "").trim().toLowerCase() !== "off";
/**
 * 足す入口の門: 作戦の欄を付けられない問題は足さない（訳を返す）。付けられる時は null（呼ぶ側は strategyFieldsOf の欄を問題に付ける）。
 *   止める EXAM_ADD_STRATEGY_GATE=off・正解が従業員の番（writer:"employee"）は通す
 */
export function strategyGateRefusal(p: { conv?: string | null; at?: string | null; writer?: string | null }, loaded: { idx: StrategyIndex | null; why: string | null }, env: Record<string, string | undefined> = process.env): string | null {
  if (!strategyGateOn(env)) return null;
  if (p.writer === "employee") return null;
  if (!loaded.idx) return `作戦の欄を付けられない: ${loaded.why ?? "全部の記録の表が無い"}（止める EXAM_ADD_STRATEGY_GATE=off）`;
  const f = strategyFieldsOf(p, loaded.idx);
  return "why" in f ? `作戦の欄を付けられない: ${f.why}（従業員の番なら writer:"employee"・表の後の竹内さんの番なら scripts/full-record-turns.ts で表を作り直してから・止める EXAM_ADD_STRATEGY_GATE=off）` : null;
}

/** 問題に欄を付けた物（付けられない時は元のまま・欄は消さない） */
export function withStrategyFields<T extends Record<string, unknown>>(p: T, idx: StrategyIndex | null): { p: T; changed: boolean; why: string | null } {
  if (!idx) return { p, changed: false, why: "全部の記録の表が無い" };
  const f = strategyFieldsOf(p as unknown as { conv?: string; at?: string }, idx);
  if ("why" in f) return { p, changed: false, why: f.why };
  const next = { ...p, ...f } as unknown as T;
  const same = STRATEGY_FIELD_KEYS.every((k) => JSON.stringify((p as Record<string, unknown>)[k] ?? null) === JSON.stringify((f as Record<string, unknown>)[k] ?? null));
  return { p: same ? p : next, changed: !same, why: null };
}

/** 葉ごとの竹内さん本人の問題の数（⑥ の「20番以上」の数え・葉に入った問題だけ）。合図は全部の記録の言葉 */
export const LEAF_MIN_PROBLEMS = 20;
export function leafCoverageOf(fields: ReadonlyArray<Pick<ExamStrategyFields, "strategy"> | null>, leafIds: readonly string[]): { byLeaf: Record<string, number>; short: string[]; measurable: string[] } {
  const byLeaf: Record<string, number> = Object.fromEntries(leafIds.map((id) => [id, 0]));
  for (const f of fields) { const l = f?.strategy?.leaf; if (l) byLeaf[l] = (byLeaf[l] ?? 0) + 1; }
  const short = leafIds.filter((id) => (byLeaf[id] ?? 0) < LEAF_MIN_PROBLEMS);
  return { byLeaf, short, measurable: leafIds.filter((id) => (byLeaf[id] ?? 0) >= LEAF_MIN_PROBLEMS) };
}

const r1 = (x: number) => Math.round(x * 10) / 10;
