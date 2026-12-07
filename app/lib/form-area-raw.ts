// app/lib/form-area-raw.ts — 埋まったヒアリングのフォームの⑤エリアの答えを、元の言葉のまま desired_area に残す（純関数＋スイッチ・決定論・LLM 費用0）
//
// 2026-12-02 作業員D（統括役の決め「なども は案A」・竹内さん「物件出しの条件の読み取りを最優先」）:
//   受信の要約（line-webhook-text の PARSE_FORMAT_SYSTEM_PROMPT・Sonnet 5）は【エリアと駅名の扱い】の手本どおり、
//   つなぎの言葉を消して「・」でつなぐ（「京橋行きやすいエリア、東淀川なども」→「京橋行きやすいエリア・東淀川」）。
//   その結果 area-want の和集合（「〜も・なども」）や「〜も検討可」（エリアの第二）が列から読めなかった。
//   埋まったフォームの時だけ、⑤の答えを元の言葉のまま desired_area に入れる。フォームでない文は今まで通り LLM の要約。DB の列は変えない。
//
// ■ 拡張の語の分解との相性（chrome-extension/popup.js・resolution-core.js の parseAreaTokens を読んだ・12/02）
//   「京橋行きやすいエリア、東淀川なども」→ 語は「京橋行きやすい」「東淀川」「も」。京橋・東淀川は今と同じに読めるが、
//   「など」で切った後の「も」（1文字の助詞）が余計な語として残る（駅・区に当たらない語＝未解決の語）。
//   → Cursor への手順書（AUTO_MODE_HANDOFF.md 12章）に「1文字の助詞の語を捨てる」を足した。拡張が condition_tiers を読むか、
//     その直しが入るまではスイッチ FORM_AREA_RAW_KEEP は off のまま。
import { analyzeSumoraForm } from "./condition-format";
import { stagedOn, STAGE_OFF } from "./switch-stage";

type Env = Record<string, string | undefined>;
export const formAreaRawKeepOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("FORM_AREA_RAW_KEEP", env, STAGE_OFF);

/** つなぎの言葉（これがある時だけ元の言葉が要約より多くを持つ） */
export const AREA_CONNECTIVE_RE = /(?:など|なんか|とか)?も(?![^、,。\s]{0,1}[のな])|検討|できれば|出来れば|行きやす|出やす|通いやす|まで|[1１一]本|乗り?換|周辺|付近|辺り|あたり|沿線|沿い|以内|圏内/;
/** 指定なしの言い方（元の言葉にしない＝今まで通り） */
const NONE_RE = /^(?:指定なし|特に(?:なし|無し|ない)|なし|無し|どこでも|こだわらない|お任せ|おまかせ|未定)[。.！!]*$/;

/**
 * フォームの⑤の元の言葉（純関数）。埋まったフォームで、⑤があり、つなぎの言葉がある時だけ返す。それ以外は null（今まで通り LLM の要約）。
 */
export function formAreaRaw(formText: string | null | undefined, connective: RegExp = AREA_CONNECTIVE_RE): string | null {
  const v = analyzeSumoraForm(formText);
  if (!v.isFilledForm) return null;
  const a = String(v.values.area ?? "").normalize("NFKC").replace(/[。．.！!]+$/, "").trim();
  if (!a || NONE_RE.test(a) || a.length > 80) return null;
  return connective.test(a) ? a : null;
}

/** 受信の所の1行用: スイッチが on で元の言葉がある時だけ desired_area を置き換える（parsed を直接書く） */
export function keepFormAreaRaw(parsed: Record<string, unknown>, formText: string | null | undefined, env?: Env): boolean {
  if (!formAreaRawKeepOn(env)) return false;
  const raw = formAreaRaw(formText);
  if (!raw) return false;
  parsed.desired_area = raw;
  return true;
}

