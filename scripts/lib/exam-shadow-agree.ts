// scripts/lib/exam-shadow-agree.ts — #2184 試験の判定と本番の影の向きが合う率（純関数・DB なし・LLM なし・ファイルの読み書きなし）
//
// 2027-01-01 作業員W2（台帳 #2184・柱3 #1778 の子・KB ef2faeff・竹内さん 01/01 0時台「試験はちゃんと質上がるように試験されているのか／土台は整っているのか／
//   質上がる為の仕組はちゃんとできているのか／この点かなり強化する必要がある」・統括役 01/01 0時台「物差し『試験の判定と本番の影の向きが合う率』」）:
//   下見（12/31 晩・手で数えた・LLM 0）: 影 30日の off_hit・on_hit のある行 160 で on の当たりは 増 1・減 29。影のある 23 スイッチのうち、晩の表の
//   1本ずつの組で判定の付く 6 で向きが合うのは 1（PREF_MAP_BRAIN 悪化／減）・食い違い 5（試験は悪化0・影は減）。
//   ① スイッチごとに、晩の試験の判定と本番の影の当たりを並べ、向きが合うか・食い違うかを出す
//   ② スタッフが off の下書きに寄る癖を分けて見るため、見張りの番（line_watch_turns）の verdict ごとにも数える
//   ③ 毎朝 quality_daily exam_shadow_agree（scope all）に1行（detail に食い違うスイッチの名簿）・台本は scripts/exam-shadow-agree.ts
//   ④ 線の数は出た数を見てから統括役と決める＝ここには線を置かない（率と数を出すだけ・影の行の数ごとの率 by_min_scored は読み手の参考で線ではない）
// 向きの決め方（+1＝良い・0＝変わらない・−1＝悪い・null＝判定なし）:
//   試験の1本ずつの組（晩の結果の表 night-results の groups のうち onSwitches が1本以下＝night-results.isSingleGroup）:
//     悪化＝−1・悪化0 で効いた問題あり＝+1・悪化0 で効いた問題 0＝0・少ない／基準なし／届かず／その他＝null。
//     同じ組（label）は後の表の物を使い、同じスイッチの組が2つ以上の時は判定のある組のうち一番新しい組（at）の向き。
//   試験の全部 on の組の効き（#1704・朝の判定の控え switch-effect-verdict.json の rows）: 効きあり＝+1・効きの外れ＝−1・どちらとも＝0・ほか＝null。
//   試験の向き＝1本ずつの組の向き（あれば）→ 無ければ全部 on の組の向き。両方あって違う時は examSplit に出す（試験の中の食い違い）。
//   影（shadow_brain_runs・窓 30日・error なし・scored_at あり・off_hit と on_hit がある行・SHADOW_NOT_TARGET_NAMES と試験の会話を除く）:
//     増＝on だけ当たり・減＝off だけ当たり（brain-shadow の closer／farther と同じ数）。増＞減＝+1・増＜減＝−1・同じ＝0。
//   合う＝両方に向きがあって同じ。食い違う＝両方に向きがあって違う（逆向き＝+1 と −1・試験は動かず＝試験 0 で影が動いた・影は動かず＝試験が動いて影 0）。
//   value＝合う ÷（合う＋食い違う）%（小数1桁）・n＝合う＋食い違う。片方だけのスイッチは率に入れない（detail に数と名）。
// 見張りの番との結び: 同じ会話で brain_analyzed_msg_ts が analyzed_msg_ts と同じ番（ぴったり）→ 無ければ customer_turn_at が analyzed_msg_ts から
//   2分以内の一番近い番（12/31 の下見で ぴったり 159＋2分 1＝160/160・2分だけでは 140）。different（スタッフが下書きと違う文を送った番）の行だけの
//   影の向きでも合う率を出す（different）＝スタッフが off の下書きに寄った番（same）の重みを外した見方。
import { SHADOW_NOT_TARGET_NAMES, providerOfRow } from "../../app/lib/brain-shadow";
import { isSingleGroup } from "./night-results";

