// scripts/lib/domain-close-metrics.ts — 分野ごとの閉じるの物差しのうち、まだ毎晩入っていない物を数える（作業員D・2026-12-02・L から引き取り＝新しい仕組みの候補 #8・#9・#13・竹内さんへの質問・純関数）
//   物差しの名は L の DOMAIN_CLOSE_METRICS_NEW（scripts/lib/domain-close.ts）のまま。ここは値の数え方だけ。
//     本番の健康   health:failures（下がると良い）＝前の24時間の cron の失敗の数＋LLM の呼び出しの失敗の数
//     設計知見     kb:eval_miss（下がると良い）＝毎週の kb-eval（cron）の最新の結果で、上位10に引けなかった問いの数＝n×(1−r10)
//     自動返信の地図 auto_reply_map:auto_scenes（上がると良い）＝同じ晩の automap:goal:at_all（自動にできる場面の数・audit-auto-reply-map が書く）
//     竹内さんへの質問 owner_q:answered_to_kb（上がると良い）＝前の30日に答えた問いのうち、設計知見の行（kb_id）まで届いた割合（%）
export type KbEvalOverall = { n?: number; r10?: number } | null | undefined;
export function kbEvalMissOf(overall: KbEvalOverall): { value: number; n: number } | null {
  if (!overall || typeof overall.n !== "number" || typeof overall.r10 !== "number") return null;
  return { value: Math.round(overall.n * (1 - overall.r10)), n: overall.n };
}
export function answeredToKbOf(rows: ReadonlyArray<{ status: string; answered_at: string | null; kb_id: string | null }>, nowMs: number): { value: number | null; n: number } {
  const since = nowMs - 30 * 86_400_000;
  const ans = rows.filter((r) => r.status === "answered" && r.answered_at && Date.parse(r.answered_at) >= since);
  return { value: ans.length ? Math.round((ans.filter((r) => !!r.kb_id).length / ans.length) * 1000) / 10 : null, n: ans.length };
}
export function healthFailuresOf(cronFailed: number, llmFailed: number): { value: number; detail: { cron: number; llm: number } } {
  return { value: cronFailed + llmFailed, detail: { cron: cronFailed, llm: llmFailed } };
}
/** 2026-12-02 #5 内覧 viewing_sync:match（上がると良い）＝同じ晩の viewing_sync:conversations（そろえる必要がある会話の数・n＝読んだ内覧中の会話）から (n − そろえる) ÷ n ×100 */
export function viewingSyncMatchOf(row: { value: number | null; n: number | null } | null | undefined): { value: number; n: number } | null {
  if (!row || typeof row.value !== "number" || typeof row.n !== "number" || row.n <= 0) return null;
  return { value: Math.round(((row.n - row.value) / row.n) * 1000) / 10, n: row.n };
}
/** 2026-12-02 #4 見積 estimate:property_match（上がると良い）＝物件の地図 --prod の見積書の照らし（property-map.json の prodMixups.estimate_sheet）の 合 ÷（合＋違） */
export function estimatePropertyMatchOf(pm: { day?: string; prodMixups?: Record<string, { match?: number; miss?: number }> } | null | undefined, day: string): { value: number; n: number } | null {
  const e = pm?.prodMixups?.estimate_sheet; if (!pm || pm.day !== day || !e) return null;
  const n = (e.match ?? 0) + (e.miss ?? 0); if (!n) return null;
  return { value: Math.round(((e.match ?? 0) / n) * 1000) / 10, n };
}
/** 2027-01-02 作業員W2（#2255 の次）: 材料の足りない日の1行（estimate:_thin）の材料の数（純）。今日の物件の地図に本番の照らし（prodMixups）があり、
 *  見積書の照らしが0番（押下が無い）の日だけ 0。地図が無い・古い・本番の照らしが無い・照らしがある（estimate:property_match を書く）日は null＝書かない */
export function estimateThinInputOf(pm: { day?: string; prodMixups?: Record<string, { match?: number; miss?: number }> } | null | undefined, day: string): number | null {
  if (!pm || pm.day !== day || !pm.prodMixups) return null;
  const e = pm.prodMixups.estimate_sheet;
  return (e ? (e.match ?? 0) + (e.miss ?? 0) : 0) === 0 ? 0 : null;
}
/** 2026-12-02 #6 物件出し pickup:chosen_rate（上がると良い・竹内さんの答え 12/02「内覧が決まった段から」）＝送った物件の葉のうち、内覧が決まった段まで進んだ割合（募集終了は除く）。物件の地図の段の数（byStage）から */
export function pickupChosenRateOf(byStage: Record<string, number> | null | undefined): { value: number; n: number } | null {
  if (!byStage) return null;
  const n = Object.entries(byStage).filter(([k]) => k !== "ended").reduce((a, [, v]) => a + v, 0); if (!n) return null;
  return { value: Math.round(((byStage.viewing_set ?? 0) / n) * 1000) / 10, n };
}
