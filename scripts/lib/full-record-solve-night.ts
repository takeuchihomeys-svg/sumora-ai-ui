// scripts/lib/full-record-solve-night.ts — 全部の記録の物差しの夜の回（台帳 #1835 ①・#1682 ②）の純関数（LLM 0・DB の読みは文の判定の段の表だけ・本文は外に出さない）
//
// 2026-12-26 作業員W2（#1835 ①「文の一致・一手の一致の物差しを竹内さんの全部の番で毎朝」・KB 2c377b1d・統括役 16:46「あなたの分は今のまま #1835」）:
//   ① の詰まり: 朝の1行（full-record-solve.solveMorningLine）と数え（--summarize）は 12/26 朝にできたが、今のブレインに解かせる夜の回（--run）が無く、
//   「文」の欄は作る所が無かった＝窓の物差し reply_match_28d（n 51・竹内さんの最後の送信 12/20）が 1/15 ごろに 30番を切ると、竹内さんの番の文の一致は毎朝出なくなる。
//   理解の書面（CLAUDE.md 8）:
//   ① 形: 順に行う手が3つ＝ 作る（scripts/full-record-solve-build.ts・今夜の番の表 plan-<晩>.json → 問題の置き場 problems-<晩>.json と番の表 run-<晩>.json・DB を読む・LLM 0）→
//      解く（brain-exam --problems=<置き場> --stage=brain --draft-ids=<竹内さんが返信した番> --no-judge・係の順番待ち・夜だけ・統括役の OK の晩から）→
//      行にする（scripts/full-record-solve.ts --collect・LLM 0・DB は見張りと同じ段の表 rollout_overrides の読みだけ）→ 数える（--summarize --write）→ 朝の1行の「文」と「返信か AIX か・種類・めがけた所」。
//      分かれ道は行にする所だけ（結果の無い問題・解けなかった・同じ晩の行がある）＝訳で数える・黙って捨てない
//   ② 前提: 番の表（run-<晩>.json）は問題の id・番の鍵・正解の写し・お客様の時刻だけ（本文・名前は持たない）。竹内さんの文は問題の置き場（伏せた物・.gitignore の外の exam-cache）にだけある。
//      例外: 結果の無い問題（止めた・落ちた）は行を書かない＝次の晩に選び直される／答案が null・誤り＝「解けなかった」行（一致の n に入れない）／
//      同じ番・同じ晩の行がもうある＝書かない（2回 --collect しても行は増えない）／番の表に無い id の結果＝数えるだけ
//   ③ 入れ物: 行は今の solves.jsonl の1行（番×晩）のまま＝形を変えない。文の判定は見張りと同じ読み（exam-writer-match.matchDraft＝line-watch-judge.judgeTurn・LLM 0）で
//      text は same／same_meaning／partial／different／no_draft の5つだけ。same・same_meaning＝当たり・partial・different・no_draft（竹内さんは返信したのにブレインが AIX で下書きが無い）＝外れ。
//      下書きの生成の失敗（試験の歯止め等）・こちらの通の後・竹内さんの文が無い・比べられない（na）＝null（測れない・0% と書かない）。返信の型 replyKind は下書きの closeKindOf
//   ④ 言い直し: 窓の物差しは本番の見張りとして並べるだけにし、竹内さんの全部の番（作り直せる 1,630番）を毎晩ずらして今のブレインに解かせ、
//      返信か AIX か・種類・めがけた所に加えて「文」も竹内さんの文と比べる（DeepSeek で解いた数は本番の Claude の一致ではない＝朝の1行に道を出す）
import { join } from "node:path";
import type { ExamSpec } from "../brain-exam-add";
import { closeKindOf } from "./guide-measure";
import { matchDraft } from "./exam-writer-match";
import { BRAIN_USD_PER_REP, DRAFT_USD_PER_REP } from "./exam-plan";
import { FULL_RECORD_SOLVE_VERSION, SOLVE_DIR, SOLVE_NIGHT_ENV, solveBrainOf, solveKeyOf, type SolveGold, type SolveGroup, type SolvePick, type SolveRow } from "./full-record-solve";
import type { BrainExamOutput } from "./brain-exam-score";

