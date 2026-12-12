// app/lib/area-range-line-second.ts — 「範囲＋その線ならほかの駅でも」は範囲が第一・沿線は第二（純関数・LLM/DB なし・2026-12-12 作業員S2）
//
// 竹内さんの答え 12/12 23時台（統括役経由）「範囲が第一・沿線は第二」: 実物 79f97cea（10/13 のフォームの⑤
//   「御堂筋線梅田～大国町までの間 御堂筋線が繋がってれば他の駅でも」）＝梅田〜大国町の駅を第一希望、御堂筋線の他の駅を第二希望。
//   旧: desired-area-stations は書き添えの「沿線」で止まり（範囲の文字のまま）、条件の段は第一が0駅・第二は書き添えを「読めない言葉」か、
//   北大阪急行（直通）まで入れた御堂筋線の全駅（第一の駅も入る）にしていた。
// 決まり（推測で足さない）:
//   - 文に「AからB／A〜B」の範囲（area-range-from-to の読み）があり、かつ「（線の名）が繋がっていれば・沿線であれば・沿線なら …他の駅でも／ほかの駅も可」の書き添えがある時だけ
//   - 第一＝範囲の駅（readAreaRanges の stations）。第二の線＝書き添えに書いた線（無ければ範囲で選んだ線）
//   - 第二の駅は線の全駅から第一を外した物（書く側＝area-second-tier が駅の表で引き、府の外・直通で乗り入れる別の線は入れない＝KB 9ab19261）
// スイッチ AREA_RANGE_LINE_SECOND（既定 off・段階で読む）
import { readAreaRanges, type AreaRangeOpts } from "./area-range-from-to";
import { linesInText } from "./osaka-geo";
import { stagedOnGlobal } from "./staged-global";
import { THROUGH_RUN_PARTNERS, throughRunKeepHint } from "./station-direct";

type Env = Record<string, string | undefined>;
export const AREA_RANGE_LINE_SECOND = "AREA_RANGE_LINE_SECOND";
export const areaRangeLineSecondOn = (env?: Env) => stagedOnGlobal("AREA_RANGE_LINE_SECOND", env);

const nf = (s: unknown) => String(s ?? "").normalize("NFKC");
/** 書き添え: 「（線）が繋がってれば／沿線であれば／沿線なら／線上なら … 他の駅でも／ほかの駅も可／他でも」 */
export const LINE_ANY_QUALIFIER_RE = /(?:[^\s、,。()（）]{0,12}線)?\s*(?:沿線|沿い|線上)?\s*(?:が|で)?\s*(?:繋が|つなが)?(?:って|れ|っ)?\s*(?:れ|い)?(?:ば|れば|なら|であれば|でしたら)\s*[、,]?\s*(?:他|ほか|別)の?\s*駅?\s*(?:で|も)\s*(?:も)?\s*(?:可|OK|ok|大丈夫|いい|良い|構いません|かまいません)?(?:です)?/;

export type RangeLineSecond = {
  /** 第一＝範囲の駅 */
  first: string[];
  /** 第二の線（transit の線の名） */
  lines: string[];
  /** 範囲の言い方・書き添え（理由に出す） */
  rangePhrase: string;
  qualifier: string;
};

/** 範囲＋沿線の書き添えか（当たらなければ null） */
export function rangeLineSecondOf(raw: string | null | undefined, opts: AreaRangeOpts = {}, env?: Env): RangeLineSecond | null {
  if (!areaRangeLineSecondOn(env)) return null;
  const t = nf(raw).trim();
  if (!t) return null;
  const q = t.match(LINE_ANY_QUALIFIER_RE);
  if (!q || !/(?:他|ほか|別)の?\s*駅?\s*(?:で|も)/.test(q[0]) || !/(?:沿線|沿い|線上|繋が|つなが|線)/.test(q[0])) return null;
  const rangeText = t.replace(q[0], " ");
  const ranges = readAreaRanges(rangeText, 12, opts);
  if (!ranges.length) return null;
  // 範囲と書き添えの外に別の場所の語が残る物（「梅田〜大国町、天王寺も」）は今は作らない（第一の読みが別に要る）
  let rest = rangeText;
  for (const r of ranges) rest = rest.replace(r.phrase, " ");
  rest = rest.replace(/[\s、,，・。()（）]+|まで|の?間|あいだ|ぐらい|くらい|あたり|辺り|周辺|希望|で|の/g, "");
  if (rest.length > 0 && linesInText(rest).length === 0) return null;
  const qLines = linesInText(q[0]).flatMap((l) => l.lines);
  // 直通で乗り入れる別の線（御堂筋線に対する北大阪急行）は入れない（竹内さんの決め 12/09 その2・9ab19261）。江坂より北の手がかりがあれば残す
  const lines0 = [...new Set(qLines.length ? qLines : ranges.flatMap((r) => r.sections.map((s) => s.line)))];
  const lines = lines0.filter((l) => !lines0.some((x) => (THROUGH_RUN_PARTNERS[x] ?? []).includes(l)) || !!throughRunKeepHint(l, t));
  if (!lines.length) return null;
  const first: string[] = [];
  for (const r of ranges) for (const s of r.stations) if (!first.includes(s)) first.push(s);
  return { first, lines, rangePhrase: ranges.map((r) => r.phrase).join("・"), qualifier: q[0].trim() };
}
