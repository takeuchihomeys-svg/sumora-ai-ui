// scripts/lib/thought-exam.ts — 第2の竹内の考えを試験の時だけ1本ずつ渡す計画・採点の控え・予想の行（純関数・DB も LLM も使わない）
//
// 2026-12-27 作業員W2（台帳 #1624・受けた範囲は台帳の 12/26 19:04 W1 の行・統括役 12/26 21:55「作る前に理解の書面4点・書くのは --write だけ・人の verdict は上書きしない」）
//
// 理解の書面（CLAUDE.md 8）:
//   ① 形: 順に行う手が3つ（渡す計画を作る → 試験の回の結果で採点する → 回×問の一手を予想の表に1行ずつ）。手の中の分かれ道は2つ:
//      採点＝その考えを結んだ問題か（当たり／外れ）・結んでいない問題か（当てすぎ／害なし／off が無い）、予想の行＝on の回か off の回か（渡した考えを付けるか）。
//      合流: 採点の数は takeuchi_thoughts の3つの列（hit_n・miss_n・outside_n）と last_scored_at、予想の行は takeuchi_predictions（どちらも回の名で結ぶ）
//   ② 前提: 前＝考え⇔問題の結び（takeuchi_thought_problems の in_exam＝正本）・考えの表（退役していない物）・渡さない回（off の回＝同じ問題の写し・同じ送り先・同じ回数を別に1本）。
//      2026-12-27 01時台 W2（統括役に誤りを知らせた）: 係の前（main）は off にならない。係は brain-exam に必ず --baseline=main を付け（exam-conductor）、前の子の env は
//      defaultEnvOf（exam-env-fp）で作るが、BRAIN_EXAM_ の名は指紋の外（FP_EXCLUDE_RE）＝前にも同じ考えが渡る・EXAM_BRAIN_PROVIDER は消える＝前は既定の送り先で解く。
//      だから積む口は runner=cmd の on（回ごと）と off（全部の回の問題の和で1本）で、どちらも --baseline を付けない（offProblemsOf）
//      後＝確か（5回以上・7割・当てすぎ0）の短い一覧（本番と試験に毎回渡す道は #1882 ③ の別の行）・朝の点検 st2_thoughts_scored／st2_misses_back。
//      例外＝結んだ問題が足りない考え（5回に届かない印）・結んでいない問題の無い考え（当てすぎを見られない印）・失敗の回（数えない）・知らない考え（外す）・
//      番の無い問題と竹内さん本人でない問題（予想の行を作らない）・人の当たり外れ（上書きしない）・同じ回の2度書き（台本が止める・--replace の時だけ）
//   ③ 入れ物: 渡す口＝brain-exam の BRAIN_EXAM_INJECT_FILE（今ある・問題 id ごとの文を最後の user に足す・brain-core は変えない・本番に届かない）＋回ごとの控え（manifest:
//      問題→渡した考え・計画の時の結び）。採点は W1 の scoreThoughts（名前は変えない）。数の控えは exam-cache の scores.json（回の名ごとに置き換え＝2度数えない）→
//      表の列は控えの合計で書く。予想の行は St2Prediction の target_kind を send まで広げる（DB の CHECK は send を既に持つ＝DDL なし）
//   ④ 言い直し: 「試験の時だけ、問題に考えを1本ずつ渡して解かせ、渡さない回と比べて、考えごとに当たり・外れ・当てすぎを数える。5回以上で7割当たり・当てすぎ0の
//      考えを確かな物として短い一覧に出す。回×問ごとのブレインの一手を竹内さんの一手と比べて予想の表に書く（書くのは --write の時だけ・人の採点は残す）」
//   当てすぎ（統括役 12/27 01時台の③「当てすぎを見る問題は、その考えを当てた時に正解を崩したかだけを数えます。崩した＝害あり、変わらない・同じ数＝害なしです。
//      当たりの数には混ぜず、害の数として別に出してください」）: harmCheckOf＝off と on の合った数を割合で比べる（回を組にしない）。
//      採点（scorePairOf）は W1 の scoreThoughts の当たり・外れ（回ごと）をそのまま使い、結んでいない問題の 当てすぎ・害なし・off なし だけを問題ごとに数え直す
//      （回を組にすると数が同じでも害が出る: off ○×○・on ×○○）。予想の行（examPredictionRows）は崩した時だけ はみ出し（rule:exam_harm）・崩していない時は当たり外れを付けない
//   脚を2つの作業ツリーで流す（統括役 12/27 12時台「off の脚と on の脚は、同じ sha の写しで流してください」「EXAM_DB_SNAPSHOT_DAY は、両方の脚とも 2026-12-27 に揃えて」
//      「両方の脚で、流した時の HEAD を記録に残してください（W1 が epf で見つけた「脚の間に版が進んだ」を防ぐためです）」）:
//      積む口は脚ごとに cwd を持つ（thoughtExamAddLine）・写しの日は両方の脚に同じ物を入れる。流した時の HEAD は brain-exam が今も流し始めに results/<label>.meta.json へ書く
//      （head・startedAt・inject。git が読めない時は空のまま試験は続く）＝brain-exam は変えない。採点と予想の行は両方の脚の記録を照らし（legsCheckOf: 版・写しの日・
//      off に考えが渡っていない・on の渡す文が控えの回の物）、合わない・記録が無い時は --write だけを止める（統括役 同 12時台「止めるのは、採点と予想の行の --write の側だけ」）
//
// 台本: scripts/thought-exam.ts（--plan／--score／--predict）
// 試験: scripts/lib/__tests__/thought-exam.test.ts
import { scoreThoughts, thoughtScoreColumns, thoughtSure, THOUGHT_SURE_MIN_N, type ExamRunRow, type ThoughtScore } from "./thought-score";
import { CONTEXT_MAX, cutText, maskOwnerText, type St2MissLayer, type St2Prediction, type St2Verdict } from "../../app/lib/second-takeuchi-records";

