// scripts/lib/switch-effect.ts — 全部 on の組から、スイッチごとの効きを1本ずつ数える（改善の輪の後半を閉じる・純関数・LLM なし・DB なし）
//
// 2026-12-25 作業員W2（台帳 #1704・統括役 12/25 05:40／06:10／06:50／06:52）:
//   朝の audit-night-results（AUTO_STAGE_ON_FROM_EXAM=on）は「判定 0・断った 0（判定の組が無い）」だった＝毎晩の本物の外れの表（main × 作った直しを全部 on）は
//   1本ずつのスイッチに分けられないので、自動の段上げの判定に1度も入らない。作ったまま off のスイッチは7日で 155→176 本。
//   理解の書面（CLAUDE.md 8）:
//   ①形: 晩ごとは順に行う手（比べ → 問題ごとに on の側にだけ立った印 → スイッチごとの触れた問題と動き → 晩の控え）・晩をまたいで繰り返し足す（同じ晩は1組）・
//        判定は分かれ道（印なし／届いていない／寄せられない／まだ少ない／効きあり／効きの外れ／どちらとも）・出口は2つの入口へ分かれる
//        （効きあり → 段上げの判定の組 autoOnCandidates・Claude の確かめは今まで通り別の組が要る／効きの外れ＋本番の影の止める候補 → 台帳の行）・全部を流れの点検の1行へ。
//   ②前提: 入口＝晩の全部 on の組の控え（rt-on-MMDD.realmiss.json の on の名簿・half・版・DROP・余りの名簿）と main の控え・比べ（.realmiss-compare.json の pairs）・
//        両方の答え（jsonl の brain.material_marks・draft.marks・writerMarks・brain の欄）・印の表（SWITCH_TARGET_MARK・書き手の表・MARK_ALIAS・SWITCH_REACH）。
//        出口＝exam-cache/switch-effect/<on label>.json（晩ごと）・exam-cache/switch-effect-verdict.json（朝の判定）・quality_daily switch_effect[:名]・台帳「効きの外れ: 名」・流れの点検。
//        例外＝最初の晩（全部まだ少ない）・main が途中で止まった晩（比べられた問題だけ数える）・版／DROP／余りの名簿が違う晩と半分ずつの組（寄せない）・
//        揺れる問題と参考の問題（#1640）は数えない・答えの無い回（比べられない）・main でも印が立つ（on と off で分けられない）・印の無いスイッチ（判定できない＝印を足すのが先）。
//   ③入れ物: 比べの控えは問題ごとの動きを持つが印を持たない → 両方の答えの jsonl を読む。段上げの判定の入れ物は「組」（単独の組・悪化0・効いた問題・守り）＝
//        全部 on の束は1本ずつの組として表せない → スイッチごとの合成の組（label switch-effect:名・on は1本・DeepSeek）を作って入れる。台帳の口は found-gap-ledger（題の頭で重ねない）。
//        work_items.switch_name は付けない（試験の結果の付け・見込みの自動の付けが同じ名の開いた行を読む＝別の道に効いてしまう）。
//   ④言い直し: 「全部 on の組で、そのスイッチの印が on の側にだけ立った問題を、そのスイッチが触れた問題とする。晩ごとに触れた問題が良くなったか悪くなったかを、
//        同じ問題に立った他のスイッチと分け合って数え、晩をまたいで足す。触れた問題が5を超えて悪化0・良くなった1以上なら効きありとして段上げの判定に入れ、
//        悪くなった方が多ければ効きの外れとして台帳に1行（本番の影で遠のいた方が多い物も同じ入口）。印が1度も立たない物は届いていない。確かめた本数を流れの点検に1行」。
//   私の解釈（統括役が決め直せる・定数はこの下）:
//     (a) 悪化0＝悪くなった問題×晩が0（割る前の数）・良くなった≧1＝割る前の数で1以上・効きの外れ＝割る前も割った後も悪＞良（重なりの割り算は寄せ方の比べに使う。
//         割った後だけで決めると 1対1 が重なりの数の差 0.01 で外れになった＝12/24 の晩の下見の ESTIMATE_REPORT_NOT_PROMISE）
//     (b) 1晩だけの物は判定しない（統括役 06:10「各1回＝揺れか本物かは分からない」・研究の型 ①の同じ設定2回の揺れ #1588 が測れるまで 2晩）。揺れる問題は朝の読みの揺れの元で除く
//     (c) 比べた問題の8割以上に立つ物は「寄せられない」（全部 on の組の動きとほぼ同じ＝1本ずつの組・半分ずつで分ける）
//     (d) 流れの点検の「確かめた本数」＝効きあり＋効きの外れ・「on の本数」＝一番新しい寄せられる晩の全部 on の候補の本数
import { rowMarksOf, targetMarkOf } from "./exam-snapshot-need";
import { MARK_ALIAS, type NightGroup } from "./night-results";
import { SWITCH_REACH } from "./exam-switch-reach";
import type { GuardKind } from "./exam-guard-kinds";
import type { FoundGap } from "./found-gap-ledger";

