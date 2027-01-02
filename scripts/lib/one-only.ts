// scripts/lib/one-only.ts — 1本だけ on の組（作ったまま off を、毎晩の main の答えを off の側に使って1本ずつ確かめる・純関数・LLM 0・DB 0）
//
// 2027-01-02 統括役（台帳 #2253・KB 180ef0ef・竹内さん 01/02「オフをオンにするところのちゃんとやり方…連携とかちゃんとできるようになってるんか」「できる限り自動で自立してできるように」）。
//   見つけた穴: 作ったまま off の名あり 175本のうち、14日で1本ずつの試験に自動で入った物は 0本。全部 on の組（#1704）は印で寄せるだけで、重なりが多く「効きあり」が2本しか出ない。
//   1本ずつの組を普通に作ると off と on の2脚が要り 1本 約 $1〜2＝1晩の上限 $10 に入らない。
// 理解の書面（CLAUDE.md 8）
//   ① 形: 1本ごとは順に行う手（今夜の main の答えを off の側に写す → そのスイッチだけ on で流す → 動いた問題だけ両方をもう2回ずつ確かめる → 過半数で決める → 控え）。
//        控えの先は分かれ道（悪化→直す／少ない→次の晩に別の問題で足す／届かず→問題か印を直す／悪化0で効いた→段上げの判定→最後の確かめ／悪化0で効きなし→やめる候補）。
//   ② 前提: 入口＝今夜の main の組（rt-main-MMDD・今の本番・候補は全部 =off）が終わっている事と、今夜の候補の名簿（on の名）。出口＝<exam-cache>/one-only/<label>.json（1本1つ）→ 朝の audit-night-results の判定。
//        例外＝版か DROP が main と違う（流さない）・名簿に無い（流さない）・晩の上限に届いた（確かめ直しを飛ばした印を残す＝判定に使わない）・main の組が無い晩（流さない）。
//   ③ 入れ物: 全部 on の半分分け（realmiss-candidates.pickHalf）を1本まで深く降ろすと「1本だけ on・ほかは =off」の組になる＝env の作りと DROP の指紋は今の部品のまま。
//        main と同じ要求は main の答えをそのまま使う（brain-exam の --baseline・入力の差）＝そのスイッチで入力が変わった問題だけにお金を使い、変わらない問題の揺れが混ざらない。
//   ④ 言い直し:「今の本番に、そのスイッチ1本だけを足した時に、どの問題が直りどの問題が悪くなるか」を、毎晩の main の答えを使って安く・揺れを除いて決める。
import { firedOf, switchMarkDefOf, type EffectRowLite, type SwitchMarkDef } from "./switch-effect";
import { matMissWhyOf, NET_STOP_WHY, netStopSideOf, stageDiffOf, tallyRows, type ExamRowLite, type ProblemTally, type SpecLite } from "./realmiss-compare";
import type { NightGroup } from "./night-results";
import type { GuardKind } from "./exam-guard-kinds";
import type { OwnerStd } from "./exam-owner-standard";

export const ONE_ONLY_DIR = "one-only";
export const ONE_LABEL_HEAD = "one-";
/** 動いた問題を、両方の側でもう何回ずつ確かめるか（初めの1回と合わせて3回の過半数） */
export const ONE_RECHECK = 2;
/** 届いて比べられた問題がこの数から判定する（1晩で足りなければ、次の晩に別の問題で足す） */
export const ONE_MIN_REACHED = 4;
/** 晩をまたいで足し上げる窓（日）。古い版の答えで今のコードを決めない */
export const ONE_WINDOW_DAYS = 7;

