// app/lib/viewing-lapsed-signal.ts — 地図の分かれ道「内覧が流れた」（VIEWING_LAPSED_BRANCH）に渡す「実施は未確認」を、内覧の記録（viewing_history）でも確かめる（純関数）
//
// 2026-12-09 作業員D（統括役の頼み・台帳 #621）:
//   今は customer-state の「内覧後（実施は未確認）」＝内覧の日が過ぎて、その日か翌日にスタッフの内覧後のお礼が無い、だけで分かれ道を開く。
//   customer-state は AIX【内覧後の挨拶】を実施の印に数えない。一方 viewing_history は 12/09 から、
//   cron（VIEWING_LAPSE_DONE_CHECK）と過去の直し（102行）で「その日を言うスタッフのお礼・AIX 内覧後の挨拶」があれば done、無ければ lapsed になった
//   ＝lapsed が「本当に流れた物」だけになった。
//   → スイッチ VIEWING_LAPSED_FROM_HISTORY（既定 off）が on の時、一番近い過ぎた内覧の日の行で決める:
//      ・その日に done の行がある → 内覧した（分かれ道を開かない）。customer-state が未確認でも
//      ・その日の行が全部 lapsed → customer-state が未確認の時だけ流れた（会話にお礼がある＝同じ日に別の部屋は見た、の時は開かない）
//      ・行が無い・scheduled（cron の前）・cancelled → 今まで通り customer-state のまま
//   分かれ道を開くかどうか（駅が内覧後か・ほかの分かれ道が先か）は今まで通り apply-route-next.lapsedViewingOpens が決める（VIEWING_LAPSED_BRANCH）。
//   off は今までの式（stage === "viewed" && stageDetail === "実施は未確認"）と同じ値を返す。
//   brain-core の分かれ道を増やさないため（TS2563 の手前・呼び出し1つでも当たった）、判定はここ、呼ぶのは apply-route-map の入口。brain-core は viewingHistoryRows を渡すだけ。
//   注: 11/23 の確かめどおり、例の 8590144d は今の customer-state でも内覧後（実施は未確認）になる（内覧予定のまま残らない）。この直しは done の取り違えを減らす側

type Env = Record<string, string | undefined>;

export function viewingLapsedFromHistoryOn(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  const g = (globalThis as { __switchStagedOn?: (n: string, e: Env, d: { kind: "off" }) => boolean }).__switchStagedOn;
  return g ? g("VIEWING_LAPSED_FROM_HISTORY", env, { kind: "off" }) : (env.VIEWING_LAPSED_FROM_HISTORY ?? "").trim().toLowerCase() === "on";
}

export type LapsedHistoryRow = { scheduled_date: string | null; status: string | null };
export type ViewingUnconfirmedResult = {
  unconfirmed: boolean;
  /** 今までの式（customer-state だけ）の値 */
  before: boolean;
  /** 決めた所（記録・監査用） */
  why: "off" | "not_viewed" | "history_done" | "history_lapsed" | "history_lapsed_but_thanked" | "history_none";
  /** material_marks に足す印（値が変わった時だけ） */
  marks: Record<string, number>;
};

const jstYmd = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);

export function viewingUnconfirmedSignal(
  s: { stage: string | null | undefined; stageDetail: string | null | undefined; rows: ReadonlyArray<LapsedHistoryRow> | null | undefined; nowMs: number },
  on: boolean = viewingLapsedFromHistoryOn(),
): ViewingUnconfirmedResult {
  const before = s.stage === "viewed" && s.stageDetail === "実施は未確認";
  const done = (unconfirmed: boolean, why: ViewingUnconfirmedResult["why"]): ViewingUnconfirmedResult =>
    ({ unconfirmed, before, why, marks: unconfirmed !== before ? { lapsed_from_history: 1 } : {} });
  if (!on) return done(before, "off");
  if (s.stage !== "viewed") return done(before, "not_viewed");
  const today = jstYmd(s.nowMs);
  const past = (s.rows ?? []).map((r) => ({ ymd: String(r.scheduled_date ?? "").slice(0, 10), status: String(r.status ?? "").trim() }))
    .filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.ymd) && r.ymd < today);
  if (!past.length) return done(before, "history_none");
  const last = past.map((r) => r.ymd).sort().at(-1)!;
  const day = past.filter((r) => r.ymd === last);
  if (day.some((r) => r.status === "done")) return done(false, "history_done");
  if (day.every((r) => r.status === "lapsed")) return before ? done(true, "history_lapsed") : done(false, "history_lapsed_but_thanked");
  return done(before, "history_none");
}

