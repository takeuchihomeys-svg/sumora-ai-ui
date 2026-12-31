// scripts/lib/exam-report-matmiss.ts — brain-exam の --report／--baseline の比べで、材料（鍵が要る読み）が欠けた問題を比べない守り（純関数）
//
// 2026-12-27 作業員W2（台帳 #1698・統括役 12/27 6時台の急ぎの頼み 1）:
//   ・なぜ: 組の試験で最初に流れた1本だけ、鍵が要る読み（近い竹内さんの番 match_conductor_focus・番の形 conductor_turn_vectors・書き方の例 takeuchi_compose_examples）が欠ける
//     （頼みはその写しの日にその問題が初めて流れた時にでき、解いた後に流れた脚だけ材料が揃う・scripts/lib/exam-near-prep.ts）。
//     本物の外れの表（realmiss-compare.matMissWhyOf）は片方でも欠けた問題を比べないが、brain-exam の --report／--baseline は <label>.matmiss.json を読まなかった
//     ＝後に流れた脚が良く見える比べになっていた（exam-night の results 12/24 から 25本: rt-main-1224-m 120回/51問・shd1226-off 45/5問・spco-off-1227 42/7問）。
//   ・決まり（matMissWhyOf と同じ）: どちらかの脚の matmiss.json でその問題の鍵が要る読みが欠けていたら（byProblem が 0 より大きい・"?" は数えない）、
//     合格の前→今・良くなった・悪くなったに数えず、⚠ と数を出す。
//   ・古い回で matmiss.json が無い時: ⚠「欠けの記録なし」だけ出して外さない。行の matGap（2026-12-02 から）は数だけ参考に出す
//     （同時に流した回は隣の問題の欠けも入る＝shd1226-off は行の和 78 回・ファイル 45 回。外す元には使わない）。
//   ・続きの回: 同じ label の続き（途中で止めて続きから）は matmiss.json を最後の回の分で上書きしていた＝前の回の欠けが消える。
//     brain-exam は続きの回の始めに前の分を読み、mergeMatMiss で足して書く（新しく始めた回は足さない）。
//   ・止める: EXAM_REPORT_MATMISS=off（今までの比べ・行も出さない）。
//   ・係（exam-conductor の summarize）が読む形（悪くなった N・良くなった N・合格 前 X → 今 Y）に当たる行は作らない（試験で止める）。

type Env = Record<string, string | undefined>;

/** 1つの回の材料の欠け。has＝matmiss.json があった（見分けられる）・ids＝欠けた問題・rowGapIds＝行の matGap が 0 より大きい問題（参考だけ） */
export type RunMatMiss = { has: boolean; ids: Set<string>; rowGapIds: Set<string> };
export type MatMissSide = "now" | "base" | "both";
export type ReportMatMissGuard = { excluded: Set<string>; sideOf: Map<string, MatMissSide>; counts: Record<MatMissSide, number>; lines: string[] };
/** byProblemName（2026-12-27 #1698 頼み5）: 問題ごとの欠けた読みの名（id→名→回）。空の時は持たない（今までの形のまま） */
export type MatMissCounts = { skip: number; keyed: Record<string, number>; byProblem: Record<string, number>; byProblemName?: Record<string, Record<string, number>>; merged?: number };

export const REPORT_MAT_MISS_HEAD = "材料が欠けて比べなかった問題";
export const REPORT_MAT_MISS_NO_RECORD = "欠けの記録なし";

export function reportMatMissOn(env: Env = process.env): boolean {
  return String(env.EXAM_REPORT_MATMISS ?? "").trim().toLowerCase() !== "off";
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const posCounts = (x: unknown, o: { dropUnknown?: boolean } = {}): Record<string, number> => {
  const out: Record<string, number> = {};
  if (!isObj(x)) return out;
  for (const [k, n] of Object.entries(x)) { const v = Number(n); if (k && !(o.dropUnknown && k === "?") && Number.isFinite(v) && v > 0) out[k] = v; }
  return out;
};

/**
 * 1つの回の欠け（純関数）。file は <label>.matmiss.json を JSON で読んだ物（無い・読めない・形が違う＝null）、rows は同じ label の結果の行（参考の数だけに使う）。
 *   ファイルが無い回は has=false・ids は空（外さない）
 */
export function runMatMissOf(file: unknown, rows: ReadonlyArray<unknown> | null | undefined): RunMatMiss {
  const rowGapIds = new Set<string>();
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!isObj(r) || typeof r.id !== "string" || !r.id) continue;
    const g = Number(r.matGap);
    if (Number.isFinite(g) && g > 0) rowGapIds.add(r.id);
  }
  const has = isObj(file);
  const ids = new Set<string>(has ? Object.keys(posCounts((file as Record<string, unknown>).byProblem, { dropUnknown: true })) : []);
  return { has, ids, rowGapIds };
}

