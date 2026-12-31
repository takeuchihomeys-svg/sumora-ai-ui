// app/lib/area-dictionary.ts — 分野の名前の辞書（正本1つ・純関数・DB なし・LLM なし）
//
// 2026-12-26 統括役（台帳 #1886・#1880・竹内さん 12/26 19時台「整理もちゃんとできるように仕組化／整理はかなり重要な部分となる」・KB 268aa254）:
//   本番 DB（12/26 19:20）: 台帳 work_items の分野は 1,781行で名前 68種類・空 360。直近7日の 449行だけで 38種類・空 32。
//   同じ分野に2つの名前（ブレイン/brain・試験/exam・返信/reply・物件検索/search・画像/image・見積/見積書・2通/2通目・統括/conductor）、
//   段や種類の名前が分野の欄に入る（土台 302・つなぎ・その他）、同じ名前で中身が違う（台帳の「費用」は API の費用・設計知見の「費用」はお客様の初期費用）。
//   → 分野ごとの輪の地図（#1880）・深掘り（#1885）・型の帳面（#1601）が名前で割れて、どこが弱いかが数えられない。
//
// 理解の書面（絶対ルール 8）:
//   ①形: 名前 → 分野の写し。1つの名前は、その出所（台帳・弱い所の表・設計知見）の中で1つの分野か「種類の名前」のどちらか1つにだけ当たる。
//      題から推すのは、名前が種類の名前か空の時だけ（AREA_DEFS の並びで最初に当たった分野・当たらなければ分野なし）。
//   ②前提: 入口＝work_items.area（ledger）・brain_weaknesses.area（weakness）・設計知見の分野 AREAS（kb・app/lib/design-knowledge-curation.ts）。
//      出口＝{ key, how }。how は label（名前で決めた）／title（題から推した）／none（推せない＝分野なし）／unknown（辞書に無い名前＝毎朝数える・推して埋めない）。
//   ③入れ物: 分野の列は1つ（area）だけで、種類（土台・つなぎ…）を入れる列が無い。列を足すのは DDL＝竹内さんの OK の後。だから種類の名前は KIND_LABELS で受けて分野は題から推す。
//      DB の行は書き換えない（寄せる時は案を見せてから・元の名前を残す＝別の台本）。
//   ④竹内さんの言葉の言い直し: 名前がばらばらだと分野ごとに数えられず、連携も改善も割れる。書く前に揃え、揃っていない物を毎朝数えて赤にする。
//
// 名前を足す時: AREA_DEFS の labels（台帳）・weakness（弱い所の表）か KIND_LABELS に足し、試験の名前の一覧（LIVE_LEDGER_LABELS）にも足す。
//   設計知見の分野（AREAS）を増やした時は kb にも足す（試験が AREAS の全部が写ることを見張る）。

export type AreaKey =
  | "reply" | "aix" | "brain" | "search" | "extension" | "estimate" | "viewing" | "initial_cost"
  | "material" | "grasp" | "conductor" | "owner_model" | "exam" | "api_cost" | "mechanism";
export type AreaSource = "ledger" | "weakness" | "kb";
export type AreaHow = "label" | "title" | "none" | "unknown";
export type AreaDef = {
  key: AreaKey;
  /** 正式の名前（朝の報告に出す名） */
  name: string;
  /** 台帳（work_items.area）の名前 */
  labels: ReadonlyArray<string>;
  /** 弱い所の表（brain_weaknesses.area）の名前 */
  weakness?: ReadonlyArray<string>;
  /** 設計知見の分野（design-knowledge-curation の AREAS の area） */
  kb?: string;
  /** 名前が種類か空の時に題から推す語（並びの順に当てる） */
  titleRe: RegExp;
  /** この分野に入れる物（迷った時に読む） */
  what: string;
};

