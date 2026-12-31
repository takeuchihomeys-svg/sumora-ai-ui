// app/lib/ledger-area-dict.ts — 台帳（work_items.area）の分野の名前の辞書（正本1つ・純関数だけ・LLM 0・DB 0）
//
// 2026-12-27 統括役（竹内さん 12/26 19時台「整理もちゃんとできるように仕組化／整理はかなり重要な部分となる」・KB 268aa254・柱9 #1886）:
//   台帳の分野の欄は 28 本の書く台本がそれぞれの字で書いていて、12/27 22時に 71種類・空 367行・種類の名前「土台」325行
//   （英語と日本語の割れ brain/ブレイン・exam/試験・cost/費用・search/物件検索・reply/返信・image/画像・conductor/統括 等）。
//   分野で引くと同じ分野の行が割れて見えず、同じ事を別々に作る（把握できない・質が落ちる）。
//   ここを正本1つにする:
//     ① 正式の名前（書く時はこれ）と言い換え（今の台帳にある名前は全部どこかに入れた＝「辞書に無い名前」は新しく書かれた物だけ）
//     ② 分野でない種類の名前（土台・その他 等）＝空と同じ扱い・題から推す
//     ③ 題から推す語の順（上から見て最初に当たった分野。柱の行【絶対・柱N】は推さない）
//   使う所: 毎朝の整理の点検（app/lib/db-tidy.ts の tidy:ledger_area_unknown7・tidy:ledger_area_empty7）・
//   書く台本（#1886 ②・次）・今ある行の寄せ（#1886 ④・案を見せてから・元の名前は消さない）。
//   名前を足す時はここに1行と app/lib/__tests__/ledger-area-dict.test.ts の試験を足す。

export type LedgerAreaEntry = {
  /** 正式の名前（書く時はこれ） */
  name: string;
  /** 言い換え（今の台帳にある名前・英語・古い名前）。書く時は正式の名前に直す */
  aliases: readonly string[];
  /** 何の分野か（1行） */
  note: string;
};

/** 正式の名前と言い換え（並びは見やすさだけ・判定には使わない） */
export const LEDGER_AREAS: readonly LedgerAreaEntry[] = [
  { name: "返信", aliases: ["reply", "line-reply", "返信の文", "返信の一致", "自動返信", "文", "訴求", "誘導", "要件", "会社の事実", "final-check", "LINE", "書き手", "writer"], note: "返信の文・書き手・最後の点検・LINE の受け口" },
  { name: "2通目", aliases: ["2通"], note: "AIX の後の2通目" },
  { name: "AIX", aliases: ["AIX-META"], note: "AIX のボタン・ピッカー・AIX の文" },
  { name: "ブレイン", aliases: ["brain", "ブレインの健康", "影", "道", "返信かAIX", "判断"], note: "ブレインの判断・道・影の比べ・健康" },
  { name: "統括", aliases: ["conductor", "統括ブレイン"], note: "統括のブレイン（確認の順・候補を絞る）" },
  { name: "第2の竹内", aliases: ["第二の竹内", "second-takeuchi"], note: "第2の竹内（記録・考え・予想）" },
  { name: "地図", aliases: ["申込までの地図", "こだわりの地図", "map"], note: "流れの地図（駅・分かれ道・細かい状態）" },
  { name: "把握", aliases: ["状況", "時系列", "situation"], note: "今の状況の把握・時系列" },
  { name: "約束", aliases: ["promise"], note: "約束の帳面・期限" },
  { name: "物件検索", aliases: ["search", "property_search"], note: "物件検索（リアプロ・itandi・レインズ）の手順と学び" },
  { name: "拡張", aliases: ["extension", "Chrome拡張"], note: "Chrome 拡張（画面の動き）" },
  { name: "物件出し", aliases: ["pickup"], note: "物件出しツール" },
  { name: "見積書", aliases: ["見積", "estimate"], note: "見積書ツール" },
  { name: "内覧", aliases: ["viewing"], note: "内覧の日程・案内" },
  { name: "申込", aliases: ["apply"], note: "申込の手前の書類・状態" },
  { name: "費用", aliases: ["cost", "API費用"], note: "API の費用・枠" },
  { name: "画像", aliases: ["image"], note: "画像・写真の読み" },
  { name: "RAG", aliases: [], note: "RAG・埋め込み・近い事例" },
  { name: "試験", aliases: ["exam"], note: "試験の問題・係・物差しの試験" },
  { name: "物差し", aliases: ["quality", "見張り", "metric"], note: "物差し・見張り（quality_daily）" },
  { name: "指摘", aliases: ["指摘の点検", "指摘の帳面", "owner-fb"], note: "竹内さんの指摘の点検" },
  { name: "DB", aliases: ["台帳", "設計知見", "行動台帳", "カルテ", "deal_outcomes", "データベース", "整理", "バックデータ"], note: "表・台帳・設計知見・整理整頓" },
  { name: "改善の流れ", aliases: ["自己改善", "仕組み", "合流", "ops", "作業場所の棚卸し", "連携", "つなぎ", "学び"], note: "改善の流れ（点検・合流・作業員・連携の数え）" },
];

