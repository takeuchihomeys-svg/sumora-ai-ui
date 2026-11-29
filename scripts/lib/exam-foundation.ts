// scripts/lib/exam-foundation.ts — 試験の土台の表（純関数・DB なし・LLM なし・作業員L・竹内さん 11/29「試験の弱い部分強化する・土台もつくって細分化して連携できるように」）
// 2026-11-29: スイッチごとに 効く印・効く問題の数・守りの問題の数・基準（夜の基準）の有る無し・場面（地図の駅の代わりに問題の場面）・前の回の結果を1行にする。
//   元: 試験の辞書（exam-dictionary.json）・SWITCH_REACH（手の効く問題と印）・係の済んだ依頼と結果（7日）・夜の基準（nightly-base-*.json・30時間）。
//   昨夜（11/28）の弱い所: 7組のうち3組が「比べた問題が少ない」・1組が「基準なし」＝基準の無い問題を表から拾い、晩の最初に基準の依頼を積む（EXAM_AUTO_BASELINE・既定 off）。
//   問題ごとに「いつも落ちる」（独立の観測が6回以上で合格0）・「いつも割れる」（辞書の flake.flaky）を数え、比べから外す候補として朝の1枚に出す（外すのは統括役が朝に決める）。
import type { ExamDictionary } from "./exam-dictionary";

export type VerdictClass = "決まった" | "比べた問題が少ない" | "基準なし" | "届かず" | "悪化あり" | "読めない";
export function verdictClassOf(v: string | null | undefined): VerdictClass {
  const s = String(v ?? "");
  if (/比べられない（基準の回が無い/.test(s)) return "基準なし";
  if (/比べた問題が少ない/.test(s)) return "比べた問題が少ない";
  if (/届かな|届かず|印が付かな/.test(s)) return "届かず";
  if (/確かな悪化0/.test(s)) return "決まった";
  if (/確かな悪化\s*[1-9]/.test(s)) return "悪化あり";
  return "読めない";
}
export type JobLite = { label: string; at: string; switches: string[]; only: string[]; guards: string[]; verdict: string | null };
export type ReachLite = Record<string, { mark?: string; eff?: readonly string[]; notExam?: string }>;
export type FoundationRow = {
  sw: string; mark: string | null; eff: string[]; guards: string[]; effN: number; guardN: number;
  noBase: string[]; scene: string | null; last: { label: string; at: string; cls: VerdictClass } | null; notExam: string | null;
  /** 2026-11-29（竹内さん「試験のブレインとブレインは連携できているのか」）: 試験の確かな悪化の数と、統括の学びの下書きに返った数（exam-lessons-shadow.json） */ lessonBack?: { misses: number; drafted: number };
};
export function foundationRows(i: { dict: ExamDictionary; reach: ReachLite; jobs: readonly JobLite[]; nightlyBase: ReadonlySet<string>; lessonBack?: Record<string, { misses: number; drafted: number }> }): FoundationRow[] {
  const names = [...new Set([...Object.keys(i.dict.switches), ...Object.keys(i.reach)])].sort();
  return names.map((sw) => {
    const d = i.dict.switches[sw], r = i.reach[sw];
    const eff = [...new Set([...(r?.eff ?? []), ...(d?.marked ?? [])])].filter((id) => i.dict.problems[id]);
    const jobs = i.jobs.filter((j) => j.switches.includes(sw)).sort((a, b) => b.at.localeCompare(a.at));
    const guards = [...new Set(jobs[0]?.guards ?? [])].filter((id) => !eff.includes(id));
    const noBase = [...eff, ...guards].filter((id) => !i.nightlyBase.has(id));
    const scenes = new Map<string, number>(); for (const id of eff) { const sc = i.dict.problems[id]?.scene ?? "-"; scenes.set(sc, (scenes.get(sc) ?? 0) + 1); }
    const scene = [...scenes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    const mark = r?.mark ?? d?.marks?.find((m) => m.source === "手")?.mark ?? d?.marks?.[0]?.mark ?? null;
    return { sw, mark, eff, guards, effN: eff.length, guardN: guards.length, noBase, scene, last: jobs[0] ? { label: jobs[0].label, at: jobs[0].at, cls: verdictClassOf(jobs[0].verdict) } : null, notExam: r?.notExam ?? null, ...(i.lessonBack?.[sw] ? { lessonBack: i.lessonBack[sw] } : {}) };
  });
}
export const ALWAYS_FAIL_MIN = 6;
export type ProblemFlag = { id: string; kind: "いつも落ちる" | "いつも割れる"; n: number; why: string };
/** 比べから外す候補（純関数）: 独立の観測が ALWAYS_FAIL_MIN 回以上で合格0／辞書の flake.flaky（揺れの記録で同じ答えが 2/3 未満） */
export function problemFlags(dict: ExamDictionary, min = ALWAYS_FAIL_MIN): ProblemFlag[] {
  const out: ProblemFlag[] = [];
  for (const p of Object.values(dict.problems)) {
    const obsN = p.obsN ?? 0, passN = p.passN ?? 0;
    if (obsN >= min && passN === 0) out.push({ id: p.id, kind: "いつも落ちる", n: obsN, why: `${obsN}回とも不合格` });
    // 割れるは辞書の flaky（同じ答えが 2/3 未満）のうち、同じ組の観測が min 回以上の物だけ（3回では揺れか割れか分からない・11/29 の数で 75問→絞る）
    else if (p.flake?.flaky && (p.flake.n ?? 0) >= min) out.push({ id: p.id, kind: "いつも割れる", n: p.flake.n, why: `同じ答え ${p.flake.same}/${p.flake.n}` });
  }
  return out.sort((a, b) => (a.kind === b.kind ? b.n - a.n : a.kind === "いつも落ちる" ? -1 : 1));
}
/** 晩の最初に積む基準の問題（試験で測るスイッチの効く問題・守りのうち、夜の基準に無い物・いつも落ちる問題は除く・最大 max） */
export function autoBaselineIds(rows: readonly FoundationRow[], flags: readonly ProblemFlag[], max = 30): string[] {
  const skip = new Set(flags.filter((f) => f.kind === "いつも落ちる").map((f) => f.id));
  const want = new Map<string, number>();
  for (const r of rows) if (!r.notExam && r.effN >= 2) for (const id of r.noBase) if (!skip.has(id)) want.set(id, (want.get(id) ?? 0) + 1);
  return [...want.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, max).map(([id]) => id);
}
export const autoBaselineOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}) => (env.EXAM_AUTO_BASELINE ?? "").trim().toLowerCase() === "on";
/** 朝の1枚の行（純関数） */
export function foundationMorningLines(rows: readonly FoundationRow[], flags: readonly ProblemFlag[], builtAt: string): string[] {
  const ex = rows.filter((r) => !r.notExam);
  const effLow = ex.filter((r) => r.effN < 2).length, noBase = ex.filter((r) => r.effN >= 2 && r.noBase.length).length, noGuard = ex.filter((r) => r.effN >= 2 && !r.guardN).length;
  const cls = new Map<string, number>(); for (const r of ex) if (r.last) cls.set(r.last.cls, (cls.get(r.last.cls) ?? 0) + 1);
  const out = [`- 試験の土台（${builtAt.slice(0, 10)}・スイッチ ${ex.length}）: 効く問題が2問未満のスイッチ ${effLow}・基準なし ${noBase}・守りなし ${noGuard}｜前の回 ${[...cls.entries()].map(([k, v]) => `${k} ${v}`).join("・") || "なし"}`];
  const lb = ex.filter((r) => r.lessonBack && r.lessonBack.misses > 0); const lm = lb.reduce((a, r) => a + r.lessonBack!.misses, 0), ld = lb.reduce((a, r) => a + r.lessonBack!.drafted, 0);
  if (lm) out.push(`  - 試験の外れ→統括の学び: 確かな悪化 ${lm}・学びの下書きに返った ${ld}（スイッチ ${lb.length}・shadow＝本番は読まない）`);
  const af = flags.filter((f) => f.kind === "いつも落ちる"), sp = flags.filter((f) => f.kind === "いつも割れる");
  if (af.length || sp.length) out.push(`  - 比べから外す候補（決めるのは統括役）: いつも落ちる ${af.length}（${af.slice(0, 6).map((f) => `${f.id} ${f.n}回`).join("・")}）・いつも割れる ${sp.length}（${sp.slice(0, 6).map((f) => `${f.id} ${f.why}`).join("・")}）`);
  return out;
}