/** 触れた（比べた）問題×晩がこの数を超えたら判定（統括役 12/25 06:52 ③「触れた問題 5 超」） */
export const SWITCH_EFFECT_MIN_TOUCHED = 5;
/** 判定に要る晩の数（私の解釈 (b)・1晩は揺れか本物か分からない） */
export const SWITCH_EFFECT_MIN_NIGHTS = 2;
/** 比べた問題のこの割合以上に立つ物は寄せられない（私の解釈 (c)） */
export const SWITCH_EFFECT_WIDE_SHARE = 0.8;
/** 足し上げる晩の窓（古い版の晩で今のコードを決めない） */
export const SWITCH_EFFECT_WINDOW_NIGHTS = 14;
/** 流れの点検の線（統括役 06:52 ⑤「確かめた本数／on の本数・50% 未満で赤」） */
export const SWITCH_EFFECT_FLOW_LINE = 0.5;
/** 朝の判定の控えが古いとみなす時間（朝の audit-night-results が止まった） */
export const SWITCH_EFFECT_STALE_HOURS = 36;
export const SWITCH_EFFECT_METRIC = "switch_effect";
export const EFFECT_MISS_TITLE_HEAD = "効きの外れ: ";
/** 1回の朝に台帳へ足す効きの外れの上限（最初の朝に行を溢れさせない） */
export const EFFECT_MISS_MAX_PER_RUN = 12;

export type EffectMove = "良くなった" | "悪くなった" | "同じ" | "比べられない";
export type EffectPairLite = { id: string; kind?: string; move: EffectMove };
export type EffectRowLite = { id: string; brain?: Record<string, unknown> | null; draft?: unknown; writerMarks?: unknown; error?: unknown };
export type EffectNoteLite = { label: string; group?: string; half?: string | null; on?: string[]; at?: string; head?: string; dropFp?: string; endedAt?: string; spare?: { ids: string[] } | null; /** その晩の候補の一覧のファイル（realmiss-table-run の RunNote.candidates） */ candidates?: string | null };
export type SwitchMarkDef = { marks: string[]; metaKey: string | null };
export type NightProblem = { id: string; kind: string; move: EffectMove; /** on の側にだけ印が立ったスイッチ（k＝この数で割る） */ sw: string[] };
export type NightEffect = {
  v: 1; night: string; main: string; on: string; head: string | null;
  /** 全部 on の組を流し始めた時刻（同じ晩に2組ある時は新しい方を使う） */ ranAt: string | null;
  /** 控えを書いた時刻 */ at: string;
  /** 寄せてよい晩か（版・DROP・余りの名簿が同じ・main が終わった・半分ずつでない） */ ok: boolean; why: string | null;
  onSwitches: string[]; compared: number; problems: NightProblem[];
  /** main でも印が立った（on と off で分けられない）スイッチ → 問題 */ both: Record<string, string[]>;
  /** 印の無い候補（判定できない＝印を足すのが先） */ unmarked: string[];
  /** 2027-01-02 W1（統括役の決め #2267 決め2）: その晩の候補の一覧で測れない（measured=false）印の付いた候補 → 訳（「測れない（親 X が off）」等）。
   *  この欄の無い晩（前の控え・候補の一覧を読めない晩）は「分からない」＝判定に使わない */
  unmeasured?: Record<string, string>;
};
/**
 * 候補の一覧（exam-cache/realmiss-candidates/<日>.json の rows）から、全部 on の組に入った測れない候補 → 訳（純関数）。
 * 訳は why の「測れない（…）」から後ろ（親 X が off・既定の読み方が分からない 等）。一覧の形が違う時は空
 */
export function unmeasuredOfRows(rows: ReadonlyArray<{ sw?: string; include?: boolean; measured?: boolean; why?: string }> | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const r of rows ?? []) {
    if (!r || typeof r.sw !== "string" || r.include !== true || r.measured !== false) continue;
    const w = String(r.why ?? ""), i = w.indexOf("測れない");
    out[r.sw] = (i >= 0 ? w.slice(i) : "測れない").slice(0, 160);
  }
  return out;
}

