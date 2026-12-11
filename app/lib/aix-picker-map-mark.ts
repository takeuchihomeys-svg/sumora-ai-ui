// app/lib/aix-picker-map-mark.ts — 子のピッカーの1行（BRAIN_AIX_PICKER_MAP）がブレインの材料に届いた番の印（純関数・import なし＝aix-catalog-map から読んでも輪にならない）
// 2026-12-11 作業員G: 印 material_marks.aix_picker_map＝一覧に足した子のピッカーの行の数（off の時は行が無く印も立たない）
export const AIX_PICKER_MAP_HEAD = "【AIX の子のピッカー ";
export function pickerMapMarkInto(marks: Record<string, number>, catalogText: string): void {
  const n = String(catalogText ?? "").split(AIX_PICKER_MAP_HEAD).length - 1;
  if (n > 0) marks.aix_picker_map = n;
}
