// app/lib/workplace-area-cue.ts — お客様の LINE の1通から「地域の手がかり」（職場・学校の場所／〇〇寄り／〇〇線も視野）を読み、
//   スタッフが確かめる条件の変更の案にする（純関数・決定論・LLM なし・DB なし）
//
// 2026-12-08 作業員A（統括役の決め・案 B・竹内さん 12/08「ブレインを活かしてより良くできる部分」・KB 644cc638「LINE の言葉どおりに検索の条件を足す」の範囲）:
//   condition-reading の「通勤」は「〇〇まで△分」の形だけを読み、「職場が〇〇」「〇〇寄り」「〇〇線も視野」は読んでいなかった。
//   30日のお客様の通で職場・学校の場所を言った4件のうち2件が条件（通勤先・希望エリア）に届いていない（fd241181・6c9dd6b7）。
//   入口だけ足す: 値は「案」でスタッフが確かめる（登録の条件を書き換えない＝出口の誤削除は起きない）。
//   欄の名前は L2 の条件の欄の正本（condition-map の commute・area_station）に合わせる。駅名は D の正本（station-token-index の確かな token）に
//   完全一致で寄る物だけ（頭・尻の部分一致や地名→駅の推測はしない・統括役 12/08）。町か駅か決まっていない語（area-town-words）は駅にせず「要確認」に出す
//   （竹内さん 12/08「物件検索は所在地か駅のどちらか一方」「町か駅か迷う語は竹内さんに確認」）。駅の表が読めない時は何も出さない。
//   12/08 夕（竹内さんの決め「町の語と〇〇周辺は近くの駅で探す」・D の townWordStations）: 町の語（堀江・新町・ミナミ 等）は D の表の近くの駅を
//   案に入れる（どの町の語から来たかは townStations に残し、1行に「堀江は近くの駅で」と出す）。表に駅が無い町の語だけ今までどおり要確認。
//   スイッチ WORKPLACE_AREA_CUE（STAGED・既定 off）。on の時も最初は記録だけ（line-webhook-text の condition:workplace-cue）。
// テスト: app/lib/__tests__/workplace-area-cue.test.ts
import { stationTokenOf, type StationTokenIndex } from "./station-token-index";
import { AREA_TOWN_WORDS, townWordStations, townWordKey } from "./area-town-words";
import { stagedOn } from "./switch-stage";

export const workplaceAreaCueOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}) =>
  stagedOn("WORKPLACE_AREA_CUE", env, { kind: "off" });

export type WorkplaceCueKind = "workplace" | "lean" | "line_add";
/** 条件の欄（L2 の正本の名前）ごとの案。op=add は今の値に足す案・set は入れる案（どちらもスタッフが確かめる） */
export type ConditionProposal = { field: "commute" | "area_station"; op: "set" | "add"; value: string[]; why: WorkplaceCueKind };
export type WorkplaceAreaCue = { kinds: WorkplaceCueKind[]; stations: string[]; lines: string[]; proposals: ConditionProposal[]; townPending: string[]; townStations: Record<string, string[]>; evidence: string };

const nf = (s: unknown) => String(s ?? "").normalize("NFKC");
const sentencesOf = (t: string) => t.split(/\n|(?<=[。！!？?])/).map((x) => x.trim()).filter(Boolean);

// 職場・学校など、毎日通う所（「会社が」は「管理会社が」を外す）
const PLACE_OF_RE = /(?:職場|勤務先|勤め先|(?<!管理|保証|引越し?|引っ越し|不動産|仲介)会社|バイト先|仕事場|仕事先|通勤先|学校|大学|保育園|幼稚園|塾|実家)(?:の場所|の最寄り(?:駅)?|所在地|の住所)?\s*(?:は|が|も|:|：|\s)/;
// 「〇〇寄り」（〇〇は駅の表にある語）。「最寄り」は寄せる先ではない（90日の当て直しで「〇〇駅が最寄り」2件を外す）
const LEAN_RE = /([一-鿿ぁ-んァ-ヶA-Za-z]{1,10}?)(?:駅)?(?<!最)寄り/g;
// 「〇〇線（沿線）も視野／検討／あり」
const LINE_ADD_RE = /((?:JR|地下鉄|大阪メトロ|御堂筋|谷町|四つ橋|四ツ橋|中央|千日前|堺筋|長堀鶴見緑地|今里筋|環状|阪急|阪神|京阪|近鉄|南海)[一-鿿ァ-ヶA-Za-z]{0,6}?(?:線)?)(?:沿線)?(?:も|でも)(?:視野|検討|考え|あり|アリ|OK|いい|良い|よい|大丈夫)/;
// 物件1件への質問・申込の書類は読まない
const SKIP_RE = /^\s*\[(?:画像|動画|ファイル)\]|【お申込者様記入欄】|号室|この物件|こちらの物件|https?:\/\//;
// 近さの言い方（職場の文で駅の語を拾う範囲を決める）
const NEAR_RE = /近い|近く|にあ(?:る|り)|です|になり|最寄り|周辺|付近|方面|側/;

