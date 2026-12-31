// scripts/lib/exam-foundation.ts — 試験の土台の表（純関数・DB なし・LLM なし・作業員L・竹内さん 11/29「試験の弱い部分強化する・土台もつくって細分化して連携できるように」）
// 2026-11-29: スイッチごとに 効く印・効く問題の数・守りの問題の数・基準（夜の基準）の有る無し・場面（地図の駅の代わりに問題の場面）・前の回の結果を1行にする。
//   元: 試験の辞書（exam-dictionary.json）・SWITCH_REACH（手の効く問題と印）・係の済んだ依頼と結果（7日）・夜の基準（nightly-base-*.json・30時間）。
//   昨夜（11/28）の弱い所: 7組のうち3組が「比べた問題が少ない」・1組が「基準なし」＝基準の無い問題を表から拾い、晩の最初に基準の依頼を積む（EXAM_AUTO_BASELINE・既定 off）。
//   問題ごとに「いつも落ちる」（独立の観測が6回以上で合格0）・「いつも割れる」（辞書の flake.flaky）を数え、比べから外す候補として朝の1枚に出す（外すのは統括役が朝に決める）。
import type { ExamDictionary, DictProblem } from "./exam-dictionary";
import type { ProdMark } from "./exam-prod-marks";
import { GUARD_KINDS, GUARD_KIND_JA, type GuardKind } from "./exam-guard-kinds";