// ─── 2026-12-05 作業員L 2代目（統括役の頼み・竹内さん 12/05 昼「今から」・物件検索の優先）: エリアの列は駅・区だけ、意味は別の欄に ───
//   FORM_AREA_RAW_KEEP は元の言葉をそのまま desired_area に入れるので、拡張の語の分け方（parseAreaTokens）で「京橋行きやすい」「も」が余計な語になる。
//   FORM_AREA_NOTE（段階で読む・既定 off）の時は、埋まったフォームの⑤に言い方がある時だけ:
//     desired_area      … 拡張が読む列。駅・区・線の語だけを「・」でつなぐ（「京橋・東淀川」）
//     desired_area_note … 意味の欄（新しい列）。元の言葉に、言い方の読み（area-phrases の why の「＝」の後）を括弧で添える
//                         （「京橋行きやすいエリア（乗り換え無しの電車15分）・東淀川なども」）。拡張は読まない・返信の材料（formatConditions）にも入れない
//   読みは area-phrases.readAreaPhrases（条件の段と同じ決定論）。言い方が1つも読めない時は null（今まで通り）
import { readAreaPhrases, type AreaPhraseHit } from "./area-phrases";
import { stationsOfWard as stationsOfWardNarrow, stationsInText, wardsInText, wardOfStation } from "./osaka-geo";
import { stationsOfWardWide } from "./area-phrases-more";
import { areaSearchRange } from "./area-search-range";
import { buildConditionTiers } from "./condition-tiers";
/** 区・市の駅（作業員D 12/05: 区の表に無い駅＝長田・寝屋川市・香里園 等も、一番近い区・市の中心 4km 以内で引く） */
const stationsOfWard = (w: string): string[] => stationsOfWardWide(w, stationsOfWardNarrow, wardOfStation);
import { areaNoteFp } from "./area-note-fresh";
/** 範囲を読む入口（FORM_AREA_NOTE だけ）: つなぎの言葉に「近辺」「らへん」「間」「など」と括弧の例を足す（C の正解の束 ap16・ap17・ap21 の形）。
 *  範囲が読めない時は書かないので、入口を広げても今まで通りの行は変わらない */