/** 切れ端の頭か尻にある、駅の表の一番長い語（「寺田町な」→寺田町・「なるべく難波」→難波）。無ければ null */
// 切れ端の前の言い方（「なるべく難波」「主に梅田」）は外してから表を引く（語そのものは変えない）
const LEAD_RE = /^(?:なるべく|できれば|出来れば|できるだけ|主に|大体|だいたい|今は|今の)/;
type Found = { stations: string[]; towns: string[]; townStations: Record<string, string[]> };
/** 文の中の語を区切って、D の正本に完全一致で寄る駅と、町か駅か決め待ちの語を拾う */
function placesIn(s: string, idx: StationTokenIndex): Found {
  const out: Found = { stations: [], towns: [], townStations: {} };
  for (const w0 of s.split(/とか|最寄り|[、,・/／\sやと()（）「」]+|及び|および|から|まで|寄り|側|なので|ので|だから|の|が|は|に|で|も|を/)) {
    const w = w0.replace(LEAD_RE, "").replace(/(?:周辺|付近|辺り|あたり|近辺|近く|方面)$/, "").trim();
    if (w.length < 2) continue;
    // 町の語 → D の表の近くの駅（駅の名前は正本の token に寄せる・寄らない駅は表の名前のまま＝D が station_map の token で書いた物）
    const tw = townWordStations(w);
    if (tw && tw.length) {
      const k = townWordKey(w);
      const sts = [...new Set(tw.map((x) => stationTokenOf(x, idx) ?? x))];
      out.townStations[k] = sts;
      for (const x of sts) if (!out.stations.includes(x)) out.stations.push(x);
      continue;
    }
    if (AREA_TOWN_WORDS[w]) { if (!out.towns.includes(w)) out.towns.push(w); continue; }
    const tk = stationTokenOf(w, idx);
    if (tk && !out.stations.includes(tk)) out.stations.push(tk);
  }
  return out;
}

/** 駅の表を読む前の軽い下見（職場・学校の語／寄り／沿線も・線も が無い通は表を読まない） */
export function mayHaveWorkplaceCue(text: string | null | undefined): boolean {
  const t = nf(text);
  return PLACE_OF_RE.test(t) || /(?<!最)寄り/.test(t) || LINE_ADD_RE.test(t);
}

/** お客様の1通（連投の束でもよい）から地域の手がかりを読む。無ければ null */
export function readWorkplaceAreaCue(text: string | null | undefined, idx: StationTokenIndex | null): WorkplaceAreaCue | null {
  const raw = String(text ?? "");
  if (!idx || !idx.size || !raw.trim() || SKIP_RE.test(raw)) return null;
  const townPending: string[] = [];
  const townStations: Record<string, string[]> = {};
  const pick = (x: string) => {
    const f = placesIn(x, idx);
    for (const t of f.towns) if (!townPending.includes(t)) townPending.push(t);
    Object.assign(townStations, f.townStations);
    return f.stations;
  };
  const kinds: WorkplaceCueKind[] = [], stations: string[] = [], lines: string[] = [], proposals: ConditionProposal[] = [];
  const ev: string[] = [];
  const addSt = (xs: string[]) => { for (const x of xs) if (!stations.includes(x)) stations.push(x); };
  for (const s of sentencesOf(nf(raw))) {
    const p = s.match(PLACE_OF_RE);
    if (p && p.index != null) {
      const tail = s.slice(p.index + p[0].length);
      const near = tail.search(NEAR_RE);
      const st = pick(near >= 0 ? tail.slice(0, near + 4) : tail.slice(0, 30));
      if (st.length) {
        kinds.push("workplace"); addSt(st); ev.push(s);
        proposals.push({ field: "commute", op: "set", value: st.map((x) => `${x}駅`), why: "workplace" });
      }
    }
    for (const m of s.matchAll(LEAN_RE)) {
      const st = pick(m[1]);
      if (!st.length) continue;
      if (!kinds.includes("lean")) kinds.push("lean");
      // 「難波寄りの心斎橋や本町側」は寄せる先の駅も足す案に入れる
      const after = s.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 20);
      const more = /^の/.test(after) ? pick(after.replace(/[がのは](?:方|ほう)?が?(?:有難|ありがた|嬉|うれ|助か|いい|良い).*$/, "")) : [];
      const all = [...st, ...more.filter((x) => !st.includes(x))];
      addSt(all); if (!ev.includes(s)) ev.push(s);
      proposals.push({ field: "area_station", op: "add", value: all, why: "lean" });
    }
    const l = s.match(LINE_ADD_RE);
    if (l) {
      kinds.push("line_add"); lines.push(l[1]); if (!ev.includes(s)) ev.push(s);
      proposals.push({ field: "area_station", op: "add", value: [/線$/.test(l[1]) ? l[1] : `${l[1]}沿線`], why: "line_add" });
    }
  }
  if (!proposals.length && !townPending.length) return null;
  return { kinds: [...new Set(kinds)], stations, lines, proposals, townPending, townStations, evidence: ev.join(" / ").slice(0, 120) };
}

/** スタッフに見せる1行（例「条件の変更の案（要確認）: 通勤先＝南森町駅・天満駅・扇町駅／希望エリアに JR沿線 を足す」） */
export function workplaceCueStaffLine(c: WorkplaceAreaCue): string {
  const parts: string[] = [];
  for (const p of c.proposals) {
    if (p.field === "commute") parts.push(`通勤先＝${p.value.join("・")}`);
    else parts.push(`希望エリアに ${p.value.join("・")} を足す`);
  }
  for (const [w, sts] of Object.entries(c.townStations ?? {})) parts.push(`${w}は近くの駅（${sts.join("・")}）で`);
  if (c.townPending.length) parts.push(`${c.townPending.join("・")} は所在地か駅か竹内さんに確認`);
  return `条件の変更の案（要確認）: ${[...new Set(parts)].join("／")}`;
}