/** 考えの id の形（DDL の CHECK と同じ） */
export const THOUGHT_EXAM_ID_RE = /^(ax|pr|or|em|st):[a-z][a-z0-9_]{1,39}$/;
/** 試験の問題の id（q###） */
export const EXAM_PROBLEM_RE = /^q\d+$/;
export const THOUGHT_EXAM_DEFAULT_REPS = 3;
/** 考え1本ごとに当てすぎを見る、結んでいない問題の数 */
export const THOUGHT_EXAM_DEFAULT_HARM = 2;
export const THOUGHT_EXAM_PREDICTED_BY_PREFIX = "exam:";
export const THOUGHT_EXAM_VERDICT_BY = "rule:exam_path";
/** on と off の回の env（どちらも同じ: OpenAI で解く・余りの網は使わない＝今夜の frs-oa の回と同じ形）。on だけ BRAIN_EXAM_INJECT_FILE を足す */
export const THOUGHT_EXAM_RUN_ENV: ReadonlyArray<string> = ["EXAM_BRAIN_PROVIDER=openai", "EXAM_OPENAI_SPARE=off"];
/** 写しの日（EXAM_DB_SNAPSHOT_DAY）の形 */
export const THOUGHT_EXAM_SNAP_DAY_RE = /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/;

/**
 * 積む口の1行（係の exam-conductor --add・runner=cmd・どちらの脚も --baseline を付けない）。
 *   統括役 12/27 12時台: 晩を分ける時は off と on を同じ sha の写しで流す＝cwd は脚ごとに渡す・写しの日（snapDay）は両方の脚に同じ物を入れる。
 *   悪い入力（写しの日の形が違う・cwd が空・問題の無い回）は投げる（積む行を作らない）
 */
export function thoughtExamAddLine(o: { label: string; ids: ReadonlyArray<string>; envs: ReadonlyArray<string>; cwd: string; problemsFile: string; reps: number; capUsd: string; snapDay?: string | null }): string {
  if (o.snapDay != null && !THOUGHT_EXAM_SNAP_DAY_RE.test(o.snapDay)) throw new Error(`写しの日の形が違う（YYYY-MM-DD）: ${o.snapDay}`);
  if (!o.cwd.trim()) throw new Error(`積む作業ツリー（cwd）が空（${o.label}）`);
  if (!o.ids.length) throw new Error(`問題の無い回（${o.label}）`);
  const slash = (s: string) => s.replace(/\\/g, "/");
  const env = [...o.envs, ...THOUGHT_EXAM_RUN_ENV, ...(o.snapDay ? [`EXAM_DB_SNAPSHOT_DAY=${o.snapDay}`] : [])];
  return `    npx tsx --env-file=.env.local scripts/exam-conductor.ts --add --label=${o.label} --owner=作業員W2 --runner=cmd --night --cap-usd=${o.capUsd} --cwd="${slash(o.cwd)}" --env="${slash(env.join(","))}" --cmd="scripts/brain-exam.ts --label=${o.label} --problems=\\"${slash(o.problemsFile)}\\" --only=${o.ids.join(",")} --stage=brain --repeat=${o.reps} --no-judge --conv=auto"`;
}

export type ThoughtRow = { id: string; kind: string; name: string; statement: string; when_yes?: string | null; when_no?: string | null; version?: number | null; status?: string | null };
export type ThoughtPair = { problem: string; thought: string; side: "linked" | "harm" };
export type ThoughtRun = { n: number; pairs: ThoughtPair[] };
export type ThoughtPlanThought = { linked: number; harm: number; linkedAvail: number; short: boolean };
export type ThoughtPlan = {
  runs: ThoughtRun[]; perThought: Record<string, ThoughtPlanThought>;
  skipped: { unknownThought: number; notInExam: number; noHarmPool: number };
  links: Record<string, string[]>; reps: number; minShows: number;
};

