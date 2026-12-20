// scripts/lib/exam-stage-table.ts — 積む時の関所: --switch に段の表（rollout_overrides）の行がある時は、試験の口（EXAM_STAGE_TABLE_DROP）を付ける（純関数・作業員W3・2026-12-16）
//
// 統括役の決め（12/16 夜・#1393 の見つけ）:
//   試験のブレインは YUMA3〜7 の会話で回り、brain-core の入口が表を読む。表は env より先で、yuma・pct の行は試験の会話で必ず on・all も on・off は off。
//   ＝表に行のあるスイッチを env で off/on しても、前・今とも同じ段で動いていた（on 同士の比べ）。
//   積む時に --switch の名前の表の行を見て、行があれば依頼の env に EXAM_STAGE_TABLE_DROP=名前 を足す（前・今の両方の子に渡る・app/lib/rollout.examStageTableDropped）。
//   わざと付けない時（--keep-stage-table）は「比べにならない」の警告を出す。同じ穴に二度落ちないための関所。
export type StageRow = { switch_name: string; stage: string };
export type StageTablePlan = { names: string[]; drop: string | null; line: string | null; warn: boolean };

/** --switch の書き方（「A,B」「A B」）から名前だけ（括弧の説明・空は外す） */
export function switchNamesOf(sw: string | null | undefined): string[] {
  return [...new Set(String(sw ?? "").split(/[,\s]+/).map((s) => s.trim()).filter((s) => /^[A-Z][A-Z0-9_]*$/.test(s)))];
}

/**
 * 依頼に足す口を決める。
 *   names: --switch の名前・rows: 表の行・env: 依頼の env（EXAM_STAGE_TABLE_DROP を既に書いていればそれに足す）・keep: --keep-stage-table
 */
export function stageTablePlan(names: ReadonlyArray<string>, rows: ReadonlyArray<StageRow>, env: Record<string, string>, keep: boolean): StageTablePlan {
  const hit = names.filter((n) => rows.some((r) => r.switch_name === n));
  if (!hit.length) return { names: [], drop: null, line: null, warn: false };
  const desc = hit.map((n) => `${n}=${rows.find((r) => r.switch_name === n)?.stage ?? "?"}`).join("・");
  if (keep) return { names: hit, drop: null, line: `⚠ 段の表に行がある（${desc}）のに口を付けない（--keep-stage-table）＝試験の会話は前・今とも表の段で動き、env の off/on の比べにならない`, warn: true };
  const have = String(env.EXAM_STAGE_TABLE_DROP ?? "").split(/[,\s]+/).filter(Boolean);
  const drop = [...new Set([...have, ...hit])].join(",");
  return { names: hit, drop, line: `段の表に行がある（${desc}）→ EXAM_STAGE_TABLE_DROP=${drop} を付けた（試験の時だけ表の行を外して env で読む・前と今の両方）`, warn: false };
}