export type OneMove = "良くなった" | "悪くなった" | "同じ" | "比べられない";
export type OneSide = { pass: number; n: number };
export type OneProblem = {
  id: string; main: OneSide | null; on: OneSide | null; move: OneMove;
  /** 両方2回以上で決めた（確かめ直した）か。動かない問題は1回で true */ sure: boolean;
  /** そのスイッチが届いたか: mark＝on の側にだけ印・input＝印が無い（か両方に立つ）スイッチで入力が main と違った */ reach: "mark" | "input" | null;
  /** 入力が main と違った（印が立たなくても残す） */ inputDiff: boolean;
  why?: string;
};
export type OneResult = {
  v: 1; label: string; switch: string; night: string; at: string; main: string; head: string | null;
  /** 判定に使ってよいか（版・DROP が main と同じ・流れた） */ ok: boolean; why: string | null;
  problems: OneProblem[]; usd: number | null; capUsd: number; /** 上限で確かめ直せなかった問題 */ recheckSkipped: string[];
};
type OneRow = ExamRowLite & EffectRowLite & { inputSame?: boolean };
const majority = (t: OneSide | null): boolean | null => (t && t.n > 0 ? t.pass * 2 > t.n : null);
const sideOf = (t: ProblemTally | undefined): OneSide | null => (t && t.n > 0 ? { pass: t.pass, n: t.n } : null);

/** 依頼の名（同じ晩・同じスイッチで1つ）。長い名は頭だけだと重なる（BRAIN_AIX_… 等）＝切った時は名の印4字を足す */
export function oneLabelOf(sw: string, mmdd: string): string {
  const slug = sw.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  if (slug.length <= 26) return `${ONE_LABEL_HEAD}${slug}-${mmdd}`;
  let h = 0; for (const c of sw) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `${ONE_LABEL_HEAD}${slug.slice(0, 21).replace(/-+$/, "")}-${h.toString(36).slice(0, 4).padStart(4, "0")}-${mmdd}`;
}

