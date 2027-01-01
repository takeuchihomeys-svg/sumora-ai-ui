// scripts/lib/aix-text-effect.ts — AIX の文の試験（exam-aix-text）の結果から、AIX の道の書き手の部品ごとに「同じ問題の off/on」の効きを数える（純関数・LLM 0・DB 0）
//
// 2027-01-02 作業員W2（台帳 #2253 の6歩目 Q3・統括役の決め ア「8本の aix の道の書き手の部品を AIX の文の試験の結果につなぐ（問題を大きくするのも含む）」）:
//   見つけた所: on にする前の関所（scripts/lib/on-ready.ts）の ① は、ブレインの試験（scripts/brain-exam）の問題と結果だけを見ていた。
//     AIX の道の書き手の部品（scripts/lib/writer-marks-table.ts の path "aix"・AIX_SECOND_LEAN など）は、ブレインの試験では文を作らない＝印が立たず、
//     8本とも ① が「効く問題の当て先が無い」で止まっていた。効きを測れる所は AIX の文の試験（竹内さんが送った AIX の通が正解）だけ。
//   理解の書面（決まり8）:
//     ①形＝合流（ブレインの試験の当て先・効き と AIX の文の試験の当て先・効き を、1つの ① に）。AIX の文の試験の側は順に行う手
//       （結果の回を読む → その部品が on の回ごとに、ほかのスイッチが同じで部品だけ off の回を探す → 同じ問題（id と中身の hash）を比べる → 印の立った問題だけ数える）
//     ②前提: 入口＝<exam-cache>/aix-text-exam/results/*.json（meta.switches・meta.snap・meta.at・rows の id・hash・score.pass・err・writerMarks）。
//       出口＝当て先（印が立った問題）と効きの字（SwitchEffectV と同じ字）。例外＝印を取っていない古い回（12/06 より前は rows に writerMarks の欄が無い）は比べない／
//       写し（--snap）の回と写し無しの回は入力が違う＝組にしない／答えの無い行（err・score 無し）は数えない／窓の外の古い回は数えない（今のコードを古い版で決めない）。
//     ③入れ物: on-ready の ① は「効く問題の id・竹内さんの正解の id・正解の時点のずれ・効きの字」を受け取る＝AIX の文の問題は id に頭 "aix-text:" を付けて渡す。
//       正解は作る時（scripts/exam-aix-text-build.ts・audit-r9s2-aix-cases・audit-r11-aix-second-cases）に messages.staff_writer='takeuchi' だけにしてある＝竹内さんの正解。
//       正解は押した時に送った文＝お客様の次の通の後の返しにならない形（時点のずれ 0 として渡す）。
//     ④言い直し: 「その部品が on の AIX の文の試験の回と、ほかが同じで部品だけ off の回を、同じ問題どうしで比べる。部品の印が立った問題で、off 不合格→on 合格を良く、
//       off 合格→on 不合格を悪くと数え、悪くが0で良くが1以上なら効きあり・悪くが良くより多ければ効きの外れ・それ以外はどちらとも。印が立った問題が0なら届いていない」。
//   私の解釈（統括役が決め直せる）: 良く／悪くは合否の入れ替わりだけ（点の上下は揺れが大きい＝compareRows の flip と同じ）・窓は14日（全部 on の組と同じ）。
// 試験: scripts/lib/__tests__/aix-text-effect.test.ts
import type { SwitchEffectV } from "./on-ready";

export type AixTextRowLite = { id: string; hash?: string | null; err?: unknown; score?: { pass?: boolean | null } | null; writerMarks?: Record<string, number> | null };
export type AixTextRunLite = { label: string; at: string; snap: boolean; switches: ReadonlyArray<readonly [string, string]>; rows: readonly AixTextRowLite[] };
export type AixTextEffect = {
  sw: string; mark: string;
  /** 窓の中で部品が on の回・そのうち印を取っている回 */
  onRuns: number; onRunsWithMarks: number;
  /** 比べた組（on の回×off の回） */
  pairs: number;
  /** 印が立った問題（on の回のどれかで）＝当て先 */
  touched: string[];
  /** 組で比べた問題のうち印が立った問題・良く・悪く */
  compared: string[]; better: string[]; worse: string[];
  verdict: SwitchEffectV | null; why: string;
};

