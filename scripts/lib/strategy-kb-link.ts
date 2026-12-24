// scripts/lib/strategy-kb-link.ts — 今までの設計知見を作戦の表の葉に結ぶ（台帳 #1681 ④・2026-12-25 作業員W1・純関数・DB/LLM なし）
//
// なぜ（KB 0769f158 ④「今までの設計知見を1本ずつ作戦の表の葉に結び付ける（地図・誘導・内覧か見積か・関心の葉・目的と中期と長期・仕込み・確かめる順番・ピッカーの決まり）。
//   結び付かない決まりと、決まりの無い葉は穴として出す」）。段3 でブレインが葉を選ぶ時に、その葉の決まりを一緒に引けるようにする元。
// 結び方（決定論・語の当たり。迷う物は夜に DeepSeek で確かめる＝この関数は候補を出すだけ）:
//   ①直に結ぶ: 葉の kb 欄（確かめた id の頭8字）に在る行
//   ②語で結ぶ: 行の題・本文・札に、葉の手の AIX の語（3点）・分かれ道の名と言い換え（3点）・返信の締めの語（2点）・駅の名・合図・作戦の名（各1点）が当たる。
//     3点以上かつ AIX か分かれ道か締めの語が1つ以上の葉を、一番の点から1点差までの葉（6つまで）に結ぶ
//   ③欄に結ぶ候補: 葉に結ばない行のうち、表の欄（手とピッカーの選び・進める／待つと言い方・読み手のつなぎ・表の形）の語が題に当たる行
//   ④穴: 話題（9つ）に当たるのに葉にも欄にも結ばない行＝結び付かない決まり／直にも語でも決まり（P0〜P1）の無い葉＝決まりの無い葉
//   申込までの地図でない地図（拡張の流れの地図・こだわりの地図・沿線と駅の地図）は話題「地図」に入れない（12/25 の1回目で 33行がこれだった）
import { STRATEGY_LEAVES, STRATEGIES, type StrategyLeaf, type ReplyClose } from "../../app/lib/strategy-table";
import { ROUTE_NODES, ROUTE_BRANCHES, type RouteBranchId } from "../../app/lib/apply-route-map";

export type KbRow = { id: string; title: string; insight?: string | null; tags?: readonly string[] | null; priority: number | null };

/** ④の話題（題か札で決める）。次の一手・作戦は 0769f158 の芯 */
export const KB_TOPICS: readonly { id: string; ja: string; re: RegExp; tags?: readonly string[] }[] = [
  { id: "map", ja: "地図", re: /地図/, tags: ["地図"] },
  { id: "push", ja: "誘導", re: /誘導|背中|クロージング|成約戦略|押し付け|急かさ/ },
  { id: "view_or_estimate", ja: "内覧か見積か", re: /内覧.*見積|見積.*内覧/ },
  { id: "interest", ja: "関心の葉", re: /関心/ },
  { id: "aims", ja: "目的と中期と長期", re: /目的|中期|長期/ },
  { id: "prep", ja: "仕込み", re: /仕込み/ },
  { id: "check_order", ja: "確かめる順番", re: /確かめる順番|確認の順番|確かめる順|順番を選/ },
  { id: "picker", ja: "ピッカーの決まり", re: /ピッカー/, tags: ["ピッカー"] },
  { id: "strategy", ja: "次の一手・作戦", re: /次の一手|次の1手|作戦|めがけ/, tags: ["作戦", "次の一手"] },
];
/** 申込までの地図でない地図（Chrome 拡張の流れの地図・手順書・こだわりの地図・沿線と駅の地図） */
export const OTHER_MAP_RE = /流れの地図|手順書|パネル|こだわり|沿線|駅名|0件|録画|リアプロ|全流れ地図|押したことの把握|loop-flow/;
export function kbTopicsOf(r: Pick<KbRow, "title" | "tags">): string[] {
  const tags = r.tags ?? [];
  const otherMap = OTHER_MAP_RE.test(r.title);
  return KB_TOPICS.filter((t) => !(t.id === "map" && otherMap) && (t.re.test(r.title) || (t.tags ?? []).some((x) => tags.includes(x)))).map((t) => t.id);
}