/** スイッチ → 印（ブレインの段・書き手の段・言い換え・届きの表の印）と brain の欄（届きの表の metaKey）。1か所で決める */
export function switchMarkDefOf(sw: string): SwitchMarkDef {
  const r = SWITCH_REACH[sw];
  const marks = [...new Set([targetMarkOf(sw), ...(MARK_ALIAS[sw] ?? []), r?.mark ?? null].filter((x): x is string => !!x))];
  return { marks, metaKey: r?.metaKey ?? null };
}
const keysOfDef = (d: SwitchMarkDef): string[] => [...d.marks, ...(d.metaKey ? [`meta:${d.metaKey}`] : [])];
const nonEmpty = (v: unknown): boolean => v != null && v !== "" && !(Array.isArray(v) && !v.length) && !(typeof v === "object" && !Array.isArray(v) && !Object.keys(v as Record<string, unknown>).length);

/** 問題ごとに、回のどれかで立った印（数が0より大きい）と brain の欄（meta:欄・空でない）。答えの無い回は何も立たない */
export function firedOf(rows: ReadonlyArray<EffectRowLite>, metaKeys: ReadonlyArray<string> = []): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const r of rows) {
    const s = out.get(r.id) ?? new Set<string>();
    const mk = rowMarksOf(r as unknown as Parameters<typeof rowMarksOf>[0]) ?? {};
    for (const [k, v] of Object.entries(mk)) if (Number(v) > 0) s.add(k);
    const b = r.brain ?? null;
    if (b) for (const k of metaKeys) if (nonEmpty(b[k])) s.add(`meta:${k}`);
    out.set(r.id, s);
  }
  return out;
}

/** 寄せてよい晩か（純関数）。main の終わりの番号が 0 でないだけ（途中で止まった）の晩は寄せる＝流れなかった問題は「比べられない」で数えに入らない */
export function attributableNight(main: EffectNoteLite | null | undefined, on: EffectNoteLite | null | undefined): { ok: boolean; why: string | null } {
  if (!main || !on) return { ok: false, why: `組の控えが無い（main ${main ? "有り" : "無し"}・全部 on ${on ? "有り" : "無し"}）` };
  if (on.group && on.group !== "on") return { ok: false, why: `全部 on の組でない（${on.group}）` };
  if (on.half) return { ok: false, why: `半分ずつの組（${on.half}）＝候補の半分だけ on` };
  if (main.dropFp && on.dropFp && main.dropFp !== on.dropFp) return { ok: false, why: "DROP の一覧が違う（2つの組の違いが候補だけでない）" };
  if (main.head && on.head && main.head !== on.head) return { ok: false, why: `版が違う（main ${main.head}・全部 on ${on.head}）` };
  const sp = (n: EffectNoteLite) => (n.spare ? [...n.spare.ids].sort().join(",") : "");
  if (sp(main) !== sp(on)) return { ok: false, why: "OpenAI の余りの名簿が違う（同じ問題を組で別の相手が答えた）" };
  if (!main.endedAt) return { ok: false, why: "main の組が終わっていない" };
  return { ok: true, why: null };
}

