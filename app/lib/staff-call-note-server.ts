// app/lib/staff-call-note-server.ts（サーバー専用）— 電話の内容（staff-call-note.ts）を材料に載せるスイッチと、伏せた材料の文
//   STAFF_CHECK_NOTE_MATERIAL（既定 off・段階の表 switch-stage.ts）: on の時だけ
//     ブレインの注記（customerMemoNoteFor）・返信の下書きの注記（customerMemoReplyNoteFor）・AIX【物件確認した】の補足（staff_note が空の時）に載せる
//   個人情報: 材料の文は必ず maskPII で伏せてから渡す（返信の下書きは DeepSeek。スタッフの自由記述に電話番号・名前が入る事がある）
import { stagedOn } from "@/app/lib/switch-stage";
import { maskPII } from "@/app/lib/pii-mask";
import { callNoteMaterialText, callNoteStaffNoteText, type StaffCallNote } from "@/app/lib/staff-call-note";

export function staffCheckNoteMaterialOn(): boolean {
  return stagedOn("STAFF_CHECK_NOTE_MATERIAL");
}

const maskNote = (n: StaffCallNote, names: ReadonlyArray<string | null | undefined>): StaffCallNote => ({
  ...n,
  text: maskPII(n.text, [...names], { keepDates: true }),
  object: n.object ? maskPII(n.object, [...names], { keepDates: true }) : n.object,
  propertyName: n.propertyName ?? null,
});

/** 伏せた材料の1段（スイッチが off・何も無い時は空文字） */
export function maskedCallNoteMaterial(notes: ReadonlyArray<StaffCallNote>, o: { nowMs: number; after?: string | null; names?: ReadonlyArray<string | null | undefined> }): string {
  if (!notes.length || !staffCheckNoteMaterialOn()) return "";
  return callNoteMaterialText(notes.map((n) => maskNote(n, o.names ?? [])), { nowMs: o.nowMs, after: o.after });
}

/** AIX【物件確認した】の補足に入れる伏せた1行（スイッチが off・何も無い時は空文字） */
export function maskedCallNoteStaffNote(notes: ReadonlyArray<StaffCallNote>, o: { nowMs: number; after?: string | null; names?: ReadonlyArray<string | null | undefined> }): string {
  if (!notes.length || !staffCheckNoteMaterialOn()) return "";
  return callNoteStaffNoteText(notes.map((n) => maskNote(n, o.names ?? [])), { nowMs: o.nowMs, after: o.after });
}
