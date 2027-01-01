// scripts/lib/decision-bridge.ts — 夜の「決めが本番に入ったか」の数え（check-decisions-reflected）の、台帳の行の無い決めを柱の列の束にする決まり（純関数・台帳 #1881 ②・KB 931ffc7f）
//
// 2026-12-26 統括役（竹内さん 12/26 17時台「設計知見にわたしても優先順位ひくいとやらないという場合ある…重要なのは重要にする土台整えているのか　土台しっかりと整える必要がある」）:
//   実物（17:30 の DB）: 夜の数えは毎晩 決め 1,850本を 入っている／作ったまま off（248）／作っていない（17）／一部だけ（13）に分けるが、
//   「記録だけ＝台帳は書かない」で、朝の1枚の上位3つの文に出るだけだった。台帳の行の無い決めは誰の列にも入らず、段が高くても手が付かない。
//   ここでは、作っていない・作ったまま off・一部だけ の決めのうち台帳の行（v.ledger・作りかけを含む）が1本も無い物＝宙に浮いた決めを、
//   分けごとに1行の束にして柱3（連携と反映を数えて直す）の列に入れる（弱い所の表の結び weakness-bridge と同じ形・1本ずつの行は作らない＝台帳が溢れない）。
//   束の kb_ids に宙に浮いた決めの id を入れない（入れると次の晩に「行がある」に数えて 0 に見える＝自分で数を消す）。
//   束が減るのは、1本ずつ ①作る物がある→柱の子に行を作り kb_ids に決めの id ②作る物が無い決まり→設計知見の札「決まりだけ」③上書き済み→kb-retire のどれかをした時だけ。
//   迷う（unsure）・考え方（principle）・入っている（in）・台帳にあるが作りかけ（in_ledger）は束に入れない。
// 2026-12-31 作業員W2（台帳 #1874・統括役 12/31 14時台「同じ穴が、決めの結び scripts/lib/decision-bridge-run.ts にもあります」）: 束の行の next_step を丸ごと
//   置き換えず、頭の【線】と持ち主の行を残して結びの塊（「[MM/DD HH:MM 夜の数え・#1881 ②] 台帳の行の無い決め」の行から下）だけ替える。
//   updated_at は段が todo の行だけ進める（decisionBundlePatch・共通の純関数 scripts/lib/ledger-next-merge.ts）。閉じる時（done）の updated_at は今のまま
import { autoTouch, mergeAutoBlock } from "./ledger-next-merge";
export const DECISION_BRIDGE_HEAD = "決めが本番に入っていない: ";
export const DECISION_BRIDGE_PILLAR = 1778;
export type BridgeKind = "not_built" | "built_off" | "partial";
export const BRIDGE_KINDS: ReadonlyArray<BridgeKind> = ["not_built", "built_off", "partial"];
// built_off の正本は scripts/lib/decisions-reflected.ts（竹内さんの決めの反映の状態。台帳の段の built_off ではない・2027-01-02 #2252）
export const BRIDGE_KIND_JA: Record<BridgeKind, string> = { not_built: "作っていない", built_off: "作ったまま off", partial: "一部だけ（pct）" };
/** 束の next_step に出す上位の数 */
export const BRIDGE_TOP = 12;

export type BridgeInput = { kbId: string | null; title: string; days: number | null; ledger: ReadonlyArray<number>; offHint?: boolean };
export type DecisionBundle = { kind: BridgeKind; all: number; floating: Array<{ id8: string; title: string; days: number | null }> };

const clean = (t: string) => String(t ?? "").replace(/^【[^】]*】/, "").replace(/\s+/g, " ").trim();

/** 分けごとの束（宙に浮いた決め＝台帳の行が1本も無く設計知見の id のある物・古い順）。宙に浮いた決めが0の分けも返す（束を閉じるため） */
export function decisionBundles(by: Record<BridgeKind, ReadonlyArray<BridgeInput>>): DecisionBundle[] {
  return BRIDGE_KINDS.map((kind) => {
    const xs = by[kind] ?? [];
    const floating = xs
      .filter((x) => !!x.kbId && !x.ledger.length && !x.offHint)
      .map((x) => ({ id8: String(x.kbId).slice(0, 8), title: clean(x.title).slice(0, 40), days: x.days }))
      .sort((a, b) => (b.days ?? -1) - (a.days ?? -1) || a.id8.localeCompare(b.id8));
    return { kind, all: xs.length, floating };
  });
}

export const floatingTotal = (bs: ReadonlyArray<DecisionBundle>): number => bs.reduce((s, b) => s + b.floating.length, 0);

/** 束の題の頭（毎晩同じ＝重ねない） */
export const decisionBundleHead = (kind: BridgeKind) => `${DECISION_BRIDGE_HEAD}${BRIDGE_KIND_JA[kind]}（`;

export function decisionBundleTitle(b: DecisionBundle): string {
  return `${decisionBundleHead(b.kind)}決め ${b.all}本のうち台帳の行の無い ${b.floating.length}本）— 古い物から1本ずつ、作る物は柱の子に行・作る物の無い決まりは札「決まりだけ」・上書き済みは退役`;
}

/** 結びの塊の始まりの行（decisionBundleNext の行と、閉じる時に足す行の頭）。ledger-next-merge の isStart に渡す */
export const DECISION_BLOCK_START_RE = /^\[\d\d\/\d\d \d\d:\d\d 夜の数え・#1881 ②\] 台帳の行の無い決め/;
export const isDecisionBlockStart = (line: string): boolean => DECISION_BLOCK_START_RE.test(line);

/** 束の行に書く物（純関数）: 今ある行（prev）には題・next_step（頭の【線】と持ち主の行は残し、結びの塊だけ今の数に）・updated_at（todo の行だけ）。
 *  新しく作る行（prev が null）は塊だけの next_step と updated_at */
export function decisionBundlePatch(b: DecisionBundle, stamp: string, prev: { stage?: string | null; next_step?: string | null } | null, nowIso: string): { title: string; next_step: string; updated_at?: string } {
  const block = decisionBundleNext(b, stamp);
  if (!prev) return { title: decisionBundleTitle(b), next_step: block, updated_at: nowIso };
  return { title: decisionBundleTitle(b), next_step: mergeAutoBlock(prev.next_step, block, isDecisionBlockStart), ...autoTouch(prev.stage, nowIso) };
}

export function decisionBundleNext(b: DecisionBundle, stamp: string): string {
  const top = b.floating.slice(0, BRIDGE_TOP).map((x) => `${x.id8}（${x.days ?? "?"}日）${x.title}`).join("・");
  const rest = b.floating.length > BRIDGE_TOP ? `・ほか ${b.floating.length - BRIDGE_TOP}本` : "";
  return `[${stamp} 夜の数え・#1881 ②] 台帳の行の無い決め ${b.floating.length}本（古い順）: ${top || "なし"}${rest}`
    + `｜やる事: 1本ずつ ①作る物がある→この柱か近い柱の子に行を作り kb_ids に決めの id ②作る物の無い決まり→設計知見の札「決まりだけ」③上書き済み→ scripts/kb-retire.ts｜一覧: scripts/check-decisions-reflected.ts（夜の数えと同じ）`;
}