/** AIX の語（ボタンの名と種類の名・aix-catalog の button と同じ言葉の核・前の名と主なピッカーの名も） */
export const AIX_TERMS: Readonly<Record<string, readonly string[]>> = {
  property_send: ["物件ピックアップした", "property_send"],
  property_recommendation: ["物件オススメ", "property_recommendation"],
  property_check_result: ["物件確認した", "確認した（条件", "物件について", "入居日について", "募集号室", "申込状況について", "property_check_result"],
  acknowledge_check: ["確認します", "acknowledge_check"],
  guarantor_info: ["保証会社について", "guarantor_info"],
  phone_call: ["電話をかける", "phone_call"],
  estimate_sheet: ["見積書", "estimate_sheet"],
  cost_breakdown: ["初期費用について", "cost_breakdown"],
  cost_explain: ["初期費用を説明", "cost_explain"],
  viewing_invite: ["内覧日調整", "内覧誘導", "viewing_invite"],
  meeting_place: ["待ち合わせ", "meeting_place"],
  greeting_viewing: ["挨拶（内覧", "greeting_viewing"],
  application_push: ["申込へ！", "application_push"],
  condition_hearing: ["条件ヒアリング", "condition_hearing"],
  followup_revive: ["追客", "followup_revive"],
  zenryoku_support: ["全力サポート", "zenryoku_support"],
};
/** 分かれ道の言い換え（地図の名に足す） */
export const BRANCH_ALIASES: Readonly<Partial<Record<RouteBranchId, readonly string[]>>> = {
  rank_offered: ["番手のご案内", "番手"], rank_waiting: ["番手で申込中"], brought_property: ["持ち込み"], screening_concern: ["審査の不安", "審査の結果"],
  cannot_come_soon: ["すぐ来られない"], considering: ["検討中"], condition_change: ["条件の言い直し"], silent: ["返事が止まった"],
};
/** 返信の締めの語 */
export const CLOSE_TERMS: Readonly<Record<ReplyClose, readonly string[]>> = {
  promise: ["約束の返信", "確認の約束", "探す約束"],
  answer: ["答えるだけ", "その場で答え", "言い切らない"],
  invite_viewing: ["内覧へ誘", "内覧に誘", "内覧のご案内"],
  invite_estimate: ["見積へ誘", "見積に誘"],
  invite_apply: ["申込へ誘", "申込に誘", "申込で押さえ", "申込で抑え"],
  wait: ["受け止め", "待つ作戦", "検討中の返事"],
  ask_schedule: ["ご都合を伺", "日程を伺"],
  ask: ["伺う返信"],
};
export type LeafTerm = { term: string; kind: "aix" | "close" | "branch" | "station" | "signal" | "strategy"; w: number };
const SPECIFIC = new Set<LeafTerm["kind"]>(["aix", "branch", "close"]);

/** 葉の語（手・分かれ道・駅・合図・作戦の名から） */
export function leafTermsOf(l: StrategyLeaf): LeafTerm[] {
  const out: LeafTerm[] = [];
  const add = (term: string, kind: LeafTerm["kind"], w: number) => { if (term && !out.some((x) => x.term === term)) out.push({ term, kind, w }); };
  for (const m of [...l.moves, ...(l.alt ?? [])]) {
    if (m.kind === "aix") for (const t of AIX_TERMS[m.aix] ?? [m.aix]) add(t, "aix", 3);
    else for (const t of CLOSE_TERMS[m.close] ?? []) add(t, "close", 2);
  }
  for (const b of l.branches ?? []) {
    add((ROUTE_BRANCHES as Record<RouteBranchId, { name: string }>)[b]?.name ?? b, "branch", 3);
    for (const a of BRANCH_ALIASES[b] ?? []) add(a, "branch", 3);
  }
  if (l.stations.length <= 3) for (const s of l.stations) add(ROUTE_NODES[s]?.name ?? s, "station", 1);
  for (const s of l.signals) if (s !== "*" && s !== "その他") add(s, "signal", 1);
  const sname = STRATEGIES[l.strategy]?.name ?? "";
  for (const part of sname.split(/[（）・→、]/).map((x) => x.trim()).filter((x) => x.length >= 3)) add(part, "strategy", 1);
  return out;
}

export type KbLink = { leaf: string; score: number; hits: string[] };
/** 1行を葉に結ぶ（直に結ぶ葉と、語で結ぶ葉の候補） */
export function linkKbRow(r: KbRow, leaves: readonly StrategyLeaf[] = STRATEGY_LEAVES, o: { min?: number; slack?: number; max?: number } = {}): { direct: string[]; links: KbLink[] } {
  const min = o.min ?? 3, slack = o.slack ?? 1, max = o.max ?? 6;
  const id8 = r.id.slice(0, 8).toLowerCase();
  const direct = leaves.filter((l) => l.kb.some((k) => k.toLowerCase() === id8)).map((l) => l.id);
  const text = `${r.title}\n${r.insight ?? ""}\n${(r.tags ?? []).join(" ")}`;
  const scored: KbLink[] = [];
  for (const l of leaves) {
    if (direct.includes(l.id)) continue;
    const hit = leafTermsOf(l).filter((t) => text.includes(t.term));
    if (!hit.some((t) => SPECIFIC.has(t.kind))) continue;
    const score = hit.reduce((s, t) => s + t.w, 0);
    if (score >= min) scored.push({ leaf: l.id, score, hits: hit.map((t) => t.term) });
  }
  scored.sort((a, b) => b.score - a.score);
  const top = scored[0]?.score ?? 0;
  return { direct, links: scored.filter((x) => x.score >= top - slack).slice(0, max) };
}

