// scripts/lib/nanisotsu-compare.ts — 何卒の決めを2通り（今＝締めの決め resolveCloser の nanisotsu／on＝NANISOTSU_BY_END_ROLE の出口）で出し、竹内さんの実際の文と比べる（純関数・DB/LLM なし）
//
// 2026-12-26 作業員W1（台帳 #1833・統括役の頼み「何卒を ①今の決め（b579ad45 の線）②NANISOTSU_BY_END_ROLE を on にした時の決め の2通りで出し、
//   竹内さんの実際の文と比べる。数えるのは、合った数と、on にすると悪くなる番（竹内さんが付けたのに外す・付けていないのに足す）の数。LLM 0」）:
//   ① 形: 番ごとの分かれ道（入力の点検 → 初回か → 出口が触らない何卒（お手数・依頼）か → 通の終わり方の決め want＝付ける／付けない／決めに無い）と、
//      全部の番の束ね（足すだけ）。どの道の番も束ねで1回だけ数える（道ごとの数の和＝決めのある番の数を自己点検で止める）。
//   ② 前提: 今の決め＝控えの closer.nanisotsu（締めの決め・09/09 の KB b579ad45「お願いの入口だけ」の線・控えに無い番は決めの比べに数えない）。
//      今の下書き＝ai_draft の何卒の有無（決めと下書きは食い違う事がある＝書き手や別の出口が足す）。
//      on＝本番の出口 applyNanisotsuByEndRole（12/24 の決め 8ab7558d）を今の下書きにそのまま当てた結果。初回・お手数の何卒・決めに無い終わり方は出口が触らない＝今の下書きのまま。
//      on の時は書き手への注記と🔚の行も変わるが、それは LLM なしでは写せない＝決めに無い番（undecided）と、その中で竹内さんが付けた番を別に数えて出す。
//      何卒の有無は句の数え（phrase-source の nanisotsu＝挨拶と名前の行を除いた本文の「何卒」）と同じ物差しで、竹内さんの文・今の下書き・on の結果の3つに当てる。
//      初回か（その番より前にこちらの送信が1通も無い）は呼ぶ側が送信の記録から決めて渡す（分からない番は点検の問題にして数えない）。
//   ③ 入れ物: 番の報告は ASCII の鍵と真偽だけ（本文を持たない）・束ねは数だけ・quality_daily の phrase_nanisotsu:*（列は足さない）。
//   ④ 言い直し: 「何卒を付けるかを、今の締めの決めと、通の終わり方の決めを on にした時とで竹内さんの文と比べて数え、on で竹内さんと逆へ動く番が無いかを見る」。
// テスト: scripts/lib/__tests__/nanisotsu-compare.test.ts
import { applyNanisotsuByEndRole, nanisotsuByEndRole } from "../../app/lib/nanisotsu-end-role";
import { bodyOf, closerReasonKey } from "./phrase-source";

/** 何卒の有無（phrase-source の句 nanisotsu と同じ物差し） */
export const NANI_RE = /何卒/;
export const NANI_ROLES = ["first", "task", "viewing_invite", "apply_invite", "check_promise", "keep", "uke", "search_promise", "support", "other"] as const;
export type NaniRole = typeof NANI_ROLES[number];

export type NaniTurnIn = { draft: unknown; sent: unknown; closerNanisotsu?: unknown; closerReason?: unknown; closerKind?: unknown; isFirstContact?: unknown; /** 往復文脈のセル（turnPair.ruleId・ASCII） */ cell?: unknown };
export type NaniTurn = {
  ok: boolean;
  problems: string[];
  /** 控えに締めの決め（closer.nanisotsu の真偽）がある */
  decided: boolean;
  /** 竹内さんの文に何卒 */
  tk: boolean;
  /** 竹内さんの文の最後の行が何卒だけの行 */
  tkLine: boolean;
  /** 今の決め（closer.nanisotsu）・無い番は null */
  now: boolean | null;
  /** 今の下書きに何卒 */
  draft: boolean;
  /** on の結果に何卒 */
  on: boolean;
  /** on の出口が下書きを変えた向き（行を足した／外した）・変えていない番は null */
  change: "add" | "remove" | null;
  role: NaniRole;
  /** 通の終わり方の決め（付ける true／付けない false／決めに無い null）・初回とお手数は null */
  want: boolean | null;
  /** 締めの決めの理由の鍵（phrase-source の closerReasonKey・ASCII） */
  reasonKey: string;
  /** 往復文脈のセル（無い・ASCII でない番は "-"） */
  cell: string;
};