// 2027-01-02 作業員W1（台帳 #2252）: exam_shadow_agree＝quality_daily の物差し（毎朝 scope all の1行）: スイッチごとに、晩の試験の判定の向きと本番の影（shadow_brain_runs 30日）の当たりの向きが合う率（合う÷（合う＋食い違う）の %・数は合う＋食い違う・片方だけのスイッチは率に入れない）
export const EXAM_SHADOW_AGREE_METRIC = "exam_shadow_agree";
export const EXAM_SHADOW_AGREE_VERSION = "exam-shadow-agree@1";
export const EXAM_SHADOW_AGREE_WINDOW_DAYS = 30;
/** 見張りの番との近さの結び（customer_turn_at と analyzed_msg_ts の差の上限） */
export const EXAM_SHADOW_JOIN_MS = 2 * 60_000;
/** detail に並べる片方だけの名の上限（食い違う・合う名簿は全部） */
export const EXAM_SHADOW_NAMES_MAX = 40;
/** 読み手の参考の段（影の行がこの数以上のスイッチだけで数え直す・線ではない） */
export const EXAM_SHADOW_MIN_SCORED_STEPS: readonly number[] = [1, 3, 5, 10];
export const EXAM_SHADOW_AGREE_SOURCE = "scripts/exam-shadow-agree.ts（#2184・晩の結果の表と全部 on の組の判定×shadow_brain_runs×line_watch_turns の verdict・LLM 0）";
/** 見張りの番の verdict の欄の名: 結べない行・結べたが verdict が空の番 */
export const VERDICT_UNJOINED = "結べない";
export const VERDICT_EMPTY = "判定なし";
/** スタッフが下書きと違う文を送った番（off の下書きに寄っていない番）の verdict */
export const VERDICT_DIFFERENT = "different";

export type Dir = -1 | 0 | 1;
export type ExamGroupLite = { label: string; switch?: string | null; onSwitches?: readonly string[] | null; at: string; kind: string; effect?: readonly string[] | null };
export type AllOnRowLite = { sw: string; verdict: string };
export type ShadowRowLite = { switch_name: string; conversation_id: string; analyzed_msg_ts: string | null; created_at: string; off_hit: boolean | null; on_hit: boolean | null; provider?: string | null };
export type WatchTurnLite = { conversation_id: string; customer_turn_at: string; brain_analyzed_msg_ts: string | null; verdict: string | null };

const DAY_MS = 86_400_000;
const round1 = (x: number) => Math.round(x * 10) / 10;

/** 1本ずつの組の向き（悪化＝−1・悪化0 で効いた問題あり＝+1・悪化0 で効いた問題 0＝0・ほか＝null） */
export const nightDirOf = (g: Pick<ExamGroupLite, "kind" | "effect">): Dir | null =>
  g.kind === "悪化" ? -1 : g.kind === "悪化0" ? ((g.effect?.length ?? 0) > 0 ? 1 : 0) : null;
/** 全部 on の組の効き（#1704）の向き（効きあり＝+1・効きの外れ＝−1・どちらとも＝0・ほか＝null） */
export function allOnDirOf(verdict: string | null | undefined): Dir | null {
  return verdict === "効きあり" ? 1 : verdict === "効きの外れ" ? -1 : verdict === "どちらとも" ? 0 : null;
}
/** 影の向き（増＞減＝+1・増＜減＝−1・同じ＝0） */
export const shadowDirOf = (up: number, down: number): Dir => (up > down ? 1 : up < down ? -1 : 0);

const NR_FILE_RE = /^route-progress-60d-(\d{4}-\d{2}-\d{2})-night-results(-morning)?\.json$/;
/** 晩の結果の表の名を時の順に（晩の初め D → 朝の回 D → 晩の初め D+1）。名の並べ替えだけでは朝の回が晩の初めより前に来る（「-」＜「.」） */
export function nightResultFilesOf(names: readonly string[]): string[] {
  const xs: Array<{ f: string; day: string; morning: number }> = [];
  for (const f of names) { const m = NR_FILE_RE.exec(f); if (m) xs.push({ f, day: m[1], morning: m[2] ? 1 : 0 }); }
  return xs.sort((a, b) => a.day.localeCompare(b.day) || a.morning - b.morning).map((x) => x.f);
}

