// scripts/lib/exam-problem-thoughts.ts — 試験の問題に結んだ第2の竹内の考えの id を、問題集（problems.json）の thoughts 欄に写す（純関数＋表の軽い読み1つ・LLM なし）
//
// 2026-12-26 作業員W2（台帳 #1835・統括役 12/26 18時台「問題集の thoughts の欄が空のまま…作り直す時に、問題に結んだ考えの id を thoughts に入れてください。
//   欄の名前は W1 の採点（#1832 ②）が読むので変えないでください」・KB 70417c22 のつなぎ目 (3)「考え→試験のブレインに届く: 0（thoughts 欄 0/669）」）:
//   ① 形: 順に行う手（表の結びを読む → 問題ごとの考えの束 → 問題集の欄に写す）。分かれ道は1つ: 表が読めない・止めた時は前の写しを残す（空にしない）。
//   ② 前提: 正本は表 takeuchi_thought_problems（W1 の scripts/thought-problems-exam.ts --write が status=in_exam・問題 id q### で足す）。
//      写すのは status=in_exam だけ（seed・built・retired は問題集の外）。結びの無くなった問題は欄を消す（古い結びを残さない）。
//      欄は問題の中身でない＝前の取り置きと揺れの記録（brain-exam-baseline.problemHash）・書き手の札（exam-writer-labels.problemHash）・正解の hash（SPEC_KEYS）に入れない。
//   ③ 入れ物: problems.json の1問の thoughts: string[]（重ならない・並びは決まる）。spec.json（人が書く正解・倉庫に入る）には入れない。
//      共有の置き場（brain-exam-problems）の写しにも入れない（古い版の作業ツリーが置き場から読むと、その版の中身の印が変わり前の取り置きが外れる）。
//   ④ 言い直し: 「表で問題に結んだ考えの id を、作り直しの時と毎晩の写しで問題集の thoughts に入れる。表が読めない晩は前のままにする」。
// 書く口: scripts/brain-exam-add.ts --rebuild（作り直しの時）・scripts/exam-problem-thoughts.ts（欄だけ・毎晩の費用0の仕事）
// 読む口: W1 の scripts/lib/thought-score.ts scoreThoughts の links（problemThoughtLinks がその形 Map<問題 id, Set<考えの id>> を返す）
// 止める: EXAM_PROBLEM_THOUGHTS=off（書き直さない・作り直しは前の写しを持ち越す）
// テスト: scripts/lib/__tests__/exam-problem-thoughts.test.ts
import type { SupabaseClient } from "@supabase/supabase-js";
import { readRowsUpTo } from "../../app/lib/read-all-rows";

export const PROBLEM_THOUGHTS_FIELD = "thoughts" as const;
export const THOUGHT_LINK_TABLE = "takeuchi_thought_problems" as const;
export const THOUGHT_LINK_STATUS = "in_exam" as const;
/** 考えの id の形（app/lib/second-takeuchi-records.ts の ST2_THOUGHT_ID_RE と同じ・重い import を避けて写す・同じかは試験が見る） */
export const THOUGHT_ID_RE = /^(ax|pr|or|em|st):[a-z][a-z0-9_]{1,39}$/;
/** 試験の問題の id（q###）。種（seed:<n>）は問題集の外 */
export const EXAM_PROBLEM_ID_RE = /^q\d+$/;
/** 表の読みの上限（今 77本・桁が2つ上がっても切れない） */
export const THOUGHT_LINK_READ_MAX = 50_000;
/** 毎晩の写しの数（<exam-cache>/ の下・数と問題の番号だけ） */
export const PROBLEM_THOUGHTS_SUMMARY = "exam-problem-thoughts.json";

export function problemThoughtsOn(env: Record<string, string | undefined> = process.env): boolean {
  return String(env.EXAM_PROBLEM_THOUGHTS ?? "").trim().toLowerCase() !== "off";
}

type AnyProblem = Record<string, unknown>;
export type ThoughtLinkRow = { thought_id?: unknown; problem_id?: unknown; status?: unknown };
export type ThoughtLinkSkip = { status: number; badRow: number; badProblem: number; badThought: number; dup: number };
export type ThoughtLinks = { links: Map<string, string[]>; rows: number; thoughts: number; skipped: ThoughtLinkSkip };
export type ThoughtsFill<P> = { problems: P[]; linked: number; changed: number; cleared: number; notInProblems: string[] };

