// scripts/lib/work-aix-timing.ts — 作業の要る AIX（物件確認した・見積書・物件送付・物件オススメ）を、竹内さんが「その番で押した（now）」か
//   「返信が先→72時間以内に押した（later）」かに分け、ブレインが決める時点で見える「作業が済んだ印」に当てて数える純関数（台帳 #1731 C・記録だけ・DB/LLM なし）
//
// 2026-12-25 作業員W1（台帳 #1731「作業の要る AIX は「作業が済んだか（確認・電話の結果がもう来ているか）」を分かれ道にする材料を渡す」）:
//   昼の下調べ（竹内さんの全部の記録 1,632番・LLM 0）: later の割合は竹内さんの返しの遅れ（30分未満／2時間未満／2時間以上）で
//   物件確認した 60%/22%/11%・見積書 52%/28%/16%・物件送付 63%/56%/20%・物件オススメ 55%/52%/9%。
//   ブレインはお客様の最後の通の中央 0.6〜0.7分後に決める（見張りの竹内さんの番 220番中 219番がスタッフの返しより前）＝新しい依頼の作業はまだ済んでいない。
//   ここで数えるのは「決める時点でもう見える作業の印」（前の番で済んだ・その日に分かる）が now/later をどれだけ分けるか。分けられない残りは返す時刻で決まる番
//   作業の印（決める時点＝cut で見える物だけ・後の事は使わない）:
//     物件確認した … その日（JST）に送った・確かめた部屋（竹内さんの決め ba80c252「その日に空きが分かる部屋（当日に送った・その日に確かめた）」）／確認の約束が開いている（line_tasks property_check）
//     見積書 … 見積の約束が開いている（line_tasks estimate_sheet）。見積の記録 estimate_records は AIX を送った時に書かれる＝前の印にならない（12/25 の読み）
//     物件送付・物件オススメ … 済んだピックアップ（property_pickup_completions・7日以内・その後にまだ物件系の AIX を押していない）／送る約束が開いている（line_tasks property_send）
//   試験: scripts/lib/__tests__/work-aix-timing.test.ts
export const WORK_AIX = ["property_check_result", "estimate_sheet", "property_send", "property_recommendation"] as const;
export type WorkAix = (typeof WORK_AIX)[number];
/** 作業の約束の line_tasks の種類（物件送付・物件オススメは同じ property_send） */
export const TASK_OF: Readonly<Record<WorkAix, string>> = { property_check_result: "property_check", estimate_sheet: "estimate_sheet", property_send: "property_send", property_recommendation: "property_send" };
/** 物件を出す AIX（済んだピックアップを「もう出した」とみなす押し） */
export const SEND_AIX: ReadonlySet<string> = new Set(["property_send", "property_recommendation"]);
export type Timing = "now" | "later";
export type NearAct = { act?: string | null; h?: number | null };
const H = 3_600_000;
const DAY = 24 * H;

/** その番の手と72時間の後の手から now／later を決める。now＝その番の手が target の AIX。later＝その番は AIX でなく（返信）、後の手の最初の AIX が target。どちらでもなければ null */
export function timingOf(act: string | null | undefined, next: ReadonlyArray<NearAct> | null | undefined, target: string, withinH = 72): Timing | null {
  const a = String(act ?? "");
  if (a === `aix:${target}`) return "now";
  if (a.startsWith("aix:")) return null;
  const first = (next ?? []).filter((x) => !!x && typeof x.h === "number" && x.h > 0 && x.h <= withinH && String(x.act ?? "").startsWith("aix:")).sort((x, y) => (x.h as number) - (y.h as number))[0];
  return first && first.act === `aix:${target}` ? "later" : null;
}

/** その番の手から当たる作業の要る AIX（now か later に当たる最初の1つ）。どれにも当たらなければ null */
export function workTargetOf(act: string | null | undefined, next: ReadonlyArray<NearAct> | null | undefined): { target: WorkAix; timing: Timing } | null {
  for (const target of WORK_AIX) { const timing = timingOf(act, next, target); if (timing) return { target, timing }; }
  return null;
}

export const DELAY_BUCKETS = ["30分未満", "2時間未満", "2時間以上"] as const;
/** スタッフの返しの遅れ（時間）の箱 */
export function delayBucketOf(h: number | null | undefined): string {
  if (typeof h !== "number" || !Number.isFinite(h) || h < 0) return "-";
  return h < 0.5 ? "30分未満" : h < 2 ? "2時間未満" : "2時間以上";
}

/** ブレインが決める時刻の見立て: お客様の最後の通の1分後（見張りの中央 0.6〜0.7分）。スタッフの最初の通の5秒前を越えない */
export const BRAIN_LAG_MS = 60_000;
export function decisionCutOf(custLastMs: number | null | undefined, staffFirstMs: number): number {
  const cap = staffFirstMs - 5_000;
  return typeof custLastMs === "number" && Number.isFinite(custLastMs) ? Math.min(custLastMs + BRAIN_LAG_MS, cap) : cap;
}
/** beforeMs より前の一番新しいお客様の通の時刻 */
export function lastCustomerBefore(msgs: ReadonlyArray<{ sender: string; createdAt: string }>, beforeMs: number): number | null {
  let best: number | null = null;
  for (const m of msgs) { if (m.sender !== "customer") continue; const t = Date.parse(m.createdAt); if (Number.isFinite(t) && t < beforeMs && (best === null || t > best)) best = t; }
  return best;
}

