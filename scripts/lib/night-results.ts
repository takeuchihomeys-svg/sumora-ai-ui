// scripts/lib/night-results.ts — 前の晩の試験の結果を組ごとに決まった計算で読む純関数（2026-11-29 作業員A・竹内さんの決め 11/29「自動で on にしてよい」・統括役の頼み）
//   今朝 作業員A が手でやった読み（a-mil・a-cog・a-route-next の朝の案）を決まった計算にする。scripts/audit-night-results.ts が使う。
//   組の分け: 係の結果の文（verdict）の頭で「悪化0（確かな悪化0）／悪化（確かな悪化 N）／少ない（比べた問題が少ない）／基準なし（比べられない）」、
//     加えて on の側の番に目当ての印（scripts/lib/exam-snapshot-need の SWITCH_TARGET_MARK）が1つも無い組は「届かず」。
//   効いた問題: 目当ての印が付いた問題で、前（off＝main の基準）の過半数が不合格・今（on）の過半数が合格。守りの問題: 組の --only のうち効く問題でない物（今の過半数が合格か）。
//   自動で on の条件（3つ）: ①DeepSeek の組で悪化0 ②効いた問題が1つ以上 ③同じスイッチの Claude の確かめ（LLM_TEST_FINAL_CLAUDE=1）の組も悪化0。
//     対象外: on にしたスイッチが2つ以上の組（どれが効いたか分からない）・AIX の文を変えるスイッチ（AIX_ で始まる・exam-aix-text の組）・段階で読む名簿に無いスイッチ（表に書いても効かない）・竹内さんの確認待ちの行。
import { SWITCH_TARGET_MARK } from "./exam-snapshot-need";

export type Kind = "悪化0" | "悪化" | "少ない" | "基準なし" | "届かず" | "その他";
export type ProbRow = { id: string; pass: boolean; marks: Record<string, unknown> | null };
export type NightGroup = {
  label: string; switch: string; onSwitches: string[]; claude: boolean; at: string; kind: Kind; verdict: string;
  effect: string[]; guardsPass: string[]; guardsFail: string[]; reached: string[]; worse: string[];
  /** 2026-11-29 作業員A（統括役の決め）: 揺れる問題（係の揺れの記録・比べる元が当てにならない問題）の悪化＝判断に使わない */
  worseFlaky: string[];
  /** 2026-12-24 作業員W2（#1606）: 判定で分母から外した「試行で測れない問題」（result の unmeasurable）と、組の --only */
  unmeasurable?: string[]; only?: string[];
};
/** 印の言い換え（目当ての印と同じ部品が付ける別の印・11/29 a-mil の far_move_in_search_now） */
export const MARK_ALIAS: Readonly<Record<string, readonly string[]>> = { ROUTE_MOVE_IN_LATER_SPLIT: ["far_move_in_search_now"] };
const marksOf = (sw: string): string[] => [SWITCH_TARGET_MARK[sw], ...(MARK_ALIAS[sw] ?? [])].filter((x): x is string => !!x);

export function kindOfVerdict(v: string): Kind {
  const s = String(v ?? "");
  if (/^確かな悪化0/.test(s)) return "悪化0";
  if (/^確かな悪化\s*[1-9]/.test(s)) return "悪化";
  if (/^比べた問題が少ない/.test(s)) return "少ない";
  if (/^比べられない/.test(s)) return "基準なし";
  return "その他";
}

/** 問題ごとの過半数の合格（同じ問題の回を束ねる） */
export function majorityPass(rows: readonly ProbRow[]): Map<string, boolean> {
  const by = new Map<string, { ok: number; n: number }>();
  for (const r of rows) { const c = by.get(r.id) ?? { ok: 0, n: 0 }; c.n++; if (r.pass) c.ok++; by.set(r.id, c); }
  return new Map([...by].map(([id, c]) => [id, c.ok * 2 > c.n]));
}