export const AREA_NOTE_GATE_RE = new RegExp(`${AREA_CONNECTIVE_RE.source}|近辺|らへん|辺|の間|など|[(（]`);
export const formAreaNoteOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("FORM_AREA_NOTE", env, STAGE_OFF);
/** 語の後ろのつなぎ・言い方（駅・区の名前だけを残す） */
const AREA_TAIL_RE = /(?:(?:など|なんか|とか)?も|でも|(?:も)?検討(?:可|します)?|(?:が)?(?:良い|いい|希望)|エリア|周辺|付近|辺り|あたり|沿線|沿い|近辺|圏内|以内|(?:に|へ)?(?:行きやす|出やす|通いやす)(?:い|く)?(?:所|ところ|場所)?|方面)$/;
/** それだけでは場所でない節（前の節の言い方の続き）: 「乗り換えなし」「15分以内」「電車で」 */
const MODIFIER_ONLY_RE = /^(?:乗り?換え?(?:なし|無し|不要|1回(?:まで)?)|電車で?|[0-9０-９]{1,3}分(?:以内|圏内|くらい|程度|まで)?|徒歩[0-9０-９]{0,3}分?(?:以内)?|出来れば|できれば)$/;
export function areaWordOf(seg: string): string {
  let s = seg.normalize("NFKC").trim();
  for (let i = 0; i < 4; i++) { const t = s.replace(AREA_TAIL_RE, "").trim(); if (t === s) break; s = t; }
  return s;
}
/** 言い方の読み（why の「＝」の後・括弧の前）: 「京橋へ通いやすい＝乗り換え無しの電車15分（竹内さんの決め 26）」→「乗り換え無しの電車15分」 */
export function phraseMeaningOf(h: Pick<AreaPhraseHit, "why">): string {
  const w = String(h.why ?? "");
  const i = w.indexOf("＝");
  return (i >= 0 ? w.slice(i + 1) : w).replace(/（[^）]*）\s*$/, "").trim();
}
/** 純関数: エリアの元の言葉 → 拡張が読む列（駅・区だけ）と意味の欄。言い方が読めない時は null */
export function areaNoteOf(raw: string | null | undefined): { tokens: string; note: string } | null {
  const text = String(raw ?? "").normalize("NFKC").trim();
  if (!text) return null;
  const hits = readAreaPhrases(text);
  if (!hits.length) return null;
  // 括弧の中（「東成区付近(駅だと鶴橋、玉造…)」）では分けない
  const segs: string[] = [];
  {
    let depth = 0, cur = "";
    for (const ch of text) {
      if ("(（".includes(ch)) depth++;
      if (")）".includes(ch)) depth = Math.max(0, depth - 1);
      if (depth === 0 && /[、,，・/／\n\s]/.test(ch)) { if (cur.trim()) segs.push(cur.trim()); cur = ""; } else cur += ch;
    }
    if (cur.trim()) segs.push(cur.trim());
  }
  const tokens: string[] = [];
  const notes: string[] = [];
  const used = new Set<AreaPhraseHit>();
  for (const seg of segs) {
    if (MODIFIER_ONLY_RE.test(seg) && notes.length) { notes[notes.length - 1] = notes[notes.length - 1].replace(/（([^）]*)）$/, (_m, x) => `（${x}）`) + `・${seg}`; continue; }
    const hit = hits.find((h) => !used.has(h) && (seg.includes(h.phrase) || (h.phrase.includes(seg) && seg.length >= 2)));
    if (hit) {
      used.add(hit);
      const words = hit.base.length ? hit.base : [areaWordOf(seg)].filter(Boolean);
      for (const w of words) if (!tokens.includes(w)) tokens.push(w);
      const mean = phraseMeaningOf(hit);
      notes.push(mean ? `${seg}（${mean}）` : seg);
      continue;
    }
    const w = areaWordOf(seg);
    if (w && !MODIFIER_ONLY_RE.test(w) && !tokens.includes(w)) tokens.push(w);
    notes.push(seg);
  }
  if (!used.size || !tokens.length) return null;
  return { tokens: tokens.join("・"), note: notes.join("・") };
}
/**
 * 竹内さんの方針（12/05 昼「範囲を読み取って条件欄に入れる・拡張を複雑にしない」）: 拡張が読む列には、条件の段（condition-tiers の area・area-want）が
 *   読んだ具体的な範囲を入れる。範囲の読みは条件の段の1つだけ（ここでは作らない・buildConditionTiers を呼ぶだけ）。
 *   作業員D が拡張（popup.js・area-token.js）を読んだ決まり（12/05）:
 *   ・リアプロの拡張は駅か地域のどちらか1つで検索する（駅モードは区を足さない）＝駅と区を同じ列に混ぜない。area_mode を一緒に書く（DB の値が先に効く）
 *   ・駅の範囲がある時は駅だけ（足した区は、条件の段がその区の駅に直して stations に入れている）・area_mode=station
 *   ・駅には必ず「駅」を付ける（area-token.js は「市・区で終わる語」を地域と見る＝「守口市」が落ちる。parseAreaTokens は「駅」を外して読む）
 *   ・駅が無く区だけの時は区の名前（「大阪市」「堺市」を外す）・area_mode=ward
 */
