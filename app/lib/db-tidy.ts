// app/lib/db-tidy.ts — DB の整理整頓の物差し（純関数だけ・DB は scripts/audit-db-tidy.ts が読む）
//
// 2026-12-26 統括役（竹内さん 12/26 1時「このデータベースのところのちゃんと整理整頓っていうところもちゃんとするように。
//   ぐちゃぐちゃやったら意味ないというか質悪いし、把握できていないようになるから、そこもちゃんと土台として強化お願いね」・KB 80941503・柱9 #1785・#1784）。
//   ぐちゃぐちゃだと、大事な行が埋もれて忘れ（把握できない）、ブレインに渡る今の決まりが薄まり（質が落ちる）、同じ事を別々に作って途中で放棄する。
//   毎朝ここの数を quality_daily の tidy:* に書き、線を越えた物を赤にして始めの表示と朝の報告に出す（崩れたらすぐ分かるように）。
//
// 物差しの名前（辞書・quality_daily の metric・scope は all）:
//   tidy:ledger_open           台帳の開いている行（done・dropped 以外）
//   tidy:ledger_owner_open     そのうち竹内さんの頼み（owner_request・meeting）
//   tidy:ledger_found_gap_open そのうち自動で見つけた穴（found_gap）＝型ごとに1行に束ねる相手
//   tidy:ledger_built_off_open そのうち作ったまま off（built_off）
//   tidy:ledger_dup_pairs      題の頭60字が似た組（文字の3つ組の近さ 0.55 超・pg_trgm の similarity に近い形）
//   tidy:ledger_old_owner      持ち主が今の人（CURRENT_OWNERS）でない・空
//   tidy:ledger_stale14        14日進んでいない（本当に進んだ時刻 progress_at か作った時刻の新しい方が14日より前・注記の更新は数えない）
//   tidy:ledger_area_unknown7  直近7日に足した行の分野の欄が辞書（app/lib/ledger-area-dict.ts）に無い名前（線 0・#1886 ③・済み・落とした行も入れる）
//   tidy:ledger_area_empty7    直近7日に足した行の分野が空か種類の名前（土台・その他 等＝分野でない）（線 0・#1886 ③）
//   tidy:ledger_area_alias7    直近7日に足した行のうち言い換え（brain 等）で書かれた数（赤にしない・書く台本を辞書に通すと 0 に向かう＝#1886 ②）
//   tidy:kb_current / kb_p0 / kb_p1_share（%）/ kb_new7   設計知見の現行の行・P0 の数・P1 の割合・7日で増えた行
//   tidy:metric_names / metric_stale7 / metric_tiny       物差しの名前の数・7日書かれていない名前・2回以下しか書かれていない名前
//   tidy:worklog_open / worklog_open14                    途中経過の続きのある作業（最後の状態が done・stopped でない）・そのうち最後の行が14日より前
//   tidy:owner_questions_open                             竹内さんへの開いている問い
//   tidy:red                                              線を越えた物の数（detail に中身・試験の赤も入る）
//   tidy:exam_*                                           試験の整理（正解の見直し待ち＝退役の見張り #1623 の結果を読むだけ・同じ番の重なり・結果と台帳のつながり）＝名前と線は app/lib/exam-tidy.ts（#1787）

/** 今いる持ち主（12/26 時点・作業員を替えたらここを直す＝静的な名簿） */
export const CURRENT_OWNERS = ["作業員W1", "作業員W2", "統括役"] as const;

export type TidyCounts = {
  ledgerOpen: number;
  ledgerOwnerOpen: number;
  ledgerFoundGapOpen: number;
  ledgerBuiltOffOpen: number;
  ledgerDupPairs: number;
  ledgerOldOwner: number;
  ledgerStale14: number;
  /** 直近7日に足した行の分野（#1886 ③）。数えていない時は undefined か null＝赤にしない */
  ledgerAreaUnknown7?: number | null;
  ledgerAreaEmpty7?: number | null;
  kbCurrent: number;
  kbP0: number;
  kbP1: number;
  kbNew7: number;
  metricNames: number | null;   // 昼は読まない（null＝数えていない）
  metricStale7: number | null;
  metricTiny: number | null;
  worklogOpen: number;
  worklogOpen14: number;
  ownerQuestionsOpen: number;
};

/** 線（越えたら赤）。12/26 1時の値: 似た題の組 343・今いない持ち主 326・自動の穴 448・P1 51%・P0 25・7日止まりの物差し 331 */
export const TIDY_LINES = {
  ledgerDupPairs: 50,
  ledgerOldOwner: 0,
  ledgerStale14: 50,
  ledgerAreaUnknown7: 0,
  ledgerAreaEmpty7: 0,
  ledgerFoundGapOpen: 100,
  kbP1Share: 30,
  kbP0: 5,
  metricStale7: 100,
  worklogOpen14: 0,
} as const;

export type TidyRed = { key: string; label: string; value: number; line: number };

const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0);

export function kbP1Share(c: Pick<TidyCounts, "kbP1" | "kbCurrent">): number {
  return pct(c.kbP1, c.kbCurrent);
}