const byQ = (a: string, b: string) => {
  const x = Number(a.slice(1)), y = Number(b.slice(1));
  return x !== y ? x - y : a < b ? -1 : a > b ? 1 : 0;
};
/** 決まった並べ替えの鍵（FNV-1a・入力の並びに依らない） */
function spreadKey(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}
const spread = (seed: string) => (a: string, b: string) => spreadKey(`${seed}|${a}`) - spreadKey(`${seed}|${b}`) || byQ(a, b);

/**
 * ① 渡す計画: 考え1本ごとに、結んだ問題から「5回に届く数」（回の数で割って切り上げ）と、結んでいない問題から当てすぎを見る数を選び、
 *   1つの回に1つの問題は考え1本だけになるよう回に詰める（その回のその問題の合否を、渡した1本の考えに結べる）
 */
export function planThoughtRuns(o: {
  problems: ReadonlyArray<string>; links: ReadonlyMap<string, ReadonlyArray<string>>; thoughts: ReadonlyArray<ThoughtRow>;
  reps?: number; minShows?: number; harmPerThought?: number;
}): ThoughtPlan {
  const reps = Math.max(1, Math.floor(o.reps ?? THOUGHT_EXAM_DEFAULT_REPS));
  const minShows = Math.max(1, Math.floor(o.minShows ?? THOUGHT_SURE_MIN_N));
  const harmK = Math.max(0, Math.floor(o.harmPerThought ?? THOUGHT_EXAM_DEFAULT_HARM));
  const exam = [...new Set(o.problems.filter((p) => EXAM_PROBLEM_RE.test(String(p))))].sort(byQ);
  const inExam = new Set(exam);
  const known = new Set(o.thoughts.filter((t) => THOUGHT_EXAM_ID_RE.test(String(t?.id ?? "")) && t.status !== "retired").map((t) => t.id));
  const skipped = { unknownThought: 0, notInExam: 0, noHarmPool: 0 };
  const links: Record<string, string[]> = {};
  const byThought = new Map<string, Set<string>>();
  for (const p of [...o.links.keys()].sort()) {
    const ids = [...new Set((o.links.get(p) ?? []).map((x) => String(x ?? "").trim()).filter(Boolean))].sort();
    if (!inExam.has(p)) { skipped.notInExam += ids.length; continue; }
    for (const id of ids) {
      if (!known.has(id)) { skipped.unknownThought++; continue; }
      (links[p] ??= []).push(id);
      const s = byThought.get(id) ?? new Set<string>(); s.add(p); byThought.set(id, s);
    }
  }
  const need = Math.ceil(minShows / reps);
  const pairs: ThoughtPair[] = [];
  const perThought: Record<string, ThoughtPlanThought> = {};
  for (const id of [...byThought.keys()].sort()) {
    const linked = [...byThought.get(id)!].sort(spread(id));
    const take = linked.slice(0, need);
    for (const p of take) pairs.push({ problem: p, thought: id, side: "linked" });
    const pool = exam.filter((p) => !byThought.get(id)!.has(p)).sort(spread(`harm:${id}`));
    const harm = pool.slice(0, harmK);
    if (harmK > 0 && !harm.length) skipped.noHarmPool++;
    for (const p of harm) pairs.push({ problem: p, thought: id, side: "harm" });
    perThought[id] = { linked: take.length, harm: harm.length, linkedAvail: linked.length, short: take.length * reps < minShows };
  }
  const runs: ThoughtRun[] = [];
  for (const pr of pairs) {
    let r = runs.find((x) => !x.pairs.some((y) => y.problem === pr.problem));
    if (!r) { r = { n: runs.length + 1, pairs: [] }; runs.push(r); }
    r.pairs.push(pr);
  }
  for (const r of runs) r.pairs.sort((a, b) => byQ(a.problem, b.problem));
  return { runs, perThought, skipped, links, reps, minShows };
}

/** off の回の問題＝全部の回の問題の和（考えを渡さない回は考えに依らない＝回ごとに作らず1本で足りる・問題の順） */
export function offProblemsOf(plan: Pick<ThoughtPlan, "runs">): string[] {
  return [...new Set(plan.runs.flatMap((r) => r.pairs.map((p) => p.problem)))].sort(byQ);
}

