// app/lib/area-range-from-to.ts — 「AからBまで」「A〜B」のエリアの範囲を駅に読む（純関数・LLM なし・DB なし・2026-12-12 作業員S）
//
// 竹内さん 12/12 15:37（実物 b375bb14「梅田から堀江ぐらいまでならどこでも」が条件欄に入らず、エリアが「入居時期・急ぎ」になった）:
//   「梅田から堀江までの地域なので 駅で読み取れるようになぜなっていないのか ちゃんと地域や駅よみとれるようにする」
//   同日「このように他の場合でもちゃんと判断できるようにする」＝梅田〜堀江の辞書にせず一般の仕組みで決める。
// 竹内さんの答え 12/12（案A・統括役経由）: 範囲＝両端をつなぐ路線の間の駅（両端を含む）＋町の表の駅＋梅田のまとまり（大阪・西梅田・北新地）。
//   路線の区間を読む lineSectionStations（「御堂筋線 中津〜本町」）と同じ考えを、線の書いていない「AからBまで」に当てる。
//
// 決まり:
//   - 両端は既にある表だけで引く: 駅（area-phrases.areaBasesOf＝osaka-geo の駅・略称・ミナミ／キタ）→ 駅のまとまり（direct-reach の members・梅田＝大阪・西梅田・北新地）、
//     町（area-town-words.AREA_TOWN_STATIONS・堀江→西長堀・桜川・西大橋・四ツ橋・心斎橋）。新しい辞書は作らない
//   - 両端のどちらかが読めない（区・市・通勤先の「家」「職場」等）は null（推測しない）
//   - 線ごとに、A の駅と B の駅が両方ある線で一番近い組の間の駅（両端を含む）。環状線は短い向き
//   - 1本の線で結べない時（竹内さんの答え 12/12 案A）: 乗り換え1回で届き、通る駅の数が一番少ない経路の駅を全部＋両端の駅。
//     乗り換え2回以上要る時は null（書かない＝書く口が元の言い方を残す・要確認）
//   - 1本の線の区間・乗り換え1回の経路が MAX_SECTION／MAX_TRANSFER_ROUTE 駅を超える物は使わない／両端の直線距離が MAX_RANGE_KM を超える物は書かない（「大阪から京都まで」のような遠すぎる範囲で駅を何十も入れない）
//   - 「から」の形は後ろに「まで」か範囲の語（ぐらい・あたり・周辺・間・エリア・なら）がある時だけ。後ろに「N分」「電車」等が続けば通勤の言い方なので読まない
// スイッチ AREA_RANGE_FROM_TO（既定 off・段階で読む）
import { transitData } from "./transit-route";
import { directReach } from "./direct-reach";
import { areaBasesOf } from "./area-phrases";
import { townWordStations } from "./area-town-words";
import { stagedOnGlobal } from "./staged-global";
import { prefOfStation } from "./station-direct";
import { stationPoint, distanceKm, linesInText, normWard } from "./osaka-geo";

type Env = Record<string, string | undefined>;
export const AREA_RANGE_FROM_TO = "AREA_RANGE_FROM_TO";
export const areaRangeFromToOn = (env?: Env) => stagedOnGlobal("AREA_RANGE_FROM_TO", env);

/** 1本の線の区間の駅の数の上限（遠すぎる範囲は書かない） */
export const MAX_SECTION = 20;
/** 乗り換え1回の経路の通る駅の数の上限 */
export const MAX_TRANSFER_ROUTE = 14;
/** 両端の間の直線距離の上限（「大阪から京都まで」39.7km は書かない・「江坂〜西田辺」15km は書く）。座標の無い端は書かない */
export const MAX_RANGE_KM = 20;
/** 両端の一番近い駅どうしの直線距離（座標が無ければ null） */
export function rangeEndsKm(a: readonly string[], b: readonly string[]): number | null {
  let best: number | null = null;
  for (const x of a) for (const y of b) { const p = stationPoint(x), q = stationPoint(y); if (!p || !q) continue; const d = distanceKm(p, q); if (best == null || d < best) best = d; }
  return best;
}