export type VerdictClass = "決まった" | "比べた問題が少ない" | "基準なし" | "届かず" | "悪化あり" | "読めない";
export function verdictClassOf(v: string | null | undefined): VerdictClass {
  const s = String(v ?? "");
  if (/比べられない（基準の回が無い/.test(s)) return "基準なし";
  if (/比べた問題が少ない/.test(s)) return "比べた問題が少ない";
  if (/届かな|届かず|印が付かな/.test(s)) return "届かず";
  if (/確かな悪化0/.test(s)) return "決まった";
  if (/確かな悪化\s*[1-9]/.test(s)) return "悪化あり";
  return "読めない";
}
export type JobLite = { label: string; at: string; switches: string[]; only: string[]; guards: string[]; verdict: string | null };
export type ReachLite = Record<string, { mark?: string; eff?: readonly string[]; notExam?: string }>;
export type FoundationRow = {
  sw: string; mark: string | null; eff: string[]; guards: string[]; effN: number; guardN: number;
  noBase: string[]; scene: string | null; last: { label: string; at: string; cls: VerdictClass } | null; notExam: string | null;
  /** 2026-11-29（竹内さん「試験のブレインとブレインは連携できているのか」）: 試験の確かな悪化の数と、統括の学びの下書きに返った数（exam-lessons-shadow.json） */ lessonBack?: { misses: number; drafted: number };
  /** 2026-12-24 作業員W2（#1587）: 広げた効く問題の数と元（EXAM_FOUNDATION_WIDE=on の時は eff がこの集まり・off でも数は出す） */ wide?: { n: number; src: Record<EffSrc, number> };
  /** 守りの元（前の依頼の guards の数・同じ場面から選んだ数・種類ごとに選んだ数） */ guardSrc?: { job: number; scene: number; typed?: number };
  /** 2026-12-24 作業員W2（#1587 の足し）: 種類ごとの守り（間違った AIX・約束の取りこぼし・個人情報 → 問題 id）と、選べなかった種類（kindsOf を渡した時だけ） */ guardKinds?: Partial<Record<GuardKind, string>>; guardKindLack?: GuardKind[];
  /** 部品の手の印（SWITCH_REACH.mark・SWITCH_TARGET_MARK・書き手の印） */ handMarks?: string[];
  /** スイッチの一生（switch-life.json）の状態（off・on・段階・退役 など・一生に無い時は null・表を渡さない時は欄なし） */ state?: string | null;
};
// ─── 2026-12-24 作業員W2（台帳 #1587・竹内さん 12/24 の決め KB e6103ed5・統括役の診断 4579727a）───
//   数（12/23 22:16 の表）: 試験で測るスイッチ 391 のうち 効く問題2問未満 322・効く2問以上の 69 は全部 守りなし・晩の組の候補 0。
//   守りなしの元: 守りを「そのスイッチの一番新しい依頼の guards 欄」だけから取っていた（今の依頼は効く問題と守りを --only に混ぜる＝欄が空・7日の brain-exam の依頼 7本のうち欄あり 2本）。
//   直し: 守りは前の依頼に頼らず、効く問題と同じ場面（辞書の場面）の問題から選ぶ（本番のその番で部品の印が立った問題・効きそうな問題・前の on で入力が同じだった問題・揺れる・一度も合格していない・いつも落ちる問題は選ばない）。
//     並び: 本番の場面（line_watch_turns.scene_key）が効く問題と同じ＞前回合格＞夜の基準あり＞観測の多い順。前の依頼の guards があれば先に使う。止める: EXAM_FOUNDATION_SCENE_GUARDS=off（前の依頼の欄だけ＝今まで通り）
//   効く問題を広げる（EXAM_FOUNDATION_WIDE=on・既定 off＝eff と場面は今まで通り＝exam-room の効く場面 EXAM_ROOM_EFF_SCENE が読む物を変えない）:
//     手（SWITCH_REACH.eff）→ 前の on の回で印が出た → 本番のその番で部品の手の印が立った（problem-prod-marks.json・印の分かる問題の半分を超えて立つ印は分けられないので使わない）
//     → 前の on の回で入力が変わった（覚えの hit）→ 材料の目録で効いた（matEffect）。off の時も数（wide）は出す＝on にした時の数が朝に見える
export type EffSrc = "hand" | "marked" | "prod" | "hit" | "mat";
/** 本番の印を効く問題に使う上限の割合（印の分かる問題のうち、これを超えて立つ印＝ほとんどの番で立つ＝効く番を分けられない） */
export const PROD_MARK_MAX_SHARE = 0.5;
/** 行に置く守りの数の上限（晩の組は maxGuard＝4 まで使う） */
export const GUARD_STORE_MAX = 6;
export const foundationWideOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}) => (env.EXAM_FOUNDATION_WIDE ?? "").trim().toLowerCase() === "on";
export const foundationSceneGuardsOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}) => (env.EXAM_FOUNDATION_SCENE_GUARDS ?? "").trim().toLowerCase() !== "off";
/** 効く問題を広げる（純関数）: 手 → 前の on の印 → 本番の印 → 前の on で入力が変わった → 材料の目録。辞書にある問題だけ・重ねない・並びはこの順 */
export function wideEffOf(i: { dict: ExamDictionary; sw: string; reachEff?: readonly string[]; handMarks: readonly string[]; prod?: Readonly<Record<string, ProdMark>> | null; prodShare?: (mark: string) => number }): { ids: string[]; src: Record<EffSrc, number> } {
  const d = i.dict.switches[i.sw];
  const marks = i.handMarks.filter((m) => !i.prodShare || i.prodShare(m) <= PROD_MARK_MAX_SHARE);
  const prodIds = i.prod && marks.length ? Object.entries(i.prod).filter(([, p]) => (p.marks ?? []).some((m) => marks.includes(m))).map(([id]) => id).sort() : [];
  const parts: Array<[EffSrc, readonly string[]]> = [["hand", i.reachEff ?? []], ["marked", d?.marked ?? []], ["prod", prodIds], ["hit", d?.hit ?? []], ["mat", d?.matEffect?.problems ?? []]];
  const ids: string[] = [], seen = new Set<string>(), src: Record<EffSrc, number> = { hand: 0, marked: 0, prod: 0, hit: 0, mat: 0 };
  for (const [k, xs] of parts) for (const id of xs) if (i.dict.problems[id] && !seen.has(id)) { seen.add(id); ids.push(id); src[k]++; }
  return { ids, src };
}
/** 守りを同じ場面から選ぶ（純関数・前の依頼に頼らない）。効く問題が無ければ選ばない。
 *  並び: 効く問題の本番の場面（scene_key）を多い順に1問ずつ回し（効く問題の場面の割合に寄せる・同じ問題が全部のスイッチの守りになるのを防ぐ）、足りなければ辞書の場面ごとに回す。
 *  同じ場面の中は 前回合格＞夜の基準あり＞観測の多い順（揺れる・一度も合格していない・本番のその番で部品の印が立った問題は選ばない） */