const KIND_JA: Record<string, string> = { axis: "軸", principle: "原則", order: "順番", emphasis: "重み", style: "書き方" };
/** 渡す文（伏せた・長さを切った）。名簿の名前・個人の値・連絡先は maskOwnerText が伏せる */
export function thoughtInjectText(t: ThoughtRow, names: ReadonlyArray<string>): string {
  const m = (s: string | null | undefined) => cutText(maskOwnerText(s, names), CONTEXT_MAX);
  const lines = [`【第2の竹内の考え（試験だけ・1本）】${m(t.name)}（${KIND_JA[t.kind] ?? t.kind}）: ${m(t.statement)}`];
  if (String(t.when_yes ?? "").trim()) lines.push(`・この考えを使う時: ${m(t.when_yes)}`);
  if (String(t.when_no ?? "").trim()) lines.push(`・使わない時: ${m(t.when_no)}`);
  return lines.join("\n");
}

/** brain-exam の BRAIN_EXAM_INJECT_FILE の中身（その回の問題 id → 文）。全問に足す鍵「*」は作らない */
export function injectFileOf(run: ThoughtRun, byId: ReadonlyMap<string, ThoughtRow>, names: ReadonlyArray<string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of run.pairs) {
    if (!EXAM_PROBLEM_RE.test(p.problem) || out[p.problem] !== undefined) continue;
    const t = byId.get(p.thought);
    if (t) out[p.problem] = thoughtInjectText(t, names);
  }
  return out;
}

export type RunManifest = {
  plan: string; run: number; made_at: string; reps: number;
  give: Record<string, string>; side: Record<string, "linked" | "harm">;
  /** 計画の時の結び（採点はこの結びで数える＝後で結びが変わっても数え直さない） */
  links: Record<string, string[]>; versions: Record<string, number>;
};
export function manifestOf(planId: string, run: ThoughtRun, plan: Pick<ThoughtPlan, "links" | "reps">, byId: ReadonlyMap<string, ThoughtRow>, madeAt: string): RunManifest {
  const give: Record<string, string> = {}, side: Record<string, "linked" | "harm"> = {}, versions: Record<string, number> = {};
  for (const p of run.pairs) {
    if (give[p.problem] !== undefined) continue;
    give[p.problem] = p.thought; side[p.problem] = p.side;
    const v = byId.get(p.thought)?.version;
    versions[p.thought] = typeof v === "number" && Number.isFinite(v) ? v : 1;
  }
  const links: Record<string, string[]> = {};
  for (const [p, ids] of Object.entries(plan.links)) links[p] = [...ids];
  return { plan: planId, run: run.n, made_at: madeAt, reps: plan.reps, give, side, links, versions };
}

// ─── ② 採点 ────────────────────────────────────────────────────────────────────────────────────

/** brain-exam の結果の1行（scripts/brain-exam/results/<label>.jsonl）の読む所だけ */
export type ExamLine = {
  id?: unknown; rep?: unknown; error?: unknown; at?: unknown; model?: unknown; matGap?: unknown;
  score?: { pass?: unknown } | null; path?: { ok?: unknown; code?: unknown; mustNotHit?: unknown } | null; essence?: { ok?: unknown } | null;
};
const okLine = (l: ExamLine | null | undefined): l is ExamLine => !!l && typeof l === "object" && !l.error && EXAM_PROBLEM_RE.test(String(l.id ?? ""));
const repOf = (l: ExamLine) => { const n = Number(l.rep); return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1; };

/** 結果の行 → scoreThoughts の行（失敗の行・問題 id の無い行は数えない）。give があれば渡した考えを付ける（on の回） */
export function examRunRowsOf(lines: ReadonlyArray<ExamLine | null | undefined>, give?: Readonly<Record<string, string>> | null): { rows: ExamRunRow[]; skipped: number } {
  const rows: ExamRunRow[] = [];
  let skipped = 0;
  for (const l of lines) {
    if (!okLine(l)) { skipped++; continue; }
    const id = String(l.id);
    const t = give?.[id];
    rows.push({ problemId: id, rep: repOf(l), pass: !!l.score?.pass, thoughts: t ? [t] : [] });
  }
  return { rows, skipped };
}

export function linksMapOf(links: Readonly<Record<string, ReadonlyArray<string>>>): Map<string, Set<string>> {
  return new Map(Object.entries(links).map(([p, ids]) => [p, new Set(ids)]));
}

/**
 * 当てすぎを見る問題の害（統括役 12/27 ③）: 考えを渡した時に正解を崩したかだけ。off と on の合った数を割合で比べる（回を組にしない）。
 *   崩した（on の割合が off より低い）＝true・変わらない／同じ数／上がった＝false・off か on が無い＝null（決めない）
 */
export type HarmCheck = { onOk: number; onN: number; offOk: number; offN: number; broke: boolean | null };
export function harmCheckOf(onOk: number, onN: number, offOk: number, offN: number): HarmCheck {
  if (!(onN > 0) || !(offN > 0)) return { onOk, onN, offOk, offN, broke: null };
  return { onOk, onN, offOk, offN, broke: onOk * offN < offOk * onN };
}

