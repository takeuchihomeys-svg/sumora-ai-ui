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

// ── 2026-11-30 作業員L（竹内さん 11/30「弱い部分強化するように・細分化して強化するようにする」・統括役の頼み）: 穴の並べ順を「弱さ×数」に
//   分野の弱さ＝完成度の分野の目標（仮の線）との差（completeness.json の domain.notReached の gap・届いた分野は 0・値の無い分野は WEAK_UNKNOWN）。
//   同じ弱さなら番の数が多い方。朝の1枚に「今日いちばん弱い所 上位3（分野・穴・細分化の案があるか）」。朝の自己改善の渡しはこの上位から1件ずつ（weakTop[0]）。
export const WEAK_UNKNOWN = 0.1;
const DOMAINS = ["返信", "AIX", "統括", "連鎖", "書き手", "関係の地図", "費用", "見積", "内覧", "物件出し", "学び", "本番の健康", "設計知見", "竹内さんへの質問", "申込までの地図", "関係の地図", "道具の地図", "自動返信の地図", "AIXの連携の地図"] as const; // 2026-12-01: 輪の表の7分野も
// 2026-12-12 作業員R1（統括役・今日いちばん弱い所「費用」差 9.94 を確かめた）: 分野「費用」の物差しは Claude の月の見込み額（domain-close cost:claude_month_forecast_usd・目標 $200・12/31 から直近の勢いのままの cost:claude_month_pace_forecast_usd #1625）。
//   なのに、お客様の費用の問いの穴（「頼み事の聞き返し: 費用・金額を聞く」「費用の問い1つで見積の向き」）が名前の「: 費用」で同じ分野に入り、
//   API の使い過ぎ（$209.94）の弱さで上位1〜2に並んでいた（本番では #291 の2本は on 後に効いていた・聞き返し3は数え違い）。
//   → お客様の費用の問い（初期費用・見積・金額・費用の問い）で、API の費用の印（USD・$・Claude・DeepSeek・OpenAI・API・試験の費用・記録・usage）が無い穴は分野「見積」へ。
//   スイッチ GAP_DOMAIN_COST_SPLIT（晩の gap-intake が読む）。12/12 統括役の決め: 記録だけの物差し・off と on の比べ済み（動くのは2つだけ）→ 既定 on（=off で止まる）
export const gapDomainCostSplitOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}) => (env.GAP_DOMAIN_COST_SPLIT ?? "").trim().toLowerCase() !== "off";
const CUSTOMER_COST_RE = /初期費用|見積|金額|費用の問い|費用の不安|費用の条件/;
const API_COST_RE = /USD|\$|Claude|DeepSeek|OpenAI|API|試験の費用|費用の記録|usage|llm_u|月の見込み|ブレインの健康/i;
/** お客様の費用の問いの穴か（API の費用の穴でない）（純関数） */
export function isCustomerCostGap(what: string | null | undefined): boolean {
  const w = String(what ?? "");
  return /費用/.test(w) && CUSTOMER_COST_RE.test(w) && !API_COST_RE.test(w);
}
/** 穴 → 分野（見つけ口・土台・言葉で決める。決まらなければ null＝弱さ WEAK_UNKNOWN） */
export function gapDomainOf(g: Pick<Gap, "source" | "foundation" | "what" | "scene" | "station" | "cause">, env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): string | null {
  const w = g.what ?? "";
  // 2026-12-01 作業員L（統括役の決め）: 見つけ口（source）を語より先に見る（名前に「AIX」が入った返信の穴を AIX にしない）
  if (g.source === "conductor_miss") return "統括";
  if (g.source === "chain_gap") return "連鎖";
  if (g.source === "promise_life") return "関係の地図";
  if (g.source === "route_misread" || g.cause === "aix_turn_as_reply") return "AIX";
  if (g.source === "exam_miss" || g.source === "reply_miss") return "返信";
  if (gapDomainCostSplitOn(env) && isCustomerCostGap(w)) return "見積";
  for (const d of DOMAINS) if (w.includes(`: ${d}`) || w.startsWith(`${d}`)) return d; // 輪の表・分野ごとの閉じるの穴は「…: <分野>…」
  if (/統括/.test(w)) return "統括";
  if (/連鎖/.test(w)) return "連鎖";
  if (/約束|信頼/.test(w) || (g.foundation ?? "").startsWith("n.promise")) return "関係の地図";
  if (/AIX/.test(w) || g.station) return "AIX";
  if (/書き手|下書き/.test(w)) return "書き手";
  if (/費用|USD|\$/.test(w)) return "費用";
  if (g.scene) return "返信";
  return null;
}
export type WeakRanked = { gap: Gap; domain: string | null; weak: number };
/** 弱さ×数の並べ（純関数）。weak: 分野 → 目標との差（0〜） */
export function rankByWeakness(gaps: readonly Gap[], weak: Readonly<Record<string, number>>): WeakRanked[] {
  return gaps.map((gap) => { const domain = gapDomainOf(gap); return { gap, domain, weak: domain != null && domain in weak ? weak[domain] : WEAK_UNKNOWN }; })
    .sort((a, b) => b.weak - a.weak || b.gap.count - a.gap.count || a.gap.key.localeCompare(b.gap.key));
}
/** completeness.json の domain（notReached・reached）→ 分野の弱さ */
export function weakOfCompleteness(d: { reached?: string[]; notReached?: Array<{ domain: string; gap: number }> } | null | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  for (const x of d?.reached ?? []) out[x] = 0;
  for (const x of d?.notReached ?? []) out[x.domain] = Math.max(0, x.gap);
  return out;
}
/** 朝の1枚の1行（上位3）。subdivided: 細分化の案がある穴の鍵（A の gap-subdivide・gap-unplaced の出力から） */
export function weakTopLine(ranked: readonly WeakRanked[], subdivided: ReadonlySet<string>, n = 3): string {
  const top = ranked.slice(0, n);
  if (!top.length) return "- 今日いちばん弱い所: 穴なし";
  return `- 今日いちばん弱い所 上位${top.length}（弱さ×数・自己改善の渡しは上から1件ずつ）: ${top.map((x, i) => `${i + 1}. ${x.domain ?? "分野なし"}（差 ${Math.round(x.weak * 100) / 100}）・${x.gap.what}（${x.gap.count}）・細分化の案 ${subdivided.has(x.gap.key) ? "あり" : "なし"}`).join("｜")}`;
}

// ── 2026-11-30 作業員L（統括役の決め）: 渡し済みの頼み（統括役が <exam-cache>/handoffs.jsonl に1行ずつ書く）も「重ねない」に入れる
//   1行の形: {"at":"2026-12-01T10:00:00+09:00","to":"作業員L","title":"現状把握の物差しを毎晩1行"}。7日の内の題をコミット名と同じに照らす（existingWorkOf）
export type HandoffLine = { at: string; to?: string; title: string };
export function handoffTitlesOf(text: string, nowMs: number, days = 7): string[] {
  const out: string[] = [];
  for (const l of text.split(/\r?\n/)) {
    if (!l.trim()) continue;
    try { const h = JSON.parse(l) as HandoffLine; const t = Date.parse(h.at); if (h.title && Number.isFinite(t) && nowMs - t <= days * 86_400_000 && t <= nowMs + 3_600_000) out.push(`頼み（${h.to ?? "-"}）: ${h.title}`); } catch { /* 壊れた行は飛ばす */ }
  }
  return out;
}
