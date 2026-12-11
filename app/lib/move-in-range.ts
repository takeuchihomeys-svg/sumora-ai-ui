// app/lib/move-in-range.ts — 入居時期の欄（property_customers.move_in_time の文）を、日付の範囲（from／to）と「急ぎ／未定」に直す（純関数・DB/LLM なし）
// 2026-12-11 作業員D（統括役・Cursor 渡し書きの 5・物件検索）:
//   竹内さん 12/05「読みはサーバーの1か所に・拡張は複雑にしない」→ 拡張は文を読まず、GET /api/property-customers?id= の move_in_range を読むだけにする（拡張はまだ読まない）。
//   新しい読みは作らない。今ある読みを組み合わせるだけ:
//     終わり（to）＝ move-in-want.parseMoveInWant（幅は一番遅い日・年の無い月は条件を書いた日から）
//     始まり（from）＝ contact-promise.resolveMoveInStart（幅は始まり・「〇月までに」は期限なので始まりを読まない＝今から）
//     早まってもよい（良い物件があれば早めに）＝ contact-promise.moveInEarlyOk（12/07 の決め・今から）
//     今から探すかの線＝ time-map.MOVE_IN_SEARCH_NOW_DAYS（約110日・#737 竹内さんの決定 11/28）
//   KB: 6f986e1d（〇月までに は期限＝今から・良い物件があれば早めにも今から）・442426b2（約110日）
//   読めない言い方は推測で埋めない（from/to は null・kind=unread・raw に元の文）。季節・「2ヶ月後くらい」（vague）・過ぎた月（past）も日付にしない。
import { parseMoveInWant, MOVE_IN_ASAP_RE, MOVE_IN_NONE_RE, type MoveInWantKind } from "./move-in-want";
import { resolveMoveInStart, moveInEarlyOk } from "./contact-promise";
import { MOVE_IN_SEARCH_NOW_DAYS } from "./time-map";

export type MoveInRange = {
  /** 入居の始まり（'YYYY-MM-DD'・今日より前にはしない）。読めない・決まっていない時は null */
  from: string | null;
  /** 入居の一番遅い日（'YYYY-MM-DD'）。始まりだけ（「5月以降」）・急ぎ・読めない時は null */
  to: string | null;
  /** 急ぎ（すぐ・最短・即入居）／未定（未定・いつでも・見つかり次第）。どちらでもない時は null */
  urgency: "urgent" | "undecided" | null;
  /** 期限の言い方（「2月までに」「年内」）＝始まりは今（12/07 の決め） */
  deadline: boolean;
  /** 良い物件があれば早まってもよい（始まりは今） */
  earlyOk: boolean;
  /** 始まりが今日から約110日以内（今から探す）。始まりが分からない時は null */
  searchNow: boolean | null;
  /** 読みの種類（parseMoveInWant の kind・読めない文は unread） */
  kind: MoveInWantKind | "unread";
  /** 画面の短い言い方（「2月まで」「すぐ」「5月以降」） */
  label: string | null;
  /** 元の文 */
  raw: string | null;
};

/** parseMoveInWant が拾わない急ぎの言い方（本番の値 12/11: 「即時」「早期」） */
const EXTRA_URGENT_RE = /即時|早期/;
/**
 * 終わりの月の細かい言い方（統括役 12/11: 月初＝〜10日・中旬＝〜20日・下旬＝月末・N週目＝N×7日）。
 * parseMoveInWant は「月初」「N週目」を知らず月末にする（元の関数は変えない＝ここで終わりの月に当たる言い方だけ直す）
 */
