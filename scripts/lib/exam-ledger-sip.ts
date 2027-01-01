// 2026-11-21 作業員H（統括役の頼み・G の #448 の比べ）: 試験の写しの「送った資料の読み」（sent_image_properties）の行の選び方と除き方。
//   G が本番に過去の 190行（source=aix_log:<種類>・created_at は元の送信の時刻）を足した。SENT_IMAGE_AIX_ATTRIBUTE は送信（send-line-message）の中だけで動く
//   ＝試験でスイッチを on にしても何も変わらない。測るのは「足した行がブレインに届いて答えが変わるか」＝同じ写しで、前は G の行を除き・今は含める。
//   - EXAM_LEDGER_SIP_EXCLUDE=aix_log（, 区切り・source の頭）: 借りた会話に入れる時に、その source の行を除く（前・今の両方に効く）
//   - EXAM_LEDGER_SIP_BASE_EXCLUDE=aix_log: 前（main の子）だけに EXAM_LEDGER_SIP_EXCLUDE を渡す（今は含める）＝1本の依頼で「除いた写し／含めた写し」を比べる
//   - 写しを作る時の上限（40行）: aix_log の行が入ると古い行が押し出される（q057 系で 1〜2行）＝前と今で他の行まで違ってしまう。
//     → 写しは「aix_log 以外の新しい 40行」＋「その範囲の aix_log の行」にする（除いた時に前と今の他の行が同じになる）
export type SipLedgerRow = { ago: number; row: Record<string, unknown> };

/** 除く source の頭（空＝除かない） */
export function sipExcludePrefixes(v: string | undefined): string[] {
  return String(v ?? "").split(",").map((s) => s.trim()).filter(Boolean);
}

/** source がどれかの頭で始まるか（"aix_log" は "aix_log:property_check_result" に当たる） */
export function sipSourceExcluded(source: unknown, prefixes: string[]): boolean {
  if (!prefixes.length || typeof source !== "string") return false;
  return prefixes.some((p) => source === p || source.startsWith(`${p}:`) || (p.endsWith(":") && source.startsWith(p)));
}

/** 借りた会話に入れる前に除く */
export function filterSipRows<T extends SipLedgerRow>(rows: T[], prefixes: string[]): { kept: T[]; dropped: number } {
  const kept = rows.filter((r) => !sipSourceExcluded(r.row.source, prefixes));
  return { kept, dropped: rows.length - kept.length };
}

/** 新しい順の行から写しを選ぶ: 頭に当たらない行は limit まで・頭に当たる行（後から足した行）は、選んだ他の行の範囲（一番古い行より新しい）なら全部 */
export function pickSipRowsDesc<T extends Record<string, unknown>>(rowsDesc: T[], limit: number, extraPrefixes: string[], timeCol = "created_at"): T[] {
  const base: T[] = [];
  for (const r of rowsDesc) { if (!sipSourceExcluded(r.source, extraPrefixes)) { if (base.length < limit) base.push(r); } }
  const full = base.length < limit; // 他の行が上限に届かない＝古い方まで全部入っている
  const oldest = base.length ? Date.parse(String(base[base.length - 1][timeCol])) : -Infinity;
  return rowsDesc.filter((r) => base.includes(r) || (sipSourceExcluded(r.source, extraPrefixes) && (full || Date.parse(String(r[timeCol])) >= oldest)));
}

