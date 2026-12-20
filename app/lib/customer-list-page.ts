// app/lib/customer-list-page.ts — 拡張のお客様一覧（/api/property-customers?view=list）を「最新順＋さらに見る（＋50人）」で返す（純関数）
//
// 2026-12-20 作業員W2（竹内さんの答え「これ最新順にして下にも展開できるか　例えば更に見るなどの部分おしたらら＋５０人見えるなど
//   通常５０人でそこから押すごとにてんかいされていく」）:
//   今の一覧は status≠merged の全員（454人・約537KB・人数に比例して重くなる）を毎回返している。
//   新しい呼び方（offset を付けた時だけ）: ?view=list&limit=50&offset=0 → { rows, total, offset, limit, next_offset, has_more, order }
//     並びは「最後に動きのあった順」＝ お客様の行の updated_at・結んだ会話（自分か親）の updated_at・物件検索の印（24時間）の一番新しい時刻。
//   ⚠ 今の呼び方は変えない: 引数なし＝全員の配列／limit だけ＝最新 N 人＋印の人の配列（list_head・拡張が先に出す仮の一覧）。
//     拡張の直し（Cursor・AUTO_MODE_HANDOFF.md）が入るまで、今の拡張はそのまま動く。

export const LIST_PAGE_DEFAULT = 50;
export const LIST_PAGE_MAX = 200;

/** ページの呼び方か（offset があれば・無ければ今まで通り）。limit は 1〜200・既定 50・offset は 0 以上 */
export function parseListPage(sp: { get(k: string): string | null }): { limit: number; offset: number } | null {
  const rawOff = sp.get("offset");
  if (rawOff === null || rawOff === "") return null;
  const off = Math.floor(Number(rawOff));
  const lim = Math.floor(Number(sp.get("limit")));
  return {
    offset: Number.isFinite(off) && off > 0 ? off : 0,
    limit: Number.isFinite(lim) && lim > 0 ? Math.min(LIST_PAGE_MAX, lim) : LIST_PAGE_DEFAULT,
  };
}

function ms(v: unknown): number {
  const t = Date.parse(String(v ?? ""));
  return Number.isFinite(t) ? t : 0;
}

export type ActivityRow = { id: string; updated_at?: string | null; parent_customer_id?: string | null };

/** 最後に動きのあった時刻（ms）。会話は自分の id か親の id で結ぶ */
export function lastActivityMs(r: ActivityRow, convAt: ReadonlyMap<string, string | null | undefined>, focusAt: ReadonlyMap<string, string | null | undefined>): number {
  return Math.max(
    ms(r.updated_at),
    ms(convAt.get(r.id)),
    r.parent_customer_id ? ms(convAt.get(r.parent_customer_id)) : 0,
    ms(focusAt.get(r.id)),
  );
}

/** 会話の行から「お客様 id → 一番新しい会話の updated_at」 */
export function convLatestMap(rows: ReadonlyArray<{ property_customer_id?: string | null; updated_at?: string | null }>): Map<string, string> {
  const m = new Map<string, string>();
  for (const r of rows) {
    const k = r.property_customer_id;
    if (!k || !r.updated_at) continue;
    const prev = m.get(k);
    if (!prev || ms(r.updated_at) > ms(prev)) m.set(k, r.updated_at);
  }
  return m;
}

/** 最新順に並べた id（同じ時刻は id で並べる＝ページの境目で揺れない） */
export function orderIdsByActivity(rows: ReadonlyArray<ActivityRow>, convAt: ReadonlyMap<string, string | null | undefined>, focusAt: ReadonlyMap<string, string | null | undefined>): string[] {
  return rows
    .map((r) => ({ id: r.id, t: lastActivityMs(r, convAt, focusAt) }))
    .sort((a, b) => (b.t - a.t) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((x) => x.id);
}

/** ページを切る（total・has_more・next_offset 付き） */
export function slicePage(ids: ReadonlyArray<string>, page: { limit: number; offset: number }): { ids: string[]; total: number; has_more: boolean; next_offset: number | null } {
  const total = ids.length;
  const part = ids.slice(page.offset, page.offset + page.limit);
  const end = page.offset + part.length;
  const has_more = end < total;
  return { ids: part, total, has_more, next_offset: has_more ? end : null };
}

// 2026-12-20 作業員W2（指示書 brief_stall_loop_lost の4・CUSTOMER_ID_CONV_NARROW 既定 off）: ?id= の1人の時、会話を全部読まずにその人と親の分だけ読む。
//   1回目は本人の id で（カードと並べて読む）、親（parent_customer_id）がいれば親の分を2回目で足す。読む会話の組は今の結び方（本人 → 親）と同じ＝応答の形は変わらない
export function parentConvIdsToFetch(rows: ReadonlyArray<{ id: string; parent_customer_id?: string | null }>, fetched: ReadonlyArray<string>): string[] {
  const have = new Set(fetched);
  const out: string[] = [];
  for (const r of rows) {
    const p = r.parent_customer_id;
    if (p && !have.has(p) && !out.includes(p)) out.push(p);
  }
  return out;
}