export const AIX_TEXT_EFFECT_WINDOW_DAYS = 14;
export const AIX_TEXT_ID_PREFIX = "aix-text:";
const isOn = (v: string | undefined | null) => !!v && !/^(?:off|0|false|\(unset\))$/i.test(String(v).trim());
const restKey = (sws: ReadonlyArray<readonly [string, string]>, sw: string) =>
  sws.filter(([k, v]) => k !== sw && isOn(v)).map(([k, v]) => `${k}=${String(v).trim().toLowerCase()}`).sort().join("|");
const rowKey = (r: AixTextRowLite) => `${r.id}|${r.hash ?? ""}`;
const usable = (r: AixTextRowLite | undefined): r is AixTextRowLite => !!r && !r.err && !!r.score && typeof r.score.pass === "boolean";
/** その回が書き手の印を取っているか（12/06 より前の回は rows に writerMarks の欄が無い） */
export const runHasMarks = (r: Pick<AixTextRunLite, "rows">) => r.rows.some((x) => x.writerMarks != null);

/** 1つの部品の効き（純） */
export function aixTextEffectOf(runs: readonly AixTextRunLite[], sw: string, mark: string, o: { nowMs: number; windowDays?: number }): AixTextEffect {
  const since = o.nowMs - (o.windowDays ?? AIX_TEXT_EFFECT_WINDOW_DAYS) * 86_400_000;
  const inWin = runs.filter((r) => Date.parse(r.at) >= since);
  const valOf = (r: AixTextRunLite) => r.switches.find(([k]) => k === sw)?.[1];
  const ons = inWin.filter((r) => isOn(valOf(r)));
  const onsM = ons.filter(runHasMarks);
  const touched = new Set<string>();
  for (const r of onsM) for (const x of r.rows) if (Number(x.writerMarks?.[mark] ?? 0) > 0) touched.add(x.id);
  let pairs = 0;
  const net = new Map<string, number>();
  for (const on of onsM) {
    const rest = restKey(on.switches, sw);
    const onRows = new Map(on.rows.map((x) => [rowKey(x), x]));
    for (const off of inWin) {
      if (off === on || off.snap !== on.snap || isOn(valOf(off)) || restKey(off.switches, sw) !== rest) continue;
      let any = false;
      for (const b of off.rows) {
        const a = onRows.get(rowKey(b));
        if (!usable(a) || !usable(b)) continue;
        any = true;
        if (!(Number(a.writerMarks?.[mark] ?? 0) > 0)) continue;
        const d = a.score!.pass && !b.score!.pass ? 1 : !a.score!.pass && b.score!.pass ? -1 : 0;
        net.set(a.id, (net.get(a.id) ?? 0) + d);
      }
      if (any) pairs++;
    }
  }
  const compared = [...net.keys()].sort();
  const better = compared.filter((id) => net.get(id)! > 0), worse = compared.filter((id) => net.get(id)! < 0);
  const base = { sw, mark, onRuns: ons.length, onRunsWithMarks: onsM.length, pairs, touched: [...touched].sort(), compared, better, worse };
  if (!ons.length) return { ...base, verdict: null, why: "窓の中に部品が on の回が無い" };
  if (!onsM.length) return { ...base, verdict: null, why: "on の回が印を取っていない（古い回だけ）" };
  if (!pairs) return { ...base, verdict: null, why: "ほかのスイッチが同じで部品だけ off の回が無い（組が作れない）" };
  if (!compared.length) return { ...base, verdict: "届いていない", why: `組 ${pairs} で印が立った問題が0` };
  if (worse.length > better.length) return { ...base, verdict: "効きの外れ", why: `印の問題 ${compared.length}: 良く ${better.length}・悪く ${worse.length}` };
  if (!worse.length && better.length) return { ...base, verdict: "効きあり", why: `印の問題 ${compared.length}: 良く ${better.length}・悪く 0` };
  return { ...base, verdict: "どちらとも", why: `印の問題 ${compared.length}: 良く ${better.length}・悪く ${worse.length}` };
}

/** 結果の json（exam-aix-text の書く形）を読む形に（純・読めない物は null） */
export function aixTextRunOf(label: string, j: unknown): AixTextRunLite | null {
  const x = j as { meta?: { label?: string; at?: string; snap?: boolean; switches?: Array<[string, string]> }; rows?: AixTextRowLite[] } | null;
  if (!x || !Array.isArray(x.rows) || !x.meta?.at) return null;
  return { label: x.meta.label ?? label, at: x.meta.at, snap: !!x.meta.snap, switches: (x.meta.switches ?? []).filter((p) => Array.isArray(p) && p.length === 2), rows: x.rows };
}