export type AreaRangeEnd = { word: string; stations: string[]; kind: "station" | "town" };
export type AreaRangeHit = {
  phrase: string; from: AreaRangeEnd; to: AreaRangeEnd;
  /** 入れる駅（transit の名前・重なりなし・A 側→B 側の並び） */
  stations: string[];
  /** 線ごとの区間（why に出す） */
  sections: Array<{ line: string; stations: string[] }>;
  why: string;
  /** 線の選び方（12/12 竹内さんの答え Q1）: written＝お客様が書いた線／context＝会話の線（通勤先・送った物件 等）／shortest＝決まらないので駅の少ない1本／single＝1本だけ／transfer＝乗り換え1回 */
  lineChoice?: "written" | "context" | "shortest" | "single" | "transfer";
  /** 選ばなかった線（元の言い方は desired_area_note に残す） */
  otherLines?: string[];
};
export type AreaRangeOpts = { contextLines?: readonly string[] };
/**
 * 2026-12-12 作業員S2（竹内さん 12/12「他の場合でもちゃんと判断できるように」・実物 cd0503c7・スイッチ AREA_RANGE_SIBLING_LINES 既定 off）:
 *   範囲を並べた文（「江坂〜西田辺 野田阪神〜小路 玉出〜西梅田 田辺〜野江内代 九条〜深江橋 大正〜京橋 動物園前〜天神橋筋六丁目」＝地下鉄7本の区間）で、
 *   線の決まらない区間（大正〜京橋＝環状線か長堀鶴見緑地線）は、文に「地下鉄」があるか、同じ文の他の区間が2つ以上あって全部地下鉄の線で決まった時、地下鉄の線を選ぶ
 *   （竹内さんの決め 70d37b07「会話の流れ・お客様が書いた線から主の線」の当てはめ。旧は駅の少ない環状線を選んでいた）
 */
export const AREA_RANGE_SIBLING_LINES = "AREA_RANGE_SIBLING_LINES";
export const areaRangeSiblingLinesOn = (env?: Env) => stagedOnGlobal("AREA_RANGE_SIBLING_LINES", env);
const isMetroLine = (line: string) => /^大阪市高速軌道/.test(line);
/** 並走の判定の距離（km）: 2本の区間の駅どうしが、どの駅からも相手の一番近い駅までこの距離以内 */
export const PARALLEL_KM = 1.0;
/** 2本の区間が並んで走るか（決定論・駅の座標だけ。座標の無い駅があれば並走にしない）。両端のまとまりが同じ区間どうしで呼ぶ */
export function parallelSections(a: readonly string[], b: readonly string[], km = PARALLEL_KM): boolean {
  const near = (xs: readonly string[], ys: readonly string[]) => xs.every((x) => {
    const p = stationPoint(x);
    if (!p || p.approx) return false;
    return ys.some((y) => { const q = stationPoint(y); return !!q && !q.approx && distanceKm(p, q) <= km; });
  });
  return a.length > 0 && b.length > 0 && near(a, b) && near(b, a);
}

const nf = (s: string) => String(s ?? "").normalize("NFKC");
const groupMembers = (st: string): string[] => { try { return directReach(st, 0).members; } catch { return [st]; } };
const SEP = /[\s、,，・/／()（）「」。!！?？\n]/;
const SUFFIX_RE = /^(?:駅)?(?:の)?(?:周辺|付近|辺り|あたり|近辺|エリア|方面)?/;

/** 語 → 端の駅（駅・ミナミ／キタはまとまりの駅・町は町の表の駅）。読めなければ null */
export function rangeEndOf(word: string): AreaRangeEnd | null {
  const w = nf(word).trim().replace(SUFFIX_RE, "").trim();
  const core = w.replace(/駅$/, "");
  if (core.length < 2) return null;
  const town = townWordStations(core);
  if (town?.length) return { word: core, stations: town, kind: "town" };
  // 区・市・府（「北区」「大阪市」）は端にしない（範囲の決め方が未定・推測しない）
  if (/(区|市|府|県|町内|市内)$/.test(core)) return null;
  const bases = areaBasesOf(core);
  if (!bases.length) return null;
  // 端は大阪府の外の駅にしない（府の分かる駅だけで判定・遠すぎる範囲は readAreaRanges の MAX_RANGE_KM で止める）
  if (bases.some((b) => { const p = prefOfStation(b); return p != null && p !== "大阪府"; })) return null;
  return { word: core, stations: [...new Set(bases.flatMap(groupMembers))], kind: "station" };
}

