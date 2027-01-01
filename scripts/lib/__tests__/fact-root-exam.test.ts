// scripts/lib/__tests__/fact-root-exam.test.ts — 試験の答案 → 事実の違いの根の材料（台帳 #2221 ②・純関数）。文は全部作った文
import assert from "node:assert/strict";
import { examFactRootsInputOf, examRecordsOf, examShiftDaysOf, examStaffTextsOf, shiftDateCol, type ExamProblemFr } from "../fact-root-exam";
import { matchDraft } from "../exam-writer-match";

let n = 0;
const ok = (name: string, c: boolean, v?: unknown) => { n++; if (!c) { console.error(`NG ${name}`, v ?? ""); process.exitCode = 1; } };

const p: ExamProblemFr = {
  id: "qx", at: "2026-12-01T03:00:00.000Z",
  staffText: "12月9日の14時でご予約お取りしました！！\n―\n【AIX】お部屋の資料です",
  context: [{ s: "customer", t: "12月9日の14時で内覧お願いします", ago: 30 }, { s: "staff", t: "かしこまりました", ago: 20 }, { s: "customer", t: "よろしくお願いします", ago: 0 }],
  ledger: { sent_properties: [{ ago: 100, row: { property_name: "テスト荘", room_no: "201", rent: 70000 } }], viewing_history: [{ ago: 10, row: { scheduled_date: "2026-12-09", scheduled_time: "14:00:00", property_name: "テスト荘" } }] },
};

// ── 日のずらし ──
ok("答案に日数があればそのまま", JSON.stringify(examShiftDaysOf(p, { at: "2027-01-01T00:00:00.000Z", shiftDays: 28 })) === JSON.stringify({ days: 28, exact: true }));
ok("無い古い答案は時計の固定と同じ式（7日の倍数）で見積もる", (() => { const s = examShiftDaysOf(p, { at: "2026-12-30T03:00:00.000Z" }); return s.days === 28 && !s.exact; })());
ok("日付をずらさない問題は 0", examShiftDaysOf({ ...p, noDateShift: true }, { at: "2026-12-30T03:00:00.000Z" }).days === 0);
ok("答案の時刻が読めない時は 0", examShiftDaysOf(p, { at: null }).days === 0);

// ── 実送信と記録をずらす ──
{
  const s = examStaffTextsOf(p, 7);
  ok("実送信を区切りで分け【AIX】の頭を外す", s.texts.length === 2 && s.aix && !s.texts[1].startsWith("【AIX】"), s);
  ok("実送信の日付をずらす", s.texts[0].includes("12月16日") && !s.texts[0].includes("12月9日"), s.texts[0]);
  ok("0日はそのまま", examStaffTextsOf(p, 0).texts[0].includes("12月9日"));
  ok("記録の日付の列をずらす", shiftDateCol("2026-12-09", 7) === "2026-12-16" && shiftDateCol("2026-12-09", 0) === "2026-12-09" && shiftDateCol(null, 7) === null);
  const r = examRecordsOf(p, 7);
  ok("写した記録を本番と同じ形に（内覧の日付はずらす・名前は空）", r.sent.length === 1 && r.viewings[0].scheduled_date === "2026-12-16" && r.names.length === 0, r);
}

// ── 根までつなぐ ──
{
  const days = 7;
  const staff = examStaffTextsOf(p, days);
  const roots = examFactRootsInputOf(p, { id: "qx", brain: { reply_direction: "ご予約の確定をお伝えする" } }, days, staff);
  ok("会話の窓をずらす（窓より前は見ていない）", roots.convWindow.includes("12月16日") && roots.convAll === null && roots.writerMats === null, roots);
  ok("【AIX】の部分がある番はスタッフだけの印", roots.staffOnlyFacts === true);
  ok("記録の日付は月/日", (roots.records?.datetime ?? []).includes("12/16"), roots.records);
  const good = matchDraft("12月16日の14時でご予約お取りしました！！", staff.texts, { roots });
  ok("ずらした下書きとずらした実送信は日時が食い違わない", !good.facts?.conflict.includes("datetime"), good.facts);
  const raw = matchDraft("12月16日の14時でご予約お取りしました！！", examStaffTextsOf(p, 0).texts, { roots });
  ok("ずらさない実送信と並べると日時の食い違い（今までの比べの試験の形の外れ）", !!raw.facts?.conflict.includes("datetime"), raw.facts);
  const bad = matchDraft("12月17日の14時でご予約お取りしました！！", staff.texts, { roots });
  ok("本当に違う日時は根が付く（書き手の根・値は出さない）", bad.factRoots?.length === 1 && ["fabricated", "misread"].includes(String(bad.factRoots[0].root)) && !/[0-9]/.test(bad.factRoots[0].why), bad.factRoots);
}
console.log(`fact-root-exam ok ${n}`);