/** 問題ごとの動き（純関数）。初めの1回だけの行でも、確かめ直しの回を足した行でも同じ数え（過半数） */
export function oneProblemsOf(o: {
  ids: readonly string[]; sw: string; specs: ReadonlyMap<string, SpecLite>; mainRows: ReadonlyArray<OneRow>; onRows: ReadonlyArray<OneRow>;
  matMiss?: { main: ReadonlySet<string>; on: ReadonlySet<string> } | null; netStop?: { main: ReadonlySet<string>; on: ReadonlySet<string> } | null; defOf?: (sw: string) => SwitchMarkDef;
}): OneProblem[] {
  const def = (o.defOf ?? switchMarkDefOf)(o.sw);
  const keys = [...def.marks, ...(def.metaKey ? [`meta:${def.metaKey}`] : [])], metaKeys = def.metaKey ? [def.metaKey] : [];
  const fm = firedOf(o.mainRows, metaKeys), fo = firedOf(o.onRows, metaKeys);
  const tm = tallyRows(o.mainRows, o.specs), to = tallyRows(o.onRows, o.specs);
  const diff = new Set(o.onRows.filter((r) => r.inputSame === false && !r.error).map((r) => r.id));
  return [...new Set(o.ids)].map((id) => {
    const main = sideOf(tm.get(id)), on = sideOf(to.get(id));
    const a = majority(main), b = majority(on);
    const onHit = keys.some((k) => fo.get(id)?.has(k)), mainHit = keys.some((k) => fm.get(id)?.has(k));
    const reach: OneProblem["reach"] = onHit && !mainHit ? "mark" : diff.has(id) && (!keys.length || (onHit && mainHit)) ? "input" : null;
    const base = { id, main, on, reach, inputDiff: diff.has(id) };
    if (a === null || b === null) {
      const ns = netStopSideOf(id, a === null, b === null, o.netStop);
      return { ...base, move: "比べられない" as const, sure: true, why: ns ? `${NET_STOP_WHY}（${ns}）` : `答えが無い（${a === null ? "main" : ""}${a === null && b === null ? "・" : ""}${b === null ? "on" : ""}）` };
    }
    // 入力が main と同じなら材料の欠けも同じ＝比べてよい（片方だけ欠けた時だけ比べない）
    const why = diff.has(id) ? matMissWhyOf(id, o.matMiss) ?? stageDiffOf(tm.get(id) ?? null, to.get(id) ?? null) : stageDiffOf(tm.get(id) ?? null, to.get(id) ?? null);
    if (why) return { ...base, move: "比べられない" as const, sure: true, why };
    const move: OneMove = a === b ? "同じ" : b ? "良くなった" : "悪くなった";
    return { ...base, move, sure: move === "同じ" || (main!.n >= 2 && on!.n >= 2) };
  });
}
/** 確かめ直す問題（動いてまだ1回ずつの物）。悪くなった方を先に（上限に届いた時に止める側を先に確かめる） */
export function recheckIdsOf(ps: ReadonlyArray<OneProblem>): string[] {
  const m = ps.filter((p) => !p.sure && (p.move === "悪くなった" || p.move === "良くなった"));
  return [...m.filter((p) => p.move === "悪くなった"), ...m.filter((p) => p.move === "良くなった")].map((p) => p.id);
}
export type OneTally = { ids: number; compared: number; reached: number; better: string[]; worse: string[]; unsure: string[]; inputDiff: number };
export function oneTallyOf(ps: ReadonlyArray<OneProblem>): OneTally {
  const cmp = ps.filter((p) => p.move !== "比べられない");
  return {
    ids: ps.length, compared: cmp.length, reached: cmp.filter((p) => p.reach).length, inputDiff: ps.filter((p) => p.inputDiff).length,
    better: cmp.filter((p) => p.sure && p.move === "良くなった").map((p) => p.id), worse: cmp.filter((p) => p.sure && p.move === "悪くなった").map((p) => p.id), unsure: cmp.filter((p) => !p.sure).map((p) => p.id),
  };
}
/** 1問も届かなかった時の訳: 入力は変わったのに印が立たない（印の作りを直す）か、入力も変わらない（目当ての問題でない） */
export const oneUnreachedWhy = (inputDiff: number): string => (inputDiff ? `入力が違った ${inputDiff}問＝入力は変わったが印が立っていない（印の作りを直す）` : "入力も main と同じ＝この問題では働かない（目当ての問題を足す）");
/** 1行（流した口と朝の一覧） */
export function oneLineOf(r: Pick<OneResult, "switch" | "label" | "ok" | "why" | "problems" | "usd" | "recheckSkipped">): string {
  if (!r.ok) return `1本だけ on ${r.switch}（${r.label}）: 判定に使わない（${r.why}）`;
  const t = oneTallyOf(r.problems);
  return `1本だけ on ${r.switch}（${r.label}）: 問題 ${t.ids}・比べた ${t.compared}・届いた ${t.reached}（入力が違った ${t.inputDiff}）・確かな良 ${t.better.join(",") || "0"}・確かな悪 ${t.worse.join(",") || "0"}${t.unsure.length ? `・確かめ直せていない ${t.unsure.join(",")}` : ""}${r.usd == null ? "" : `・$${r.usd.toFixed(2)}`}`;
}

/** スイッチごとに、窓の中の控えを足し上げた問題（同じ問題は新しい晩が勝つ・純関数） */
export function mergeOneResults(rs: ReadonlyArray<OneResult>): Map<string, { results: OneResult[]; problems: OneProblem[] }> {
  const by = new Map<string, { results: OneResult[]; m: Map<string, OneProblem> }>();
  for (const r of [...rs].filter((x) => x?.v === 1 && x.ok).sort((a, b) => a.at.localeCompare(b.at))) {
    const e = by.get(r.switch) ?? { results: [], m: new Map<string, OneProblem>() };
    e.results.push(r);
    // 比べられなかった・確かめ直せていない回で、前の確かな回を消さない
    for (const p of r.problems) { const prev = e.m.get(p.id); if (prev && prev.move !== "比べられない" && prev.sure && (p.move === "比べられない" || !p.sure)) continue; e.m.set(p.id, p); }
    by.set(r.switch, e);
  }
  return new Map([...by].map(([sw, e]) => [sw, { results: e.results, problems: [...e.m.values()] }]));
}

