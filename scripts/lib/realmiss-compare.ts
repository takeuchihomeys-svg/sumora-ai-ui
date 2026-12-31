// scripts/lib/realmiss-compare.ts — 本物の外れの表の夜の比べ（main の組 × 作った直しを全部 on の組・純関数・DB なし・LLM なし）
//
// 2026-12-23 W2（統括役の頼み・KB a42e7458・台帳 #1428）:
//   1回の答えの道は、本番の物差し（見張り line_watch_turns）と同じ線で読む＝表を作った時と同じ:
//     ・ブレインが AIX → ブレインの AIX の種類（brain-exam-score.brainPathCode）
//     ・ブレインが返信 → 下書きの文の約束（customer-sim-shadow.staffActsOf＝見張りの draft_acts と同じ網）→ 返信／2段:<種類>
//       （brain-exam の --no-judge の下書きの符号は「返信」に寄る＝約束の外れが見えないので使わない）
//     ・下書きが無い回（生成に失敗・下書きなし）はブレインの符号（brain-exam が下書きの段を外してブレインの段で採るのと同じ）
//   合否は spec の accept／mustNot（brain-exam-score.judgePath）。回の失敗・混ざり（pcMismatch）は数えない（理由ごとに数える）
//   問題ごとの率＝合格の回／数えた回。良くなった＝on の率が main より上・悪くなった＝下。確かな悪化＝main の回が全部合格で on の回が全部不合格
//   札ごと（型M・頼まれていない約束（入口で外れ）・言ってはいけない:スタッフに無い約束・まとまりで道が動いた）と外れ／守り・場面で分けて出す
// 2026-12-24 W1（統括役の頼み）: 片方の組の返信の回が全部「ブレイン（下書きなし）」で、もう片方が全部「下書きの文」の問題は段が違う＝悪化・直りに数えず「比べられない（段が違う）」
//   （rt-on-1223: main の下書きが審査の網で止まり q777・q673・q674 が main はブレインの返信 ○・on は下書きの文の約束 ✕＝偽の悪化）。AIX・2択の回は段に関わらず比べる
// 2026-12-30 W2（台帳 #1649・竹内さんの決め c6366918・KB 2cea51db・統括役 12/30 16時台の OK）: 竹内さんの基準で判定する（compareGroups に ownerOf を渡した時）。
//   理解の書面 ① 形＝分かれ道（判定の「数える」手の中で正解の元により3つ: 数える＝竹内さんの送信・竹内さんの決め／参考＝従業員の送信・分からない／今まで通り＝札なし・印が違う）。
//      新しい手・新しい札付けは足さない。分ける関数は scripts/lib/exam-owner-standard.ts の ownerStandardIndex の1つ（段上げの門 audit-night-results と同じ）
//   ② 前提: 札は W1 の毎晩の表 writer-labels.json（晩の費用0の仕事で試験の前に出来る）。表が無い・読めない・止めた（AUTO_STAGE_OWNER_STANDARD=off）晩は今まで通り全部で判定し、その訳を1行に出す。
//      作り直した問題（第2の竹内の一手）は正解の元が変わる＝W1 の表で数える側に入る
//   ③ 入れ物: 表の欄は足りている（DB の列は足さない）。足すのは読む口だけ＝std（数える問題の和・参考の和）と judgeWorseOf（判定の悪化＝半分ずつの合図）・晩の控えの std
//   ④ 言い直し（私の要約）: 従業員の番の問題は第2の竹内の一手に作り直すまで判定の良くなった・悪くなったに数えず参考に並べる。数えるのは竹内さんの送信と決めの問題だけ。札は W1 の表1つだけを読む。
//   統括役の OK: 7晩は全部と並べる・判定は1晩目から竹内さんの基準・守りは作り直すまで参考・同じ守りで参考の悪化が3晩続いたら作り直しの先頭（realmiss-night.rebuildFirstOf）・
//   数える問題が10問未満の晩は黄（realmiss-night の thin）。採点の要約（brain-exam.ts）は変えない（朝の行 C の exam-owner-pass で出す・試験の道具の鍵を変えない）
import { staffActsOf } from "../../app/lib/customer-sim-shadow";
import { brainPathCode, judgePath, type PathCode } from "./brain-exam-score";
import { FIXED_TAG, MUSTNOT_PROMISE_TAG, replyCodesOf } from "./realmiss-table";
import type { OwnerStd } from "./exam-owner-standard";
import { REALMISS_STD_MIN, stdCounted, stdText, type NightStd } from "./realmiss-night";

export type ExamRowLite = {
  id: string; rep: number;
  brain: Record<string, unknown> | null;
  draft?: { text: string | null; skipped?: string; code?: string } | null;
  draftSkippedNote?: string;
  error?: string;
  pcMismatch?: string[];
};
/** 表の行（kind added＝表に無い1本ずつの試験の問題を比べに足した物・統括役 12/23） */
export type TableRowLite = { id: string; kind: "miss" | "guard" | "added"; watch: number; scene: string; tags: string[] };
export type SpecLite = { id: string; accept: string[]; mustNot?: string[] };