/** 比べの控えが偽の動きを外す見分け（W1 12/24 の段の違い・W2 12/24 の材料の欠け）を持つか。無い形の晩は寄せない（12/23 の晩は q777・q673・q674 が段の違いの偽の悪化） */
export function compareGuardsWhy(all: Record<string, unknown> | null | undefined): string | null {
  if (!all || !Array.isArray(all.stageDiff) || !Array.isArray(all.matMiss)) return "比べの控えが古い形（段の違い・材料の欠けの見分けの前＝偽の動きが混ざる）";
  return null;
}
/** 晩の控え（純関数）: 表の問題ごとに、on の側のどれかの回で印が立ち main のどの回でも立たなかった候補のスイッチ。cmpWhy＝比べの控えの形で寄せない訳 */
export function nightEffectOf(o: { night: string; main: EffectNoteLite; on: EffectNoteLite; pairs: ReadonlyArray<EffectPairLite>; mainRows: ReadonlyArray<EffectRowLite>; onRows: ReadonlyArray<EffectRowLite>; defOf?: (sw: string) => SwitchMarkDef; at?: string; cmpWhy?: string | null; /** 候補の一覧の測れない印（unmeasuredOfRows・読めない晩は渡さない） */ unmeasured?: Readonly<Record<string, string>> | null }): NightEffect {
  const defOf = o.defOf ?? switchMarkDefOf;
  const onSw = [...new Set(o.on.on ?? [])].sort();
  const keys = new Map(onSw.map((sw) => [sw, keysOfDef(defOf(sw))] as const));
  const metaKeys = [...new Set(onSw.map((sw) => defOf(sw).metaKey).filter((x): x is string => !!x))];
  const fm = firedOf(o.mainRows, metaKeys), fo = firedOf(o.onRows, metaKeys);
  const marked = onSw.filter((sw) => keys.get(sw)!.length);
  const both: Record<string, string[]> = {};
  const problems: NightProblem[] = o.pairs.map((p) => {
    const a = fm.get(p.id) ?? new Set<string>(), b = fo.get(p.id) ?? new Set<string>();
    const sw: string[] = [];
    for (const s of marked) {
      const ks = keys.get(s)!;
      const onHit = ks.some((k) => b.has(k)), mainHit = ks.some((k) => a.has(k));
      if (onHit && !mainHit) sw.push(s);
      else if (onHit && mainHit) (both[s] ??= []).push(p.id);
    }
    return { id: p.id, kind: p.kind ?? "", move: p.move, sw };
  });
  const at0 = attributableNight(o.main, o.on);
  const at = at0.ok && o.cmpWhy ? { ok: false, why: o.cmpWhy } : at0;
  return {
    v: 1, night: o.night, main: o.main.label, on: o.on.label, head: o.on.head ?? null, ranAt: o.on.at ?? null, at: o.at ?? new Date().toISOString(),
    ok: at.ok, why: at.why, onSwitches: onSw, compared: problems.filter((p) => p.move !== "比べられない").length, problems, both, unmarked: onSw.filter((sw) => !keys.get(sw)!.length),
    ...(o.unmeasured ? { unmeasured: Object.fromEntries(onSw.filter((sw) => o.unmeasured![sw]).map((sw) => [sw, o.unmeasured![sw]])) } : {}),
  };
}

// 2027-01-02 作業員W1（統括役の決め #2267 決め2「測れない物は『効きなし』に数えず、別の欄に出す」）: 測れない＝on の側に印が立たない（届いていない の形）が、
//   候補の一覧で測れない印（measured=false・親 X が off・既定の読み方が分からない 等）の付いた晩だけで、測れた晩が1つも無い物。印が立たないのは効きが無いからではなく測れないから
export type SwitchEffectVerdict = "効きあり" | "効きの外れ" | "どちらとも" | "まだ少ない" | "寄せられない" | "届いていない" | "測れない" | "印なし";
export const SWITCH_EFFECT_VERDICTS: readonly SwitchEffectVerdict[] = ["効きあり", "効きの外れ", "どちらとも", "まだ少ない", "寄せられない", "届いていない", "測れない", "印なし"];
export type SwitchEffectRow = {
  sw: string; verdict: SwitchEffectVerdict; why: string;
  /** 候補だった晩 */ nights: string[];
  /** 比べた問題に印が立った晩（揺れ・参考を除く） */ touchedNights: string[];
  /** 触れた比べた問題×晩（揺れ・参考を除く） */ touched: number;
  /** 「問題@MM-DD」 */ better: string[]; worse: string[];
  /** 重なりの数で割った（同じ問題に立った候補の数で割る） */ betterW: number; worseW: number;
  same: number; uncomparable: number; flaky: string[]; ref: string[];
  /** 揺れる問題で悪くなった問題（守りの種類の付いた物は段上げの判定で許さない＝night-results と同じ） */ flakyWorse: string[];
  /** 比べた問題のうち立った割合（晩をまたいで） */ wideShare: number;
  /** main でも立った問題×晩 */ bothN: number;
  /** 触れた問題（重ねない・揺れ・参考を除く） */ ids: string[];
  /** 候補だった晩の比べた問題（参考を除く・守りの種類の比べに使う） */ seen: string[];
};
export type SwitchEffectAgg = {
  nights: Array<{ night: string; on: string; main: string; compared: number; onN: number; unmarked: number; unexplained: { better: string[]; worse: string[] } }>;
  skipped: Array<{ night: string; on: string; why: string }>;
  rows: SwitchEffectRow[];
  /** 一番新しい寄せられる晩の全部 on の候補 */ latestOn: string[];
  counts: Record<SwitchEffectVerdict, number>;
};
const r2 = (x: number) => Math.round(x * 100) / 100;