/** 文字列の末尾から、端として読める一番長い語（2〜10字） */
function endBefore(s: string): { word: string; end: AreaRangeEnd; len: number } | null {
  let chunk = "";
  for (let i = s.length - 1; i >= 0 && chunk.length < 12; i--) { if (SEP.test(s[i])) break; chunk = s[i] + chunk; }
  const c = chunk.replace(/駅$/, "");
  for (let len = Math.min(10, c.length); len >= 2; len--) {
    const w = c.slice(c.length - len);
    const e = rangeEndOf(w);
    if (e) return { word: w, end: e, len: len + (chunk.length - c.length) };
  }
  return null;
}
/** 文字列の先頭から、端として読める一番長い語（2〜10字）と残り */
function endAfter(s: string): { word: string; end: AreaRangeEnd; rest: string } | null {
  let chunk = "";
  for (let i = 0; i < s.length && chunk.length < 12; i++) { if (SEP.test(s[i])) break; chunk += s[i]; }
  for (let len = Math.min(10, chunk.length); len >= 2; len--) {
    const w = chunk.slice(0, len);
    const e = rangeEndOf(w);
    if (e) return { word: w, end: e, rest: s.slice(len) };
  }
  return null;
}

const COMMUTE_AFTER = /^\s*(?:駅)?\s*(?:まで|へ|に)?\s*(?:は|も)?\s*(?:電車|地下鉄|JR|自転車|チャリ|車|バイク|バス|徒歩|歩いて|タクシー)?\s*(?:で)?\s*(?:約)?\s*\d{1,3}\s*(?:分|km|キロ)/;
const RANGE_TAIL = /^\s*(?:駅)?\s*(?:の)?\s*(?:ぐらい|くらい|位|程度|あたり|辺り|付近|周辺|近辺|エリア|方面|の間|間|あいだ)?\s*(?:ぐらい|くらい|位|程度)?\s*(まで|なら|の間|間|あいだ|あたり|辺り|周辺|エリア)/;
/** 「AとBの間」の「と」は後ろに「の間・間・あいだ」がある時だけ（「梅田と難波」の列挙は読まない・12/12 竹内さんの答え Q2） */
const BETWEEN_TAIL = /^\s*(?:駅)?\s*(?:の)?\s*(?:間|あいだ)/;

/** 線ごとの区間（A の駅と B の駅が両方ある線で一番近い組の間・両端を含む）。環状線は短い向き */
export function sectionsBetween(a: readonly string[], b: readonly string[], lines: Record<string, string[]> = transitData().lines): Array<{ line: string; stations: string[] }> {
  const A = new Set(a), B = new Set(b);
  const out: Array<{ line: string; stations: string[] }> = [];
  for (const [line, st0] of Object.entries(lines)) {
    const loop = st0.length > 2 && st0[0] === st0[st0.length - 1];
    const st = loop ? st0.slice(0, -1) : st0;
    const ia = st.map((s, i) => (A.has(s) ? i : -1)).filter((i) => i >= 0);
    const ib = st.map((s, i) => (B.has(s) && !A.has(s) ? i : -1)).filter((i) => i >= 0);
    if (!ia.length || !ib.length) continue;
    let best: { i: number; j: number; n: number; wrap: boolean } | null = null;
    for (const i of ia) for (const j of ib) {
      const d = Math.abs(i - j);
      const n = loop ? Math.min(d, st.length - d) : d;
      if (!best || n < best.n) best = { i, j, n, wrap: loop && st.length - d < d };
    }
    if (!best || best.n + 1 > MAX_SECTION) continue;
    let seg: string[];
    if (!best.wrap) seg = best.i <= best.j ? st.slice(best.i, best.j + 1) : st.slice(best.j, best.i + 1).reverse();
    else { seg = []; const step = best.i < best.j ? -1 : 1; for (let k = best.i; ; k = (k + step + st.length) % st.length) { seg.push(st[k]); if (k === best.j) break; } }
    out.push({ line, stations: seg });
  }
  return out;
}