/** 分野でない種類の名前（分野の欄に入っていたら空と同じ＝題から推す）。12/27: 土台 325・その他 21・信頼 8・foundation 2 */
export const LEDGER_KIND_WORDS: readonly string[] = ["土台", "foundation", "その他", "信頼"];

/** 題から推す（ledgerAreaFromTitle）の見る順:
 *  ⓪ 題の頭が辞書の名前（正式・言い換え・長い物から）で、次の字が区切り（空白・記号・の を が は に で と も）＝その分野
 *  ① 点検の台本が付ける決まった頭（LEDGER_AREA_TITLE_HEADS）
 *  ② スイッチの名前で始まる題（BRAIN_FRESH_… 等）は名前の頭（LEDGER_SWITCH_PREFIX_AREAS・意味が1つに決まる頭だけ）。
 *     頭で決まらない時は ③ の語だけを見る（説明の「作業員」「台帳」のような広い語では推さない）
 *  ③ 中身の語（LEDGER_AREA_TITLE_RULES）は題で先に出た語を採る（括弧の中は後回し・同じ場所なら上の行）
 *  ④ 広い語（LEDGER_BROAD_AREAS＝改善の流れ・DB・物差し）は ③ が無い時だけ。
 *  2026-12-28 統括役（#1886 ④・12/27 22:59 の目の読みで1〜2割の外れ）: 上から順に最初に当たった分野にしていた時は、
 *    スイッチの行の説明の「作業員」「台帳」・括弧の中に並べた語・「初期費用」（お客様の費用）・「統括Pro」（リアプロの拡張）が先に当たっていた。
 *    外れの分野は空より悪い（引いた時に別の分野に紛れる）ので、決まらない時は空のまま（毎朝の点検が数える）。
 *  「統括役」は統括（統括のブレイン）でない＝統括の語は「役」が続く時は見ない */
