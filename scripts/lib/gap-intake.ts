// scripts/lib/gap-intake.ts — 穴の集め口（作業員L・2026-11-30・竹内さん 11/30「ここの部分徹底的に強化する」・統括役の最優先・純関数・LLM なし・DB なし）
//   今ある見つけ口の出力（ファイル）を同じ穴の形（gap-types）にそろえる。新しく見つけ口は作らない。
//   集める → 重ねない（台帳・作業員の枝のコミット名と照らす）→ 閉じる（晩ごとの数の履歴）→ 試験の問題の候補（問題の無い穴の実物の番）。
//   今読める見つけ口（11/30）: 試験の外れの下書き（exam-lessons-shadow.json の drafts）・連鎖の型の候補（chain-pattern-candidates.json）・
//   地図の行き止まり（scene-tree の deadEnds.unknown）・AIX の番を返信にした番（route-progress の shadow-aix-as-reply）・台帳の on と本番の食い違い（ledger-on-prod.json）。
//   これから足す口: found_gap（self-improve の addFoundGaps の台帳の行）・土台×場面の表・受け持ち表の抜け（A の dutyCoverageGaps）・約束の一生・統括の判断の外れ（check-conductor）
import { gapKeyOf, mergeGaps, gapCloseVerdictOf, closeByOfSource, type Gap, type GapCause, type GapCloseVerdict } from "./gap-types";

type G0 = Omit<Gap, "key">;
const g = (o: Partial<G0> & Pick<G0, "source" | "cause" | "what" | "count">, day: string): G0 => ({ foundation: null, scene: null, station: null, convs: [], examIds: [], firstSeen: day, lastSeen: day, ...o });

/** 試験の外れの下書き（scripts/exam-lessons-shadow の drafts） */
export function gapsFromExamLessons(j: { drafts?: Array<{ scene?: string | null; expected_act?: string; got_act?: string; miss_kind?: string; dedupe_key?: string; source_conv?: string | null }> } | null, day: string): G0[] {
  const causeOf = (k: string | undefined): GapCause => (k === "scene_misread" || k === "rule_misread" ? "misread" : k === "material_missing" ? "material" : k === "aix_as_reply" ? "aix_turn_as_reply" : "unknown");
  return (j?.drafts ?? []).map((d) => g({ source: "exam_miss", scene: d.scene ?? null, cause: causeOf(d.miss_kind), what: `試験の外れ ${d.expected_act ?? "?"}→${d.got_act ?? "?"}`, count: 1, examIds: [...String(d.dedupe_key ?? "").matchAll(/\b(q\d{3,})\b/g)].map((m) => m[1]), fixSwitch: String(d.dedupe_key ?? "").match(/^exam:([A-Z0-9_]+)/)?.[1] ?? null }, day));
}
/** 連鎖の型の候補（A の audit-chain-patterns --write の added） */
export function gapsFromChain(j: { added?: Array<{ key: string; move: string; n: number }> } | null, day: string): G0[] {
  return (j?.added ?? []).map((a) => g({ source: "chain_gap", cause: "unknown", what: `連鎖の型 ${a.key}→${a.move}`, count: a.n }, day));
}
/** 申込までの地図の行き止まり（scene-tree の deadEnds.unknown「分:xx > yy（n）」） */
export function gapsFromSceneTree(j: { deadEnds?: { unknown?: string[] } } | null, day: string): G0[] {
  return (j?.deadEnds?.unknown ?? []).map((s) => { const m = /^(.*?)（(\d+)）$/.exec(s); return g({ source: "route_misread", station: m ? m[1] : s, cause: "unknown", what: `地図の行き止まり ${m ? m[1] : s}`, count: m ? Number(m[2]) : 1 }, day); });
}
/** AIX の番を返信にした番（route-progress の shadow-aix-as-reply・本番の照らし） */
export function gapsFromAixAsReply(rows: ReadonlyArray<{ conv: string; at: string; scene?: string | null; staff_aix?: Array<{ aix_type?: string | null }> }> | null, day: string): G0[] {
  return (rows ?? []).map((r) => g({ source: "reply_miss", scene: r.scene ?? null, cause: "aix_turn_as_reply", what: `AIX の番を返信 ${r.staff_aix?.[0]?.aix_type ?? "?"}`, count: 1, convs: [r.conv.slice(0, 8)], samples: [{ conv: r.conv.slice(0, 8), at: r.at }] }, day));
}