// 2027-01-02 作業員W1（台帳 #2256 の子・統括役 01/02 03時台・KB f1083025・8e23e1eb「試験は問題にその番の時点の材料の写しを持たせて測る」）:
//   EXAM_LEDGER_SIP=on で写しを作ると、後で埋めた読み（backfill）の時刻だけが消えて中身（facts）が写しに残っていた＝その番の時点に無かった読みの漏れ。
//   写しの選び方を1つにする（brain-exam-add.ledgerSnapshot の SIP の道と、今ある問題に足す口 exam-sip-fill の両方がこれを使う）:
//     ① created_at が番の時刻（at）以前 ② 後から足した行（source が除く頭・既定 aix_log）は入れない
//     ③ 後で埋めた行（backfill・backfill_vision・backfill_matched・sent_properties）は読みの時刻が正解の時刻（goldAt）以前の時だけ（読みの時刻＝行のできた時刻）
//     ④ 新しい方から limit 行（同じ時刻は image_url の順） ⑤ 読みの時刻が正解の時刻より後（または無い）の行は facts を空にする（送った事実だけ）
//   aix_log を写しに入れないので、前の「除いた写し／含めた写し」の比べ（EXAM_LEDGER_SIP_BASE_EXCLUDE）は、これから作る写しでは同じになる（今ある写しは変えない）
export const SIP_ASOF_EXCLUDE_DEFAULT: readonly string[] = ["aix_log"];
export const SIP_LATE_FILLED_RE = /^(?:backfill(?:_[a-z]+)?|sent_properties)(?::|$)/;
export type SipAsOfStats = { seen: number; afterAt: number; excluded: number; lateNotYet: number; overLimit: number; factsHidden: number };
const msOf = (v: unknown) => (typeof v === "string" && v ? Date.parse(v) : NaN);
/** その番の時点の写しに入れる行（新しい順・行は写し＝元の行を変えない） */
export function pickSipRowsAsOfDesc<T extends Record<string, unknown>>(
  rows: ReadonlyArray<T>,
  o: { at: string | number; goldAt?: string | number | null; limit: number; exclude?: readonly string[]; timeCol?: string },
): { rows: T[]; stats: SipAsOfStats } {
  const atMs = typeof o.at === "number" ? o.at : Date.parse(o.at);
  const g = o.goldAt == null ? NaN : typeof o.goldAt === "number" ? o.goldAt : Date.parse(o.goldAt);
  const goldMs = Number.isFinite(g) && g >= atMs ? g : atMs; // 正解の時刻が分からない時は番の時刻（その後の読みは全部空）
  const col = o.timeCol ?? "created_at";
  const exclude = [...(o.exclude ?? SIP_ASOF_EXCLUDE_DEFAULT)];
  const st: SipAsOfStats = { seen: rows.length, afterAt: 0, excluded: 0, lateNotYet: 0, overLimit: 0, factsHidden: 0 };
  const keep: T[] = [];
  for (const r of rows) {
    if (!(msOf(r[col]) <= atMs)) { st.afterAt++; continue; }
    if (sipSourceExcluded(r.source, exclude)) { st.excluded++; continue; }
    if (typeof r.source === "string" && SIP_LATE_FILLED_RE.test(r.source) && !(msOf(r.facts_read_at) <= goldMs)) { st.lateNotYet++; continue; }
    keep.push(r);
  }
  keep.sort((a, b) => msOf(b[col]) - msOf(a[col]) || String(a.image_url ?? "").localeCompare(String(b.image_url ?? "")));
  st.overLimit = Math.max(0, keep.length - o.limit);
  const out = keep.slice(0, o.limit).map((r) => {
    if (r.facts == null || msOf(r.facts_read_at) <= goldMs) return r; // 読みの時刻が無い・正解より後＝その時点では読めていない
    st.factsHidden++;
    return { ...r, facts: null } as T;
  });
  return { rows: out, stats: st };
}
/** 自己点検: 写しの行で、正解の時刻より後の読みの中身が残っている物（元の行と image_url で照らす・元に無い行も漏れに数える）。0 でなければ写しを作らない */
export function sipAsOfLeaks(raw: ReadonlyArray<Record<string, unknown>>, copy: ReadonlyArray<Record<string, unknown>>, at: string | number, goldAt?: string | number | null): string[] {
  const atMs = typeof at === "number" ? at : Date.parse(at);
  const g = goldAt == null ? NaN : typeof goldAt === "number" ? goldAt : Date.parse(goldAt);
  const goldMs = Number.isFinite(g) && g >= atMs ? g : atMs;
  const byUrl = new Map(raw.map((r) => [String(r.image_url ?? ""), r]));
  const out: string[] = [];
  for (const c of copy) {
    if (c.facts == null) continue;
    const r = byUrl.get(String(c.image_url ?? ""));
    if (!r || !(msOf(r.facts_read_at) <= goldMs)) out.push(String(c.image_url ?? "(url なし)"));
  }
  return out;
}

/** 前（main の子）に渡す除き（EXAM_LEDGER_SIP_BASE_EXCLUDE）。無ければ null */
export function sipBaseExcludeOf(env: Record<string, string | undefined>): string | null {
  const v = sipExcludePrefixes(env.EXAM_LEDGER_SIP_BASE_EXCLUDE).join(",");
  return v || null;
}

/** 借りた会話に入れる時の image_url（主キー）: 「元の URL#exam-<会話の頭8字>」。読む側（equipment-answer-server の readSheetEquipText）は #exam- を外して元の URL で引く */
export function examSipImageUrl(url: unknown, conv: string): unknown {
  if (typeof url !== "string" || !url) return url;
  return `${url.replace(/#exam-[\w-]+$/, "")}#exam-${conv.slice(0, 8)}`;
}
