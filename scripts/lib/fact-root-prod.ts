// scripts/lib/fact-root-prod.ts — 本番の見張りの番 → 事実の違いの根の入力（台帳 #2221・純関数・DB/LLM なし・文は手元だけで外へ出さない）
//
// 2027-01-01 作業員W1（app/lib/fact-root.ts の書面）: 判定と同じ文で読み直す＝下書きは pickJudgeDraft＋cleanDraft・スタッフの文は staff_texts のまとまり（burst）・
//   判定の窓の会話は番の4日前〜番の最後のお客様の発言（line-watch-turn-eval の msgs と同じ窓＝judgeTurn の staffFactGround）・
//   窓より前の会話も読む（4日より前に決まった内覧の日時や送った物件が、判定の窓と書き手の材料のどちらにも無い番を「取り切れていない」で数える）。
//   DB の記録は、スタッフが送った時刻（無ければ番の最後のお客様の発言）より前の物だけ: 送った物件（物件名・号室・家賃）・内覧（日付・時刻・物件名）・お客様の名前と呼び方。
//   書き手の材料は ai_reply_examples の reply_context_snapshot（materials・sceneMaterials・lastStaffMsgHead）・ブレインの方向（brainReplyDirection）。
import { cleanDraft, pickJudgeDraft, staffFactsOf } from "../../app/lib/line-watch-judge";
import type { FactKind } from "../../app/lib/edit-diff";
import type { FactRootInput } from "../../app/lib/fact-root";

export type FrWatchRow = {
  id: number | string; conversation_id: string; customer_turn_at: string; customer_last_at: string | null; staff_first_at: string | null;
  draft_last: string | null; draft_first: string | null; draft_versions: number | null; draft_first_at: string | null;
  staff_texts: unknown; staff_aix: unknown;
  facts: { conflict?: string[]; draftOnly?: string[]; staffOnly?: string[] } | null;
};
export type FrMsg = { sender: string | null; text: string | null; created_at: string };
export type FrRecords = {
  sent: ReadonlyArray<{ property_name: string | null; room_no: string | null; rent: number | string | null; sent_at: string | null }>;
  viewings: ReadonlyArray<{ scheduled_date: string | null; scheduled_time: string | null; property_name: string | null; created_at: string | null }>;
  names: ReadonlyArray<string | null>;
};
export type FrExample = { mats: string | null; scm: string | null; lsh: string | null; bdir: string | null };

/** 見張りの窓（line-watch-turn-eval の msgs＝番の4日前から） */
export const FR_WINDOW_MS = 4 * 86_400_000;
const P = (s: string | null | undefined) => (s ? Date.parse(s) : NaN);
const arr = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

/** 記録の日付（YYYY-MM-DD）→ 月/日・時刻（HH:MM[:SS]）→ 時:分 */
export function recordDateOf(d: string | null | undefined): string | null {
  const m = String(d ?? "").match(/^\d{4}-(\d{2})-(\d{2})/);
  return m ? `${Number(m[1])}/${Number(m[2])}` : null;
}
export function recordTimeOf(t: string | null | undefined): string | null {
  const m = String(t ?? "").match(/^(\d{1,2}):(\d{2})/);
  return m ? `${Number(m[1])}:${m[2]}` : null;
}
/** その番にスタッフが送った物件（スタッフの送信〜30分）＝探した結果（人だけが知る） */
export const FR_THIS_TURN_MS = 30 * 60_000;
export function recordsThisTurnOf(r: FrRecords, cutoffMs: number): Partial<Record<FactKind, string[]>> {
  const sent = r.sent.filter((s) => { const t = P(s.sent_at); return Number.isFinite(t) && t > cutoffMs && t <= cutoffMs + FR_THIS_TURN_MS; });
  const uniq = (xs: Array<string | null | undefined>) => [...new Set(xs.map((x) => String(x ?? "").trim()).filter(Boolean))];
  return { property: uniq([...sent.map((s) => s.property_name), ...sent.map((s) => (s.room_no ? `${String(s.room_no).replace(/号室$/, "")}号室` : null))]) };
}
/** 記録の値を種類ごとに（cutoffMs より前の物だけ・送った時刻の無い行は前に数える） */
export function recordsByKind(r: FrRecords, cutoffMs: number): Partial<Record<FactKind, string[]>> {
  const before = (at: string | null) => { const t = P(at); return !Number.isFinite(t) || t <= cutoffMs; };
  const sent = r.sent.filter((s) => before(s.sent_at)), vw = r.viewings.filter((v) => before(v.created_at));
  const uniq = (xs: Array<string | null | undefined>) => [...new Set(xs.map((x) => String(x ?? "").trim()).filter(Boolean))];
  return {
    property: uniq([...sent.map((s) => s.property_name), ...sent.map((s) => (s.room_no ? `${String(s.room_no).replace(/号室$/, "")}号室` : null)), ...vw.map((v) => v.property_name)]),
    datetime: uniq([...vw.map((v) => recordDateOf(v.scheduled_date)), ...vw.map((v) => recordTimeOf(v.scheduled_time))]),
    money: uniq(sent.map((s) => (s.rent != null && String(s.rent).trim() !== "" && Number.isFinite(Number(s.rent)) ? `${Math.round(Number(s.rent))}円` : null))),
    name: uniq([...r.names]),
  };
}

/** 1番の入力（純関数）。msgs はこの会話の発言（順は問わない）。records・ex が無い時は null（見ていない） */
export function factRootInputOf(w: FrWatchRow, msgs: readonly FrMsg[] | null, rec: FrRecords | null, ex: FrExample | null): FactRootInput | null {
  const pick = pickJudgeDraft({ draft_last: w.draft_last, draft_first: w.draft_first, draft_versions: w.draft_versions, draft_first_at: w.draft_first_at, customer_last_at: w.customer_last_at });
  const draft = cleanDraft(pick.draft).text;
  const staff = arr<{ text?: string; burst?: boolean }>(w.staff_texts).filter((t) => t.burst).map((t) => String(t.text ?? "")).join("\n");
  if (!draft || !staff.trim()) return null;
  const turn = P(w.customer_turn_at), last = P(w.customer_last_at ?? w.customer_turn_at);
  const upto = (msgs ?? []).filter((m) => P(m.created_at) <= last).sort((a, b) => P(a.created_at) - P(b.created_at));
  const convWindow = upto.filter((m) => P(m.created_at) >= turn - FR_WINDOW_MS).map((m) => m.text ?? "").join("\n");
  const convAll = msgs ? upto.map((m) => m.text ?? "").join("\n") : null;
  const cutoff = P(w.staff_first_at) || last;
  const pressed = arr<{ aix_type?: string; burst?: boolean }>(w.staff_aix).filter((p) => p.burst).map((p) => String(p.aix_type ?? "")).filter(Boolean);
  return {
    draft, staff, facts: w.facts, convWindow, convAll,
    records: rec ? recordsByKind(rec, cutoff) : null,
    recordsThisTurn: rec ? recordsThisTurnOf(rec, cutoff) : null,
    writerMats: ex ? [ex.lsh, ex.mats, ex.scm].filter(Boolean).join("\n") : null,
    brainDir: ex?.bdir ?? null,
    staffOnlyFacts: staffFactsOf(staff, convWindow).length > 0,
    pressedAix: pressed,
  };
}