export const SOLVE_PROBLEM_TYPE = "全部の記録の解き直し";
export const SOLVE_PROBLEM_SOURCE = "竹内さんの全部の記録（full-record/turns.jsonl・scripts/full-record-solve-build.ts・#1682 ②・#1835 ①）";
export const SOLVE_PROBLEM_ADDED_BY = "作業員W2 full-record-solve-build";
/** 昼（JST 9〜22時）に作ってよい問題の数（重い読みをしない＝試しだけ） */
export const SOLVE_BUILD_SAMPLE_MAX = 5;
/** brain-exam の下書きの段の印（ブレインが AIX を選んだので下書きを作らなかった）＝竹内さんは返信したのに AIX＝文は外れ（no_draft） */
export const SOLVE_DRAFT_BRAIN_AIX = "ブレインが AIX";

export const solveLabelOf = (night: string) => `frs-${night}`;
/** 問題の id（fr-YYMMDD-NNN・spec.json の q 番号とぶつからない＝exam-problems-file の注の fr- の頭） */
export const solveProblemIdOf = (night: string, i: number) => `fr-${night.replace(/-/g, "").slice(2)}-${String(i + 1).padStart(3, "0")}`;
export const solveProblemsFileOf = (root: string, night: string) => join(SOLVE_DIR(root), `problems-${night}.json`);
export const solveRunFileOf = (root: string, night: string) => join(SOLVE_DIR(root), `run-${night}.json`);
const NIGHT_RE = /^\d{4}-\d{2}-\d{2}$/;
const ID_RE = /^fr-\d{6}-\d{3}$/;

// ─── 作る ──────────────────────────────────────────────────────────────────────
/** 下書きの段を回す番（竹内さんが返信した番＝文を比べる番。約束 2段 も返信の文） */
export const solveDraftWanted = (g: SolveGold) => g.route === "reply";

/** 問題の形（brain-exam-add の ExamSpec の id なし・spec.json には足さない）。正解は竹内さんの一手の符号（solveGoldOf の accept）・場面と組は札に・why は札だけ（本文なし） */
export function solveSpecOf(p: SolvePick, o: { fullConv: string; custAt: string }): Omit<ExamSpec, "id"> {
  const why = `全部の記録の解き直し（場面 ${p.scene ?? "なし"}・${p.group === "hold" ? "取っておいた組" : "当てる組"}・${p.why === "new" ? "まだ解いていない番" : p.why === "other_ref" ? "ほかの版で解いた番" : "今の版で解いた番"}）: 正解は竹内さんの一手 ${p.gold.accept.join("|")}（#1682・#1835 ①・KB 2c377b1d）`;
  const tags = ["全部の記録", "竹内さんの番", "書き手:竹内さん", ...(p.scene ? [`場面:${p.scene}`] : []), `組:${p.group}`];
  return { conv: o.fullConv, at: o.custAt, type: SOLVE_PROBLEM_TYPE, accept: [...p.gold.accept], mustNot: [], why, tags, stage: "brain", source: SOLVE_PROBLEM_SOURCE, addedBy: SOLVE_PROBLEM_ADDED_BY } as Omit<ExamSpec, "id">;
}
/** 作る前の自己点検（会話・正解・お客様の時刻が送信より前） */
export function solveSpecProblemOf(s: Pick<ExamSpec, "conv" | "at" | "accept">, sendAt: string): string | null {
  if (!s.conv || !s.at || !s.accept?.length) return "会話・時刻・正解のどれかが無い";
  const a = Date.parse(s.at), b = Date.parse(sendAt);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return "時刻が読めない";
  if (a > b) return "お客様の時刻が竹内さんの送信より後";
  return null;
}

