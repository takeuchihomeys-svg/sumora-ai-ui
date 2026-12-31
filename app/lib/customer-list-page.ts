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

// ─── 2026-12-23 作業員W2（台帳 #1481・竹内さん「他に何か改善できるとこあるんやったら、ちゃんと土台整えて改善する」「質が悪くなったりしたら一番あかん」）
//   ?view=list&limit=50&offset=N の読みの並べ方（LIST_PAGE_PARALLEL・既定 off）。本番の実測: 2.7〜3.3秒。関数は米国東部・DB はシンガポールで1回の往復が遠く、
//   今の読みは順番に5回（印 → [全員の並び・全会話] → 列の確かめ → 50人の全列 → 50人の会話）。
//   on: ① 印・全員の並び・全会話の並び・列の確かめを同時に ② 50人の全列と50人の会話を同時に（会話の id は並びの行の id と parent_customer_id から）。
//       全列の行から作る会話の id の組（off が読む組）が並びの行から作った組と1つでも違う（親が変わった・行が消えた）時だけ、off と同じ組・同じ順で会話をもう1回読む。
//       ＝会話の問いはいつも off と同じ id の並び（同じお客様に会話が2本以上ある時、route の convMap は後の行が勝ち、toAccountsMap は読んだ順に並べる。
//         違う組の問いの答えを混ぜると並びが off と変わりうるので混ぜない・統括役 12/23 の点検）。
//   読む口（DB）は呼ぶ側が渡す＝この関数は DB を知らない（試験は偽の DB で順番と結果を見る）。
export type ListPageError = { message: string };
export type ListPageFocusRow = { property_customer_id: string; requested_at: string };
export type ListPageConvIdxRow = { property_customer_id?: string | null; updated_at?: string | null };
export type ListPageRowLike = { id: string; parent_customer_id?: string | null };
export type ListPageDb<P extends ListPageRowLike, C extends { property_customer_id?: string | null }, F extends ListPageFocusRow> = {
  focus: () => PromiseLike<F[]>;
  index: () => PromiseLike<{ data: ActivityRow[] | null; error: ListPageError | null }>;
  convIndex: () => PromiseLike<{ data: ListPageConvIdxRow[] | null }>;
  columns: () => PromiseLike<string>;
  full: (cols: string, ids: string[]) => PromiseLike<{ data: P[] | null; error: ListPageError | null }>;
  conv: (customerIds: string[]) => PromiseLike<{ data: C[] | null }>;
};
export type ListPageLoaded<P, C, F> = {
  ok: true;
  focusRows: F[];
  convAt: Map<string, string>;
  focusAt: Map<string, string>;
  cut: ReturnType<typeof slicePage>;
  rows: P[];
  convData: C[];
  /** 順番に待った DB の回数（同時に読んだ物は1回） */
  rounds: number;
  /** on の時に会話の id の組が並びから変わっていて off と同じ組で読み直した回数（0 か 1・off は 0） */
  reread: number;
};

/** お客様の行から会話を読む id（自分の id と親・重なりなし・行の順）。off の読みと同じ作り */
export function convIdsOfRows(rows: ReadonlyArray<{ id: string; parent_customer_id?: string | null }>): string[] {
  return [...new Set(rows.flatMap((r) => [r.id, r.parent_customer_id].filter((x): x is string => !!x)))];
}

/** 2つの id の並びが同じか（順も） */
export function sameIdList(a: ReadonlyArray<string>, b: ReadonlyArray<string>): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

/** 一覧の1ページの読み（off＝今までの順番・on＝同時に）。どちらも返す中身は同じ */
export async function loadListPage<P extends ListPageRowLike, C extends { property_customer_id?: string | null }, F extends ListPageFocusRow>(
  db: ListPageDb<P, C, F>, page: { limit: number; offset: number }, parallel: boolean,
): Promise<ListPageLoaded<P, C, F> | { ok: false; error: string }> {
  let rounds = 0;
  let focusRows: F[], idxRes: { data: ActivityRow[] | null; error: ListPageError | null }, convIdxRes: { data: ListPageConvIdxRow[] | null }, cols: string | null = null;
  if (parallel) {
    [focusRows, idxRes, convIdxRes, cols] = await Promise.all([db.focus(), db.index(), db.convIndex(), db.columns()]);
    rounds++;
  } else {
    focusRows = await db.focus(); rounds++;
    [idxRes, convIdxRes] = await Promise.all([db.index(), db.convIndex()]); rounds++;
  }
  if (idxRes.error) return { ok: false, error: idxRes.error.message };
  const idx = idxRes.data ?? [];
  const convAt = convLatestMap(convIdxRes.data ?? []);
  const focusAt = new Map(focusRows.map((f) => [f.property_customer_id, f.requested_at] as const));
  const cut = slicePage(orderIdsByActivity(idx, convAt, focusAt), page);
  const pickRows = (full: P[] | null): P[] => {
    const byId = new Map((full ?? []).map((r) => [r.id, r]));
    return cut.ids.map((id) => byId.get(id)).filter((r): r is P => !!r);
  };
  let rows: P[] = [];
  let convData: C[] = [];
  let reread = 0;
  if (!parallel) {
    if (cut.ids.length) {
      cols = await db.columns(); rounds++;
      const { data: full, error: e2 } = await db.full(cols, cut.ids); rounds++;
      if (e2) return { ok: false, error: e2.message };
      rows = pickRows(full);
    }
    const convIds = convIdsOfRows(rows);
    if (convIds.length) { convData = (await db.conv(convIds)).data ?? []; rounds++; }
  } else if (cut.ids.length) {
    const idxById = new Map(idx.map((r) => [r.id, r]));
    const preIds = convIdsOfRows(cut.ids.map((id) => idxById.get(id) ?? { id }));
    const [fullRes, convRes] = await Promise.all([db.full(cols as string, cut.ids), db.conv(preIds)]);
    rounds++;
    if (fullRes.error) return { ok: false, error: fullRes.error.message };
    rows = pickRows(fullRes.data);
    const want = convIdsOfRows(rows);
    if (sameIdList(want, preIds)) convData = convRes.data ?? [];
    else {
      if (want.length) { convData = (await db.conv(want)).data ?? []; rounds++; }
      reread = 1;
    }
  }
  return { ok: true, focusRows, convAt, focusAt, cut, rows, convData, rounds, reread };
}
