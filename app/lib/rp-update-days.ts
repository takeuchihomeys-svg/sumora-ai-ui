// app/lib/rp-update-days.ts
// リアプロの「更新日」（N日以内）をお客様ごとに1つに決める純関数（DB 依存なし・画面からも使える）。
//
// 2026-09-25 竹内「更新日も拡張ツールと連動」:
//   拡張（popup.js の preloadAdjForm）は「アプリで上書きした値（rp_update_days）→ 無ければ前回そのお客様に物件を出した日
//   （送った日と確認した日の新しい方・JST の日付）から 1/3/7/14」で決めている。
//   ウェブ（app/page.tsx・app/customers/page.tsx の calcRpUpdateDays）は「送った日だけ・時刻の差」で数えていたので、
//   確認だけの人は空（すべて表示）になり、朝の送信は1日ずれることがあった → ここに1本化して同じ値にする。
//
// 拡張の写し: chrome-extension/rp-update-days.js（self.AxlxRpUpdateDays）。テスト（app/lib/__tests__/rp-update-days.test.ts）で
//   2つが一字一句同じ答えを返すことを確かめる（直したら両方直す＝四者同名）。
import { lastPropertyTouchAt, rpUpdateDaysFor } from "./auto-search-schedule";

/** 更新日を決めるのに使う列だけ */
export type RpUpdateDaysCustomer = {
  /** アプリ・拡張で手で決めた値（1/3/7/14）。null＝自動 */
  rp_update_days?: number | null;
  /** 2026-10-06 v2.5.76 ITANDI の手の指定（リアプロとは別の列）。null＝自動 */
  itandi_update_days?: number | null;
  last_property_sent_at?: string | null;
  property_viewed_at?: string | null;
};

/** 選べる値（拡張の select・ウェブの切替と同じ） */
export const RP_UPDATE_DAYS_CHOICES = [1, 3, 7, 14] as const;

/** 手で決めた値か（1 以上の数だけ。0・負・NaN は「決めていない」＝拡張の `if (c.rp_update_days)` と同じ線） */
export function manualRpUpdateDays(c: RpUpdateDaysCustomer | null | undefined): number | null {
  const v = c?.rp_update_days;
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null;
}

/** 自動の値: 前回そのお客様に物件を出した日（送った日と確認した日の新しい方）から 1/3/7/14。初めては null（絞らない） */
export function autoRpUpdateDays(c: RpUpdateDaysCustomer | null | undefined, nowMs: number = Date.now()): number | null {
  if (!c) return null;
  return rpUpdateDaysFor(lastPropertyTouchAt({ last_property_sent_at: c.last_property_sent_at ?? null, property_viewed_at: c.property_viewed_at ?? null }), nowMs);
}

/** 実際に使う更新日: 手で決めた値 → 無ければ自動（拡張の preloadAdjForm と同じ順） */
export function effectiveRpUpdateDays(c: RpUpdateDaysCustomer | null | undefined, nowMs: number = Date.now()): number | null {
  return manualRpUpdateDays(c) ?? autoRpUpdateDays(c, nowMs);
}

/**
 * 2026-11-10 ITANDI で実際に使う更新日: ITANDI の手の指定（itandi_update_days）→ 無ければ自動（リアプロと同じ・前回物件を出した日から）。
 *   リアプロの手の指定は使わない（拡張 site-update-days.js manualFor と同じ線）。サーバーの一括検索・自動便の payload.itandi_update_days に使う
 */
export function effectiveItandiUpdateDays(c: RpUpdateDaysCustomer | null | undefined, nowMs: number = Date.now()): number | null {
  if (!c) return null;
  return manualRpUpdateDays({ rp_update_days: c.itandi_update_days ?? null }) ?? autoRpUpdateDays(c, nowMs);
}

// ─── 条件が変わった後の最初の検索は 14日以内（COND_CHANGE_UPDATE_14・既定 off） ─────────────────────
// 2026-12-20 竹内さん（KB 300dd028・P1）「条件変わったお客さんも更新日一日以内で検索してしまうようになっており
//   条件変わったら14日以内の物件で新条件で検索できるようにする　そうじゃないとちゃんと新条件の物件検索できないので」:
//   お客様の条件が変わった後の最初の検索（次に物件を送る・確認するまで）は更新日を 14日以内にする。
//   前回物件を出した日から決める自動の値（1/3/7）や、午後の便の「全員1日」より優先する。手で決めた値があればそちらを優先する。
//   実例 a985726c: 12/20 10:46 に送付 → 17:08 に家賃の上限を変更 → 17:59 の一括（bulk_manual）が送付日から「1日以内」で検索した。
// 既存の effectiveRpUpdateDays の答えは変えない（拡張の写し rp-update-days.js と四者同名の試験があるため）。使う側でこの関数を包む。

