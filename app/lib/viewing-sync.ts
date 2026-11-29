// app/lib/viewing-sync.ts — 会話で決まった内覧の日時を viewings／viewing_history にそろえる計画（純関数・DB/LLM なし・台帳 #883）
//
// 2026-11-29 作業員A（竹内さんの決め 11/29 AskUserQuestion「会話から自動で記録・更新（推奨）」・統括役の頼み）:
//   今は viewings に書くのが「内覧前の挨拶」のボタン（POST /api/viewings）だけで、
//   ①会話で決まっても記録されない（ボタンを押した時に初めて作られる・2cb0feb7）
//   ②ボタンを使わない内覧は記録が無いまま（ac34b364・fd241181）
//   ③作った後に会話で時刻が変わっても直らない（2d7548d5: 17:00 で作成→会話で 16:30 へ）
//   ④insert だけで、同じ会話・同じ日の行が重なりうる。
//   スタッフの画面とカレンダーにも出るので、まず shadow（書かずに「書くはずだった行」を数えるだけ）で数日並べ、統括役が見てから on を決める。
//
// 会話で決まった内覧は customer-state の読みをそのまま使う（新しい読み方を作らない）:
//   viewing_history を空にして resolveCustomerState に通した upcomingViewing＝待ち合わせ場所の AIX の送信・お客様の了承・スタッフの待ち合わせの文から読んだ物。
//   日が読めない（候補が2つ以上への了承 等）時は何もしない。申込以降は書かない。
// 切替: VIEWING_SYNC（段階で読む・既定 off）。on の時だけ書く（書く道はまだ作っていない＝統括役の決めの後）。shadow の数えは毎晩の台本（scripts/audit-viewing-sync.ts）

export type ViewingRow = { id: string; viewing_date: string; viewing_time: string | null; status: string | null; created_at: string | null };
export type ConvViewing = { ymd: string | null; time: string | null; source: string | null };
export type ViewingSyncAction =
  | { kind: "insert"; ymd: string; time: string | null; source: string }
  | { kind: "update_time"; id: string; ymd: string; from: string | null; to: string; source: string }
  | { kind: "dedupe"; ymd: string; keep: string; drop: string[] };

/** 「17:00:00」「17:00」「9:5」→「17:00」。読めなければ null */
export function hhmm(t: string | null | undefined): string | null {
  const m = String(t ?? "").trim().match(/^([0-9]{1,2}):([0-9]{1,2})/);
  if (!m) return null;
  const h = Number(m[1]), mi = Number(m[2]);
  if (h > 23 || mi > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(mi).padStart(2, "0")}`;
}

/** 会話で決まった内覧の出所（viewing_history 由来は会話の読みではないので数えない） */
export const CONV_VIEWING_SOURCES = new Set(["meeting_place", "customer_accepted", "staff_meeting_text"]);

/**
 * 計画（純関数）。
 *   重なり: 予定（scheduled）の行が同じ日に2つ以上 → 会話の時刻に合う行、無ければ一番新しい行を残し、他を消す候補（dedupe）
 *   会話で決まった内覧（今日以降・日が読めた）:
 *     その日の予定の行が無い → 作る（insert）
 *     その日の行の時刻が会話と違う（会話の時刻が読めた時だけ） → 時刻を直す（update_time）
 *   申込以降・会話の内覧が無い・日が読めない → 重なりだけ
 */
export function planViewingSync(i: { conv: ConvViewing | null; rows: readonly ViewingRow[]; postApply: boolean; todayYmd: string }): ViewingSyncAction[] {
  if (i.postApply) return [];
  const out: ViewingSyncAction[] = [];
  const sched = i.rows.filter((r) => (r.status ?? "scheduled") === "scheduled");
  const convTime = i.conv ? hhmm(i.conv.time) : null;
  const byDay = new Map<string, ViewingRow[]>();
  for (const r of sched) byDay.set(r.viewing_date, [...(byDay.get(r.viewing_date) ?? []), r]);
  const kept = new Map<string, ViewingRow>();
  for (const [ymd, xs] of byDay) {
    const sorted = [...xs].sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")));
    const match = i.conv?.ymd === ymd && convTime ? sorted.find((r) => hhmm(r.viewing_time) === convTime) : undefined;
    const keep = match ?? sorted[0];
    kept.set(ymd, keep);
    if (xs.length > 1) out.push({ kind: "dedupe", ymd, keep: keep.id, drop: xs.filter((r) => r.id !== keep.id).map((r) => r.id) });
  }
  const c = i.conv;
  if (!c || !c.ymd || !c.source || !CONV_VIEWING_SOURCES.has(c.source) || c.ymd < i.todayYmd) return out;
  const row = kept.get(c.ymd);
  if (!row) out.push({ kind: "insert", ymd: c.ymd, time: convTime, source: c.source });
  else if (convTime && hhmm(row.viewing_time) !== convTime) out.push({ kind: "update_time", id: row.id, ymd: c.ymd, from: hhmm(row.viewing_time), to: convTime, source: c.source });
  return out;
}

/** shadow の数（会話ごとの計画を合わせる） */
export type ViewingSyncCounts = { conversations: number; insert: number; update_time: number; dedupe_rows: number; bySource: Record<string, number> };
export function countViewingSync(plans: ReadonlyArray<readonly ViewingSyncAction[]>): ViewingSyncCounts {
  const c: ViewingSyncCounts = { conversations: 0, insert: 0, update_time: 0, dedupe_rows: 0, bySource: {} };
  for (const p of plans) {
    if (p.length) c.conversations++;
    for (const a of p) {
      if (a.kind === "insert") c.insert++;
      else if (a.kind === "update_time") c.update_time++;
      else c.dedupe_rows += a.drop.length;
      if (a.kind !== "dedupe") c.bySource[a.source] = (c.bySource[a.source] ?? 0) + 1;
    }
  }
  return c;
}

/** 挨拶のボタン（POST /api/viewings）の書き方（VIEWING_SYNC が on の時）: 同じ会話・同じ日の予定の行があれば時刻を直す、無ければ作る（重ならない） */
export function greetingWritePlan(i: { rows: readonly ViewingRow[]; ymd: string; time: string | null }): { kind: "insert" } | { kind: "update"; id: string } {
  const same = i.rows.filter((r) => r.viewing_date === i.ymd && (r.status ?? "scheduled") === "scheduled").sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")));
  return same[0] ? { kind: "update", id: same[0].id } : { kind: "insert" };
}
