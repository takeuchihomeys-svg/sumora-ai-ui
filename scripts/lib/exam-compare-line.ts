// scripts/lib/exam-compare-line.ts — 「比べた問題が少ない」の線（純関数・LLM なし・費用0）
//
// 2026-12-09 作業員L2代目（統括役の決め 14:27 の後・EXAM_COMPARE_LINE_EFF=on・既定 off）:
//   今までは 1問でも両方で解けないと「比べた問題が少ない」＝判断に使えない（12/09 昼の6本は全部 1〜3問の欠けで落ちた）。
//   新しい線: 狙いの問題（--eff・無ければ守りを除いた問題）が全部比べられていて、かつ 比べた ≥ max(3, 8割) なら判断に使う。
//   欠けた問題は名前と理由（網の null・従業員の番・前の基準なし・今の回なし・その他の失敗）を必ず出す。守りが欠けた時は「守り n 問欠け」で悪化0の言い方を弱める。
//   悪化の数えは今まで通り比べた問題だけ（splitWorse は両方の行がある問題だけを見る）。

export function compareLineEffOn(env: Record<string, string | undefined> = process.env): boolean {
  return String(env.EXAM_COMPARE_LINE_EFF ?? "").trim().toLowerCase() === "on";
}

export type MissReason = "網の null" | "従業員の番" | "前の基準なし" | "今の回なし" | "両方なし" | "その他の失敗";

/** 欠けた問題の理由（純関数）。cur/base は行の状態（ok・null・網・err・なし）、employee は spec の writer:employee */
export function missReasonOf(o: { cur: "ok" | "null" | "網" | "err" | "なし"; base: "ok" | "null" | "網" | "err" | "なし"; employee: boolean }): MissReason {
  if (o.employee && o.cur === "なし" && o.base === "なし") return "従業員の番";
  if (o.cur === "網" || o.base === "網") return "網の null";
  if (o.cur === "なし" && o.base === "なし") return "両方なし";
  if (o.base === "なし") return "前の基準なし";
  if (o.cur === "なし") return "今の回なし";
  return "その他の失敗";
}

export type CompareLine = { usable: boolean; need: number; targets: string[]; targetMissing: string[]; guardMissing: string[]; missNote: string; line: string };

/**
 * 判断に使えるか（純関数）。ids＝回した問題（守りを含む）・compared＝両方で解いた問題・eff＝狙い（空なら守りを除いた問題）・reasons＝欠けた問題の理由
 */
export function compareLine(o: { ids: readonly string[]; compared: readonly string[]; eff?: readonly string[]; guards?: readonly string[]; reasons?: Readonly<Record<string, string>> }): CompareLine {
  const guards = new Set(o.guards ?? []);
  const cmp = new Set(o.compared);
  const targets = (o.eff && o.eff.length ? o.eff.filter((x) => o.ids.includes(x)) : o.ids.filter((x) => !guards.has(x)));
  const need = Math.max(3, Math.ceil(o.ids.length * 0.8));
  const missing = o.ids.filter((x) => !cmp.has(x));
  const targetMissing = targets.filter((x) => !cmp.has(x));
  const guardMissing = missing.filter((x) => guards.has(x) && !targets.includes(x));
  const cmpN = o.ids.filter((x) => cmp.has(x)).length;
  const usable = targets.length > 0 && targetMissing.length === 0 && cmpN >= need;
  const missNote = missing.length ? `欠け: ${missing.map((x) => `${x}（${o.reasons?.[x] ?? "理由不明"}）`).join("・")}` : "";
  const line = usable
    ? `比べた ${cmpN}/${o.ids.length}問（狙い ${targets.length}問は全部比べた・線 ${need}問）${guardMissing.length ? `・守り ${guardMissing.length}問欠け（守りの見張りは弱い）` : ""}`
    : `比べた ${cmpN}/${o.ids.length}問（${targetMissing.length ? `狙いの欠け ${targetMissing.join(",")}` : `線 ${need}問に足りない`}）`;
  return { usable, need, targets, targetMissing, guardMissing, missNote, line };
}
