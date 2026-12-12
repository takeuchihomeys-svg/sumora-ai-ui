// scripts/lib/area-read-judge.ts — 「文に書いた地域・駅・範囲が条件欄に正しく入ったか」を1件ずつ判定する（純関数・LLM なし・DB なし・2026-12-12 作業員S）
//
// 竹内さん 12/12「地域や駅についてちゃんと読みとることが出来るように 読み取る力強化するようにする」（実物 b375bb14）。
//   読む力の物差し: お客様の最初の条件の文から地域の言い方（駅・町・区・路線・範囲・周辺・通勤先）を既にある表で拾い、保存した
//   desired_area／desired_area_note／town_names／commute_station で受けたかを見る。型ごとに数える（直す順を決めるため）。
// 決まり:
//   - 拾うのは表に当たる語だけ（osaka-geo の駅・区・路線、area-town-words の町、area-range-from-to の範囲）。推測で地名を作らない
//   - 「大阪」だけ（大阪市・大阪府・大阪で）は駅にしない。駅の語は2字以上
//   - 受けたか: 語そのもの・正式名（normStation）・町の表の駅・範囲は両端の駅（町は表の駅のどれか）が保存の文字に入っていれば受けた
//   - 別の欄の語（入居・家賃・間取り・初期費用・時期・急ぎ…）が desired_area に入っていれば「誤った欄の語」（受けたかに関係なく）
import { STATION_LINES, WARD_COORDS, linesInText, normStation, stationsOfWard } from "../../app/lib/osaka-geo";
import { AREA_TOWN_STATIONS } from "../../app/lib/area-town-words";
import { readAreaRanges } from "../../app/lib/area-range-from-to";

export type AreaReadKind = "range" | "town" | "ward" | "line" | "station" | "around" | "commute";
export type AreaMention = { kind: AreaReadKind; word: string; accept: string[] };
export type AreaReadVerdict = {
  mentions: AreaMention[];
  /** 文に地域の言い方が無い（分母に入れない） */
  noArea: boolean;
  ok: boolean;
  /** 読めなかった型（重なりあり） */
  misses: Array<AreaReadKind | "empty" | "wrong_field">;
  missedWords: string[];
};

const nf = (s: unknown) => String(s ?? "").normalize("NFKC");
/** ひらがなをカタカナに（「みなみ」と「ミナミ」を同じに見る） */
const kata = (s: string) => s.replace(/[\u3041-\u3096]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));
export const WRONG_FIELD_RE = /入居|家賃|賃料|間取り|初期費用|敷金|礼金|時期|急ぎ|至急|最短|[0-9]+\s*(?:万|㎡|帖|畳)/;
const NOT_STATION_WORDS = new Set(["大阪", "日本", "中央", "北", "南", "東", "西"]);
const STATION_NAMES = [...STATION_LINES.keys()].filter((s) => s.length >= 2 && !NOT_STATION_WORDS.has(s)).sort((a, b) => b.length - a.length);
const WARD_NAMES = [...WARD_COORDS.keys()].map((w) => w.replace(/^大阪市/, "")).filter((w) => /区$/.test(w) && w.length >= 2);

/**
 * 送った物件・建物を指す行（2026-12-12 作業員S2・物差しの雑音）: 「送っていただいた、千船・武庫川・…・塚本の物件の内装写真送ってほしいです」（e8154cab）の駅は
 *   物件の所在の駅で、地域の希望ではない。送った・頂いた物件／部屋の行と、物件・部屋の内装・写真・見積・号室・空室状況の行は外す（フォームの⑤は外さない）
 */
export const SENT_PROPERTY_LINE_RE = /(?:送って(?:いただ|頂|もら|くれ|くださ)|送られ|送った|頂いた|いただいた|もらった)[^\n]{0,60}(?:物件|お部屋|部屋)|(?:物件|お部屋|部屋)[^\n]{0,20}(?:内装|写真|見積|号室|空室状況|空き状況|募集状況)|号室/;
/**
 * 地域を書いた所だけを残す: ①フォームの⑤（エリア・駅名）の行があればその値だけ ②画像の文字起こし・物件の画面（[画像]・【物件の…】で始まる通）は外す
 *   ③「〇〇はNG・以外・避けたい」の語は外す（希望ではない）④送った物件を指す行は外す（SENT_PROPERTY_LINE_RE）
 */
