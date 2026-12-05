// app/lib/area-note-fresh.ts — エリアの意味の欄（desired_area_note）が今の desired_area に合っているか（純関数・画面でも読む・import なし）
//
// 2026-12-05 作業員L 2代目（統括役の決め 12/05 昼「古くなる欄はあなたの側で閉じる」）: FORM_AREA_NOTE が書いた時の desired_area の指紋を
//   desired_area_note_fp に残す。後で別の道（受信の言い換え・スタッフの手直し・ブレインの書き込み 等）が desired_area を書き換えたら指紋が合わない。
//   合わない時: ①画面はエリアの意味のチップを出さない ②search-params・property-customers は area_mode を返さない（null／auto＝拡張の今の自動の補正）。
//   area_mode を古いまま返すと、駅の列に区の検索の印が付く等の食い違いで検索が壊れるため（必ず）。指紋の無い行（今までの行）は今まで通り
/** desired_area の指紋（FNV-1a 32bit・16進8桁）。空白の揺れは寄せる */
export function areaNoteFp(desiredArea: string | null | undefined): string {
  const s = String(desiredArea ?? "").normalize("NFKC").replace(/\s+/g, "");
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, "0");
}
type NoteRow = { desired_area?: string | null; desired_area_note?: string | null; desired_area_note_fp?: string | null; area_mode?: string | null };
/** 意味の欄が今の desired_area に合っている（書いた後に変わっていない） */
export function areaNoteFresh(row: NoteRow | null | undefined): boolean {
  return !!row?.desired_area_note && !!row.desired_area_note_fp && row.desired_area_note_fp === areaNoteFp(row.desired_area);
}
/** 書いた後に desired_area が変わった行か（指紋がある＝FORM_AREA_NOTE が書いた行だけ） */
export function areaNoteStale(row: NoteRow | null | undefined): boolean {
  return !!row?.desired_area_note_fp && row.desired_area_note_fp !== areaNoteFp(row.desired_area);
}
/** API に出す area_mode: 古くなった行は null（拡張の自動の補正に任せる）・それ以外は今の値 */
export function areaModeForApi<T extends NoteRow>(row: T): string | null {
  return areaNoteStale(row) ? null : (row.area_mode ?? null);
}
