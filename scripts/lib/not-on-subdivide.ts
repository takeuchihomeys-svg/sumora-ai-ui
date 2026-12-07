// scripts/lib/not-on-subdivide.ts — on にならなかったスイッチを理由ごとに分けて次の一手を出す（作業員L 2代目・2026-12-02・純関数・LLM なし・DB なし）
//   竹内さん 12/02 9時台「on にならなかったのも細分化して強化する仕組みはできているのか」（統括役の頼み）。
//   元: 試験の組の結果（exam-queue/results/<組>.json＝済みの行の判定・worse・better・pass「前→今」・worseSure）と、積んだ時の依頼（done/*.json＝env・guards）。
//   組の判定（groupKindOf）: 悪化（確かな悪化 n）／判断に使えない（比べられない・比べた問題が少ない）／悪化0
//   スイッチの理由（switchReasonOf・上ほど先）:
//     worse          悪化 → 外れた問題＋守りで --repeat=3 の確かめの組の案
//     uncomparable   比べられない（基準なし・両方で解けた問題が少ない）→ 基準の作り直し＋流し直しの案
//     no_room        余地0（前から全部合格＝上がる所が無い）→ 効く問題の選び直しか、--dig で印の届きだけ見る組の案
//     no_effect      効き無し（on/off が同じ・余地はある）→ 効く場面の問題が無いか・材料に届いていないかを gap-intake へ
//     claude_unchecked 悪化0・効きあり・最後の Claude の組が無い → Claude の組の案
//     auto_on        悪化0・効きあり・Claude 通過の3つがそろった → 「自動で一部から on の候補」（竹内さんの決め 11/29）
//   同じ問題が別の2組以上で悪化した → 問題の揺れの疑い（作業員C の持ち場）。
import { gapKeyOf, type Gap } from "./gap-types";
import { scoredBeforeAnswerChange } from "./exam-answer-changed";

export type ExamGroup = {
  label: string; owner?: string | null; switch?: string | null; at?: string | null; only?: string | null; guards?: readonly string[] | null; repeat?: number | null;
  env?: Readonly<Record<string, string>> | null; verdict?: string | null; worse?: number | null; better?: number | null; pass?: string | null;
  worseSure?: ReadonlyArray<{ id: string; why?: string }> | null; worseFlake?: ReadonlyArray<{ id: string } | string> | null;
  /** 2026-12-02 統括役の決め②: 前と今で鍵が要る読みの欠けが違う問題（係の splitWorse の material・悪化と言わない） */
  materialDiff?: ReadonlyArray<{ id: string; why?: string }> | null;
};
export type GroupKind = "worse" | "unusable" | "ok0";
export const GROUP_KIND_JA: Record<GroupKind, string> = { worse: "悪化", unusable: "判断に使えない", ok0: "悪化0" };
export type NotOnReason = "worse" | "material_diff" | "uncomparable" | "no_room" | "no_effect" | "claude_unchecked" | "auto_on";
export const NOT_ON_REASON_JA: Record<NotOnReason, string> = {
  worse: "悪化", material_diff: "材料の差", uncomparable: "比べられない", no_room: "余地0", no_effect: "効き無し", claude_unchecked: "Claude 未確認", auto_on: "自動で一部から on の候補",
};

/** 試験の組か（tsc・読むだけの cmd は外す）: 判定の文が試験の形 */
export const isExamGroup = (g: Pick<ExamGroup, "verdict">) => /確かな悪化|比べられない|比べた問題が少ない/.test(String(g.verdict ?? ""));
export function groupKindOf(g: Pick<ExamGroup, "verdict" | "worse">): GroupKind {
  const v = String(g.verdict ?? "");
  if (/^比べられない|^比べた問題が少ない/.test(v)) return "unusable";
  if (/^確かな悪化\s*[1-9]/.test(v) || (Number(g.worse ?? 0) > 0 && !/^確かな悪化0/.test(v))) return "worse";
  return "ok0";
}
/** pass「前→今」（合格した問題の数）。読めなければ null */
export function passOf(p: string | null | undefined): { before: number; now: number } | null {
  const m = String(p ?? "").match(/^(\d+)\s*→\s*(\d+)$/);
  return m ? { before: Number(m[1]), now: Number(m[2]) } : null;
}
const idsOf = (s: string | null | undefined) => String(s ?? "").split(",").map((x) => x.trim()).filter(Boolean);
export const isClaudeGroup = (g: Pick<ExamGroup, "env" | "label">) => ["1", "on", "true"].includes(String(g.env?.LLM_TEST_FINAL_CLAUDE ?? "").trim().toLowerCase());
/** 悪化0 の組の効き: better があれば効きあり・前から全部合格なら余地0・他は効き無し */
export function effectOf(g: ExamGroup): "effect" | "no_room" | "no_effect" {
  if (Number(g.better ?? 0) > 0) return "effect";
  const p = passOf(g.pass);
  const n = idsOf(g.only).length;
  if (p && p.now > p.before) return "effect";
  if (p && n && p.before >= n) return "no_room";
  return "no_effect";
}

