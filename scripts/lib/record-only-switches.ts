// scripts/lib/record-only-switches.ts — 記録だけ・既定 off・段の表に行なしのスイッチの名簿の読み（依存なし・純関数）
// 2026-12-27 統括役（台帳 #1880）: scripts/lib/improve-flow-bottlenecks.ts から移した（中身は同じ）。流れの点検（check-improve-flow）と
//   改善の輪のつなぎ目の表（audit-loop-joints）が同じ決まりで読む＝正本1つ。試験は scripts/lib/__tests__/improve-flow-bottlenecks.test.ts（同じ名前で re-export）

/** 名簿（app/lib/switch-stage.ts の STAGED_SWITCHES の1行ずつ）から「記録だけ・既定 off・段の表に行なし」の名前とコメントの日付を拾う。
 *  「off は記録だけ」（off の時だけ記録する物＝記録だけの物ではない）と「記録だけでなく」は外す。表に行がある物（off の行も）は、わざと決めた物として外す */
export function recordOnlyOffFromSource(src: string, tableNames: ReadonlySet<string>): Array<{ name: string; since: string | null }> {
  const out: Array<{ name: string; since: string | null }> = [];
  // Windows の作業ツリーは CRLF（行の末の \r を残すと (.*)$ が当たらず全部0本に見える・12/23 本番の1回目で実際に0本だった）
  for (const line of src.split(/\r?\n/)) {
    const m = line.match(/\{\s*name:\s*"([A-Z0-9_]+)",\s*defaultStage:\s*\{\s*kind:\s*"off"\s*\}\s*\},?\s*\/\/(.*)$/);
    if (!m) continue;
    const [, name, comment] = m;
    if (!comment.includes("記録だけ") || /off\s*(?:は|の時は|＝|=)\s*記録だけ|記録だけ(?:でなく|ではなく|では無く)/.test(comment)) continue;
    if (tableNames.has(name)) continue;
    out.push({ name, since: comment.match(/20\d{2}-\d{2}-\d{2}/)?.[0] ?? null });
  }
  return out;
}