/** 札ごとに分けて出す札（決まった順）。2026-12-24 W2（統括役 12/24）: 直し済み（直す前の番）も分けて出す＝今夜の on の組の効き目に混ぜない */
export const SPLIT_TAGS = ["型M", "頼まれていない約束（入口で外れ）", MUSTNOT_PROMISE_TAG, "まとまりで道が動いた", FIXED_TAG] as const;
/** 2026-12-23 W2（統括役の頼み）: 竹内さんの決めの札「決め:<KB の id 頭8字>」＝その決めのスイッチで直るかを分けて見る（札ごとに1問ずつの動きも出す） */
export const DECISION_TAG_RE = /^決め:[0-9a-f]{8}$/;

export type RouteRead = { code: PathCode; from: "ブレイン（AIX）" | "下書きの文" | "ブレイン（下書きなし）" | "ブレイン（2択）" };
/** 1回の答えの道（純関数） */
export function finalRouteOf(r: ExamRowLite): RouteRead | null {
  const b = r.brain;
  if (!b) return null;
  const bb = b as Parameters<typeof brainPathCode>[0] & { reply_mode?: unknown; two_choice_mode?: unknown };
  if (bb && bb.two_choice_mode) return { code: brainPathCode(bb), from: "ブレイン（2択）" };
  if (String(bb?.reply_mode ?? "") === "aix") return { code: brainPathCode(bb), from: "ブレイン（AIX）" };
  const text = String(r.draft?.text ?? "").trim();
  // 約束があれば総称の「2段」も足す（brainPathCode の two_stage と同じ形＝言ってはいけない道が「2段」だけの問題でも当たる・12/23 q167）
  if (text) { const kinds = replyCodesOf(staffActsOf(text)); const codes = kinds.some((c) => c.startsWith("2段:")) ? [...kinds, "2段"] : kinds; return { code: { codes, hard: codes, label: kinds.join("|") }, from: "下書きの文" }; }
  return { code: brainPathCode(bb), from: "ブレイン（下書きなし）" };
}

export type RowVerdict = { ok: boolean; label: string; from: RouteRead["from"] } | { skip: string };
/** 1回の合否（純関数） */
export function rowVerdictOf(r: ExamRowLite, s: SpecLite | undefined): RowVerdict {
  if (!s) return { skip: "spec に無い問題" };
  if (r.error) return { skip: "回の失敗" };
  if (r.pcMismatch?.length) return { skip: "条件の混ざり" };
  const rt = finalRouteOf(r);
  if (!rt) return { skip: "ブレインの答えが無い" };
  const v = judgePath(rt.code, s.accept, s.mustNot ?? []);
  return { ok: v.ok, label: rt.code.label, from: rt.from };
}

export type ProblemTally = { id: string; n: number; pass: number; labels: string[]; skips: string[]; /** 2026-12-24 W1: 数えた回の道の読み方（段が違う組の見分け） */ froms?: Array<RouteRead["from"]> };
/** 問題ごとの数（純関数） */
export function tallyRows(rows: ReadonlyArray<ExamRowLite>, specs: ReadonlyMap<string, SpecLite>): Map<string, ProblemTally> {
  const m = new Map<string, ProblemTally>();
  for (const r of rows) {
    const t = m.get(r.id) ?? { id: r.id, n: 0, pass: 0, labels: [], skips: [], froms: [] };
    const v = rowVerdictOf(r, specs.get(r.id));
    if ("skip" in v) t.skips.push(v.skip);
    else { t.n++; if (v.ok) t.pass++; t.labels.push(`${v.ok ? "○" : "✕"}${v.label}`); (t.froms ??= []).push(v.from); }
    m.set(r.id, t);
  }
  return m;
}
const rateOf = (t: ProblemTally | undefined): number | null => (t && t.n ? t.pass / t.n : null);
export const STAGE_DIFF_WHY = "段が違う";
/**
 * 2026-12-24 作業員W2（#1669・12/23 の晩 rt-main-1223 は鍵が要る読みが 220〜230回欠けた・後に流れた rt-on-1223 は 83〜192回）:
 *   main の組は先に流れるので、新しい問題の「鍵が要る読み」（近い竹内さんの番など）が控えに無いまま回り、その後の解き（係の after）で控えができて、
 *   後の全部 on の組だけが材料の揃った形で回る＝直りと悪化に材料の差が入る。どちらかの組で欠けた問題は比べない（両方の数には出す）
 */
export const MAT_MISS_WHY = "材料が欠けた";
/** 2026-12-25 W2（#1698 ⑤）: 鍵が要る読みが欠けた組（純関数・無ければ null）。朝の1行が訳の文を読み直さずに組ごとに数える */
export function matMissSideOf(id: string, mm: { main: ReadonlySet<string>; on: ReadonlySet<string> } | null | undefined): "main" | "on" | "both" | null {
  if (!mm) return null;
  const a = mm.main.has(id), b = mm.on.has(id);
  return a && b ? "both" : a ? "main" : b ? "on" : null;
}
/** 片方でも鍵が要る読みが欠けた問題の訳（純関数・無ければ null） */
export function matMissWhyOf(id: string, mm: { main: ReadonlySet<string>; on: ReadonlySet<string> } | null | undefined): string | null {
  const side = matMissSideOf(id, mm);
  return side ? `${MAT_MISS_WHY}（${side === "both" ? "両方" : side === "main" ? "main だけ" : "全部 on だけ"}・鍵が要る読みの控えが無かった）` : null;
}
/**
 * 2026-12-25 作業員W2（#1669 ②・統括役 12/25 4時「表の結果に審査の事情で測れない数を main と on で並べる（12/23 は main 36%・on 15% が null で母数が食い違った）」）:
 *   片方の組で数えられる回が無く、その組の口（<label>.out.log）に網の止まり（審査の事情で Claude に回り deepseek-all の歯止めで止まった null）があった問題は
 *   「審査の事情で測れない」（組つき）。数えられる回のある問題は今まで通り比べる（止まった回は数えない）
 */
