// scripts/lib/loop-table-extra.ts — 輪の表の段に、今ある台本を当てる上書き（作業員D・2026-12-02・統括役の決め＝新しい仕組みの候補 未定41 の D の持ち場・純関数）
//   L の LOOP_TABLE の行はそのまま（差分を出さない）。ここに書いた段だけを置き換える。表に無い分野の行は足さない（分野は土台の表が決める）。
//   どの段も「今ある台本」だけを当てる（新しく作った台本は台本の側で晩の仕事に入れる）。
import type { LoopStage } from "./loop-table";

export const LOOP_EXTRA: Readonly<Record<string, Partial<Record<LoopStage, readonly string[]>>>> = {
  // #10 ④つなぎ＝答え→設計知見の下書き（owner-question-intake --kb-drafts・晩の仕事にある）
  // #39 ③土台＝owner-questions（答えを入れる手の道具・LLM・DB に書く）は晩に回さない→貯め口 owner-question-intake に当て替え
  // #11 ⑤閉じる＝開いた問いの数と答えまでの日数（audit-owner-questions-metrics・晩の仕事）
  竹内さんへの質問: { foundation: ["owner-question-intake"], link: ["owner-question-intake"], close: ["audit-owner-questions-metrics", "audit-domain-close"] },
  // #12 ③土台＝自動返信の地図の表（audit-auto-reply-map・晩の仕事にある。②細分化の案と同じ台本＝地図の表が土台）
  自動返信の地図: { foundation: ["audit-auto-reply-map"], close: ["audit-domain-close"] },
  // 12/02 ⑤閉じる＝分野ごとの閉じる（domain-close）。物差しの値は audit-domain-close-metrics が毎晩書く（health:failures・kb:eval_miss・auto_reply_map:auto_scenes・owner_q:answered_to_kb）
  本番の健康: { close: ["audit-domain-close"] },
  // 12/02 #4 見積＝estimate:property_match（物件の地図 --prod）・#5 内覧＝viewing_sync:match（audit-domain-close-metrics が書く）。#6 物件出しは本番の口ができてから
  見積: { close: ["audit-domain-close"] },
  内覧: { close: ["audit-domain-close"] },
  設計知見: { close: ["audit-domain-close"] },
  // #16 ③土台＝AIX の一手の表（audit-aix-first-move・AIX 分野の土台と同じ台本）／#17 ④つなぎ＝段ごとの食い違い（audit-aix-linkage・A が晩の仕事に入れる #14）
  AIXの連携の地図: { foundation: ["audit-aix-first-move"], link: ["audit-aix-linkage"] },
};
/** 表に上書きを当てる（純関数）。表に無い分野は足さない */
export function withLoopExtra<T extends Readonly<Record<string, Readonly<Record<LoopStage, readonly string[]>>>>>(table: T, extra: Readonly<Record<string, Partial<Record<LoopStage, readonly string[]>>>> = LOOP_EXTRA): Record<string, Record<LoopStage, readonly string[]>> {
  const out: Record<string, Record<LoopStage, readonly string[]>> = {};
  for (const [d, row] of Object.entries(table)) out[d] = { ...row, ...(extra[d] ?? {}) } as Record<LoopStage, readonly string[]>;
  return out;
}
