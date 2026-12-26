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
import { FULL_RECORD_SOLVE_VERSION, SOLVE_DIR, SOLVE_PART_RE, rowProviderOf, solveBrainOf, solveKeyOf, solveNightEnvOf, solvePartOf, type SolveGold, type SolveGroup, type SolvePick, type SolveProvider, type SolveRow } from "./full-record-solve";
import type { BrainExamOutput } from "./brain-exam-score";

export const SOLVE_PROBLEM_TYPE = "全部の記録の解き直し";
export const SOLVE_PROBLEM_SOURCE = "竹内さんの全部の記録（full-record/turns.jsonl・scripts/full-record-solve-build.ts・#1682 ②・#1835 ①）";
export const SOLVE_PROBLEM_ADDED_BY = "作業員W2 full-record-solve-build";
/** 昼（JST 9〜22時）に作ってよい問題の数（重い読みをしない＝試しだけ） */
export const SOLVE_BUILD_SAMPLE_MAX = 5;
/** brain-exam の下書きの段の印（ブレインが AIX を選んだので下書きを作らなかった）＝竹内さんは返信したのに AIX＝文は外れ（no_draft） */
export const SOLVE_DRAFT_BRAIN_AIX = "ブレインが AIX";

/**
 * 回の印（係の label・brain-exam の結果の名）。送り先ごとに分ける（統括役 12/26 21:5x の B）: DeepSeek＝frs-<晩>（今まで通り）・OpenAI＝frs-oa-<晩>。
 *   part（比べの回 pair 等）は印の後ろに付ける＝brain-exam の「同じ印の続きは前の送り先を継ぐ」に別の回が掛からない
 */