export type SwitchVerdict = {
  switch: string; owner: string | null; reason: NotOnReason; latest: string[]; history: number;
  worseIds: string[]; guards: string[]; claudeGroups: string[]; why: string; next: string;
};
/** スイッチ1つの理由（latest＝今夜の組・all＝同じスイッチの過去の組も含む全部） */
export function switchReasonOf(sw: string, latest: readonly ExamGroup[], all: readonly ExamGroup[]): SwitchVerdict {
  const owner = latest.find((g) => g.owner)?.owner ?? all.find((g) => g.owner)?.owner ?? null;
  const kinds = latest.map(groupKindOf);
  // 2026-12-02: 正解が変わる前の組の悪化は数えない（q415 等・exam-answer-changed）
  const worseIds = [...new Set(latest.filter((g) => groupKindOf(g) === "worse").flatMap((g) => (g.worseSure ?? []).filter((x) => !scoredBeforeAnswerChange(x.id, g.at)).map((x) => x.id)))];
  const guards = [...new Set(latest.flatMap((g) => g.guards ?? []))];
  const ok0All = all.filter((g) => groupKindOf(g) === "ok0");
  const claude = ok0All.filter(isClaudeGroup).map((g) => g.label);
  const effects = ok0All.map(effectOf);
  const base = { switch: sw, owner, latest: latest.map((g) => g.label), history: all.length, worseIds, guards, claudeGroups: claude };
  if (kinds.includes("worse") && worseIds.length) return { ...base, reason: "worse", why: `悪化 ${worseIds.join("・") || "?"}`, next: `外れた問題＋守りで --repeat=3 の確かめの組（${[...worseIds, ...guards.filter((x) => !worseIds.includes(x))].join(",")}）` };
  // 2026-12-02 統括役の決め②: 悪化は無いが、前と今で鍵が要る読みの欠けが違う問題がある＝比べが公平でない（悪化と言わない）
  const matIds = [...new Set(latest.flatMap((g) => (g.materialDiff ?? []).map((x) => x.id)))];
  if (matIds.length) return { ...base, worseIds: matIds, reason: "material_diff", why: `材料の差 ${matIds.join("・")}（鍵が要る読みの欠けが前と今で違う）`, next: `鍵が要る読みを控えた後に同じ問題で流し直す（${matIds.join(",")}・①の決めの後）` };
  if (!kinds.includes("ok0")) return { ...base, reason: "uncomparable", why: kinds.includes("worse") ? "悪化は正解が変わった問題だけ（前と比べない）・他の組は判断に使えない" : "今夜の組が全部 判断に使えない（基準の回が無い・両方で解いた問題が少ない）", next: "基準（夜の基準）の作り直しの後に同じ組を流し直す。両方で解ける問題が足りない時は問題を足す" };
  if (effects.includes("effect")) {
    if (claude.length) return { ...base, reason: "auto_on", why: `悪化0・効きあり・Claude 通過（${claude.join("・")}）`, next: "自動で一部から on の候補（竹内さんの決め 11/29）＝段階の名簿に一部から" };
    return { ...base, reason: "claude_unchecked", why: "悪化0・効きあり・最後の Claude の組が無い", next: "最後の Claude の組（LLM_TEST_FINAL_CLAUDE=1・場面ごとに1〜2回）" };
  }
  if (effects.length && effects.every((e) => e === "no_room")) return { ...base, reason: "no_room", why: "悪化0 だが前から全部合格＝上がる所が無い", next: "効く問題（前で外れる問題）の選び直し、または --dig で印の届きだけ見る組" };
  return { ...base, reason: "no_effect", why: "悪化0 だが on と off で合格が同じ", next: "効く場面の問題が無いか・材料に届いていないかを確かめる（gap-intake の穴）" };
}

/** 同じ問題が別の2組以上で悪化した → 問題の揺れの疑い（C の持ち場）。sinceMs より前の組は見ない（古い版の悪化を混ぜない） */
export function flakySuspectsOf(groups: readonly ExamGroup[], min = 2, o: { sinceMs?: number } = {}): Array<{ id: string; groups: string[]; switches: string[] }> {
  const by = new Map<string, { groups: Set<string>; switches: Set<string> }>();
  for (const g of groups) if (groupKindOf(g) === "worse" && (o.sinceMs == null || Date.parse(String(g.at ?? "")) >= o.sinceMs)) for (const w of g.worseSure ?? []) {
    if (scoredBeforeAnswerChange(w.id, g.at)) continue; // 2026-12-02: 正解が変わる前の悪化は揺れの疑いに数えない（q415 等）
    const x = by.get(w.id) ?? { groups: new Set(), switches: new Set() };
    x.groups.add(g.label); if (g.switch) x.switches.add(g.switch); by.set(w.id, x);
  }
  return [...by].filter(([, x]) => x.groups.size >= min).map(([id, x]) => ({ id, groups: [...x.groups], switches: [...x.switches] })).sort((a, b) => b.groups.length - a.groups.length || a.id.localeCompare(b.id));
}