/**
 * 段上げの判定（night-results.autoOnCandidates）に入れる組（純関数・スイッチごとに1つ・on は1本・DeepSeek）。
 *   悪化＝確かな悪化が1つ以上（揺れる問題・参考の問題は今まで通り別の欄）・少ない＝届いて比べた問題が ONE_MIN_REACHED より少ないか、確かめ直せていない悪化が残る・届かず＝1問も届かない。
 *   only は比べられた問題だけ（自分で問題を選ぶ組＝測れない問題は組に入れない）
 */
export function oneGroupsOf(rs: ReadonlyArray<OneResult>, o: { flaky?: (id: string) => boolean; ownerOf?: (id: string) => OwnerStd; kindsOf?: (id: string) => readonly GuardKind[]; minReached?: number } = {}): Array<NightGroup & { only: string[] }> {
  const min = o.minReached ?? ONE_MIN_REACHED, isRef = (id: string) => o.ownerOf?.(id) === "ref", fl = (id: string) => !!o.flaky?.(id);
  const out: Array<NightGroup & { only: string[] }> = [];
  for (const [sw, e] of mergeOneResults(rs)) {
    const cmp = e.problems.filter((p) => p.move !== "比べられない");
    const t = oneTallyOf(cmp), reached = cmp.filter((p) => p.reach).map((p) => p.id);
    const unsureWorse = cmp.filter((p) => !p.sure && p.move === "悪くなった" && !isRef(p.id) && !fl(p.id)).map((p) => p.id);
    const worse = t.worse.filter((id) => !fl(id) && !isRef(id));
    const effectAll = cmp.filter((p) => p.sure && p.move === "良くなった" && p.reach && !fl(p.id)).map((p) => p.id);
    const effect = effectAll.filter((id) => !isRef(id));
    const counted = reached.filter((id) => !isRef(id));
    const kind: NightGroup["kind"] = worse.length ? "悪化" : !reached.length ? "届かず" : counted.length < min || unsureWorse.length ? "少ない" : "悪化0";
    const typed = o.kindsOf ? cmp.filter((p) => o.kindsOf!(p.id).length && !isRef(p.id)) : [];
    const nowPass = (p: OneProblem) => majority(p.on) === true;
    const last = e.results[e.results.length - 1];
    out.push({
      label: `one-only:${sw}`, switch: sw, onSwitches: [sw], claude: false, at: last.at, kind,
      verdict: `${worse.length ? `確かな悪化 ${worse.length}` : kind === "悪化0" ? "確かな悪化0" : "比べた問題が少ない"}（1本だけ on の組 ${e.results.length}晩・届いた ${counted.length}${kind === "届かず" ? `・${oneUnreachedWhy(t.inputDiff)}` : ""}・${e.results.map((r) => r.label).join(",")}）`.slice(0, 200),
      effect, guardsPass: cmp.filter((p) => !effect.includes(p.id) && nowPass(p)).map((p) => p.id), guardsFail: cmp.filter((p) => !effect.includes(p.id) && !nowPass(p) && !fl(p.id)).map((p) => p.id),
      reached, worse, worseFlaky: t.worse.filter(fl), only: cmp.map((p) => p.id),
      ...(o.ownerOf ? { worseRef: t.worse.filter((id) => !fl(id) && isRef(id)), effectRef: effectAll.filter(isRef) } : {}),
      ...(o.kindsOf ? { guardWorse: typed.filter((p) => p.sure && p.move === "悪くなった").map((p) => p.id), guardKindsSeen: [...new Set(typed.flatMap((p) => o.kindsOf!(p.id)))].sort() as GuardKind[] } : {}),
    });
  }
  return out.sort((a, b) => a.switch.localeCompare(b.switch));
}