export const NET_STOP_WHY = "審査の事情で測れない";
export function netStopSideOf(id: string, noMain: boolean, noOn: boolean, ns: { main: ReadonlySet<string>; on: ReadonlySet<string> } | null | undefined): "main" | "on" | "both" | null {
  if (!ns) return null;
  const a = noMain && ns.main.has(id), b = noOn && ns.on.has(id);
  return a && b ? "both" : a ? "main" : b ? "on" : null;
}
/** 2つの組の返信の回の段が違うか（純関数）。片方の返信の回が全部「ブレイン（下書きなし）」で、もう片方が全部「下書きの文」の時だけ（混ざった組・AIX だけの組は比べる） */
export function stageDiffOf(main: ProblemTally | null, on: ProblemTally | null): string | null {
  const kinds = (t: ProblemTally | null) => { const f = t?.froms ?? []; return { noDraft: f.filter((x) => x === "ブレイン（下書きなし）").length, draft: f.filter((x) => x === "下書きの文").length }; };
  const a = kinds(main), b = kinds(on);
  if (a.noDraft && !a.draft && b.draft && !b.noDraft) return `${STAGE_DIFF_WHY}（main はブレイン（下書きなし）${a.noDraft}回・全部 on は下書きの文 ${b.draft}回）`;
  if (b.noDraft && !b.draft && a.draft && !a.noDraft) return `${STAGE_DIFF_WHY}（main は下書きの文 ${a.draft}回・全部 on はブレイン（下書きなし）${b.noDraft}回）`;
  return null;
}

export type PairRow = { id: string; kind: "miss" | "guard" | "added"; watch: number; scene: string; tags: string[]; main: ProblemTally | null; on: ProblemTally | null; move: "良くなった" | "悪くなった" | "同じ" | "比べられない"; sure: "確かな悪化" | "確かな直り" | null; /** 2026-12-24 W1: 比べられない訳（段が違う） */ why?: string; /** 2026-12-25 W2（#1698 ⑤）: 材料が欠けた組 */ matSide?: "main" | "on" | "both"; /** 2026-12-25 W2（#1669 ②）: 審査の事情の網で止まり数えられる回が無かった組 */ netSide?: "main" | "on" | "both" };
export type GroupSum = { n: number; compared: number; mainPass: number; onPass: number; mainReps: number; onReps: number; better: string[]; worse: string[]; sureWorse: string[]; sureBetter: string[]; /** 2026-12-24 W1: 段が違って比べなかった問題 */ stageDiff: string[]; /** 2026-12-24 W2（#1669）: 片方の組だけ鍵が要る読みが欠けて比べなかった問題 */ matMiss: string[]; /** 2026-12-25 W2（#1669 ②）: 審査の事情の網で止まり比べなかった問題 */ netStop: string[]; /** 2026-12-25 W2（#1669 ②）: 両方で測れた（比べた）問題だけの合格の回（main と全部 on の母数をそろえた数） */ cmpMainPass: number; cmpMainReps: number; cmpOnPass: number; cmpOnReps: number };
/** 2026-12-30 W2（#1649）: 竹内さんの基準の和（ownerOf を渡した時だけ）。all〜added＝数える問題（owner と none）だけ・refAll／refGuard＝参考の問題だけ・n＝表の問題の数え方ごとの数・refIds＝参考の問題 */
export type StdReport = { n: Record<OwnerStd, number>; all: GroupSum; miss: GroupSum; guard: GroupSum; added: GroupSum; refAll: GroupSum; refGuard: GroupSum; refIds: string[] };
export type CompareReport = { pairs: PairRow[]; all: GroupSum; miss: GroupSum; guard: GroupSum; added: GroupSum; byTag: Record<string, GroupSum>; byScene: Record<string, GroupSum>; notRun: { main: string[]; on: string[] }; skips: { main: Record<string, number>; on: Record<string, number> }; std?: StdReport };

