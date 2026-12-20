// scripts/lib/estimate-viewing-split.ts — 見積書送る か 内覧の誘導 かの分かれ目（純関数・DB なし・LLM なし）
//
// 2026-12-10 作業員F（竹内さんの決め 12/10・KB P1・統括役の頼み）:
//   「見積おくるときは基本的に会話の流れでわかる 見積作ってほしいのかどうか そこ判断する力をちゃんと上げればより質が上がる
//    こんなのは過去のLINEみればどこで判断されているのかもちゃんと把握できるし理解もできる このようにすればAIXの判断のズレも改善されるようになる」
//   「内覧にもっていった方が契約の確立もあがる」
//   過去の実送信で、スタッフが AIX【見積書送る】を送った番と、内覧へ誘った番（AIX【内覧調整】か内覧の日程を聞く文）を集め、
//   その手前のお客様の言葉の型（費用・見積／申込の意思／内覧の言葉／関心だけ）で分ける。結果の記録（deal_outcomes）とつないで、その後の内覧・申込・成約の率を出す。
//   出力の材料の行は aix-boundary の Boundary と同じ形（id・aix・vs・when・take・source）。答えの規則ではなく材料（相関であって因果ではない）。

export type SplitAction = "estimate" | "viewing";
/** お客様の手前の言葉の型（強い順に1つ） */
export type CueType = "apply" | "cost" | "view" | "interest" | "other";

export const CUE_RE: Record<Exclude<CueType, "other">, RegExp> = {
  /** 申込の意思（この部屋で進めたい・押さえたい・審査） */
  apply: /申込|申し込|契約(?:し|を|で)|押さえ|決めたい|決めます|決めよう|この(?:部屋|物件)で|進めたい|進めて(?:ください|下さい|ほしい)|審査/,
  /** 費用・見積の言葉 */
  cost: /初期費用|費用|見積|いくら|おいくら|総額|金額|安く|値引|割引|フリーレント|敷金|礼金|仲介手数料/,
  /** 内覧の言葉（お客様から見たい・内見したい） */
  view: /内覧|内見|見に行|見学|実際に見|案内|見てみたい|見れ(?:ます|る)/,
  /** 関心だけ（気になる・良さそう・検討） */
  interest: /気にな|良さそう|よさそう|いいですね|良いですね|いいな|良いな|素敵|好き|いい感じ|良い感じ|検討|魅力|ここ(?:が|に|いい|良い)|これ(?:が|に|いい|良い)/,
};
export const CUE_JA: Record<CueType, string> = {
  apply: "申込の意思（この部屋で進めたい・押さえたい・審査）",
  cost: "費用・見積の言葉（初期費用・いくら・見積）",
  view: "内覧の言葉（見に行きたい・内見）",
  interest: "関心だけ（気になる・良さそう・検討）",
  other: "どれも無い",
};
/** 内覧へ誘うこちらの文（AIX を使わず日程を聞いた番）。内覧の語と日程・都合の語が近くにある */
export const VIEW_INVITE_TEXT_RE = /(?:内覧|内見|ご案内).{0,30}(?:日程|ご都合|候補|何日|いつ|可能な日|お日にち|曜日)|(?:日程|ご都合|お日にち).{0,20}(?:内覧|内見|ご案内)/;

/** 手前の言葉の型（強い順: 申込 > 費用 > 内覧 > 関心 > 無し）と、当たった型の全部 */
export function cueOf(text: string): { cue: CueType; hits: CueType[] } {
  const t = String(text ?? "");
  const hits = (["apply", "cost", "view", "interest"] as const).filter((k) => CUE_RE[k].test(t));
  return { cue: hits[0] ?? "other", hits: [...hits] };
}

