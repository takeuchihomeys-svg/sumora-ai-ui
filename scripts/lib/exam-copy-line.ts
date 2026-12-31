// scripts/lib/exam-copy-line.ts — 試験の回ごとの「写した通」の1行（書く口 scripts/brain-exam.ts・読む口 scripts/lib/exam-null-watch.ts の正本・LLM なし・DB なし）
//
// 2026-12-29 作業員W2（台帳 #2036 ②・統括役 12/28「② 回の記録に、問題ごとに写した通の数と、ブレインに渡った id を出す」）:
//   rs1893 の null 6問は、回の記録に問題ごとの写した通が無く（終わりの合計「通 +584／-584」だけ）、写す側か読む側かを記録から決められなかった。
//   訳は edge_logs で見つけた（読む側: app の線の1秒の控えが試験の時計で古いまま＝前の問題の線・0767edbe6 で直した）。次に別の訳で null が出ても
//   記録だけで分けられるよう、回ごとに1行: 写した通（前半・後半・前半の使い回し）・ブレインに渡した会話の頭8字・書いた線。
//   ブレインが null の回だけ、app が見ている線（test-replay-floor.currentReplayFloor）も並べ、同じ会話で書いた線と違えば「（ずれ）」。
//   文・名前は載せない（数と id の頭と時刻だけ）。
export type ExamCopyLine = {
  id: string;
  rep: number;
  /** ブレインを呼んだ時に会話にある自分の写しの通（S().own の数） */
  copied: number;
  /** 前半（全体の分析に見せる通）と後半（今回の発言）の数・前半を前の回から使い回したか */
  head: number;
  tail: number;
  reusedHead: boolean;
  /** ブレインに渡した会話の id（頭8字だけ載せる） */
  conv: string;
  /** 書いた線（writeFloor） */
  floor: string | null;
  /** ブレインが null の回だけ: app が見ている線（無ければ null）と、その線の会話 */
  app?: { floor: string | null; conv: string | null } | null;
};

const head8 = (s: string | null | undefined) => String(s ?? "").slice(0, 8);

/** app の線が同じ会話で書いた線と違うか（純関数）。app が別の会話の線を見ている時は違いと数えない（その会話の読みには当たらない） */
export function floorDrift(c: Pick<ExamCopyLine, "conv" | "floor" | "app">): boolean {
  if (!c.app || !c.app.floor || !c.floor) return false;
  if (c.app.conv && head8(c.app.conv) !== head8(c.conv)) return false;
  return Date.parse(c.app.floor) !== Date.parse(c.floor);
}

/** 1行（純関数）。例: 「  写した通: q074#1 22通（前半 20・後半 2）・ブレインに渡した会話 d040f80a・線 2026-12-21T14:37:59.000Z」 */
export function examCopyLine(c: ExamCopyLine): string {
  const app = c.app === undefined || c.app === null ? ""
    : `・app の線 ${c.app.floor ?? "なし"}${c.app.conv && head8(c.app.conv) !== head8(c.conv) ? `（別の会話 ${head8(c.app.conv)}）` : ""}${floorDrift(c) ? "（ずれ）" : ""}`;
  return `  写した通: ${c.id}#${c.rep} ${c.copied}通（前半 ${c.head}${c.reusedHead ? "・使い回し" : ""}・後半 ${c.tail}）・ブレインに渡した会話 ${head8(c.conv)}・線 ${c.floor ?? "なし"}${app}`;
}

export type ParsedCopyLine = { id: string; rep: number; copied: number; conv: string; drift: boolean; appShown: boolean };
/** 読む（純関数）。レーンの頭「[YUMA2] 」が付いていても読む。合わない行は null */
export function parseExamCopyLine(line: string): ParsedCopyLine | null {
  // 問題の id は q326 の形と全部の記録の解き直しの fr-261227-009 の形（12/10 から実物の口にあるのはこの2つだけ）
  const m = line.match(/^\s*(?:\[[^\]]{1,20}\] )?\s*写した通: (q\d+|fr-\d+-\d+)#(\d+) (\d+)通（.*?）・ブレインに渡した会話 ([0-9a-f]{8})/);
  if (!m) return null;
  return { id: m[1], rep: Number(m[2]), copied: Number(m[3]), conv: m[4], drift: line.includes("（ずれ）"), appShown: line.includes("・app の線 ") };
}