export type NightPlanDraft = { label: string; args: string[]; note: string };
/** 翌晩の積む案（night-plan の items の形・積むのは統括役）。案を出すのは worse・uncomparable・no_room・claude_unchecked だけ */
export function planDraftOf(v: SwitchVerdict, latest: readonly ExamGroup[], day: string, used: Set<string> = new Set()): NightPlanDraft | null {
  const g = latest[latest.length - 1];
  if (!g) return null;
  const short = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).map((w) => w[0]).join("").slice(0, 8) || "sw"; // 頭文字（CONTRACT_TERMS_ALL_SENT→ctas）
  const env = Object.entries(g.env ?? {}).filter(([k]) => k !== "LLM_TEST_FINAL_CLAUDE").map(([k, x]) => `${k}=${x}`).join(",");
  const common = [`--owner=${g.owner ?? "?"}`, `--switch=${v.switch}`, `--env=${env}`, "--stage=brain"];
  const d = day.slice(5).replace("-", "");
  const uniq = (l: string) => { let x = l, i = 2; while (used.has(x)) x = `${l}-${i++}`; used.add(x); return x; };
  if (v.reason === "worse") {
    const only = [...new Set([...v.worseIds, ...v.guards])];
    return { label: uniq(`n-${short(v.switch)}-r3-${d}`), args: [...common, `--only=${only.join(",")}`, ...(v.guards.length ? [`--guards=${v.guards.join(",")}`] : []), "--repeat=3"], note: `悪化の確かめ（${v.worseIds.join("・")}）` };
  }
  if (v.reason === "material_diff") return { label: uniq(`n-${short(v.switch)}-mat-${d}`), args: [...common, `--only=${[...new Set([...v.worseIds, ...v.guards])].join(",")}`, ...(v.guards.length ? [`--guards=${v.guards.join(",")}`] : []), "--repeat=2"], note: `材料の差の流し直し（${v.worseIds.join("・")}・鍵が要る読みを控えた後に積む）` };
  if (v.reason === "uncomparable") return { label: uniq(`n-${short(v.switch)}-re-${d}`), args: [...common, `--only=${g.only ?? ""}`, ...(g.guards?.length ? [`--guards=${g.guards.join(",")}`] : []), `--repeat=${Math.max(2, Number(g.repeat ?? 2))}`], note: "夜の基準の作り直しの後に流し直す（基準の回が無いまま積まない）" };
  if (v.reason === "no_room") return { label: uniq(`n-${short(v.switch)}-dig-${d}`), args: [...common, `--only=${g.only ?? ""}`, "--repeat=1", "--dig"], note: "印の届きだけ見る（効く問題の選び直しは持ち主）" };
  if (v.reason === "claude_unchecked") return { label: uniq(`n-${short(v.switch)}-cl-${d}`), args: [...common.map((a) => (a.startsWith("--env=") ? `${a},LLM_TEST_FINAL_CLAUDE=1` : a)), `--only=${g.only ?? ""}`, "--repeat=1"], note: "最後の Claude の組（場面ごとに1〜2回）" };
  return null;
}