export type LedgerRowLite = { id: number; title: string | null; stage: string; switch_name: string | null };
const norm = (s: string) => s.normalize("NFKC").replace(/\s+/g, "").toLowerCase();
/** 重ねない（純関数）: 台帳の行・作業員の枝のコミット名に同じ穴の仕事があるか。あれば台帳の行の id／コミットの頭を返す */
export function existingWorkOf(gap: Gap, ledger: readonly LedgerRowLite[], commits: readonly string[]): { ledgerId: number | null; commit: string | null } {
  if (gap.ledgerId) return { ledgerId: gap.ledgerId, commit: null };
  const sw = gap.fixSwitch ?? (gap.what.match(/\b[A-Z][A-Z0-9_]{5,}\b/)?.[0] ?? null);
  const open = ledger.filter((r) => !["done", "dropped"].includes(r.stage));
  if (sw) { const r = open.find((x) => x.switch_name === sw || String(x.title ?? "").includes(sw)); if (r) return { ledgerId: r.id, commit: null }; }
  const w = norm(gap.what.replace(/^(試験の外れ|連鎖の型|地図の行き止まり|AIX の番を返信)\s*/, ""));
  if (w.length >= 6) {
    const r = open.find((x) => norm(String(x.title ?? "")).includes(w));
    if (r) return { ledgerId: r.id, commit: null };
    const c = commits.find((s) => norm(s).includes(w) || (sw ? s.includes(sw) : false));
    if (c) return { ledgerId: null, commit: c.slice(0, 60) };
  }
  return { ledgerId: null, commit: null };
}

export type GapHistory = Record<string, Array<{ day: string; count: number }>>;
/** 閉じる（純関数）: 直しのスイッチを on にした日（onAt）より前と後の晩の数で gapCloseVerdictOf。on の日が分からない穴は wait */
export function closeOf(gap: Gap, hist: GapHistory, onAt: ReadonlyMap<string, string>): GapCloseVerdict {
  const at = gap.fixSwitch ? onAt.get(gap.fixSwitch) : undefined;
  if (!at) return "wait";
  const h = hist[gap.key] ?? [];
  const before = h.filter((x) => x.day < at.slice(0, 10)).map((x) => x.count), after = h.filter((x) => x.day > at.slice(0, 10)).map((x) => x.count);
  return gapCloseVerdictOf(before, after, { closeBy: gap.closeBy ?? closeByOfSource(gap.source) });
}

export type IntakeResult = { gaps: Gap[]; found: number; stacked: number; closed: number; notFixed: number; examCandidates: Array<{ key: string; conv: string; at: string }> };
/** 1晩の集め（純関数） */
export function intakeOf(o: { parts: readonly G0[]; ledger: readonly LedgerRowLite[]; commits: readonly string[]; hist: GapHistory; onAt: ReadonlyMap<string, string> }): IntakeResult {
  const gaps = mergeGaps(o.parts);
  let stacked = 0, closed = 0, notFixed = 0;
  const examCandidates: IntakeResult["examCandidates"] = [];
  for (const x of gaps) {
    const e = existingWorkOf(x, o.ledger, o.commits);
    if (e.ledgerId || e.commit) { stacked++; x.ledgerId = e.ledgerId ?? x.ledgerId ?? null; }
    const v = closeOf(x, o.hist, o.onAt);
    if (v === "closed") closed++; else if (v === "not_fixed") notFixed++;
    if (!x.examIds.length) for (const s of x.samples ?? []) examCandidates.push({ key: x.key, conv: s.conv, at: s.at });
  }
  return { gaps, found: gaps.length, stacked, closed, notFixed, examCandidates: examCandidates.slice(0, 30) };
}
/** 晩の数の履歴に足す（純関数・同じ日は上書き・28日まで） */
export function appendHistory(hist: GapHistory, gaps: readonly Gap[], day: string): GapHistory {
  const out: GapHistory = { ...hist };
  for (const x of gaps) out[x.key] = [...(out[x.key] ?? []).filter((h) => h.day !== day), { day, count: x.count }].slice(-28);
  return out;
}
export function intakeMorningLine(r: IntakeResult): string {
  return `- 穴の集め口（gap-intake）: 見つけた ${r.found}・重ねた（台帳か枝に同じ仕事）${r.stacked}・閉じた ${r.closed}・直っていない ${r.notFixed}・試験の問題の候補 ${r.examCandidates.length}`;
}
export { gapKeyOf };