export function readGroup(o: {
  label: string; switch: string; env: Record<string, string>; at: string; verdict: string; worseSure?: string[];
  only: string[]; nowRows: readonly ProbRow[]; baseRows: readonly ProbRow[];
  /** 揺れる問題の id（係の揺れの記録 flaky・base-distrust.json）。この問題の悪化は「揺れ」に分け、効いた問題にも数えない */
  flaky?: ReadonlySet<string>;
  /** 2026-12-24 作業員W2（#1606）: result の unmeasurable（前も今も網の null 等・判定の分母から外した問題） */
  unmeasurable?: readonly string[];
}): NightGroup {
  const onSwitches = Object.entries(o.env).filter(([k, v]) => v === "on" && /^[A-Z][A-Z0-9_]+$/.test(k) && !/^EXAM_|^LLM_/.test(k)).map(([k]) => k);
  const claude = String(o.env.LLM_TEST_FINAL_CLAUDE ?? "") === "1";
  const keys = marksOf(o.switch);
  const reached = [...new Set(o.nowRows.filter((r) => keys.some((k) => r.marks && k in r.marks)).map((r) => r.id))];
  const now = majorityPass(o.nowRows), base = majorityPass(o.baseRows);
  const fl = o.flaky ?? new Set<string>();
  const effect = reached.filter((id) => now.get(id) === true && base.get(id) === false && !fl.has(id));
  const guards = o.only.filter((id) => !effect.includes(id) && now.has(id));
  let kind = kindOfVerdict(o.verdict);
  const worseAll = o.worseSure ?? [];
  const worseFlaky = worseAll.filter((id) => fl.has(id)), worseReal = worseAll.filter((id) => !fl.has(id));
  // 悪化が全部揺れる問題なら、判断は悪化0（揺れは別の欄に残す）＝読みの分け方だけ（係の結果は変えない）
  if (kind === "悪化" && worseAll.length && !worseReal.length) kind = "悪化0";
  if (keys.length && !reached.length && (kind === "悪化0" || kind === "少ない")) kind = "届かず";
  return {
    label: o.label, switch: o.switch, onSwitches, claude, at: o.at, kind, verdict: o.verdict.slice(0, 120), effect,
    guardsPass: guards.filter((id) => now.get(id) === true), guardsFail: guards.filter((id) => now.get(id) === false && !fl.has(id)), reached, worse: worseReal, worseFlaky,
    only: [...o.only], ...(o.unmeasurable?.length ? { unmeasurable: [...o.unmeasurable] } : {}),
  };
}