export type DealLite = { episode_no?: number | null; started_at?: string | null; ended_at?: string | null; viewing_held_at?: string | null; applied_at?: string | null; won_at?: string | null; result?: string | null; result_certainty?: string | null };
const ms = (s: string | null | undefined) => { const n = Date.parse(String(s ?? "")); return Number.isFinite(n) ? n : NaN; };
/** その時刻の案件（始まり ≤ 時刻 で一番新しい物・無ければ一番古い物） */
export function dealAt<T extends DealLite>(deals: ReadonlyArray<T>, atMs: number): T | null {
  const s = [...deals].sort((a, b) => (ms(a.started_at) || 0) - (ms(b.started_at) || 0));
  let best: T | null = null;
  for (const d of s) if (!Number.isFinite(ms(d.started_at)) || ms(d.started_at) <= atMs) best = d;
  return best ?? s[0] ?? null;
}
/** 申込以降の番か（その案件の申込の時刻が番より前） */
export function afterApply(d: DealLite | null, atMs: number): boolean {
  const a = ms(d?.applied_at); return Number.isFinite(a) && a <= atMs;
}

export type SplitEvent = { conv: string; atMs: number; action: SplitAction; via: "aix" | "text"; cue: CueType; hits: CueType[]; episode: number | null };
/** 案件ごとの組: 内覧へ進めた（申込の前に内覧の誘導が1回でもある）／見積書だけ（見積書送るはあるが内覧の誘導は無い） */
export type EpisodeGroup = "viewing" | "estimate_only";
export type EpisodeOutcome = { key: string; group: EpisodeGroup; firstAtMs: number; viewed: boolean; applied: boolean; won: boolean; censored: boolean };
/** 結果がまだ分からない案件（最後の番から censorDays たっていない・申込も終わりも無い）は数えない */
export function episodeOutcomes(events: ReadonlyArray<SplitEvent>, dealOf: (conv: string, episode: number | null) => DealLite | null, nowMs: number, censorDays = 30): EpisodeOutcome[] {
  const by = new Map<string, SplitEvent[]>();
  for (const e of events) { const k = `${e.conv}|${e.episode ?? "-"}`; by.set(k, [...(by.get(k) ?? []), e]); }
  const out: EpisodeOutcome[] = [];
  for (const [key, es] of by) {
    const d = dealOf(es[0].conv, es[0].episode);
    const first = Math.min(...es.map((e) => e.atMs)), last = Math.max(...es.map((e) => e.atMs));
    const group: EpisodeGroup = es.some((e) => e.action === "viewing") ? "viewing" : "estimate_only";
    const applied = Number.isFinite(ms(d?.applied_at)) && ms(d?.applied_at) > first;
    const viewed = Number.isFinite(ms(d?.viewing_held_at)) && ms(d?.viewing_held_at) > first;
    // 成約は確定だけ（自動の推定の成約は数字に使わない・竹内さんの決め 10/08）
    const won = d?.result === "won" && d?.result_certainty === "confirmed";
    const ended = Number.isFinite(ms(d?.ended_at));
    const censored = !applied && !ended && nowMs - last < censorDays * 86_400_000;
    out.push({ key, group, firstAtMs: first, viewed, applied, won: won && applied, censored });
  }
  return out;
}
export type GroupRate = { group: EpisodeGroup; n: number; viewed: number; applied: number; won: number; censored: number };
export function groupRates(eps: ReadonlyArray<EpisodeOutcome>): GroupRate[] {
  return (["viewing", "estimate_only"] as const).map((g) => {
    const all = eps.filter((e) => e.group === g), ok = all.filter((e) => !e.censored);
    return { group: g, n: ok.length, viewed: ok.filter((e) => e.viewed).length, applied: ok.filter((e) => e.applied).length, won: ok.filter((e) => e.won).length, censored: all.length - ok.length };
  });
}