/** 線を越えた物（赤）。値が数えられていない物（null）は赤にしない */
export function tidyReds(c: TidyCounts): TidyRed[] {
  const out: TidyRed[] = [];
  const over = (key: string, label: string, value: number | null, line: number) => {
    if (value === null || !Number.isFinite(value)) return;
    if (value > line) out.push({ key, label, value, line });
  };
  over("ledger_dup_pairs", "台帳の似た題の組", c.ledgerDupPairs, TIDY_LINES.ledgerDupPairs);
  over("ledger_old_owner", "台帳の今いない持ち主・空", c.ledgerOldOwner, TIDY_LINES.ledgerOldOwner);
  over("ledger_stale14", "台帳の14日進んでいない行", c.ledgerStale14, TIDY_LINES.ledgerStale14);
  over("ledger_area_unknown7", "台帳の7日の行の辞書に無い分野の名前", c.ledgerAreaUnknown7 ?? null, TIDY_LINES.ledgerAreaUnknown7);
  over("ledger_area_empty7", "台帳の7日の行の空の分野（種類の名前を含む）", c.ledgerAreaEmpty7 ?? null, TIDY_LINES.ledgerAreaEmpty7);
  over("ledger_found_gap_open", "台帳の自動で見つけた穴（型ごとに束ねる）", c.ledgerFoundGapOpen, TIDY_LINES.ledgerFoundGapOpen);
  over("kb_p1_share", "設計知見の P1 の割合（%）", kbP1Share(c), TIDY_LINES.kbP1Share);
  over("kb_p0", "設計知見の P0 の数（竹内さんに確認）", c.kbP0, TIDY_LINES.kbP0);
  over("metric_stale7", "7日書かれていない物差しの名前", c.metricStale7, TIDY_LINES.metricStale7);
  over("worklog_open14", "途中経過の14日放っておかれた作業", c.worklogOpen14, TIDY_LINES.worklogOpen14);
  return out;
}

/** 文字の3つ組（pg_trgm に近い形: 小文字・文字と数字以外で語に分け、語の前に空白2つ・後ろに1つを足して3文字ずつ） */
export function trigrams(s: string | null | undefined): Set<string> {
  const out = new Set<string>();
  const words = String(s ?? "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  for (const w of words) {
    const cs = [" ", " ", ...Array.from(w), " "];
    for (let i = 0; i + 3 <= cs.length; i++) out.add(cs.slice(i, i + 3).join(""));
  }
  return out;
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  const [small, big] = a.size <= b.size ? [a, b] : [b, a];
  let both = 0;
  for (const t of small) if (big.has(t)) both++;
  return both / (a.size + b.size - both);
}

/** 2つの文の近さ（0〜1・同じ文で 1・共通の3つ組が無ければ 0） */
export function similarity(a: string | null | undefined, b: string | null | undefined): number {
  return jaccard(trigrams(a), trigrams(b));
}

export type DupResult = { pairs: number; rows: number; examples: Array<{ a: string; b: string; sim: number }> };

/** 似た題の組（頭 prefix 字・近さ threshold 超）。rows＝組に入った行の数（重ならない数え） */
export function nearDupPairs(
  rows: Array<{ id: number | string; title: string | null | undefined }>,
  o: { threshold?: number; prefix?: number; maxExamples?: number } = {},
): DupResult {
  const th = o.threshold ?? 0.55, pre = o.prefix ?? 60, maxEx = o.maxExamples ?? 5;
  const items = rows.map((r) => ({ id: String(r.id), t: trigrams(String(r.title ?? "").slice(0, pre)) })).filter((x) => x.t.size > 0);
  let pairs = 0;
  const touched = new Set<string>();
  const examples: DupResult["examples"] = [];
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const s = jaccard(items[i].t, items[j].t);
      if (s > th) {
        pairs++; touched.add(items[i].id); touched.add(items[j].id);
        if (examples.length < maxEx) examples.push({ a: items[i].id, b: items[j].id, sim: Math.round(s * 100) / 100 });
      }
    }
  }
  return { pairs, rows: touched.size, examples };
}

/** 途中経過の続きのある作業（task ごとの最後の行が done・stopped でない）と、そのうち最後の行が days 日より前の物 */
export function openWorklog(rows: Array<{ task: string; status: string; created_at: string }>, nowMs: number, days = 14): { open: number; old: number } {
  const latest = new Map<string, { status: string; at: number }>();
  for (const r of rows) {
    const at = Date.parse(r.created_at);
    const cur = latest.get(r.task);
    if (!cur || at > cur.at) latest.set(r.task, { status: r.status, at });
  }
  let open = 0, old = 0;
  for (const v of latest.values()) {
    if (v.status === "done" || v.status === "stopped") continue;
    open++;
    if (nowMs - v.at > days * 86_400_000) old++;
  }
  return { open, old };
}

/** 14日進んでいない（本当に進んだ時刻か作った時刻の新しい方が days 日より前）。注記で動く updated_at は見ない */
export function isStale(row: { progress_at?: string | null; created_at: string }, nowMs: number, days = 14): boolean {
  const p = row.progress_at ? Date.parse(row.progress_at) : NaN;
  const c = Date.parse(row.created_at);
  const last = Math.max(Number.isFinite(p) ? p : -Infinity, Number.isFinite(c) ? c : -Infinity);
  return Number.isFinite(last) && nowMs - last > days * 86_400_000;
}