/** 2026-11-30: 統括の判断の外れ（scripts/check-conductor.ts --out の turns・場面と元ごとに数える）。閉じ方は場面の一致の率（rate_up） */
export function gapsFromConductorCheck(j: { turns?: Array<{ id: number; sceneKey: string | null; miss: string; cause: string | null }> } | null, day: string): G0[] {
  const by = new Map<string, G0>();
  for (const t of j?.turns ?? []) {
    if (t.miss === "ok") continue;
    const cause: GapCause = t.cause === "material" || t.cause === "misread" || t.cause === "aix_turn_as_reply" || t.cause === "counting" ? t.cause : "unknown";
    const k = `${t.sceneKey ?? "-"}|${cause}|${t.miss}`;
    const cur = by.get(k);
    if (cur) cur.count++;
    else by.set(k, g({ source: "conductor_miss", scene: t.sceneKey, cause, what: `統括の判断の外れ ${t.miss}`, count: 1, closeBy: "rate_up" }, day));
  }
  return [...by.values()];
}

// ─── 2026-11-30 残りの口（夜の DB で読む物・読み手は scripts/gap-intake.ts の --db） ───
/** self-improve の addFoundGaps が台帳に足した行（origin=found_gap・まだ済んでいない）＝台帳の行がもうある穴 */
export function gapsFromFoundGapRows(rows: ReadonlyArray<{ id: number; title: string | null; stage: string; area?: string | null; switch_name?: string | null }>, day: string): G0[] {
  return rows.filter((r) => !["done", "dropped"].includes(r.stage)).map((r) => g({ source: "found_gap", cause: "unknown", what: String(r.title ?? "").replace(/\s+/g, " ").slice(0, 30), count: 1, ledgerId: r.id, fixSwitch: r.switch_name ?? null }, day));
}
/** 約束の一生の段ごとの数（quality_daily promise_life:*）が線に届かない段。線は L の仮（下がる方が良い物は low） */
export const PROMISE_LIFE_LINES: Readonly<Record<string, { line: number; low?: boolean; ja: string }>> = {
  find_miss: { line: 5, low: true, ja: "①見つけるの外れ" }, record_fact: { line: 95, ja: "③記録（台帳）" }, record_calendar: { line: 90, ja: "③記録（カレンダー）" },
  kept_in_time: { line: 85, ja: "⑤期限内に果たした" }, closed_with_time: { line: 95, ja: "⑥閉じた時刻" }, conductor_reach: { line: 90, ja: "④統括に渡った" },
};
export function gapsFromPromiseLife(rows: ReadonlyArray<{ metric: string; value: number; n: number | null }>, day: string): G0[] {
  const out: G0[] = [];
  for (const r of rows) {
    const k = r.metric.replace(/^promise_life:/, ""), L = PROMISE_LIFE_LINES[k];
    if (!L || !(r.n ?? 0)) continue;
    const bad = L.low ? r.value > L.line : r.value < L.line;
    if (bad) out.push(g({ source: "promise_life", foundation: "n.promise", cause: k === "conductor_reach" ? "material" : "unknown", what: `約束の一生 ${L.ja}が線に届かない`, count: Math.round(Math.abs(r.value - L.line)) }, day));
  }
  return out;
}
/** 土台×場面の表（foundation-scene-grid.sceneGrid）で決まりが0の欄＝場面の決まりが無い（竹内さんの決めが要る） */
export function gapsFromSceneGrid(grid: ReadonlyArray<{ id: string; cells: Record<string, number>; all: number }>, day: string): G0[] {
  return grid.flatMap((f) => Object.entries(f.cells).filter(([, n]) => n === 0).map(([scene]) => g({ source: "scene_grid", foundation: f.id, scene, cause: "misread", what: `場面の決まりが無い`, count: 1 }, day)));
}
/** 受け持ち表の抜け（作業員A の conductor-duty.dutyCoverageGaps の出力） */
export function gapsFromDutyCoverage(c: { noDuty?: string[]; orphanParts?: string[]; unlistedMarks?: string[]; undefinedParts?: string[] } | null, day: string): G0[] {
  if (!c) return [];
  return [
    ...(c.noDuty ?? []).map((f) => g({ source: "duty_coverage", foundation: f, cause: "counting", what: "受け持ち表に行が無い土台", count: 1 }, day)),
    ...(c.orphanParts ?? []).map((k) => g({ source: "duty_coverage", cause: "counting", what: `土台の下に無い部品 ${k}`, count: 1 }, day)),
    ...(c.unlistedMarks ?? []).map((k) => g({ source: "duty_coverage", cause: "counting", what: `部品の表に無い材料の印 ${k}`, count: 1 }, day)),
    ...(c.undefinedParts ?? []).map((k) => g({ source: "duty_coverage", cause: "counting", what: `名前の無い部品 ${k}`, count: 1 }, day)),
  ];
}

