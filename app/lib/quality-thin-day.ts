// app/lib/quality-thin-day.ts — 書き手が動いたのに、その日の材料が線より少なくて書く行が無かった族に「材料の足りない日」の1行を残す（純関数・DB なし・LLM なし・import なし）
//
// 2027-01-02 作業員W2（統括役の頼み 01/02 16時台 B「image_fill が 12-29 から止まっている・同じ訳で黙って止まっている物差しを型で」・台帳 #2255）:
//   なぜ: 流れの点検の「物差しの族の止まり」（stall-detectors.familyStalls）は quality_daily に行がある日だけを「書かれた日」と数える。
//     書き手が毎日動いていても、その日の材料が線より少ないと1行も書かない書き手は、止まった書き手と見分けられない。
//     同じ形の偽の赤はこれで4回目（pro_search_miss・estimate 12/27 #1888・ext 01/01 #2190 ③・image_fill 01/02）。今までは見つかるたびに
//     CONDITIONAL_METRIC_FAMILIES へ手で足していた（赤が出てからの後追い・1件ずつ）。
//     image_fill の実物: 朝の1枚（self-improve）は 12/31・01/01・01/02 の朝も image-field-fill-daily を流し「画像の欄の埋まり（<日>・0欄）」と出していた。
//     材料は 12/30 お客様の画像 2・こちらの画像 1／12/31 0／01/01 お客様 4＝種類ごとに5枚未満（FILL_MIN_N）は書かない決まりで、3日とも1行も無かった。
//   理解の書面（CLAUDE.md 8）:
//     ① 形: 書き手の最後の手（quality_daily に書く前）の分かれ道＝書く行がある族はそのまま／書く行が無い族は <族>:_thin を1行。合流は流れの点検の族の止まり。
//     ② 前提: 前＝書き手が材料を読んで数えた（材料の数が分かる）。後＝族の止まりは _thin の日を「書き手は動いたが材料が足りない日」として別に数える・
//        朝の1枚などの読み手（LIKE '<族>:%'）は isThinDayMetric で外す・整理の点検の名前の数も外す。
//        例外＝書き手が落ちた・流れなかった（_thin も無い＝今まで通り止まり）／材料の元が止まった（_thin だけが族の待つ日数〔THIN_DAY_FAMILIES の maxThinDays・既定 THIN_DAY_MAX_DAYS〕を超えて続く＝止まり）。
//     ③ 入れ物: quality_daily の1行（value は null＝数えていない・n＝材料の数・detail に訳と線）。族は metric の「:」の前なので、族の名は変わらない。
//     ④ 言い直し（私の要約）: 「書き手が動いたのに材料が少なくて書かなかった日は、その事を1行残し、止まった書き手と見分ける。
//        材料の少ない日が1週間を超えて続いたら、材料の元が止まっていないかを赤で出す」。
//   同じ見方で1回数えた（01/02）: 同じ書き手の image_mismatch・image_reach（21日空く族）も、今のままだと 01/05 の分で「止まった」と赤になる所だった＝表に入れた。
//   置き場は app/lib（import の無い純関数）: cron の書き手（app/lib の *-server.ts）も台本も同じ1つを使えるように。
//   01/02 夜 作業員W2（#2255 の次・条件つきの表 CONDITIONAL_METRIC_FAMILIES の4族の書き手を _thin に移す）: pro_search_miss・pro_search_miss_weakest（cron search-audit-daily）・
//     estimate（audit-domain-close-metrics・今日の物件の地図があるのに見積の押下が0の日だけ）・ext（audit-ext-speed-daily）。待つ日数は条件つきの表と同じ。
//     条件つきの表は _thin の行がまだ無い間だけ効く（試験 quality-thin-day が、条件つきの表にあって下の表に無い族・日数の食い違いを止める）
// 試験: scripts/lib/__tests__/quality-thin-day.test.ts（書く側・読み手の外し・止まりの見分け・悪い形を止める自己点検）

/** metric の終わりの印（<族>:_thin） */
export const THIN_DAY_KEY = "_thin";
/** 材料の足りない日だけが続いてよい日数の既定（表の族は maxThinDays）。最後に本物の行を書いた日から、これ（条件つきの表の日数があれば大きい方）を超えたら止まり＝材料の元を確かめる */
export const THIN_DAY_MAX_DAYS = 7;

export const thinDayMetric = (family: string): string => `${family}:${THIN_DAY_KEY}`;
/** 材料の足りない日の1行か（読み手が欄に数えない・名前の数に入れない） */
export const isThinDayMetric = (metric: string): boolean => String(metric ?? "").endsWith(`:${THIN_DAY_KEY}`);
const familyOf = (metric: string) => String(metric ?? "").split(":")[0];