const FINER_PART_RE = /(\d{1,2})\s*月\s*の?\s*(月初め?|月頭|初旬|上旬|頭|初め|中旬|半ば|下旬|末|([1-5])\s*週目)/g;
export function toWithFinerPart(s: string, to: string | null): string | null {
  if (!to) return to;
  const hits = [...s.normalize("NFKC").matchAll(FINER_PART_RE)];
  if (!hits.length) return to;
  const last = hits[hits.length - 1];
  const m = Number(last[1]);
  if (m !== Number(to.slice(5, 7))) return to; // 終わりの月の言い方でなければ触らない
  const y = Number(to.slice(0, 4));
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const part = last[2];
  const day = last[3] ? Math.min(Number(last[3]) * 7, lastDay)
    : /月初|月頭|初旬|上旬|頭|初め/.test(part) ? 10
    : /中旬|半ば/.test(part) ? 20
    : lastDay;
  return `${to.slice(0, 8)}${pad(day)}`;
}
const pad = (n: number) => String(n).padStart(2, "0");
const jstYmd = (iso: string): string => {
  const t = Date.parse(iso);
  const d = new Date((Number.isFinite(t) ? t : Date.now()) + 9 * 3600_000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
};
const daysBetweenYmd = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/**
 * 入居時期の文を範囲に直す（決定論・投げない）。
 * @param o.nowIso 今（JST の今日を出す）
 * @param o.setAtIso 条件の入居時期を書いた時（年の無い月を何年と読むかの基準・無ければ今）
 */
export function moveInRangeOf(raw: string | null | undefined, o: { nowIso: string; setAtIso?: string | null }): MoveInRange {
  const src = String(raw ?? "").trim();
  const today = jstYmd(o.nowIso);
  const setAt = o.setAtIso && Number.isFinite(Date.parse(o.setAtIso)) ? o.setAtIso : o.nowIso;
  const base: MoveInRange = { from: null, to: null, urgency: null, deadline: false, earlyOk: false, searchNow: null, kind: "none", label: null, raw: src || null };
  if (!src) return base;

  const w = parseMoveInWant(src, { registeredAt: setAt, today: o.nowIso });
  const s = src.normalize("NFKC").replace(/[(（][^)）]*[)）]?/g, " ");
  const earlyOk = moveInEarlyOk(src, { field: true });
  const asapHead = MOVE_IN_ASAP_RE.test(s);
  const out = (p: Partial<MoveInRange>): MoveInRange => {
    const r = { ...base, kind: w.kind, label: w.label, earlyOk, ...p };
    if (r.from && r.from < today) r.from = today;
    if (r.from && r.to && r.from > r.to) r.from = r.to < today ? null : today;
    r.searchNow = r.from ? daysBetweenYmd(today, r.from) <= MOVE_IN_SEARCH_NOW_DAYS : r.urgency === "urgent" ? true : null;
    return r;
  };

  if (w.kind === "asap") return out({ urgency: "urgent", from: today, to: null });
  // parseMoveInWant が拾わない急ぎの言い方（本番の値: 「即時」「早期」）
  if (w.kind === "none" && EXTRA_URGENT_RE.test(s)) return out({ urgency: "urgent", kind: "asap", label: "すぐ", from: today, to: null });
  // 「年末以降」（parseMoveInWant は年内と読む）＝始まりだけ・日は決めない
  if (/年末\s*(?:以降|以後|から|〜)/.test(s) && !/\d{1,2}\s*月/.test(s)) return out({ kind: "after", label: "年末以降", from: null, to: null });
  if (w.kind === "none") {
    if (MOVE_IN_NONE_RE.test(s)) return out({ urgency: "undecided", kind: "none", label: "未定" });
    return out({ kind: "unread", label: null }); // 読めない（推測で埋めない）
  }
  // 季節・目安（「冬」「2ヶ月後くらい」）・過ぎた月は日付にしない
  if (w.kind === "vague" || w.kind === "past") return out({});

  // 「2月3月」を2月3日と読まない（月の並び）・「2月5週目」を2月5日と読まない（始まりはその月の頭＝広い側）
  const start = resolveMoveInStart(src.normalize("NFKC").replace(/(\d{1,2})\s*月\s*(\d{1,2})\s*月/g, "$1月・$2月").replace(/(\d{1,2})\s*月\s*の?\s*[1-5]\s*週目/g, "$1月"), setAt);
  let startYmd = start ? `${start.ymd.y}-${pad(start.ymd.m)}-${pad(start.ymd.d)}` : null;
  if (w.kind === "after") {
    // 始まりだけ（「5月以降」）。始まりが読めない時は日付にしない。
    // 年は parseMoveInWant と同じ線（書いた月の前月までは今年＝始まりは過ぎている）。5月に書いた「4月から」は来年4月にしない
    if (start) {
      const set = jstYmd(setAt);
      const sy = Number(set.slice(0, 4)), sm = Number(set.slice(5, 7));
      if (start.ymd.y === sy + 1 && start.ymd.m === (sm === 1 ? 12 : sm - 1) && !/来年|\d{4}\s*[年/]/.test(s)) startYmd = `${sy}${startYmd!.slice(4)}`;
    }
    return out({ from: startYmd, to: null });
  }
  // by: 終わりは parseMoveInWant。始まりは resolveMoveInStart（期限の言い方・年内・今月/来月は今から）
  const to = toWithFinerPart(s, w.wantBy);
  // 細かい終わりで過ぎた（「12月月初まで」を 12/11 に読む）＝過ぎた月と同じ扱い（日付にしない）
  if (to && to < today) return out({ kind: "past" });
  // 期限＝「〇月まで(に)」「年内」。始まりが読めても、それが終わりと同じ月なら期限（「年末から来年3月辺りまで」の 3月は始まりでない）
  const sameMonthAsTo = !!(startYmd && to && startYmd.slice(0, 7) === to.slice(0, 7));
  const deadline = (!start || sameMonthAsTo) && /まで|迄|以内|年内|今年中|今年いっぱい/.test(s);
  const nowHead = /^\s*(?:現在|今から|いまから|今)\s*(?:[〜~～\-ー]|から|より)/.test(s);
  let from: string | null;
  if (asapHead || earlyOk || deadline || nowHead) from = today;
  else if (startYmd) {
    // 年の読みが2つの関数で違う時（前月の扱い）は、終わりの年に合わせる
    from = to && startYmd > to ? `${Number(to.slice(0, 4)) - 1}${startYmd.slice(4)}` : startYmd;
    if (to && from > to) from = null;
  } else if (/^(?:今月|来月|再来月)/.test(w.label ?? "") && to) from = `${to.slice(0, 8)}01`;
  else from = null; // 始まりが読めない（推測しない）
  return out({ from, to, deadline, urgency: asapHead ? "urgent" : null });
}
