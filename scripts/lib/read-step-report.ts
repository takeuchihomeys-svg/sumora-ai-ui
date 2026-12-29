// scripts/lib/read-step-report.ts — ② の形の3案（台帳 #2064・BRAIN_READ_INTAKE 案1／BRAIN_READ_FIRST 案2／BRAIN_READ_ORDER 案3）を試験の答案で案ごとに数える（純関数・LLM 0・DB 0）
// 2026-12-29 作業員W1（統括役 12/29 17:56「試験の報告で ② の届く・使う・反映が案ごとに出るように（read_first と同じ考え）」・
//   18時台「audit-read-step の報告に、案1 で入口の答えを待った秒（中央と95%）と、上限の秒で合流した数を出してください。手を足すとブレインの時間切れが増えるおそれ」）:
//   読むのは答案の brain.flow_marks の rfs（案|印|② の読みの駅|決まりの駅・brain-read-first.readFirstDigestOf）と rft（② に足した ms）・brain.material_marks の案の印だけ。
//   届く＝印 1・3（② の読みが一手の呼び出しに届いた）／使う＝印 3（② の読みの駅が決まりの駅と違い、読みの駅で指標を引いた・案3 は駅の読みだけ）／
//   合流＝印 2（訳つき・案1 の上限の秒で合流＝intake_timeout）／反映＝同じ問題・同じ回の off との対で一手（最終の AIX・返信は ""）が動いた・合否が良くなった／悪くなった。
//   出すのは数と駅の id だけ（本文・お客様の言葉は出さない）
import { READ_PLANS } from "../../app/lib/brain-read-first";
import { READ_INTAKE_WAIT_MS } from "../../app/lib/read-intake";
import { examDigestOf, examRowKey, examVerdictOf, type ExamRow } from "./exam-part-reach";

export type RfsParsed = { plan: string; mark: 1 | 2 | 3; why: string | null; read: string | null; rule: string | null };
/** rfs の1語を読む（形が違えば null） */
export function parseRfs(s: unknown): RfsParsed | null {
  if (typeof s !== "string") return null;
  const parts = s.split("|");
  if (parts.length !== 4 || !parts[0]) return null;
  const [plan, m, read, rule] = parts;
  const mark = m === "1" ? 1 : m === "3" ? 3 : m === "2" || m.startsWith("2:") ? 2 : null;
  if (!mark) return null;
  return { plan, mark, why: mark === 2 && m.startsWith("2:") ? m.slice(2) || null : null, read: read && read !== "-" ? read : null, rule: rule && rule !== "-" ? rule : null };
}
const flowOf = (r: ExamRow): Record<string, unknown> => {
  const f = (r.brain ?? {}).flow_marks;
  return f && typeof f === "object" && !Array.isArray(f) ? (f as Record<string, unknown>) : {};
};
/** 答案の ② の記録（rfs が無い番は null） */
export function readStepOf(r: ExamRow): (RfsParsed & { ms: number | null }) | null {
  const f = flowOf(r);
  const p = parseRfs(f.rfs);
  if (!p) return null;
  const ms = typeof f.rft === "string" && /^\d+$/.test(f.rft) ? Number(f.rft) : null;
  return { ...p, ms };
}

/** 近い順位の分位（並べた数の p の所・無ければ null） */
export function quantileOf(xs: readonly number[], p: number): number | null {
  if (!xs.length) return null;
  const a = [...xs].sort((x, y) => x - y);
  return a[Math.min(a.length - 1, Math.max(0, Math.ceil(p * a.length) - 1))];
}

export type ReadStepRow = {
  plan: string; ja: string;
  /** ② の on の脚が走った答案（rfs がその案の行） */
  rows: number; reached: number; diff: number; merged: number;
  /** 合流の訳（多い順） */
  why: Array<[string, number]>;
  /** 届いた番の ② の読みの駅（多い順・上位3） */
  stations: Array<[string, number]>;
  /** ② に足した ms（rft・案1＝入口の答えを待った・案2＝1回目） */
  ms: { n: number; p50: number | null; p95: number | null; max: number | null };
  /** 案1: 上限（READ_INTAKE_WAIT_MS）で合流した数 */
  capMerged: number;
  /** off との対 */
  pairs: number; moved: number; better: number; worse: number; movedDiff: number;
};
export type ReadStepReport = { onRows: number; offRows: number; noMark: number; rows: ReadStepRow[] };

const countTop = (xs: readonly string[], n = Infinity): Array<[string, number]> => {
  const m = new Map<string, number>();
  for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n);
};