/** お客様の最後の通とこちらの最初の通の間にこちらの通がある＝お客様の通に返す番ではない（追客の番）。決める時刻が決まらないので数えない */
export function staffBetween(msgs: ReadonlyArray<{ sender: string; createdAt: string }>, fromMs: number | null, toMs: number): boolean {
  if (fromMs === null) return false;
  return msgs.some((m) => { if (m.sender === "customer") return false; const t = Date.parse(m.createdAt); return Number.isFinite(t) && t > fromMs && t < toMs; });
}

export type TaskLite = { task_type: string; status: string; created_at: string | null; completed_at?: string | null; resolved_at?: string | null };
/** cut の時に開いていた同じ種類の作業の約束（作った ≤ cut・閉じたのが cut より後か閉じていない）の一番新しい物の経過時間（時間）。閉じた時刻の無い取り消しは数えない */
export function openTaskAgeH(tasks: ReadonlyArray<TaskLite>, type: string, cut: number): number | null {
  let best: number | null = null;
  for (const t of tasks) {
    if (t.task_type !== type) continue;
    const c = Date.parse(t.created_at ?? "");
    if (!Number.isFinite(c) || c > cut) continue;
    const closes = [t.completed_at, t.resolved_at].map((x) => Date.parse(x ?? "")).filter((x) => Number.isFinite(x));
    if (!closes.length && t.status !== "pending") continue;
    if (closes.length && Math.min(...closes) <= cut) continue;
    const age = (cut - c) / H;
    if (best === null || age < best) best = age;
  }
  return best;
}

export type PickupLite = { status: string | null; finished_at: string | null };
/** cut の前7日に済んだピックアップがあり、その後（cut まで）に物件を出す AIX をまだ押していない */
export function pickupReadyAt(pickups: ReadonlyArray<PickupLite>, sendAixAtMs: ReadonlyArray<number>, cut: number, maxDays = 7): boolean {
  const done = pickups.map((p) => (p.status === "done" ? Date.parse(p.finished_at ?? "") : NaN)).filter((t) => Number.isFinite(t) && t <= cut && cut - t <= maxDays * DAY);
  if (!done.length) return false;
  const last = Math.max(...done);
  return !sendAixAtMs.some((t) => t > last && t <= cut);
}

/** その日（JST）に空きが分かる部屋: 同じ日のうちに送った・確かめた（ba80c252） */
export const KNOWN_TODAY_KINDS: ReadonlySet<string> = new Set(["sent", "check_available", "check_vacating", "check_unavailable"]);
const jstDay = (t: number) => new Date(t + 9 * H).toISOString().slice(0, 10);
export function roomKnownToday(events: ReadonlyArray<{ kind: string; at: string }> | null | undefined, cut: number): boolean {
  return (events ?? []).some((e) => { const t = Date.parse(e.at); return KNOWN_TODAY_KINDS.has(e.kind) && Number.isFinite(t) && t <= cut && jstDay(t) === jstDay(cut); });
}

export const WORK_MARKS = ["その日に分かる部屋", "ピックアップが済んでいる", "約束が開いている", "作業の印なし"] as const;
export type WorkMark = (typeof WORK_MARKS)[number];
/** 決める時点の作業の印（上から先に当たった物）。その日に分かる部屋は物件確認したの時だけ・済んだピックアップは物件を出す AIX の時だけ */
export function workMarkOf(target: WorkAix, o: { knownToday: boolean; pickupReady: boolean; openTaskH: number | null }): WorkMark {
  if (target === "property_check_result" && o.knownToday) return "その日に分かる部屋";
  if (SEND_AIX.has(target) && o.pickupReady) return "ピックアップが済んでいる";
  if (o.openTaskH !== null) return "約束が開いている";
  return "作業の印なし";
}

export type TimingRow = { target: WorkAix; timing: Timing; mark: WorkMark; delay: string };
export type TimingCell = { now: number; later: number };
/** 鍵ごとの now／later の数 */
export function tallyTiming<R extends TimingRow>(rows: ReadonlyArray<R>, key: (r: R) => string): Map<string, TimingCell> {
  const out = new Map<string, TimingCell>();
  for (const r of rows) { const k = key(r); const c = out.get(k) ?? { now: 0, later: 0 }; c[r.timing]++; out.set(k, c); }
  return out;
}
/** later の割合（%・整数）。0件は "-" */
export function laterShare(c: TimingCell | undefined): string {
  const n = c ? c.now + c.later : 0;
  return n ? `${Math.round((100 * (c as TimingCell).later) / n)}%` : "-";
}
