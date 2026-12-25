// app/lib/exam-tidy.ts — 試験の整理整頓の物差し（純関数だけ・DB とファイルは scripts/audit-db-tidy.ts が読む）
//
// 2026-12-26 統括役（柱9 #1785 の子 #1787・竹内さん 12/26 1時「ぐちゃぐちゃやったら意味ないというか質悪いし、
//   把握できていないようになるから、そこもちゃんと土台として強化お願いね」・KB 80941503）。
//   試験が散らかると、古い決めの正解で採点し（質が落ちる）、結果が台帳から辿れず（把握できない）、同じ試験を何度も作る。
//
// 正本1つ（柱9）: 正解の鮮度（退役した決めを持つ問題＝見直し待ち）は W2 の退役の見張り（scripts/exam-problem-decisions.ts --retired-watch・#1623・
//   持ち方4つ＝問題の文の id・試す決めの欄・結んだつなぎ・決めが名指し）が正本。ここでは数え直さず、その結果のファイル（counts.holding）を読むだけ。
//   12/26 3時の1回目はここで別に数えて（文の id だけ）6問と出し、見張りの 7問（決めが名指しの q554 を含む）とずれた＝二重の作りをやめた。
//   ここで新しく数えるのは、見張りに無い2つ: 同じ番の重なり・試験の結果と台帳のつながり。
//
// 物差しの名前（quality_daily の metric・scope all）:
//   tidy:exam_problems             問題の数（従業員の番を除く）
//   tidy:exam_gold_linked_share    試す決めの欄（decisions）を持つ問題の割合（%・線なし＝広げていく数・spec だけで数える）
//   tidy:exam_gold_retired         退役した決めを持つ問題＝見直し待ち（退役の見張りの counts.holding・見張りが2日より古ければ書かない＋赤）
//   tidy:exam_same_turn_type       同じ会話・同じ時刻・同じ型・同じ入力（INPUT_VARIANT_KEYS）の問題の組（型か入力が違う物は同じ番の別の面・別の場面を見るためにわざと分けた物＝数えない）
//   tidy:exam_runs_unlinked_share  14日の試験（型の点検を除く）のうち、台帳の全部の行の試験の札から辿れない割合（%）
//   tidy:exam_labels_no_run_share  14日に動いた台帳の行の試験の札（型の点検を除く）のうち、全部の試験の記録（exam_runs）に無い割合（%）
//   12/26 3時の数: 問題 641・欄を持つ 18.1%・見直し待ち 7・同じ番で同じ型 1（q591+q595＝入力が違う読み違い・下の INPUT_VARIANT_KEYS で 0）・辿れない 99.3%（149本中 148）・記録の無い札 74.1%（58本中 43）
import type { TidyRed } from "./db-tidy";

/**
 * 同じ番でもブレインへの入力を変える欄（brain-exam-add・brain-exam が読む）。これが違う問題は「同じ番の別の場面」で重なりではない。
 *   12/26 統括役: q591 と q595 は同じ会話・同じ時刻・同じ型だが、q595 は条件の行を pcAssume で置いた写し（TIERS_READY_INITIAL_COST_NO_RENT を試す）＝重なりと数えたのは読み違い。
 *   brain-exam-add の足す門（同じ会話・60秒以内・pcAssume の有無が同じ＝もうある）とも合わせた
 */
export const INPUT_VARIANT_KEYS = ["pcAssume", "afterOurs", "noDateShift", "textFrom", "firstPick", "property"] as const;

export type ExamProblemLite = {
  id: string;
  type?: string | null;
  conv?: string | null;
  at?: string | null;
  writer?: string | null;
  decisions?: ReadonlyArray<{ kb?: string | null } | null> | null;
} & Partial<Record<(typeof INPUT_VARIANT_KEYS)[number], unknown>>;

/** 試す決めの欄（decisions）に頭8字の決めを1つ以上持つ問題の数（従業員の番を除く） */
export function goldLinkedOf(ps: readonly ExamProblemLite[]): { problems: number; linked: number } {
  const live = ps.filter((p) => p.writer !== "employee");
  const linked = live.filter((p) => (p.decisions ?? []).some((d) => /^[0-9a-f]{8}/i.test(String(d?.kb ?? "").trim()))).length;
  return { problems: live.length, linked };
}

export type RetiredWatch = { pending: number | null; ageDays: number | null; reviewed: number | null; examples: Array<{ kb: string; by: string | null; problems: string[] }> };

/**
 * 退役の見張り（#1623）の結果のファイル（{ at, counts: { holding, reviewed }, reviews: [{ kb, by, problems: [{ id }] }] }）を読む。
 * ファイルが無い・形が違う時は ageDays も null。maxAgeDays より古ければ pending は null（古い 0 を信じない）。
 */
