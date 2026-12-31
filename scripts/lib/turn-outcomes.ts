// scripts/lib/turn-outcomes.ts — 番ごとの行き先の印（台帳 #1726・W1 #1727 の H4 行き先・H5 順番も同じ関数を読む・純関数・LLM 0・DB 0・本文なし）
//
// 2026-12-25 作業員W2（統括役 12/25 10時すぎ #1726「行き先の予測の Brier（その番の後 24時間のお客様の返事・14日以内の内覧・30日以内の申込・止まり）」
//   「正解の印の揺れ（via 欠け・pickup_type 空・返信＋AIX の組）は印を付けて別に数える（落とさない）」）:
//   材料は全部の記録の表（scripts/full-record-turns.ts の turns.jsonl＝竹内さんの番・convs.jsonl の節目の日）。
//   印の決まり（窓は番の時刻から）:
//     reply24  … 24時間の内にお客様の発言がある（nextCustH）
//     viewing14… 14日の内に内覧（表の next＝番の後の最初の節目が内覧・または節目の内覧の日が番の日より後で14日の内）
//     apply30  … 30日の内に申込（next が申込・または節目の申込の日が番の日より後で30日の内）
//     stop7    … 7日の内にお客様の発言が無い（止まり）
//   窓が表を作った時刻（snapshot）までに閉じていない番は「まだ分からない」＝null（陽性が見えていれば true）。
//   表の会話 id は頭8字（突き合わせは 会話の頭8字＋番の時刻 at）
export type OutcomeTurn = {
  conv: string; n?: number; at: string;
  nextCustH?: number | null;
  next?: { kind: string; h: number } | null;
  act?: string | null;
  writerSrc?: string | null;
  moves?: { sent_line?: number; pressed_aix?: number; edited_draft?: number } | null;
  joined?: string | null;
};
export type Milestones = { viewing?: string | null; applied?: string | null; won?: string | null; lost?: string | null };
export type OutcomeLabel = "reply24" | "viewing14" | "apply30" | "stop7";
export type TurnOutcome = Record<OutcomeLabel, boolean | null>;
/** 窓（時間） */
export const OUTCOME_WINDOW_H: Readonly<Record<OutcomeLabel, number>> = { reply24: 24, viewing14: 14 * 24, apply30: 30 * 24, stop7: 7 * 24 };
export const OUTCOME_LABELS: readonly OutcomeLabel[] = ["reply24", "viewing14", "apply30", "stop7"];
const H = 3_600_000, D = 86_400_000;

/** JST の日（YYYY-MM-DD）の 0時の ms */
const jstDayStartMs = (day: string | null | undefined): number => (day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? Date.parse(`${day}T00:00:00+09:00`) : NaN);
const jstDayOf = (ms: number) => new Date(ms + 9 * H).toISOString().slice(0, 10);

/** 節目の日が番の日より後で、窓（日）の内か（同じ日は時刻が分からないので数えない＝表の next が見る） */
function dayAfterWithin(atMs: number, day: string | null | undefined, days: number): boolean {
  const d0 = jstDayStartMs(day);
  if (!Number.isFinite(d0)) return false;
  const t0 = jstDayStartMs(jstDayOf(atMs));
  return d0 > t0 && d0 - t0 <= days * D;
}

/** 番ごとの行き先の印（純関数）。snapshotMs＝表を作った時刻（窓が閉じていない番の陰性は null） */
export function turnOutcomeOf(t: OutcomeTurn, ms: Milestones | null | undefined, snapshotMs: number): TurnOutcome {
  const atMs = Date.parse(t.at);
  const closed = (lab: OutcomeLabel) => Number.isFinite(atMs) && snapshotMs - atMs >= OUTCOME_WINDOW_H[lab] * H;
  const h = typeof t.nextCustH === "number" && Number.isFinite(t.nextCustH) ? t.nextCustH : null;
  const nx = t.next && typeof t.next.h === "number" ? t.next : null;
  const m = ms ?? {};
  const reply24 = h !== null && h <= 24 ? true : closed("reply24") ? false : null;
  const replied7 = h !== null && h <= 7 * 24;
  const stop7 = replied7 ? false : closed("stop7") ? true : null;
  const v = (nx?.kind === "内覧" && nx.h <= OUTCOME_WINDOW_H.viewing14) || dayAfterWithin(atMs, m.viewing, 14);
  const a = (nx?.kind === "申込" && nx.h <= OUTCOME_WINDOW_H.apply30) || dayAfterWithin(atMs, m.applied, 30);
  return { reply24, viewing14: v ? true : closed("viewing14") ? false : null, apply30: a ? true : closed("apply30") ? false : null, stop7 };
}

/** 正解の印の揺れ（落とさずに印を付けて別に数える） */
export type LabelNoise = "pair" | "style_writer" | "aix_no_press" | "aix_unknown" | "reply_with_press";
export const LABEL_NOISE_NOTE: Readonly<Record<LabelNoise, string>> = {
  pair: "返信＋AIX の組（同じ番に送った文と押した AIX）",
  style_writer: "書き手が文の癖からの推定（端末で確かめていない）",
  aix_no_press: "AIX の番なのに押した記録が無い（via 欠けの疑い）",
  aix_unknown: "AIX の種類が分からない（aix:unknown）",
  reply_with_press: "返信の番なのに AIX を押した記録がある",
};
export function labelNoiseOf(t: OutcomeTurn): LabelNoise[] {
  const out: LabelNoise[] = [];
  const sl = t.moves?.sent_line ?? 0, pa = t.moves?.pressed_aix ?? 0;
  const act = String(t.act ?? "");
  if (sl > 0 && pa > 0) out.push("pair");
  if (t.writerSrc && t.writerSrc !== "device") out.push("style_writer");
  if (act.startsWith("aix:") && pa === 0) out.push("aix_no_press");
  if (act === "aix:unknown") out.push("aix_unknown");
  if (act.startsWith("reply:") && pa > 0) out.push("reply_with_press");
  return out;
}

/** 同じ会話の前後の竹内さんの手（窓の内・最大4つ）＝「一手が早い／もう済んだ」の見分けの材料。turns は同じ会話の番（時刻順でなくてよい） */
export function nearActsOf(t: OutcomeTurn, sameConv: ReadonlyArray<OutcomeTurn>, windowH = 72): { next: Array<{ act: string; h: number }>; prev: Array<{ act: string; h: number }> } {
  const atMs = Date.parse(t.at);
  const r1 = (x: number) => Math.round(x * 10) / 10;
  const xs = sameConv.filter((u) => u !== t && u.act && Number.isFinite(Date.parse(u.at))).map((u) => ({ act: String(u.act), dh: (Date.parse(u.at) - atMs) / H }));
  const next = xs.filter((x) => x.dh > 0 && x.dh <= windowH).sort((a, b) => a.dh - b.dh).slice(0, 4).map((x) => ({ act: x.act, h: r1(x.dh) }));
  const prev = xs.filter((x) => x.dh < 0 && -x.dh <= windowH).sort((a, b) => b.dh - a.dh).slice(0, 4).map((x) => ({ act: x.act, h: r1(-x.dh) }));
  return { next, prev };
}
