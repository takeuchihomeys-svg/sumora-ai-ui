// app/lib/promise-reminders.ts — 約束を期限内に果たすための知らせ2つ（台帳 #664 ⑤・作業員L・2026-11-30・純関数・LLM なし・DB なし）
//   11/29 の B1（判定 126件・期限内 68%）を分けると、外れ40件のうち29件がピックアップの約束・期限から27時間以内に果たした遅れが 9/24・
//   土曜の約束は期限内 36%（週をまたいで流れる）・スタッフで差は無い＝仕組みの側で「知らせる時」を足す（統括役の決め 11/30）。
//   ①期限の前の知らせ（PROMISE_DUE_SOON_TODO）: 果たしていない約束で、期限がこれから24時間の内に来る物
//   ②週明けの知らせ（PROMISE_WEEKEND_TODO）: 月曜の朝に、土日にした約束でまだ果たしていない物
//   どちらもスタッフのやることリストに出す物＝既定 off。shadow で何件出るかを晩に数えてから on（scripts/audit-promise-reminders.ts）。
export type ReminderMode = "off" | "shadow" | "on";
const modeOf = (v: string | undefined): ReminderMode => { const s = (v ?? "").trim().toLowerCase(); return s === "on" ? "on" : s === "shadow" ? "shadow" : "off"; };
export const promiseDueSoonMode = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): ReminderMode => modeOf(env.PROMISE_DUE_SOON_TODO);
export const promiseWeekendMode = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): ReminderMode => modeOf(env.PROMISE_WEEKEND_TODO);

export type OpenPromise = { conv: string; at: string; kind: string; dueAt?: string | null; fulfilledAt?: string | null };
export const DUE_SOON_HOURS = 24;
const JST = 9 * 3_600_000;
const isOpenAt = (p: OpenPromise, t: number) => Date.parse(p.at) <= t && (!p.fulfilledAt || Date.parse(p.fulfilledAt) > t);

/** ①その時に、期限が これから hours 時間の内に来る・果たしていない約束（期限の早い順） */
export function dueSoonPromisesOf(ps: readonly OpenPromise[], nowMs: number, hours = DUE_SOON_HOURS): OpenPromise[] {
  return ps.filter((p) => { const d = Date.parse(String(p.dueAt ?? "")); return Number.isFinite(d) && d > nowMs && d <= nowMs + hours * 3_600_000 && isOpenAt(p, nowMs); })
    .sort((a, b) => Date.parse(String(a.dueAt)) - Date.parse(String(b.dueAt)));
}

/** ②月曜の朝（その時）に、直前の土日（JST）にした約束でまだ果たしていない物。月曜でなければ空 */
export function weekendPromisesOf(ps: readonly OpenPromise[], nowMs: number): OpenPromise[] {
  const j = new Date(nowMs + JST);
  if (j.getUTCDay() !== 1) return [];
  const mondayStartJst = Date.UTC(j.getUTCFullYear(), j.getUTCMonth(), j.getUTCDate()) - JST; // 月曜 0:00 JST
  const satStart = mondayStartJst - 2 * 86_400_000;
  return ps.filter((p) => { const a = Date.parse(p.at); return a >= satStart && a < mondayStartJst && isOpenAt(p, nowMs); })
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

const KIND_JA: Record<string, string> = { pickup: "ピックアップ", check: "確認", estimate: "見積", contact: "連絡", callback: "折り返し", viewing_slot: "内覧の日程", negotiate: "交渉" };
const md = (ms: number) => { const d = new Date(ms + JST); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`; };
const hm = (ms: number) => { const d = new Date(ms + JST); return `${d.getUTCHours()}:${String(d.getUTCMinutes()).padStart(2, "0")}`; };
/** やることリストの1行（事実だけ・何を送るかは書かない＝決めるのはブレインと AIX） */
export function dueSoonLine(p: OpenPromise): string {
  const d = Date.parse(String(p.dueAt));
  return `⏰ ${md(d)} ${hm(d)} が期限の${KIND_JA[p.kind] ?? "お約束"}（${md(Date.parse(p.at))}にお約束・まだ）`;
}
export function weekendLine(p: OpenPromise): string {
  return `📅 週末（${md(Date.parse(p.at))}）にした${KIND_JA[p.kind] ?? "お約束"}のお約束・まだ`;
}