export const LEDGER_AREA_TITLE_HEADS: ReadonlyArray<readonly [RegExp, string]> = [
  [/^改善の流れの詰まり/, "改善の流れ"],
  [/^決めが本番に入っていない/, "改善の流れ"],
  [/^拾い直し/, "改善の流れ"],
  [/^作業場所の途中/, "改善の流れ"],
  [/^束\s*[:：]/, "DB"],
  [/^地図の弱い節/, "地図"],
  // 2027-01-01 統括役（#1886 ②・朝の数 tidy:ledger_area_empty7 が 1→6）: check-count-verified（count-verified.ts の countGapsForLedger）が
  //   毎朝 addFoundGaps で足す行。中身の語（数え・台本）では推せず空で入っていた（#2209・#2210）。分野は型の帳面（pattern-book・core:count_unverified）と同じ「物差し」
  [/^数え方を実物で照らしていない/, "物差し"],
];
/** 中身の語（並びは同じ場所で当たった時の順）。「初期費用」はお客様の費用＝API の費用に入れない */
export const LEDGER_AREA_TITLE_RULES: ReadonlyArray<readonly [RegExp, string]> = [
  [/物件検索|検索の順|広げて検索|リアプロ|realpro|統括Pro|itandi|レインズ|REINS/i, "物件検索"],
  [/拡張|Chrome|chrome-extension/i, "拡張"],
  [/物件出し/, "物件出し"],
  [/第2の竹内|第二の竹内|second-takeuchi|takeuchi_(?:thoughts|predictions|records)/i, "第2の竹内"],
  [/AIX|ピッカー/, "AIX"],
  [/見積/, "見積書"],
  [/内覧/, "内覧"],
  [/申込までの地図|地図|分かれ道|細かい状態|conductor_turn_vectors|scene-tree/i, "地図"], // 「申込までの地図」は申込と同じ場所で当たる＝上の行の地図を採る
  [/申込/, "申込"],
  [/2通目/, "2通目"],
  [/RAG|近い事例|埋め込み|embedding/i, "RAG"],
  [/画像|写真|Vision|OCR/i, "画像"],
  [/(?<!初期)費用|OpenAI の枠|API の額/, "費用"],
  [/約束/, "約束"],
  [/試験|brain-exam|exam_runs/i, "試験"],
  [/把握|時系列|situation_now/i, "把握"],
  [/統括(?!役)/, "統括"],
  [/ブレイン|brain-core|brain_/i, "ブレイン"],
  [/返信|書き手|下書き|文の一致|final-check|line-reply/i, "返信"],
  [/物差し|見張り|quality_daily/i, "物差し"],
  [/指摘|owner-fb|owner_feedback/i, "指摘"],
  [/台帳|設計知見|work_items|work_log|整理/i, "DB"],
  [/流れの点検|改善の流れ|合流|作業員|係の|止まり|詰まり|連携|スイッチ/, "改善の流れ"],
];
/** 広い語の分野（中身の語が当たらない時だけ・スイッチの行では使わない） */
export const LEDGER_BROAD_AREAS: ReadonlySet<string> = new Set(["改善の流れ", "DB", "物差し"]);
/** スイッチの名前の頭→分野（意味が1つに決まる頭だけ・長い頭から見る）。CONDITION_・SECOND_・PICKUP_ のように分野が割れる頭は書かない（③ の語で見る） */
export const LEDGER_SWITCH_PREFIX_AREAS: ReadonlyArray<readonly [string, string]> = [
  ["SECOND_APPEAL_", "返信"], ["SECOND_PREF_", "物件検索"], ["COMPANY_FACT_", "返信"], ["APPLY_ROUTE_", "地図"],
  ["BRAIN_", "ブレイン"], ["AIX_", "AIX"], ["PREVAIX_", "AIX"], ["COMPOSE_", "返信"], ["FC_", "返信"], ["REPLY_", "返信"], ["ACK_", "返信"], ["WRITER_", "返信"],
  ["IMAGE_", "画像"], ["EXAM_", "試験"], ["CONDUCTOR_", "統括"], ["ROUTE_", "地図"], ["PROMISE_", "約束"], ["VIEWING_", "内覧"], ["ESTIMATE_", "見積書"],
  ["SEARCH_", "物件検索"], ["RAG_", "RAG"],
];
/** スイッチの名前で始まる題（前に「W2:」のような持ち主が付く事がある）。NFKC の後の形（：→:・（→(） */
const SWITCH_HEAD = /^(?:W\d+\s*:\s*)?([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)(?=$|[\s:(、・])/;
const SWITCH_PREFIXES_LONG_FIRST = [...LEDGER_SWITCH_PREFIX_AREAS].sort((a, b) => b[0].length - a[0].length);
/** 括弧の中を除いた題（入れ子は内から・NFKC の後の形） */
function titleOutsideParens(t: string): string {
  let s = t, prev = "";
  while (s !== prev) { prev = s; s = s.replace(/\([^()]*\)/g, " "); }
  return s;
}
/** 題で一番先に当たった語の分野（同じ場所なら上の行）。broad で広い語だけ・広い語でない語だけを見る */
function earliestTitleArea(t: string, broad: boolean): string | null {
  let best: { i: number; area: string } | null = null;
  for (const [re, area] of LEDGER_AREA_TITLE_RULES) {
    if (LEDGER_BROAD_AREAS.has(area) !== broad) continue;
    const m = re.exec(t);
    if (m && (best === null || m.index < best.i)) best = { i: m.index, area };
  }
  return best?.area ?? null;
}
/** 括弧の外で先に → 無ければ題の全部で（③ または ④） */
function titleWordArea(t: string, broad: boolean): string | null {
  return earliestTitleArea(titleOutsideParens(t), broad) ?? earliestTitleArea(t, broad);
}

/** 柱の行（推さない） */
const PILLAR_HEAD = /^【絶対・柱\d+】/;

/** 比べる形（全角半角を揃え・前後の空白を取り・英字は小文字＝「aix」「rag」のような大小だけの言い換えは要らない） */
export function ledgerAreaKey(s: string | null | undefined): string {
  return String(s ?? "").normalize("NFKC").trim().toLowerCase();
}

type Hit = { area: string; how: "name" | "alias" };
const BY_KEY: ReadonlyMap<string, Hit> = (() => {
  const m = new Map<string, Hit>();
  for (const e of LEDGER_AREAS) m.set(ledgerAreaKey(e.name), { area: e.name, how: "name" });
  for (const e of LEDGER_AREAS) for (const a of e.aliases) { const k = ledgerAreaKey(a); if (!m.has(k)) m.set(k, { area: e.name, how: "alias" }); }
  return m;
})();
const KIND_KEYS: ReadonlySet<string> = new Set(LEDGER_KIND_WORDS.map(ledgerAreaKey));
/** 題の頭で見る名前（長い物から＝「2通目」を「2通」より先・「AIX-META」を「AIX」より先） */
const HEAD_KEYS: ReadonlyArray<readonly [string, string]> = [...BY_KEY].map(([k, v]) => [k, v.area] as const).sort((a, b) => b[0].length - a[0].length || a[0].localeCompare(b[0]));
/** 頭の名前の次に来てよい字（区切り・助詞）。漢字や英字が続く時は別の語（例: 「文字」「統括役」「brain-core」） */
const HEAD_NEXT = /^(?:$|[\s:：・、。,.（(「【\[／/]|[のをがはにでとも])/;
/** 題の頭が辞書の名前ならその分野（無ければ null） */
export function ledgerAreaFromTitleHead(title: string | null | undefined): string | null {
  const t = ledgerAreaKey(title);
  for (const [k, area] of HEAD_KEYS) if (t.startsWith(k) && HEAD_NEXT.test(t.slice(k.length))) return area;
  return null;
}

/** 名前の読み: name＝正式の名前／alias＝言い換え（正式の名前に直す）／kind＝種類の名前（分野でない）／empty＝空／unknown＝辞書に無い */
export type LedgerAreaHow = "name" | "alias" | "kind" | "empty" | "unknown";

/** 分野の欄の名前を辞書で読む（題は見ない）。area は正式の名前・種類の名前と空と辞書に無い名前は null */
export function ledgerAreaOf(raw: string | null | undefined): { area: string | null; how: LedgerAreaHow; raw: string } {
  const r = String(raw ?? "").trim();
  const k = ledgerAreaKey(r);
  if (!k) return { area: null, how: "empty", raw: r };
  const hit = BY_KEY.get(k);
  if (hit) return { area: hit.area, how: hit.how, raw: r };
  if (KIND_KEYS.has(k)) return { area: null, how: "kind", raw: r };
  return { area: null, how: "unknown", raw: r };
}

/** スイッチの頭の表の自己点検（悪い入力を止める）: 頭は英大字と _ で終わる・先は辞書の正式の名前・同じ頭が2回無い */
export function ledgerSwitchPrefixProblems(prefixes: ReadonlyArray<readonly [string, string]>, areas: readonly LedgerAreaEntry[]): string[] {
  const names = new Set(areas.map((e) => e.name));
  const out: string[] = [];
  const seen = new Set<string>();
  for (const [p, area] of prefixes) {
    if (!/^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*_$/.test(p)) out.push(`頭「${p}」の形が違う（英大字で始まり _ で終わる）`);
    if (!names.has(area)) out.push(`頭「${p}」の先「${area}」が辞書の正式の名前に無い`);
    if (seen.has(p)) out.push(`頭「${p}」が2回`);
    seen.add(p);
  }
  return out;
}

/** スイッチの名前で始まる題なら、その名前（無ければ null） */
export function ledgerSwitchHeadOf(title: string | null | undefined): string | null {
  return SWITCH_HEAD.exec(String(title ?? "").normalize("NFKC").trim())?.[1] ?? null;
}

/** 題から推す（見る順は LEDGER_AREA_TITLE_HEADS の上の注 ⓪〜④）。柱の行・空の題は null・決まらない時も null */
export function ledgerAreaFromTitle(title: string | null | undefined): string | null {
  const t = String(title ?? "").normalize("NFKC").trim();
  if (!t || PILLAR_HEAD.test(t)) return null;
  const head = ledgerAreaFromTitleHead(t);
  if (head) return head;
  for (const [re, area] of LEDGER_AREA_TITLE_HEADS) if (re.test(t)) return area;
  const sw = ledgerSwitchHeadOf(t);
  if (sw) {
    const hit = SWITCH_PREFIXES_LONG_FIRST.find(([p]) => sw.startsWith(p));
    return hit ? hit[1] : titleWordArea(t, false);
  }
  return titleWordArea(t, false) ?? titleWordArea(t, true);
}

/** 書く時・寄せる時の決め: 名前が辞書にあればその正式の名前・空と種類の名前は題から推す・辞書に無い名前は推さない（辞書に足すのが先） */
export function resolveLedgerArea(raw: string | null | undefined, title: string | null | undefined): {
  area: string | null; how: LedgerAreaHow; fromTitle: boolean; raw: string;
} {
  const r = ledgerAreaOf(raw);
  if (r.how === "empty" || r.how === "kind") {
    const t = ledgerAreaFromTitle(title);
    return { area: t, how: r.how, fromTitle: t !== null, raw: r.raw };
  }
  return { area: r.area, how: r.how, fromTitle: false, raw: r.raw };
}

/** 書く時の分野（#1886 ②・書く台本はここを通す）: 辞書の名前・言い換え→正式の名前／空・種類の名前→題から推す（推せなければ null）／
 *  辞書に無い名前→そのまま残す（毎朝の点検が「辞書に無い名前」で出す＝辞書に足す合図・黙って消さない） */
export function ledgerAreaForWrite(raw: string | null | undefined, title: string | null | undefined): string | null {
  const r = resolveLedgerArea(raw, title);
  if (r.how === "unknown") return r.raw || null;
  return r.area;
}

/** 今ある行の寄せ直しの1件（#1886 ④）。from＝元の名前（記録のファイルに残す・消さない） */
export type LedgerAreaRemap = { id: number; from: string | null; to: string; how: LedgerAreaHow };
export type LedgerAreaRemapPlan = {
  changes: LedgerAreaRemap[];
  /** もう正式の名前（そのまま） */
  same: number;
  /** 動かさない: 推せない種類の名前・推せない空・辞書に無い名前（書いても得る物が無い・毎朝の点検が数え続ける） */
  stay: { kind: number; empty: number; unknown: number };
  /** 元→先の組（多い順） */
  pairs: Array<{ from: string | null; to: string; n: number }>;
};

/** 今ある行の寄せ直しの案（#1886 ④・書く前に数えて見せる・LLM 0）: 言い換えと形の違う正式の名前→正式の名前／
 *  空・種類の名前→題から推せた時だけ／推せない物と辞書に無い名前は動かさない */
export function ledgerAreaRemapPlan(rows: ReadonlyArray<{ id: number; area?: string | null; title?: string | null }>): LedgerAreaRemapPlan {
  const changes: LedgerAreaRemap[] = [];
  let same = 0;
  const stay = { kind: 0, empty: 0, unknown: 0 };
  for (const row of rows) {
    const from = row.area ?? null;
    const x = resolveLedgerArea(from, row.title);
    if (x.how === "unknown") { stay.unknown++; continue; }
    if (!x.area) { if (x.how === "kind") stay.kind++; else stay.empty++; continue; }
    if (x.area === from) { same++; continue; }
    changes.push({ id: row.id, from, to: x.area, how: x.how });
  }
  const byPair = new Map<string, { from: string | null; to: string; n: number }>();
  for (const c of changes) {
    const k = `${c.from === null ? "\u0000" : c.from}\u0001${c.to}`;
    const e = byPair.get(k);
    if (e) e.n++; else byPair.set(k, { from: c.from, to: c.to, n: 1 });
  }
  const pairs = [...byPair.values()].sort((a, b) => b.n - a.n || String(a.from).localeCompare(String(b.from)) || a.to.localeCompare(b.to));
  return { changes, same, stay, pairs };
}

export type LedgerAreaTally = {
  rows: number;
  name: number;
  alias: number;
  kind: number;
  empty: number;
  unknown: number;
  /** 辞書に無い名前（多い順） */
  unknownNames: Array<{ name: string; n: number }>;
  /** 言い換えで書かれた名前（多い順・to＝正式の名前） */
  aliasNames: Array<{ name: string; to: string; n: number }>;
  /** 種類の名前（多い順） */
  kindNames: Array<{ name: string; n: number }>;
};

/** 行の分野の欄を数える（毎朝の整理の点検・寄せる前の数） */
export function ledgerAreaTally(rows: ReadonlyArray<{ area?: string | null }>): LedgerAreaTally {
  const t: LedgerAreaTally = { rows: rows.length, name: 0, alias: 0, kind: 0, empty: 0, unknown: 0, unknownNames: [], aliasNames: [], kindNames: [] };
  const unk = new Map<string, number>(), ali = new Map<string, { to: string; n: number }>(), kin = new Map<string, number>();
  for (const row of rows) {
    const r = ledgerAreaOf(row.area);
    t[r.how]++;
    if (r.how === "unknown") unk.set(r.raw, (unk.get(r.raw) ?? 0) + 1);
    if (r.how === "kind") kin.set(r.raw, (kin.get(r.raw) ?? 0) + 1);
    if (r.how === "alias") { const c = ali.get(r.raw); if (c) c.n++; else ali.set(r.raw, { to: r.area ?? "", n: 1 }); }
  }
  const byN = <T extends { n: number; name: string }>(a: T, b: T) => b.n - a.n || a.name.localeCompare(b.name);
  t.unknownNames = [...unk].map(([name, n]) => ({ name, n })).sort(byN);
  t.kindNames = [...kin].map(([name, n]) => ({ name, n })).sort(byN);
  t.aliasNames = [...ali].map(([name, v]) => ({ name, to: v.to, n: v.n })).sort(byN);
  return t;
}

/** 辞書の自己点検（純関数）: 同じ名前が2つの分野にある・言い換えが別の正式の名前と同じ・種類の名前が辞書の名前と同じ・空の名前。0 本が正しい */
export function ledgerAreaDictProblems(entries: ReadonlyArray<LedgerAreaEntry>, kinds: ReadonlyArray<string>): string[] {
  const out: string[] = [];
  const owner = new Map<string, string>();
  for (const e of entries) {
    for (const n of [e.name, ...e.aliases]) {
      const k = ledgerAreaKey(n);
      if (!k) { out.push(`空の名前（${e.name}）`); continue; }
      const prev = owner.get(k);
      if (prev && prev !== e.name) out.push(`「${n}」が ${prev} と ${e.name} の2つにある`);
      else if (prev === e.name && n !== e.name) out.push(`「${n}」が ${e.name} に2回ある`);
      owner.set(k, e.name);
    }
  }
  for (const w of kinds) {
    const k = ledgerAreaKey(w);
    if (!k) out.push("空の種類の名前");
    else if (owner.has(k)) out.push(`種類の名前「${w}」が分野 ${owner.get(k)} の名前にもある`);
  }
  return out;
}
