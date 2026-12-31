// scripts/lib/read-step-report.ts — ② の形の3案（台帳 #2064・BRAIN_READ_INTAKE 案1／BRAIN_READ_FIRST 案2／BRAIN_READ_ORDER 案3）を試験の答案で案ごとに数える（純関数・LLM 0・DB 0）
// 2026-12-29 作業員W1（統括役 12/29 17:56「試験の報告で ② の届く・使う・反映が案ごとに出るように（read_first と同じ考え）」・
//   18時台「audit-read-step の報告に、案1 で入口の答えを待った秒（中央と95%）と、上限の秒で合流した数を出してください。手を足すとブレインの時間切れが増えるおそれ」）:
//   読むのは答案の brain.flow_marks の rfs（案|印|② の読みの駅|決まりの駅・brain-read-first.readFirstDigestOf）と rft（② に足した ms）・brain.material_marks の案の印だけ。
//   届く＝印 1・3（② の読みが一手の呼び出しに届いた）／使う＝印 3（② の読みの駅が決まりの駅と違い、読みの駅で指標を引いた・案3 は駅の読みだけ）／
//   合流＝印 2（訳つき・案1 の上限の秒で合流＝intake_timeout）／反映＝同じ問題・同じ回の off との対で一手（最終の AIX・返信は ""）が動いた・合否が良くなった／悪くなった。
//   出すのは数と駅の id だけ（本文・お客様の言葉は出さない）
// 2026-12-29 作業員W1（統括役 12/29 20時台「audit-read-step の --spec（② の読みの駅の当たり）も作ってよい・晩1 の採点の前まで」）:
//   ② の読みの駅と決まりの駅を、それぞれ問題の駅（spec.json の station）と比べる（readStationReport）。同じ番で両方を比べる＝読みが決まりより当たるか。
//   spec から読むのは id と station の字だけ（会話の id・本文の欄は読まない）。駅の無い問題・② の印の無い答案は数えない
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

/** 問題の駅（spec.json の配列の id → station の字）。読むのは id と station だけ（ほかの欄は読まない）・駅が字でない問題は入れない */
export function specStationMapOf(spec: unknown): Map<string, string> {
  const m = new Map<string, string>();
  if (!Array.isArray(spec)) return m;
  for (const p of spec) {
    if (!p || typeof p !== "object") continue;
    const { id, station } = p as { id?: unknown; station?: unknown };
    if (typeof id === "string" && id && typeof station === "string" && station.trim()) m.set(id, station.trim());
  }
  return m;
}
/** 組の番号の付いた id（audit-read-step が対にするために付ける「0:q123」）から問題の id */
export const problemIdOf = (id: unknown): string => String(id ?? "").replace(/^\d+:/, "");

export type ReadStationRow = {
  plan: string; ja: string;
  /** 問題の駅がある答案（② の印のある番だけ） */
  n: number;
  /** ② の読みの駅がある番／その内の当たり */
  readN: number; readHit: number;
  /** 決まりの駅がある番／その内の当たり */
  ruleN: number; ruleHit: number;
  /** 読みと決まりの両方がある番／読みだけ当たり／決まりだけ当たり／両方当たり／両方外れ */
  both: number; readOnly: number; ruleOnly: number; bothHit: number; bothMiss: number;
  /** 読みの外れ（「問題の駅→読みの駅」・多い順・上位3） */
  readMiss: Array<[string, number]>;
};
/** 案ごとの ② の読みの駅の当たり（stationOf＝答案の問題の駅・無ければ null） */
export function readStationReport(onRows: readonly ExamRow[], stationOf: (r: ExamRow) => string | null): ReadStationRow[] {
  const by = new Map<string, Array<{ s: RfsParsed; want: string }>>();
  for (const r of onRows) {
    const s = readStepOf(r);
    const want = s ? stationOf(r) : null;
    if (!s || !want) continue;
    const a = by.get(s.plan) ?? [];
    a.push({ s, want });
    by.set(s.plan, a);
  }
  const order = [...READ_PLANS.map((p) => p.id as string), ...[...by.keys()].filter((k) => !READ_PLANS.some((p) => p.id === k)).sort()];
  const out: ReadStationRow[] = [];
  for (const plan of order) {
    const xs = by.get(plan);
    if (!xs?.length) continue;
    const row: ReadStationRow = {
      plan, ja: READ_PLANS.find((p) => p.id === plan)?.ja ?? "2つ以上 on（今の1回）",
      n: xs.length, readN: 0, readHit: 0, ruleN: 0, ruleHit: 0, both: 0, readOnly: 0, ruleOnly: 0, bothHit: 0, bothMiss: 0, readMiss: [],
    };
    const miss: string[] = [];
    for (const { s, want } of xs) {
      const rd = s.read !== null ? s.read === want : null;
      const ru = s.rule !== null ? s.rule === want : null;
      if (rd !== null) { row.readN++; if (rd) row.readHit++; else miss.push(`${want}→${s.read}`); }
      if (ru !== null) { row.ruleN++; if (ru) row.ruleHit++; }
      if (rd === null || ru === null) continue;
      row.both++;
      if (rd && ru) row.bothHit++;
      else if (rd) row.readOnly++;
      else if (ru) row.ruleOnly++;
      else row.bothMiss++;
    }
    row.readMiss = countTop(miss, 3);
    out.push(row);
  }
  return out;
}
/** 人が読む表（数と駅の id だけ） */
export function readStationLines(rows: readonly ReadStationRow[]): string[] {
  const L = [
    "## ② の読みの駅の当たり（問題の駅＝spec の station）",
    "- 問題の駅がある on の答案だけ数える（② の印のある番・合流の番も読みの駅があれば数える）。読み＝rfs の ② の読みの駅／決まり＝rfs の決まりの駅（off の脚と同じ作りの駅）",
    "- 両方ある番で「読みだけ当たり」が「決まりだけ当たり」より多ければ、② の読みが決まりより当たっている",
    "",
    "| 案 | 問題の駅がある行 | 読みの当たり | 決まりの当たり | 両方ある番 | 読みだけ当たり | 決まりだけ当たり | 両方当たり | 両方外れ | 読みの外れ（問題の駅→読みの駅・多い順） |",
    "|---|---|---|---|---|---|---|---|---|---|",
  ];
  for (const r of rows) {
    L.push(`| ${r.plan} ${r.ja} | ${r.n} | ${r.readHit}/${r.readN}（${pct(r.readHit, r.readN)}） | ${r.ruleHit}/${r.ruleN}（${pct(r.ruleHit, r.ruleN)}） | ${r.both} | ${r.readOnly} | ${r.ruleOnly} | ${r.bothHit} | ${r.bothMiss} | ${r.readMiss.map(([k, n]) => `${k} ${n}`).join("・") || "-"} |`);
  }
  if (!rows.length) L.push("| （問題の駅と ② の印のある答案が無い） | 0 | - | - | - | - | - | - | - | - |");
  return L;
}