export function areaSectionOf(text: string | null | undefined): string {
  const msgs = nf(text).replace(/https?:\/\/\S+/g, " ").split(/\n(?=\[画像\]|【物件)/);
  const kept = msgs.filter((m) => !/^\s*(?:\[画像\]|【物件)/.test(m)).join("\n");
  const form = kept.match(/(?:^|\n|\s)5\s*[.．、)）]?\s*【?[^】\n]*(?:エリア|地域|駅名|場所)[^】\n]*】?\s*[⇒→:：]?\s*([\s\S]*?)(?=\n?\s*6\s*(?:[.．、)）]\s*)?【|\n\s*6\s*[.．、)）]|$)/); // NFKC で ⑤ は 5 になる
  const sec = form && form[1].trim() ? form[1] : kept.split("\n").filter((l) => !SENT_PROPERTY_LINE_RE.test(l)).join("\n");
  return sec.replace(/[^\s、,。]{1,12}?\s*(?:方面|方向|側)?\s*(?:は|も)?\s*(?:NG|ng|以外|避け|無理|嫌|いや)/g, " ");
}

/**
 * 駅の名が物件名（建物の名）の一部か（2026-12-12 作業員S2・物差しの偽陽性）: 「ボヌール尼崎」「MAXIV尼崎」「H-maison千船」「シーズンフラッツ心斎橋イースト」の
 *   ように、カタカナ・英字の語が間を空けずに前か後ろに付く駅の名は建物の名＝地域の希望として数えない。
 *   ただし「JR尼崎」「メトロ心斎橋」（前の線の名）と「梅田エリア」「梅田アクセス」「難波方面」（後ろの地域の語）は駅のまま
 */
const NAME_PRE_OK = /^(?:JR|メトロ|Metro|METRO|OsakaMetro|or|OR|Or|and|AND|And)$/i; // 「御堂筋線or四ツ橋」（959bfb80）の or は並べる語
const NAME_POST_OK = /^(?:エリア|アクセス|ライン|ルート|メイン|オンリー)/;
export function inPropertyName(raw: string, i: number, s: string): boolean {
  const pre = raw.slice(Math.max(0, i - 12), i).match(/([ァ-ヶーA-Za-z][ァ-ヶーA-Za-z\-]*)$/)?.[1] ?? "";
  if (pre && !NAME_PRE_OK.test(pre)) return true;
  const post = raw.slice(i + s.length, i + s.length + 12).match(/^(?:駅)?([ァ-ヶA-Za-z][ァ-ヶーA-Za-z]*)/)?.[1] ?? "";
  if (post && !NAME_POST_OK.test(post)) return true;
  return false;
}

/** 文から地域の言い方を拾う（範囲 → 町 → 区 → 路線 → 駅の順・先に拾った字は後で拾わない） */
export function areaMentionsOf(text: string | null | undefined): AreaMention[] {
  let raw = areaSectionOf(text);
  const out: AreaMention[] = [];
  const blank = (w: string) => { raw = raw.split(w).join("　".repeat(w.length)); };
  for (const r of readAreaRanges(raw)) {
    // 範囲は駅に直っているか（間の駅が1つでも入っているか）で見る。「江坂〜西田辺」の文字のまま保存した物は拡張が押せないので受けていない
    const ends = new Set([...r.from.stations, ...r.to.stations]);
    const inner = [...new Set(r.sections.flatMap((x) => x.stations))].filter((x) => !ends.has(x));
    out.push({ kind: "range", word: r.phrase, accept: inner.length ? inner : [r.from.word, ...r.from.stations, "|", r.to.word, ...r.to.stations] });
    blank(r.phrase);
  }
  for (const w of Object.keys(AREA_TOWN_STATIONS).sort((a, b) => b.length - a.length)) {
    if (!raw.includes(w)) continue;
    out.push({ kind: "town", word: w, accept: [w, ...AREA_TOWN_STATIONS[w].stations] });
    blank(w);
  }
  for (const w of WARD_NAMES) {
    if (!raw.includes(w)) continue;
    // 「〇〇区周辺」は区の代表駅と前後の駅に直す決まり（12/02）＝区の中の駅が入っていれば受けた
    out.push({ kind: "ward", word: w, accept: [w, w.replace(/区$/, ""), ...(stationsOfWard(`大阪市${w}`) ?? [])] });
    blank(w);
  }
  for (const l of linesInText(raw)) {
    if (!/線|沿線|阪急|阪神|京阪|南海|近鉄/.test(l.word)) continue;
    // 駅の前置きの線（「中央線吉田」「阪神線で 千船・杭瀬」）は駅の方で数える
    const tail = raw.slice(l.index + l.word.length, l.index + l.word.length + 8).replace(/^\s*(?:の|で)?\s*/, "");
    if (STATION_NAMES.some((s) => tail.startsWith(s))) { blank(l.word); continue; }
    out.push({ kind: "line", word: l.word, accept: [l.word, ...l.lines] });
    blank(l.word);
  }
  for (const s of STATION_NAMES) {
    let i = raw.indexOf(s);
    while (i >= 0) {
      const after = raw.slice(i + s.length, i + s.length + 1);
      // 「大阪市」「本町通り」等の語の一部・「〇〇町」の一部は駅にしない（駅と書いた時は駅）
      const okEdge = !/[市府県]/.test(after) && !inPropertyName(raw, i, s);
      if (okEdge) {
        const tail = raw.slice(i + s.length, i + s.length + 12);
        const commute = /^\s*駅?\s*(?:まで|から|へ|に)\s*(?:電車|地下鉄|JR|自転車|車|バス|徒歩)?\s*で?\s*(?:約)?\s*\d{1,3}\s*分/.test(tail) || /^\s*駅?\s*(?:に|へ|まで)?\s*(?:の)?\s*(?:行き|通い|通勤|通学|アクセス|出)\s*(?:し)?\s*やす/.test(tail);
        const around = /^\s*駅?\s*の?\s*(?:周辺|付近|辺り|あたり|近辺|近く)/.test(tail);
        out.push({ kind: commute ? "commute" : around ? "around" : "station", word: s, accept: [s, normStation(s)].filter(Boolean) as string[] });
        blank(s);
        break;
      }
      i = raw.indexOf(s, i + 1);
    }
  }
  return out;
}