/** 案ごとの数（on の答案と、あれば off の答案＝同じ問題・同じ回で対にする） */
export function readStepReport(onRows: readonly ExamRow[], offRows: readonly ExamRow[] = []): ReadStepReport {
  const off = new Map(offRows.map((r) => [examRowKey(r), r]));
  const by = new Map<string, Array<{ r: ExamRow; s: RfsParsed & { ms: number | null } }>>();
  let noMark = 0;
  for (const r of onRows) {
    const s = readStepOf(r);
    if (!s) { noMark++; continue; }
    const a = by.get(s.plan) ?? [];
    a.push({ r, s });
    by.set(s.plan, a);
  }
  const order = [...READ_PLANS.map((p) => p.id as string), ...[...by.keys()].filter((k) => !READ_PLANS.some((p) => p.id === k)).sort()];
  const rows: ReadStepRow[] = [];
  for (const plan of order) {
    const xs = by.get(plan);
    if (!xs?.length) continue;
    const ms = xs.map((x) => x.s.ms).filter((v): v is number => v !== null);
    const row: ReadStepRow = {
      plan, ja: READ_PLANS.find((p) => p.id === plan)?.ja ?? "2つ以上 on（今の1回）",
      rows: xs.length, reached: xs.filter((x) => x.s.mark !== 2).length, diff: xs.filter((x) => x.s.mark === 3).length, merged: xs.filter((x) => x.s.mark === 2).length,
      why: countTop(xs.filter((x) => x.s.mark === 2).map((x) => x.s.why ?? "?")),
      stations: countTop(xs.filter((x) => x.s.mark !== 2).map((x) => x.s.read ?? "-"), 3),
      ms: { n: ms.length, p50: quantileOf(ms, 0.5), p95: quantileOf(ms, 0.95), max: ms.length ? Math.max(...ms) : null },
      capMerged: xs.filter((x) => x.s.mark === 2 && x.s.why === "intake_timeout").length,
      pairs: 0, moved: 0, better: 0, worse: 0, movedDiff: 0,
    };
    for (const { r, s } of xs) {
      const o = off.get(examRowKey(r));
      if (!o) continue;
      row.pairs++;
      const mv = String(examDigestOf(r).aix) !== String(examDigestOf(o).aix);
      if (mv) { row.moved++; if (s.mark === 3) row.movedDiff++; }
      const a = examVerdictOf(o), b = examVerdictOf(r);
      if (a === "different" && b === "same") row.better++;
      if (a === "same" && b === "different") row.worse++;
    }
    rows.push(row);
  }
  return { onRows: onRows.length, offRows: offRows.length, noMark, rows };
}

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "-");
const sec = (ms: number | null) => (ms === null ? "-" : (ms / 1000).toFixed(1));
/** 人が読む表（数と駅の id だけ） */
export function readStepLines(rep: ReadStepReport, title: string): string[] {
  const L = [
    `## ② の形の比べ（${title}）`,
    `- on の答案 ${rep.onRows}行・off の答案 ${rep.offRows}行・② の印の無い答案 ${rep.noMark}行（全体の層・入口が回らない番・スイッチが off の答案）`,
    `- 届く＝印 1・3（② の読みが一手の呼び出しに届いた）／使う＝印 3（② の読みの駅が決まりの駅と違った）／合流＝印 2（今の1回）／反映＝off との対で一手が動いた・合否`,
    "",
    "| 案 | 行 | 届く（1・3） | 使う（3） | 合流（2） | 合流の訳（多い順） | ② に足した秒 中央／95%／最大（件） | 上限で合流 | 読みの駅（多い順） | 対 | 一手が動いた（うち 3） | 良くなった | 悪くなった |",
    "|---|---|---|---|---|---|---|---|---|---|---|---|---|",
  ];
  for (const r of rep.rows) {
    L.push(`| ${r.plan} ${r.ja} | ${r.rows} | ${r.reached}（${pct(r.reached, r.rows)}） | ${r.diff} | ${r.merged} | ${r.why.map(([k, n]) => `${k} ${n}`).join("・") || "-"} | ${sec(r.ms.p50)}／${sec(r.ms.p95)}／${sec(r.ms.max)}（${r.ms.n}） | ${r.plan === "p1" ? `${r.capMerged}（上限 ${sec(READ_INTAKE_WAIT_MS)}秒）` : "-"} | ${r.stations.map(([k, n]) => `${k} ${n}`).join("・") || "-"} | ${r.pairs} | ${r.moved}（${r.movedDiff}） | ${r.better} | ${r.worse} |`);
  }
  if (!rep.rows.length) L.push("| （② の印のある答案が無い） | 0 | - | - | - | - | - | - | - | - | - | - | - |");
  return L;
}