const byProblemId = (a: string, b: string) => (Number(a.slice(1)) - Number(b.slice(1))) || (a < b ? -1 : a > b ? 1 : 0);

/** 考えの id の並び（重なりを除き・形の違う物を除き・並びを決める）。配列でなければ空 */
export function normThoughts(xs: unknown): string[] {
  if (!Array.isArray(xs)) return [];
  return [...new Set(xs.map((x) => String(x ?? "").trim()).filter((x) => THOUGHT_ID_RE.test(x)))].sort();
}
const sameList = (a: ReadonlyArray<unknown>, b: ReadonlyArray<string>) => a.length === b.length && a.every((x, i) => x === b[i]);

/** 表の行 → 問題 id ごとの考えの id（status=in_exam だけ・形の違う行と重なりは数えて除く） */
export function thoughtLinksOf(rows: ReadonlyArray<ThoughtLinkRow | null | undefined> | null | undefined): ThoughtLinks {
  const sets = new Map<string, Set<string>>();
  const skipped: ThoughtLinkSkip = { status: 0, badRow: 0, badProblem: 0, badThought: 0, dup: 0 };
  const all = new Set<string>();
  let n = 0;
  for (const r of rows ?? []) {
    if (!r || typeof r !== "object") { skipped.badRow++; continue; }
    if (String(r.status ?? "").trim() !== THOUGHT_LINK_STATUS) { skipped.status++; continue; }
    const pid = String(r.problem_id ?? "").trim(), tid = String(r.thought_id ?? "").trim();
    if (!EXAM_PROBLEM_ID_RE.test(pid)) { skipped.badProblem++; continue; }
    if (!THOUGHT_ID_RE.test(tid)) { skipped.badThought++; continue; }
    let s = sets.get(pid);
    if (!s) { s = new Set(); sets.set(pid, s); }
    if (s.has(tid)) { skipped.dup++; continue; }
    s.add(tid); all.add(tid); n++;
  }
  const links = new Map<string, string[]>();
  for (const pid of [...sets.keys()].sort(byProblemId)) links.set(pid, [...sets.get(pid)!].sort());
  return { links, rows: n, thoughts: all.size, skipped };
}

/**
 * 問題集に欄を写す（入れた物は書き換えない・変わった問題だけ新しい物にする）。
 *   結びのある問題 → thoughts を表の通りに／結びの無い問題で欄のある物 → 欄を消す（cleared）／問題集に無い結び → notInProblems（作り直し待ちか門で外れた問題）
 */
export function withProblemThoughts<P extends AnyProblem>(problems: ReadonlyArray<P>, links: ReadonlyMap<string, ReadonlyArray<string>>): ThoughtsFill<P> {
  const out: P[] = [];
  const seen = new Set<string>();
  let linked = 0, changed = 0, cleared = 0;
  for (const p of problems) {
    if (!p || typeof p !== "object") { out.push(p); continue; }
    const id = String(p.id ?? "").trim();
    seen.add(id);
    const want = normThoughts(links.get(id));
    if (want.length) {
      linked++;
      const cur = p[PROBLEM_THOUGHTS_FIELD];
      if (Array.isArray(cur) && sameList(cur, want)) { out.push(p); continue; }
      out.push({ ...p, [PROBLEM_THOUGHTS_FIELD]: want });
      changed++;
    } else if (PROBLEM_THOUGHTS_FIELD in p) {
      out.push(withoutThoughts(p));
      cleared++;
    } else out.push(p);
  }
  const notInProblems = [...links.keys()].filter((id) => normThoughts(links.get(id)).length && !seen.has(id)).sort(byProblemId);
  return { problems: out, linked, changed, cleared, notInProblems };
}