/** 晩を足し上げて判定（純関数）。同じ晩は新しい組（ranAt）だけ・寄せられない晩は skipped。flaky／ref の問題は数えない（揺れの元と #1640 の参考） */
export function aggregateSwitchEffect(all: ReadonlyArray<NightEffect>, o: { flaky?: (id: string) => boolean; ref?: (id: string) => boolean; minTouched?: number; minNights?: number; wideShare?: number } = {}): SwitchEffectAgg {
  const minTouched = o.minTouched ?? SWITCH_EFFECT_MIN_TOUCHED, minNights = o.minNights ?? SWITCH_EFFECT_MIN_NIGHTS, wideLine = o.wideShare ?? SWITCH_EFFECT_WIDE_SHARE;
  const skipped: SwitchEffectAgg["skipped"] = [];
  const byNight = new Map<string, NightEffect>();
  for (const n of all) {
    if (!n || n.v !== 1) continue;
    if (!n.ok) { skipped.push({ night: n.night, on: n.on, why: n.why ?? "寄せられない" }); continue; }
    const cur = byNight.get(n.night);
    const t = (x: NightEffect) => x.ranAt ?? x.at;
    if (!cur || t(n) > t(cur)) { if (cur) skipped.push({ night: cur.night, on: cur.on, why: `同じ晩の新しい組（${n.on}）を使う` }); byNight.set(n.night, n); }
    else skipped.push({ night: n.night, on: n.on, why: `同じ晩の新しい組（${cur.on}）を使う` });
  }
  const use = [...byNight.values()].sort((a, b) => a.night.localeCompare(b.night));
  type Acc = { marked: boolean; nights: string[]; touchedNights: string[]; touched: number; better: string[]; worse: string[]; betterW: number; worseW: number; same: number; uncomparable: number; flaky: string[]; ref: string[]; flakyWorse: string[]; cmpTouched: number; cmpAll: number; reachN: number; bothN: number; ids: Set<string>; seen: Set<string>; unm: string | null; measuredSeen: boolean };
  const acc = new Map<string, Acc>();
  const get = (sw: string): Acc => { let a = acc.get(sw); if (!a) { a = { marked: false, nights: [], touchedNights: [], touched: 0, better: [], worse: [], betterW: 0, worseW: 0, same: 0, uncomparable: 0, flaky: [], ref: [], flakyWorse: [], cmpTouched: 0, cmpAll: 0, reachN: 0, bothN: 0, ids: new Set(), seen: new Set(), unm: null, measuredSeen: false }; acc.set(sw, a); } return a; };
  const nightsOut: SwitchEffectAgg["nights"] = [];
  for (const n of use) {
    const tag = (id: string) => `${id}@${n.night.slice(5)}`;
    const touchedBy = new Map<string, NightProblem[]>();
    for (const p of n.problems) for (const s of p.sw) { const xs = touchedBy.get(s) ?? []; xs.push(p); touchedBy.set(s, xs); }
    const comparedIds = n.problems.filter((p) => p.move !== "比べられない").map((p) => p.id).filter((id) => !o.ref?.(id));
    const unmarked = new Set(n.unmarked);
    for (const sw of n.onSwitches) {
      const a = get(sw);
      a.nights.push(n.night);
      if (!unmarked.has(sw)) a.marked = true;
      if (n.unmeasured) { const w = n.unmeasured[sw]; if (w) a.unm = w; else a.measuredSeen = true; } // 欄の無い晩は分からない＝どちらにも数えない
      for (const id of comparedIds) a.seen.add(id);
      const ps = touchedBy.get(sw) ?? [];
      a.reachN += ps.length;
      a.bothN += n.both[sw]?.length ?? 0;
      const cmp = ps.filter((p) => p.move !== "比べられない");
      a.uncomparable += ps.length - cmp.length;
      a.cmpTouched += cmp.length; a.cmpAll += n.compared;
      let any = false;
      for (const p of cmp) {
        if (o.ref?.(p.id)) { a.ref.push(tag(p.id)); continue; }
        if (o.flaky?.(p.id)) { a.flaky.push(tag(p.id)); if (p.move === "悪くなった") a.flakyWorse.push(p.id); continue; }
        any = true; a.touched++; a.ids.add(p.id);
        const w = 1 / Math.max(1, p.sw.length);
        if (p.move === "良くなった") { a.better.push(tag(p.id)); a.betterW += w; }
        else if (p.move === "悪くなった") { a.worse.push(tag(p.id)); a.worseW += w; }
        else a.same++;
      }
      if (any) a.touchedNights.push(n.night);
    }
    const moved = n.problems.filter((p) => !p.sw.length && (p.move === "良くなった" || p.move === "悪くなった"));
    nightsOut.push({ night: n.night, on: n.on, main: n.main, compared: n.compared, onN: n.onSwitches.length, unmarked: n.unmarked.length, unexplained: { better: moved.filter((p) => p.move === "良くなった").map((p) => p.id), worse: moved.filter((p) => p.move === "悪くなった").map((p) => p.id) } });
  }
  const rows: SwitchEffectRow[] = [...acc.entries()].map(([sw, a]) => {
    const wide = a.cmpAll ? a.cmpTouched / a.cmpAll : 0;
    const bw = r2(a.betterW), ww = r2(a.worseW);
    let verdict: SwitchEffectVerdict, why: string;
    if (!a.marked) { verdict = "印なし"; why = "印が無い（SWITCH_TARGET_MARK・書き手の表・SWITCH_REACH に無い）＝判定できない・印を足すのが先"; }
    else if (!a.reachN) {
      if (a.bothN) { verdict = "寄せられない"; why = `main でも印が立つ（${a.bothN}問×晩）＝on と off で分けられない`; }
      else if (a.unm && !a.measuredSeen) { verdict = "測れない"; why = `${a.unm}＝候補だった ${a.nights.length}晩で on の側に印が立たないのは測れないから（効きなしに数えない・測れる形にするのが先）`; }
      else { verdict = "届いていない"; why = `候補だった ${a.nights.length}晩で on の側に印が1度も立たない（#1695 の届きの点検へ）`; }
    }
    else if (wide >= wideLine) { verdict = "寄せられない"; why = `比べた問題の ${Math.round(wide * 100)}% に立つ＝全部 on の組の動きとほぼ同じ（1本ずつの組・半分ずつで分ける）`; }
    else if (a.touched <= minTouched || a.touchedNights.length < minNights) { verdict = "まだ少ない"; why = `触れた ${a.touched}（${minTouched} を超えたら判定）・${a.touchedNights.length}晩（${minNights}晩から・1晩は揺れか本物か分からない）`; }
    else if (!a.worse.length && a.better.length) { verdict = "効きあり"; why = `悪化0・良くなった ${a.better.length}（割って ${bw}）・触れた ${a.touched}・${a.touchedNights.length}晩`; }
    else if (a.worse.length > a.better.length && a.worseW > a.betterW) { verdict = "効きの外れ"; why = `悪くなった ${a.worse.length}（割って ${ww}）＞ 良くなった ${a.better.length}（割って ${bw}）・触れた ${a.touched}・${a.touchedNights.length}晩`; }
    else { verdict = "どちらとも"; why = a.better.length + a.worse.length ? `良くなった ${a.better.length}（割って ${bw}）・悪くなった ${a.worse.length}（割って ${ww}）・触れた ${a.touched}` : `触れた ${a.touched}・良も悪も0（動かない＝効き目が表に出ない）`; }
    return { sw, verdict, why, nights: a.nights, touchedNights: a.touchedNights, touched: a.touched, better: a.better, worse: a.worse, betterW: bw, worseW: ww, same: a.same, uncomparable: a.uncomparable, flaky: a.flaky, ref: a.ref, flakyWorse: [...new Set(a.flakyWorse)], wideShare: r2(wide), bothN: a.bothN, ids: [...a.ids].sort(), seen: [...a.seen].sort() };
  }).sort((x, y) => SWITCH_EFFECT_VERDICTS.indexOf(x.verdict) - SWITCH_EFFECT_VERDICTS.indexOf(y.verdict) || y.touched - x.touched || x.sw.localeCompare(y.sw));
  const counts = Object.fromEntries(SWITCH_EFFECT_VERDICTS.map((v) => [v, 0])) as Record<SwitchEffectVerdict, number>;
  const latest = use[use.length - 1];
  const latestOn = latest ? latest.onSwitches : [];
  const latestSet = new Set(latestOn);
  for (const r of rows) if (!latest || latestSet.has(r.sw)) counts[r.verdict]++;
  return { nights: nightsOut, skipped, rows, latestOn, counts };
}

