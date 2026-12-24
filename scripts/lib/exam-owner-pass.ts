// scripts/lib/exam-owner-pass.ts — 試験の竹内さんの問題での通り具合（本物の外れの表の夜の比べ × 書き手の札・純関数・DB なし・LLM なし）
//
// 2026-12-24 夜 作業員W1（台帳 #1649・竹内さんの決め be7569b1・11/04 の決め 41dadfe6「正解・当たりの数えは竹内さん本人の番だけ」・統括役 12/24 夜）:
//   統括役「竹内さんの問題での通り具合は、別の読む台本（結果＋札 → quality_daily と朝の報告の1行）で出してください。夜の判定にも使うかは、数が出てから統括役が W2 と決めます」
//   ・読む物: 本物の外れの表の夜の比べ（<作業ツリー>/scripts/brain-exam/results/<on の label>.realmiss-compare.json の pairs＝問題ごとの main／全部 on の回と合格・W2 の物・読むだけ）
//     と書き手の札（writer-labels.json・中身の印が今の問題と同じ札だけ＝validLabelOf と同じ線）
//   ・竹内さん本人の札の問題だけで main → 全部 on の合格の問題の数（過半数の回が合格＝night-results.majorityPass と同じ線）・良くなった・悪くなった・確かな悪化
//   ・従業員・分からないの問題は「作り直し待ち（判定に数えない・be7569b1）」として数だけ。札の無い問題（印が違う・読みの誤り・札の表に無い）も数だけ
//   ・比べの判定（良くなった／悪くなった／確かな悪化）は W2 の realmiss-compare の決めをそのまま使う（ここで決め直さない）
// テスト: npx tsx scripts/lib/__tests__/exam-owner-pass.test.ts（合成の値だけ）
import type { ExamWriterLabel } from "./exam-writer-labels";

export type OwnerPassKind = "miss" | "guard" | "added";
export type OwnerPassTally = { n: number; pass: number } | null;
/** 比べの1行のうち使う所（realmiss-compare の PairRow の一部） */
export type OwnerPassPair = { id: string; kind: OwnerPassKind; main: OwnerPassTally; on: OwnerPassTally; move: string; sure: string | null; why?: string };
export type OwnerPassCompare = { main: string; on: string; at: string; pairs: ReadonlyArray<OwnerPassPair> };
export type OwnerPassWriter = "takeuchi" | "employee" | "unknown" | "none";
export const OWNER_PASS_WRITERS: ReadonlyArray<OwnerPassWriter> = ["takeuchi", "employee", "unknown", "none"];
export const OWNER_PASS_WRITER_JA: Readonly<Record<OwnerPassWriter, string>> = { takeuchi: "竹内さん", employee: "従業員", unknown: "分からない", none: "札なし" };

export type OwnerPassSum = {
  /** 表の問題の数（この書き手の札） */ n: number;
  /** 両方の組で数えた回がある問題（比べの分母） */ ran: number;
  /** ran のうち過半数の回が合格の問題 */ mainPass: number; onPass: number;
  mainReps: number; mainPassReps: number; onReps: number; onPassReps: number;
  better: string[]; worse: string[]; sureWorse: string[]; sureBetter: string[];
  byKind: Record<OwnerPassKind, { n: number; ran: number; mainPass: number; onPass: number }>;
};
export type OwnerPassReport = { main: string; on: string; at: string; by: Record<OwnerPassWriter, OwnerPassSum>; all: OwnerPassSum };

const emptyKind = () => ({ n: 0, ran: 0, mainPass: 0, onPass: 0 });
function emptySum(): OwnerPassSum {
  return { n: 0, ran: 0, mainPass: 0, onPass: 0, mainReps: 0, mainPassReps: 0, onReps: 0, onPassReps: 0, better: [], worse: [], sureWorse: [], sureBetter: [], byKind: { miss: emptyKind(), guard: emptyKind(), added: emptyKind() } };
}
/** 過半数の回が合格（night-results.majorityPass と同じ線・回が無ければ合格でない） */
export const majorityOk = (t: OwnerPassTally): boolean => !!t && t.n > 0 && t.pass * 2 > t.n;
const ranOf = (p: OwnerPassPair) => !!p.main && p.main.n > 0 && !!p.on && p.on.n > 0;

function addPair(s: OwnerPassSum, p: OwnerPassPair) {
  s.n++;
  const k = s.byKind[p.kind] ?? (s.byKind[p.kind] = emptyKind());
  k.n++;
  if (p.main) { s.mainReps += p.main.n; s.mainPassReps += p.main.pass; }
  if (p.on) { s.onReps += p.on.n; s.onPassReps += p.on.pass; }
  if (ranOf(p)) {
    s.ran++; k.ran++;
    if (majorityOk(p.main)) { s.mainPass++; k.mainPass++; }
    if (majorityOk(p.on)) { s.onPass++; k.onPass++; }
  }
  if (p.move === "良くなった") s.better.push(p.id);
  if (p.move === "悪くなった") s.worse.push(p.id);
  if (p.sure === "確かな悪化") s.sureWorse.push(p.id);
  if (p.sure === "確かな直り") s.sureBetter.push(p.id);
}

