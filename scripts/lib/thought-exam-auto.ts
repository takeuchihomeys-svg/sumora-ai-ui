// scripts/lib/thought-exam-auto.ts — 第2の竹内の考えの試験（thought-exam の脚）の両方が済んだら、係が採点と予想の行を dry で自分で回す（純関数・LLM 0）
// 2027-01-02 作業員W1（台帳 #1915・#2294 の④・統括役 01/02「係が両方の脚の後に採点の dry を自分で回す口も作ってください（人の手で止まらないように・#2296 と同じ考え方）」）
//   なぜ: 12/27 に計画 thx1227-1823 を作ったのに、脚を積む手と、脚の後に採点する手が人の手のままで、持ち主と時刻の無い待ちで6日止まった（採点 0/46）。
//   脚を積むのは費用があるので統括役の OK のまま。脚の後の採点と予想の行は LLM 0 の読みだけ＝係が dry で回し、差を控えと知らせに出す。
//   DB に書く --write は今まで通り統括役の OK の後（ここでは付けない）。
// 理解の書面（CLAUDE.md 8）:
//   ① 形: 合流（off の脚と on の脚 r<n> の両方が済んだ所で1回）。分かれ道は「今済んだのが off か on か」: off なら済んだ on 全部と組む・on なら off が済んでいる時だけ組む。
//   ② 前提: 脚の名は thought-exam の計画の名 thx<MMDD>-<HHMM> に -off／-r<n>。済み＝係の結果（results/<名>.json）の codes が全部 0。
//      計画の置き場 exam-cache/thought-exam/<計画>/run-<n>.manifest.json と problems.json。答案は脚の作業ツリーの scripts/brain-exam/results（同じ sha の写し）。
//      例外: 片方が落ちた（codes に 0 でない物）＝組まない・もう回した（控えがある）＝2度回さない・計画の控えが無い＝回さず1行で知らせる
//   ③ 入れ物: 係の1本ごとの後の口（reviewAfterExam と同じ所・落ちても係は止めない）。控えは results/<on の名>.thought-score.dry.txt と .thought-predict.dry.txt
//   ④ 言い直し: 「考えを渡した回と渡さない回がそろったら、係がその場で採点と予想の行を書かずに数えて控えに置き、統括役に知らせる。書き込みは統括役の OK の後」
import { join } from "node:path";

export const THOUGHT_LEG_RE = /^(thx\d{4}-\d{4})-(off|r(\d+))$/;
export const THOUGHT_AUTO_TIMEOUT_MS = 180_000;

export type ThoughtLeg = { plan: string; side: "off" | "on"; run: number | null };
export type ThoughtPair = { plan: string; run: number; on: string; off: string };

/** 止める: EXAM_THOUGHT_SCORE_AUTO=off（既定 on＝読むだけ・書かない） */
export const thoughtAutoOn = (env: Record<string, string | undefined>): boolean => String(env.EXAM_THOUGHT_SCORE_AUTO ?? "").trim().toLowerCase() !== "off";

export function thoughtLegOf(label: string): ThoughtLeg | null {
  const m = THOUGHT_LEG_RE.exec(String(label ?? "").trim());
  if (!m) return null;
  return m[2] === "off" ? { plan: m[1], side: "off", run: null } : { plan: m[1], side: "on", run: Number(m[3]) };
}

/** 係の結果が「済み」か（codes が1つ以上で全部 0） */
export const legDoneOk = (res: { codes?: ReadonlyArray<number | null> | null } | null | undefined): boolean =>
  !!res && Array.isArray(res.codes) && res.codes.length > 0 && res.codes.every((c) => c === 0);

/**
 * 今済んだ脚から、採点してよい組（純関数）。doneOk＝その名の脚が済んだか・runs＝計画の回の番号（manifest のある物）・scored＝もう控えのある on の名
 */
export function thoughtPairsReady(label: string, doneOk: (label: string) => boolean, runs: ReadonlyArray<number>, scored: (on: string) => boolean): ThoughtPair[] {
  const leg = thoughtLegOf(label);
  if (!leg || !doneOk(label)) return [];
  const off = `${leg.plan}-off`;
  const cands = leg.side === "off" ? runs : leg.run != null && runs.includes(leg.run) ? [leg.run] : [];
  if (leg.side === "on" && !doneOk(off)) return [];
  return cands
    .map((n) => ({ plan: leg.plan, run: n, on: `${leg.plan}-r${n}`, off }))
    .filter((p) => doneOk(p.on) && !scored(p.on));
}

/** 係は shell で子を起こす（spawnSyncBeat の shell: true）＝空白のある道は "" で囲む（exam-review-auto の reviewAutoArgv と同じ） */
const q = (x: string) => (/\s/.test(x) ? `"${x}"` : x);
/** 採点の dry の引数（npx に渡す・--write は付けない） */
export function thoughtScoreArgv(p: ThoughtPair, planDir: string): string[] {
  return ["--no-install", "tsx", "scripts/thought-exam.ts", "--score", `--on=${p.on}`, `--off=${p.off}`, q(`--manifest=${join(planDir, `run-${p.run}.manifest.json`)}`)];
}
/** 予想の行の dry の引数（on の回・--write は付けない） */
export function thoughtPredictArgv(p: ThoughtPair, planDir: string): string[] {
  return ["--no-install", "tsx", "scripts/thought-exam.ts", "--predict", `--label=${p.on}`, "--side=on", `--off=${p.off}`, q(`--manifest=${join(planDir, `run-${p.run}.manifest.json`)}`), q(`--problems=${join(planDir, "problems.json")}`)];
}
/** 控えの名（results の下・on の名ごと＝2度回さない印も兼ねる） */
export const thoughtScoreDryFile = (on: string) => `${on}.thought-score.dry.txt`;
export const thoughtPredictDryFile = (on: string) => `${on}.thought-predict.dry.txt`;

/** 係の記録の1行（純関数） */
export function thoughtAutoLineOf(p: ThoughtPair, r: { score: number | null; predict: number | null; sec: number }): string {
  const st = (c: number | null) => (c === 0 ? "済み" : c == null ? "時間切れ・止まった" : `落ちた（終わりの番号 ${c}）`);
  return `考えの試験の採点（#1915・dry・書かない）: ${p.on} × ${p.off}・採点 ${st(r.score)}・予想の行 ${st(r.predict)}・${r.sec}秒・控え results/${thoughtScoreDryFile(p.on)}｜--write は統括役の OK の後`;
}