export function areaRangeOf(area: { stations: ReadonlyArray<string>; wards: ReadonlyArray<string> } | null | undefined): { tokens: string[]; mode: "station" | "ward" } | null {
  if (!area) return null;
  const uniq = (xs: string[]) => [...new Set(xs.filter(Boolean))];
  // 足した区（「東淀川なども」）は、その区の駅に直して並べる（駅と区を混ぜない・作業員D 12/05・osaka-geo.stationsOfWard）
  if (area.stations.length) return { tokens: uniq([...area.stations, ...area.wards.flatMap((w) => stationsOfWard(w))].map((s) => (s.endsWith("駅") ? s : s + "駅"))), mode: "station" };
  if (area.wards.length) return { tokens: uniq(area.wards.map((w) => w.replace(/^(?:大阪市|堺市)/, ""))), mode: "ward" };
  return null;
}
/** 元の言葉にはっきり書いてある駅・区を範囲に足す（純関数）。範囲が無い時は、書いてある物だけで作る */
export function withExplicitPlaces(range: { tokens: string[]; mode: "station" | "ward" } | null, raw: string): { tokens: string[]; mode: "station" | "ward" } | null {
  const st = [...new Set(stationsInText(raw).map((x) => x.station))];
  const wd = [...new Set(wardsInText(raw).map((x) => x.ward))];
  const sta = (x: string) => (x.endsWith("駅") ? x : x + "駅");
  const short = (w: string) => w.replace(/^(?:大阪市|堺市)/, "");
  const mode: "station" | "ward" = range?.mode === "station" || (!range && st.length) || (range?.mode === "ward" && st.length) ? "station" : "ward";
  let base = range?.tokens ?? [];
  if (mode === "station" && range?.mode === "ward") base = range.tokens.flatMap((w) => stationsOfWard(w).length ? stationsOfWard(w) : stationsOfWard("大阪市" + w)).map(sta);
  const add = mode === "station" ? [...st.map(sta), ...wd.flatMap((w) => stationsOfWard(w)).map(sta)] : wd.map(short);
  const tokens = [...new Set([...base, ...add])];
  return tokens.length ? { tokens, mode } : null;
}
/** 受信の時の範囲（作業員D の areaSearchRange・12/05「受信の時はこれを使う」）: 駅がある時は 駅＋区の中の駅（区は駅に直す）、駅が無く区だけの時は区 */
export function areaRangeForWrite(areaText: string | null | undefined, env?: Env): { stations: string[]; wards: string[] } | null {
  const r = areaSearchRange(areaText, env);
  // 条件の段の form の読み（「北新地にアクセスがいい（出来ればミナミも）」の行きやすいの範囲）も足す＝どちらかが読めた駅は落とさない（C の正解の束 ap27）
  const t = buildConditionTiers({ form: { area: String(areaText ?? "") }, env: { ...(env ?? (typeof process !== "undefined" ? process.env : {})), PROPERTY_CONDITION_TIERS: "on" } });
  const st = [...new Set([...r.stations, ...(t?.area?.stations ?? [])])];
  const wd = [...new Set([...r.wards, ...(t?.area?.wards ?? [])])];
  if (st.length) return { stations: [...st, ...r.wardStations], wards: wd };
  if (wd.length) return { stations: [], wards: wd };
  return null;
}
/** 受信の所の1行用: スイッチが on で、埋まったフォームの⑤に言い方がある時だけ、desired_area を具体的な範囲にし area_mode を合わせ、desired_area_note に意味を書く。
 *  範囲が読めない時は何もしない（今まで通り＝言い方を列に入れない FORM_AREA_RAW_KEEP の物も戻す） */
export function keepFormAreaNote(parsed: Record<string, unknown>, formText: string | null | undefined, env?: Env, rangeOf?: (formText: string) => { stations: string[]; wards: string[] } | null): boolean {
  if (!formAreaNoteOn(env)) return false;
  const raw = formAreaRaw(formText, AREA_NOTE_GATE_RE);
  if (!raw) return false;
  // 言い方の読み（area-phrases）が無くても、条件の段が範囲を読めていれば書く（「梅田駅まで電車20分以内」は area_plan の読み）。意味の欄は元の言葉のまま
  const r = areaNoteOf(raw);
  let range: ReturnType<typeof areaRangeOf> = null;
  try { range = areaRangeOf(rangeOf ? rangeOf(String(formText ?? "")) : null); } catch { range = null; }
  // 前に正しかった物を崩さない: 元の言葉にはっきり書いてある駅・区（「福島区、西区、淀川区近辺」の福島区・西区）が範囲に無ければ足す
  //   （条件の段の読みが落とした所＝今の LLM の要約の列には入っていた所。駅の範囲の時は区をその区の駅に直す）
  range = range?.tokens.length ? withExplicitPlaces(range, raw) : null; // 段が何も読めない時は今まで通り（書かない）
  if (!range?.tokens.length) return false;
  parsed.desired_area = range.tokens.join("・");
  parsed.area_mode = range.mode;
  parsed.desired_area_note = r?.note ?? raw;
  // 書いた時の desired_area の指紋（後で別の道が書き換えたら、画面のチップと API の area_mode を止める・area-note-fresh）
  parsed.desired_area_note_fp = areaNoteFp(parsed.desired_area as string);
  return true;
}