/**
 * on と off の回の結果と、計画の時の結びで考えごとに数える。当たり・外れ（結んだ問題）は W1 の scoreThoughts のまま（回ごと）。
 *   結んでいない問題（当てすぎを見る）の 当てすぎ・害なし・off なし は問題ごとに harmCheckOf で数え直す（統括役 12/27 ③・当たりには混ぜない）
 */
export function scorePairOf(on: ReadonlyArray<ExamLine | null | undefined>, off: ReadonlyArray<ExamLine | null | undefined>, m: Pick<RunManifest, "give" | "links">): { scores: ThoughtScore[]; skippedOn: number; skippedOff: number } {
  const a = examRunRowsOf(on, m.give), b = examRunRowsOf(off, null);
  const links = linksMapOf(m.links);
  const scores = scoreThoughts(a.rows, b.rows, links);
  const byId = new Map(scores.map((x) => [x.id, x]));
  for (const x of scores) { x.harm = 0; x.neutral = 0; x.noOff = 0; }
  const uniq = (rows: ReadonlyArray<ExamRunRow>, problem: string) => {
    const seen = new Map<number, boolean>();
    for (const r of rows) if (r.problemId === problem && !seen.has(r.rep ?? 1)) seen.set(r.rep ?? 1, !!r.pass);
    return { n: seen.size, ok: [...seen.values()].filter(Boolean).length };
  };
  const done = new Set<string>();
  for (const r of a.rows) {
    for (const t of r.thoughts ?? []) {
      const k = `${t}|${r.problemId}`;
      if (done.has(k) || links.get(r.problemId)?.has(t)) continue;
      done.add(k);
      const x = byId.get(t);
      if (!x) continue;
      const o = uniq(a.rows.filter((y) => (y.thoughts ?? []).includes(t)), r.problemId), f = uniq(b.rows, r.problemId);
      const h = harmCheckOf(o.ok, o.n, f.ok, f.n);
      if (h.broke === null) x.noOff++;
      else if (h.broke) x.harm++;
      else x.neutral++;
    }
  }
  return { scores, skippedOn: a.skipped, skippedOff: b.skipped };
}