export type ExamSide = {
  sw: string; dir: Dir | null; src: "single" | "all_on" | null;
  single: { groups: number; kinds: Record<string, number>; dir: Dir | null; label: string | null; at: string | null };
  allOn: { verdict: string | null; dir: Dir | null };
};
export type ExamSkip = { bad: number; multi: number; noSwitch: number; outside: number; dupLabel: number };
/**
 * スイッチごとの試験の向き。groups は表の時の順（nightResultFilesOf の順に読んだ順）で渡す＝同じ label は後の物が勝つ。
 * 窓（既定 30日）より前の組・2本以上 on の組・スイッチの名の無い組は使わない（数は skipped）
 */
export function examSidesOf(groups: readonly ExamGroupLite[], allOn: readonly AllOnRowLite[], o: { nowMs: number; windowDays?: number }): { sides: ExamSide[]; skipped: ExamSkip } {
  const since = o.nowMs - (o.windowDays ?? EXAM_SHADOW_AGREE_WINDOW_DAYS) * DAY_MS;
  const skipped: ExamSkip = { bad: 0, multi: 0, noSwitch: 0, outside: 0, dupLabel: 0 };
  const byLabel = new Map<string, { g: ExamGroupLite; sw: string; t: number }>();
  for (const g of groups) {
    const t = g && typeof g.label === "string" && typeof g.at === "string" ? Date.parse(g.at) : NaN;
    if (!Number.isFinite(t)) { skipped.bad++; continue; }
    if (!isSingleGroup({ onSwitches: [...(g.onSwitches ?? [])] })) { skipped.multi++; continue; }
    const sw = String(g.switch || (g.onSwitches ?? [])[0] || "").trim();
    if (!sw) { skipped.noSwitch++; continue; }
    if (t < since) { skipped.outside++; continue; }
    if (byLabel.has(g.label)) skipped.dupLabel++;
    byLabel.set(g.label, { g, sw, t });
  }
  const bySw = new Map<string, Array<{ g: ExamGroupLite; t: number }>>();
  for (const x of byLabel.values()) { const a = bySw.get(x.sw); if (a) a.push(x); else bySw.set(x.sw, [x]); }
  const allOnBy = new Map<string, string>();
  for (const r of allOn) if (r && typeof r.sw === "string" && r.sw.trim() && typeof r.verdict === "string") allOnBy.set(r.sw.trim(), r.verdict);
  const names = [...new Set([...bySw.keys(), ...allOnBy.keys()])].sort();
  const sides = names.map((sw): ExamSide => {
    const gs = (bySw.get(sw) ?? []).slice().sort((a, b) => a.t - b.t || a.g.label.localeCompare(b.g.label));
    const kinds: Record<string, number> = {};
    for (const x of gs) kinds[x.g.kind] = (kinds[x.g.kind] ?? 0) + 1;
    const dec = gs.filter((x) => nightDirOf(x.g) !== null);
    const last = dec.length ? dec[dec.length - 1] : null;
    const sDir = last ? nightDirOf(last.g) : null;
    const v = allOnBy.get(sw) ?? null, aDir = allOnDirOf(v);
    const src: ExamSide["src"] = sDir !== null ? "single" : aDir !== null ? "all_on" : null;
    return { sw, dir: sDir !== null ? sDir : aDir, src, single: { groups: gs.length, kinds, dir: sDir, label: last ? last.g.label : null, at: last ? last.g.at : null }, allOn: { verdict: v, dir: aDir } };
  });
  return { sides, skipped };
}