/** 書き手ごとに分ける（labelOf は中身の印が今の問題と同じ札だけ返す＝validLabelOf。無ければ null＝札なし） */
export function ownerPassOf(c: OwnerPassCompare, labelOf: (id: string) => Pick<ExamWriterLabel, "writer"> | null): OwnerPassReport {
  const by = Object.fromEntries(OWNER_PASS_WRITERS.map((w) => [w, emptySum()])) as Record<OwnerPassWriter, OwnerPassSum>;
  const all = emptySum();
  for (const p of c.pairs) {
    const l = labelOf(p.id);
    const w: OwnerPassWriter = l ? l.writer : "none";
    addPair(by[w], p); addPair(all, p);
  }
  return { main: c.main, on: c.on, at: c.at, by, all };
}

const pct = (a: number, b: number): number | null => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);
const ids = (xs: string[], k = 5) => (xs.length ? `${xs.slice(0, k).join(",")}${xs.length > k ? ` ほか${xs.length - k}` : ""}` : "");

/** 朝の報告の1行（C 確かめ）。札の作り直し待ちの数（writer-labels.json の rebuild:pending）も添える */
export function ownerPassLine(r: OwnerPassReport, o: { night: string; rebuildPending: number | null; labelsAt: string | null }): string {
  const t = r.by.takeuchi;
  const kind = (k: OwnerPassKind, ja: string) => { const x = t.byKind[k]; return x.ran ? `${ja} ${x.mainPass}/${x.ran}→${x.onPass}/${x.ran}` : ""; };
  const kinds = [kind("miss", "外れ"), kind("guard", "守り"), kind("added", "足した")].filter(Boolean).join("・");
  const head = `- 試験の竹内さんの問題（C 確かめ・本物の外れの表 ${r.on}・${o.night}の晩）: `;
  const main = t.ran
    ? `竹内さん ${t.ran}問で main ${t.mainPass}/${t.ran} → 全部 on ${t.onPass}/${t.ran}（良くなった ${t.better.length}・悪くなった ${t.worse.length}${t.sureWorse.length ? `・確かな悪化 ${ids(t.sureWorse)}` : ""}）${kinds ? `｜${kinds}` : ""}`
    : `竹内さんの札の問題で比べた問題が無い（表の竹内さんの問題 ${t.n}）`;
  const rest = `｜判定に数えない（作り直し待ち・be7569b1）: 従業員 ${r.by.employee.n}・分からない ${r.by.unknown.n}・札なし ${r.by.none.n}`;
  const allLine = `｜全体 ${r.all.ran}問で ${r.all.mainPass}/${r.all.ran} → ${r.all.onPass}/${r.all.ran}`;
  const pend = o.rebuildPending != null ? `｜作り直し待ち（試験の全部の問題）${o.rebuildPending}` : "";
  return `${head}${main}${rest}${allLine}${pend}`;
}

export type OwnerPassQdRow = { day: string; metric: string; scope: string; value: number | null; n: number; detail: Record<string, unknown>; source: string };
export const OWNER_PASS_SOURCE = "scripts/exam-owner-pass.ts（作業員W1・#1649）";
/**
 * quality_daily の行（day＝晩の日）。exam_owner_pass:main／exam_owner_pass:on を scope takeuchi（主）・employee（参考）・all（参考）で。
 *   value＝比べた問題のうち合格の問題の割合（%）・n＝比べた問題の数。分からない・札なしの数は all の detail に
 */
export function ownerPassRows(r: OwnerPassReport, o: { night: string; rebuildPending: number | null; labelsAt: string | null }): OwnerPassQdRow[] {
  const rows: OwnerPassQdRow[] = [];
  const scopes: Array<[string, OwnerPassSum]> = [["takeuchi", r.by.takeuchi], ["employee", r.by.employee], ["all", r.all]];
  for (const [scope, s] of scopes) {
    const common = { tableN: s.n, mainLabel: r.main, onLabel: r.on, compareAt: r.at, byKind: s.byKind, pdca: "C", ...(scope === "all" ? { writers: Object.fromEntries(OWNER_PASS_WRITERS.map((w) => [w, r.by[w].n])), rebuildPending: o.rebuildPending, labelsAt: o.labelsAt } : {}) };
    rows.push({ day: o.night, metric: "exam_owner_pass:main", scope, value: pct(s.mainPass, s.ran), n: s.ran, detail: { ...common, pass: s.mainPass, reps: s.mainReps, passReps: s.mainPassReps }, source: OWNER_PASS_SOURCE });
    rows.push({ day: o.night, metric: "exam_owner_pass:on", scope, value: pct(s.onPass, s.ran), n: s.ran, detail: { ...common, pass: s.onPass, reps: s.onReps, passReps: s.onPassReps, better: s.better, worse: s.worse, sureWorse: s.sureWorse, sureBetter: s.sureBetter }, source: OWNER_PASS_SOURCE });
  }
  return rows;
}

/** 夜の比べのファイルの選び方: 名前が <label>.realmiss-compare.json・半分ずつ（bisect・half）は外す */
export const isNightCompareFile = (f: string): boolean => /\.realmiss-compare\.json$/.test(f) && !/bisect|half/i.test(f);