/** aix-boundary の Boundary と同じ形（材料の1行） */
export type SplitBoundary = { id: string; aix: string; vs: string; when: string; take: string; source: string };
export type CueTable = Array<{ cue: CueType; n: number; estimate: number; viewing: number }>;
export function cueTable(events: ReadonlyArray<SplitEvent>): CueTable {
  return (["apply", "cost", "view", "interest", "other"] as const).map((cue) => {
    const es = events.filter((e) => e.cue === cue);
    return { cue, n: es.length, estimate: es.filter((e) => e.action === "estimate").length, viewing: es.filter((e) => e.action === "viewing").length };
  });
}
/** 7割以上・minN 番以上で決まる型だけ材料の行に（決まらない型は行にしない＝推測で埋めない） */
export function boundaryRows(table: CueTable, days: number, minN = 5, share = 0.7): SplitBoundary[] {
  const rows: SplitBoundary[] = [];
  for (const t of table) {
    if (t.n < minN) continue;
    const top: SplitAction = t.estimate >= t.viewing ? "estimate" : "viewing";
    const k = top === "estimate" ? t.estimate : t.viewing;
    if (k / t.n < share) continue;
    rows.push({
      id: `estview_${t.cue}`,
      aix: top === "estimate" ? "estimate_sheet" : "viewing_invite",
      vs: top === "estimate" ? "viewing_invite" : "estimate_sheet",
      when: `物件に関心を示された後、お客様の直近の言葉が「${CUE_JA[t.cue]}」`,
      take: top === "estimate" ? "見積書送る（流れで見積を求めている）" : "内覧へ誘う（候補日・内覧調整）",
      source: `本番の実送信 ${t.n}番中${k}（${Math.round((k / t.n) * 100)}%・${days}日・申込以降を除く・スタッフの番）`,
    });
  }
  return rows;
}

// ── 2026-12-10 統括役（L2 の地図の「関心」の葉に合わせる）: 示し方 × 費用の気配 × 申込の意思 × 内覧できるか × 入居時期 ──
export type InterestLeaf = { show: "物件を指した" | "問い" | "感想だけ" | "無し"; cost: boolean; apply: boolean; viewable: "難しい" | "できる" | "不明"; moveIn: "すぐ" | "1〜2か月" | "3か月以上" | "未定" | "空" };
const POINT_RE = /\d+\s*(?:件目|番目|号室)|この(?:部屋|物件|お部屋)|そちら|こちらの|https?:\/\//;
const HARD_VIEW_RE = /遠方|県外|行けない|見に行けな|内覧(?:は|が)?(?:難しい|できない|出来ない|無理)|見ずに|内見なし|オンライン|動画で/;
const CAN_VIEW_RE = /内覧|内見|見に行|見学|実際に見|週末|土日|平日.{0,6}(?:空|行け)/;
/** 入居時期の文（顧客の行の move_in_time かお客様の言葉）を4つの幅に */
export function moveInBucket(s: string | null | undefined): InterestLeaf["moveIn"] {
  const t = String(s ?? "").trim();
  if (!t) return "空";
  if (/すぐ|即|今月|急ぎ|なるべく早|最短|早め/.test(t)) return "すぐ";
  if (/来月|再来月|1[〜~-]?2?ヶ?か?月|[12]か月|[12]ヶ月/.test(t)) return "1〜2か月";
  if (/未定|決まって(?:い)?ない|良い(?:物件|お部屋)があれば|いい(?:物件|部屋)があれば/.test(t)) return "未定";
  if (/\d+\s*月|[3-9]\s*(?:ヶ|か|カ)月|半年|春|夏|秋|冬|年内|年明け/.test(t)) return "3か月以上";
  return "未定";
}
export function interestLeafOf(custText: string, moveInText: string | null | undefined): InterestLeaf {
  const t = String(custText ?? "");
  const c = cueOf(t);
  const show: InterestLeaf["show"] = !t.trim() ? "無し" : POINT_RE.test(t) ? "物件を指した" : /[?？]|ですか|ますか|でしょうか/.test(t) ? "問い" : "感想だけ";
  return { show, cost: c.hits.includes("cost"), apply: c.hits.includes("apply"), viewable: HARD_VIEW_RE.test(t) ? "難しい" : CAN_VIEW_RE.test(t) ? "できる" : "不明", moveIn: moveInBucket(moveInText) };
}
export const leafKey = (l: InterestLeaf) => `${l.show}｜費用${l.cost ? "あり" : "なし"}｜申込${l.apply ? "あり" : "なし"}｜内覧${l.viewable}｜入居${l.moveIn}`;
/** 費用・見積・申込の語（当たった語そのもの・L2 の形の「お客様の言葉の費用・見積・申込の語」） */
export function cueWords(text: string): string[] {
  const out = new Set<string>();
  for (const k of ["apply", "cost"] as const) for (const m of String(text ?? "").matchAll(new RegExp(CUE_RE[k].source, "g"))) out.add(m[0]);
  return [...out];
}

