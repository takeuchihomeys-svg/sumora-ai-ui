// scripts/lib/pillar-rules.ts — 柱の「今」と「次」の行に、作業の前に読む決まり（設計知見の RAG・P0/P1 の上位）を付ける決まり（純関数・台帳 #1881 ③・KB 931ffc7f・07f2cbfa）
//
// 2026-12-26 統括役（竹内さん 12/26 17時台「ちゃんと設計知見もRAGのようなものでひつようなのりかいしたり　重要なのは重要にする土台整えているのか」）:
//   実物（17:30 の DB）: 開いた台帳の行 855本のうち 506本が設計知見とつながっていなかった。決め 07f2cbfa「設計知見は作業の最初だけでなく判断の場面ごとに
//   引き直す（作る人・確かめる人の両方）」はあるのに、守らせる仕組みが無く、作業員は行の題と next_step だけで作り始めていた。
//   毎朝（self-improve --write）柱ごとに「今」と「次」2本の行の題で設計知見を引き（kb.ts と同じ searchKbPinned・P0 の別枠つき）、
//   P0/P1 の上位を next_step に1行で付ける（7日のうちに付けた印があれば付け直さない＝next_step を膨らませない）。
//   流れの点検 pillar_head_rules が「今」の行の印を見る（付いていない・7日より古い「今」があれば赤）。
export const RULES_MARK = "作業の前に読む決まり（RAG・#1881 ③）";
/** 付け直すまでの日数 */
export const RULES_FRESH_DAYS = 7;
/** 柱ごとに印を付ける行の数（今＋次） */
export const RULES_HEADS_PER_PILLAR = 3;
/** 1行に出す決まりの数 */
export const RULES_TOP = 5;

const DONE = new Set(["done", "dropped", "on"]);
export type HeadRow = { id: number; title: string; stage: string; parent_id: number | null; pillar_order: number | null; next_step?: string | null };

/** 柱ごとの今と次（始めの表示 sync-sumora-memory.js と同じ選び: 直下の子を pillar_order の小さい順・無い物は後ろ・同じなら id・閉じた物は除く） */
export function pillarHeads(rows: ReadonlyArray<HeadRow>, pillarIds: ReadonlyArray<number>, per = RULES_HEADS_PER_PILLAR): Array<{ pillar: number; row: HeadRow; rank: number }> {
  const out: Array<{ pillar: number; row: HeadRow; rank: number }> = [];
  for (const p of pillarIds) {
    const kids = rows.filter((r) => r.parent_id === p && !DONE.has(r.stage))
      .sort((a, b) => (a.pillar_order ?? 1e9) - (b.pillar_order ?? 1e9) || a.id - b.id)
      .slice(0, per);
    kids.forEach((row, rank) => out.push({ pillar: p, row, rank }));
  }
  return out;
}

const MARK_RE = /\[(\d{1,2})\/(\d{1,2}) (\d{1,2}):(\d{2}) 作業の前に読む決まり（RAG・#1881 ③）\]/g;

/** next_step の一番新しい印の時刻（JST の MM/DD HH:MM を、今に一番近い年で読む）。無ければ null */
export function rulesMarkedAt(nextStep: string | null | undefined, nowMs: number): number | null {
  let best: number | null = null;
  for (const m of String(nextStep ?? "").matchAll(MARK_RE)) {
    const [mo, d, h, mi] = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
    const y = new Date(nowMs + 9 * 3600_000).getUTCFullYear();
    const cands = [y - 1, y, y + 1].map((yy) => Date.UTC(yy, mo - 1, d, h - 9, mi));
    const t = cands.reduce((a, b) => (Math.abs(b - nowMs) < Math.abs(a - nowMs) ? b : a));
    if (best == null || t > best) best = t;
  }
  return best;
}

export const rulesFresh = (nextStep: string | null | undefined, nowMs: number, days = RULES_FRESH_DAYS): boolean => {
  const t = rulesMarkedAt(nextStep, nowMs);
  return t != null && nowMs - t <= days * 86_400_000 && t <= nowMs + 3600_000;
};

export type RuleHit = { id: string; title: string; priority: number | null; pinned?: boolean };

/** 付ける1行（P0 の別枠を先・P0/P1 だけ・同じ id は1回・上位 RULES_TOP） */
export function rulesNote(hits: ReadonlyArray<RuleHit>, stamp: string, top = RULES_TOP): string | null {
  const seen = new Set<string>();
  const pick = [...hits].filter((h) => h.priority != null && h.priority <= 1)
    .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned))
    .filter((h) => { const k = h.id.slice(0, 8); if (seen.has(k)) return false; seen.add(k); return true; })
    .slice(0, top);
  if (!pick.length) return null;
  const body = pick.map((h) => `${h.priority === 0 ? "★P0" : "P1"} ${h.id.slice(0, 8)} ${String(h.title ?? "").replace(/^【[^】]*】/, "").replace(/\s+/g, " ").trim().slice(0, 34)}`).join("／");
  return `[${stamp} ${RULES_MARK}] ${body}（本文: scripts/kb.ts --id=<id8>・作る前と確かめる前に読む）`;
}

/** 流れの点検の材料: 今の行（rank 0）のうち印が無い・古い物 */
export function headsWithoutRules(heads: ReadonlyArray<{ pillar: number; row: HeadRow; rank: number }>, nowMs: number): Array<{ pillar: number; id: number }> {
  return heads.filter((h) => h.rank === 0 && !rulesFresh(h.row.next_step, nowMs)).map((h) => ({ pillar: h.pillar, id: h.row.id }));
}