/** 条件が変わった後の最初の検索の更新日 */
export const COND_CHANGE_UPDATE_DAYS = 14;

/**
 * 条件の変更として数えない欄（property_condition_history.changed_field）。
 *   status は条件ではない・move_in_time と initial_cost_limit は検索の欄に入れない（拡張は表示だけ）。
 *   other_requests・preferences・ng_points は拡張が検索の欄（ペット・広さ・敷礼なし・エリア）を読むので数える。
 */
export const COND_CHANGE_IGNORED_FIELDS: ReadonlyArray<string> = ["status", "move_in_time", "initial_cost_limit"];

/** その changed_field を「検索の条件の変更」として数えるか（空・読めない欄名は数える＝漏れない側） */
export function isSearchConditionField(field: string | null | undefined): boolean {
  const f = String(field ?? "").trim();
  return !COND_CHANGE_IGNORED_FIELDS.includes(f);
}

/**
 * 条件の最後の変更が、最後に物件を出した日（送信と確認の新しい方）より後か。
 *   物件を出した記録が無い（初めて・RESET_ON_CONDITION_CHANGE で送付日を消した）時は、変更があれば true。
 *   変更の時刻が無い・読めない時は false（今までの決まり）。
 */
export function conditionChangedSinceTouch(
  c: Pick<RpUpdateDaysCustomer, "last_property_sent_at" | "property_viewed_at"> | null | undefined,
  conditionChangedAt: string | null | undefined,
): boolean {
  const ch = conditionChangedAt ? Date.parse(conditionChangedAt) : NaN;
  if (!Number.isFinite(ch)) return false;
  const touch = c ? lastPropertyTouchAt({ last_property_sent_at: c.last_property_sent_at ?? null, property_viewed_at: c.property_viewed_at ?? null }) : null;
  const t = touch ? Date.parse(touch) : NaN;
  return !Number.isFinite(t) || ch > t;
}

/**
 * 元の値（今までの決まりで出た値: 自動 1/3/7/14・午後の便の 1・計画の値）を、条件が変わった後なら 14 にする。
 *   条件が変わった後で manualDays（手で決めた値）があればそれを返す。条件が変わっていなければ元の値のまま。
 *   applied＝14 に置き換えたか（止める線を作らない・記録の印）。
 */
export function condChangeBaseDays(i: {
  baseDays: number | null;
  manualDays: number | null | undefined;
  customer: Pick<RpUpdateDaysCustomer, "last_property_sent_at" | "property_viewed_at"> | null | undefined;
  conditionChangedAt: string | null | undefined;
}): { days: number | null; applied: boolean } {
  // 条件が変わっていない時は元の値のまま（午後の便の 1 等・今までの決まりを変えない）
  if (!conditionChangedSinceTouch(i.customer, i.conditionChangedAt)) return { days: i.baseDays, applied: false };
  const manual = typeof i.manualDays === "number" && Number.isFinite(i.manualDays) && i.manualDays > 0 ? i.manualDays : null;
  if (manual != null) return { days: manual, applied: false };
  return { days: COND_CHANGE_UPDATE_DAYS, applied: true };
}

/** 条件の変更の時刻を持つ行（/api/property-customers の condition_changed_at） */
export type CondChangeCustomer = RpUpdateDaysCustomer & { condition_changed_at?: string | null };

/** リアプロ: 手で決めた値 → 条件が変わった後なら 14 → 自動（effectiveRpUpdateDays と同じ） */
export function effectiveRpUpdateDaysWithCondChange(c: CondChangeCustomer | null | undefined, nowMs: number = Date.now()): number | null {
  return manualRpUpdateDays(c) ?? condChangeBaseDays({ baseDays: autoRpUpdateDays(c, nowMs), manualDays: null, customer: c, conditionChangedAt: c?.condition_changed_at }).days;
}

/** ITANDI: ITANDI の手の指定 → 条件が変わった後なら 14 → 自動（effectiveItandiUpdateDays と同じ） */
export function effectiveItandiUpdateDaysWithCondChange(c: CondChangeCustomer | null | undefined, nowMs: number = Date.now()): number | null {
  return manualRpUpdateDays({ rp_update_days: c?.itandi_update_days ?? null }) ?? condChangeBaseDays({ baseDays: autoRpUpdateDays(c, nowMs), manualDays: null, customer: c, conditionChangedAt: c?.condition_changed_at }).days;
}
