// scripts/lib/effect-targets.ts — 作ったまま off の行の「効く問題の当て先」を、出どころを持って1つにまとめる（純関数・読むだけ・LLM なし）
//
// 2027-01-02 作業員W2（#2253 on にする前の関所の2歩目・統括役の頼み）。
//   on-ready の候補 154 のうち 150 が ①試験の質で最初に落ち、その一番大きい束（問1〜3 の答えを待たずに直せる物）が
//   「効く問題の当て先が無い（直す外れの型の番が試験に無い）」88 本だった。
//   今の当て先は手の2つだけ（場面の地図 scene-map＝12/05 に手で作った 77 本／前に積んだ組の --only）。
//   12/05 より後に作って1本ずつの組をまだ積んでいない行は、番が試験に「ある」のに当て先が空になる:
//     ・台帳の行に、直すために作った本物の番の問題の番号（q000）を書いている
//     ・全部 on の晩の組（exam-cache/switch-effect/rt-on-*.json）で、そのスイッチの印が立った問題がある
//   この2つは置き場にあるのに、off-backlog の effOf に届いていない（連携の切れ）。ここで合流させる。
//
// 理解の書面（CLAUDE.md 8）
//   ① 形: 合流＋分かれ道。出どころ4つが1つの当て先の並びに合流する。分かれ道は「手の当て先（地図・前の --only）があるか」:
//      ある → 今まで通り手の物だけ（並び・数・費用を変えない）／無い → 台帳の字の番号 → 晩の組で印が立った問題 の順で埋める。
//   ② 前提: 前＝台帳 built_off の行（題・次の手・止まり）・scene-map（手元の写しと試験の置き場の2つ・exam-conductor と同じく置き場が勝つ）・
//      前の組の --only・晩の組の控え（14晩の窓）・試験の問題の表 spec.json。後＝off-backlog の eff（値打ち・葉の外れ・夜の案）→ on-ready の①。
//      例外: 台帳の字の番号が試験の問題の表に無い（古い番号・別の表）→ 捨てる。晩の控えが窓の外・印が無いスイッチ → 0。上限 8 問（今と同じ）。
//      晩の組の問題は、悪くなった → 良くなった → 変わらない の順（on で動いた所を先に確かめる）。
//   ③ 入れ物: effOf は問題の番号の並び（string[]）しか返せない＝出どころを持てない → 出どころは別の表（sources）で返し、
//      OffVerdict.eff の形は変えない（self-improve・夜の案・on-ready がそのまま読める）。
//   ④ 竹内さんの言葉の言い直し（12/25「試験の質を上げれるように、細かく土台作って」・01/01「on にするときはちゃんとうまいことできるように」）:
//      「直す外れの型の本物の番が試験に無い」を、(a) 番は試験にあるのに当て先の表に届いていない（連携の切れ＝ここで直す）と
//      (b) 本当に無い（足りない土台＝本物の番を試験に足す・realmiss の足し）に分け、(b) だけを残りとして数える。
//   ここでしないこと: 夜の試験を積まない（夜の案 night-plan-proposal は統括役が移す）・印を足さない（問1）・on にしない。
export const EFFECT_TARGETS_MAX = 8;

export type EffectTargetSource = "scene_map" | "past_only" | "ledger_text" | "night_touch";
export const EFFECT_TARGET_SOURCES: readonly EffectTargetSource[] = ["scene_map", "past_only", "ledger_text", "night_touch"];
export const EFFECT_TARGET_SOURCE_JA: Readonly<Record<EffectTargetSource, string>> = {
  scene_map: "場面の地図（scene-map）",
  past_only: "前に積んだ組の --only",
  ledger_text: "台帳の行に書いた問題の番号",
  night_touch: "全部 on の晩の組で印が立った問題",
};

export type EffectTargets = { ids: string[]; from: Record<string, EffectTargetSource>; bySource: Record<EffectTargetSource, number> };

/** 問題の番号の形（q＋3〜4桁・前後が英数字でない） */
const PROBLEM_ID_RE = /(?<![A-Za-z0-9_])q(\d{3,4})(?![0-9])/g;

/** 台帳の字から試験の問題の番号を拾う（出た順・重ねない・試験の表にある物だけ） */
export function ledgerProblemIdsOf(text: string | null | undefined, known: ReadonlySet<string>): string[] {
  const out: string[] = [];
  for (const m of String(text ?? "").matchAll(PROBLEM_ID_RE)) {
    const id = `q${m[1]}`;
    if (known.has(id) && !out.includes(id)) out.push(id);
  }
  return out;
}

/** 晩の組で印が立った問題（switch-effect の行）を、悪くなった → 良くなった → 変わらない の順に（「問題@MM-DD」の日を外す・重ねない） */
export function touchedTargetsOf(row: { ids: readonly string[]; worse?: readonly string[]; better?: readonly string[] } | null | undefined): string[] {
  if (!row) return [];
  const strip = (x: string) => x.replace(/@\d{2}-\d{2}$/, "");
  const ids = new Set(row.ids);
  const out: string[] = [];
  for (const id of [...(row.worse ?? []).map(strip), ...(row.better ?? []).map(strip), ...row.ids]) if (ids.has(id) && !out.includes(id)) out.push(id);
  return out;
}

export type EffectTargetInputs = {
  sceneMap?: Readonly<Record<string, { only?: readonly string[] } | undefined>>;
  pastOnly?: ReadonlyMap<string, ReadonlySet<string> | readonly string[]>;
  /** スイッチ → 台帳の字の問題の番号（ledgerProblemIdsOf の出口） */
  ledgerText?: ReadonlyMap<string, readonly string[]>;
  /** スイッチ → 晩の組で印が立った問題（touchedTargetsOf の出口） */
  nightTouch?: ReadonlyMap<string, readonly string[]>;
};

/** 効く問題の当て先（分かれ道: 手の当て先があれば手の物だけ・無ければ台帳の字 → 晩の組 で埋める）。上限 max */
export function effectTargetsOf(sw: string, src: EffectTargetInputs, max = EFFECT_TARGETS_MAX): EffectTargets {
  const from: Record<string, EffectTargetSource> = {};
  const bySource = Object.fromEntries(EFFECT_TARGET_SOURCES.map((s) => [s, 0])) as Record<EffectTargetSource, number>;
  const ids: string[] = [];
  const add = (xs: Iterable<string> | undefined, s: EffectTargetSource) => {
    for (const id of xs ?? []) { if (ids.length >= max) return; if (from[id]) continue; ids.push(id); from[id] = s; bySource[s]++; }
  };
  add(src.sceneMap?.[sw]?.only, "scene_map");
  add(src.pastOnly?.get(sw), "past_only");
  if (!ids.length) {
    add(src.ledgerText?.get(sw), "ledger_text");
    add(src.nightTouch?.get(sw), "night_touch");
  }
  return { ids, from, bySource };
}

/** 出どころの数え（行ごとの一番目の出どころ・当て先の無い行は none） */
export function effectSourceCounts(ts: ReadonlyArray<EffectTargets>): Record<EffectTargetSource | "none", number> {
  const c = { scene_map: 0, past_only: 0, ledger_text: 0, night_touch: 0, none: 0 } as Record<EffectTargetSource | "none", number>;
  for (const t of ts) { const first = t.ids.length ? t.from[t.ids[0]] : "none"; c[first]++; }
  return c;
}
