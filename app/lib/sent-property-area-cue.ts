// app/lib/sent-property-area-cue.ts — お客様が自分で送ってきた物件（画像・URL）の駅から、希望エリアに足すかの候補を作る（純関数・LLM なし・DB なし）
//
// 2026-12-08 作業員A（統括役の決め・案 C・竹内さん 12/08「ブレインを活かしてより良くできる部分」・KB e54c0e34）:
//   customer-sent-property は物件の値（駅・徒歩・家賃…）を取って順位付け（pickup-rank）の材料にしているが、地域の好み・検索の条件には届いていない
//   （180日で画像 362枚・URL 543通）。送ってきた物件の駅が希望エリアに無い時だけ「足すか確かめる」候補にする。
//   向き（気に入った／高いので無し）はここで決めない（P0 9eb6aa9c 判断はブレイン）＝一言（words）をそのまま添えてスタッフが読む。
//   駅は D の正本（station-token-index）に完全一致で寄る物だけ。希望エリアに既にある駅（同じ token）は出さない。
//   スイッチ SENT_PROPERTY_AREA_CUE（STAGED・既定 off）。最初は記録だけ。
// テスト: app/lib/__tests__/sent-property-area-cue.test.ts
import { stationTokenOf, type StationTokenIndex } from "./station-token-index";
import { stagedOn } from "./switch-stage";
import { wardOfStation } from "./osaka-geo";

export const sentPropertyAreaCueOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}) =>
  stagedOn("SENT_PROPERTY_AREA_CUE", env, { kind: "off" });

export type SentItemLike = { station: string | null; at: string | null; words: string | null; expired?: boolean };
export type SentAreaCandidate = { station: string; count: number; latestAt: string | null; words: string[] };

/** 希望エリアの語を D の正本の token にした集合（区切り・周辺の語は外す） */
export function desiredAreaTokens(desiredArea: string | null | undefined, idx: StationTokenIndex): Set<string> {
  const out = new Set<string>();
  for (const part of String(desiredArea ?? "").split(/[・、,，/／\s()（）]+/)) {
    const w = part.replace(/(?:周辺|付近|辺り|あたり|近辺|近く|方面|エリア)$/, "").replace(/駅$/, "").trim();
    if (!w) continue;
    const tk = stationTokenOf(w, idx);
    if (tk) out.add(tk);
  }
  return out;
}

// 希望エリアが範囲の言い方（〇km圏内・〇分以内・〇〇沿線・〇〇〜〇〇）の時は、駅が中か外かを決められない＝候補を出さない
//   （当て直しで「堺筋本町駅から12km圏内」の人に荒本・喜連瓜破を出していた）
const RANGE_AREA_RE = /圏内|km|ｋｍ|キロ|分以内|分圏|沿線|線沿い|[〜～]/;
/** 希望エリアの区・市（「西区」「大阪市北区」→ 大阪市西区 等）。駅の区がこの中なら希望エリアの中とみなす */
function desiredWards(desiredArea: string): string[] {
  const out: string[] = [];
  for (const m of desiredArea.matchAll(/(?:大阪市)?([一-鿿]{1,4}区)|([一-鿿]{1,4}市)/g)) out.push(m[1] ? m[1] : m[2]);
  return out;
}

/** 送ってきた物件の駅のうち、希望エリアに無い物（多い順・同数は新しい順）。表が読めない時・範囲の言い方の時は空 */
export function sentAreaCandidates(items: ReadonlyArray<SentItemLike>, desiredArea: string | null | undefined, idx: StationTokenIndex | null): SentAreaCandidate[] {
  if (!idx || !idx.size) return [];
  if (RANGE_AREA_RE.test(String(desiredArea ?? ""))) return [];
  const have = desiredAreaTokens(desiredArea, idx);
  const wards = desiredWards(String(desiredArea ?? ""));
  const inWard = (tk: string) => { const w = wardOfStation(tk); return !!w && wards.some((x) => w.endsWith(x)); };
  const by = new Map<string, SentAreaCandidate>();
  for (const it of items) {
    if (!it.station) continue;
    const tk = stationTokenOf(String(it.station).replace(/駅$/, "").trim(), idx);
    if (!tk || have.has(tk) || inWard(tk)) continue;
    const c = by.get(tk) ?? { station: tk, count: 0, latestAt: null, words: [] };
    c.count++;
    if (it.at && (!c.latestAt || it.at > c.latestAt)) c.latestAt = it.at;
    if (it.words && c.words.length < 2) c.words.push(it.words.slice(0, 40));
    by.set(tk, c);
  }
  return [...by.values()].sort((a, b) => b.count - a.count || String(b.latestAt).localeCompare(String(a.latestAt)));
}

/** スタッフに見せる1行（例「条件の変更の案（要確認）: お客様が送ってきた物件の駅 十三（2件）・塚本（1件）は希望エリアに無い。足すか確かめる」） */
export function sentAreaStaffLine(cs: ReadonlyArray<SentAreaCandidate>, max = 3): string {
  if (!cs.length) return "";
  const head = cs.slice(0, max).map((c) => `${c.station}（${c.count}件）`).join("・");
  return `条件の変更の案（要確認）: お客様が送ってきた物件の駅 ${head} は希望エリアに無い。足すか確かめる`;
}
