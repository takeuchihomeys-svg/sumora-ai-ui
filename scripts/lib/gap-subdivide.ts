// scripts/lib/gap-subdivide.ts — 穴1つごとの細分化の案（作業員A・2026-11-30・竹内さん 11/30「ここの部分徹底的に強化する」・統括役の最優先）
//   「穴を見つける → 土台を作る・細分化する → 渡す → 直ったかを確かめる」の A の受け持ち＝細分化の案と、統括・ブレインにつなぐ所。
//   穴の形は L の scripts/lib/gap-types.ts（Gap）。集める・重ねない・閉じるは L。純関数・LLM なし・DB なし・記録だけ。
//   最初の当て先は申込までの地図の「駅の穴」（統括役の決め 11/30・台帳 #687 をこの仕組みの中で閉じる）。
//
//   案の5つ（決まった計算）:
//   ① どの土台のどの葉が足りないか: 土台（Gap.foundation／駅なら route.path・route.now）× 受け持ち表の段（持つ・使う・反映のどこが欠けたか＝呼ぶ側が渡す）
//   ② 分ける軸: 穴の番の実物（竹内さんの一手つき）を軸ごとに分け、分けた時に一手が一番決まる（多数の割合が上がる）軸を選ぶ（#744 の読みと同じ）。
//      軸: 駅の中の状態・お客様の通の種類・こちらの前の通の種類（v4）・直前の AIX・時間（返すまでの分の粗い帯）
//   ③ 物差し: 何を数えれば直ったと言えるか（見つけ口ごと・閉じ方は gap-types の closeByOfSource）
//   ④ 効く材料・印の名前の案（スイッチの名前・material_marks の印）
//   ⑤ 竹内さんの決めが要るか: 分けた後も 7割に届く組が無い・n が少ない → 要る（質問の下書き）
import type { Gap } from "./gap-types";
import { closeByOfSource, GAP_CAUSE_JA } from "./gap-types";

/** 穴の番の実物1つ（本文は持たない・竹内さんの一手と軸の値だけ） */
export type GapTurn = {
  conv: string;
  /** 竹内さん本人の一手（"AIX:estimate_sheet"・"返信" 等） */
  act: string;
  /** 軸の値（無い軸は省く） */
  axes: Partial<Record<SplitAxis, string | null>>;
  /** 試験の問題の id（試験の写しから作った番の時） */
  examId?: string | null;
};
export type SplitAxis = "substate" | "cust" | "ours" | "prevAix" | "gap" | "cands" | "chase" | "deep" | "station";
export const AXIS_JA: Record<SplitAxis, string> = { substate: "駅の中の状態", cust: "お客様の通の種類", ours: "こちらの前の通の種類（v4）", prevAix: "直前の AIX", gap: "返すまでの時間", cands: "送れる候補が揃っているか", chase: "お客様の催促があるか（関係の地図 ②信頼）", deep: "深い質問の話題（関係の地図 ②信頼）", station: "申込までの地図の駅" };

export type AxisScore = { axis: SplitAxis; base: number; split: number; gain: number; groups: Array<{ value: string; n: number; top: string; share: number }> };
const topOf = (acts: readonly string[]) => {
  const c = new Map<string, number>(); for (const a of acts) c.set(a, (c.get(a) ?? 0) + 1);
  const [top, n] = [...c.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0] ?? ["", 0];
  return { top, share: acts.length ? n / acts.length : 0 };
};
const r2 = (x: number) => Math.round(x * 100) / 100;

