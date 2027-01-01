// scripts/lib/fact-root-exam.ts — 試験の答案 → 事実の違いの根の材料（台帳 #2221 ②・純関数・DB/LLM なし・文は手元だけで外へ出さない）
//
// 2027-01-01 作業員W1（app/lib/fact-root.ts の書面・本番の scripts/lib/fact-root-prod と同じ根の名前）:
//   試験は問題の会話・竹内さんの実送信・記録の日付を「ずらして」ブレインに解かせる（brain-exam.shiftProblem・insertLedger の dates）。
//   今までの試験の比べ（scripts/audit-exam-writer-match）は、ずらした下書きを ずらしていない実送信と並べていた＝日時の食い違いの一部は試験の形の外れ。
//   ここでは同じ日数だけ実送信・会話・記録の日付をずらしてから比べる。日数は答案の shiftDays（2027-01-01 から brain-exam が書く）、
//   無い古い答案は時計の固定（exam-frozen-input.frozenSceneNow・12/27 から既定 on）と同じ式で答案の時刻から見積もる（exact=false で数を分けて出す）。
//   材料: 判定の窓の会話＝問題の会話（context・番の手前まで）／窓より前は見ていない（convAll=null）／記録＝写した送った物件・内覧（ずらした日付）／
//   書き手の材料は答案に残っていない（writerMats=null＝見ていない）／ブレインの方向＝答案の brain.reply_direction。
//   竹内さんの実送信の【AIX】の部分はスタッフだけが知る事を送る番（AIX の役目）＝スタッフだけの印に入れる。
import { staffFactsOf } from "../../app/lib/line-watch-judge";
import { shiftExamText } from "./brain-exam-dates";
import { frozenSceneNow } from "./exam-frozen-input";
import { recordsByKind, type FrRecords } from "./fact-root-prod";
import type { MatchRootsInput } from "./exam-writer-match";

export type ExamCtxMsg = { s?: string; t?: string; aix?: boolean; ago?: number };
export type ExamLedgerRow = { ago?: number; row?: Record<string, unknown> };
export type ExamProblemFr = {
  id: string; at: string; staffText?: string | null; context?: readonly ExamCtxMsg[] | null;
  ledger?: Partial<Record<string, readonly ExamLedgerRow[]>> | null; noDateShift?: boolean;
};
export type ExamAnswerFr = { id: string; at?: string | null; shiftDays?: number | null; brain?: Record<string, unknown> | null };

const DAY = 86_400_000;
const yearOf = (ms: number) => new Date(ms + 9 * 3600_000).getUTCFullYear();

/** 答案の日のずらし（答案に書いてあればそのまま・無ければ時計の固定と同じ式で見積もる） */
export function examShiftDaysOf(p: Pick<ExamProblemFr, "at" | "noDateShift">, r: Pick<ExamAnswerFr, "at" | "shiftDays">): { days: number; exact: boolean } {
  if (typeof r.shiftDays === "number" && Number.isFinite(r.shiftDays)) return { days: r.shiftDays, exact: true };
  if (p.noDateShift) return { days: 0, exact: false };
  const at = Date.parse(p.at), run = Date.parse(String(r.at ?? ""));
  if (!Number.isFinite(at) || !Number.isFinite(run)) return { days: 0, exact: false };
  return { days: frozenSceneNow(at, run).shiftDays, exact: false };
}

/** 竹内さんの実送信（「―」で区切った複数通・【AIX】の頭は外す）を days だけずらす。aix＝【AIX】の部分があった */
export function examStaffTextsOf(p: Pick<ExamProblemFr, "at" | "staffText">, days: number): { texts: string[]; aix: boolean } {
  const at = Date.parse(p.at);
  const parts = String(p.staffText ?? "").split(/\n―\n/).map((s) => s.trim()).filter(Boolean);
  const aix = parts.some((s) => s.startsWith("【AIX】"));
  const texts = parts.map((s) => s.replace(/^【AIX】/, "").trim()).filter(Boolean).map((s) => (days && Number.isFinite(at) ? shiftExamText(s, days, yearOf(at), at) : s));
  return { texts, aix };
}

/** 記録の日付の列（YYYY-MM-DD）を days だけずらす（brain-exam.insertLedger の shiftDate と同じ） */
export function shiftDateCol(v: unknown, days: number): string | null {
  if (typeof v !== "string") return null;
  if (!days || !/^\d{4}-\d{2}-\d{2}/.test(v)) return v;
  return new Date(Date.parse(`${v.slice(0, 10)}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10) + v.slice(10);
}

/** 写した記録（ledger）→ 本番と同じ形の記録（送った物件・内覧・名前は写しでは伏せてあるので空） */
export function examRecordsOf(p: Pick<ExamProblemFr, "ledger">, days: number): FrRecords {
  const rows = (t: string) => (p.ledger?.[t] ?? []).map((x) => x.row ?? {}).filter((r) => typeof r === "object");
  const s = (v: unknown) => (v == null ? null : String(v));
  return {
    sent: rows("sent_properties").map((r) => ({ property_name: s(r.property_name), room_no: s(r.room_no), rent: (r.rent as number | string | null) ?? null, sent_at: null })),
    viewings: [...rows("viewing_history"), ...rows("viewings")].map((r) => ({ scheduled_date: shiftDateCol(r.scheduled_date, days), scheduled_time: s(r.scheduled_time), property_name: s(r.property_name), created_at: null })),
    names: [],
  };
}

/** 1問1答案の根の材料（純関数）。staffTexts は examStaffTextsOf でずらした物 */
export function examFactRootsInputOf(p: ExamProblemFr, r: ExamAnswerFr, days: number, staff: { texts: readonly string[]; aix: boolean }): MatchRootsInput {
  const at = Date.parse(p.at);
  const ctx = (p.context ?? []).filter((m) => (m.ago ?? 0) >= 0);
  const convWindow = ctx.map((m) => {
    const t = String(m.t ?? "");
    return days && Number.isFinite(at) ? shiftExamText(t, days, yearOf(at), at - Number(m.ago ?? 0) * 60_000) : t;
  }).join("\n");
  const rec = examRecordsOf(p, days);
  const dir = r.brain && typeof r.brain.reply_direction === "string" ? r.brain.reply_direction : null;
  const staffJoined = staff.texts.join("\n");
  return {
    convWindow, convAll: null,
    records: recordsByKind(rec, Number.POSITIVE_INFINITY),
    recordsThisTurn: null,
    writerMats: null,
    brainDir: dir,
    staffOnlyFacts: staff.aix || staffFactsOf(staffJoined, convWindow).length > 0,
    pressedAix: [],
  };
}