/** 表が読めない・止めた時: 前の問題集の欄を持ち越す（作り直しで欄が消えない）。欄を持っている問題はそのまま */
export function carryThoughts<P extends AnyProblem>(problems: ReadonlyArray<P>, prev: ReadonlyMap<string, AnyProblem | null | undefined>): { problems: P[]; carried: number } {
  let carried = 0;
  const out = problems.map((p) => {
    if (!p || typeof p !== "object" || PROBLEM_THOUGHTS_FIELD in p) return p;
    const old = normThoughts(prev.get(String(p.id ?? "").trim())?.[PROBLEM_THOUGHTS_FIELD]);
    if (!old.length) return p;
    carried++;
    return { ...p, [PROBLEM_THOUGHTS_FIELD]: old } as P;
  });
  return { problems: out, carried };
}

/** 欄を外した写し（共有の置き場に置く時）。欄が無ければ同じ物 */
export function withoutThoughts<P extends AnyProblem>(p: P): P {
  if (!p || typeof p !== "object" || !(PROBLEM_THOUGHTS_FIELD in p)) return p;
  const rest: AnyProblem = { ...p };
  delete rest[PROBLEM_THOUGHTS_FIELD];
  return rest as P;
}

/** 読む側の形（W1 の scoreThoughts の links）: 問題集の欄から Map<問題 id, Set<考えの id>> */
export function problemThoughtLinks(problems: ReadonlyArray<AnyProblem | null | undefined> | null | undefined): Map<string, Set<string>> {
  const m = new Map<string, Set<string>>();
  for (const p of problems ?? []) {
    if (!p || typeof p !== "object") continue;
    const id = String(p.id ?? "").trim();
    if (!EXAM_PROBLEM_ID_RE.test(id)) continue;
    const ids = normThoughts(p[PROBLEM_THOUGHTS_FIELD]);
    if (!ids.length) continue;
    const s = m.get(id) ?? new Set<string>();
    for (const x of ids) s.add(x);
    m.set(id, s);
  }
  return m;
}

/** 表の結びを読む（status=in_exam だけ・主キーの順で区切って全部・読むだけ）。読めない時は links: null と理由 */
export async function readThoughtLinks(sb: SupabaseClient, env: Record<string, string | undefined> = process.env): Promise<{ links: ThoughtLinks | null; why: string }> {
  if (!problemThoughtsOn(env)) return { links: null, why: "EXAM_PROBLEM_THOUGHTS=off" };
  try {
    const r = await readRowsUpTo<ThoughtLinkRow>((a, b) => sb.from(THOUGHT_LINK_TABLE).select("thought_id, problem_id, status").eq("status", THOUGHT_LINK_STATUS).order("thought_id").order("problem_id").range(a, b), THOUGHT_LINK_READ_MAX, true);
    if (r.error) return { links: null, why: `${THOUGHT_LINK_TABLE}: ${r.error.message}` };
    if (r.truncated) return { links: null, why: `${THOUGHT_LINK_TABLE}: ${THOUGHT_LINK_READ_MAX}行で切れた（全部読めていない＝写さない）` };
    return { links: thoughtLinksOf(r.data), why: "" };
  } catch (e) {
    return { links: null, why: `${THOUGHT_LINK_TABLE}: ${e instanceof Error ? e.message : String(e)}` };
  }
}

/** 画面と晩の記録の1行（id は問題の番号だけ・考えの名だけ・本文は出さない） */
export function thoughtsFillLine(t: ThoughtLinks, f: Pick<ThoughtsFill<unknown>, "linked" | "changed" | "cleared" | "notInProblems">, total: number, wrote: boolean): string {
  const s = t.skipped, bad = s.badRow + s.badProblem + s.badThought;
  const skip = [s.status ? `状態の違う行 ${s.status}` : "", bad ? `形の違う行 ${bad}` : "", s.dup ? `重なり ${s.dup}` : ""].filter(Boolean).join("・");
  const miss = f.notInProblems.length ? `・問題集に無い結び ${f.notInProblems.length}問（${f.notInProblems.slice(0, 5).join(",")}${f.notInProblems.length > 5 ? "…" : ""}）` : "";
  return `考えの欄（#1835）: 表の結び ${t.rows}本（考え ${t.thoughts}・問題 ${t.links.size}）→ 問題集 ${total}問のうち 欄のある問題 ${f.linked}`
    + `（書き直し ${f.changed}・外した ${f.cleared}）${miss}${skip ? `・写さない ${skip}` : ""}・${wrote ? "書いた" : f.changed || f.cleared ? "書いていない（下見）" : "変わりなし"}`;
}