type Seq = { line: string; st: string[]; loop: boolean };
const seqsOf = (lines: Record<string, string[]>): Seq[] => Object.entries(lines).map(([line, st0]) => { const loop = st0.length > 2 && st0[0] === st0[st0.length - 1]; return { line, st: loop ? st0.slice(0, -1) : st0, loop }; });
/** 線の上の i から j までの駅（両端を含む・環状線は短い向き） */
function segOn(q: Seq, i: number, j: number): string[] {
  const d = Math.abs(i - j);
  if (!q.loop || d <= q.st.length - d) return i <= j ? q.st.slice(i, j + 1) : q.st.slice(j, i + 1).reverse();
  const out: string[] = []; const step = i < j ? -1 : 1;
  for (let k = i; ; k = (k + step + q.st.length) % q.st.length) { out.push(q.st[k]); if (k === j) break; }
  return out;
}
/**
 * 乗り換え1回の経路（竹内さんの答え 12/12 案A）: A の駅がある線 L1 → 乗り換えの駅 T（同じ駅か駅のまとまり＝direct-reach の members）→ B の駅がある線 L2。
 *   通る駅の数（L1 の区間＋L2 の区間）が一番少ない物を1つ（同じ数なら先に見つけた物）。どちらの区間も MAX_SECTION 以内。無ければ []
 */
export function transferOneRoute(a: readonly string[], b: readonly string[], lines: Record<string, string[]> = transitData().lines): Array<{ line: string; stations: string[] }> {
  const A = new Set(a), B = new Set(b);
  const seqs = seqsOf(lines);
  let best: { n: number; secs: Array<{ line: string; stations: string[] }> } | null = null;
  for (const q1 of seqs) {
    const ia = q1.st.map((s, i) => (A.has(s) ? i : -1)).filter((i) => i >= 0);
    if (!ia.length) continue;
    for (const q2 of seqs) {
      if (q2 === q1) continue;
      const ib = q2.st.map((s, i) => (B.has(s) ? i : -1)).filter((i) => i >= 0);
      if (!ib.length) continue;
      for (let t = 0; t < q1.st.length; t++) {
        const mem = new Set([q1.st[t], ...groupMembers(q1.st[t])]);
        const t2s = q2.st.map((s, i) => (mem.has(s) ? i : -1)).filter((i) => i >= 0);
        if (!t2s.length) continue;
        for (const i of ia) for (const t2 of t2s) for (const j of ib) {
          const s1 = segOn(q1, i, t), s2 = segOn(q2, t2, j);
          if (s1.length + s2.length - 1 > MAX_TRANSFER_ROUTE) continue; // 乗り換えの駅は2回数える＝通る駅の数は -1
          const n = s1.length + s2.length;
          if (!best || n < best.n) best = { n, secs: [{ line: q1.line, stations: s1 }, { line: q2.line, stations: s2 }] };
        }
      }
    }
  }
  return best?.secs ?? [];
}

/** 文の中の「AからBまで」「A〜B」を1つ読む（最初に読めた物）。読めなければ null */
export function readAreaFromTo(text: string | null | undefined, opts: AreaRangeOpts = {}): AreaRangeHit | null {
  return readAreaRanges(text, 1, opts)[0] ?? null;
}