export type ShadowDrop = { bad: number; outside: number; notTarget: number; testConv: number; noHit: number };
/** 使う影の行（窓の内・数えない名でない・試験の会話でない・off_hit と on_hit の両方がある） */
export function usableShadowRows(rows: readonly ShadowRowLite[], o: { nowMs: number; windowDays?: number; testConvs?: ReadonlySet<string> }): { rows: ShadowRowLite[]; dropped: ShadowDrop } {
  const since = o.nowMs - (o.windowDays ?? EXAM_SHADOW_AGREE_WINDOW_DAYS) * DAY_MS;
  const dropped: ShadowDrop = { bad: 0, outside: 0, notTarget: 0, testConv: 0, noHit: 0 };
  const out: ShadowRowLite[] = [];
  for (const r of rows) {
    const t = r && typeof r.switch_name === "string" && r.switch_name.trim() && typeof r.created_at === "string" ? Date.parse(r.created_at) : NaN;
    if (!Number.isFinite(t)) { dropped.bad++; continue; }
    if (t < since) { dropped.outside++; continue; }
    if (SHADOW_NOT_TARGET_NAMES.has(r.switch_name)) { dropped.notTarget++; continue; }
    if (o.testConvs && o.testConvs.has(r.conversation_id)) { dropped.testConv++; continue; }
    if (typeof r.off_hit !== "boolean" || typeof r.on_hit !== "boolean") { dropped.noHit++; continue; }
    out.push(r);
  }
  return { rows: out, dropped };
}

export type ShadowSide = { sw: string; scored: number; up: number; down: number; both: number; neither: number; dir: Dir };
/** スイッチごとの影の当たり（増・減・両方当たり・両方外れ）と向き */
export function shadowSidesOf(rows: readonly ShadowRowLite[]): ShadowSide[] {
  const by = new Map<string, ShadowSide>();
  for (const r of rows) {
    if (typeof r.off_hit !== "boolean" || typeof r.on_hit !== "boolean") continue;
    const s = by.get(r.switch_name) ?? { sw: r.switch_name, scored: 0, up: 0, down: 0, both: 0, neither: 0, dir: 0 };
    s.scored++;
    if (r.on_hit && !r.off_hit) s.up++;
    else if (r.off_hit && !r.on_hit) s.down++;
    else if (r.on_hit) s.both++;
    else s.neither++;
    by.set(r.switch_name, s);
  }
  return [...by.values()].map((s) => ({ ...s, dir: shadowDirOf(s.up, s.down) })).sort((a, b) => a.sw.localeCompare(b.sw));
}

export type JoinHow = "exact" | "near" | "none";
export type JoinedRow = { row: ShadowRowLite; how: JoinHow; verdict: string };
/** 影の行を見張りの番に結ぶ（ぴったり → 2分以内の一番近い番 → 結べない）。同じ時刻の番が2つ以上の時は customer_turn_at が近い番・同じ近さは早い番 */
export function joinWatchVerdicts(rows: readonly ShadowRowLite[], turns: readonly WatchTurnLite[], joinMs: number = EXAM_SHADOW_JOIN_MS): JoinedRow[] {
  type T = { at: number; brain: number; verdict: string };
  const byConv = new Map<string, T[]>();
  for (const t of turns) {
    if (!t || typeof t.conversation_id !== "string") continue;
    const at = typeof t.customer_turn_at === "string" ? Date.parse(t.customer_turn_at) : NaN;
    const brain = typeof t.brain_analyzed_msg_ts === "string" ? Date.parse(t.brain_analyzed_msg_ts) : NaN;
    if (!Number.isFinite(at) && !Number.isFinite(brain)) continue;
    const x: T = { at, brain, verdict: typeof t.verdict === "string" && t.verdict.trim() ? t.verdict.trim() : VERDICT_EMPTY };
    const a = byConv.get(t.conversation_id); if (a) a.push(x); else byConv.set(t.conversation_id, [x]);
  }
  return rows.map((row): JoinedRow => {
    const ts = typeof row.analyzed_msg_ts === "string" ? Date.parse(row.analyzed_msg_ts) : NaN;
    const cand = byConv.get(row.conversation_id) ?? [];
    if (!Number.isFinite(ts) || !cand.length) return { row, how: "none", verdict: VERDICT_UNJOINED };
    const dist = (x: T) => (Number.isFinite(x.at) ? Math.abs(x.at - ts) : Number.MAX_SAFE_INTEGER);
    const pick = (xs: T[]) => xs.slice().sort((a, b) => dist(a) - dist(b) || (Number.isFinite(a.at) && Number.isFinite(b.at) ? a.at - b.at : 0))[0];
    const exact = cand.filter((x) => x.brain === ts);
    if (exact.length) return { row, how: "exact", verdict: pick(exact).verdict };
    const near = cand.filter((x) => dist(x) <= joinMs);
    if (near.length) return { row, how: "near", verdict: pick(near).verdict };
    return { row, how: "none", verdict: VERDICT_UNJOINED };
  });
}