export type SolveRunItem = { id: string; key: string; conv: string; at: string; custAt: string; scene: string | null; group: SolveGroup; why: SolvePick["why"]; gold: SolveGold; draft: boolean };
export type SolveRun = { v: string; night: string; ref: string; label: string; problemsFile: string; at: string; picks: number; sample: number | null; items: SolveRunItem[]; skipped: Record<string, number> };
export const solveRunItemOf = (id: string, p: SolvePick, custAt: string): SolveRunItem => ({
  id, key: p.key, conv: p.conv, at: p.at, custAt, scene: p.scene, group: p.group, why: p.why, gold: p.gold, draft: solveDraftWanted(p.gold),
});
/** 番の表（run-<晩>.json）の読み。形の崩れ（晩・id・鍵・正解）は訳を返す＝黙って0問にしない */
export function parseSolveRun(raw: unknown): { run: SolveRun | null; why: string | null } {
  const r = raw as SolveRun | null;
  if (!r || typeof r !== "object") return { run: null, why: "番の表が読めない" };
  if (!NIGHT_RE.test(String(r.night)) || typeof r.label !== "string" || typeof r.ref !== "string" || !Array.isArray(r.items)) return { run: null, why: "番の表の頭（晩・印・版・番）が崩れている" };
  const ids = new Set<string>();
  for (const it of r.items) {
    if (!it || !ID_RE.test(String(it.id)) || typeof it.key !== "string" || it.key !== solveKeyOf({ conv: it.conv, at: it.at }) || !it.gold || !Array.isArray(it.gold.accept)) return { run: null, why: `番の表の行が崩れている（${String(it?.id ?? "?")}）` };
    if (ids.has(it.id)) return { run: null, why: `番の表の id が重なっている（${it.id}）` };
    ids.add(it.id);
  }
  return { run: r, why: null };
}