export function sceneGuardsOf(i: { dict: ExamDictionary; eff: readonly string[]; avoid?: ReadonlySet<string>; marks?: readonly string[]; prod?: Readonly<Record<string, ProdMark>> | null; nightlyBase?: ReadonlySet<string>; skip?: ReadonlySet<string>; max?: number }): string[] {
  const max = i.max ?? GUARD_STORE_MAX;
  if (!i.eff.length || max <= 0) return [];
  const effSet = new Set(i.eff), marks = i.marks ?? [];
  const byFreq = (xs: readonly string[]) => { const m = new Map<string, number>(); for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1); return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k]) => k); };
  const sceneOrder = byFreq(i.eff.map((id) => i.dict.problems[id]?.scene).filter((x): x is string => !!x && x !== "-"));
  const keyOrder = byFreq(i.eff.map((id) => i.prod?.[id]?.sceneKey).filter((x): x is string => !!x));
  const scenes = new Set(sceneOrder);
  const ok = (p: DictProblem) => scenes.has(p.scene) && !effSet.has(p.id) && !i.avoid?.has(p.id) && !i.skip?.has(p.id) && !p.flake.flaky && !p.neverPassed && !(i.prod?.[p.id]?.marks ?? []).some((m) => marks.includes(m));
  const score = (p: DictProblem) => (p.last.pass === true ? 2 : 0) + (i.nightlyBase?.has(p.id) ? 1 : 0);
  const pool = Object.values(i.dict.problems).filter(ok).sort((a, b) => score(b) - score(a) || (b.obsN ?? 0) - (a.obsN ?? 0) || a.id.localeCompare(b.id));
  const out: string[] = [], used = new Set<string>();
  const roundRobin = (buckets: DictProblem[][]) => {
    const at = buckets.map(() => 0);
    for (let moved = true; moved && out.length < max;) {
      moved = false;
      for (let b = 0; b < buckets.length && out.length < max; b++) {
        while (at[b] < buckets[b].length && used.has(buckets[b][at[b]].id)) at[b]++;
        if (at[b] < buckets[b].length) { const id = buckets[b][at[b]++].id; used.add(id); out.push(id); moved = true; }
      }
    }
  };
  roundRobin(keyOrder.map((k) => pool.filter((p) => i.prod?.[p.id]?.sceneKey === k)));
  roundRobin(sceneOrder.map((sc) => pool.filter((p) => p.scene === sc)));
  return out;
}
// ─── 2026-12-24 作業員W2（台帳 #1587 の足し・統括役 12/24 20時「研究の見方の足し: 守りの問題（間違った AIX・個人情報・約束の取りこぼし）を試験の土台に付け、一致が上がっても守りが悪くなったら上げない」）───
//   場面の守り（sceneGuardsOf）は場面だけで選ぶ＝守りの種類を持たない。種類（scripts/lib/exam-guard-kinds）ごとに1問を守りの先頭に入れる（晩の組は守りの先頭 maxGuard 問を使う）。
//   選び方: 効く問題が無ければ選ばない・選ばない物は場面の守りと同じ（効きそうな問題・前の on で入力が同じ・本番のその番で部品の印が立った・揺れる・一度も合格していない・いつも落ちる）。
//   並び: 効く問題と同じ辞書の場面＞まだ要る種類を多く持つ＞前回合格・夜の基準あり＞観測の多い順。1問で2つの種類を持てば1問で済ませる。同じ場面に無ければ他の場面から（otherScene に数える）。
//   問題が0問の種類（12/24 は個人情報）は lack に残す＝朝の1行と流れの点検が「作る」を出す。止める: EXAM_FOUNDATION_TYPED_GUARDS=off（今まで通り）
export function typedGuardsOf(i: { dict: ExamDictionary; eff: readonly string[]; kindsOf: (id: string) => readonly GuardKind[]; avoid?: ReadonlySet<string>; marks?: readonly string[]; prod?: Readonly<Record<string, ProdMark>> | null; nightlyBase?: ReadonlySet<string>; skip?: ReadonlySet<string> }): { ids: string[]; byKind: Partial<Record<GuardKind, string>>; lack: GuardKind[]; otherScene: number } {
  if (!i.eff.length) return { ids: [], byKind: {}, lack: [], otherScene: 0 };
  const effSet = new Set(i.eff), marks = i.marks ?? [];
  const scenes = new Set(i.eff.map((id) => i.dict.problems[id]?.scene).filter((x): x is string => !!x && x !== "-"));
  const ok = (p: DictProblem) => !effSet.has(p.id) && !i.avoid?.has(p.id) && !i.skip?.has(p.id) && !p.flake.flaky && !p.neverPassed && !(i.prod?.[p.id]?.marks ?? []).some((m) => marks.includes(m));
  const pool = Object.values(i.dict.problems).filter((p) => i.kindsOf(p.id).length && ok(p));
  const score = (p: DictProblem) => (p.last.pass === true ? 2 : 0) + (i.nightlyBase?.has(p.id) ? 1 : 0);
  const ids: string[] = [], byKind: Partial<Record<GuardKind, string>> = {}, lack: GuardKind[] = [];
  let otherScene = 0;
  for (const k of GUARD_KINDS) {
    if (byKind[k]) continue;
    const need = GUARD_KINDS.filter((x) => !byKind[x]);
    const cover = (p: DictProblem) => i.kindsOf(p.id).filter((x) => need.includes(x)).length;
    const best = pool.filter((p) => !ids.includes(p.id) && i.kindsOf(p.id).includes(k))
      .sort((a, b) => Number(scenes.has(b.scene)) - Number(scenes.has(a.scene)) || cover(b) - cover(a) || score(b) - score(a) || (b.obsN ?? 0) - (a.obsN ?? 0) || a.id.localeCompare(b.id))[0];
    if (!best) { lack.push(k); continue; }
    ids.push(best.id);
    if (!scenes.has(best.scene)) otherScene++;
    for (const x of i.kindsOf(best.id)) if (!byKind[x]) byKind[x] = best.id;
  }
  return { ids, byKind, lack, otherScene };
}
/** 種類ごとの守りの数え（純関数）: どの行でも選べない種類（＝問題が無い）・一部の行で選べない種類と数・それ以外の種類がそろった行の数 */
export function guardKindSummary(rows: ReadonlyArray<Pick<FoundationRow, "guardKinds" | "guardKindLack">>): { noneAnywhere: GuardKind[]; partial: Array<readonly [GuardKind, number]>; complete: number } {
  const xs = rows.filter((r) => r.guardKinds);
  const lackN = (k: GuardKind) => xs.filter((r) => (r.guardKindLack ?? []).includes(k)).length;
  const noneAnywhere = xs.length ? GUARD_KINDS.filter((k) => lackN(k) === xs.length) : [];
  const partial = GUARD_KINDS.filter((k) => !noneAnywhere.includes(k) && lackN(k) > 0).map((k) => [k, lackN(k)] as const);
  const complete = xs.filter((r) => !(r.guardKindLack ?? []).some((k) => !noneAnywhere.includes(k))).length;
  return { noneAnywhere, partial, complete };
}
export function foundationRows(i: { dict: ExamDictionary; reach: ReachLite; jobs: readonly JobLite[]; nightlyBase: ReadonlySet<string>; lessonBack?: Record<string, { misses: number; drafted: number }>;
  /** 2026-12-24 #1587: 本番の印（problem-prod-marks.json の problems）・スイッチの一生の状態・広げるか・守りを場面から選ぶか（既定 選ぶ）・いつも落ちる問題 */
  prod?: Readonly<Record<string, ProdMark>> | null; life?: Readonly<Record<string, string>> | null; wide?: boolean; sceneGuards?: boolean; alwaysFail?: ReadonlySet<string>;
  /** 2026-12-24 #1587 の足し: 問題の守りの種類（problems.json の札から・scripts/lib/exam-guard-kinds）。渡すと種類ごとの守りを先に入れる（typedGuards=false で入れない） */
  kindsOf?: (id: string) => readonly GuardKind[]; typedGuards?: boolean }): FoundationRow[] {
  const names = [...new Set([...Object.keys(i.dict.switches), ...Object.keys(i.reach)])].sort();
  const known = i.prod ? Object.values(i.prod).filter((p) => p.marks) : [];
  const shareN = new Map<string, number>(); for (const p of known) for (const m of p.marks ?? []) shareN.set(m, (shareN.get(m) ?? 0) + 1);
  const prodShare = (m: string) => (known.length ? (shareN.get(m) ?? 0) / known.length : 0);
  const sceneGuards = i.sceneGuards ?? true;
  return names.map((sw) => {
    const d = i.dict.switches[sw], r = i.reach[sw];
    const narrow = [...new Set([...(r?.eff ?? []), ...(d?.marked ?? [])])].filter((id) => i.dict.problems[id]);
    const handMarks = [...new Set([r?.mark, ...(d?.marks ?? []).filter((m) => m.source === "手").map((m) => m.mark)].filter((x): x is string => !!x))];
    const w = wideEffOf({ dict: i.dict, sw, reachEff: r?.eff, handMarks, prod: i.prod, prodShare });
    const eff = i.wide ? w.ids : narrow;
    const jobs = i.jobs.filter((j) => j.switches.includes(sw)).sort((a, b) => b.at.localeCompare(a.at));
    // 2026-12-24 #1587 の足し: 種類ごとの守りを先頭に（晩の組は守りの先頭 maxGuard 問を使う）
    const typedG = i.kindsOf && i.typedGuards !== false ? typedGuardsOf({ dict: i.dict, eff, kindsOf: i.kindsOf, avoid: new Set([...w.ids, ...(d?.none ?? [])]), marks: handMarks, prod: i.prod, nightlyBase: i.nightlyBase, skip: new Set(i.alwaysFail ?? []) }) : null;
    const typedIds = typedG?.ids ?? [];
    const jobGuards = [...new Set(jobs[0]?.guards ?? [])].filter((id) => !eff.includes(id) && !typedIds.includes(id));
    // 効きそうな問題（広げた効く問題）と前の on で入力が同じだった問題（覚えの none＝on と off の答えが変わりようがない）は守りにしない
    const room = GUARD_STORE_MAX - typedIds.length - jobGuards.length;
    const sceneG = sceneGuards && room > 0 ? sceneGuardsOf({ dict: i.dict, eff, avoid: new Set([...w.ids, ...(d?.none ?? [])]), marks: handMarks, prod: i.prod, nightlyBase: i.nightlyBase, skip: new Set([...jobGuards, ...typedIds, ...(i.alwaysFail ?? [])]), max: room }) : [];
    const guards = [...typedIds, ...jobGuards, ...sceneG];
    const noBase = [...eff, ...guards].filter((id) => !i.nightlyBase.has(id));
    const scenes = new Map<string, number>(); for (const id of eff) { const sc = i.dict.problems[id]?.scene ?? "-"; scenes.set(sc, (scenes.get(sc) ?? 0) + 1); }
    const scene = [...scenes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    const mark = r?.mark ?? d?.marks?.find((m) => m.source === "手")?.mark ?? d?.marks?.[0]?.mark ?? null;
    return { sw, mark, eff, guards, effN: eff.length, guardN: guards.length, noBase, scene, last: jobs[0] ? { label: jobs[0].label, at: jobs[0].at, cls: verdictClassOf(jobs[0].verdict) } : null, notExam: r?.notExam ?? null, ...(i.lessonBack?.[sw] ? { lessonBack: i.lessonBack[sw] } : {}),
      wide: { n: w.ids.length, src: w.src }, guardSrc: { job: jobGuards.length, scene: sceneG.length, ...(typedG ? { typed: typedIds.length } : {}) }, ...(handMarks.length ? { handMarks } : {}), ...(i.life ? { state: i.life[sw] ?? null } : {}),
      ...(typedG && eff.length ? { guardKinds: typedG.byKind, ...(typedG.lack.length ? { guardKindLack: typedG.lack } : {}) } : {}) };
  });
}
export const ALWAYS_FAIL_MIN = 6;
export type ProblemFlag = { id: string; kind: "いつも落ちる" | "いつも割れる"; n: number; why: string };
/** 比べから外す候補（純関数）: 独立の観測が ALWAYS_FAIL_MIN 回以上で合格0／辞書の flake.flaky（揺れの記録で同じ答えが 2/3 未満） */
export function problemFlags(dict: ExamDictionary, min = ALWAYS_FAIL_MIN): ProblemFlag[] {
  const out: ProblemFlag[] = [];
  for (const p of Object.values(dict.problems)) {
    const obsN = p.obsN ?? 0, passN = p.passN ?? 0;
    if (obsN >= min && passN === 0) out.push({ id: p.id, kind: "いつも落ちる", n: obsN, why: `${obsN}回とも不合格` });
    // 割れるは辞書の flaky（同じ答えが 2/3 未満）のうち、同じ組の観測が min 回以上の物だけ（3回では揺れか割れか分からない・11/29 の数で 75問→絞る）
    else if (p.flake?.flaky && (p.flake.n ?? 0) >= min) out.push({ id: p.id, kind: "いつも割れる", n: p.flake.n, why: `同じ答え ${p.flake.same}/${p.flake.n}` });
  }
  return out.sort((a, b) => (a.kind === b.kind ? b.n - a.n : a.kind === "いつも落ちる" ? -1 : 1));
}
/** 晩の最初に積む基準の問題（試験で測るスイッチの効く問題・守りのうち、夜の基準に無い物・いつも落ちる問題は除く・最大 max） */
export function autoBaselineIds(rows: readonly FoundationRow[], flags: readonly ProblemFlag[], max = 30): string[] {
  const skip = new Set(flags.filter((f) => f.kind === "いつも落ちる").map((f) => f.id));
  const want = new Map<string, number>();
  for (const r of rows) if (!r.notExam && r.effN >= 2) for (const id of r.noBase) if (!skip.has(id)) want.set(id, (want.get(id) ?? 0) + 1);
  return [...want.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, max).map(([id]) => id);
}
export const autoBaselineOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}) => (env.EXAM_AUTO_BASELINE ?? "").trim().toLowerCase() === "on";
/** 朝の1枚の行（純関数） */
export function foundationMorningLines(rows: readonly FoundationRow[], flags: readonly ProblemFlag[], builtAt: string): string[] {
  const ex = rows.filter((r) => !r.notExam);
  const effLow = ex.filter((r) => r.effN < 2).length, noBase = ex.filter((r) => r.effN >= 2 && r.noBase.length).length, noGuard = ex.filter((r) => r.effN >= 2 && !r.guardN).length;
  const cls = new Map<string, number>(); for (const r of ex) if (r.last) cls.set(r.last.cls, (cls.get(r.last.cls) ?? 0) + 1);
  const out = [`- 試験の土台（${builtAt.slice(0, 10)}・スイッチ ${ex.length}）: 効く問題が2問未満のスイッチ ${effLow}・基準なし ${noBase}・守りなし ${noGuard}｜前の回 ${[...cls.entries()].map(([k, v]) => `${k} ${v}`).join("・") || "なし"}`];
  const lb = ex.filter((r) => r.lessonBack && r.lessonBack.misses > 0); const lm = lb.reduce((a, r) => a + r.lessonBack!.misses, 0), ld = lb.reduce((a, r) => a + r.lessonBack!.drafted, 0);
  if (lm) out.push(`  - 試験の外れ→統括の学び: 確かな悪化 ${lm}・学びの下書きに返った ${ld}（スイッチ ${lb.length}・shadow＝本番は読まない）`);
  const af = flags.filter((f) => f.kind === "いつも落ちる"), sp = flags.filter((f) => f.kind === "いつも割れる");
  if (af.length || sp.length) out.push(`  - 比べから外す候補（決めるのは統括役）: いつも落ちる ${af.length}（${af.slice(0, 6).map((f) => `${f.id} ${f.n}回`).join("・")}）・いつも割れる ${sp.length}（${sp.slice(0, 6).map((f) => `${f.id} ${f.why}`).join("・")}）`);
  // 2026-12-24 #1587 の足し: 種類ごとの守りの数え（効く問題が2問以上のスイッチ・選べなかった種類＝問題を作る・選べた物の多い問題）
  const tk = ex.filter((r) => r.effN >= 2 && r.guardKinds);
  if (tk.length) {
    const s = guardKindSummary(tk);
    const top = new Map<string, number>(); for (const r of tk) for (const id of new Set(Object.values(r.guardKinds ?? {}))) if (id) top.set(id, (top.get(id) ?? 0) + 1);
    out.push(`  - 守りの種類（${GUARD_KINDS.map((k) => GUARD_KIND_JA[k]).join("・")}）: 効く問題が2問以上のスイッチ ${tk.length} のうち 選べる種類がそろった ${s.complete}${s.noneAnywhere.length ? `｜どのスイッチでも選べない ${s.noneAnywhere.map((k) => GUARD_KIND_JA[k]).join("・")}（問題が無い＝作る・決めるのは統括役）` : ""}${s.partial.length ? `｜一部で選べない ${s.partial.map(([k, n]) => `${GUARD_KIND_JA[k]} ${n}`).join("・")}` : ""}｜よく使う守り ${[...top.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 4).map(([id, n]) => `${id} ${n}`).join("・")}`);
  }
  // 2026-12-24 #1587: 広げた数え（off の時も出す）と、on にする候補のスイッチ（スイッチの一生で off）だけの数え
  const wd = ex.filter((r) => r.wide);
  if (wd.length) {
    const offs = ex.filter((r) => r.state === "off");
    out.push(`  - 効く問題を広げた数え（本番の印・前の on で入力が変わった・材料の目録）: 2問未満 ${wd.filter((r) => r.wide!.n < 2).length}／${ex.length}${offs.length ? `｜off のスイッチ ${offs.length}: 2問未満 今 ${offs.filter((r) => r.effN < 2).length}・広げると ${offs.filter((r) => r.wide!.n < 2).length}・守りなし ${offs.filter((r) => r.effN >= 2 && !r.guardN).length}` : ""}`);
  }
  return out;
}

