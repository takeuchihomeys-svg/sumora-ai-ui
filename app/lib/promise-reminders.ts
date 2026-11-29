// app/lib/promise-reminders.ts — 約束を期限内に果たすための知らせ2つ（台帳 #664 ⑤・作業員L・2026-11-30・純関数・LLM なし・DB なし）
//   11/29 の B1（判定 126件・期限内 68%）を分けると、外れ40件のうち29件がピックアップの約束・期限から27時間以内に果たした遅れが 9/24・
//   土曜の約束は期限内 36%（週をまたいで流れる）・スタッフで差は無い＝仕組みの側で「知らせる時」を足す（統括役の決め 11/30）。
//   ①期限の前の知らせ（PROMISE_DUE_SOON_TODO）: 果たしていない約束で、期限がこれから24時間の内に来る物
//   ②週明けの知らせ（PROMISE_WEEKEND_TODO）: 月曜の朝に、土日にした約束でまだ果たしていない物
//   どちらもスタッフのやることリストに出す物＝既定 off。shadow で何件出るかを晩に数えてから on（scripts/audit-promise-reminders.ts）。
//   2026-11-30 統括役の決め: 段階で読む（rollout・段階の名簿 switch-stage・既定 off）。やることリストの読み手（staff-todo-list-server）は off の間も数だけ記録する（tag staff-todo:promise-reminders＝本番の shadow）
//   この表は画面の側からも読まれ得る＝switch-stage（node:async_hooks）を読まず、サーバーで置かれる globalThis.__switchStagedOn を使う（company-facts と同じ）
type RemStagedFn = (name: string, env: Record<string, string | undefined>, d: { kind: "off" }) => boolean;
const remStaged = (name: string, env: Record<string, string | undefined>): boolean => { const g = (globalThis as { __switchStagedOn?: RemStagedFn }).__switchStagedOn; return g ? g(name, env, { kind: "off" }) : (env[name] ?? "").trim().toLowerCase() === "on"; };
export const promiseDueSoonOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean => remStaged("PROMISE_DUE_SOON_TODO", env);
export const promiseWeekendOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean => remStaged("PROMISE_WEEKEND_TODO", env);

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

/** やることリストのカレンダーの約束の行（calendar_events・【必ず】）から（純関数）。果たした時刻は読み手が promiseDoneAt で渡す */
export function openPromisesOfCalendar(rows: ReadonlyArray<{ conversation_id: string | null; customer_name: string | null; event_type: string | null; start_at: string; created_at: string; is_done: boolean | null; doneAt?: string | null }>): Array<OpenPromise & { name: string | null }> {
  const KIND_OF: Record<string, string> = { property_send: "pickup", property_pickup: "pickup", property_check: "check", estimate: "estimate", estimate_sheet: "estimate", contact: "contact", callback: "callback", viewing_slot: "viewing_slot" };
  return rows.filter((r) => r.conversation_id && !r.is_done).map((r) => ({ conv: r.conversation_id as string, at: r.created_at, kind: KIND_OF[String(r.event_type ?? "")] ?? String(r.event_type ?? "other"), dueAt: r.start_at, fulfilledAt: r.doneAt ?? null, name: r.customer_name }));
}
/** やることリストの末尾の段（on の時だけ出す・事実だけ） */
export function reminderSectionLines(dueSoon: ReadonlyArray<OpenPromise & { name?: string | null }>, weekend: ReadonlyArray<OpenPromise & { name?: string | null }>): string[] {
  const out: string[] = [];
  if (dueSoon.length) out.push("", `【期限が近い約束（これから24時間・${dueSoon.length}件）】`, ...dueSoon.map((p) => `・${p.name ?? "お客様"}さん ${dueSoonLine(p)}`));
  if (weekend.length) out.push("", `【週末にした約束（まだ・${weekend.length}件）】`, ...weekend.map((p) => `・${p.name ?? "お客様"}さん ${weekendLine(p)}`));
  return out;
}