/** 穴（gap-intake へ）: 効き無し＝材料が届いていない疑い・余地0＝数え方（問題の選び）・揺れの疑い＝数え方 */
export function notOnGapsOf(vs: readonly SwitchVerdict[], flaky: ReturnType<typeof flakySuspectsOf>, day: string): Gap[] {
  const mk = (cause: Gap["cause"], what: string, examIds: string[]): Gap => { const g = { source: "found_gap" as const, foundation: null, scene: null, station: null, cause, what: what.slice(0, 30), count: 1, convs: [], examIds, firstSeen: day, lastSeen: day }; return { ...g, key: gapKeyOf(g) }; };
  return [
    ...vs.filter((v) => v.reason === "no_effect").map((v) => ({ ...mk("material", `効き無し: ${v.switch}`, []), fixSwitch: v.switch })),
    ...vs.filter((v) => v.reason === "no_room").map((v) => ({ ...mk("counting", `余地0: ${v.switch}`, []), fixSwitch: v.switch })),
    ...vs.filter((v) => v.reason === "material_diff").map((v) => ({ ...mk("material", `材料の差: ${v.switch}`, v.worseIds), fixSwitch: v.switch })), // 2026-12-02 統括役の決め②
    ...flaky.map((f) => mk("counting", `問題の揺れの疑い: ${f.id}`, [f.id])),
  ];
}
/** 台帳の off の行に理由を付ける（switch_name で当てる・当たらない行は「試験の組が無い」） */
export function ledgerReasonsOf(rows: ReadonlyArray<{ id: number; switch_name?: string | null; title?: string | null; days?: number | null }>, vs: readonly SwitchVerdict[], allGroups: readonly ExamGroup[]): Array<{ id: number; switch: string | null; days: number | null; reason: NotOnReason | "no_exam" | "no_switch"; next: string }> {
  const bySw = new Map(vs.map((v) => [v.switch, v]));
  const swAll = new Set(allGroups.map((g) => g.switch).filter(Boolean) as string[]);
  return rows.map((r) => {
    const sw = r.switch_name ?? null;
    if (!sw) return { id: r.id, switch: null, days: r.days ?? null, reason: "no_switch" as const, next: "スイッチの名前が台帳に無い（名前を付けるか、スイッチの無い直しか決める）" };
    const v = bySw.get(sw);
    if (v) return { id: r.id, switch: sw, days: r.days ?? null, reason: v.reason, next: v.next };
    return { id: r.id, switch: sw, days: r.days ?? null, reason: "no_exam" as const, next: swAll.has(sw) ? "前の組はあるが今の理由の元の組が無い" : "試験の組が無い＝効く問題を選んで組を積む" };
  });
}

export function notOnMorningLines(vs: readonly SwitchVerdict[], kinds: Record<GroupKind, number>, flaky: ReturnType<typeof flakySuspectsOf>, ledger?: ReadonlyArray<{ reason: string }>): string[] {
  const by: Record<string, number> = {};
  for (const v of vs) by[v.reason] = (by[v.reason] ?? 0) + 1;
  const order: NotOnReason[] = ["auto_on", "worse", "material_diff", "uncomparable", "no_room", "no_effect", "claude_unchecked"];
  const lines = [`- on にならなかったスイッチの細分化（今夜の組 悪化0 ${kinds.ok0}・悪化 ${kinds.worse}・判断に使えない ${kinds.unusable}）: ${order.filter((r) => by[r]).map((r) => `${NOT_ON_REASON_JA[r]} ${by[r]}`).join("・") || "無し"}`];
  const top = vs.filter((v) => v.reason === "auto_on" || v.reason === "worse").slice(0, 3);
  if (top.length) lines.push(`  上位: ${top.map((v) => `${v.switch}（${NOT_ON_REASON_JA[v.reason]}・${v.why.slice(0, 40)}）`).join("／")}`);
  if (flaky.length) lines.push(`  問題の揺れの疑い（作業員C へ）: ${flaky.slice(0, 5).map((f) => `${f.id}（${f.groups.length}組）`).join("・")}`);
  if (ledger?.length) { const lb: Record<string, number> = {}; for (const r of ledger) lb[r.reason] = (lb[r.reason] ?? 0) + 1; lines.push(`  台帳の off の行 ${ledger.length}: ${Object.entries(lb).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${NOT_ON_REASON_JA[k as NotOnReason] ?? (k === "no_exam" ? "試験の組が無い" : "スイッチ名なし")} ${n}`).join("・")}`); }
  return lines;
}

/** 2026-12-02 統括役の決め: 朝の1枚（self-improve）の前に、その晩の組が全部終わった後でもう1回数える（晩の始め 22時の回は前の晩の分になるため）。
 *  JST 4:00〜8:59 の間で、①係の列が空になった時 ②7時台 ③self-improve を流す直前 のどれか。同じ晩は1回。ただし列が空でない時に流した回（complete=false）は、
 *  後で列が空になったらもう1回流す（終わっていなかった組を入れる）。純関数 */
export function notOnMorningDue(last: { key?: string | null; complete?: boolean } | null | undefined, nowMs: number, o: { queueEmpty: boolean; selfImproveDue: boolean }, env: Record<string, string | undefined> = {}): { due: boolean; key: string } {
  const jst = new Date(nowMs + 9 * 3_600_000);
  const key = new Date(nowMs + 9 * 3_600_000 - 12 * 3_600_000).toISOString().slice(0, 10); // 晩の日（exam-night-jobs の nightKeyOf と同じ）
  if ((env.EXAM_NOT_ON_MORNING ?? "").trim().toLowerCase() === "off") return { due: false, key };
  const h = jst.getUTCHours();
  if (h < 4 || h >= 9) return { due: false, key };
  if (last?.key === key && (last.complete || !o.queueEmpty)) return { due: false, key };
  return { due: o.queueEmpty || h >= 7 || o.selfImproveDue, key };
}
