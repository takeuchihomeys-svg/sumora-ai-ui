// app/lib/first-contact-ds0.ts — 初回の守り（guard:first_contact）が判断の出所（decision_source）を書き換える前の出所を残す（記録だけ・判断は変えない）
//
// 2026-12-24 作業員W2（統括役の頼み・台帳 #1496 の件数の直し）: 初回の守りは、前の決まりが付けた出所
//   （例 rule:conditions_incomplete_hearing(area+rent)・決め打ちがブレインの property_send を条件ヒアリングにした番）を
//   "guard:first_contact+keep_hearing" / "guard:first_contact" で上書きする。そのため brain_decision_logs の ds だけで決め打ちを数えると
//   初回の番が隠れる（90日の実物: eb72d9fe 10/17・d65c387a 12/04 06:49 の2番。30日の数えが2番→3番に直った）。
//   ds の形は変えない（/^guard:first_contact/ で読む所・cron/brain-aix-eval の対付けがある）。守りの前の出所は別の欄 ds0 に残す。
// 運び方: brain-core の初回の守りから1行で印の箱（material_marks）に "ds0:<出所>" を1つ置き（会社の事実の company_fact:<id> と同じ形）、
//   digest（brain-decision-ledger.brainDecisionDigestExtra）がそれを ds0 に写す。プロンプトには入らない（material_marks は記録）。
// 数え方: scripts/audit-guard-hidden-source.ts（ds と ds0 の両方で出所を数える）。

export const DS0_MARK_PREFIX = "ds0:";
/** 前に出所が無い（ブレインの答えのまま守りに来た）番の値 */
export const DS0_NONE = "llm";
const DS0_MAX = 80;

/** 守りの前の出所の短い形。空・null は DS0_NONE（ブレインの答えのまま）。印の鍵に入れるので 80字まで */
export function firstContactDs0Of(before: string | null | undefined): string {
  const s = String(before ?? "").trim();
  return s ? Array.from(s).slice(0, DS0_MAX).join("") : DS0_NONE;
}

/** brain-core の初回の守りから1行で呼ぶ: 印の箱に "ds0:<出所>" を1つだけ置く（同じ番で2回呼ばれたら後の物だけ残す） */
export function noteFirstContactDs0(marks: Record<string, number>, before: string | null | undefined): void {
  for (const k of Object.keys(marks)) if (k.startsWith(DS0_MARK_PREFIX)) delete marks[k];
  marks[DS0_MARK_PREFIX + firstContactDs0Of(before)] = 1;
}

/** 印の箱（meta.material_marks）から ds0 を読む。無い・形が違う時は null */
export function ds0FromMarks(marks: unknown): string | null {
  if (!marks || typeof marks !== "object" || Array.isArray(marks)) return null;
  for (const [k, v] of Object.entries(marks as Record<string, unknown>)) {
    if (k.startsWith(DS0_MARK_PREFIX) && Number(v) > 0) { const s = k.slice(DS0_MARK_PREFIX.length).trim(); if (s) return s; }
  }
  return null;
}

/** 数える時の出所: 守りが上書きした番は ds0（守りの前の出所）、それ以外は ds。ds0 が DS0_NONE（前に出所が無い）なら ds のまま */
export function sourceBeforeGuard(digest: { ds?: unknown; ds0?: unknown } | null | undefined): string | null {
  const ds = typeof digest?.ds === "string" && digest.ds.trim() ? digest.ds.trim() : null;
  const ds0 = typeof digest?.ds0 === "string" && digest.ds0.trim() ? digest.ds0.trim() : null;
  if (ds0 && ds0 !== DS0_NONE && (!ds || /^guard:first_contact/.test(ds))) return ds0;
  return ds;
}