export type ScoreLedgerEntry = { off: string; plan: string | null; run: number | null; at: string; scores: ThoughtScore[] };
export type ScoreLedger = { pairs: Record<string, ScoreLedgerEntry> };
/** 控えに1つの回（on の名）を入れる。同じ名は置き換え（2度数えない） */
export function withPairScores(ledger: ScoreLedger | null | undefined, onLabel: string, e: ScoreLedgerEntry): ScoreLedger {
  return { pairs: { ...(ledger?.pairs ?? {}), [onLabel]: e } };
}
/** 控えの合計（考えごと） */
export function totalScoresOf(ledger: ScoreLedger | null | undefined): ThoughtScore[] {
  const s = new Map<string, ThoughtScore>();
  for (const e of Object.values(ledger?.pairs ?? {})) {
    for (const x of e.scores ?? []) {
      if (!x?.id) continue;
      const t = s.get(x.id) ?? { id: x.id, shown: 0, hit: 0, miss: 0, harm: 0, neutral: 0, gain: 0, noOff: 0 };
      t.shown += x.shown || 0; t.hit += x.hit || 0; t.miss += x.miss || 0; t.harm += x.harm || 0; t.neutral += x.neutral || 0; t.gain += x.gain || 0; t.noOff += x.noOff || 0;
      s.set(x.id, t);
    }
  }
  return [...s.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
/** ③ 確かな物の短い一覧（当たり＋外れ 5 以上・当たり 70% 以上・当てすぎ 0）。表の status は変えない（confirmed は竹内さんか統括役だけ） */
export function sureListOf(totals: ReadonlyArray<ThoughtScore>): ThoughtScore[] {
  return totals.filter((x) => thoughtSure(x));
}
/**
 * 表に書く値（知っている考えだけ）。列は hit_n・miss_n・outside_n だけ（status・confirmed_by は書かない）
 *   2027-01-02 作業員W1（#2235 B・統括役の決め ア）: hit_n・miss_n は試験のブレインの予想の採点（scripts/lib/pick-thought-score-run.ts・控え exam-brain/thought-score.json）と
 *   同じ列＝pick（その控えの合計）を渡した時は足す＝どちらの台本が後に書いても表の値は同じ和（試験 pick-thought-score.test）。outside_n（当てすぎ）は考えの試験だけの数
 */
export function thoughtColumnsToWrite(totals: ReadonlyArray<ThoughtScore>, known: ReadonlySet<string>, pick?: ReadonlyMap<string, { hit: number; miss: number }> | null): { rows: Array<{ id: string; hit_n: number; miss_n: number; outside_n: number }>; unknown: string[] } {
  const cols = thoughtScoreColumns(totals);
  return {
    rows: cols.filter((c) => known.has(c.id)).map((c) => ({ id: c.id, hit_n: c.hit_n + (pick?.get(c.id)?.hit ?? 0), miss_n: c.miss_n + (pick?.get(c.id)?.miss ?? 0), outside_n: c.outside_n })),
    unknown: cols.filter((c) => !known.has(c.id)).map((c) => c.id),
  };
}

// ─── ④ 予想の行（回×問） ─────────────────────────────────────────────────────────────────────

export type ExamProblemLite = { id: string; at?: string | null; conv?: string | null; watch?: number | string | null; accept?: ReadonlyArray<string> | null; writer?: string | null };
export type PredictSkip = { noProblem: number; noTurn: number; notTakeuchi: number; errorOnly: number; unknownThought: number; dupTurn: number };
/** 当てすぎを見る問題（on の回で結んでいない考えを渡した問題）の数＝当たりに混ぜずに別に出す（統括役 12/27 ③） */
export type PredictHarm = { broke: number; fine: number; noOff: number };
export const THOUGHT_EXAM_HARM_VERDICT_BY = "rule:exam_harm";
const MISS_LAYER_OF_KIND: Record<string, St2MissLayer> = { axis: "axis", principle: "principle", order: "order", emphasis: "emphasis", style: "style" };
const isoOrNull = (s: unknown): string | null => (typeof s === "string" && Number.isFinite(Date.parse(s)) ? new Date(s).toISOString() : null);

/**
 * 1つの回の結果を、問題ごとに1行の予想に（target_kind send・made_before false・cost 0）。
 *   当たり＝道が合った回が多い（同じ数は外れ＝甘くしない）。外れの層は分かる時だけ: 材料の欠け（matGap）→ material／on で渡した考えが結んだ問題で本質も外れた → その考えの種類
 *   on の回の当てすぎを見る問題（manifest.side が harm）は off の回（offLines）と道の合った数で比べ、崩した時だけ はみ出し（rule:exam_harm・その考えの種類と id）・
 *   崩していない／off が無い時は当たり外れを付けない（verdict 空＝当たりの数に混ぜない）
 */
export function examPredictionRows(o: {
  label: string; side: "on" | "off"; lines: ReadonlyArray<ExamLine | null | undefined>; problems: ReadonlyMap<string, ExamProblemLite>;
  manifest?: Pick<RunManifest, "give" | "links" | "versions"> & Partial<Pick<RunManifest, "side">> | null; thoughts: ReadonlyMap<string, Pick<ThoughtRow, "id" | "kind" | "version">>;
  names: ReadonlyArray<string>; problemsVersion: string; nowIso: string; offLines?: ReadonlyArray<ExamLine | null | undefined> | null;
}): { rows: St2Prediction[]; skipped: PredictSkip; harm: PredictHarm } {
  const skipped: PredictSkip = { noProblem: 0, noTurn: 0, notTakeuchi: 0, errorOnly: 0, unknownThought: 0, dupTurn: 0 };
  const harm: PredictHarm = { broke: 0, fine: 0, noOff: 0 };
  const offBy = new Map<string, { n: number; ok: number }>();
  for (const l of o.offLines ?? []) {
    if (!okLine(l)) continue;
    const id = String(l.id), x = offBy.get(id) ?? { n: 0, ok: 0 };
    x.n++; if (l.path?.ok) x.ok++;
    offBy.set(id, x);
  }
  /** 同じ見張りの番から作った問題が2つあっても、一意の鍵（target_kind・target_ref・predicted_by）がぶつからないよう2つ目からは q:<問題 id> */
  const usedRefs = new Set<string>();
  const by = new Map<string, ExamLine[]>();
  const seenIds = new Set<string>();
  for (const l of o.lines) {
    if (!l || typeof l !== "object" || !EXAM_PROBLEM_RE.test(String(l.id ?? ""))) continue;
    const id = String(l.id);
    seenIds.add(id);
    if (l.error) continue;
    const a = by.get(id) ?? []; a.push(l); by.set(id, a);
  }
  for (const id of seenIds) if (!by.has(id)) skipped.errorOnly++;
  const m = (s: string | null | undefined) => cutText(maskOwnerText(s, o.names), CONTEXT_MAX);
  const rows: St2Prediction[] = [];
  for (const id of [...by.keys()].sort(byQ)) {
    const p = o.problems.get(id);
    if (!p) { skipped.noProblem++; continue; }
    if (p.writer && p.writer !== "takeuchi") { skipped.notTakeuchi++; continue; }
    const basis = isoOrNull(p.at);
    if (!basis || !String(p.conv ?? "").trim()) { skipped.noTurn++; continue; }
    const ls = by.get(id)!;
    const hits = ls.filter((l) => !!l.path?.ok).length, misses = ls.length - hits;
    const codes = new Map<string, number>();
    for (const l of ls) { const c = String(l.path?.code ?? "").trim() || "（一手なし）"; codes.set(c, (codes.get(c) ?? 0) + 1); }
    const predictedCode = [...codes.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0][0];
    const ats = ls.map((l) => isoOrNull(l.at)).filter((x): x is string => !!x).sort();
    const at = ats[0] ?? o.nowIso;
    const given = o.side === "on" ? o.manifest?.give?.[id] ?? null : null;
    let thoughtIds: string[] = [];
    if (given) { if (o.thoughts.has(given)) thoughtIds = [given]; else skipped.unknownThought++; }
    // 当てすぎを見る問題（on・渡した考えと結んでいない）: 崩した時だけ はみ出し・ほかは当たり外れを付けない（当たりに混ぜない）
    const harmSide = o.side === "on" && !!given && o.manifest?.side?.[id] === "harm";
    const hc = harmSide ? harmCheckOf(hits, ls.length, offBy.get(id)?.ok ?? 0, offBy.get(id)?.n ?? 0) : null;
    if (hc) { if (hc.broke === null) harm.noOff++; else if (hc.broke) harm.broke++; else harm.fine++; }
    const verdict: St2Verdict | null = hc ? (hc.broke ? "はみ出し" : null) : hits > misses ? "当たり" : "外れ";
    let missLayer: St2MissLayer | null = null, missThought: string | null = null;
    if (verdict === "はみ出し" && thoughtIds.length) {
      const kind = o.thoughts.get(thoughtIds[0])?.kind ?? "";
      if (MISS_LAYER_OF_KIND[kind]) { missLayer = MISS_LAYER_OF_KIND[kind]; missThought = thoughtIds[0]; }
    }
    if (verdict === "外れ") {
      const essenceMiss = ls.filter((l) => l.essence && !l.essence.ok).length * 2 > ls.length;
      if (ls.some((l) => Number(l.matGap) > 0)) missLayer = "material";
      else if (thoughtIds.length && (o.manifest?.links?.[id] ?? []).includes(thoughtIds[0]) && essenceMiss) {
        const kind = o.thoughts.get(thoughtIds[0])?.kind ?? "";
        if (MISS_LAYER_OF_KIND[kind]) { missLayer = MISS_LAYER_OF_KIND[kind]; missThought = thoughtIds[0]; }
      }
    }
    const watch = p.watch === null || p.watch === undefined ? "" : String(p.watch).trim();
    const versions: Record<string, number> = {};
    for (const t of thoughtIds) versions[t] = o.manifest?.versions?.[t] ?? o.thoughts.get(t)?.version ?? 1;
    const gold = (p.accept ?? []).map((x) => String(x ?? "").trim()).filter(Boolean).join("／");
    let ref = /^\d+$/.test(watch) ? `turn:${watch}` : `q:${id}`;
    if (usedRefs.has(ref)) { skipped.dupTurn++; ref = `q:${id}`; }
    usedRefs.add(ref);
    rows.push({
      target_kind: "send", target_ref: ref,
      basis_at: basis, predicted_at: at, made_before: false,
      predicted: m(predictedCode), predicted_option: null, confidence: null,
      elements: {
        problem: id, reps: ls.length, path_ok: hits, pass: ls.filter((l) => !!l.score?.pass).length, essence_ok: ls.filter((l) => !!l.essence?.ok).length, codes: Object.fromEntries(codes), side: o.side, thought_versions: versions,
        harm_check: hc ? { off_ok: hc.offOk, off_n: hc.offN, on_ok: hc.onOk, on_n: hc.onN, broke: hc.broke } : null,
      },
      thought_ids: thoughtIds, predicted_by: `${THOUGHT_EXAM_PREDICTED_BY_PREFIX}${o.label}`, model: ls.map((l) => String(l.model ?? "").trim()).find(Boolean) ?? null, cost_usd: 0,
      actual: gold ? m(gold) : null, resolved_at: verdict ? at : null, verdict, miss_layer: missLayer, miss_thought_id: missThought,
      verdict_by: verdict ? (hc ? THOUGHT_EXAM_HARM_VERDICT_BY : THOUGHT_EXAM_VERDICT_BY) : null, verdict_at: verdict ? at : null, new_axis: null,
      note: `${o.side}${hc ? `・当てすぎを見る（${hc.broke === null ? "off なし" : hc.broke ? "害あり" : "害なし"}）` : ""}・問題集 ${o.problemsVersion}`,
    });
  }
  return { rows, skipped, harm };
}

export type ExistingPrediction = { target_ref: string; predicted_by: string; verdict: string | null; verdict_by: string | null; verdict_at: string | null; miss_layer: string | null; miss_thought_id: string | null; new_axis: string | null; note: string | null };
/** 人が付けた当たり外れは残す（rule: と owner_verdict の採点だけ書き直す＝second-takeuchi-import-server の importQuestionPredictions と同じ線） */
export function keepHumanVerdicts(rows: ReadonlyArray<St2Prediction>, existing: ReadonlyArray<ExistingPrediction>): { rows: St2Prediction[]; kept: number } {
  const ex = new Map(existing.map((e) => [`${e.target_ref}|${e.predicted_by}`, e]));
  let kept = 0;
  const out = rows.map((p) => {
    const e = ex.get(`${p.target_ref}|${p.predicted_by}`);
    const human = !!e?.verdict && !!e.verdict_by && !/^(?:rule:|owner_verdict$)/.test(e.verdict_by);
    if (human && e) {
      kept++;
      return { ...p, verdict: e.verdict as St2Prediction["verdict"], verdict_by: e.verdict_by, verdict_at: e.verdict_at, miss_layer: e.miss_layer as St2Prediction["miss_layer"], miss_thought_id: e.miss_thought_id, new_axis: e.new_axis, note: e.note ?? p.note };
    }
    return { ...p, new_axis: e?.new_axis ?? null };
  });
  return { rows: out, kept };
}

// ─── 脚の照らし（統括役 12/27 12時台: 同じ sha の写し・同じ写しの日・流した時の HEAD を残す） ──────────────────────────

/**
 * 1つの脚（回）の記録: brain-exam が流し始めに results/<label>.meta.json へ書く head（git rev-parse --short HEAD・読めない時は空）・startedAt・inject（BRAIN_EXAM_INJECT_FILE）と、
 *   results/<label>.matmiss.json の day（読んだ DB の写しの日）。形の違う値・無い値は null（記録が無い扱い）
 */
export type LegRecord = { head: string | null; startedAt: string | null; inject: string | null; snapDay: string | null };
export function legRecordOf(meta: unknown, matmiss: unknown): LegRecord {
  const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
  const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
  const m = obj(meta), mm = obj(matmiss);
  const head = str(m.head)?.toLowerCase() ?? null, day = str(mm.day);
  return { head: head && /^[0-9a-f]{7,40}$/.test(head) ? head : null, startedAt: str(m.startedAt), inject: str(m.inject), snapDay: day && THOUGHT_EXAM_SNAP_DAY_RE.test(day) ? day : null };
}

/**
 * 採点と予想の行の前の照らし: on と off の脚が同じ版・同じ写しの日で流れ、off には考えが渡らず、on には控えの回の渡す文が渡ったか。
 *   on が null＝off の脚だけ（--predict --side=off）。短い sha は長さが揃わないことがある＝片方がもう片方の頭なら同じ版。
 *   合わない・記録が無い（ok false）時に止めるのは --write だけ（台本の側・dry は数えて出す）
 */
export type LegsCheck = { ok: boolean; problems: string[]; line: string };
export function legsCheckOf(on: LegRecord | null, off: LegRecord, man?: Pick<RunManifest, "plan" | "run"> | null): LegsCheck {
  const problems: string[] = [];
  const h9 = (h: string | null) => (h ? h.slice(0, 9) : "なし");
  if (!off.head) problems.push("off の脚の流した時の HEAD の記録が無い");
  if (!off.snapDay) problems.push("off の脚の写しの日の記録が無い");
  if (off.inject) problems.push("off の脚に考えが渡っている（BRAIN_EXAM_INJECT_FILE あり）");
  if (on) {
    if (!on.head) problems.push("on の脚の流した時の HEAD の記録が無い");
    else if (off.head && !(on.head.startsWith(off.head) || off.head.startsWith(on.head))) problems.push(`脚の間に版が違う（on ${h9(on.head)}・off ${h9(off.head)}）`);
    if (!on.snapDay) problems.push("on の脚の写しの日の記録が無い");
    else if (off.snapDay && on.snapDay !== off.snapDay) problems.push(`脚の間に写しの日が違う（on ${on.snapDay}・off ${off.snapDay}）`);
    if (!on.inject) problems.push("on の脚に考えが渡っていない（BRAIN_EXAM_INJECT_FILE なし）");
    else if (man && !on.inject.replace(/\\/g, "/").endsWith(`/${man.plan}/run-${man.run}.inject.json`)) problems.push(`on の脚の渡す文が控えの回（${man.plan} の回${man.run}）の物でない`);
  }
  const rec = (k: string, r: LegRecord) => `${k} HEAD ${h9(r.head)}・写しの日 ${r.snapDay ?? "なし"}・流し始め ${r.startedAt ?? "なし"}`;
  const line = `脚の照らし（${[...(on ? [rec("on", on)] : []), rec("off", off)].join("／")}）: ${problems.length ? `合わない＝${problems.join("・")}` : on ? "同じ版・同じ写しの日" : "off の脚の記録あり"}`;
  return { ok: problems.length === 0, problems, line };
}