/** 確かめた本数（効きあり＋効きの外れ・一番新しい晩の候補だけ） */
export const checkedOf = (agg: Pick<SwitchEffectAgg, "counts">): number => agg.counts["効きあり"] + agg.counts["効きの外れ"];

/** 1行（朝の1枚・判定の控え・流れの点検の訳） */
export function switchEffectLine(agg: SwitchEffectAgg): string {
  const c = agg.counts, n = agg.latestOn.length;
  if (!agg.nights.length) return `全部 on の組の効き（#1704）: 寄せられる晩がまだ無い${agg.skipped.length ? `（寄せない晩 ${agg.skipped.length}: ${agg.skipped.slice(0, 3).map((s) => `${s.on} ${s.why}`).join("・")}）` : ""}`;
  return `全部 on の組の効き（#1704・${agg.nights.length}晩 ${agg.nights.map((x) => x.night.slice(5)).join("・")}）: 確かめた ${checkedOf(agg)}/${n}本（効きあり ${c["効きあり"]}・効きの外れ ${c["効きの外れ"]}）・どちらとも ${c["どちらとも"]}・まだ少ない ${c["まだ少ない"]}・寄せられない ${c["寄せられない"]}・届いていない ${c["届いていない"]}・測れない ${c["測れない"] ?? 0}・印なし ${c["印なし"]}`;
}