export type ThinDayRow = { day: string; metric: string; scope: "all"; value: null; n: number; source: string; detail: { why: string; min: number | null } };

/**
 * 書く行の無い族だけに _thin の1行（純関数）。families＝その書き手が持つ族の全部（書く行のある族には付けない）。
 *   悪い入力は止める: 族の名が空・「:」を含む・day が YYYY-MM-DD でない・source が空（どの書き手か分からない行は残さない）
 */
export function thinDayRowsFor(o: { families: readonly string[]; rows: ReadonlyArray<{ metric: string }>; day: string; source: string; inputN: number; min?: number | null; why: string }): ThinDayRow[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(o.day)) throw new Error(`thinDayRowsFor: day が日付でない（${o.day}）`);
  if (!o.source.trim()) throw new Error("thinDayRowsFor: source が空（書き手の名が要る）");
  for (const f of o.families) if (!f || f.includes(":")) throw new Error(`thinDayRowsFor: 族の名が正しくない（${f}）`);
  const has = new Set(o.rows.filter((r) => !isThinDayMetric(r.metric)).map((r) => familyOf(r.metric)));
  const n = Number.isFinite(o.inputN) ? Math.max(0, Math.round(o.inputN)) : 0;
  return [...new Set(o.families)].filter((f) => !has.has(f)).map((f) => ({ day: o.day, metric: thinDayMetric(f), scope: "all" as const, value: null, n, source: o.source, detail: { why: o.why, min: o.min ?? null } }));
}

/** 読み手の外し（純関数）: 材料の足りない日の行を除いた行と、除いた行があったか（「0欄」と「材料が足りない日」を分けて出すため） */
export function withoutThinDay<T extends { metric: string }>(rows: readonly T[]): { rows: T[]; thin: T[] } {
  const thin = rows.filter((r) => isThinDayMetric(r.metric));
  return { rows: rows.filter((r) => !isThinDayMetric(r.metric)), thin };
}

/** 材料の足りない日を書く族の1行。readers＝LIKE '<族>:%' で値を読む読み手（_thin を外す）・aliveReaders＝最後の日だけを見る読み手（_thin も「書き手が動いた」に数えてよい）・
 *  maxThinDays＝最後に本物の行を書いてから、材料の足りない日だけで待つ日数（超えたら材料の元の止まりとして赤） */
export type ThinDayFamily = { writer: string; readers: readonly string[]; aliveReaders: readonly string[]; maxThinDays: number; why: string };

/**
 * 材料の足りない日を書く族の表。自己点検（試験・thinDayRegistryProblems）がこの表でコードを読む:
 *   書き手は thinDayRowsFor にその族を渡している／値の読み手は isThinDayMetric か withoutThinDay で外している／LIKE '<族>:%' で読む所は全部どちらかの読み手に書いてある。
 *   新しく足す時: 書き手に thinDayRowsFor を入れ、LIKE で読む所を全部ここに書く（書かないと試験が止める）
 */
export const THIN_DAY_FAMILIES: Readonly<Record<string, ThinDayFamily>> = {
  // 本番の数（01/02）: 12/22〜12/29 は毎日（12/27 の日曜だけ抜け）・12/30〜01/01 は種類ごとに5枚に届かず3日とも行が無かった
  image_fill: { writer: "scripts/image-field-fill-daily.ts", readers: ["scripts/self-improve.ts"], aliveReaders: ["scripts/check-stale.ts"], maxThinDays: THIN_DAY_MAX_DAYS, why: "お客様の画像は種類ごと・こちらの画像は経路ごとに5枚未満（FILL_MIN_N）の日は書かない" },
  // 本番の数（01/02・45日の控え）: 12/08・12/10・12/31 の3日だけ（12/10→12/31 は21日空いた）。今のままだと 01/05 の分で「止まった」と赤になる所だった
  image_mismatch: { writer: "scripts/image-field-fill-daily.ts", readers: [], aliveReaders: [], maxThinDays: 30, why: "その日にカウンターキッチンを画像で読んだ物件の行が0なら書かない" },
  image_reach: { writer: "scripts/image-field-fill-daily.ts", readers: [], aliveReaders: [], maxThinDays: 30, why: "その日にカウンターキッチンを希望して文字の札では分からない物件の行が0なら書かない" },
  // 01/02 夜（#2255 の次）: 前は条件つきの表（stall-detectors の CONDITIONAL_METRIC_FAMILIES）に手で足していた4族。待つ日数は同じ。
  //   本番の数（quality_daily・12/10 から 01/02 の夕方まで）: pro_search_miss と _weakest は 15日（12/31 まで・行の無い日 12/18・19・21・22・24・25・29）・
  //   estimate は 4日（12/23 が最後・01/01 の晩の物件の地図に見積の押下 0）・ext は 5日（12/23・27・28・31・01/01）
  pro_search_miss: { writer: "app/lib/search-miss-daily-server.ts", readers: [], aliveReaders: [], maxThinDays: 7, why: "前の日の物件検索が0回なら書かない（cron search-audit-daily・SEARCH_MISS_DAILY）" },
  pro_search_miss_weakest: { writer: "app/lib/search-miss-daily-server.ts", readers: ["app/lib/search-miss-daily-server.ts", "scripts/search-miss-exam-candidates.ts", "scripts/self-improve.ts"], aliveReaders: [], maxThinDays: 7, why: "前の日の物件検索が0回なら書かない（cron search-audit-daily・SEARCH_MISS_DAILY）" },
  estimate: { writer: "scripts/audit-domain-close-metrics.ts", readers: [], aliveReaders: [], maxThinDays: 14, why: "竹内さんが物件を押した見積書の AIX が14日の窓に0なら書かない（audit-property-map --prod → audit-domain-close-metrics）" },
  ext: { writer: "scripts/audit-ext-speed-daily.ts", readers: [], aliveReaders: [], maxThinDays: 7, why: "その日に拡張の送信の秒（search_audits の dl:one_send_ms）が0なら書かない（audit-ext-speed-daily・毎朝の自己改善）" },
};