export const solveLabelOf = (night: string, provider: SolveProvider = "deepseek", part?: string | null) => `${provider === "openai" ? "frs-oa" : "frs"}-${night}${part ? `-${part}` : ""}`;
/** 回の分け（比べの回 pair・本の回の続きなど・英小文字と数字 1〜12字）。空＝その晩の本の回。正本は ./full-record-solve（--plan の読み込みを増やさないため・2026-12-26 作業員W2 が移した） */
export { SOLVE_PART_RE, solvePartOf }; // 上の import の名をそのまま出す（re-export だけでは下の parseSolveRun が読めない）
const partTail = (part?: string | null) => (part ? `-${part}` : "");
/** 問題の id（fr-YYMMDD-NNN・spec.json の q 番号とぶつからない＝exam-problems-file の注の fr- の頭） */
export const solveProblemIdOf = (night: string, i: number) => `fr-${night.replace(/-/g, "").slice(2)}-${String(i + 1).padStart(3, "0")}`;
export const solveProblemsFileOf = (root: string, night: string, provider: SolveProvider = "deepseek", part?: string | null) => join(SOLVE_DIR(root, provider), `problems-${night}${partTail(part)}.json`);
export const solveRunFileOf = (root: string, night: string, provider: SolveProvider = "deepseek", part?: string | null) => join(SOLVE_DIR(root, provider), `run-${night}${partTail(part)}.json`);
/** 置き場の番の表の名 → 晩と part（run-<晩>.json・run-<晩>-<part>.json・ほかは null） */
export function solveRunNameOf(file: string): { night: string; part: string | null } | null {
  const m = /^run-(\d{4}-\d{2}-\d{2})(?:-([a-z0-9]{1,12}))?\.json$/.exec(file);
  return m ? { night: m[1], part: m[2] ?? null } : null;
}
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
export type SolveRun = {
  v: string; night: string; ref: string; label: string; problemsFile: string; at: string; picks: number; sample: number | null; items: SolveRunItem[]; skipped: Record<string, number>;
  /** 解く送り先（無い＝今までの番の表＝DeepSeek）と回の分け（比べの回 pair・無い＝本の回）・比べの元（copy-from の送り先と番の表の印） */
  provider?: SolveProvider; part?: string | null; copiedFrom?: { provider: SolveProvider; label: string } | null;
};
export const solveRunItemOf = (id: string, p: SolvePick, custAt: string): SolveRunItem => ({
  id, key: p.key, conv: p.conv, at: p.at, custAt, scene: p.scene, group: p.group, why: p.why, gold: p.gold, draft: solveDraftWanted(p.gold),
});
/** 番の表（run-<晩>.json）の読み。形の崩れ（晩・id・鍵・正解）は訳を返す＝黙って0問にしない */
export function parseSolveRun(raw: unknown): { run: SolveRun | null; why: string | null } {
  const r = raw as SolveRun | null;
  if (!r || typeof r !== "object") return { run: null, why: "番の表が読めない" };
  if (!NIGHT_RE.test(String(r.night)) || typeof r.label !== "string" || typeof r.ref !== "string" || !Array.isArray(r.items)) return { run: null, why: "番の表の頭（晩・印・版・番）が崩れている" };
  if (r.provider != null && r.provider !== "deepseek" && r.provider !== "openai") return { run: null, why: `番の表の送り先が読めない（${String(r.provider)}）` };
  if (r.part != null && !SOLVE_PART_RE.test(String(r.part))) return { run: null, why: `番の表の回の分けが読めない（${String(r.part)}）` };
  // 印は送り先と回の分けから決まる物と同じ（違う＝別の送り先の結果を読む・同じ印の続きで送り先が継がれる）
  if (r.label !== solveLabelOf(r.night, rowProviderOf(r), r.part ?? null)) return { run: null, why: `番の表の印が送り先と合わない（${r.label}・送り先 ${rowProviderOf(r)}）` };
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
/** 係の順番待ちに積む1行（統括役の OK の晩に流す・夜だけ・送り先の env（既定 DeepSeek だけ・OpenAI は番の表の送り先が openai の時だけ）・上限つき）。積むのは人（この台本は積まない） */
export function solveQueueCmdOf(run: Pick<SolveRun, "label" | "problemsFile" | "items" | "provider">, o: { cwd: string; capUsd: number; owner?: string }): string {
  const inner = solveExamArgsOf(run).join(" ").replace(/"/g, '\\"');
  const env = Object.entries(solveNightEnvOf(rowProviderOf(run))).map(([k, v]) => `${k}=${v}`).join(",");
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
export type SolveResultIn = {
  id: string; rep?: number | null; model?: string | null; brain?: Record<string, unknown> | null; error?: string | null; draft?: (NonNullable<SolveDraftIn> & { code?: string | null }) | null; draftSkippedNote?: string | null;
  /** brain-exam の答案の送り先の版（examProfileVersions・OpenAI の係だけ版が入る・DeepSeek は null）。無い＝古い答案＝番の表の送り先を信じる */
  profiles?: { brain?: string | null; writer?: string | null } | null;
};
export const SOLVE_COLLECT_SKIP = {
  noResult: "結果が無い（次の晩に選び直す）",
  sameNight: "同じ晩の行がもうある",
  notInRun: "番の表に無い id の結果",
  otherProvider: "答案の送り先が番の表と違う（混ぜない）",
} as const;
/** 答案の送り先が番の表の送り先と合うか（OpenAI の回＝ブレインも書き手も版がある・DeepSeek の回＝どちらも版が無い・版の欄が無い古い答案は合うとみる） */
export function resultProviderOk(provider: SolveProvider, r: Pick<SolveResultIn, "profiles">): boolean {
  const p = r.profiles;
  if (!p || typeof p !== "object") return true;
  return provider === "openai" ? !!p.brain && !!p.writer : !p.brain && !p.writer;
}
/**
 * 2026-12-27 作業員W2（#1698・#1835・統括役 12/27 08:1x「--collect の前に、欠けた問題を数から外すか印を付けてください」）: brain-exam の <label>.matmiss.json の読み（純関数）。
 *   12/26 の晩の OpenAI の回は古い版の係（下ごしらえなし）で流れ、本の回 34/34・r1 38/38・r2 37/37 の全部の問題で近い竹内さんの番・番の形の読みが欠けた（比べの回 pair は DeepSeek で先に流れた番＝欠け 0）。
 *   has＝記録がある（写しを使った回・欠け 0 でも書く）・of(id)＝その問題の欠けた回（記録に無い問題は 0・「?」は問題が分からない欠けで数えない）。形の違う物・無い＝has false（記録なし＝印を付けない）
 */
export function solveMatMissOf(file: unknown): { has: boolean; of: (id: string) => number; skip: number; problems: number } {
  const none = { has: false, of: () => 0, skip: 0, problems: 0 };
  if (!file || typeof file !== "object" || Array.isArray(file)) return none;
  const f = file as { skip?: unknown; byProblem?: unknown };
  const by: Record<string, number> = {};
  if (f.byProblem && typeof f.byProblem === "object" && !Array.isArray(f.byProblem)) {
    for (const [k, v] of Object.entries(f.byProblem as Record<string, unknown>)) { const n = Number(v); if (k && k !== "?" && Number.isFinite(n) && n > 0) by[k] = n; }
  }
  const skip = Number(f.skip);
  return { has: true, of: (id: string) => by[id] ?? 0, skip: Number.isFinite(skip) && skip > 0 ? skip : 0, problems: Object.keys(by).length };
}
/**
 * もう書いた行に材料の欠けの印を付け直す（純関数・solves.jsonl の文）。番の表と同じ晩・同じ送り先で、番の表の番の行だけ matMiss を of(問題 id) に揃える。
 *   ほかの行と読めない行は文のまま残す（並びも同じ）・2回流しても変わらない（changed 0）
 */
export function remarkSolveLines(text: string, run: Pick<SolveRun, "night" | "items" | "provider">, of: (id: string) => number): { text: string; changed: number; seen: number } {
  const provider = rowProviderOf(run);
  const idOfKey = new Map(run.items.map((x) => [x.key, x.id] as const));
  let changed = 0, seen = 0;
  const lines = String(text ?? "").split(/\r?\n/);
  const out = lines.map((line) => {
    if (!line.trim()) return line;
    let r: unknown;
    try { r = JSON.parse(line); } catch { return line; }
    if (!r || typeof r !== "object" || Array.isArray(r)) return line;
    const row = r as { night?: unknown; key?: unknown; provider?: string | null; matMiss?: unknown };
    if (row.night !== run.night || rowProviderOf(row) !== provider || typeof row.key !== "string") return line;
    const id = idOfKey.get(row.key);
    if (!id) return line;
    seen++;
    const want = of(id);
    if (row.matMiss === want) return line;
    changed++;
    return JSON.stringify({ ...row, matMiss: want });
  });
  return { text: out.join("\n"), changed, seen };
}
/**
 * 結果 → 行（純関数）。番の表の問題ごとに最初の回（rep の小さい物）だけを読む。答案が null か誤りの問題は「解けなかった」行（brain null・err）。
 *   文は竹内さんが返信した番だけ（solveTextOf）・返信の型は下書きの closeKindOf・費用は問題ごとの実額（cost.json の byTag）。本文は行に入れない（札と数だけ）。
 *   matMissOf（12/27 #1698）: 材料の欠けの記録がある回だけ渡す＝行に matMiss（欠けた回・0＝欠けなし）。渡さない＝記録なし＝行に欄を持たない（今までの形）
 */
export function solveRowsOf(run: SolveRun, results: ReadonlyArray<SolveResultIn>, o: { staffTextOf: (id: string) => string | null; usdOf: (id: string) => number | null; existing?: ReadonlyArray<Pick<SolveRow, "key" | "night" | "provider">>; nowIso: string; matMissOf?: ((id: string) => number) | null }): { rows: SolveRow[]; skip: Record<string, number>; text: Record<string, number> } {
  const skip: Record<string, number> = {}, text: Record<string, number> = {};
  const bump = (m: Record<string, number>, k: string) => { m[k] = (m[k] ?? 0) + 1; };
  const provider = rowProviderOf(run);
  // 同じ晩の行は同じ送り先の行だけ見る（置き場が別＝ほかの送り先の行は来ない・来ても同じ番を書かない訳にしない）
  const have = new Set((o.existing ?? []).filter((r) => r.night === run.night && rowProviderOf(r) === provider).map((r) => r.key));
  const firstOf = new Map<string, SolveResultIn>();
  const inRun = new Set(run.items.map((x) => x.id));
  for (const r of [...results].sort((a, b) => (Number(a.rep) || 1) - (Number(b.rep) || 1))) {
    if (!inRun.has(r.id)) { bump(skip, SOLVE_COLLECT_SKIP.notInRun); continue; }
    if (!resultProviderOk(provider, r)) { bump(skip, SOLVE_COLLECT_SKIP.otherProvider); continue; }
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
      // 道の札: brain-exam の model は OpenAI の回も deepseek-all のまま＝OpenAI の回はブレインの版を札に（朝の「道」を読み違えない）
      usd: o.usdOf(it.id), model: provider === "openai" ? `openai:${String(r.profiles?.brain ?? "?")}` : r.model ?? null, provider,
      ...(o.matMissOf ? { matMiss: o.matMissOf(it.id) } : {}),
    });
    have.add(it.key);
  }
  return { rows, skip, text };
}