/** 解く回の brain-exam の引数（係の --cmd に入れる・置き場の道に空白があるので引用符で包む＝係の splitCmdArgs が1つの引数にする） */
export function solveExamArgsOf(run: Pick<SolveRun, "label" | "problemsFile" | "items">): string[] {
  const draftIds = run.items.filter((x) => x.draft).map((x) => x.id);
  return [
    "scripts/brain-exam.ts", `--label=${run.label}`, `--problems="${run.problemsFile}"`, "--stage=brain",
    ...(draftIds.length ? [`--draft-ids=${draftIds.join(",")}`] : []), "--no-judge", "--repeat=1", "--conv=auto",
  ];
}
/** 下書きの段の上乗せ（1回）＝係の見込みと同じ（exam-plan の DRAFT_USD_PER_REP − BRAIN_USD_PER_REP・下書きの1回の分） */
export const SOLVE_DRAFT_ADDON_USD = Math.max(0, Math.round((DRAFT_USD_PER_REP - BRAIN_USD_PER_REP) * 10_000) / 10_000);
/** 費用の見込み: ブレインの段は1番の実額（中央・p90）×番、下書きの段は上乗せ×返信の番（高めは上乗せの2倍）。係の上限の目安＝高めの 1.25倍を 0.1 刻みで上へ（最低 $0.5） */
export function solveRunCostOf(items: ReadonlyArray<Pick<SolveRunItem, "draft">>, brain: { perTurn: number | null; p90: number | null }): { usd: number | null; hi: number | null; capUsd: number | null } {
  if (brain.perTurn == null || !items.length) return { usd: null, hi: null, capUsd: null };
  const n = items.length, d = items.filter((x) => x.draft).length;
  const usd = Math.round((n * brain.perTurn + d * SOLVE_DRAFT_ADDON_USD) * 100) / 100;
  const hi = Math.round((n * (brain.p90 ?? brain.perTurn) + d * SOLVE_DRAFT_ADDON_USD * 2) * 100) / 100;
  return { usd, hi, capUsd: Math.max(0.5, Math.ceil(hi * 1.25 * 10) / 10) };
}
/** 係の順番待ちに積む1行（統括役の OK の晩に流す・夜だけ・DeepSeek だけ・上限つき）。積むのは人（この台本は積まない） */
export function solveQueueCmdOf(run: Pick<SolveRun, "label" | "problemsFile" | "items">, o: { cwd: string; capUsd: number; owner?: string }): string {
  const inner = solveExamArgsOf(run).join(" ").replace(/"/g, '\\"');
  const env = Object.entries(SOLVE_NIGHT_ENV).map(([k, v]) => `${k}=${v}`).join(",");
  return `npx tsx --env-file=.env.local scripts/exam-conductor.ts --add --night --runner=cmd --label=${run.label} --owner=${o.owner ?? "作業員W2"} --cwd="${o.cwd}" --cap-usd=${o.capUsd} --env=${env} --cmd="${inner}"`;
}

// ─── 行にする ───────────────────────────────────────────────────────────────────
export type SolveText = "same" | "same_meaning" | "partial" | "different" | "no_draft";
export type SolveDraftIn = { text?: string | null; skipped?: string | null } | null | undefined;
/** 竹内さんの文（問題の staffText・通の区切りは「\n―\n」・AIX の通【AIX】は入れない＝手打ちの文だけ） */
export function solveStaffTextsOf(staffText: string | null | undefined): string[] {
  return String(staffText ?? "").split(/\n―\n/).map((s) => s.trim()).filter((s) => s && !s.startsWith("【AIX】"));
}
/** 文の判定（竹内さんが返信した番だけ・見張りと同じ読み）。null＝測れない（n に入れない） */
export function solveTextOf(gold: SolveGold, draft: SolveDraftIn, staffTexts: ReadonlyArray<string>, o: { skippedNote?: string | null } = {}): SolveText | null {
  if (gold.route !== "reply" || o.skippedNote || !draft) return null;
  const tx = String(draft.text ?? "").trim();
  if (!tx) return String(draft.skipped ?? "").trim() === SOLVE_DRAFT_BRAIN_AIX ? "no_draft" : null;
  if (!staffTexts.length) return null;
  const v = matchDraft(tx, staffTexts).verdict;
  return v === "same" || v === "same_meaning" || v === "partial" || v === "different" ? v : null;
}

/** brain-exam の結果の行のうち読む所（答案・下書き・誤り・道） */
export type SolveResultIn = { id: string; rep?: number | null; model?: string | null; brain?: Record<string, unknown> | null; error?: string | null; draft?: (NonNullable<SolveDraftIn> & { code?: string | null }) | null; draftSkippedNote?: string | null };
export const SOLVE_COLLECT_SKIP = {
  noResult: "結果が無い（次の晩に選び直す）",
  sameNight: "同じ晩の行がもうある",
  notInRun: "番の表に無い id の結果",
} as const;
/**
 * 結果 → 行（純関数）。番の表の問題ごとに最初の回（rep の小さい物）だけを読む。答案が null か誤りの問題は「解けなかった」行（brain null・err）。
 *   文は竹内さんが返信した番だけ（solveTextOf）・返信の型は下書きの closeKindOf・費用は問題ごとの実額（cost.json の byTag）。本文は行に入れない（札と数だけ）
 */
export function solveRowsOf(run: SolveRun, results: ReadonlyArray<SolveResultIn>, o: { staffTextOf: (id: string) => string | null; usdOf: (id: string) => number | null; existing?: ReadonlyArray<Pick<SolveRow, "key" | "night">>; nowIso: string }): { rows: SolveRow[]; skip: Record<string, number>; text: Record<string, number> } {
  const skip: Record<string, number> = {}, text: Record<string, number> = {};
  const bump = (m: Record<string, number>, k: string) => { m[k] = (m[k] ?? 0) + 1; };
  const have = new Set((o.existing ?? []).filter((r) => r.night === run.night).map((r) => r.key));
  const firstOf = new Map<string, SolveResultIn>();
  const inRun = new Set(run.items.map((x) => x.id));
  for (const r of [...results].sort((a, b) => (Number(a.rep) || 1) - (Number(b.rep) || 1))) {
    if (!inRun.has(r.id)) { bump(skip, SOLVE_COLLECT_SKIP.notInRun); continue; }
    if (!firstOf.has(r.id)) firstOf.set(r.id, r);
  }
  const rows: SolveRow[] = [];
  for (const it of run.items) {
    const r = firstOf.get(it.id);
    if (!r) { bump(skip, SOLVE_COLLECT_SKIP.noResult); continue; }
    if (have.has(it.key)) { bump(skip, SOLVE_COLLECT_SKIP.sameNight); continue; }
    const brain = r.error ? null : solveBrainOf((r.brain ?? null) as unknown as BrainExamOutput | null);
    const draftText = String(r.draft?.text ?? "").trim();
    const tx = brain ? solveTextOf(it.gold, r.draft ?? null, solveStaffTextsOf(o.staffTextOf(it.id)), { skippedNote: r.draftSkippedNote ?? null }) : null;
    if (it.gold.route === "reply") bump(text, tx ?? "測れない");
    rows.push({
      v: FULL_RECORD_SOLVE_VERSION, key: it.key, conv: it.conv, night: run.night, at: o.nowIso, ref: run.ref, scene: it.scene, gold: it.gold, brain,
      replyKind: brain && draftText ? closeKindOf(draftText) : null, text: tx, err: r.error ? String(r.error).slice(0, 120) : brain ? null : "答案が無い",
      usd: o.usdOf(it.id), model: r.model ?? null,
    });
    have.add(it.key);
  }
  return { rows, skip, text };
}