const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * 表とコードの食い違い（純関数・自己点検）。files＝app/・scripts/ の .ts（試験の外）の道と中身。空の配列＝食い違い無し。
 *   ① 族の名が正しくない・待つ日数が 1〜45 でない ② 書き手の文が無い・書き手が thinDayRowsFor にその族を渡していない
 *   ③ 値の読み手が _thin を外していない（isThinDayMetric／withoutThinDay が無い）・表の読み手がその族を LIKE で読んでいない（表が古い）
 *   ④ LIKE '<族>:%' で読むのに、表のどちらの読み手にも書いていない所がある（外し忘れの読み手が増えた）
 */
export function thinDayRegistryProblems(families: Readonly<Record<string, ThinDayFamily>>, files: ReadonlyArray<{ path: string; src: string }>): string[] {
  const out: string[] = [];
  const byPath = new Map(files.map((f) => [f.path, f.src]));
  const self = "app/lib/quality-thin-day.ts";
  for (const [fam, x] of Object.entries(families)) {
    if (!/^[A-Za-z0-9_-]+$/.test(fam)) { out.push(`① 族の名が正しくない: ${fam}`); continue; }
    if (!(Number.isInteger(x.maxThinDays) && x.maxThinDays >= 1 && x.maxThinDays <= 45)) out.push(`① ${fam}: 待つ日数が 1〜45 でない（${x.maxThinDays}）`);
    const likeRe = new RegExp(`["'\`]${escRe(fam)}:%["'\`]`);
    const w = byPath.get(x.writer);
    if (w == null) out.push(`② ${fam}: 書き手 ${x.writer} が無い`);
    else if (!new RegExp(`thinDayRowsFor\\(\\{\\s*families:\\s*\\[[^\\]]*["'\`]${escRe(fam)}["'\`]`).test(w)) out.push(`② ${fam}: 書き手 ${x.writer} が thinDayRowsFor にこの族を渡していない`);
    for (const r of x.readers) {
      const src = byPath.get(r);
      if (src == null) { out.push(`③ ${fam}: 読み手 ${r} が無い`); continue; }
      if (!likeRe.test(src)) out.push(`③ ${fam}: 読み手 ${r} はこの族を LIKE で読んでいない（表が古い）`);
      if (!/\b(?:isThinDayMetric|withoutThinDay)\(/.test(src)) out.push(`③ ${fam}: 読み手 ${r} が材料の足りない日の行を外していない`);
    }
    for (const r of x.aliveReaders) {
      const src = byPath.get(r);
      if (src == null) out.push(`③ ${fam}: 最後の日の読み手 ${r} が無い`);
      else if (!likeRe.test(src)) out.push(`③ ${fam}: 最後の日の読み手 ${r} はこの族を LIKE で読んでいない（表が古い）`);
    }
    const listed = new Set([x.writer, self, ...x.readers, ...x.aliveReaders]);
    for (const f of files) if (!listed.has(f.path) && likeRe.test(f.src)) out.push(`④ ${fam}: ${f.path} が LIKE '${fam}:%' で読むのに表の読み手に無い（_thin を外すか、最後の日だけなら aliveReaders へ）`);
  }
  return out;
}
