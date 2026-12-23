// scripts/lib/guard-hidden-source.ts — 初回の守りが出所を上書きした番も含めて、判断の出所（決め打ち）を数える（純関数・LLM/DB なし）
//
// 2026-12-24 作業員W2（統括役の頼み・台帳 #1496 の件数の直し）: brain_decision_logs の ds（decision_source）だけで決め打ちを数えると、
//   初回の守り（guard:first_contact+keep_hearing / guard:first_contact）が後で ds を書き換えた番が隠れる
//   （rule:conditions_incomplete_hearing は ds で 2番・守りの下に 2番＝90日 4番）。
//   ① digest.ds0 がある番（12/24 以降・app/lib/first-contact-ds0）は守りの前の出所をそのまま使う（sourceBeforeGuard）。
//   ② ds0 の無い前の番は、ブレインの生の答え（digest.la＝meta.aix_llm）と最終（aix）から決まった1つの形だけ推定する:
//      la=property_send かつ 最終 condition_hearing かつ ds が guard:first_contact+keep_hearing ＝ brain-core で LLM の property_send を
//      条件ヒアリングにできるのは決め打ち（rule:conditions_incomplete_hearing）だけ（HEARING_FROM_REPLY は finalAix が null の時だけ・
//      not_pickup_turn は実物の2番に当たらない＝12/24 純関数で確かめた）。推定は「推定」と分けて出す（確かな数に混ぜない）。
import { sourceBeforeGuard } from "../../app/lib/first-contact-ds0";

export type GuardDigest = { ds?: unknown; ds0?: unknown; la?: unknown; aix?: unknown };
export type SourceRead = { source: string | null; how: "ds" | "ds0" | "guess" };

/** ds0 の無い前の番で、守りの下にある決め打ちを推定する（推定できる形が無ければ null） */
export function guessHiddenSource(d: GuardDigest | null | undefined): string | null {
  if (!d || typeof d.ds0 === "string") return null;
  if (d.ds === "guard:first_contact+keep_hearing" && d.la === "property_send" && d.aix === "condition_hearing") return "rule:conditions_incomplete_hearing";
  return null;
}

/** 1つの判断の行の出所（数える時の物）。ds0 → 推定 → ds の順 */
export function readSource(d: GuardDigest | null | undefined): SourceRead {
  const before = sourceBeforeGuard(d as { ds?: unknown; ds0?: unknown });
  const ds = typeof d?.ds === "string" ? d.ds : null;
  if (before && before !== ds) return { source: before, how: "ds0" };
  const g = guessHiddenSource(d);
  if (g) return { source: g, how: "guess" };
  return { source: ds, how: "ds" };
}

/** 出所の頭（括弧の前）が prefix で始まる行を、ds そのまま／ds0／推定 に分けて数える */
export function countSource(rows: ReadonlyArray<GuardDigest | null | undefined>, prefix: string): { ds: number; ds0: number; guess: number; total: number } {
  const out = { ds: 0, ds0: 0, guess: 0, total: 0 };
  for (const d of rows) {
    const r = readSource(d);
    if (!r.source || !r.source.startsWith(prefix)) continue;
    out[r.how]++; out.total++;
  }
  return out;
}