function emptySum(): GroupSum { return { n: 0, compared: 0, mainPass: 0, onPass: 0, mainReps: 0, onReps: 0, better: [], worse: [], sureWorse: [], sureBetter: [], stageDiff: [], matMiss: [], netStop: [], cmpMainPass: 0, cmpMainReps: 0, cmpOnPass: 0, cmpOnReps: 0 }; }
function addTo(s: GroupSum, p: PairRow) {
  s.n++;
  if (p.main) { s.mainPass += p.main.pass; s.mainReps += p.main.n; }
  if (p.on) { s.onPass += p.on.pass; s.onReps += p.on.n; }
  if (p.move === "比べられない") { if (p.why?.startsWith(STAGE_DIFF_WHY)) s.stageDiff.push(p.id); else if (p.why?.startsWith(MAT_MISS_WHY)) s.matMiss.push(p.id); else if (p.why?.startsWith(NET_STOP_WHY)) s.netStop.push(p.id); return; }
  s.compared++;
  if (p.main) { s.cmpMainPass += p.main.pass; s.cmpMainReps += p.main.n; }
  if (p.on) { s.cmpOnPass += p.on.pass; s.cmpOnReps += p.on.n; }
  if (p.move === "良くなった") s.better.push(p.id);
  if (p.move === "悪くなった") s.worse.push(p.id);
  if (p.sure === "確かな悪化") s.sureWorse.push(p.id);
  if (p.sure === "確かな直り") s.sureBetter.push(p.id);
}
/** 2つの組を比べる（純関数）。表の行の順に並べる */
export function compareGroups(o: { table: ReadonlyArray<TableRowLite>; specs: ReadonlyMap<string, SpecLite>; main: ReadonlyArray<ExamRowLite>; on: ReadonlyArray<ExamRowLite>; /** 2026-12-24 W2: 組ごとの鍵が要る読みが欠けた問題（<label>.matmiss.json） */ matMiss?: { main: ReadonlySet<string>; on: ReadonlySet<string> } | null; /** 2026-12-25 W2（#1669 ②）: 組ごとに網の止まりがあった問題（<label>.out.log） */ netStop?: { main: ReadonlySet<string>; on: ReadonlySet<string> } | null; /** 2026-12-30 W2（#1649）: 問題ごとの数え方（exam-owner-standard.ownerStandardIndex の of）。渡すと std を足す（判定は std・全部は今まで通り並べる） */ ownerOf?: ((id: string) => OwnerStd) | null }): CompareReport {
  const tm = tallyRows(o.main, o.specs), to = tallyRows(o.on, o.specs);
  const pairs: PairRow[] = o.table.map((t) => {
    const main = tm.get(t.id) ?? null, on = to.get(t.id) ?? null;
    const a = rateOf(main ?? undefined), b = rateOf(on ?? undefined);
    const ns = a == null || b == null ? netStopSideOf(t.id, a == null, b == null, o.netStop) : null;
    if (ns) return { id: t.id, kind: t.kind, watch: t.watch, scene: t.scene, tags: t.tags, main, on, move: "比べられない" as const, sure: null, why: `${NET_STOP_WHY}（${ns === "both" ? "両方" : ns === "main" ? "main だけ" : "全部 on だけ"}・網で止まった回だけで数えられる回が無い）`, netSide: ns };
    const why = a == null || b == null ? null : (matMissWhyOf(t.id, o.matMiss) ?? stageDiffOf(main, on));
    const side = a == null || b == null ? null : matMissSideOf(t.id, o.matMiss);
    if (why) return { id: t.id, kind: t.kind, watch: t.watch, scene: t.scene, tags: t.tags, main, on, move: "比べられない" as const, sure: null, why, ...(side ? { matSide: side } : {}) };
    const move: PairRow["move"] = a == null || b == null ? "比べられない" : b > a ? "良くなった" : b < a ? "悪くなった" : "同じ";
    const sure: PairRow["sure"] = a == null || b == null ? null : a === 1 && b === 0 ? "確かな悪化" : a === 0 && b === 1 ? "確かな直り" : null;
    return { id: t.id, kind: t.kind, watch: t.watch, scene: t.scene, tags: t.tags, main, on, move, sure };
  });
  const all = emptySum(), miss = emptySum(), guard = emptySum(), added = emptySum();
  const byTag: Record<string, GroupSum> = {}, byScene: Record<string, GroupSum> = {};
  for (const p of pairs) {
    addTo(all, p); addTo(p.kind === "miss" ? miss : p.kind === "added" ? added : guard, p);
    for (const tag of [...SPLIT_TAGS, ...new Set(p.tags.filter((t) => DECISION_TAG_RE.test(t)))]) if (p.tags.includes(tag)) addTo((byTag[tag] ??= emptySum()), p);
    addTo((byScene[p.scene] ??= emptySum()), p);
  }
  const skipTally = (m: Map<string, ProblemTally>) => { const s: Record<string, number> = {}; for (const t of m.values()) for (const k of t.skips) s[k] = (s[k] ?? 0) + 1; return s; };
  const std = o.ownerOf ? stdOf(pairs, o.ownerOf) : null;
  return {
    pairs, all, miss, guard, added, byTag, byScene,
    notRun: { main: o.table.filter((t) => !tm.has(t.id)).map((t) => t.id), on: o.table.filter((t) => !to.has(t.id)).map((t) => t.id) },
    skips: { main: skipTally(tm), on: skipTally(to) },
    ...(std ? { std } : {}),
  };
}
/** 2026-12-30 W2（#1649）: 竹内さんの基準の和（純関数）。ref は参考の和だけに入れる・owner と none（札なし・印が違う＝今まで通り）は数える。知らない値は none（安全側＝数える） */
function stdOf(pairs: ReadonlyArray<PairRow>, ownerOf: (id: string) => OwnerStd): StdReport {
  const s: StdReport = { n: { owner: 0, ref: 0, none: 0 }, all: emptySum(), miss: emptySum(), guard: emptySum(), added: emptySum(), refAll: emptySum(), refGuard: emptySum(), refIds: [] };
  for (const p of pairs) {
    const v0 = ownerOf(p.id);
    const v: OwnerStd = v0 === "owner" || v0 === "ref" ? v0 : "none";
    s.n[v]++;
    if (v === "ref") { s.refIds.push(p.id); addTo(s.refAll, p); if (p.kind === "guard") addTo(s.refGuard, p); continue; }
    addTo(s.all, p); addTo(p.kind === "miss" ? s.miss : p.kind === "added" ? s.added : s.guard, p);
  }
  return s;
}
type WorseLite = { worse?: ReadonlyArray<string>; sureWorse?: ReadonlyArray<string> } | null | undefined;
/**
 * 2026-12-30 W2（#1649・統括役 12/30 16時台「判定は1晩目から竹内さんの基準で見る」）: 判定の悪化（半分ずつの合図に使う id・純関数）。
 *   竹内さんの基準があればそちら（参考の問題は入れない）・無ければ今まで通り全部（悪くなった守り・足した問題の悪化・確かな悪化）。比べのファイル（JSON）にも同じ形で当たる
 */
