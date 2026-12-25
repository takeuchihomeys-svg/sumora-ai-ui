// scripts/lib/viewing-arrange-stage.ts — 内覧調整の駅（viewing_arrange）の番を、内覧の流れの段（app/lib/viewing-flow.ts）で分け、
//   地図の今の候補・段の次の AIX・案の腕の候補・ブレイン・実際の手を並べて数える（純関数・DB/LLM なし・本文を返さない）
//
// 2026-12-25 作業員W1（台帳 #1730 B・統括役 12/25「(i) viewing_arrange の駅を中の段2つに分ける（誘う前／誘った・日はまだ）」
//   「(ii) 安全網: 済んだ1回きりの AIX（同じ会話で押した viewing_invite など）を駅の候補から外す」・どちらもまず記録だけ）:
//   読む台本は scripts/audit-viewing-arrange-stage.ts（夜だけ）。地図・ブレインの材料は変えない（数えるだけ）。
//   段（viewing-flow・9/30 竹内さんの言葉から作った物）: none／wished＝誘う前・proposing＝誘った・日はまだ・date_agreed＝日が決まった・待ち合わせはまだ・
//     confirmed／done＝駅の先（待ち合わせを送った・内覧後）
//   案の腕の候補（armCandidatesOf・まだ地図に入れない）: 誘う前→内覧日調整／proposing→今回が日だけ・別日（viewingFlowNextAix が内覧日調整）の時だけ内覧日調整、
//     ほかは返信（答えるだけ）／date_agreed→待ち合わせ／駅の先→候補なし
//   比べる物（実際の手＝その番に押した最初の AIX・無ければ返信）:
//     union＝地図の今の候補（next.aix の和）に実際の手があるか（返信は和に無い）・vf＝段の次の AIX（null＝返信）が合うか・arm＝案の腕の候補が合うか・brain＝ブレインが合うか
//     直る＝ブレインは外れ・候補が実際の手を持ち、ブレインの外れの手は持たない／壊す＝ブレインは合う・候補がその手を落とす（誤って変える数）
import type { ViewingFlowStage } from "../../app/lib/viewing-flow";

export const REPLY_ACT = "返信";
export type VfNext = "viewing_invite" | "meeting_place" | null;
export type ArrangeRow = {
  stage: ViewingFlowStage; currentReply: string | null; currentWish: boolean; vfNext: VfNext;
  /** "aix:<鍵>" または「返信」 */
  brain: string; actual: string;
  /** その番より前14日に同じ会話で AIX【内覧日調整】を送っていた（(ii) の「済んだ」） */
  invitedBefore: boolean;
  writer: string;
};
export const STAGE_GROUPS = ["誘う前", "誘った・日はまだ", "日が決まった", "駅の先"] as const;
export type StageGroup = (typeof STAGE_GROUPS)[number];

export function stageGroupOf(stage: ViewingFlowStage): StageGroup {
  return stage === "none" || stage === "wished" ? "誘う前" : stage === "proposing" ? "誘った・日はまだ" : stage === "date_agreed" ? "日が決まった" : "駅の先";
}

/** 案の腕の候補（AIX の鍵・空＝返信） */
export function armCandidatesOf(stage: ViewingFlowStage, vfNext: VfNext): string[] {
  const g = stageGroupOf(stage);
  if (g === "誘う前") return ["viewing_invite"];
  if (g === "誘った・日はまだ") return vfNext === "viewing_invite" ? ["viewing_invite"] : [];
  if (g === "日が決まった") return ["meeting_place"];
  return [];
}
/** (ii) の一律の「済んだら外す」（同じ会話で内覧日調整を送っていたら候補から外す）を、今の地図の和に当てた候補 */
export function doneDropCandidatesOf(invitedBefore: boolean, union: readonly string[]): string[] {
  return invitedBefore ? union.filter((k) => k !== "viewing_invite") : [...union];
}

const keyOfAct = (act: string): string | null => (act.startsWith("aix:") ? act.slice(4) : null);
/** 候補の並び（空＝返信）が実際の手に合うか */
export function candidatesHit(cands: readonly string[], actual: string): boolean {
  const k = keyOfAct(actual);
  return k === null ? cands.length === 0 : cands.includes(k);
}