/** 続きの回の前の分を今の回の分に足す（純関数）。prev は続きの回の始めに読んだ前の matmiss.json（新しく始めた回・読めない＝null）。数でない・0 以下は捨てる */
export function mergeMatMiss(prev: unknown, cur: { skip?: unknown; keyed?: unknown; byProblem?: unknown; byProblemName?: unknown }): MatMissCounts {
  const add = (a: Record<string, number>, b: Record<string, number>) => { const o = { ...a }; for (const [k, v] of Object.entries(b)) o[k] = (o[k] ?? 0) + v; return o; };
  const num = (x: unknown) => { const v = Number(x); return Number.isFinite(v) && v > 0 ? v : 0; };
  // 問題ごとの読みの名（2026-12-27 #1698 頼み5）: 形の違う物は捨てる・空になった問題は持たない・全部空なら欄ごと持たない
  const nested = (x: unknown): Record<string, Record<string, number>> => { const o: Record<string, Record<string, number>> = {}; if (isObj(x)) for (const [k, m] of Object.entries(x)) { const c = posCounts(m); if (k && Object.keys(c).length) o[k] = c; } return o; };
  const addNested = (a: Record<string, Record<string, number>>, b: Record<string, Record<string, number>>) => { const o: Record<string, Record<string, number>> = { ...a }; for (const [k, m] of Object.entries(b)) o[k] = add(o[k] ?? {}, m); return o; };
  const withNames = (c: MatMissCounts, n: Record<string, Record<string, number>>): MatMissCounts => (Object.keys(n).length ? { ...c, byProblemName: n } : c);
  const now: MatMissCounts = { skip: num(cur.skip), keyed: posCounts(cur.keyed), byProblem: posCounts(cur.byProblem) };
  const nowNames = nested(cur.byProblemName);
  if (!isObj(prev)) return withNames(now, nowNames);
  return withNames({ skip: now.skip + num(prev.skip), keyed: add(posCounts(prev.keyed), now.keyed), byProblem: add(posCounts(prev.byProblem), now.byProblem), merged: (num(prev.merged) || 1) + 1 }, addNested(nested(prev.byProblemName), nowNames));
}

const idsText = (xs: readonly string[], max = 30): string => (xs.length > max ? `${xs.slice(0, max).join(",")}…ほか ${xs.length - max}` : xs.join(","));

/**
 * 比べの守り（純関数）。compared は両方の脚で解いた問題（外す前）。片方でも欠けた問題を外し、⚠ の行を作る。
 *   now＝今（--report の label）・base＝前（--baseline）。記録なしの脚は外さず ⚠「欠けの記録なし」だけ（記録のある脚の欠けは外す）
 */
export function reportMatMissGuard(o: { now: RunMatMiss; base: RunMatMiss; nowLabel: string; baseLabel: string; compared: ReadonlyArray<string> }): ReportMatMissGuard {
  const excluded = new Set<string>();
  const sideOf = new Map<string, MatMissSide>();
  const counts: Record<MatMissSide, number> = { now: 0, base: 0, both: 0 };
  const compared = [...new Set(o.compared.filter((x) => typeof x === "string" && x))];
  for (const id of compared) {
    const a = o.now.has && o.now.ids.has(id), b = o.base.has && o.base.ids.has(id);
    if (!a && !b) continue;
    const s: MatMissSide = a && b ? "both" : a ? "now" : "base";
    excluded.add(id); sideOf.set(id, s); counts[s]++;
  }
  const lines: string[] = [];
  if (excluded.size) {
    lines.push(`  ⚠ ${REPORT_MAT_MISS_HEAD} ${excluded.size}（片方でも鍵が要る読みの控えが無かった＝合格の前→今・良くなった・悪くなったに数えない・今だけ ${counts.now}・前だけ ${counts.base}・両方 ${counts.both}）: ${idsText([...excluded])}`);
  }
  for (const [who, lb, r] of [["今", o.nowLabel, o.now], ["前", o.baseLabel, o.base]] as const) {
    if (r.has) continue;
    const gap = compared.filter((id) => r.rowGapIds.has(id)).length;
    lines.push(`  ⚠ ${REPORT_MAT_MISS_NO_RECORD}（${who} ${lb} の matmiss.json が無い＝材料の欠けを見分けられない・外していない${gap ? `・行の印 matGap では比べた問題のうち ${gap}問に欠け（参考・同時に流した回は隣の問題の欠けも入る）` : ""}）`);
  }
  return { excluded, sideOf, counts, lines };
}