export function judgeWorseOf(r: { guard?: WorseLite; added?: WorseLite; all?: WorseLite; std?: { guard?: WorseLite; added?: WorseLite; all?: WorseLite } | null } | null | undefined): string[] {
  const s = r?.std ?? r;
  return [...new Set([...(s?.guard?.worse ?? []), ...(s?.added?.worse ?? []), ...(s?.all?.sureWorse ?? [])])];
}
/** 2026-12-30 W2（#1649）: 晩の控えに書く竹内さんの基準の数（純関数）。止めた・札の表が読めない晩は on／readable と 0 だけ（全部で数えた印） */
export function nightStdOf(r: Pick<CompareReport, "guard" | "added" | "all" | "std">, o: { on: boolean; readable: boolean; labelsAt: string | null }): NightStd {
  const s = r.std;
  if (!o.on || !o.readable || !s) return { on: o.on, readable: o.readable && !!s, labelsAt: o.labelsAt, owner: 0, ref: 0, none: 0, compared: 0, judgeWorse: [], refWorse: [], refGuardWorse: [], refInJudge: 0 };
  const jw = judgeWorseOf(r);
  const ref = new Set(s.refIds);
  return { on: true, readable: true, labelsAt: o.labelsAt, owner: s.n.owner, ref: s.n.ref, none: s.n.none, compared: s.all.compared, judgeWorse: jw, refWorse: [...s.refAll.worse], refGuardWorse: [...s.refGuard.worse], refInJudge: jw.filter((id) => ref.has(id)).length };
}
/** 2026-12-30 W2（#1649）: 比べの頭に出す竹内さんの基準の状態の1行（id は KB の頭8字・問題は数だけ） */
export function stdStatusLine(o: { on: boolean; readable: boolean; builtAt: string | null; stale?: number; noLabel?: number }): string {
  const head = "  竹内さんの基準（c6366918・2cea51db・AUTO_STAGE_OWNER_STANDARD";
  if (!o.on) return `${head}=off）: 止めている＝全部の問題で判定する`;
  if (!o.readable) return `${head}=on）: 書き手の札 writer-labels.json が無い・読めない＝全部の問題で判定する（W1 の毎晩の札が出来た晩から効く）`;
  return `${head}=on）: 判定は竹内さんの基準・全部の問題は並べるだけ｜札 ${o.builtAt ? o.builtAt.slice(0, 16) : "時刻なし"}${o.stale || o.noLabel ? `｜今まで通り数える 印が違う ${o.stale ?? 0}・札なし ${o.noLabel ?? 0}` : ""}`;
}

const pct = (p: number, n: number) => (n ? `${Math.round((p / n) * 100)}%` : "-");
const ids = (xs: string[], k = 12) => (xs.length ? `${xs.slice(0, k).join(",")}${xs.length > k ? ` ほか${xs.length - k}` : ""}` : "なし");
export function sumLine(name: string, s: GroupSum): string {
  // 2026-12-25 W2（#1669 ②）: 比べられない問題で母数が食い違う時は、両方で測れた問題だけの合格も並べる（12/23 は main 36%・on 15% が null）
  const cmp = s.cmpMainReps !== s.mainReps || s.cmpOnReps !== s.onReps ? `・両方で測れた ${s.compared}問だけ main ${s.cmpMainPass}/${s.cmpMainReps}（${pct(s.cmpMainPass, s.cmpMainReps)}）→ on ${s.cmpOnPass}/${s.cmpOnReps}（${pct(s.cmpOnPass, s.cmpOnReps)}）` : "";
  return `${name}: ${s.n}問（比べた ${s.compared}）・合格 main ${s.mainPass}/${s.mainReps}（${pct(s.mainPass, s.mainReps)}）→ on ${s.onPass}/${s.onReps}（${pct(s.onPass, s.onReps)}）${cmp}・良くなった ${s.better.length}・悪くなった ${s.worse.length}・確かな悪化 ${s.sureWorse.length}`;
}
/** 組の控え（realmiss-table-run が流す前に書き、終わったら endedAt・exit を足す）のうち比べに要る所 */
export type GroupNoteLite = { dropFp?: string; head?: string; candidates?: string; endedAt?: string; exit?: number | null; /** 2026-12-24 W2（#1669）: 全部の回の全部の問題に結果の行がある（終わりの番号 1 がテストの歯止めだけの時の見分け） */ completed?: boolean; /** 2026-12-25 W2（#1680 ③）: OpenAI の余りの送り先の名簿（問題ごと） */ spare?: { ids: string[] } | null };
/** 2つの組の違いが「候補の on/off だけ」かを比べる前に点検する（純関数）。ok＝食い違い無し・notes＝読む行（⚠ は比べの読み方が変わる物）
 *  ・DROP の指紋が違う＝外した名前の一覧が違う（候補のファイルが2つ）
 *  ・版が違う＝2つの組の間に作業ツリーが動いた（--follow-main で main が進んだ等）＝直りと悪化に版の差も入る
 *  ・main が終わっていない＝流す役が2本あり全部 on が先に終わった等＝途中の結果で比べた（朝に --compare で比べ直す）
 *  ・main の終わりの番号が 0 でない＝費用の上限・時間切れで止まった＝流れなかった問題は比べに入らない */