/**
 * 効きありのスイッチを、段上げの判定（scripts/lib/night-results.autoOnCandidates）に入れる合成の組（純関数）。
 *   1本ずつの組と同じ形: on のスイッチは1本・DeepSeek の組・悪化0・効いた問題＝良くなった問題・届いた問題＝触れた問題。Claude の確かめの組は作らない（今まで通り別に要る）。
 *   守り（#1587）: 種類の付いた問題の守りの比べ＝候補だった晩の比べた問題の種類（1本ずつの組の「組の問題の全部」と同じ）・守りが悪くなった＝触れた問題のうち揺れる問題で悪くなった物
 *   （揺れない悪化は効きありにならない＝ここに来ない）。束の他のスイッチだけが立った守りの悪化は、そのスイッチに寄せない
 */
export function switchEffectGroups(agg: SwitchEffectAgg, o: { at: string; kindsOf?: (id: string) => readonly GuardKind[] }): Array<NightGroup & { only: string[] }> {
  return agg.rows.filter((r) => r.verdict === "効きあり").map((r) => {
    const effect = [...new Set(r.better.map((t) => t.split("@")[0]))].sort();
    const guardPart = o.kindsOf ? {
      guardWorse: r.flakyWorse.filter((id) => o.kindsOf!(id).length),
      guardKindsSeen: [...new Set(r.seen.flatMap((id) => o.kindsOf!(id)))].sort() as GuardKind[],
    } : {};
    return {
      label: `switch-effect:${r.sw}`, switch: r.sw, onSwitches: [r.sw], claude: false, at: o.at, kind: "悪化0" as const,
      verdict: `確かな悪化0（全部 on の組 ${r.touchedNights.length}晩・印で寄せた・#1704）`.slice(0, 120),
      effect, guardsPass: [], guardsFail: [], reached: r.ids, worse: [], worseFlaky: r.flakyWorse, ...guardPart, only: r.seen,
    };
  });
}

export type ShadowStopLite = { switch_name: string; provider: string; verdict: string; closer: number; farther: number; differs: number; n: number };
/**
 * 効きの外れの入口（純関数）: 全部 on の組の効きの外れと、本番の影の比べの止める候補（遠のいた＞近づいた・brain-shadow の shadowVerdictOf の stop）を、
 *   スイッチごとに1つの台帳の行（found-gap-ledger・題の頭「効きの外れ: 名」で重ねない＝毎朝 next_step だけ更新）にする。本番の表の段が off でない物を先に（priority 10）
 */
export function effectMissGapsOf(o: { exam: ReadonlyArray<SwitchEffectRow>; shadow: ReadonlyArray<ShadowStopLite>; stageOf: (sw: string) => string; max?: number }): FoundGap[] {
  const by = new Map<string, { exam: SwitchEffectRow | null; shadow: ShadowStopLite[] }>();
  for (const r of o.exam) if (r.verdict === "効きの外れ") by.set(r.sw, { exam: r, shadow: [] });
  for (const s of o.shadow) if (s.verdict === "stop") { const x = by.get(s.switch_name) ?? { exam: null, shadow: [] }; x.shadow.push(s); by.set(s.switch_name, x); }
  const out: FoundGap[] = [];
  for (const [sw, x] of by) {
    const stage = o.stageOf(sw) || "off";
    const parts = [
      ...(x.exam ? [`全部 on の組 悪 ${x.exam.worse.length}・良 ${x.exam.better.length}`] : []),
      ...x.shadow.map((s) => `影（${s.provider}）遠 ${s.farther}・近 ${s.closer}`),
    ];
    const examText = x.exam ? `全部 on の組（${x.exam.touchedNights.length}晩）: 触れた ${x.exam.touched}・悪くなった ${x.exam.worse.slice(0, 6).join(",")}（割って ${x.exam.worseW}）・良くなった ${x.exam.better.length}（割って ${x.exam.betterW}）。` : "";
    const shadowText = x.shadow.map((s) => `本番の影の比べ（7日・${s.provider}）: 遠のいた ${s.farther}・近づいた ${s.closer}／違った ${s.differs} of ${s.n}番。`).join("");
    const next = `［#1704 効きの外れの入口］${examText}${shadowText}本番の表の段 ${stage}${stage === "off" ? "（段上げしない候補）" : "（本番で効いている＝先に見る）"}。次: 1本ずつの組（--switch=${sw} --env=${sw}=on --only=<悪くなった問題>）か --bisect で確かめ、外れなら直すか止める（rollout_overrides）`;
    out.push({ title: `${EFFECT_MISS_TITLE_HEAD}${sw}（${parts.join("・")}）`, owner: "統括役", area: "試験", priority: stage === "off" ? 20 : 10, next });
  }
  return out.sort((a, b) => (a.priority ?? 20) - (b.priority ?? 20) || a.title.localeCompare(b.title)).slice(0, o.max ?? EFFECT_MISS_MAX_PER_RUN);
}

