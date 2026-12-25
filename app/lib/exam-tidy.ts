// app/lib/exam-tidy.ts — 試験の整理整頓の物差し（純関数だけ・DB とファイルは scripts/audit-db-tidy.ts が読む）
//
// 2026-12-26 統括役（柱9 #1785 の子 #1787・竹内さん 12/26 1時「ぐちゃぐちゃやったら意味ないというか質悪いし、
//   把握できていないようになるから、そこもちゃんと土台として強化お願いね」・KB 80941503）。
//   試験が散らかると、古い決めの正解で採点し（質が落ちる）、結果が台帳から辿れず（把握できない）、同じ試験を何度も作る。
//   12/26 3時の数: 問題 658 のうち正解の決め（decisions）に設計知見を結んだのは 119（18%）・退役した設計知見に触れて
//   読み直しの印が無い問題 6・同じ番で同じ型の組 1（q591+q595）／14日の試験 149回のうち台帳の行から辿れるのは 1回・
//   14日に動いた台帳の行の試験の札 64本のうち試験の記録（exam_runs）にあるのは 20本（作業員が手で回した試験は exam_runs に行が無い）。
//
// 物差しの名前（quality_daily の metric・scope all）:
//   tidy:exam_problems             問題の数（従業員の番を除く）
//   tidy:exam_gold_linked_share    正解の決め（decisions）に設計知見を結んだ問題の割合（%・線なし＝広げていく数）
//   tidy:exam_gold_retired         正解の決めか本文（why・basis・acceptWhen・source）が退役した設計知見に触れ、読み直しの印（retiredReviewed）が無い問題
//   tidy:exam_same_turn_type       同じ会話・同じ時刻・同じ型の問題の組（重なり。型が違う物は同じ番の別の面を見るためにわざと分けた物＝数えない）
//   tidy:exam_runs_unlinked_share  14日の試験（型の点検を除く）のうち、台帳の行の試験の札から辿れない割合（%）
//   tidy:exam_labels_no_run_share  14日に動いた台帳の行の試験の札（型の点検を除く）のうち、試験の記録（exam_runs）に無い割合（%）
import type { TidyRed } from "./db-tidy";

export type ExamProblemLite = {
  id: string;
  type?: string | null;
  conv?: string | null;
  at?: string | null;
  writer?: string | null;
  decisions?: ReadonlyArray<{ kb?: string | null } | null> | null;
  retiredReviewed?: ReadonlyArray<{ kb?: string | null } | null> | null;
  why?: unknown;
  basis?: unknown;
  acceptWhen?: unknown;
  source?: unknown;
};

/** 設計知見の id の頭8字（小文字） */
export const id8Of = (s: unknown): string => String(s ?? "").trim().toLowerCase().slice(0, 8);
const ID8 = /\b[0-9a-f]{8}\b/g;

/** 本文（why・basis・acceptWhen・source）に出る id8 らしい語。設計知見かどうかは呼ぶ側の名簿（kbCurrent）で決める（sha・会話の id も混ざる） */
export function id8sMentioned(p: ExamProblemLite): string[] {
  const txt = JSON.stringify([p.why ?? null, p.basis ?? null, p.acceptWhen ?? null, p.source ?? null]).toLowerCase();
  return [...new Set(txt.match(ID8) ?? [])];
}

/** 問題が触れる id8 の全部（正解の決め・本文・読み直しの印）＝DB の設計知見の名簿を引く時に渡す */
export function kbIdsOfProblems(ps: readonly ExamProblemLite[]): string[] {
  const out = new Set<string>();
  for (const p of ps) {
    for (const d of p.decisions ?? []) { const k = id8Of(d?.kb); if (/^[0-9a-f]{8}$/.test(k)) out.add(k); }
    for (const r of p.retiredReviewed ?? []) { const k = id8Of(r?.kb); if (/^[0-9a-f]{8}$/.test(k)) out.add(k); }
    for (const k of id8sMentioned(p)) out.add(k);
  }
  return [...out];
}

export type GoldFreshness = { problems: number; linked: number; retired: Array<{ id: string; kb: string[]; where: "decisions" | "text" }> };

/**
 * 正解の鮮度。kbCurrent: id8 → true（現行）／false（退役）。名簿に無い id8 は設計知見でないとみる。
 * 正解の決めに退役した設計知見があれば "decisions"、無くて本文が触れていれば "text"。読み直しの印がある id8 は数えない。
 */
export function examGoldFreshness(ps: readonly ExamProblemLite[], kbCurrent: ReadonlyMap<string, boolean>): GoldFreshness {
  const live = ps.filter((p) => p.writer !== "employee");
  let linked = 0;
  const retired: GoldFreshness["retired"] = [];
  for (const p of live) {
    const reviewed = new Set((p.retiredReviewed ?? []).map((r) => id8Of(r?.kb)).filter(Boolean));
    const dec = [...new Set((p.decisions ?? []).map((d) => id8Of(d?.kb)).filter((k) => kbCurrent.has(k)))];
    if (dec.length) linked++;
    const decOld = dec.filter((k) => kbCurrent.get(k) === false && !reviewed.has(k));
    if (decOld.length) { retired.push({ id: p.id, kb: decOld, where: "decisions" }); continue; }
    const txtOld = id8sMentioned(p).filter((k) => kbCurrent.get(k) === false && !reviewed.has(k));
    if (txtOld.length) retired.push({ id: p.id, kb: txtOld, where: "text" });
  }
  return { problems: live.length, linked, retired };
}

