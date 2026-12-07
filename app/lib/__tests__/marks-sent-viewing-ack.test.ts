// 2026-11-29 晩 作業員L（印を足す順・#69 SENT_CONFIRMED_NOTE・#88 VIEWING_CONFIRMED_ACK_WAIT）: 印は記録だけ＝答えは変わらない
//   ① 印の行は materialMarks に書くだけ（プロンプトの文・材料の塊には触らない）
//   ② off の時は印の元が空（sentConfirmedNote は "" ・内覧の締めの塊は if の中だけ）＝off の番は印も付かない
//   ③ 試験の辞書が読む SWITCH_TARGET_MARK に名前がある
// 実行: npx tsx app/lib/__tests__/marks-sent-viewing-ack.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SWITCH_TARGET_MARK } from "../../../scripts/lib/exam-snapshot-need";
import { sentConfirmedNoteEnabled } from "../sent-confirmed";
import { viewingConfirmedAckWaitEnabled } from "../viewing-confirmed-ack";

const src = readFileSync(join(__dirname, "../brain-core.ts"), "utf8").replace(/\r\n/g, "\n");
const lineOf = (needle: string) => { const l = src.split("\n").find((x) => x.includes(needle)); assert.ok(l, `見つからない: ${needle}`); return l!; };

// ① 印の行は代入1つだけ
const s1 = lineOf("materialMarks.sent_confirmed =");
assert.match(s1.trim(), /^if \(sentConfirmedNote\) materialMarks\.sent_confirmed = sentConfirmedNote\.length;$/);
const s2 = lineOf("materialMarks.viewing_confirmed_ack =");
assert.match(s2.trim(), /^materialMarks\.viewing_confirmed_ack = 1;/);
// 内覧の締めの印は、材料の1行を足した直後（同じ if の中）
const vi = src.indexOf("viewingConfirmedAckMaterialLine(lastStaffForVca");
const mi = src.indexOf("materialMarks.viewing_confirmed_ack = 1");
assert.ok(vi > 0 && mi > vi && !src.slice(vi, mi).includes("}\n"), "材料の1行を足した同じ塊の中で付ける");
// 材料の宣言より後（使う前に宣言がある）
assert.ok(src.indexOf("const materialMarks: Record<string, number> = {};") < src.indexOf("materialMarks.sent_confirmed ="), "宣言の後");
assert.ok(src.indexOf("const materialMarks: Record<string, number> = {};") < mi, "宣言の後");
// 送った物件の確認済みの1行は今まで通り台帳の文に入る（印は文を変えない）
assert.ok(/const sentConfirmedNote = sentConfirmedNoteEnabled\(\) \? buildSentConfirmedNote\(brainLedger\.entries, Date\.now\(\)\) : "";/.test(src), "off の時は空");

// ② off が既定
assert.equal(sentConfirmedNoteEnabled({}), false);
assert.equal(sentConfirmedNoteEnabled({ SENT_CONFIRMED_NOTE: "on" }), true);
assert.equal(viewingConfirmedAckWaitEnabled({}), false);

// ③ 辞書
assert.equal(SWITCH_TARGET_MARK.SENT_CONFIRMED_NOTE, "sent_confirmed");
assert.equal(SWITCH_TARGET_MARK.VIEWING_CONFIRMED_ACK_WAIT, "viewing_confirmed_ack");
console.log("marks-sent-viewing-ack ok 4");