/** 軸ごとに、分けた時の一手の決まり方（多数の割合の重み付きの平均）と、分けない時からの上がり（純関数）。minGroup 未満の組は「その他」にまとめる */
export function scoreAxes(turns: readonly GapTurn[], axes: readonly SplitAxis[] = ["substate", "cust", "ours", "prevAix", "gap", "cands"], minGroup = 3): AxisScore[] {
  const base = topOf(turns.map((t) => t.act)).share;
  const out: AxisScore[] = [];
  for (const axis of axes) {
    const by = new Map<string, string[]>();
    for (const t of turns) { const v = t.axes[axis]; if (v == null) continue; by.set(v, [...(by.get(v) ?? []), t.act]); }
    if (by.size < 2) continue;
    const small = [...by.entries()].filter(([, a]) => a.length < minGroup);
    const groups = [...by.entries()].filter(([, a]) => a.length >= minGroup);
    if (small.length) groups.push(["その他", small.flatMap(([, a]) => a)]);
    if (groups.length < 2) continue;
    const n = groups.reduce((s, [, a]) => s + a.length, 0);
    const split = groups.reduce((s, [, a]) => s + topOf(a).share * a.length, 0) / Math.max(1, n);
    out.push({ axis, base: r2(base), split: r2(split), gain: r2(split - base), groups: groups.map(([value, a]) => ({ value, n: a.length, ...(() => { const t = topOf(a); return { top: t.top, share: r2(t.share) }; })() })).sort((a, b) => b.n - a.n) });
  }
  return out.sort((a, b) => b.gain - a.gain || a.axis.localeCompare(b.axis));
}

export type DutyStageState = { have?: "済" | "欠け" | "未確認"; use?: "済" | "欠け" | "未確認"; reflect?: "済" | "欠け" | "未確認" };
export type SubdividePlan = {
  key: string;
  /** ① 足りない葉 */
  leaf: { foundation: string; station: string | null; missingStages: string[]; cause: string };
  /** ② 分ける軸（無ければ null＝分けても決まらない） */
  axis: AxisScore | null;
  /** ③ 物差し */
  measure: { what: string; closeBy: "count_down" | "rate_up" };
  /** ④ スイッチ・印の名前の案 */
  names: { switch: string; mark: string };
  /** ⑤ 竹内さんの決めが要るか・質問の下書き */
  needsOwner: boolean; question: string | null;
  /** 番が minN に届かない＝決めの前に数を集める（質問は出さない・推して決まりを作らない） */
  needsData: boolean;
  /** 分けた組のうち 7割以上で決まる組（直しの候補＝材料の1行の当て先） */
  decidedGroups: Array<{ value: string; n: number; top: string; share: number }>;
};

/** 印の名前の頭（分かれ道「分:xxx」は branch_xxx） */
const markSlug = (s: string) => (s.startsWith("分:") ? `branch_${s.slice(2)}` : s).replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "").toLowerCase() || "x";
const slug = (s: string) => s.normalize("NFKC").replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_|_$/g, "").toUpperCase().slice(0, 24) || "X";
/** 穴1つの案（純関数） */
export function subdivideGap(g: Gap, turns: readonly GapTurn[], o: { duty?: DutyStageState | null; minDecided?: number; minN?: number; axes?: readonly SplitAxis[] } = {}): SubdividePlan {
  const minDecided = o.minDecided ?? 0.7, minN = o.minN ?? 5;
  const foundation = g.foundation ?? (g.station ? "route.now" : "unknown");
  const missingStages = (["have", "use", "reflect"] as const).filter((s) => o.duty?.[s] && o.duty[s] !== "済").map((s) => ({ have: "持つ", use: "使う", reflect: "反映" })[s]);
  const scores = o.axes ? scoreAxes(turns, o.axes) : scoreAxes(turns);
  const best = scores.find((s) => s.gain > 0) ?? null;
  const decidedGroups = best ? best.groups.filter((x) => x.value !== "その他" && x.n >= minN && x.share >= minDecided) : [];
  const where = g.station ? `駅 ${g.station}` : g.scene ? `場面 ${g.scene}` : foundation;
  const names = { switch: `${slug(g.station ?? g.scene ?? foundation)}_SPLIT_${best ? slug(best.axis) : "NONE"}`, mark: `${markSlug(g.station ?? g.scene ?? foundation)}_split` };
  const needsData = turns.length < minN;
  const needsOwner = !needsData && !decidedGroups.length;
  const question = needsOwner
    ? `【竹内さんへの確認・${where}】${g.what}（${GAP_CAUSE_JA[g.cause]}・${turns.length}番）。竹内さんの一手が${best ? `「${AXIS_JA[best.axis]}」で分けても7割に届く組がありません（一番近いのは ${best.groups.map((x) => `${x.value}→${x.top} ${Math.round(x.share * 100)}%（${x.n}）`).slice(0, 3).join("・")}）` : "どの軸で分けても決まりません"}。この番はどう動くのが正しいですか？`
    : null;
  return {
    key: g.key,
    leaf: { foundation, station: g.station ?? null, missingStages, cause: GAP_CAUSE_JA[g.cause] },
    axis: best,
    measure: { what: g.station ? `駅 ${g.station} で駅と竹内さんの一手が合う割合（route:station_misread_move の駅ごと）・読み違いの番の数` : `${where} の「${g.what}」の番の数`, closeBy: g.closeBy ?? closeByOfSource(g.source) },
    names,
    needsOwner, question, needsData,
    decidedGroups,
  };
}

