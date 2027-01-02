// scripts/lib/cmd-pair-lessons.ts — 作業員の対（X-off / X-on の cmd の依頼）の確かな悪化を、統括の学びの入口（audit-night-results の lessonsOut）の1組にする（純関数・LLM なし・DB なし）
//
// 2027-01-02 W2（台帳 #1661 ア A・統括役 01/02 12時前「ア（A と B の両方）で進める・12/31 の『足さない』を改める・shadow で3晩見てから #2253 の関所」）:
//   なぜ: 学びの下書き（exam-lessons-shadow）は係の組（runner=brain-exam）の結果の worseSure と missStages だけを読んでいた。12/20 から係の組は 12本・
//     作業員の対（runner=cmd・中で brain-exam を回す）は 153本のうち 125本で、対の判定（pairVerdictOf）は audit-night-results が作っていたが、
//     「外れの段の記録が無い」として lessonsOut に足していなかった（12/31 統括役）＝作業員の対の確かな悪化は学びに返らなかった。
//   理解の書面 ① 形: 夜の鎖の「組を読む」手（audit-night-results）の中で、作業員の対の組を係の組と同じ入れ物（lessonsOut の1組）に合流させる（分かれ道なし）。
//   ② 前提: 外れの段は on の答えの行（scripts/brain-exam/results/<on の rowsLabel>.jsonl）から、係と同じ部品（exam-miss-stage.summarizeMisses）で作る。
//      回ごとの記録の印は係の out.log（exam-queue/results/<on の依頼>.out.log）を parseLogTags で読む（無ければ印なしで作る＝段の決めは行の印だけ）。
//      例外: 確かな悪化 0 の対は足さない／on の行が無い問題は外れの段が無い（下書きの側で「外れの段の記録が無い」と数える）。
//   ③ 入れ物: lessonsOut の1組（label＝<対の名>-pair・スイッチ・at・判定の文・worseSure・missStages〔段・行・本質・最終の道 to・道が正解か pathOk・場面・守りの不合格〕）。
//      本文・名前は入れない（行の「…」は伏せる＝mask）。
//   ④ 言い直し（私の要約）: 「作業員の対の確かな悪化も、係の組と同じ形で統括の学びの下書きへ送る（今までは対の判定だけで学びには送っていなかった）。」
//   止める: NIGHT_LESSONS_CMD_PAIRS=off（今まで通り・対は学びに足さない）
import { summarizeMisses, type MissRowLite } from "./exam-miss-stage";

export const CMD_PAIR_LESSONS_SWITCH = "NIGHT_LESSONS_CMD_PAIRS";
export const cmdPairLessonsOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}) => (env[CMD_PAIR_LESSONS_SWITCH] ?? "").trim().toLowerCase() !== "off";

/** lessonsOut の1組の外れの段（audit-night-results の ExamResultLite.missStages と同じ形） */
export type PairMissStage = { id: string; stage?: string; line?: string; perRep?: string[]; essence?: string; to?: string | null; pathOk?: boolean | null; scene?: string; guardFail?: boolean };
export type PairLesson = { label: string; switches: string[]; at: string; verdict: string; worseSure: Array<{ id: string; why?: string }>; missStages: PairMissStage[] };

/** 作業員の対の1組から lessonsOut の1組（純関数）。確かな悪化 0 は null */
export function cmdPairLessonOf(o: {
  label: string; switches: ReadonlyArray<string>; at: string; verdict: string; worseSure: ReadonlyArray<string>;
  /** on の答えの行（その対の --only の問題の行） */ onRows: ReadonlyArray<MissRowLite>;
  /** 回ごとの記録の印（parseLogTags の「id#rep」→印）。無ければ行の印だけ */ tagsOf?: ((id: string, rep: number) => string[] | null) | null;
  guardsFail?: ReadonlyArray<string>;
  /** 本文の伏せ（audit-night-results の noBody） */ mask: (s: string | undefined) => string | undefined;
}): PairLesson | null {
  const worse = [...new Set(o.worseSure.filter(Boolean))];
  if (!worse.length) return null;
  const gf = new Set(o.guardsFail ?? []);
  const missStages: PairMissStage[] = [];
  for (const id of worse) {
    const rows = o.onRows.filter((r) => r.id === id).map((r) => ({ ...r, logTags: o.tagsOf ? o.tagsOf(r.id, r.rep ?? 0) : (r as { logTags?: string[] | null }).logTags ?? null }));
    const s = rows.length ? summarizeMisses(rows as MissRowLite[]) : null;
    if (!s) continue;
    missStages.push({
      id, stage: s.stage, line: o.mask(s.line), perRep: s.perRep.map((x) => o.mask(x) ?? ""), ...(s.essence ? { essence: s.essence } : {}), to: s.to, pathOk: s.pathOk,
      ...(((): { scene?: string } => { const sc = s.markers.find((k) => k.startsWith("scene_net:")); return sc ? { scene: sc.slice(10) } : {}; })()),
      ...(gf.has(id) ? { guardFail: true } : {}),
    });
  }
  return { label: o.label, switches: [...o.switches].filter(Boolean), at: o.at, verdict: o.mask(o.verdict) ?? "", worseSure: worse.map((id) => ({ id })), missStages };
}