/** quality_daily の行（純）: 触れたスイッチごとに switch_effect:<名>（value＝割った良−割った悪・n＝触れた）と、まとめの switch_effect（value＝確かめた本数・n＝on の本数） */
export function switchEffectQualityRows(day: string, agg: SwitchEffectAgg, source: string): Array<{ day: string; metric: string; scope: string; value: number; n: number; detail: Record<string, unknown>; source: string }> {
  const per = agg.rows.filter((r) => r.touched > 0 || r.verdict === "効きあり" || r.verdict === "効きの外れ").map((r) => ({
    day, metric: `${SWITCH_EFFECT_METRIC}:${r.sw}`, scope: "all", value: r2(r.betterW - r.worseW), n: r.touched,
    detail: { verdict: r.verdict, why: r.why, nights: r.touchedNights, better: r.better.slice(0, 20), worse: r.worse.slice(0, 20), betterW: r.betterW, worseW: r.worseW, same: r.same, uncomparable: r.uncomparable, flaky: r.flaky.length, ref: r.ref.length, wideShare: r.wideShare },
    source,
  }));
  const sum = { day, metric: SWITCH_EFFECT_METRIC, scope: "all", value: checkedOf(agg), n: agg.latestOn.length, detail: { counts: agg.counts, nights: agg.nights.map((x) => ({ night: x.night, on: x.on, compared: x.compared, unexplained: x.unexplained })), skipped: agg.skipped.slice(0, 10), line: switchEffectLine(agg) }, source };
  return [...per, sum];
}

/** 流れの点検の事実（朝の判定の控え exam-cache/switch-effect-verdict.json の頭） */
export type SwitchEffectFact = { at: string; nights: number; latestNight: string | null; onN: number; checked: number; counts: Record<SwitchEffectVerdict, number>; line: string };
export function switchEffectFactOf(agg: SwitchEffectAgg, at: string): SwitchEffectFact {
  return { at, nights: agg.nights.length, latestNight: agg.nights[agg.nights.length - 1]?.night ?? null, onN: agg.latestOn.length, checked: checkedOf(agg), counts: agg.counts, line: switchEffectLine(agg) };
}
/** 流れの点検の判定（純関数）。undefined＝読んでいない・null＝控えがまだ無い（朝の audit-night-results の新しい版が流れていない） */
export function switchEffectFlowVerdict(f: SwitchEffectFact | null | undefined, nowMs: number): { state: "ok" | "bad" | "unknown"; why: string } {
  if (f === undefined) return { state: "unknown", why: "読んでいない" };
  if (f === null) return { state: "unknown", why: "朝の判定の控え（exam-cache/switch-effect-verdict.json）がまだ無い＝朝の audit-night-results の新しい版が流れていない" };
  const age = (nowMs - Date.parse(f.at)) / 3_600_000;
  if (!Number.isFinite(age) || age > SWITCH_EFFECT_STALE_HOURS) return { state: "bad", why: `朝の判定の控えが古い（${Number.isFinite(age) ? `${Math.round(age)}時間前` : "時刻が読めない"}）＝朝の audit-night-results が止まっている・${f.line}` };
  if (!f.nights || !f.onN) return { state: "bad", why: `寄せられる晩が無い＝全部 on の組の効きを1本も確かめられない・${f.line}` };
  const share = f.checked / f.onN;
  const s = `${f.line}（${Math.round(share * 100)}%・線 ${Math.round(SWITCH_EFFECT_FLOW_LINE * 100)}%）`;
  return share < SWITCH_EFFECT_FLOW_LINE ? { state: "bad", why: s } : { state: "ok", why: s };
}