/** 統括につなぐ: 受け持ち表・部品の表の足しの下書き（文字列・コードに貼る形） */
export function dutyDraftOf(p: SubdividePlan, owner: string): { ownRow: string; partKey: string } {
  return {
    ownRow: `{ key: "${p.names.mark}", name: "${p.leaf.station ?? p.leaf.foundation} を${p.axis ? AXIS_JA[p.axis.axis] : "（軸なし）"}で分けた1行（${p.names.switch}）", owner: "${owner}", mark: "${p.names.mark}" },`,
    partKey: `PART_KEYS_1130["${p.leaf.foundation}"] に "${p.names.mark}"`,
  };
}

/** ブレインにつなぐ: 効きを見る試験の組の候補（効く＝穴の番の試験の問題・守り＝同じ駅で読み違いでない問題） */
export function examBundleOf(p: SubdividePlan, turns: readonly GapTurn[], guardPool: readonly string[], max = 6): { eff: string[]; guard: string[] } {
  const eff = [...new Set(turns.map((t) => t.examId).filter((x): x is string => !!x))].slice(0, max);
  const guard = guardPool.filter((id) => !eff.includes(id)).slice(0, max);
  return { eff, guard };
}

/** 渡しの文の下書き（統括役が作業員に渡す1通・持ち主は土台の持ち主） */
export function handoffDraftOf(p: SubdividePlan, owner: string, bundle: { eff: string[]; guard: string[] }): string {
  const lines = [
    `${owner} へ（穴の細分化・${p.leaf.station ? `駅 ${p.leaf.station}` : p.leaf.foundation}）:`,
    `- 足りない葉: 土台 ${p.leaf.foundation}${p.leaf.missingStages.length ? `（欠けた段: ${p.leaf.missingStages.join("・")}）` : ""}・元 ${p.leaf.cause}`,
    p.axis ? `- 分ける軸: ${AXIS_JA[p.axis.axis]}（分けない時 ${Math.round(p.axis.base * 100)}% → 分けて ${Math.round(p.axis.split * 100)}%）` : "- 分ける軸: なし（どの軸でも決まらない）",
    p.decidedGroups.length ? `- 7割以上で決まる組: ${p.decidedGroups.map((x) => `${x.value}→${x.top}（${Math.round(x.share * 100)}%・${x.n}番）`).join("／")}` : "- 7割以上で決まる組: なし",
    `- 物差し: ${p.measure.what}（閉じ方 ${p.measure.closeBy === "rate_up" ? "率が上がる" : "数が減る"}）`,
    `- 名前の案: スイッチ ${p.names.switch}（既定 off・段階で読む）・印 ${p.names.mark}`,
    `- 試験の組の候補: 効く ${bundle.eff.join("・") || "なし（試験の問題が無い＝先に問題を足す）"}／守り ${bundle.guard.join("・") || "なし"}`,
    p.needsData ? "- 竹内さんの決め: まだ聞かない（番が少ない＝先に数を集める）" : p.needsOwner ? `- 竹内さんの決めが要る: ${p.question}` : "- 竹内さんの決め: 要らない（過半数の形がある）",
  ];
  return lines.join("\n");
}
