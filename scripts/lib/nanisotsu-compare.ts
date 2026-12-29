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
//
// 2026-12-26 作業員W1（#1833・統括役の頼み 23時台「b579ad45 の本文『初回は付ける』に合わせ…既定 off のスイッチ」「数え直しは --write と同じ 0円の道」）:
//   3つ目の決め fe＝NANISOTSU_FIRST_ENTRANCE を on にした時の締めの決め（本番と同じ関数 firstEntranceNanisotsu を控えの決めに当てる）。
//   当てるのは 初回 かつ 控えの理由の鍵が milestone_commit（resolveCloser の同じ分かれ道）の番だけ。下書きの見込み＝決めを付けるに変えた番は何卒あり（🔚の行に何卒が載る）・他は今の下書き。
//   悪くなるの見方は竹内さんの手の直し（統括役の決め）: 合う＝下書きに無い何卒を竹内さんが足した番・逆＝下書きの何卒を竹内さんが外した番（0 であること）。
//   付けずに送った番（そのまま／ほかを直した）は悪化に数えない（分けて数えるだけ）。月ごと（YYYY-MM）にも束ねる（直近の効きを読む）。
//
// 2026-12-29 作業員W1（台帳 #2058・KB 8a0894d7・統括役の決め 12/29）: 4つ目の決め ps＝NANISOTSU_END_ROLE_PS_COND を on にした時の出口
//   （2回目以降の PS_CONDITION_CHANGE だけ・足すだけ・締めのあいさつがあれば足さない）を今の下書きに当てた見込みと、竹内さんの手の直しで分けた数（合う／付けずに送った）。
//   on の後の戻しの合図（統括役 12/29「竹内さんが、出口の足した何卒を消して送った」番）は本番の出口の控え（exitEdits の名前 nanisotsuPsCond）がある番で
//   竹内さんの文に何卒が無い番を数える（ps_cond_removed_by_sender・1つでも出たら統括役へ）。
// テスト: scripts/lib/__tests__/nanisotsu-compare.test.ts
import { applyNanisotsuByEndRole, nanisotsuByEndRole, NANISOTSU_PS_COND_CELL } from "../../app/lib/nanisotsu-end-role";
import { firstEntranceNanisotsu } from "../../app/lib/nanisotsu-first-entrance";
import { bodyOf, closerReasonKey } from "./phrase-source";

/** 何卒の有無（phrase-source の句 nanisotsu と同じ物差し） */
export const NANI_RE = /何卒/;
export const NANI_ROLES = ["first", "task", "viewing_invite", "apply_invite", "check_promise", "keep", "uke", "search_promise", "support", "other"] as const;
export type NaniRole = typeof NANI_ROLES[number];
/** 本番の出口の控え（postprocess.exitEdits の exit）で、このセルの足すだけの出口が付ける名前（generate-reply と同じ字） */
export const PS_COND_EXIT_NAME = "nanisotsuPsCond";