// ─── 2026-11-29 作業員L（竹内さん「時間かかっている所をブレインと連携して質高く効率よくできないか」）: 次の晩の組を表から自動で選ぶ（EXAM_AUTO_QUEUE・既定 off）───
//   選ぶ: 試験で測るスイッチ・効く問題2問以上・効く問題と守りが全部 夜の基準にある・前の回から24時間より後（24時間の関所）・見込みの $ の合計が上限（既定 $8）の内。
//   並び: 効く問題の多い順。積む時は exam-conductor --add に EXAM_ROOM_GATE=on を渡す＝本番の余地0の組は積む前の関所で止まる（#684）。値打ちの余地はそこで決まる
export const autoQueueOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}) => (env.EXAM_AUTO_QUEUE ?? "").trim().toLowerCase() === "on";
// 2026-11-29 作業員L（竹内さん 11/29「スイッチも連携できる部分はちゃんと連携していく」）: partners＝同じ組で on にする相手（scripts/lib/switch-links.ts・SWITCH_LINK_COMBO=on の時だけ渡す）
export type AutoPick = { sw: string; ids: string[]; guards: string[]; usd: number; partners?: string[] };
export function autoQueuePicks(rows: readonly FoundationRow[], unitUsdOf: (id: string) => number, nowMs: number, o: { capUsd?: number; repeat?: number; maxEff?: number; maxGuard?: number; partnersOf?: (sw: string) => string[] } = {}): AutoPick[] {
  const cap = o.capUsd ?? 8, rep = o.repeat ?? 2, maxEff = o.maxEff ?? 8, maxGuard = o.maxGuard ?? 4;
  const cands = rows.filter((r) => !r.notExam && r.effN >= 2 && !r.noBase.length && (!r.last || nowMs - Date.parse(r.last.at) > 24 * 3_600_000))
    .sort((a, b) => b.effN - a.effN || a.sw.localeCompare(b.sw));
  const out: AutoPick[] = []; let sum = 0;
  for (const r of cands) {
    const ids = r.eff.slice(0, maxEff), guards = r.guards.slice(0, maxGuard);
    const usd = Math.round([...ids, ...guards].reduce((a, id) => a + unitUsdOf(id), 0) * rep * 1000) / 1000; // 基準はある＝on の側だけ
    if (sum + usd > cap) continue;
    sum += usd;
    const partners = o.partnersOf?.(r.sw) ?? [];
    out.push({ sw: r.sw, ids, guards, usd, ...(partners.length ? { partners } : {}) });
  }
  return out;
}