// ── 2026-11-30 作業員L（竹内さん 11/30「土台や必要な地図が見つかればそれもつけて強化するようにする」・統括役の頼み）: 付く先の無い穴 → A の gap-unplaced で新しい土台・地図の案
//   晩に集めた穴を unplacedKindOf で見分け、その穴の会話の実物の番（6/1 以降・60日の照らしの行 → gapTurnOfRow）を付けて proposeUnplaced に渡す。記録だけ・台帳には書かない。
//   番の実物が無い穴は案に入らない（数だけ unplaced に数える）。朝の1枚の「新しい土台・地図の候補」は案の数。
import { unplacedKindOf, proposeUnplaced, type UnplacedProposal, type UnplacedKind } from "./gap-unplaced";
import type { GapTurn } from "./gap-subdivide";
export type UnplacedResult = { unplaced: number; byKind: Record<UnplacedKind, number>; proposals: UnplacedProposal[] };
export function unplacedOf(gaps: readonly Gap[], known: { foundations: ReadonlySet<string>; stations: ReadonlySet<string> }, turnsOfConv: (conv8: string) => readonly GapTurn[], o: { minN?: number } = {}): UnplacedResult {
  const byKind: Record<UnplacedKind, number> = { foundation: 0, map: 0 };
  const items: Array<{ gap: Gap; turns: GapTurn[] }> = [];
  for (const x of gaps) {
    const k = unplacedKindOf(x, known);
    if (!k) continue;
    byKind[k]++;
    const turns = [...new Set([...x.convs, ...(x.samples ?? []).map((s) => s.conv)])].flatMap((c) => [...turnsOfConv(c.slice(0, 8))]);
    if (turns.length) items.push({ gap: x, turns });
  }
  return { unplaced: byKind.foundation + byKind.map, byKind, proposals: proposeUnplaced(items, known, { minN: o.minN }) };
}
export function unplacedMorningLine(u: UnplacedResult): string {
  const need = u.proposals.filter((p) => p.needsOwner).length;
  return `- 新しい土台・地図の候補（付く先の無い穴→gap-unplaced の案・記録だけ）: 案 ${u.proposals.length}（土台 ${u.proposals.filter((p) => p.kind === "foundation").length}・地図 ${u.proposals.filter((p) => p.kind === "map").length}・竹内さんの決めが要る ${need}）・付く先の無い穴 ${u.unplaced}（土台 ${u.byKind.foundation}・地図 ${u.byKind.map}）`;
}