export type DisagreeKind = "逆向き" | "試験は動かず" | "影は動かず";
export const DISAGREE_KINDS: readonly DisagreeKind[] = ["逆向き", "試験は動かず", "影は動かず"];
/** 食い違いの種類（同じ向きは null） */
export function disagreeKindOf(exam: Dir, shadow: Dir): DisagreeKind | null {
  if (exam === shadow) return null;
  if (exam !== 0 && shadow !== 0) return "逆向き";
  return exam === 0 ? "試験は動かず" : "影は動かず";
}
export type AgreeRow = { sw: string; exam: Dir; shadow: Dir; src: "single" | "all_on"; scored: number; up: number; down: number; kind: DisagreeKind | null };
export type AgreeOut = { value: number | null; n: number; agree: AgreeRow[]; disagree: AgreeRow[]; examOnly: string[]; shadowOnly: string[]; kinds: Record<DisagreeKind, number> };
/** 両方に向きのあるスイッチで合う・食い違うを分ける（片方だけは率に入れない） */
export function agreeOf(exam: readonly ExamSide[], shadow: readonly ShadowSide[]): AgreeOut {
  const sh = new Map<string, ShadowSide>();
  for (const s of shadow) sh.set(s.sw, s);
  const agree: AgreeRow[] = [], disagree: AgreeRow[] = [], examOnly: string[] = [];
  const kinds: Record<DisagreeKind, number> = { 逆向き: 0, 試験は動かず: 0, 影は動かず: 0 };
  const examWith = new Set<string>();
  for (const e of exam) {
    if (e.dir === null || e.src === null) continue;
    examWith.add(e.sw);
    const s = sh.get(e.sw);
    if (!s) { examOnly.push(e.sw); continue; }
    const kind = disagreeKindOf(e.dir, s.dir);
    const row: AgreeRow = { sw: e.sw, exam: e.dir, shadow: s.dir, src: e.src, scored: s.scored, up: s.up, down: s.down, kind };
    if (kind === null) agree.push(row);
    else { disagree.push(row); kinds[kind]++; }
  }
  const shadowOnly = shadow.filter((s) => !examWith.has(s.sw)).map((s) => s.sw);
  const n = agree.length + disagree.length;
  return { value: n ? round1((agree.length / n) * 100) : null, n, agree, disagree, examOnly: examOnly.sort(), shadowOnly: shadowOnly.sort(), kinds };
}
/** 試験の向きを1つの入口（1本ずつの組だけ・全部 on の組だけ）に絞った面 */
export function examSidesFrom(sides: readonly ExamSide[], src: "single" | "all_on"): ExamSide[] {
  return sides.map((e): ExamSide => {
    const d = src === "single" ? e.single.dir : e.allOn.dir;
    return { ...e, dir: d, src: d === null ? null : src };
  });
}

