// scripts/lib/exam-text-from.ts — 正解の文が従業員の番の問題（spec の textFrom:"employee"）の採点の扱い（純関数・LLM/DB なし）
//
// 2026-12-02 作業員C（統括役の決め・試験の問題の正解の書き手の照らし writer-check-1202.md）:
//   端末の記録で、正解の通を従業員が書いていた問題のうち、道（返信か AIX か）が竹内さんの決めで裏付けられる物は「道だけ使う」。
//   textFrom:"employee" の問題は ①道の合否には入れる ②下書きの段（generate-reply）は回さない ③文の要点・言ってはいけない事の判定は合否に使わない。
//   writer:"employee"（正解そのものが従業員の番＝合否から丸ごと外す・--include-employee の時だけ回す）は今まで通り（この関数は触らない）。
export type TextFromSpec = { id: string; textFrom?: string; writer?: string };

/** spec から textFrom:"employee" の問題の id（writer:"employee" は丸ごと外れるので入れない） */
export function textFromEmployeeIds(spec: ReadonlyArray<TextFromSpec>): Set<string> {
  return new Set(spec.filter((s) => s.textFrom === "employee" && s.writer !== "employee").map((s) => String(s.id)));
}
/** 下書きの段にしない（道だけ使う問題はブレインの段まで） */
export function stageWithTextFrom(stage: "brain" | "draft", id: string | undefined, ids: ReadonlySet<string>): "brain" | "draft" {
  return id && ids.has(id) ? "brain" : stage;
}
/** 文の判定（依頼の要点・言ってはいけない事）を合否に使わない＝null にする（problemScore は null を「判定なし」と数える） */
export function textJudgeForScore<A, G>(id: string | undefined, ids: ReadonlySet<string>, asks: A | null, ng: G | null): { asks: A | null; ng: G | null } {
  return id && ids.has(id) ? { asks: null, ng: null } : { asks, ng };
}