/** 保存した欄（desired_area・desired_area_note・town_names・commute_station）で受けたか */
export function judgeAreaRead(text: string | null | undefined, saved: { desired_area?: unknown; desired_area_note?: unknown; town_names?: unknown; commute_station?: unknown }): AreaReadVerdict {
  const mentions = areaMentionsOf(text);
  const da = nf(saved.desired_area);
  const hay = [da, nf(saved.desired_area_note), Array.isArray(saved.town_names) ? (saved.town_names as unknown[]).join("・") : nf(saved.town_names ?? "")].join(" ");
  const hayCommute = `${hay} ${nf(saved.commute_station)}`;
  const misses: AreaReadVerdict["misses"] = [];
  const missedWords: string[] = [];
  const wrong = !!da.trim() && WRONG_FIELD_RE.test(da);
  if (wrong) misses.push("wrong_field");
  if (!mentions.length) return { mentions, noArea: true, ok: !wrong, misses, missedWords };
  const hit = (xs: string[], h: string) => xs.some((x) => x && x !== "|" && kata(h).includes(kata(x)));
  // 範囲の間の駅は語で照らす（2026-12-12 作業員S2: 字の一部で当てると、元の言い方のまま「玉出〜西梅田」を保存した物でも「梅田」が「西梅田」に当たり読めた扱いになった・cd0503c7）
  const tokens = (h: string) => new Set(kata(h).split(/[・、,，/／\s()（）〜~～]+/).filter(Boolean).flatMap((w) => [w, kata(normStation(w) || w)]));
  // 間の駅の半分以上が保存に入っていれば開いた（他の区間の端の駅が偶然この区間の間の駅に当たる物を数えない・cd0503c7 の御堂筋の動物園前）
  const hitToken = (xs: string[], h: string) => { const ts = tokens(h); const inner = xs.filter((x) => x && x !== "|"); const n = inner.filter((x) => ts.has(kata(x)) || ts.has(kata(normStation(x) || x))).length; return n > 0 && n * 2 >= inner.length; };
  if (!da.trim() && !nf(saved.commute_station).trim()) misses.push("empty");
  for (const m of mentions) {
    let got: boolean;
    if (m.kind === "range") {
      const k = m.accept.indexOf("|");
      got = k < 0 ? hitToken(m.accept, hay) : hit(m.accept.slice(0, k), hay) && hit(m.accept.slice(k + 1), hay);
    } else got = hit(m.accept, m.kind === "commute" ? hayCommute : hay);
    if (!got) { if (!misses.includes(m.kind)) misses.push(m.kind); missedWords.push(m.word); }
  }
  // 範囲が読めた時、範囲の両端の駅の語の取りこぼしは数えない（範囲の中で受けた）
  return { mentions, noArea: false, ok: misses.length === 0, misses, missedWords };
}

/** 型の名前（画面・報告） */
export const AREA_READ_KIND_LABEL: Record<string, string> = {
  range: "範囲「AからB」", town: "町名", ward: "区名", line: "路線名", station: "駅・略称", around: "「〜周辺・あたり」", commute: "通勤先", empty: "エリアが空", wrong_field: "誤った欄の語が入った",
};
