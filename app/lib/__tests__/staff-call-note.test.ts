// 2026-12-10 作業員L2代目: 電話の内容（staff-call-note.ts）の試験
// 実行: npx tsx app/lib/__tests__/staff-call-note.test.ts
import {
  normalizeCallNoteInput, composeCallNoteText, callNotesFromMemo, callNoteMaterialText, callNoteStaffNoteText, isCallNoteId,
  CALL_NOTE_MATERIAL_HEAD, CALL_NOTE_TEXT_CHARS,
} from "../staff-call-note";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean) => { if (cond) pass++; else { fail++; console.error("✕", name); } };

// 入力を整える
ok("結果が空なら保存しない", normalizeCallNoteInput({ object: "募集状況", property: "A", result: "  " }) === null);
const n1 = normalizeCallNoteInput({ object: " 募集状況 ", property: "メゾン北 302号室", result: "募集中・2月1日から入居可\n申込は先着順" });
ok("空白を詰める", n1?.result === "募集中・2月1日から入居可 申込は先着順" && n1?.object === "募集状況");
ok("何を・部屋が空なら null", normalizeCallNoteInput({ result: "空いていた" })?.object === null && normalizeCallNoteInput({ result: "空いていた" })?.property === null);

// 本文
ok("本文の形", composeCallNoteText(n1!) === "募集状況を確認（メゾン北 302号室）: 募集中・2月1日から入居可 申込は先着順");
ok("何も無ければ結果だけ", composeCallNoteText({ object: null, property: null, result: "空いていた" }) === "空いていた");
ok("200字まで", Array.from(composeCallNoteText({ object: "あ".repeat(40), property: "い".repeat(40), result: "う".repeat(160) })).length === CALL_NOTE_TEXT_CHARS);

// メモの行 → F の札の形
const items = [
  { id: "s-abc", text: "普通のメモ", sourceAt: "2026-12-09T01:00:00Z", updatedAt: "2026-12-09T01:00:00Z" },
  { id: "callnote:1", text: "古い", property: "B 101", object: "入居時期", sourceAt: "2026-12-08T01:00:00Z", updatedAt: "2026-12-08T01:00:00Z" },
  { id: "callnote:2", text: "新しい", property: null, object: null, sourceAt: "2026-12-10T01:00:00Z", updatedAt: "2026-12-10T01:00:00Z" },
  { id: "callnote:3", text: "外した", sourceAt: "2026-12-10T02:00:00Z", updatedAt: "2026-12-10T02:00:00Z", retiredAt: "2026-12-10T03:00:00Z" },
];
const notes = callNotesFromMemo(items);
ok("callnote: だけ・外した行は除く", notes.length === 2);
ok("新しい順", notes[0].text === "新しい" && notes[1].text === "古い");
ok("形 { at, text, object, propertyName }", notes[1].at === "2026-12-08T01:00:00Z" && notes[1].object === "入居時期" && notes[1].propertyName === "B 101");
ok("id の頭", isCallNoteId("callnote:x") && !isCallNoteId("call:x") && !isCallNoteId(null));

// 材料の段
const now = Date.parse("2026-12-10T05:00:00Z");
const m = callNoteMaterialText(notes, { nowMs: now });
ok("見出しと2行", m.startsWith(CALL_NOTE_MATERIAL_HEAD) && m.includes("12/10 10:00 新しい") && m.includes("12/8 10:00 古い"));
ok("after より前は出さない", !callNoteMaterialText(notes, { nowMs: now, after: "2026-12-09T00:00:00Z" }).includes("古い"));
ok("14日より古いと出さない", callNoteMaterialText(notes, { nowMs: Date.parse("2026-12-30T00:00:00Z") }) === "");
ok("何も無ければ空", callNoteMaterialText([], { nowMs: now }) === "");
ok("3件まで", callNoteMaterialText([1, 2, 3, 4, 5].map((i) => ({ at: `2026-12-0${i}T01:00:00Z`, text: `n${i}` })), { nowMs: now }).split("\n").filter((l) => l.startsWith("- ")).length === 3);

// AIX【物件確認した】の補足
ok("補足は一番新しい1件", callNoteStaffNoteText(notes, { nowMs: now }) === "電話で確認した結果: 新しい");
ok("補足も after より後だけ", callNoteStaffNoteText(notes, { nowMs: now, after: "2026-12-10T02:00:00Z" }) === "");

console.log(`staff-call-note: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