/** 文の中の範囲の言い方を全部（重ならない・前から）。「江坂〜西田辺 野田阪神〜小路 …」のように並べた区間も1つずつ */
export function readAreaRanges(text: string | null | undefined, max = 12, opts: AreaRangeOpts = {}): AreaRangeHit[] {
  const raw = nf(String(text ?? ""));
  const hits: AreaRangeHit[] = [];
  let usedTo = 0;
  // 竹内さんの答え 12/12 Q1: 線が複数の時は全部の和にしない。お客様が書いた線・会話の線（opts.contextLines）があればその線、無ければ駅の少ない1本
  const writtenLines = new Set(linesInText(raw).flatMap((l) => l.lines));
  const ctxLines = new Set(opts.contextLines ?? []);
  const alts = new Map<number, Array<{ line: string; stations: string[] }>>();
  for (const m of raw.matchAll(/から|[〜~～]|ー(?=[^\sー]{2})|－|と/g)) {
    if (hits.length >= max) break;
    const i = m.index ?? 0;
    if (i < usedTo) continue;
    const left = endBefore(raw.slice(usedTo, i));
    if (!left) continue;
    const after = raw.slice(i + m[0].length);
    const right = endAfter(after.replace(/^\s+/, ""));
    if (!right) continue;
    if (COMMUTE_AFTER.test(right.rest)) continue;
    // 「から」は後ろに「まで」か範囲の語がある時だけ（「梅田から近い」「家から堀江」は読まない）。〜 はそのままでよい
    if (m[0] === "から" && !RANGE_TAIL.test(right.rest)) continue;
    // 「AとBの間」＝両端を含む間の駅（竹内さんの答え 12/12 Q2・12/02 の⑯「両方に乗り換えなし15分以内」を上書き）
    if (m[0] === "と" && !BETWEEN_TAIL.test(right.rest)) continue;
    if (left.end.word === right.end.word) continue;
    const km = rangeEndsKm(left.end.stations, right.end.stations);
    if (km == null || km > MAX_RANGE_KM) continue; // 遠すぎる・座標の分からない端は書かない（推測しない）
    // 線を前に書いた区間（「御堂筋線梅田〜大国町」「谷町線 天満橋〜天王寺」）はその線の区間だけ（四つ橋線等の別の線を足さない・実物 79f97cea）
    const before = raw.slice(usedTo, i - left.len);
    const q = linesInText(before).filter((l) => /^\s*(?:の|で)?\s*$/.test(before.slice(l.index + l.word.length))).pop() ?? null;
    // 「御堂筋線か谷町線で」のように並べた線は全部（会話で他の線も範囲と分かる時は足す・竹内さんの答え Q1）
    const qLines = q ? linesInText(before).filter((l) => l === q || /^[\sかとや・、,／/]*$/.test(before.slice(l.index + l.word.length, q.index))).flatMap((l) => l.lines) : [];
    let sections = sectionsBetween(left.end.stations, right.end.stations);
    let lineChoice: AreaRangeHit["lineChoice"] = "single";
    let otherLines: string[] = [];
    if (q) { otherLines = sections.filter((x) => !qLines.includes(x.line)).map((x) => x.line); sections = sections.filter((x) => qLines.includes(x.line)); lineChoice = "written"; }
    else if (!sections.length) { sections.push(...transferOneRoute(left.end.stations, right.end.stations)); lineChoice = "transfer"; }
    else if (sections.length > 1) {
      const all = sections;
      const written = all.filter((x) => writtenLines.has(x.line));
      const ctx = all.filter((x) => ctxLines.has(x.line));
      if (written.length) { sections = written; lineChoice = "written"; }
      else if (ctx.length) { sections = ctx; lineChoice = "context"; }
      else {
        // 竹内さんの答え 12/12（b375bb14「並走する線は両方」）: 駅の少ない1本に、並んで走る近い線（御堂筋と四つ橋）は足す。離れた線（谷町・環状）は足さない
        const main = all.reduce((a, b) => (b.stations.length < a.stations.length ? b : a));
        sections = [main, ...all.filter((x) => x !== main && parallelSections(main.stations, x.stations))];
        lineChoice = "shortest";
        alts.set(hits.length, all);
      }
      otherLines = all.filter((x) => !sections.includes(x)).map((x) => x.line);
    }
    if (!sections.length) continue; // 乗り換え2回以上（竹内さんの答え 12/12: 書かずに要確認）
    const stations: string[] = [];
    const push = (s: string) => { if (!stations.includes(s)) stations.push(s); };
    left.end.stations.forEach(push);
    for (const sec of sections) sec.stations.forEach(push);
    right.end.stations.forEach(push);
    const phraseEnd = (() => { const t = right.rest.match(RANGE_TAIL); return t ? t[0].length : 0; })();
    const endAt = i + m[0].length + (after.length - right.rest.length) + phraseEnd;
    const phrase = raw.slice(q ? usedTo + q.index : i - left.len, endAt).trim();
    usedTo = endAt;
    hits.push({
      phrase, from: left.end, to: right.end, stations, sections, lineChoice, otherLines,
      why: `${left.end.word}から${right.end.word}まで＝両端をつなぐ線の間の駅（${sections.map((s) => `${s.line.replace(/^大阪市高速軌道/, "")} ${s.stations[0]}〜${s.stations[s.stations.length - 1]}`).join("／")}）＋両端の駅${right.end.kind === "town" || left.end.kind === "town" ? "（町は町の表の駅）" : ""}（竹内さんの決め 12/12 案A）`,
    });
  }
  if (alts.size && areaRangeSiblingLinesOn()) {
    const decided = hits.filter((h, k) => !alts.has(k) && (h.lineChoice === "single" || h.lineChoice === "written"));
    const metroHint = /地下鉄|メトロ|Metro/i.test(raw) || (decided.length >= 2 && decided.every((h) => h.sections.length > 0 && h.sections.every((x) => isMetroLine(x.line))));
    if (metroHint) for (const [k, all] of alts) {
      const metro = all.filter((x) => isMetroLine(x.line));
      if (!metro.length || metro.length === all.length) continue;
      const h = hits[k];
      const main = metro.reduce((a, b) => (b.stations.length < a.stations.length ? b : a));
      const sections = [main, ...metro.filter((x) => x !== main && parallelSections(main.stations, x.stations))];
      const stations: string[] = [];
      const push = (x: string) => { if (!stations.includes(x)) stations.push(x); };
      h.from.stations.forEach(push);
      for (const sec of sections) sec.stations.forEach(push);
      h.to.stations.forEach(push);
      const secText = sections.map((x) => `${x.line.replace(/^大阪市高速軌道/, "")} ${x.stations[0]}〜${x.stations[x.stations.length - 1]}`).join("／");
      hits[k] = { ...h, stations, sections, lineChoice: "context", otherLines: all.filter((x) => !sections.includes(x)).map((x) => x.line),
        why: `${h.from.word}から${h.to.word}まで＝両端をつなぐ線の間の駅（${secText}・同じ文の他の区間か「地下鉄」の語から地下鉄の線）＋両端の駅（竹内さんの決め 12/12 案A・70d37b07）` };
    }
  }
  return hits;
}