export type VerdictCount = { rows: number; up: number; down: number; both: number; neither: number; switches: number };
export type ExamShadowAgree = {
  v: string; windowDays: number;
  all: AgreeOut; different: AgreeOut; bySource: { single: AgreeOut; all_on: AgreeOut };
  byMinScored: Array<{ min: number; n: number; agree: number; value: number | null }>;
  examSplit: Array<{ sw: string; single: Dir; allOn: Dir }>;
  byVerdict: Record<string, VerdictCount>;
  byProvider: Record<string, { rows: number; up: number; down: number }>;
  join: Record<JoinHow, number>;
  shadow: { rows: number; up: number; down: number; switches: number; differentRows: number; dropped: ShadowDrop };
  exam: { switches: number; withDir: number; single: number; allOn: number; skipped: ExamSkip };
};
export type ExamShadowAgreeIn = {
  groups: readonly ExamGroupLite[]; allOn: readonly AllOnRowLite[]; shadow: readonly ShadowRowLite[]; turns: readonly WatchTurnLite[];
  nowMs: number; windowDays?: number; testConvs?: ReadonlySet<string>;
};
/** 全部の数え（①〜②）。線は置かない（④） */
export function examShadowAgreeOf(i: ExamShadowAgreeIn): ExamShadowAgree {
  const windowDays = i.windowDays ?? EXAM_SHADOW_AGREE_WINDOW_DAYS;
  const ex = examSidesOf(i.groups, i.allOn, { nowMs: i.nowMs, windowDays });
  const use = usableShadowRows(i.shadow, { nowMs: i.nowMs, windowDays, ...(i.testConvs ? { testConvs: i.testConvs } : {}) });
  const joined = joinWatchVerdicts(use.rows, i.turns);
  const shadowAll = shadowSidesOf(use.rows);
  const diffRows = joined.filter((j) => j.verdict === VERDICT_DIFFERENT).map((j) => j.row);
  const all = agreeOf(ex.sides, shadowAll);
  const byMinScored = EXAM_SHADOW_MIN_SCORED_STEPS.map((min) => {
    const rows = [...all.agree, ...all.disagree].filter((r) => r.scored >= min);
    const agree = rows.filter((r) => r.kind === null).length;
    return { min, n: rows.length, agree, value: rows.length ? round1((agree / rows.length) * 100) : null };
  });
  const examSplit: ExamShadowAgree["examSplit"] = [];
  for (const e of ex.sides) if (e.single.dir !== null && e.allOn.dir !== null && e.single.dir !== e.allOn.dir) examSplit.push({ sw: e.sw, single: e.single.dir, allOn: e.allOn.dir });
  const byVerdict: Record<string, VerdictCount> = {};
  const swBy = new Map<string, Set<string>>();
  for (const j of joined) {
    const c = byVerdict[j.verdict] ?? (byVerdict[j.verdict] = { rows: 0, up: 0, down: 0, both: 0, neither: 0, switches: 0 });
    c.rows++;
    const on = j.row.on_hit === true, off = j.row.off_hit === true;
    if (on && !off) c.up++; else if (off && !on) c.down++; else if (on) c.both++; else c.neither++;
    const s = swBy.get(j.verdict) ?? new Set<string>(); s.add(j.row.switch_name); swBy.set(j.verdict, s);
  }
  for (const [k, s] of swBy) byVerdict[k].switches = s.size;
  const byProvider: ExamShadowAgree["byProvider"] = {};
  for (const r of use.rows) {
    const p = providerOfRow(r.provider);
    const c = byProvider[p] ?? (byProvider[p] = { rows: 0, up: 0, down: 0 });
    c.rows++;
    if (r.on_hit && !r.off_hit) c.up++; else if (r.off_hit && !r.on_hit) c.down++;
  }
  const join: Record<JoinHow, number> = { exact: 0, near: 0, none: 0 };
  for (const j of joined) join[j.how]++;
  const sum = (k: "up" | "down") => shadowAll.reduce((a, s) => a + s[k], 0);
  return {
    v: EXAM_SHADOW_AGREE_VERSION, windowDays,
    all, different: agreeOf(ex.sides, shadowSidesOf(diffRows)),
    bySource: { single: agreeOf(examSidesFrom(ex.sides, "single"), shadowAll), all_on: agreeOf(examSidesFrom(ex.sides, "all_on"), shadowAll) },
    byMinScored, examSplit, byVerdict, byProvider, join,
    shadow: { rows: use.rows.length, up: sum("up"), down: sum("down"), switches: shadowAll.length, differentRows: diffRows.length, dropped: use.dropped },
    exam: { switches: ex.sides.length, withDir: ex.sides.filter((e) => e.dir !== null).length, single: ex.sides.filter((e) => e.src === "single").length, allOn: ex.sides.filter((e) => e.src === "all_on").length, skipped: ex.skipped },
  };
}

