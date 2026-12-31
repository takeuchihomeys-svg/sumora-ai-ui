// scripts/lib/ledger-next-merge.ts — 台帳の next_step を自動で書く所（結び）が、頭の【線】と人の行を消さずに自分の塊だけ今の数に替える（純関数・LLM なし・台帳 #1874）
//
// 2026-12-31 作業員W2（台帳 #1874 の最初の手・統括役 12/31 14時台「(a) で OK です。…2つの結びに同じ純関数を当ててください」）:
//   見つけた訳: 弱い所の表の結び（scripts/lib/weakness-bridge-run.ts・朝）と決めの結び（scripts/lib/decision-bridge-run.ts・夜）が、
//   束の行の next_step を毎回丸ごと置き換えていた。持ち主が書いた頭の【線】（close-line が読む）・書面・途中の行が次の回に消えるので、
//   束の行は線を持てなかった（12/31 の数え: 束の行 8本〈弱い所 #1874〜#1878・決め #1911〜#1913〉は全部 人の行 0・線 0＝まだ消えた物は無い）。
//   さらに updated_at を毎回進めていたので、作り中の束の行が投げ出しの見張り（updated_at で見る）から止まりを隠していた。
//   決まり:
//     ① mergeAutoBlock(prev, block, isStart): 結びの塊の始まりの行（isStart が真の最初の行・【線】の行は始まりに数えない）より上の行
//        （頭の【線】・人の行）はそのまま残し、始まりから下だけ新しい塊に替える。替える所に【線】の行があれば、消さずに新しい塊の上へ移す。
//        始まりの行が prev に無い時（人が消した・前の形）は、prev を1字も消さず、下に新しい塊を足す。2回当てても同じ字（冪等）。
//        新しい塊の頭の行が isStart に当たらない時は投げる（当たらないと、毎回「始まりが無い」で下に足して増え続ける）。
//        塊の中に【線】の行がある時も投げる（上へ移す線と見分けられず、回すたびに増える）。
//     ② autoTouch(stage, nowIso): updated_at を進めるのは段が todo の行だけ。作り中・試験中・止まり・答え待ちの行は進めない
//        （結びの書き換えは進みではない＝投げ出しの見張りから止まりを隠さない）。段の読めない行も進めない。
//   限り: 読んでから書くまでの間（1秒ほど）に人が書いた行は消える（楽観の鍵は持たない）。始まりより下に人が足した【線】でない行は、
//     塊と一緒に替わる（作業員の道具は頭の【線】の下＝始まりより上に足す）。
//   使う所: scripts/lib/weakness-bridge.ts の weakBundlePatch・scripts/lib/decision-bridge.ts の decisionBundlePatch（と閉じる時）。
//   試験: scripts/lib/__tests__/ledger-next-merge.test.ts

/** 頭の線の印（scripts/lib/close-line.ts の LINE_MARK と同じ字・試験で突き合わせる。close-line の import を持ち込まないため字で持つ） */
export const MERGE_LINE_MARK = "【線】";

/** 結びの塊の始まりの行の見分け（書き手ごとに渡す） */
export type BlockStart = (line: string) => boolean;

const isLineMark = (line: string) => line.trimStart().startsWith(MERGE_LINE_MARK);

/** 結びの塊だけを今の物に替えた next_step（純関数・冪等） */
export function mergeAutoBlock(prev: string | null | undefined, block: string, isStart: BlockStart): string {
  const bl = block.split("\n");
  const head = bl[0] ?? "";
  if (isLineMark(head) || !isStart(head)) throw new Error(`結びの塊の頭の行が始まりの印に当たらない（${head.slice(0, 40)}）`);
  // 塊に【線】の行を持たせない（線は持ち主の物・塊の中の線を「替える所の線」として上へ移すと、回すたびに増える）
  if (bl.some(isLineMark)) throw new Error("結びの塊に【線】の行がある（線は持ち主が書く・塊には入れない）");
  const p = String(prev ?? "");
  if (!p) return block;
  const lines = p.split("\n");
  const i = lines.findIndex((l) => !isLineMark(l) && isStart(l));
  if (i < 0) return p.endsWith("\n") ? `${p}${block}` : `${p}\n${block}`;
  const keep = [...lines.slice(0, i), ...lines.slice(i).filter(isLineMark)];
  return keep.length ? `${keep.join("\n")}\n${block}` : block;
}

/** 自動の書き手が updated_at を進めてよい段（todo だけ） */
export const AUTO_TOUCH_STAGES: ReadonlySet<string> = new Set(["todo"]);

/** 自動の書き手の updated_at（todo の行だけ進める・ほかの段と段の読めない行は進めない） */
export function autoTouch(stage: string | null | undefined, nowIso: string): { updated_at?: string } {
  return AUTO_TOUCH_STAGES.has(String(stage ?? "")) ? { updated_at: nowIso } : {};
}