const hasNani = (t: string) => NANI_RE.test(bodyOf(t));

/** 1つの番を比べる（本文は返さない） */
export function naniCompareOf(t: NaniTurnIn): NaniTurn {
  const problems: string[] = [];
  const draftS = typeof t.draft === "string" ? t.draft : "";
  const sentS = typeof t.sent === "string" ? t.sent : "";
  if (typeof t.draft !== "string") problems.push("draft_not_string");
  if (typeof t.sent !== "string") problems.push("sent_not_string");
  const now = typeof t.closerNanisotsu === "boolean" ? t.closerNanisotsu : null;
  if (t.closerNanisotsu !== undefined && t.closerNanisotsu !== null && now === null) problems.push("closer_nanisotsu_not_boolean");
  const reasonKey = closerReasonKey(typeof t.closerReason === "string" ? t.closerReason : null, typeof t.closerKind === "string" ? t.closerKind : null);
  const first = typeof t.isFirstContact === "boolean" ? t.isFirstContact : null;
  if (first === null) problems.push("first_unknown");
  const cellOk = typeof t.cell === "string" && /^[A-Za-z0-9_]{1,40}$/.test(t.cell);
  if (typeof t.cell === "string" && t.cell && !cellOk) problems.push("cell_not_ascii");
  const cell = cellOk ? (t.cell as string) : "-";
  const tk = hasNani(sentS);
  const tkLine = sentS.trim() ? nanisotsuByEndRole(sentS).hasTrailingLine : false;
  const draft = hasNani(draftS);
  const base = { problems, decided: now !== null, tk, tkLine, now, draft, reasonKey, cell };
  if (!draftS.trim() || !sentS.trim() || first === null) {
    if (!draftS.trim() && typeof t.draft === "string") problems.push("draft_empty");
    if (!sentS.trim() && typeof t.sent === "string") problems.push("sent_empty");
    return { ok: false, ...base, on: draft, change: null, role: "other", want: null };
  }
  if (first) return { ok: true, ...base, on: draft, change: null, role: "first", want: null };
  const r = applyNanisotsuByEndRole(draftS, { isFirstContact: false });
  if (!r.verdict) return { ok: true, ...base, on: draft, change: null, role: "task", want: null };
  const change: NaniTurn["change"] = r.change ? (r.text.length < draftS.length ? "remove" : "add") : null;
  return { ok: true, ...base, on: hasNani(r.text), change, role: r.verdict.role, want: r.verdict.want };
}

type Fit = { n: number; tk: number; nowTrue: number; nowFit: number; draftFit: number; onFit: number; better: number; worse: number };
const fit0 = (): Fit => ({ n: 0, tk: 0, nowTrue: 0, nowFit: 0, draftFit: 0, onFit: 0, better: 0, worse: 0 });

export type NaniAggregate = {
  /** ok な番（決めの有無を問わない） */
  turns: number;
  /** ok でない番（入力の問題） */
  bad: number;
  /** 決めのある ok な番（今の決め・今の下書き・on の比べの分母 N） */
  decided: number;
  nowFit: number; draftFit: number; onFit: number;
  /** on で竹内さんの方へ動いた番／逆へ動いた番（何卒の有無が変わった番だけ） */
  better: number; worse: number;
  /** 逆へ動いた番の内訳: 竹内さんが付けたのに外す／付けていないのに足す／外した番のうち竹内さんの何卒が最後の行でない（文の中の何卒） */
  worseRemove: number; worseAdd: number; worseMid: number;
  /** 出口が変えたが何卒の有無は変わらない番（最後の行を外しても文の中に何卒が残る） */
  changeSame: number;
  /** 2回目以降・お手数でない・終わり方の決めに無い番（on でも出口は触らない＝書き手しだい）と、そのうち竹内さんが付けた番 */
  undecided: number; undecidedTk: number;
  first: number; task: number;
  /** 決めの有無を問わない ok な番での今の下書きと on */
  all: { n: number; tk: number; draftFit: number; onFit: number; better: number; worse: number };
  /** 決めのある番を終わり方の道ごと */
  roles: Record<string, Fit>;
  /** 決めのある番を締めの決めの理由ごと */
  reasons: Record<string, Fit>;
  /** 決めのある番を「初回か.締めの決めの理由.セル」ごと（今の決めがどこで竹内さんと食い違うかを読む・例 first.milestone_commit.ANY_CONDITION_CHANGE） */
  decisionCells: Record<string, Fit>;
  problems: Record<string, number>;
};