type El = { at?: string | null; aix_type?: string | null };
/** その番に押した最初の AIX（line_watch_turns.staff_aix の at の順・無ければ verdict_detail.staff_aix の先頭）→ "aix:<鍵>"。無ければ「返信」 */
export function firstStaffActOf(staffAix: unknown, vdStaffAix: unknown, keyOf: (s: string | null | undefined) => string | null): string {
  const els = (Array.isArray(staffAix) ? staffAix : []) as El[];
  const dated = els.map((e) => ({ t: Date.parse(String(e?.at ?? "")), k: keyOf(e?.aix_type ?? null) })).filter((e) => e.k && Number.isFinite(e.t)).sort((a, b) => a.t - b.t);
  if (dated.length) return `aix:${dated[0].k}`;
  const vd = (Array.isArray(vdStaffAix) ? vdStaffAix : []).map((v) => keyOf(typeof v === "string" ? v : null)).filter((v): v is string => !!v);
  if (vd.length) return `aix:${vd[0]}`;
  const undated = els.map((e) => keyOf(e?.aix_type ?? null)).filter((v): v is string => !!v);
  return undated.length ? `aix:${undated[0]}` : REPLY_ACT;
}

export type ArrangeTally = {
  n: number; actual: Record<string, number>; brain: Record<string, number>;
  brainHit: number; unionHas: number; vfHit: number; armHit: number; dropHit: number;
  vfFix: number; vfBreak: number; armFix: number; armBreak: number; dropFix: number; dropBreak: number;
};
const emptyTally = (): ArrangeTally => ({ n: 0, actual: {}, brain: {}, brainHit: 0, unionHas: 0, vfHit: 0, armHit: 0, dropHit: 0, vfFix: 0, vfBreak: 0, armFix: 0, armBreak: 0, dropFix: 0, dropBreak: 0 });

/**
 * 番を鍵（key）ごとに数える。union は地図の今の候補（ROUTE_NODES.viewing_arrange.next.aix）。
 *   ブレインの当たりは「ブレインの手＝実際の手」。予想3つ（vf・arm・drop）はそれぞれ「候補が実際の手に合う」
 *   drop は (ii) の一律の済んだら外す（今の和から内覧日調整を外す）。返信の番は候補が空の時だけ合う
 */
export function tallyArrange<R extends ArrangeRow>(rows: ReadonlyArray<R>, union: readonly string[], key: (r: R) => string): Map<string, ArrangeTally> {
  const out = new Map<string, ArrangeTally>();
  for (const r of rows) {
    const k = key(r);
    const t = out.get(k) ?? emptyTally();
    t.n++;
    t.actual[r.actual] = (t.actual[r.actual] ?? 0) + 1;
    t.brain[r.brain] = (t.brain[r.brain] ?? 0) + 1;
    const bh = r.brain === r.actual;
    if (bh) t.brainHit++;
    if (candidatesHit(union, r.actual) && keyOfAct(r.actual) !== null) t.unionHas++;
    const preds: Array<["vf" | "arm" | "drop", string[]]> = [
      ["vf", r.vfNext ? [r.vfNext] : []],
      ["arm", armCandidatesOf(r.stage, r.vfNext)],
      ["drop", doneDropCandidatesOf(r.invitedBefore, union)],
    ];
    for (const [p, cands] of preds) {
      const hit = candidatesHit(cands, r.actual);
      if (hit) t[`${p}Hit`]++;
      if (!bh && hit && !candidatesHit(cands, r.brain)) t[`${p}Fix`]++; // 直る＝候補が実際の手を持ち、ブレインの外れの手は持たない
      if (bh && !hit) t[`${p}Break`]++; // 壊す＝ブレインが合っていた手を候補から落とす
    }
    out.set(k, t);
  }
  return out;
}

/** 多い順の上位（「aix:meeting_place 18・返信 7」の形・鍵は AIX の鍵か返信だけ） */
export function topActs(rec: Record<string, number>, limit = 5): string {
  return Object.entries(rec).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, limit).map(([k, v]) => `${k.replace(/^aix:/, "")} ${v}`).join("・");
}
