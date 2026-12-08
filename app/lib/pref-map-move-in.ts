// app/lib/pref-map-move-in.ts — 入居時期の希望をこだわりの地図（pref_map.move_in）の月の幅で読む（作業員E ⑧・2026-12-09・純関数・DB/LLM なし）
//
// 竹内さんの決定 12/09（設計知見 f77f229c「物件検索の決め打ちは全部ブレインと連携」）:
//   parseMoveInWant（決定論）が by・asap 以外（past＝過ぎた月のまま／vague・after＝「冬」「来年」「5月以降」／none のうち読めない物）を返すと、
//   入居時期の照合（matchListingTerms）が付かず採点に入らない（30日で 139行・お客様17人・move-in-want-score.ts の調べ）。
//   → ブレインが地図の move_in に月の幅（value「YYYY-MM〜YYYY-MM」）を書き、決定論が by・asap で読めない時だけ、その幅の終わりを「いつまで」にする。
//   決定論の読みとブレインの幅が違う番はログ pref-map:move-in に残す（記録だけ）。要確認（unsure・needs_check）・過ぎた幅は使わない（推測で埋めない）。
// スイッチ PREF_MAP_MOVE_IN（段階で読む・既定 off）は呼ぶ側（property-pickups-server・brain-core の欄の1行）で読む。ここはスイッチを読まない。
// 地図は pref-map.ts の readPrefMap で読んだ物だけを受け取る（作業員C の約束）。
import type { MoveInWant } from "./move-in-want";
import { prefItemOf, type PrefMap } from "./pref-map";

export type MonthRange = { from: string | null; to: string };

const ym = (y: number, m: number) => `${y}-${String(m).padStart(2, "0")}`;

/** 地図の value の月の幅を読む（「2027-01〜2027-03」「〜2027-02」「2027-02」）。読めなければ null */
export function parseMonthRange(value: string | null | undefined): MonthRange | null {
  const s = String(value ?? "").normalize("NFKC").replace(/\s+/g, "");
  const re = /(\d{4})[-/年](\d{1,2})/g;
  const hits = [...s.matchAll(re)].map((m) => ({ y: Number(m[1]), m: Number(m[2]) })).filter((x) => x.m >= 1 && x.m <= 12);
  if (!hits.length) return null;
  const startsOpen = /^[〜~～]/.test(s);
  if (hits.length === 1) return startsOpen ? { from: null, to: ym(hits[0].y, hits[0].m) } : { from: ym(hits[0].y, hits[0].m), to: ym(hits[0].y, hits[0].m) };
  const a = ym(hits[0].y, hits[0].m), b = ym(hits[1].y, hits[1].m);
  return a <= b ? { from: a, to: b } : null;
}

function jstYm(d: Date | string | undefined): string {
  const x = d instanceof Date ? d : d ? new Date(d) : new Date();
  const t = Number.isFinite(x.getTime()) ? x : new Date();
  const j = new Date(t.getTime() + 9 * 3600_000);
  return ym(j.getUTCFullYear(), j.getUTCMonth() + 1);
}
const lastDayOf = (ymStr: string) => {
  const [y, m] = ymStr.split("-").map(Number);
  return `${ymStr}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
};

export type MoveInFromMap = {
  want: MoveInWant | undefined;
  /** 地図の幅を使った */
  used: boolean;
  /** 決定論の読みと地図の幅（記録用・食い違いが無ければ null） */
  disagree: { det: string; brain: string } | null;
};

/**
 * 決定論の読み（det）が by・asap の時はそのまま。それ以外で、地図の move_in が使える幅（要確認でない・幅の終わりが今月以降）なら
 * 幅の終わりの月末を「いつまで」にする（kind=by）。使えなければ det のまま
 */
export function moveInWantWithPrefMap(det: MoveInWant | undefined, map: PrefMap | null | undefined, today?: Date | string): MoveInFromMap {
  const it = prefItemOf(map, "move_in");
  const range = it ? parseMonthRange(it.value) : null;
  const brainTxt = range ? `${range.from ?? ""}〜${range.to}` : "";
  if (det && (det.kind === "by" || det.kind === "asap")) {
    const dis = range && det.wantBy && det.wantBy.slice(0, 7) !== range.to ? { det: `${det.kind}:${det.wantBy}`, brain: brainTxt } : null;
    return { want: det, used: false, disagree: dis };
  }
  if (!it || !range || it.strength === "unsure" || it.needs_check) return { want: det, used: false, disagree: null };
  if (range.to < jstYm(today)) return { want: det, used: false, disagree: { det: det?.kind ?? "none", brain: `${brainTxt}（過ぎた幅・使わない）` } };
  const [, m] = range.to.split("-").map(Number);
  const want: MoveInWant = { kind: "by", wantBy: lastDayOf(range.to), label: `${m}月まで（地図）`, raw: det?.raw ?? it.quote ?? null };
  return { want, used: true, disagree: { det: det?.kind ?? "none", brain: brainTxt } };
}

/** ブレインへの頼みの1行（地図の move_in の value を月の幅で書く）。呼ぶ側がスイッチを見て、地図を頼む番だけ足す */
export const PREF_MAP_MOVE_IN_LINE = "\n【地図の入居時期の書き方】pref_map の move_in の value は月の幅で書く: 「YYYY-MM〜YYYY-MM」（いつまでだけなら「〜YYYY-MM」）。"
  + "「冬」「来年の春」「年明け」「3ヶ月以内」も今日の日付から幅に直す。過ぎた月のまま（登録の時の「11月」が今は12月）なら会話の最新の言い方で直し、分からなければ strength を unsure にする（推測で埋めない）";