/** 番の報告を束ねる（数だけ） */
export function aggregateNani(turns: ReadonlyArray<NaniTurn>): NaniAggregate {
  const a: NaniAggregate = {
    turns: 0, bad: 0, decided: 0, nowFit: 0, draftFit: 0, onFit: 0, better: 0, worse: 0, worseRemove: 0, worseAdd: 0, worseMid: 0, changeSame: 0,
    undecided: 0, undecidedTk: 0, first: 0, task: 0, all: { n: 0, tk: 0, draftFit: 0, onFit: 0, better: 0, worse: 0 }, roles: {}, reasons: {}, decisionCells: {}, problems: {},
  };
  for (const t of turns) {
    for (const p of t.problems) a.problems[p] = (a.problems[p] ?? 0) + 1;
    if (!t.ok) { a.bad++; continue; }
    a.turns++;
    const moved = t.on !== t.draft;
    a.all.n++;
    if (t.tk) a.all.tk++;
    if (t.draft === t.tk) a.all.draftFit++;
    if (t.on === t.tk) a.all.onFit++;
    if (moved && t.on === t.tk) a.all.better++;
    if (moved && t.on !== t.tk) a.all.worse++;
    if (!t.decided || t.now === null) continue;
    a.decided++;
    const nowFit = t.now === t.tk, draftFit = t.draft === t.tk, onFit = t.on === t.tk;
    if (nowFit) a.nowFit++;
    if (draftFit) a.draftFit++;
    if (onFit) a.onFit++;
    if (moved && onFit) a.better++;
    if (moved && !onFit) {
      a.worse++;
      if (t.draft && !t.on) { a.worseRemove++; if (t.tk && !t.tkLine) a.worseMid++; }
      if (!t.draft && t.on) a.worseAdd++;
    }
    if (t.change && !moved) a.changeSame++;
    if (t.role === "first") a.first++;
    if (t.role === "task") a.task++;
    if (t.role !== "first" && t.role !== "task" && t.want === null) { a.undecided++; if (t.tk) a.undecidedTk++; }
    const dcKey = `${t.role === "first" ? "first" : "later"}.${t.reasonKey}.${t.cell}`;
    for (const [o, k] of [[a.roles, t.role], [a.reasons, t.reasonKey], [a.decisionCells, dcKey]] as const) {
      const f = o[k] ?? (o[k] = fit0());
      f.n++;
      if (t.tk) f.tk++;
      if (t.now) f.nowTrue++;
      if (nowFit) f.nowFit++;
      if (draftFit) f.draftFit++;
      if (onFit) f.onFit++;
      if (moved && onFit) f.better++;
      if (moved && !onFit) f.worse++;
    }
  }
  return a;
}

const KEY_OK = (k: string) => /^[\x20-\x7e]{1,80}$/.test(k);

/** 束ねの数が揃っているか（揃わなければ書かない） */
export function selfCheckNani(a: NaniAggregate): string[] {
  const bad: string[] = [];
  const sum = (o: Record<string, Fit>, f: keyof Fit) => Object.values(o).reduce((s, x) => s + x[f], 0);
  if (sum(a.roles, "n") !== a.decided) bad.push("roles_sum");
  if (sum(a.reasons, "n") !== a.decided) bad.push("reasons_sum");
  if (sum(a.decisionCells, "n") !== a.decided) bad.push("decision_cells_sum");
  for (const f of ["tk", "nowTrue", "nowFit", "draftFit", "onFit", "better", "worse"] as const) {
    if (sum(a.roles, f) !== sum(a.reasons, f)) bad.push(`roles_reasons_${f}`);
    if (sum(a.roles, f) !== sum(a.decisionCells, f)) bad.push(`roles_cells_${f}`);
  }
  const firstCells = Object.entries(a.decisionCells).filter(([k]) => k.startsWith("first.")).reduce((s, [, x]) => s + x.n, 0);
  if (firstCells !== a.first) bad.push("first_cells");
  if (sum(a.roles, "nowFit") !== a.nowFit || sum(a.roles, "draftFit") !== a.draftFit || sum(a.roles, "onFit") !== a.onFit) bad.push("fit_sum");
  if (sum(a.roles, "better") !== a.better || sum(a.roles, "worse") !== a.worse) bad.push("move_sum");
  if (a.worseRemove + a.worseAdd !== a.worse) bad.push("worse_split");
  if (a.worseMid > a.worseRemove) bad.push("worse_mid");
  if ((a.roles.first?.n ?? 0) !== a.first || (a.roles.task?.n ?? 0) !== a.task) bad.push("first_task");
  if (a.undecidedTk > a.undecided || a.first + a.task + a.undecided > a.decided) bad.push("undecided");
  if (a.decided > a.turns || a.all.n !== a.turns) bad.push("turns");
  if (a.better + a.worse > a.decided || a.all.better + a.all.worse > a.all.n) bad.push("moved");
  for (const k of [...Object.keys(a.roles), ...Object.keys(a.reasons), ...Object.keys(a.decisionCells), ...Object.keys(a.problems)]) if (!KEY_OK(k)) bad.push(`key_not_ascii_or_long:${k.slice(0, 20)}`);
  for (const k of Object.keys(a.roles)) if (!(NANI_ROLES as readonly string[]).includes(k)) bad.push(`unknown_role:${k}`);
  return bad;
}