export type AutoOnDecision = { switch: string; ok: boolean; why: string; groups: string[]; effect: string[] };
/** 3つの条件がそろったスイッチ（純関数）。staged＝段階で読む名簿の名前・pending＝竹内さんの確認待ちのスイッチ */
/** 2026-12-07 作業員L 2代目（竹内さんの決定 KB b250ded1・統括役の頼み 2）: dutyOf を渡すと、受け持ち表に行が無いスイッチは on にしない（段上げの前の関所・scripts/lib/switch-duty-gate.ts） */
export function autoOnCandidates(groups: readonly NightGroup[], o: { staged: ReadonlySet<string>; pending: ReadonlySet<string>; dutyOf?: (sw: string) => { ok: boolean; why: string } }): AutoOnDecision[] {
  const out: AutoOnDecision[] = [];
  for (const sw of [...new Set(groups.map((g) => g.switch))]) {
    const gs = groups.filter((g) => g.switch === sw);
    const ds = gs.filter((g) => !g.claude), cl = gs.filter((g) => g.claude);
    const labels = gs.map((g) => g.label);
    const effect = [...new Set(ds.flatMap((g) => g.effect))];
    const no = (why: string) => out.push({ switch: sw, ok: false, why, groups: labels, effect });
    if (/^AIX_/.test(sw)) { no("AIX の文を変えるスイッチ＝提案タブ・竹内さんの見比べ"); continue; }
    if (o.pending.has(sw)) { no("竹内さんの確認待ち"); continue; }
    if (!o.staged.has(sw)) { no("段階で読む名簿に無い（表に書いても効かない）"); continue; }
    if (ds.some((g) => g.onSwitches.length > 1)) { no("on にしたスイッチが2つ以上の組がある（どれが効いたか分からない）"); continue; }
    if (!ds.length) { no("DeepSeek の組が無い"); continue; }
    if (ds.some((g) => g.kind === "悪化")) { no("悪化の組がある"); continue; }
    if (!ds.some((g) => g.kind === "悪化0")) { no(`悪化0の組が無い（${[...new Set(ds.map((g) => g.kind))].join("・")}）`); continue; }
    if (!effect.length) { no("効いた問題が無い（印の付いた問題で off 不合格→on 合格が0）"); continue; }
    if (!cl.length) { no("Claude の確かめがまだ"); continue; }
    if (!cl.every((g) => g.kind === "悪化0")) { no(`Claude の確かめが悪化0でない（${cl.map((g) => g.kind).join("・")}）`); continue; }
    // 2026-12-24 作業員W2（#1606）: 試行で測れない問題を分母から外した悪化0の組は、その問題が同じスイッチの Claude の確かめで回っていなければ上げない
    const um = [...new Set(ds.filter((g) => g.kind === "悪化0").flatMap((g) => g.unmeasurable ?? []))];
    if (um.length) { const ran = new Set(cl.flatMap((g) => g.only ?? [])); const miss = um.filter((id) => !ran.has(id)); if (miss.length) { no(`試行で測れない問題 ${miss.join(",")} が Claude の確かめに入っていない（網の null の問題は Claude の最後の回で確かめる）`); continue; } }
    const du = o.dutyOf?.(sw);
    if (du && !du.ok) { no(`受け持ち表に行が無い（${du.why}）＝統括が数えない部品は on にしない`); continue; }
    out.push({ switch: sw, ok: true, why: `3つがそろった（悪化0・効いた問題・Claude の確かめ）${du ? `・${du.why}` : ""}`, groups: labels, effect });
  }
  return out;
}

/** 悪化した組で on にしたスイッチが2つ以上なら、1つずつの組の案（次の晩の候補の md の行） */
export function splitPlanLines(g: NightGroup, only: readonly string[]): string[] {
  if (g.kind !== "悪化" || g.onSwitches.length < 2) return [];
  return g.onSwitches.map((sw) => `- ${g.label}-${sw.toLowerCase().replace(/_/g, "-").slice(0, 24)}: --switch=${sw} --env=${sw}=on,EXAM_STOP_EARLY=off --stage=brain --repeat=2 --only=${only.join(",")}（悪化した問題 ${g.worse.join(",") || "—"} を守りに・${g.label} の原因を1つずつ分ける）`);
}

/** 2026-11-29 作業員A（統括役の決め 2・L の試験の土台）: <exam-cache>/exam-foundation.json の flags（いつも落ちる＝6回以上で合格0・いつも割れる）を揺れる問題の元に足す。
 *  毎晩 build-exam-foundation が書く。古い表（at が maxAgeH 時間より前・読めない）は使わない＝昨日より前の印で今夜の悪化を消さない */
export type FoundationFlagLite = { id: string; kind: string; n?: number; why?: string };
export function foundationFlakyIds(json: unknown, nowMs: number, maxAgeH = 20): { ids: Set<string>; fresh: boolean; at: string | null } {
  const j = (json && typeof json === "object" ? json : {}) as { at?: unknown; flags?: unknown };
  const at = typeof j.at === "string" ? j.at : null;
  const t = at ? Date.parse(at) : NaN;
  const fresh = Number.isFinite(t) && nowMs - t >= -3_600_000 && nowMs - t <= maxAgeH * 3_600_000;
  if (!fresh || !Array.isArray(j.flags)) return { ids: new Set(), fresh, at };
  const ids = new Set<string>();
  for (const f of j.flags as FoundationFlagLite[]) if (f && typeof f.id === "string" && (f.kind === "いつも落ちる" || f.kind === "いつも割れる")) ids.add(f.id);
  return { ids, fresh, at };
}