export type NaniTurnIn = { draft: unknown; sent: unknown; closerNanisotsu?: unknown; closerReason?: unknown; closerKind?: unknown; isFirstContact?: unknown; /** 往復文脈のセル（turnPair.ruleId・ASCII） */ cell?: unknown; /** 番の時刻（ISO・月の束ねだけに使う） */ at?: unknown;
  /** 本番の出口の控えの名前（postprocess.exitEdits[].exit）・無い番は省略 */ exitNames?: unknown };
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
  /** 竹内さんが下書きを手で直した（空白を除いて送った文と下書きが違う） */
  edited: boolean;
  /** NANISOTSU_FIRST_ENTRANCE を on にした時の締めの決め（今の決めの無い番は null） */
  feNow: boolean | null;
  /** 初回の入口が今の決めを付けないから付けるに変えた番 */
  feChanged: boolean;
  /** 下書きの見込み（feChanged の番は何卒あり・他は今の下書き） */
  feDraft: boolean;
  /** 番の月（YYYY-MM・分からない番は "-"） */
  month: string;
  /** 2回目以降の PS_CONDITION_CHANGE の ok な番（ps の出口が当たる番・#2058） */
  psCell: boolean;
  /** ps の出口（足すだけ）を今の下書きに当てた結果に何卒（当たらない番は今の下書き） */
  ps: boolean;
  /** ps の出口が足した番 */
  psAdded: boolean;
  /** 本番の出口の控えに ps の出口（nanisotsuPsCond）の名前がある番（on の後に本番で足した番） */
  psExit: boolean;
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
  const norm = (x: string) => x.replace(/\s+/g, "");
  const edited = norm(sentS) !== norm(draftS);
  const fe = now !== null && reasonKey === "milestone_commit" ? firstEntranceNanisotsu(now, { isFirstContact: first, on: true }) : { nanisotsu: now, changed: false };
  const atS = typeof t.at === "string" ? t.at : "";
  const month = /^\d{4}-\d{2}/.test(atS) ? atS.slice(0, 7) : "-";
  const psCell = cell === NANISOTSU_PS_COND_CELL && first === false && !!draftS.trim() && !!sentS.trim();
  const psR = psCell ? applyNanisotsuByEndRole(draftS, { isFirstContact: false, addOnly: true }) : null;
  const psExit = Array.isArray(t.exitNames) && t.exitNames.some((x) => x === PS_COND_EXIT_NAME);
  const base = { problems, decided: now !== null, tk, tkLine, now, draft, reasonKey, cell, edited, feNow: fe.nanisotsu, feChanged: fe.changed, feDraft: fe.changed ? true : draft, month,
    psCell, ps: psR?.change ? hasNani(psR.text) : draft, psAdded: !!psR?.change, psExit };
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
/** 初回の入口（fe）の数: 決めと下書きの見込みの当たり・変えた番を竹内さんの手の直しで分ける */
export type FeCount = {
  nowFit: number; draftFit: number; changed: number;
  /** 下書きに無い何卒を竹内さんが足した（新しい決めと合う） */ agree: number;
  /** 下書きの何卒を竹内さんが外した（新しい決めと逆・0 であること） */ against: number;
  /** 変えた番のうち下書きに何卒があった番（外した＝against の分母） */ draftYes: number;
  /** 下書きにあり竹内さんも残した */ bothYes: number;
  /** 下書きに無く竹内さんも付けずに送った（悪化に数えない）・そのうち手を入れずにそのまま／ほかを直した */ notAdded: number; notAddedSame: number; notAddedEdited: number;
};
const fe0 = (): FeCount => ({ nowFit: 0, draftFit: 0, changed: 0, agree: 0, against: 0, draftYes: 0, bothYes: 0, notAdded: 0, notAddedSame: 0, notAddedEdited: 0 });
/** 月ごと: base* は今の決め・今の下書きの当たり（fe の nowFit・draftFit と並べる） */
export type FeMonth = { n: number; baseNowFit: number; baseDraftFit: number } & FeCount;
const fit0 = (): Fit => ({ n: 0, tk: 0, nowTrue: 0, nowFit: 0, draftFit: 0, onFit: 0, better: 0, worse: 0 });
/** ps の出口（2回目以降の PS_CONDITION_CHANGE・足すだけ・#2058）の数: 決めの有無を問わない ok な番 */
export type PsCount = {
  n: number; tk: number; draftFit: number; psFit: number;
  /** 出口が足した番・そのうち竹内さんも付けた（合う）／付けずに送った（悪化に数えない・そのまま／ほかを直した） */ added: number; agree: number; notAdded: number; notAddedSame: number; notAddedEdited: number;
  /** 本番の出口の控えに ps の名前がある番（on の後）・そのうち竹内さんが何卒を消して送った番（戻しの合図・0 であること） */ prodAdded: number; prodRemovedBySender: number;
};
const ps0 = (): PsCount => ({ n: 0, tk: 0, draftFit: 0, psFit: 0, added: 0, agree: 0, notAdded: 0, notAddedSame: 0, notAddedEdited: 0, prodAdded: 0, prodRemovedBySender: 0 });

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
  /** 決めのある番で NANISOTSU_FIRST_ENTRANCE を on にした時（初回の入口） */
  fe: FeCount;
  /** 決めのある番を月ごと（今の決め・今の下書きと fe を並べる） */
  feMonths: Record<string, FeMonth>;
  /** NANISOTSU_END_ROLE_PS_COND を on にした時（2回目以降の PS_CONDITION_CHANGE・足すだけ・#2058）と、on の後の戻しの合図 */
  ps: PsCount;
  problems: Record<string, number>;
};