export function retiredWatchOf(json: unknown, nowMs: number, maxAgeDays = 2): RetiredWatch {
  const j = (json ?? {}) as { at?: unknown; counts?: { holding?: unknown; reviewed?: unknown }; reviews?: unknown };
  const atMs = Date.parse(String(j.at ?? ""));
  if (!Number.isFinite(atMs) || typeof j.counts?.holding !== "number") return { pending: null, ageDays: null, reviewed: null, examples: [] };
  const ageDays = Math.max(0, Math.floor((nowMs - atMs) / 86_400_000));
  const examples = (Array.isArray(j.reviews) ? j.reviews : []).slice(0, 10).map((r) => {
    const x = (r ?? {}) as { kb?: unknown; by?: unknown; problems?: unknown };
    return { kb: String(x.kb ?? ""), by: x.by == null ? null : String(x.by), problems: (Array.isArray(x.problems) ? x.problems : []).map((p) => String((p as { id?: unknown })?.id ?? "")).filter(Boolean) };
  });
  return {
    pending: ageDays > maxAgeDays ? null : j.counts.holding,
    ageDays,
    reviewed: typeof j.counts.reviewed === "number" ? j.counts.reviewed : null,
    examples,
  };
}

/** 同じ会話・同じ時刻・同じ型・同じ入力（INPUT_VARIANT_KEYS）の問題の組（2問以上）。会話か時刻が無い問題・従業員の番は数えない */
export function sameTurnTypeGroups(ps: readonly ExamProblemLite[]): string[][] {
  const g = new Map<string, string[]>();
  for (const p of ps) {
    if (!p.conv || !p.at || p.writer === "employee") continue;
    const input = JSON.stringify(INPUT_VARIANT_KEYS.map((k) => p[k] ?? null));
    const k = `${p.conv}|${p.at}|${p.type ?? ""}|${input}`;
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
  retiredPending: number | null;      // 見張りが古い・無い時は null
  retiredWatchAgeDays: number | null; // 見張りの結果の古さ（日）・ファイルが無ければ null
  sameTurnType: number;
  runsUnlinkedShare: number | null;   // 分母 0 は null（数えていない＝赤にしない）
  labelsNoRunShare: number | null;
};

/** 線（越えたら赤）。見張りの古さは2日まで（毎晩回る物が2日回っていなければ、その 0 を信じない・KB 9e0ef8e5） */
export const EXAM_TIDY_LINES = { retiredPending: 0, retiredWatchAgeDays: 2, sameTurnType: 0, runsUnlinkedShare: 50, labelsNoRunShare: 30 } as const;

/** 割合（%・小数1桁）。分母が 0 なら null */
export const sharePct = (a: number, b: number): number | null => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);

export function examTidyCountsOf(gold: { problems: number; linked: number }, watch: RetiredWatch, groups: readonly string[][], link: LinkCounts): ExamTidyCounts {
  return {
    problems: gold.problems,
    goldLinkedShare: sharePct(gold.linked, gold.problems),
    retiredPending: watch.pending,
    retiredWatchAgeDays: watch.ageDays,
    sameTurnType: groups.length,
    runsUnlinkedShare: sharePct(link.runs - link.runsLinked, link.runs),
    labelsNoRunShare: sharePct(link.labels - link.labelsWithRun, link.labels),
  };
}

/** 線を越えた物（赤）。数えられていない物（null）は赤にしない。ただし見張りの結果が無い・古いのは赤（動いていない見張りの 0 を信じない） */
export function examTidyReds(c: ExamTidyCounts): TidyRed[] {
  const out: TidyRed[] = [];
  const over = (key: string, label: string, value: number | null, line: number) => {
    if (value === null || !Number.isFinite(value)) return;
    if (value > line) out.push({ key, label, value, line });
  };
  if (c.retiredWatchAgeDays === null) out.push({ key: "exam_retired_watch_missing", label: "試験の正解の見直しの見張り（#1623）の結果が無い", value: 1, line: 0 });
  else over("exam_retired_watch_age", "試験の正解の見直しの見張り（#1623）が回っていない日数", c.retiredWatchAgeDays, EXAM_TIDY_LINES.retiredWatchAgeDays);
  over("exam_gold_retired", "試験の正解の見直し待ち（退役した決めを持つ問題）", c.retiredPending, EXAM_TIDY_LINES.retiredPending);
  over("exam_same_turn_type", "試験の同じ番・同じ型の問題の組", c.sameTurnType, EXAM_TIDY_LINES.sameTurnType);
  over("exam_runs_unlinked_share", "14日の試験で台帳の行から辿れない割合（%）", c.runsUnlinkedShare, EXAM_TIDY_LINES.runsUnlinkedShare);
  over("exam_labels_no_run_share", "台帳の試験の札で試験の記録が無い割合（%）", c.labelsNoRunShare, EXAM_TIDY_LINES.labelsNoRunShare);
  return out;
}
