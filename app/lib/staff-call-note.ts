// app/lib/staff-call-note.ts — 電話の後にスタッフが入れる「電話の内容」（何を確かめたか／どの部屋／結果）の形（純関数・DB/LLM なし・画面とサーバーの両方から使う）
//
// 2026-12-10 竹内さんの決定（KB P1「電話の後はスタッフが内容を入れる」）・統括役の頼み（作業員L2代目）:
//   ① （12/10 昼 竹内さんの決定で取り下げ）AIX のボタンの並びにいつも出す形はやめた＝「電話の内容を入れるは電話完了した後に画面に表示・むきだしにしない」
//      入口は AIX【電話する→電話終了後】（AixModal の phone_followup）の1つだけ。何を確かめたか／どの部屋／結果（タップ＋電話でお話しした内容）をそこで入れる
//   ② 確認の札（作業員F の check-tag）が開いている会話では、「電話終了後」を選んだ時に札の中身（何を／どの部屋）が初めから入っている（勝手には開かない）
//   保存の今（12/10 昼から）: 電話終了後の記録は1行＝お客様のメモの kind=call（/api/customer-memo・スタッフの行）。何を／どの部屋は本文の頭（composePhoneRecordText）。
//     確認の札（check-tag の callNotes）は callnote: の行と、スタッフが入れた kind=call の行の両方を読む（staffCallNotesFromMemo）
//   保存は DDL なし: お客様のメモ（customer_memos.items）の1行（id が callnote: で始まる・kind=call・スタッフの手の印 locked）
//     入れた人（端末の書き手 staff_devices.writer）・時刻（sourceAt）・何を確かめたか（object）・どの部屋（property）・結果の文（text）
//   F の札に渡す形は StaffCallNote { at, text, object?, propertyName? }（F の LedgerInput.callNotes と同じ）
//   材料（ブレイン・返信の下書き・AIX【物件確認した】）に載せるのは STAFF_CHECK_NOTE_MATERIAL（既定 off・staff-call-note-server.ts）。
//   off の間は、この行はメモの注記（customerMemoNoteFor / customerMemoReplyNoteFor）にも出ない＝今までと同じ材料（画面のメモには出る）
// テスト: app/lib/__tests__/staff-call-note.test.ts（NEXT_PUBLIC_STAFF_CALL_NOTE_UI は並びのボタンと一緒に外した・電話終了後の欄は NEXT_PUBLIC_STAFF_CAPTURE_UI に従う）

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
  kind?: string | null; origin?: string | null;
};

/** メモの行 → F の札に渡す形（新しい順・外した行は除く） */
export function callNotesFromMemo(items: ReadonlyArray<CallNoteMemoLike>): StaffCallNote[] {
  return items
    .filter((x) => isCallNoteId(x.id) && !x.retiredAt && x.text)
    .map((x) => ({ at: x.sourceAt ?? x.updatedAt, text: x.text, object: x.object ?? null, propertyName: x.property ?? null }))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

/** 確認の札が読む電話の内容: callnote: の行と、スタッフが入れた kind=call の行（AIX【電話終了後】の記録）。新しい順・外した行は除く */
export function staffCallNotesFromMemo(items: ReadonlyArray<CallNoteMemoLike>): StaffCallNote[] {
  return items
    .filter((x) => (isCallNoteId(x.id) || (x.kind === "call" && x.origin === "staff")) && !x.retiredAt && x.text)
    .map((x) => ({ at: x.sourceAt ?? x.updatedAt, text: x.text, object: x.object ?? null, propertyName: x.property ?? null }))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

/** AIX【電話終了後】の記録の1行: 何を確かめたか／どの部屋があれば頭に付ける（「募集状況を確認（〇〇 302）: 【募集中】…」・200字まで）。結果が空なら "" */
export function composePhoneRecordText(i: { object?: string | null; property?: string | null; report: string }): string {
  const report = String(i.report ?? "").trim();
  if (!report) return "";
  const object = clip(i.object, CALL_NOTE_OBJECT_CHARS) || null, property = clip(i.property, CALL_NOTE_PROPERTY_CHARS) || null;
  return object || property ? composeCallNoteText({ object, property, result: report }) : clip(report, CALL_NOTE_TEXT_CHARS);
}

/** 確認の札（conversations.last_brain_meta.check_tag＝checkTagDigest の形）→ 電話終了後の欄の初めの値。開いている札（24時間以内）だけ・それ以外は null */
export function callTagPrefillOf(v: unknown, maxHours = 24): { object: string | null; property: string | null; hint: string } | null {
  const d = v as { s?: unknown; o?: unknown; p?: unknown; h?: unknown } | null | undefined;
  if (!d || d.s !== "open") return null;
  if (typeof d.h === "number" && d.h > maxHours) return null;
  const object = typeof d.o === "string" && d.o.trim() ? clip(d.o, CALL_NOTE_OBJECT_CHARS) : null;
  const property = typeof d.p === "string" && d.p.trim() ? clip(d.p, CALL_NOTE_PROPERTY_CHARS) : null;
  if (!object && !property) return null;
  return { object, property, hint: `${[property, object].filter(Boolean).join("の")}の確認を約束しています（まだ結果を伝えていない）` };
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