const DIR_JA: Record<string, string> = { "1": "良", "0": "変わらず", "-1": "悪" };
export const dirJa = (d: Dir | null): string => (d === null ? "なし" : DIR_JA[String(d)]);
const rate = (a: AgreeOut) => `合う ${a.agree.length}／比べた ${a.n}${a.value === null ? "" : `（${a.value}%）`}`;
/** 朝の1行（数だけ・線は書かない） */
export function examShadowAgreeLineOf(r: ExamShadowAgree): string {
  const k = r.all.kinds;
  const verdicts = Object.entries(r.byVerdict).sort((a, b) => b[1].rows - a[1].rows).map(([v, c]) => `${v} ${c.rows}（増 ${c.up}・減 ${c.down}）`).join("・");
  const dis = r.all.disagree.slice(0, 6).map((x) => `${x.sw}（試験 ${dirJa(x.exam)}／影 ${dirJa(x.shadow)}・増 ${x.up} 減 ${x.down}）`).join("・");
  return [
    `試験の判定と本番の影の向き（${r.windowDays}日・#2184・${r.v}）: ${rate(r.all)}・食い違う ${r.all.disagree.length}（逆向き ${k["逆向き"]}・試験は動かず ${k["試験は動かず"]}・影は動かず ${k["影は動かず"]}）・試験だけ ${r.all.examOnly.length}・影だけ ${r.all.shadowOnly.length}`,
    `影の行 ${r.shadow.rows}（増 ${r.shadow.up}・減 ${r.shadow.down}・${r.shadow.switches}本）・見張りと結べた ${r.join.exact + r.join.near}（ぴったり ${r.join.exact}・2分 ${r.join.near}・結べない ${r.join.none}）`,
    `verdict ごと ${verdicts || "なし"}`,
    `different だけ ${rate(r.different)}（行 ${r.shadow.differentRows}）・1本ずつの組だけ ${rate(r.bySource.single)}・全部 on の組だけ ${rate(r.bySource.all_on)}`,
    ...(dis ? [`食い違う: ${dis}${r.all.disagree.length > 6 ? ` ほか${r.all.disagree.length - 6}` : ""}`] : []),
  ].join("｜");
}

export type ExamShadowAgreeRow = { day: string; metric: string; scope: "all"; value: number | null; n: number; source: string; detail: Record<string, unknown> };
const rowsOut = (xs: readonly AgreeRow[]) => xs.map((x) => ({ sw: x.sw, exam: x.exam, shadow: x.shadow, kind: x.kind, src: x.src, scored: x.scored, up: x.up, down: x.down }));
const namesOut = (xs: readonly string[]) => ({ n: xs.length, names: xs.slice(0, EXAM_SHADOW_NAMES_MAX) });
/** quality_daily の1行（scope all・value＝合う率 %・n＝両方に向きのあるスイッチの数・detail に食い違うスイッチの名簿） */
export function examShadowAgreeRowOf(day: string, r: ExamShadowAgree, extra: Record<string, unknown> = {}): ExamShadowAgreeRow {
  const brief = (a: AgreeOut) => ({ value: a.value, n: a.n, agree: a.agree.map((x) => x.sw), disagree: rowsOut(a.disagree), kinds: a.kinds });
  return {
    day, metric: EXAM_SHADOW_AGREE_METRIC, scope: "all", value: r.all.value, n: r.all.n, source: EXAM_SHADOW_AGREE_SOURCE,
    detail: {
      v: r.v, unit: "%", window_days: r.windowDays, join_ms: EXAM_SHADOW_JOIN_MS,
      agree: rowsOut(r.all.agree), disagree: rowsOut(r.all.disagree), kinds: r.all.kinds,
      exam_only: namesOut(r.all.examOnly), shadow_only: namesOut(r.all.shadowOnly),
      by_min_scored: r.byMinScored, different: brief(r.different),
      by_source: { single: brief(r.bySource.single), all_on: brief(r.bySource.all_on) },
      exam_split: r.examSplit, by_verdict: r.byVerdict, by_provider: r.byProvider, join: r.join,
      shadow: r.shadow, exam: r.exam, line: examShadowAgreeLineOf(r), ...extra,
    },
  };
}