export function groupMismatchNotes(main: GroupNoteLite | null, on: GroupNoteLite | null): { ok: boolean; notes: string[] } {
  const notes: string[] = [];
  let ok = true;
  if (!main || !on) return { ok: false, notes: [`⚠ 組の控えが無い（main ${main ? "有り" : "無し"}・全部 on ${on ? "有り" : "無し"}）＝DROP と版を点検できない`] };
  if (main.dropFp && on.dropFp && main.dropFp !== on.dropFp) { ok = false; notes.push(`⚠ main（${main.dropFp}）と全部 on（${on.dropFp}）の DROP が違う一覧＝2つの組の違いが候補だけでない（候補のファイル ${main.candidates ?? "?"} ／ ${on.candidates ?? "?"}）`); }
  else if (main.dropFp && on.dropFp) notes.push(`  DROP の指紋 ${main.dropFp}＝main と全部 on は同じ一覧`);
  if (main.head && on.head && main.head !== on.head) { ok = false; notes.push(`⚠ 版が違う（main ${main.head}・全部 on ${on.head}）＝直りと悪化に版の差も入る（同じ版で流し直すか、違う所を読んでから決める）`); }
  else if (main.head && on.head) notes.push(`  版 ${main.head}＝2つの組は同じ版`);
  // 2026-12-25 作業員W2（#1680 ③・統括役 12/25 4時「問題ごとに決まった送り先（main と on で同じ）」）: OpenAI の余りの名簿が2つの組で同じか（違うと同じ問題を組で別の相手が答えた）
  const spKey = (n: GroupNoteLite) => (n.spare ? [...n.spare.ids].sort().join(",") : null);
  const ms = spKey(main), os = spKey(on);
  if ((ms ?? "") !== (os ?? "")) { ok = false; notes.push(`⚠ OpenAI の余りの名簿が main（${main.spare ? `${main.spare.ids.length}問` : "無し"}）と全部 on（${on.spare ? `${on.spare.ids.length}問` : "無し"}）で違う＝同じ問題を組で別の相手が答えた（直りと悪化に相手の差が入る）`); }
  else if (ms) notes.push(`  OpenAI の余りの名簿 ${main.spare!.ids.length}問＝main と全部 on で同じ送り先`);
  if (!main.endedAt) { ok = false; notes.push("⚠ main の組がまだ終わっていない（全部 on が先に終わった）＝途中の結果で比べた・main が終わったら --compare で比べ直す"); }
  // 2026-12-24 作業員W2（#1669）: brain-exam はテストの歯止めで止めた呼び出し（審査の事情の網で Claude に行く物）が1回でもあると終わりの番号 1 にする（llm-test-harness）。
  //   12/23 の晩は全部の問題が流れきっていても main の 1 で「途中で止まった」と読まれ、比べ全体が使えない扱いになった。結果の行が全部ある組は完走として比べる（止まった問題は失敗の回として数えない）
  else if (main.exit != null && main.exit !== 0 && main.completed) notes.push(`  main の組は完走（終わりの番号 ${main.exit}＝テストの歯止めで止めた呼び出しあり・その回は失敗として比べに入れない）`);
  else if (main.exit != null && main.exit !== 0) { ok = false; notes.push(`⚠ main の組の終わりの番号 ${main.exit}（費用の上限・時間切れ等で途中で止まった）＝流れなかった問題は比べに入らない`); }
  return { ok, notes };
}

