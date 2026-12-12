// scripts/lib/exam-night-base-claim.ts — 夜の基準・夜の2つ目の目を1晩に1本だけ積む／夜の基準を先に流す（小さな読み口・LLM なし・DB なし）
//
// 2026-12-12 晩 作業員R4（統括役 (E) 優先2「基準の回が1晩1回作られて使い回されているか」）:
//   ① 二重に積む: 係が2つ（run.lock と run-remote の係）同じ 21:00 JST に「積む時か」を見て、印のファイル（night-base-last.json）を書く前に両方が積んでいた。
//      12/09・12/11・12/12 の晩で夜の基準と2つ目の目（OpenAI）が2本ずつ（conductor.log の「積んだ」が同じ秒に2行）。
//      12/09 の夜の基準は2回流れ（19:20Z と 19:31Z・$0.36 ずつ）、12/11 の2つ目の目も2回流れた（1本 $1.07〜1.34）。
//      ここでは積む前にその日の札（claim-locks/night-base-<日>.lock）を「無い時だけ作る」（wx）で取る。取れなかった係は積まない。
//   ② 夜の基準が最後に流れる: 夜の基準は priority 9（いちばん後）。12/10 の夜は 22:24Z（JST 7:24）に流れ、その夜の依頼は先に済んでいた。
//      12/11 の夜は一度も流れず（24時間待ち）、12/12 の夜は 39時間前の基準しか無い（依頼が自前で前を作る）。
//      EXAM_NIGHT_BASE_FIRST=on で夜の基準を priority 0 にする（2つ目の目は今のまま）。
//
// スイッチ（どちらも既定は記録だけ）:
//   EXAM_NIGHT_BASE_CLAIM: 既定 "warn"＝札が取れなくても今まで通り積み、二重をログと exam-cache/night-base-claim.jsonl に残す／"on"＝積まない／"off"＝札を見ない
//   EXAM_NIGHT_BASE_FIRST: 既定 off／"on"＝夜の基準の priority を 0 に
import { closeSync, mkdirSync, openSync, writeSync } from "node:fs";
import { join } from "node:path";

export type NightBaseClaimMode = "off" | "warn" | "on";
export function nightBaseClaimMode(env: Record<string, string | undefined> = process.env): NightBaseClaimMode {
  const v = String(env.EXAM_NIGHT_BASE_CLAIM ?? "").trim().toLowerCase();
  return v === "off" ? "off" : v === "on" ? "on" : "warn";
}
export function nightBaseFirstOn(env: Record<string, string | undefined> = process.env): boolean {
  return String(env.EXAM_NIGHT_BASE_FIRST ?? "").trim().toLowerCase() === "on";
}

/** その日の札を取る（無い時だけ作る）。取れた＝true・もう有る＝false・それ以外の失敗は true（止めない） */
export function claimNightBase(lockDir: string, day: string, who: string): boolean {
  try { mkdirSync(lockDir, { recursive: true }); } catch { /* 有る */ }
  try {
    const fd = openSync(join(lockDir, `night-base-${day}.lock`), "wx");
    try { writeSync(fd, JSON.stringify({ day, at: new Date().toISOString(), who })); } finally { closeSync(fd); }
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException)?.code === "EEXIST" ? false : true;
  }
}

/** 札が取れなかった時に積むか（純関数）。warn・off は今まで通り積む */
export function nightBaseShouldEnqueue(mode: NightBaseClaimMode, claimed: boolean): boolean {
  return mode !== "on" || claimed;
}

/** 夜の基準の依頼の priority（純関数）。on の時だけ 0 */
export function nightBasePriority(job: Record<string, unknown>, first: boolean): Record<string, unknown> {
  return first ? { ...job, priority: 0 } : job;
}