/** 表の欄（葉でなく欄に結ぶ決まり・題で見分ける・候補）。上から先に当たった物 */
export const KB_FIELD_LEVELS: readonly { id: string; ja: string; re: RegExp }[] = [
  { id: "moves_pick", ja: "手とピッカーの選びの欄（AIX の選び方の決まり）", re: /AIX|ボタン|ピッカー/ },
  { id: "push_say", ja: "進める／待つと言い方の欄（書き手の誘導）", re: /誘導|訴求|押さえ方|次へのつなぎ|文の要素|クロージング/ },
  { id: "readers", ja: "読み手のつなぎ（STRATEGY_LINKS・#1695）", re: /つなぎ|連携|連鎖|統括|指示書/ },
  { id: "table", ja: "表の形（地図・作戦・一手の意図）", re: /地図|道筋|作戦|一手|意図/ },
];
export function kbFieldLevelOf(title: string): string | null {
  return KB_FIELD_LEVELS.find((f) => f.re.test(title))?.id ?? null;
}

export type KbLinkReport = {
  rows: number; topicRows: number;
  byLeaf: Record<string, { direct: Array<{ id8: string; p: number | null }>; matched: Array<{ id8: string; p: number | null; score: number; hits: string[] }> }>;
  /** 葉に結ばず、表の欄に結ぶ候補（欄ごと） */
  byField: Record<string, Array<{ id8: string; p: number | null; title: string }>>;
  /** 葉にも欄にも結ばない（穴） */
  unlinked: Array<{ id8: string; p: number | null; topics: string[]; title: string }>;
  /** 決まり（P0〜P1）の無い葉（直にも語でも） */
  ruleless: string[];
  /** 何の決まりも無い葉（P2 まで見ても） */
  bare: string[];
  byTopic: Record<string, { rows: number; leaf: number; field: number }>;
};
/** 話題に当たる行を葉と欄に結んで穴を出す（題は設計知見の題＝竹内さんの決めの言葉・お客様の文は入らない） */
export function kbLinkReportOf(rows: readonly KbRow[], leaves: readonly StrategyLeaf[] = STRATEGY_LEAVES): KbLinkReport {
  const byLeaf: KbLinkReport["byLeaf"] = Object.fromEntries(leaves.map((l) => [l.id, { direct: [], matched: [] }]));
  const byField: KbLinkReport["byField"] = Object.fromEntries(KB_FIELD_LEVELS.map((f) => [f.id, []]));
  const unlinked: KbLinkReport["unlinked"] = [];
  const byTopic: KbLinkReport["byTopic"] = Object.fromEntries(KB_TOPICS.map((t) => [t.id, { rows: 0, leaf: 0, field: 0 }]));
  let topicRows = 0;
  for (const r of rows) {
    const topics = kbTopicsOf(r);
    const { direct, links } = linkKbRow(r, leaves);
    const id8 = r.id.slice(0, 8);
    for (const d of direct) byLeaf[d].direct.push({ id8, p: r.priority });
    if (!topics.length) continue;
    topicRows++;
    for (const t of topics) byTopic[t].rows++;
    for (const x of links) byLeaf[x.leaf].matched.push({ id8, p: r.priority, score: x.score, hits: x.hits });
    if (direct.length || links.length) { for (const t of topics) byTopic[t].leaf++; continue; }
    const field = kbFieldLevelOf(r.title);
    if (field) { byField[field].push({ id8, p: r.priority, title: r.title.slice(0, 80) }); for (const t of topics) byTopic[t].field++; continue; }
    unlinked.push({ id8, p: r.priority, topics, title: r.title.slice(0, 80) });
  }
  for (const v of Object.values(byLeaf)) v.matched.sort((a, b) => (a.p ?? 9) - (b.p ?? 9) || b.score - a.score);
  const hasRule = (id: string, maxP: number) => [...byLeaf[id].direct, ...byLeaf[id].matched].some((x) => (x.p ?? 9) <= maxP);
  return {
    rows: rows.length, topicRows, byLeaf, byField,
    unlinked: unlinked.sort((a, b) => (a.p ?? 9) - (b.p ?? 9)),
    ruleless: leaves.filter((l) => !hasRule(l.id, 1)).map((l) => l.id),
    bare: leaves.filter((l) => !hasRule(l.id, 2)).map((l) => l.id),
    byTopic,
  };
}
/** 朝の1行 */
export function kbLinkMorningLine(r: KbLinkReport, leaves: number, thoughts: { linked: number; all: number }): string {
  const field = Object.values(r.byField).reduce((s, x) => s + x.length, 0);
  return `作戦の表の決まり: 決まり（P0〜P1）のある葉 ${leaves - r.ruleless.length}/${leaves}・作戦の決まり ${r.topicRows} のうち葉に結ばない ${field + r.unlinked.length}（欄に結ぶ候補 ${field}・どこにも結ばない ${r.unlinked.length}）・第2の竹内の考え ${thoughts.linked}/${thoughts.all} を結んだ`;
}