/** 並び＝題から推す時に当てる順（狭い物を先・広い物を後） */
export const AREA_DEFS: ReadonlyArray<AreaDef> = [
  { key: "owner_model", name: "第2の竹内", labels: ["第2の竹内"], titleRe: /第2の竹内|第二の竹内|takeuchi_thoughts|takeuchi_predictions/, what: "竹内さんの考え方の写し（考え・予想・採点）" },
  { key: "estimate", name: "見積書", labels: ["見積書", "見積"], kb: "見積書", titleRe: /見積/, what: "見積書ツール・見積の AIX" },
  { key: "viewing", name: "内覧", labels: ["内覧"], kb: "内覧", titleRe: /内覧|待ち合わせ/, what: "内覧の日程・案内" },
  { key: "extension", name: "拡張", labels: ["拡張"], kb: "拡張", titleRe: /拡張|chrome-extension|Chrome|リアプロ|ITANDI|itandi|イタンジ|レインズ|REINS/, what: "Chrome 拡張（物件検索の画面操作）" },
  { key: "search", name: "物件検索", labels: ["物件検索", "search", "物件出し"], kb: "物件検索", titleRe: /物件検索|物件出し|物件の候補|ピックアップ|物件オススメ/, what: "物件の条件・候補・ピックアップ・物件出しツール" },
  { key: "api_cost", name: "API費用", labels: ["費用", "cost"], titleRe: /API ?の?費用|キャッシュの(効き|当たり)|トークン|区切り|予算|単価|課金/, what: "LLM の API の費用・キャッシュ（お客様の初期費用ではない）" },
  { key: "initial_cost", name: "初期費用", labels: [], kb: "費用", titleRe: /初期費用|カード手数料|分割払い/, what: "お客様に説明する初期費用・分割（設計知見の「費用」）" },
  { key: "aix", name: "AIX", labels: ["AIX", "aix", "2通", "2通目"], weakness: ["aix"], kb: "AIX", titleRe: /AIX/, what: "AIX のボタン・ピッカー・AIX の文（2通目を含む）" },
  { key: "reply", name: "返信", labels: ["返信", "reply", "line-reply", "final-check", "文", "返信の文", "返信の一致", "自動返信", "訴求", "信頼"], weakness: ["writer"], kb: "返信", titleRe: /返信|下書き|書き手|文の一致|final-check|最終チェック|言い回し|挨拶/, what: "返信の下書き・書き手・文の組み立て（訴求・信頼の作り方を含む）" },
  { key: "conductor", name: "統括", labels: ["統括", "conductor", "誘導"], weakness: ["conductor"], titleRe: /統括|つなぎの切れ|誘導|作戦/, what: "統括（次の一手・つなぎ・申込への誘導）" },
  { key: "grasp", name: "把握", labels: ["状況", "把握", "時系列", "地図", "申込までの地図", "こだわりの地図", "約束", "要件", "申込", "行動台帳"], titleRe: /把握|状況|地図|時系列|約束|要件|申込/, what: "今の状況の読み・地図・約束・要件・申込の段" },
  { key: "material", name: "材料", labels: ["材料", "RAG", "画像", "image", "会社の事実", "deal_outcomes"], weakness: ["memory"], titleRe: /材料|RAG|画像|資料|バックデータ|会社の事実|分からない事|帳面/, what: "ブレインに届ける材料・RAG・画像の読み・バックデータ" },
  { key: "brain", name: "ブレイン", labels: ["ブレイン", "brain", "ブレインの健康", "道", "返信かAIX"], weakness: ["brain"], kb: "ブレイン", titleRe: /ブレイン|brain|判断/, what: "ブレインの判断（道・返信か AIX か・本質）と健康（時間切れ）" },
  { key: "exam", name: "試験", labels: ["試験", "exam", "影"], weakness: ["exam"], titleRe: /試験|exam|問題集|採点/, what: "試験・影の比べ・採点" },
  { key: "mechanism", name: "仕組み", labels: ["改善の流れ", "見張り", "物差し", "指摘の点検", "指摘の帳面", "作業場所の棚卸し", "合流", "台帳", "自己改善", "学び", "設計知見", "DB", "ops"], titleRe: /台帳|流れの点検|見張り|物差し|合流|tsc|型の点検|設計知見|整理|作業員|柱|自己改善|cron|work_log|スイッチ/, what: "改善の仕組み（台帳・流れの点検・見張り・物差し・合流・DB の土台）" },
];

/** 分野ではなく種類（段・作業の形）の名前。これが入った行の分野は題から推す */
export const KIND_LABELS: ReadonlyArray<string> = ["土台", "foundation", "つなぎ", "連携", "その他", "quality", "LINE"];

/** 名前のゆれを1つに（前後の空白・全角半角・英字の大小） */
export function normLabel(s: string | null | undefined): string {
  return String(s ?? "").normalize("NFKC").trim().toLowerCase();
}