// ── 2026-12-10 統括役（L2 の受けたい形・葉の軸 show × cost × apply × view に合わせる）──
/** 資料の字（保証会社名・初期費用の欄・敷礼の数字の並び）は費用の気配に数えない（L2 と同じ線）＝言葉の型を見る前に落とす */
const MATERIAL_SEG_RE = [
  /保証会社[^。\n！!？?]{0,60}/g,
  /(?:初期費用|敷金|礼金|仲介手数料|保証金|管理費|共益費|家賃|賃料)\s*[:：]?\s*[\d,.０-９]+\s*(?:円|万円?|ヶ月|か月|カ月)?/g,
  /[\d,]+\s*円[^。\n]{0,6}[\d,]+\s*円/g,
];
export function stripMaterial(text: string): string {
  let t = String(text ?? "");
  for (const re of MATERIAL_SEG_RE) t = t.replace(re, " ");
  return t;
}
/** 送り返し（お客様が物件の URL・資料の字を送ってきた） */
export function isResend(text: string): boolean {
  const t = String(text ?? "");
  return /https?:\/\/|suumo|SUUMO|athome|アットホーム|HOME'?S|ホームズ/.test(t) || MATERIAL_SEG_RE.some((re) => new RegExp(re.source).test(t));
}
export const ESTIMATE_WORD_RE = /見積|計算|総額|全部でいくら|トータル/;
export const COST_WORD_RE = /初期費用|費用|いくら|おいくら|金額|安く|値引|割引|フリーレント|敷金|礼金|仲介手数料/;
export type L2Show = "resend" | "word" | "chose" | "compare" | "detail" | "none";
export type L2View = "vacant" | "vacating" | "far" | "unknown";
export type L2Leaf = { show: L2Show; cost: boolean; apply: boolean; view: L2View };
export function l2LeafOf(custText: string, nearText: string): L2Leaf & { cost_word: boolean; estimate_word: boolean; apply_word: boolean; resend: boolean } {
  const raw = String(custText ?? ""), t = stripMaterial(raw), near = String(nearText ?? "");
  const resend = isResend(raw);
  const estimate_word = ESTIMATE_WORD_RE.test(t), cost_word = COST_WORD_RE.test(t), apply_word = CUE_RE.apply.test(t);
  const show: L2Show = resend ? "resend"
    : /どちら|どっち|比べ|比較|違い|迷って/.test(t) ? "compare"
    : /\d+\s*(?:件目|番目)|この(?:部屋|物件|お部屋)(?:で|に|が)|にします|に決め|がいい|が良い/.test(t) ? "chose"
    : /[?？]|ですか|ますか|でしょうか|ペット|駐車|設備|日当たり|階|広さ|築/.test(t) ? "detail"
    : CUE_RE.interest.test(t) ? "word" : "none";
  const view: L2View = HARD_VIEW_RE.test(t) ? "far" : /居住中|退去予定|退去後|空き予定/.test(near) ? "vacating" : /空室|即入居可|すぐ(?:に)?(?:内覧|内見)/.test(near) ? "vacant" : "unknown";
  return { show, cost: cost_word || estimate_word, apply: apply_word, view, cost_word, estimate_word, apply_word, resend };
}
export const l2LeafKey = (l: L2Leaf) => `${l.show}|cost:${l.cost ? 1 : 0}|apply:${l.apply ? 1 : 0}|view:${l.view}`;