/** 番の報告を束ねる（数だけ） */
export function aggregateNani(turns: ReadonlyArray<NaniTurn>): NaniAggregate {
  const a: NaniAggregate = {
    turns: 0, bad: 0, decided: 0, nowFit: 0, draftFit: 0, onFit: 0, better: 0, worse: 0, worseRemove: 0, worseAdd: 0, worseMid: 0, changeSame: 0,
    undecided: 0, undecidedTk: 0, first: 0, task: 0, all: { n: 0, tk: 0, draftFit: 0, onFit: 0, better: 0, worse: 0 }, roles: {}, reasons: {}, decisionCells: {}, fe: fe0(), feMonths: {}, ps: ps0(), problems: {},
  };
  for (const t of turns) {
    for (const p of t.problems) a.problems[p] = (a.problems[p] ?? 0) + 1;
    if (!t.ok) { a.bad++; continue; }
    a.turns++;
    if (t.psExit) { a.ps.prodAdded++; if (!t.tk) a.ps.prodRemovedBySender++; }
    if (t.psCell) {
      const p = a.ps;
      p.n++;
      if (t.tk) p.tk++;
      if (t.draft === t.tk) p.draftFit++;
      if (t.ps === t.tk) p.psFit++;
      if (t.psAdded) { p.added++; if (t.tk) p.agree++; else { p.notAdded++; if (t.edited) p.notAddedEdited++; else p.notAddedSame++; } }
    }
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
    const mo = a.feMonths[t.month] ?? (a.feMonths[t.month] = { n: 0, baseNowFit: 0, baseDraftFit: 0, ...fe0() });
    mo.n++;
    if (nowFit) mo.baseNowFit++;
    if (draftFit) mo.baseDraftFit++;
    for (const c of [a.fe, mo]) {
      if (t.feNow === t.tk) c.nowFit++;
      if (t.feDraft === t.tk) c.draftFit++;
      if (!t.feChanged) continue;
      c.changed++;
      if (t.draft) { c.draftYes++; if (t.tk) c.bothYes++; else c.against++; }
      else if (t.tk) c.agree++;
      else { c.notAdded++; if (t.edited) c.notAddedEdited++; else c.notAddedSame++; }
    }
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
  // 初回の入口（fe）: 変えた番の分け方が漏れなく重ならない・当たりの差が変えた番の内訳と合う・月の和が全体と合う
  const fe = a.fe;
  if (fe.agree + fe.against + fe.notAdded + fe.bothYes !== fe.changed) bad.push("fe_split");
  if (fe.notAddedSame + fe.notAddedEdited !== fe.notAdded) bad.push("fe_not_added_split");
  if (fe.draftYes !== fe.against + fe.bothYes) bad.push("fe_draft_yes");
  if (fe.nowFit - a.nowFit !== (fe.agree + fe.bothYes) - (fe.against + fe.notAdded)) bad.push("fe_now_delta");
  if (fe.draftFit - a.draftFit !== fe.agree - fe.notAdded) bad.push("fe_draft_delta");
  if (fe.changed > a.first) bad.push("fe_changed_not_first");
  const ms = Object.values(a.feMonths);
  const msum = (f: keyof FeMonth) => ms.reduce((s, x) => s + x[f], 0);
  if (msum("n") !== a.decided || msum("baseNowFit") !== a.nowFit || msum("baseDraftFit") !== a.draftFit) bad.push("fe_months_base");
  for (const f of ["nowFit", "draftFit", "changed", "agree", "against", "draftYes", "bothYes", "notAdded", "notAddedSame", "notAddedEdited"] as const) if (msum(f) !== fe[f]) bad.push(`fe_months_${f}`);
  for (const k of Object.keys(a.feMonths)) if (!/^(?:\d{4}-\d{2}|-)$/.test(k)) bad.push(`fe_month_key:${k.slice(0, 10)}`);
  // ps（#2058）: 足した番の分け方が漏れなく重ならない・当たりの差が足した番の内訳と合う（足すだけ＝外さない）・戻しの合図は本番で足した番の中だけ
  const ps = a.ps;
  if (ps.agree + ps.notAdded !== ps.added) bad.push("ps_split");
  if (ps.notAddedSame + ps.notAddedEdited !== ps.notAdded) bad.push("ps_not_added_split");
  if (ps.psFit - ps.draftFit !== ps.agree - ps.notAdded) bad.push("ps_fit_delta");
  if (ps.added > ps.n || ps.tk > ps.n || ps.n > a.turns) bad.push("ps_n");
  if (ps.prodRemovedBySender > ps.prodAdded || ps.prodAdded > a.turns) bad.push("ps_prod");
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
  // 初回の入口（NANISOTSU_FIRST_ENTRANCE を on にした時・#1833）: 決め・下書きの見込み・手の直し（value＝逆＝下書きの何卒を竹内さんが外した番）・月ごと
  const fe = a.fe;
  rows.push(
    { metric: "phrase_nanisotsu:first_entrance_now_fit", value: rate(fe.nowFit, N), n: N, detail: { fit: fe.nowFit, base: a.nowFit, changed: fe.changed } },
    { metric: "phrase_nanisotsu:first_entrance_draft_fit", value: rate(fe.draftFit, N), n: N, detail: { fit: fe.draftFit, base: a.draftFit } },
    { metric: "phrase_nanisotsu:first_entrance_hand", value: fe.against, n: fe.changed, detail: { ...fe } },
  );
  for (const [k, m] of Object.entries(a.feMonths)) rows.push({ metric: `phrase_nanisotsu:first_entrance_month.${k}`, value: rate(m.draftFit, m.n), n: m.n, detail: { ...m } });
  // 2回目以降の PS_CONDITION_CHANGE の足すだけの出口（NANISOTSU_END_ROLE_PS_COND・#2058）: 見込みの当たりと、on の後の戻しの合図（value＝竹内さんが消して送った番・0 であること）
  const ps = a.ps;
  rows.push(
    { metric: "phrase_nanisotsu:ps_cond_fit", value: rate(ps.psFit, ps.n), n: ps.n, detail: { ...ps } },
    { metric: "phrase_nanisotsu:ps_cond_removed_by_sender", value: ps.prodRemovedBySender, n: ps.prodAdded, detail: {} },
  );
  return rows;
}

/** 報告の1行（2回目以降の PS_CONDITION_CHANGE の足すだけの出口を on にした時・#2058） */
export function naniPsCondLine(a: NaniAggregate): string {
  const p = a.ps;
  return `何卒の PS_CONDITION_CHANGE の2回目以降（NANISOTSU_END_ROLE_PS_COND を on・足すだけ）: 番 ${p.n}（竹内さんが付けた ${p.tk}）・下書き ${p.draftFit}→見込み ${p.psFit}/${p.n}・足す ${p.added}（合う ${p.agree}・付けずに送った ${p.notAdded}＝そのまま ${p.notAddedSame}・ほかを直した ${p.notAddedEdited}）・外す 0｜本番で足した番 ${p.prodAdded}・竹内さんが消して送った ${p.prodRemovedBySender}（戻しの合図・0 であること）`;
}

/** 報告の1行（初回の入口を on にした時: 決め・下書きの見込み・手の直し・直近の月） */
export function naniFirstEntranceLine(a: NaniAggregate, recentMonths = 2): string {
  const fe = a.fe, N = a.decided;
  const keys = Object.keys(a.feMonths).filter((k) => k !== "-").sort().slice(-recentMonths);
  const r = keys.reduce((s, k) => { const m = a.feMonths[k]; return { n: s.n + m.n, base: s.base + m.baseDraftFit, fe: s.fe + m.draftFit }; }, { n: 0, base: 0, fe: 0 });
  const sign = (x: number) => (x > 0 ? `+${x}` : String(x));
  return `何卒の初回の入口（NANISOTSU_FIRST_ENTRANCE を on）: 変える番 ${fe.changed}・決め ${a.nowFit}→${fe.nowFit}/${N}・下書きの見込み ${a.draftFit}→${fe.draftFit}/${N}（${keys.join("〜") || "-"} ${sign(r.fe - r.base)}・${r.n}番）・手の直し 合う ${fe.agree}・逆 ${fe.against}・下書きに何卒があった番で外した ${fe.against}/${fe.draftYes}・付けずに送った ${fe.notAdded}（そのまま ${fe.notAddedSame}・ほかを直した ${fe.notAddedEdited}＝悪化に数えない）`;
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
