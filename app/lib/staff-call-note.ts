// app/lib/staff-call-note.ts — 電話の後にスタッフが入れる「電話の内容」（何を確かめたか／どの部屋／結果）の形（純関数・DB/LLM なし・画面とサーバーの両方から使う）
//
// 2026-12-10 竹内さんの決定（KB P1「電話の後はスタッフが内容を入れる」）・統括役の頼み（作業員L2代目）:
//   ① LINE 返信の画面の AIX のボタンの並びに、いつも「📞 電話の内容を入れる」→ テキストボックス
//   ② 作業員F の確認の札（check-tag・開いている確認）がある会話では、ボックスを最初から開いて目立たせる
//   保存は DDL なし: お客様のメモ（customer_memos.items）の1行（id が callnote: で始まる・kind=call・スタッフの手の印 locked）
//     入れた人（端末の書き手 staff_devices.writer）・時刻（sourceAt）・何を確かめたか（object）・どの部屋（property）・結果の文（text）
//   F の札に渡す形は StaffCallNote { at, text, object?, propertyName? }（F の LedgerInput.callNotes と同じ）
//   材料（ブレイン・返信の下書き・AIX【物件確認した】）に載せるのは STAFF_CHECK_NOTE_MATERIAL（既定 off・staff-call-note-server.ts）。
//   off の間は、この行はメモの注記（customerMemoNoteFor / customerMemoReplyNoteFor）にも出ない＝今までと同じ材料（画面のメモには出る）
// 戻す: NEXT_PUBLIC_STAFF_CALL_NOTE_UI=off（画面のボタンとボックス）。テスト: app/lib/__tests__/staff-call-note.test.ts

/** メモの行の id の頭（この頭の行だけがこの入力欄の記録） */
export const CALL_NOTE_ID_PREFIX = "callnote:";
export const isCallNoteId = (id: string | null | undefined): boolean => String(id ?? "").startsWith(CALL_NOTE_ID_PREFIX);

/** 欄ごとの長さ（結果の文は電話のメモと同じ 200字に収める） */
export const CALL_NOTE_OBJECT_CHARS = 40;
export const CALL_NOTE_PROPERTY_CHARS = 40;
export const CALL_NOTE_RESULT_CHARS = 160;
export const CALL_NOTE_TEXT_CHARS = 200;
/** 材料に載せる日数・件数 */
export const CALL_NOTE_MATERIAL_DAYS = 14;
export const CALL_NOTE_MATERIAL_MAX = 3;

/** 何を確かめたかの選び（自由記述も可・タップで入る） */
export const CALL_NOTE_OBJECT_CHOICES: readonly string[] = ["募集状況", "入居時期", "初期費用", "審査", "内覧の日程", "設備", "駐車場", "ペット", "その他"];

/** F の札（check-tag の LedgerInput.callNotes）に渡す形 */
export type StaffCallNote = { at: string; text: string; object?: string | null; propertyName?: string | null };

/** 画面から送る入力 */
export type CallNoteInput = { object?: string | null; property?: string | null; result?: string | null };

const clip = (s: string | null | undefined, n: number): string => Array.from(String(s ?? "").replace(/\s+/g, " ").trim()).slice(0, n).join("");

/** 入力を整える（結果の文が空なら null＝保存しない） */
export function normalizeCallNoteInput(i: CallNoteInput): { object: string | null; property: string | null; result: string } | null {
  const result = clip(i.result, CALL_NOTE_RESULT_CHARS);
  if (!result) return null;
  return { object: clip(i.object, CALL_NOTE_OBJECT_CHARS) || null, property: clip(i.property, CALL_NOTE_PROPERTY_CHARS) || null, result };
}

/** メモの1行の本文（「何を／どの部屋／結果」・200字まで） */
export function composeCallNoteText(n: { object: string | null; property: string | null; result: string }): string {
  const head = [n.object ? `${n.object}を確認` : "", n.property ? `（${n.property}）` : ""].join("");
  return clip(head ? `${head}: ${n.result}` : n.result, CALL_NOTE_TEXT_CHARS);
}

/** メモの行の最小の形（customer-memo.ts の MemoItem の部分） */
export type CallNoteMemoLike = {
  id: string; text: string; property?: string | null; sourceAt: string | null; updatedAt: string;
  object?: string | null; by?: string | null; retiredAt?: string | null;
};

/** メモの行 → F の札に渡す形（新しい順・外した行は除く） */
export function callNotesFromMemo(items: ReadonlyArray<CallNoteMemoLike>): StaffCallNote[] {
  return items
    .filter((x) => isCallNoteId(x.id) && !x.retiredAt && x.text)
    .map((x) => ({ at: x.sourceAt ?? x.updatedAt, text: x.text, object: x.object ?? null, propertyName: x.property ?? null }))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

const JST = 9 * 3600_000;
const mdHm = (iso: string): string => {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const d = new Date(t + JST);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${d.getUTCHours()}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
};

export const CALL_NOTE_MATERIAL_HEAD = "【電話でスタッフが確かめた事（スタッフだけが知る確定事実・会話には書かれていない）】";
export const CALL_NOTE_MATERIAL_RULE = "※確かめた結果（空き・日付・金額・可否）は確定事実としてお客様への文に使ってよい。スタッフの見立て・推測は書かない。新しい通の内容と食い違う時は新しい通を先にする";

/**
 * 材料の1段（14日・新しい順に3件）。after を渡すと、その時刻より後に入れた物だけ（返信の下書き＝DeepSeek に渡してよい線より後）。
 * 何も無ければ空文字
 */
export function callNoteMaterialText(notes: ReadonlyArray<StaffCallNote>, o: { nowMs: number; after?: string | null }): string {
  const afterMs = o.after ? Date.parse(o.after) : NaN;
  const live = notes
    .filter((n) => { const t = Date.parse(n.at); return Number.isFinite(t) && o.nowMs - t <= CALL_NOTE_MATERIAL_DAYS * 86_400_000 && t <= o.nowMs + 60_000 && (!Number.isFinite(afterMs) || t > afterMs); })
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, CALL_NOTE_MATERIAL_MAX);
  if (!live.length) return "";
  const lines = live.map((n) => `- 📞 ${mdHm(n.at)} ${n.text}`);
  return [CALL_NOTE_MATERIAL_HEAD, ...lines, CALL_NOTE_MATERIAL_RULE].join("\n");
}

/** AIX【物件確認した】の補足（staff_note）に入れる1行（一番新しい1件・after より後・無ければ空文字） */
export function callNoteStaffNoteText(notes: ReadonlyArray<StaffCallNote>, o: { nowMs: number; after?: string | null }): string {
  const afterMs = o.after ? Date.parse(o.after) : NaN;
  const n = notes
    .filter((x) => { const t = Date.parse(x.at); return Number.isFinite(t) && o.nowMs - t <= CALL_NOTE_MATERIAL_DAYS * 86_400_000 && (!Number.isFinite(afterMs) || t > afterMs); })
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0];
  return n ? `電話で確認した結果: ${n.text}` : "";
}

/** 画面のボタンとボックス（NEXT_PUBLIC_STAFF_CALL_NOTE_UI=off で出さない・既定 on） */
export function staffCallNoteUiEnabled(): boolean {
  return (process.env.NEXT_PUBLIC_STAFF_CALL_NOTE_UI ?? "").trim().toLowerCase() !== "off";
}