/** 2026-12-30 W2（#1649）: 竹内さんの基準の段（判定はここ・下の全部の問題は7晩は並べる＝今までの行のまま）。std が無ければ空＝今までの行だけ */
export function stdLines(r: Pick<CompareReport, "guard" | "added" | "all" | "std">): string[] {
  const s = r.std;
  if (!s) return [];
  return [
    `  竹内さんの基準（判定はここ）: 数える ${s.n.owner + s.n.none}問（竹内さんの送信・決め ${s.n.owner}・札なし・印が違う ${s.n.none}）・参考 ${s.n.ref}問（従業員・分からない＝作り直すまで判定に入れない）`,
    `    ${sumLine("全部", s.all)}`,
    `    ${sumLine("外れ", s.miss)}`,
    `    ${sumLine("守り", s.guard)}`,
    ...(s.added.n ? [`    ${sumLine("足した問題", s.added)}`] : []),
    `    判定の悪化（半分ずつの合図）: ${ids(judgeWorseOf(r), 30)}`,
    `    参考の悪化（判定に入れない）: ${ids(s.refAll.worse, 30)}（うち守り ${s.refGuard.worse.length}）`,
    `    数える問題で比べた ${s.all.compared}${s.all.compared < REALMISS_STD_MIN ? `（⚠ 線 ${REALMISS_STD_MIN} より少ない＝黄）` : ""}`,
    "  全部の問題（7晩は並べる・判定には使わない）:",
  ];
}
/** 読む行（純関数）。悪くなった守りの id を先に出す（半分ずつの絞りに使う） */
export function reportLines(r: CompareReport, labels: { main: string; on: string }): string[] {
  const out = [
    `■ 本物の外れの表: main（${labels.main}）× 全部 on（${labels.on}）`,
    ...stdLines(r),
    `  ${sumLine("全部", r.all)}`,
    `  ${sumLine("外れ", r.miss)}`,
    `  ${sumLine("守り", r.guard)}`,
    ...(r.added.n ? [`  ${sumLine("足した問題", r.added)}`, `  足した問題の動き: 良くなった ${ids(r.added.better, 30)}／悪くなった ${ids(r.added.worse, 30)}`] : []),
    `  悪くなった守り: ${ids(r.guard.worse, 30)}`,
    `  確かな悪化: ${ids(r.all.sureWorse, 30)}`,
    `  直った外れ: ${ids(r.miss.better, 30)}`,
    ...(r.all.stageDiff.length ? [`  段が違って比べなかった（片方は下書きなし・片方は下書きの文）: ${ids(r.all.stageDiff, 30)}`] : []),
  ];
  for (const tag of SPLIT_TAGS) if (r.byTag[tag]) out.push(`  札 ${sumLine(tag, r.byTag[tag])}`);
  if (r.byTag["頼まれていない約束（入口で外れ）"]) out.push("  ※ 頼まれていない約束（入口で外れ）は REPLY_NO_UNASKED_PROMISE の入口で当たらない番（W1 12/23）＝全部 on でも直らないのが正しい結果");
  const rate = (t: ProblemTally | null) => (t ? `${t.pass}/${t.n}` : "流れず");
  for (const tag of Object.keys(r.byTag).filter((t) => DECISION_TAG_RE.test(t)).sort()) {
    out.push(`  札 ${sumLine(tag, r.byTag[tag])}`);
    for (const p of r.pairs.filter((x) => x.tags.includes(tag))) out.push(`    ${p.id}（見張り #${p.watch || "-"}・${p.kind === "added" ? "足した問題" : p.kind === "miss" ? "外れ" : "守り"}）: main ${rate(p.main)} → 全部 on ${rate(p.on)}（${p.move}）`);
  }
  const sc = Object.entries(r.byScene).sort((a, b) => b[1].n - a[1].n);
  for (const [k, s] of sc) out.push(`  場面 ${sumLine(k, s)}`);
  if (r.notRun.main.length || r.notRun.on.length) out.push(`  流れなかった問題: main ${r.notRun.main.length}（${ids(r.notRun.main)}）・on ${r.notRun.on.length}（${ids(r.notRun.on)}）`);
  const sk = (s: Record<string, number>) => Object.entries(s).map(([k, v]) => `${k} ${v}`).join("・") || "なし";
  out.push(`  数えなかった回: main ${sk(r.skips.main)}／on ${sk(r.skips.on)}`);
  if (r.all.matMiss.length) out.push(`  材料が欠けて比べなかった問題（片方でも鍵が要る読みの控えが無かった）: ${r.all.matMiss.length}（${ids(r.all.matMiss, 30)}）`);
  if (r.all.netStop.length) {
    const side = (k: "main" | "on" | "both") => r.pairs.filter((p) => r.all.netStop.includes(p.id) && p.netSide === k).map((p) => p.id);
    out.push(`  審査の事情の網で止まって比べなかった問題: ${r.all.netStop.length}（main だけ ${side("main").length}・全部 on だけ ${side("on").length}・両方 ${side("both").length}）: ${ids(r.all.netStop, 30)}（最後の Claude の回で測る問題・伏せの表に足せる問題は exam-screening-mask）`);
  }
  return out;
}

/**
 * 2026-12-25 作業員W2（台帳 #1698 ⑤・KB c0d680dc・統括役「朝の報告の一番上に比べられない数と訳」）: 夜の比べの比べられない数と訳。
 *   12/24 の晩は材料の欠けで比べが空になったのに、朝の1枚には出ていなかった（比べのファイルの中の matMiss を開かないと見えない）。
 *   書くのは scripts/realmiss-table-run.ts（表の全部を比べた時）・読むのは scripts/lib/morning-cache-lines.ts（exam-cache/<この名前>）
 */