/**
 * 区・市が両端の範囲（「北区から中央区まで」「北区〜中央区」「北区と中央区の間」）＝駅に直さず地域（区）で探す（竹内さんの答え 12/12 Q3「北区と中央区の全域で調べる形」）。
 *   両端とも区・市（osaka-geo.normWard で引ける）の時だけ。駅と区が混ざる範囲（「梅田から中央区まで」）は読まない（決まっていない・推測しない）
 */
export type AreaWardRangeHit = { phrase: string; wards: string[]; display: string[] };
export function readAreaWardRange(text: string | null | undefined): AreaWardRangeHit | null {
  const raw = nf(String(text ?? ""));
  const re = /([^\s、,，・/／()（）「」。]{1,8}?(?:区|市))\s*(から|[〜~～]|－|と)\s*([^\s、,，・/／()（）「」。]{1,8}?(?:区|市))((?:\s*(?:の)?\s*(?:ぐらい|くらい|位|程度|あたり|辺り|周辺|近辺|エリア|全域))?\s*(?:まで|なら|の間|間|あいだ|あたり|辺り|周辺|エリア|全域)?)/g;
  for (const m of raw.matchAll(re)) {
    const tail = m[4] ?? "";
    if (m[2] === "から" && !tail.trim()) continue;
    if (m[2] === "と" && !/間|あいだ/.test(tail)) continue;
    const a = normWard(m[1].replace(/^大阪府/, "")), b = normWard(m[3]);
    if (!a || !b || a === b) continue;
    const wards = [a, b];
    return { phrase: m[0].trim(), wards, display: wards.map((w) => w.replace(/^大阪市/, "")) };
  }
  return null;
}
