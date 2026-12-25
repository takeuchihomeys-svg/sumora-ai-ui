// scripts/lib/fit-why.ts — 当てはめの輪（#1721）の (e)「なぜ（基準）が同じか」の正解と当て方（純関数・DB なし・LLM なし）
//
// 2026-12-25 作業員W1（台帳 #1667 ③・統括役 12/25「(b)=竹内さんの送信の読み解き・(e)=第2の竹内の考えの id（W1）」・12/25 4時 E8「takeuchi_thoughts に kind=strategy…」）:
//   (e) を2つに分ける（どちらも決定論・正解の付かない問題は「測れない」＝0 と言わない）:
//     (e1) 考え方＝作戦の表の5つ（advance 進める・wait 待つ・check 確かめる・cheap 安さで気にならせる・show 見てもらう）。正解は問題の作戦の欄 strategy.mode
//          （全部の記録の竹内さんの番から matchStrategyLeaf で決めた葉の考え方・W2 #1708）。葉に入らない番（穴・範囲の外）は測れない。
//          表（takeuchi_thoughts）に kind=strategy を足すのは DDL（kind の CHECK と id の形）＝竹内さんの OK の後。それまでは欄から直に読む
//     (e2) 考え＝第2の竹内の考えの id（ax:・pr:・or:・em:・st:）。正解は takeuchi_thought_problems の行（problem_id＝問題の id）＝その問題の正解を決めた
//          竹内さんの決めを根拠に持つ考え（scripts/lib/thought-problem-seeds.ts planExamThoughtRows）。行の無い問題は測れない
//   予測の形: { mode: 5つのどれか, thoughts: 考えの id を3つまで }。id の一覧は takeuchi_thoughts の退役していない行（名前だけ渡せばよい）
//   当たり: (e1) 同じ考え方／(e2) 予測の id のどれかが正解の行（side yes・no）に入る。guard の行（考えを当てすぎない見張りの問題）は正解に数えない。
//     must_not（その手をしない）は (e2) の当たりに使わない＝なぜの当て方は考えの id だけ（手の当て方は (a)(d) の役目）
//   #1727 の原因の軸 → 予想の外れた層（takeuchi_predictions.miss_layer の CHECK の値）と外れた考え（決まる時だけ・無ければ null＝不明・推測で埋めない）も同じ所に置く
import { ST2_THOUGHT_ID_RE } from "../../app/lib/second-takeuchi-records";
import { aixKeyOf, type MissCause } from "../../app/lib/aix-miss-layer";
import type { StrategyMode } from "../../app/lib/strategy-table";

/** 考え方（作戦の表の5つ・app/lib/strategy-table.ts の StrategyMode と同じ並び） */
export const FIT_WHY_MODES: readonly StrategyMode[] = ["advance", "wait", "check", "cheap", "show"];
const isMode = (x: unknown): x is StrategyMode => typeof x === "string" && (FIT_WHY_MODES as readonly string[]).includes(x);
/** 予測で読む考えの id の数の上限 */
export const FIT_WHY_MAX_THOUGHTS = 3;

export type FitWhyGold = { mode: StrategyMode | null; thoughts: string[] };
export type FitWhyVerdict = "hit" | "miss" | "no_gold" | "no_pred";
export type FitWhyPred = { mode?: string | null; thoughts?: ReadonlyArray<string> | null };

/** 問題1つの (e) の正解: 作戦の欄の考え方と、考え⇔問題の行の考えの id（その問題の行だけを渡す・guard は入れない） */
export function fitWhyGoldOf(spec: { strategy?: { mode?: string | null } | null } | null | undefined, rows: ReadonlyArray<{ thought_id: string; side?: string | null }>): FitWhyGold {
  const m = spec?.strategy?.mode;
  const thoughts = [...new Set(rows.filter((r) => r.side !== "guard" && ST2_THOUGHT_ID_RE.test(String(r.thought_id ?? ""))).map((r) => r.thought_id))].sort();
  return { mode: isMode(m) ? m : null, thoughts };
}