export const UNCOMPARABLE_FILE = "realmiss-uncomparable.json";
/** net＝審査の事情の網で止まって数えられる回が無かった（組ごと・2026-12-25 W2 #1669 ②・前の版の控えには無い） */
export type Uncomparable = { total: number; compared: number; uncomparable: number; mat: { main: number; on: number; both: number }; stage: number; noResult: { either: number; main: number; on: number }; noCount: number; ids: string[]; net?: { main: number; on: number; both: number } };
/** 比べられなかった問題の数と訳（純関数）: 材料が欠けた（どの組か）・段が違う・結果が無い（どの組か）・数えられる回が無い */
export function uncomparableOf(rep: { pairs: ReadonlyArray<Pick<PairRow, "id" | "move" | "why" | "main" | "on" | "matSide" | "netSide">> }): Uncomparable {
  const u: Uncomparable = { total: rep.pairs.length, compared: 0, uncomparable: 0, mat: { main: 0, on: 0, both: 0 }, stage: 0, noResult: { either: 0, main: 0, on: 0 }, noCount: 0, ids: [], net: { main: 0, on: 0, both: 0 } };
  for (const p of rep.pairs) {
    if (p.move !== "比べられない") { u.compared++; continue; }
    u.uncomparable++; u.ids.push(p.id);
    const w = p.why ?? "";
    if (w.startsWith(MAT_MISS_WHY)) {
      // 組は matSide（この版から）。前の版の比べのファイルは訳の文から読む
      const side = p.matSide ?? (w.includes("（両方") ? "both" : w.includes("（main だけ") ? "main" : "on");
      u.mat[side]++;
    } else if (w.startsWith(STAGE_DIFF_WHY)) u.stage++;
    else if (w.startsWith(NET_STOP_WHY)) { const side = p.netSide ?? (w.includes("（両方") ? "both" : w.includes("（main だけ") ? "main" : "on"); u.net![side]++; }
    else if (!p.main || !p.on) { u.noResult.either++; if (!p.main) u.noResult.main++; if (!p.on) u.noResult.on++; }
    else u.noCount++;
  }
  return u;
}
const countsOf = (m: Readonly<Record<string, number>> | null | undefined) => {
  const xs = Object.entries(m ?? {}).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  return xs.length ? xs.map(([k, n]) => `${k} ${n}`).join("・") : "0";
};
/** 朝の1枚の1行（純関数）。比べられない問題があれば ⚠ で始める。下ごしらえ（#1698 ①）の数えと解いた後に残った頼みも付ける */
export function uncomparableLine(u: Uncomparable, o: { main: string; on: string; keyed?: { main: Readonly<Record<string, number>>; on: Readonly<Record<string, number>> } | null; prep?: { run?: boolean; unran?: number; total?: number; leftover?: Readonly<Record<string, number>> | null; stopped?: string } | null; /** 2026-12-25 W2（#1680 ③）: OpenAI の余りで測った問題の数（名簿）・回数の外 */ spare?: { n: number; skipped: number } | null; /** 2026-12-30 W2（#1649）: 竹内さんの基準の数（7晩は全部と並べる）と作り直しの先頭の数 */ std?: NightStd | null; rebuildFirst?: number | null }): string {
  const why: string[] = [];
  const m = u.mat.main + u.mat.on + u.mat.both;
  if (m) why.push(`材料が欠けた ${m}（${[u.mat.main ? `main だけ ${u.mat.main}` : "", u.mat.on ? `全部 on だけ ${u.mat.on}` : "", u.mat.both ? `両方 ${u.mat.both}` : ""].filter(Boolean).join("・")}）`);
  if (u.stage) why.push(`段が違う ${u.stage}`);
  const nt = u.net ? u.net.main + u.net.on + u.net.both : 0;
  if (nt && u.net) why.push(`審査の事情で測れない ${nt}（${[u.net.main ? `main だけ ${u.net.main}` : "", u.net.on ? `全部 on だけ ${u.net.on}` : "", u.net.both ? `両方 ${u.net.both}` : ""].filter(Boolean).join("・")}）`);
  if (u.noResult.either) why.push(`結果が無い ${u.noResult.either}（main ${u.noResult.main}・全部 on ${u.noResult.on}）`);
  if (u.noCount) why.push(`数えられる回が無い ${u.noCount}`);
  const keyed = o.keyed ? `・鍵が要る読みの欠け（回）main ${countsOf(o.keyed.main)}／全部 on ${countsOf(o.keyed.on)}` : "";
  const p = o.prep;
  const prep = p ? `・下ごしらえ ${p.run ? "した" : "しない"}（その日に流れていなかった ${p.unran ?? "?"}/${p.total ?? "?"}${p.leftover ? `・解いた後に残った頼み ${countsOf(p.leftover)}` : ""}${p.stopped ? `・止めた: ${p.stopped}` : ""}）` : "";
  const spare = o.spare ? `・OpenAI の余りで測った ${o.spare.n}（main と全部 on で同じ送り先${o.spare.skipped ? `・回数の外 ${o.spare.skipped}` : ""}）` : "";
  const sd = o.std ? `${stdText(o.std)}${stdCounted(o.std) && o.std.compared < REALMISS_STD_MIN ? `（⚠ 数える問題が少ない・線 ${REALMISS_STD_MIN}）` : ""}${o.rebuildFirst ? `・作り直しの先頭 ${o.rebuildFirst}問` : ""}` : "";
  return `- ${u.uncomparable ? "⚠ " : ""}夜の比べ（本物の外れの表 ${o.on}／${o.main}）: 比べられない ${u.uncomparable}/${u.total}${why.length ? `（${why.join("／")}）` : ""}・比べた ${u.compared}${sd}${spare}${keyed}${prep}`;
}