// ─── 2026-11-29 作業員L（竹内さん「時間かかっている所をブレインと連携して質高く効率よくできないか」）: 次の晩の組を表から自動で選ぶ（EXAM_AUTO_QUEUE・既定 off）───
//   選ぶ: 試験で測るスイッチ・効く問題2問以上・効く問題と守りが全部 夜の基準にある・前の回から24時間より後（24時間の関所）・見込みの $ の合計が上限（既定 $8）の内。
//   並び: 効く問題の多い順。積む時は exam-conductor --add に EXAM_ROOM_GATE=on を渡す＝本番の余地0の組は積む前の関所で止まる（#684）。値打ちの余地はそこで決まる
export const autoQueueOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}) => (env.EXAM_AUTO_QUEUE ?? "").trim().toLowerCase() === "on";
// 2026-11-29 作業員L（竹内さん 11/29「スイッチも連携できる部分はちゃんと連携していく」）: partners＝同じ組で on にする相手（scripts/lib/switch-links.ts・SWITCH_LINK_COMBO=on の時だけ渡す）
// 2026-12-24 作業員W2（#1587）: 夜の基準は「その晩に積まれた依頼の問題」だけ作る（EXAM_NIGHT_BASE_QUEUED_ONLY）＝基準の無い組を選ばないと、積まれないので基準も作られない（12/23 の夜の基準は 2問・候補 0）。
//   payBase: 基準の無い問題は前（main）も同じ回数作る見込みを足して選ぶ（baseUsd に分けて出す）。minGuard: 守りの無い組は選ばない（#1588 の使えない形）。skip: on にする候補でないスイッチ（理由を返す）
export type AutoPick = { sw: string; ids: string[]; guards: string[]; usd: number; partners?: string[]; baseUsd?: number };
export function autoQueuePicks(rows: readonly FoundationRow[], unitUsdOf: (id: string) => number, nowMs: number, o: { capUsd?: number; repeat?: number; maxEff?: number; maxGuard?: number; partnersOf?: (sw: string) => string[]; payBase?: boolean; minGuard?: number; skip?: (r: FoundationRow) => string | null } = {}): AutoPick[] {
  const cap = o.capUsd ?? 8, rep = o.repeat ?? 2, maxEff = o.maxEff ?? 8, maxGuard = o.maxGuard ?? 4, minGuard = o.minGuard ?? 0;
  const cands = rows.filter((r) => !r.notExam && r.effN >= 2 && (o.payBase || !r.noBase.length) && r.guards.length >= minGuard && !o.skip?.(r) && (!r.last || nowMs - Date.parse(r.last.at) > 24 * 3_600_000))
    .sort((a, b) => b.effN - a.effN || a.sw.localeCompare(b.sw));
  const out: AutoPick[] = []; let sum = 0;
  const r3 = (x: number) => Math.round(x * 1000) / 1000;
  for (const r of cands) {
    const ids = r.eff.slice(0, maxEff), guards = r.guards.slice(0, maxGuard);
    const all = [...ids, ...guards];
    const onUsd = all.reduce((a, id) => a + unitUsdOf(id), 0) * rep; // on の側
    const baseUsd = o.payBase ? all.filter((id) => r.noBase.includes(id)).reduce((a, id) => a + unitUsdOf(id), 0) * rep : 0; // 基準の無い問題は前も作る
    const usd = r3(onUsd + baseUsd);
    if (sum + usd > cap) continue;
    sum += usd;
    const partners = o.partnersOf?.(r.sw) ?? [];
    out.push({ sw: r.sw, ids, guards, usd, ...(partners.length ? { partners } : {}), ...(baseUsd ? { baseUsd: r3(baseUsd) } : {}) });
  }
  return out;
}