type Index = Map<string, AreaKey>;
function buildIndex(source: AreaSource): Index {
  const m: Index = new Map();
  for (const d of AREA_DEFS) {
    const names = source === "ledger" ? d.labels : source === "weakness" ? (d.weakness ?? []) : d.kb ? [d.kb] : [];
    for (const n of names) {
      const k = normLabel(n);
      const was = m.get(k);
      if (was && was !== d.key) throw new Error(`area-dictionary: 名前「${n}」が ${was} と ${d.key} の2つに当たる（${source}）`);
      m.set(k, d.key);
    }
  }
  return m;
}
const INDEX: Record<AreaSource, Index> = { ledger: buildIndex("ledger"), weakness: buildIndex("weakness"), kb: buildIndex("kb") };
const KIND = new Set(KIND_LABELS.map(normLabel));

export type AreaPick = { key: AreaKey | null; how: AreaHow; raw: string | null };

/** 題から推す（AREA_DEFS の並びで最初に当たった分野・当たらなければ null） */
export function areaFromTitle(title: string | null | undefined): AreaKey | null {
  const t = String(title ?? "");
  if (!t.trim()) return null;
  for (const d of AREA_DEFS) if (d.titleRe.test(t)) return d.key;
  return null;
}

/**
 * 行の分野。名前が辞書にあれば label。名前が種類か空なら題から推す（title・推せなければ none）。
 * 辞書に無い名前は unknown（key は null・推して埋めない＝毎朝数えて辞書を足す）
 */
export function areaOf(row: { area?: string | null; title?: string | null }, source: AreaSource = "ledger"): AreaPick {
  const raw = row.area == null ? null : String(row.area);
  const k = normLabel(raw);
  if (k) {
    const hit = INDEX[source].get(k);
    if (hit) return { key: hit, how: "label", raw };
    if (!KIND.has(k)) return { key: null, how: "unknown", raw };
  }
  const t = areaFromTitle(row.title);
  return t ? { key: t, how: "title", raw } : { key: null, how: "none", raw };
}

/** 分野の正式の名前（null＝分野なし） */
export function areaName(key: AreaKey | null | undefined): string {
  return AREA_DEFS.find((d) => d.key === key)?.name ?? "分野なし";
}

/** 設計知見の分野の名 → 分野（AREAS の area） */
export function areaOfKb(kbArea: string | null | undefined): AreaKey | null {
  return INDEX.kb.get(normLabel(kbArea)) ?? null;
}

export type AreaTally = {
  rows: number;
  byArea: Array<{ key: AreaKey | null; name: string; n: number; label: number; title: number }>;
  /** 辞書に無い名前（多い順） */
  unknown: Array<{ label: string; n: number }>;
  /** 名前が空（題から推せた物も含む） */
  empty: number;
  /** 名前が種類の名前 */
  kind: number;
  /** 題から推した数（空＋種類のうち推せた物） */
  guessed: number;
  /** 分野なし（空か種類で、題からも推せない） */
  none: number;
};

/** 行の分野の数え（朝の整理の点検と輪の地図が使う） */
export function areaTally(rows: ReadonlyArray<{ area?: string | null; title?: string | null }>, source: AreaSource = "ledger"): AreaTally {
  const by = new Map<string, { key: AreaKey | null; name: string; n: number; label: number; title: number }>();
  const unk = new Map<string, number>();
  let empty = 0, kind = 0, guessed = 0, none = 0;
  for (const r of rows) {
    const p = areaOf(r, source);
    const k = normLabel(r.area);
    if (!k) empty++;
    else if (KIND.has(k)) kind++;
    if (p.how === "unknown") { unk.set(String(r.area).trim(), (unk.get(String(r.area).trim()) ?? 0) + 1); continue; }
    if (p.how === "title") guessed++;
    if (p.how === "none") none++;
    const id = p.key ?? "_none";
    const cur = by.get(id) ?? { key: p.key, name: areaName(p.key), n: 0, label: 0, title: 0 };
    cur.n++;
    if (p.how === "label") cur.label++;
    if (p.how === "title") cur.title++;
    by.set(id, cur);
  }
  return {
    rows: rows.length,
    byArea: [...by.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)),
    unknown: [...unk.entries()].map(([label, n]) => ({ label, n })).sort((a, b) => b.n - a.n || a.label.localeCompare(b.label)),
    empty, kind, guessed, none,
  };
}