/** 予測と正解の当て方（考え方・考えの id の2つ） */
export function fitWhyMatch(pred: FitWhyPred | null | undefined, gold: FitWhyGold): { mode: FitWhyVerdict; thought: FitWhyVerdict } {
  const mode: FitWhyVerdict = !gold.mode ? "no_gold" : !isMode(pred?.mode) ? "no_pred" : pred!.mode === gold.mode ? "hit" : "miss";
  const ids = [...new Set((pred?.thoughts ?? []).map((x) => String(x ?? "").trim()).filter((x) => ST2_THOUGHT_ID_RE.test(x)))].slice(0, FIT_WHY_MAX_THOUGHTS);
  const thought: FitWhyVerdict = !gold.thoughts.length ? "no_gold" : !ids.length ? "no_pred" : ids.some((x) => gold.thoughts.includes(x)) ? "hit" : "miss";
  return { mode, thought };
}

export type FitWhyTally = { hit: number; miss: number; noGold: number; noPred: number };
/** 数え（分母＝正解のある問題。予測の無い回も分母に入れて外れの側に数える＝出さなかった回を当たりにしない） */
export function fitWhyCount(rs: ReadonlyArray<{ mode: FitWhyVerdict; thought: FitWhyVerdict }>): { mode: FitWhyTally; thought: FitWhyTally } {
  const z = (): FitWhyTally => ({ hit: 0, miss: 0, noGold: 0, noPred: 0 });
  const c = { mode: z(), thought: z() };
  for (const r of rs) for (const k of ["mode", "thought"] as const) {
    const v = r[k];
    if (v === "hit") c[k].hit++; else if (v === "miss") c[k].miss++; else if (v === "no_gold") c[k].noGold++; else c[k].noPred++;
  }
  return c;
}
const pct = (a: number, n: number) => (n ? `${Math.round((a / n) * 1000) / 10}%` : "—");
/** 1行（試験のまとめ・朝の頁）: 分母＝正解のある回（当たり＋外れ＋予測なし） */
export function fitWhyLine(c: { mode: FitWhyTally; thought: FitWhyTally }): string {
  const one = (t: FitWhyTally) => { const n = t.hit + t.miss + t.noPred; return `${pct(t.hit, n)}（${t.hit}/${n}${t.noPred ? `・予測なし ${t.noPred}` : ""}・測れない ${t.noGold}）`; };
  return `(e) なぜ: 考え方 ${one(c.mode)}｜考え ${one(c.thought)}`;
}

/**
 * 順番の外れの対（ブレインが押した AIX → 実際に押した AIX）→ 外れた順番の考え（thoughtMissOf の H5 が読む）。
 * 対の2つの AIX は、作戦の表（app/lib/strategy-table.ts の STRATEGY_THOUGHT_LINKS）でその考えを結んだ葉の手に両方ある（試験が見る）
 */
export const THOUGHT_ORDER_PAIRS: readonly { brain: string; actual: string; thought: string }[] = [
  { brain: "estimate_sheet", actual: "property_check_result", thought: "or:check_before_estimate" },
  { brain: "viewing_invite", actual: "meeting_place", thought: "or:place_after_date_fixed" },
];

/** takeuchi_predictions.miss_layer の CHECK の値（作戦の層 strategy は DDL の後） */
export type ThoughtMissLayer = "axis" | "principle" | "order" | "emphasis" | "style" | "material";
/**
 * #1727 の原因の軸 → 予想の外れた層と外れた考え（純関数）。決まらない物は null（不明として数える・推測で埋めない）:
 *   H5 順番 → order（見積書→実際は物件確認した＝or:check_before_estimate・内覧の案内→実際は待ち合わせ＝or:place_after_date_fixed・ほかは考え null）
 *   H3 今の位置 → axis（ax:stage）／H6 決め打ちの上書き → principle（pr:no_fixed_rule）／H1 AIX の意味・H2 材料 → material
 *   H4 行き先 → null（作戦の層＝kind strategy・miss_layer strategy の DDL の後に入れる）／H7 印の揺れ・H8 時間切れ・不明 → null（考えの外れではない）
 */
export function thoughtMissOf(cause: MissCause | null | undefined, brainAix?: string | null, actualAix?: string | null): { layer: ThoughtMissLayer | null; thought: string | null } {
  const b = aixKeyOf(brainAix ?? null), a = aixKeyOf(actualAix ?? null);
  switch (cause) {
    case "H5": {
      const pair = THOUGHT_ORDER_PAIRS.find((p) => p.brain === b && p.actual === a);
      return { layer: "order", thought: pair ? pair.thought : null };
    }
    case "H3": return { layer: "axis", thought: "ax:stage" };
    case "H6": return { layer: "principle", thought: "pr:no_fixed_rule" };
    case "H1": case "H2": return { layer: "material", thought: null };
    default: return { layer: null, thought: null };
  }
}
