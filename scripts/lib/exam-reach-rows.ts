// scripts/lib/exam-reach-rows.ts — 「スイッチごとに何が効くか」の1本の表を、置き場の覚えと合わせて引く（#683 と #684・2026-11-25 作業員L）
//   表（コードで決まる物）: exam-switch-reach の SWITCH_REACH（needs・mark・metaKey・fixes）
//   覚え（前の on の回から）: 作業員A の置き場 <倉庫の根>/.claude/exam-cache/learned-reach.json（LearnedReachFile・loadLearnedReach・書くのは A の build-learned-reach）
//   使う所: exam-room（#684 の余地・fixes／needs）と exam-select（#683 の回す問題の最小の組・learned）が、同じ rowOf から同じ行を引く
//   置き場に無いスイッチ・無い問題は unknown（分からない＝絞らない）。置き場が無い・壊れている時も全部 unknown
import { join } from "node:path";
import { reachRowOf, SWITCH_REACH, type ReachRowOf, type SwitchReachDef } from "./exam-switch-reach";
import { loadLearnedReach, mergeLearned, markZeroOf, type Learned, type LearnedReachFile } from "./exam-learned-reach";

export type RowOf = (sw: string) => ReachRowOf;

/** 置き場の中身から、スイッチ→（問題→覚え）を引く関数 */
export function learnedLookup(file: LearnedReachFile | null): (sw: string) => ReadonlyMap<string, Learned> | null {
  return (sw) => {
    const s = file?.switches?.[sw];
    if (!s) return null;
    return new Map(Object.entries(s.problems ?? {}).map(([id, p]) => [id, p.v]));
  };
}

/** 置き場（既定は倉庫の根の exam-cache/learned-reach.json）を1回だけ読んで、表と合わせた rowOf を作る */
export function rowOfWith(o: { file?: LearnedReachFile | null; path?: string; cacheRoot?: string; table?: Record<string, SwitchReachDef> } = {}): RowOf {
  const file = o.file !== undefined ? o.file : loadLearnedReach(o.path ?? join(o.cacheRoot ?? "", "learned-reach.json"));
  const lookup = learnedLookup(file);
  const memo = new Map<string, ReachRowOf>();
  return (sw) => {
    let r = memo.get(sw);
    if (!r) { r = reachRowOf(sw, { table: o.table ?? SWITCH_REACH, learned: lookup }); memo.set(sw, r); }
    return r;
  };
}

/** exam-select の learned に渡す形（on の全部のスイッチの覚えを合わせる: どれか hit→hit・全部 none→none・ほかは unknown） */
export function learnedForSelect(onSwitches: readonly string[], rowOf: RowOf): (id: string) => Learned {
  const ms = onSwitches.map((s) => rowOf(s).learned);
  return (id) => mergeLearned(ms, id);
}

/** exam-room・exam-select に渡す表（rowOf の行から作る＝同じ行） */
export function tableOf(onSwitches: readonly string[], rowOf: RowOf): Record<string, SwitchReachDef> {
  const t: Record<string, SwitchReachDef> = {};
  for (const s of onSwitches) { const r = rowOf(s); if (r.inTable) { const { sw: _sw, inTable: _in, learned: _l, ...def } = r; t[s] = def; } }
  return t;
}

/** 2026-12-09 作業員L2（#683・EXAM_SELECT_BY_MARK）: exam-select の markZero に渡す形（置き場を読む・無い時は全部 false＝落とさない） */
export function markZeroForSelect(onSwitches: readonly string[], o: { file?: LearnedReachFile | null; cacheRoot?: string } = {}): (id: string) => boolean {
  const file = o.file !== undefined ? o.file : loadLearnedReach(join(o.cacheRoot ?? "", "learned-reach.json"));
  return markZeroOf(file, onSwitches);
}
/** EXAM_SELECT_BY_MARK（既定 off・on で印0の問題を選ばない側に＝実際に外すのは EXAM_SELECT_MINIMAL=on の時だけ） */
/** 印0で落とす時に要る off の全部合格の回の数（既定 2・EXAM_SELECT_BY_MARK_MIN_OFF=1 でゆるめる） */
export const selectByMarkMinOff = (env: Record<string, string | undefined> = process.env) => { const n = Number(env.EXAM_SELECT_BY_MARK_MIN_OFF ?? 2); return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 2; };
export const selectByMarkOn = (env: Record<string, string | undefined> = process.env) => (env.EXAM_SELECT_BY_MARK ?? "off").trim().toLowerCase() === "on";