export type NaniMetricRow = { metric: string; value: number; n: number; detail: Record<string, unknown> };
const rate = (x: number, n: number) => (n ? +(x / n).toFixed(4) : 0);

/** quality_daily の phrase_nanisotsu:*（率は 0〜1・数は件数） */
export function naniMetricRows(a: NaniAggregate): NaniMetricRow[] {
  const N = a.decided;
  const rows: NaniMetricRow[] = [
    { metric: "phrase_nanisotsu:now_fit", value: rate(a.nowFit, N), n: N, detail: { fit: a.nowFit } },
    { metric: "phrase_nanisotsu:draft_fit", value: rate(a.draftFit, N), n: N, detail: { fit: a.draftFit } },
    { metric: "phrase_nanisotsu:on_fit", value: rate(a.onFit, N), n: N, detail: { fit: a.onFit } },
    { metric: "phrase_nanisotsu:on_better", value: a.better, n: N, detail: {} },
    { metric: "phrase_nanisotsu:on_worse", value: a.worse, n: N, detail: { remove: a.worseRemove, add: a.worseAdd, mid: a.worseMid, changeSame: a.changeSame } },
    { metric: "phrase_nanisotsu:on_undecided", value: a.undecided, n: N, detail: { tk: a.undecidedTk, first: a.first, task: a.task } },
    { metric: "phrase_nanisotsu:all_draft_fit", value: rate(a.all.draftFit, a.all.n), n: a.all.n, detail: { fit: a.all.draftFit, tk: a.all.tk } },
    { metric: "phrase_nanisotsu:all_on_fit", value: rate(a.all.onFit, a.all.n), n: a.all.n, detail: { fit: a.all.onFit } },
    { metric: "phrase_nanisotsu:all_on_worse", value: a.all.worse, n: a.all.n, detail: { better: a.all.better } },
  ];
  for (const [k, f] of Object.entries(a.roles)) rows.push({ metric: `phrase_nanisotsu:role.${k}`, value: rate(f.onFit, f.n), n: f.n, detail: { ...f } });
  for (const [k, f] of Object.entries(a.reasons)) rows.push({ metric: `phrase_nanisotsu:reason.${k}`, value: rate(f.nowFit, f.n), n: f.n, detail: { ...f } });
  for (const [k, f] of Object.entries(a.decisionCells)) rows.push({ metric: `phrase_nanisotsu:cell.${k}`, value: rate(f.nowFit, f.n), n: f.n, detail: { ...f } });
  return rows;
}

/** 今の決めが竹内さんと食い違う型の上位（外れの数の多い順・鍵と数だけ） */
export function naniDecisionMisses(a: NaniAggregate, top = 5): Array<{ key: string; n: number; miss: number; nowTrue: number; tk: number; draftFit: number; onFit: number }> {
  return Object.entries(a.decisionCells)
    .map(([key, f]) => ({ key, n: f.n, miss: f.n - f.nowFit, nowTrue: f.nowTrue, tk: f.tk, draftFit: f.draftFit, onFit: f.onFit }))
    .filter((x) => x.miss > 0)
    .sort((x, y) => y.miss - x.miss || (x.key < y.key ? -1 : 1))
    .slice(0, top);
}

/** 報告の1行（「何卒: 今 X/N・on Y/N・on で悪くなる Z」＋内訳） */
export function naniSummaryLine(a: NaniAggregate): string {
  const N = a.decided;
  return `何卒: 今の決め ${a.nowFit}/${N}・今の下書き ${a.draftFit}/${N}・on ${a.onFit}/${N}・on で悪くなる ${a.worse}（付けたのに外す ${a.worseRemove}・付けていないのに足す ${a.worseAdd}）・良くなる ${a.better}・決めに無い ${a.undecided}（うち竹内さんが付けた ${a.undecidedTk}）`;
}