/** 同じ会話・同じ時刻・同じ型の問題の組（2問以上）。会話か時刻が無い問題は数えない */
export function sameTurnTypeGroups(ps: readonly ExamProblemLite[]): string[][] {
  const g = new Map<string, string[]>();
  for (const p of ps) {
    if (!p.conv || !p.at || p.writer === "employee") continue;
    const k = `${p.conv}|${p.at}|${p.type ?? ""}`;
    g.set(k, [...(g.get(k) ?? []), p.id]);
  }
  return [...g.values()].filter((v) => v.length > 1);
}

/** 型の点検（tsc）の札。tsc-… ／ …-tsc ／ …-tsc2 ／ …-tsc-… */
export const isTscLabel = (l: string): boolean => /^tsc-|-tsc(\d|-|$)/.test(l);

/** 試験の記録の札が台帳の札と結べるか（同じ札か、台帳の札＋「-」で始まる＝試験の係が付ける -m・-a・-r…） */
export const labelMatches = (runLabel: string, ledgerLabel: string): boolean => runLabel === ledgerLabel || runLabel.startsWith(`${ledgerLabel}-`);

export type LinkCounts = { runs: number; runsLinked: number; labels: number; labelsWithRun: number; unlinkedExamples: string[]; noRunExamples: string[] };

/**
 * 試験の記録と台帳の試験の札のつながり。型の点検の札は外す・同じ札は1つに数える。
 *   辿れない試験＝最近の試験（recentRuns）のうち、台帳の全部の札（allLabels）のどれとも結べない物
 *   記録の無い札＝最近動いた台帳の行の札（recentLabels）のうち、全部の試験の記録（allRuns）のどれとも結べない物
 *   （12/26 3時の1回目は両方を14日だけで比べた＝注記で動いた行の古い札を「記録が無い」と数え 98% と出た → 比べる相手は全期間）
 */
export function examLinkCounts(
  i: { recentRuns: readonly string[]; allRuns?: readonly string[]; recentLabels: readonly string[]; allLabels?: readonly string[] },
  maxEx = 8,
): LinkCounts {
  const clean = (xs: readonly string[]) => [...new Set(xs.filter((l) => l && !isTscLabel(l)))];
  const runs = clean(i.recentRuns), allRuns = clean(i.allRuns ?? i.recentRuns);
  const labels = clean(i.recentLabels), allLabels = clean(i.allLabels ?? i.recentLabels);
  const unlinked = runs.filter((r) => !allLabels.some((l) => labelMatches(r, l)));
  const noRun = labels.filter((l) => !allRuns.some((r) => labelMatches(r, l)));
  return {
    runs: runs.length, runsLinked: runs.length - unlinked.length,
    labels: labels.length, labelsWithRun: labels.length - noRun.length,
    unlinkedExamples: unlinked.slice(0, maxEx), noRunExamples: noRun.slice(0, maxEx),
  };
}

export type ExamTidyCounts = {
  problems: number;
  goldLinkedShare: number | null;
  goldRetired: number;
  sameTurnType: number;
  runsUnlinkedShare: number | null;   // 分母 0 は null（数えていない＝赤にしない）
  labelsNoRunShare: number | null;
};

/** 線（越えたら赤）。12/26 3時の値: 退役に触れて読み直しの印が無い 6・同じ番で同じ型 1・辿れない試験 99%・記録の無い札 約65% */
export const EXAM_TIDY_LINES = { goldRetired: 0, sameTurnType: 0, runsUnlinkedShare: 50, labelsNoRunShare: 30 } as const;

/** 割合（%・小数1桁）。分母が 0 なら null */
export const sharePct = (a: number, b: number): number | null => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);

export function examTidyCountsOf(f: GoldFreshness, groups: readonly string[][], link: LinkCounts): ExamTidyCounts {
  return {
    problems: f.problems,
    goldLinkedShare: sharePct(f.linked, f.problems),
    goldRetired: f.retired.length,
    sameTurnType: groups.length,
    runsUnlinkedShare: sharePct(link.runs - link.runsLinked, link.runs),
    labelsNoRunShare: sharePct(link.labels - link.labelsWithRun, link.labels),
  };
}

/** 線を越えた物（赤）。数えられていない物（null）は赤にしない */
export function examTidyReds(c: ExamTidyCounts): TidyRed[] {
  const out: TidyRed[] = [];
  const over = (key: string, label: string, value: number | null, line: number) => {
    if (value === null || !Number.isFinite(value)) return;
    if (value > line) out.push({ key, label, value, line });
  };
  over("exam_gold_retired", "試験の正解が退役した決めに触れて読み直していない問題", c.goldRetired, EXAM_TIDY_LINES.goldRetired);
  over("exam_same_turn_type", "試験の同じ番・同じ型の問題の組", c.sameTurnType, EXAM_TIDY_LINES.sameTurnType);
  over("exam_runs_unlinked_share", "14日の試験で台帳の行から辿れない割合（%）", c.runsUnlinkedShare, EXAM_TIDY_LINES.runsUnlinkedShare);
  over("exam_labels_no_run_share", "台帳の試験の札で試験の記録が無い割合（%）", c.labelsNoRunShare, EXAM_TIDY_LINES.labelsNoRunShare);
  return out;
}
