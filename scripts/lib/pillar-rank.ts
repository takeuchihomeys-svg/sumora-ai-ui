// scripts/lib/pillar-rank.ts — 柱の列（直下の子）を第2の竹内の仕事の重みで並べる決まり（純関数・台帳 #1837 ④・KB 4b0a6d3c・e237c114）
//
// 2026-12-26 統括役（竹内さん 12/26 16時台「第二の竹内…から協力してさ、改善していったらいい」・「これでおねがい！！ちゃんと仕組整えて必ず完了までできるように」）:
//   実物: 一致の数に一番効く「読みの外れ」（直近4週間の外れ16番のうち7番・#1744／#1665）が柱5 の列の5番目と7番目にあり、誰も手を付けない並びだった。
//   並べの重みは竹内さんが仕事を頼む時に重く見る事（第2の竹内の仕事の進め方 em:*・KB）から:
//     ・外れの件数の多い型から（竹内さん 12/21「何で質上がるためのことしていない」）→ 題の件数
//     ・根本から（em:root_first・12/10 竹内さん「根本的な部分に原因があると思考する」）→ 決めたのに届いていない／材料が届いていない／古い決まりが上書き
//     ・足すより先につなぐ（em:connect_first・3041baaa）→ 作ったまま off・持つ→届く→使う→反映（題か、段が built_off の行）
//     ・竹内さんの頼みは見える所に（e5927f92）→ 頼みを少し上げる
//     ・放置しない（e237c114）→ 古い物を少し上げる
//   手で決めた並び（pillar_order 0〜99）は動かさない（竹内さんの頼みの順・統括役の決め）。並べ直すのは自動の帯（100 から）だけ。
//   自動の帯の点の高い物が手の帯の後ろにある時は「前に出す候補」に出す（流れの点検 pillar_next_ranked が赤にし、統括役が手の帯へ上げるか「並べ: 後でよい（理由）」を書く）。
//
// 2026-12-26 統括役（竹内さん 12/26 17時台「設計知見にわたしても優先順位ひくいとやらないという場合ある…重要なのは重要にする土台整えているのか」・KB 931ffc7f・台帳 #1881 ①）:
//   実物（17:30 の DB）: 竹内さんの決め（P0・【決定】【絶対・最優先】の P1）につながる開いた行 295本のうち 249本が柱の後ろ（自動の帯）にいた。
//   設計知見の段は RAG とダイジェストの見え方を決めるだけで、台帳の並びに入っていなかった＝段が高くても手が付かない。
//   決めの重さを点に足す: P0 につながる行・竹内さんの決めにつながる行。その決めの開いた行が soleMax 本以下＝その決めをやり切る行なら満点、
//   多くの行が結ぶ傘の決め（e237c114 は 40本・246945a7 は 30本）は少しだけ（傘の決めだけで全部の行が前に来ないように）。
import { countOf, isPillarTitle } from "./pillar-intake";
import { DECISION_TITLE_RE } from "./decision-ledger-row";

export type RankRow = {
  id: number; title: string; origin: string | null; stage: string; parent_id: number | null; pillar_order: number | null; created_at: string;
  next_step?: string | null; kb_ids?: ReadonlyArray<string> | null;
};

export const RANK_WEIGHTS = {
  /** 題の件数 n の点＝countLog×log10(1+n)（上限 countCap）。12/26 17時台: 1 件 1 点（上限 200）だと題の数（DB の読みの本数・スイッチの数など外れでない数も）が
   *  ほかの重み（根本 30・決め 20〜30）を全部押しのけ、20本が線を越えた。桁で数える（10件 26・100件 50・1,000件 75） */
  countLog: 25,
  countCap: 75,
  /** 弱い所の束の「出た回数 N」の N÷50（上限 60） */
  occPer: 50,
  occCap: 60,
  /** 根本の3つ */
  root: 30,
  /** つなぐ（作ったまま off を on へ・本番に届かせる） */
  connect: 15,
  /** 竹内さんの頼み */
  ownerRequest: 20,
  /** 古さ 1週あたり（上限 10） */
  perWeek: 2,
  weekCap: 10,
  /** 決めの重さ（#1881 ①）: P0 につながる・竹内さんの決めにつながる。sole＝その決めの開いた行が soleMax 本以下 */
  p0Sole: 30,
  p0Shared: 10,
  decisionSole: 20,
  decisionShared: 5,
  soleMax: 3,
} as const;

/** 前に出す候補の点（これ以上で、手の帯の軽い行の後ろにある物）。12/26 17時台の本番: 80 だと 17本・100 で 8本（重い印が2つ以上そろう物＝件数100件の型＋根本、など） */
export const PROMOTE_MIN_SCORE = 100;
export const AUTO_ZONE = 100;
const ROOT_RE = /材料が(無い|届いていない|届かない)|届いていない|上書き|決め打ち|material-missing|根本/;
const CONNECT_RE = /作ったまま off|built_off|持つ→届く|届く→使う|本番に届|つなぐ|連携の切れ/;
export const LATER_RE = /並べ[:：]\s*後でよい/;
const OPEN = (s: string) => !["on", "done", "dropped"].includes(s);
/** 作り中・試験中は並べ直さない（作業員を途中で回さない・8a553342） */
const MOVING = new Set(["building", "testing", "passed"]);

/** 設計知見の id8 → 段と「竹内さんの決め」か（P0 は全部決めとして扱う） */
export type KbInfo = ReadonlyMap<string, { p: number; decision: boolean }>;
export type RankCtx = { kb?: KbInfo; decisionRows?: ReadonlyMap<string, number> };

const id8s = (r: Pick<RankRow, "kb_ids">): string[] => [...new Set((r.kb_ids ?? []).map((x) => String(x).slice(0, 8)))];
const isDecisionInfo = (d: { p: number; decision: boolean } | undefined): d is { p: number; decision: boolean } => !!d && (d.p === 0 || (d.p <= 1 && d.decision));

/** 設計知見の行（現行・P0/P1）から KbInfo を作る */
export function kbInfoOf(rows: ReadonlyArray<{ id: string; priority: number | null; title: string | null }>): Map<string, { p: number; decision: boolean }> {
  const m = new Map<string, { p: number; decision: boolean }>();
  for (const r of rows) {
    if (r.priority == null || r.priority > 1) continue;
    m.set(String(r.id).slice(0, 8), { p: r.priority, decision: r.priority === 0 || DECISION_TITLE_RE.test(String(r.title ?? "")) });
  }
  return m;
}

/** 決め（P0・竹内さんの決め）ごとの、つながる開いた行の数（id8） */
export function decisionRowCounts(rows: ReadonlyArray<Pick<RankRow, "stage" | "kb_ids">>, kb: KbInfo): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of rows) {
    if (!OPEN(r.stage)) continue;
    for (const k of id8s(r)) if (isDecisionInfo(kb.get(k))) m.set(k, (m.get(k) ?? 0) + 1);
  }
  return m;
}

export function rankCtxOf(rows: ReadonlyArray<Pick<RankRow, "stage" | "kb_ids">>, kbRows: ReadonlyArray<{ id: string; priority: number | null; title: string | null }>): RankCtx {
  const kb = kbInfoOf(kbRows);
  return { kb, decisionRows: decisionRowCounts(rows, kb) };
}

/** 決めの重さの点（つながる決めのうち一番重い物・決めの行が多い傘の決めは少し） */
export function kbWeight(r: Pick<RankRow, "kb_ids">, ctx?: RankCtx): number {
  if (!ctx?.kb) return 0;
  const w = RANK_WEIGHTS;
  let best = 0;
  for (const k of id8s(r)) {
    const d = ctx.kb.get(k);
    if (!isDecisionInfo(d)) continue;
    const sole = (ctx.decisionRows?.get(k) ?? 1) <= w.soleMax;
    best = Math.max(best, d.p === 0 ? (sole ? w.p0Sole : w.p0Shared) : (sole ? w.decisionSole : w.decisionShared));
  }
  return best;
}

export function rankScore(r: Pick<RankRow, "title" | "origin" | "created_at"> & Partial<Pick<RankRow, "stage" | "kb_ids">>, nowMs: number, ctx?: RankCtx): number {
  const w = RANK_WEIGHTS;
  const t = r.title ?? "";
  const occ = Number(t.match(/出た回数 (\d+)/)?.[1] ?? 0);
  const weeks = Math.max(0, (nowMs - Date.parse(r.created_at)) / (7 * 86_400_000));
  return Math.round(
    Math.min(w.countCap, w.countLog * Math.log10(1 + countOf(t)))
    + Math.min(w.occCap, occ / w.occPer)
    + (ROOT_RE.test(t) ? w.root : 0)
    + (CONNECT_RE.test(t) || r.stage === "built_off" ? w.connect : 0)
    + (r.origin === "owner_request" ? w.ownerRequest : 0)
    + Math.min(w.weekCap, (Number.isFinite(weeks) ? weeks : 0) * w.perWeek)
    + kbWeight(r, ctx),
  );
}

export type RankMove = { id: number; pillar: number; from: number | null; to: number; score: number };

/** 柱ごとの自動の帯の並べ直し（作り中・試験中を先頭のまま・残りを点の高い順）。変わる物だけ返す */
export function rankAutoZone(rows: ReadonlyArray<RankRow>, nowMs: number, ctx?: RankCtx): RankMove[] {
  const pillars = new Set(rows.filter((r) => isPillarTitle(r.title) && r.stage !== "dropped").map((r) => r.id));
  const out: RankMove[] = [];
  for (const p of pillars) {
    const zone = rows.filter((r) => r.parent_id === p && OPEN(r.stage) && (r.pillar_order == null || r.pillar_order >= AUTO_ZONE));
    const scored = zone.map((r) => ({ r, s: rankScore(r, nowMs, ctx) }));
    scored.sort((a, b) =>
      Number(MOVING.has(b.r.stage)) - Number(MOVING.has(a.r.stage))
      || (MOVING.has(a.r.stage) && MOVING.has(b.r.stage) ? (a.r.pillar_order ?? 1e9) - (b.r.pillar_order ?? 1e9) : 0)
      || b.s - a.s || Date.parse(a.r.created_at) - Date.parse(b.r.created_at) || a.r.id - b.r.id);
    scored.forEach(({ r, s }, i) => { const to = AUTO_ZONE + i; if (r.pillar_order !== to) out.push({ id: r.id, pillar: p, from: r.pillar_order, to, score: s }); });
  }
  return out;
}

export type PromoteCandidate = { id: number; pillar: number; score: number; behind: number; title: string; decision: boolean; over: number | null };

/** 前に出す候補: 自動の帯で点が min 以上・その柱の手の帯（0〜99）の開いた行のどれかより点が高い（＝重い物が軽い物の後ろに並ぶ）・「並べ: 後でよい」が無い。
 *  over＝追い越す手の帯の行（点の一番低い物）の id */
export function promoteCandidates(rows: ReadonlyArray<RankRow>, nowMs: number, opts: { min?: number; ctx?: RankCtx } = {}): PromoteCandidate[] {
  const min = opts.min ?? PROMOTE_MIN_SCORE;
  const pillars = new Set(rows.filter((r) => isPillarTitle(r.title) && r.stage !== "dropped").map((r) => r.id));
  const out: PromoteCandidate[] = [];
  for (const p of pillars) {
    const kids = rows.filter((r) => r.parent_id === p && OPEN(r.stage));
    const manual = kids.filter((r) => r.pillar_order != null && r.pillar_order < AUTO_ZONE);
    if (!manual.length) continue;
    const lightest = manual.map((r) => ({ r, s: rankScore(r, nowMs, opts.ctx) })).sort((a, b) => a.s - b.s || b.r.id - a.r.id)[0];
    for (const r of kids) {
      if (r.pillar_order != null && r.pillar_order < AUTO_ZONE) continue;
      if (LATER_RE.test(r.next_step ?? "")) continue;
      const s = rankScore(r, nowMs, opts.ctx);
      if (s >= min && s > lightest.s) out.push({ id: r.id, pillar: p, score: s, behind: manual.length, title: r.title.slice(0, 60), decision: kbWeight(r, opts.ctx) > 0, over: lightest.r.id });
    }
  }
  return out.sort((a, b) => b.score - a.score || a.id - b.id);
}

/** 流れの点検の材料（pillar_next_ranked）: 前に出す候補（うち決めにつながる物）と、並べ直しが回っていない（自動の帯が点の順でない）行の数 */
export type RankFacts = { candidates: PromoteCandidate[]; unsorted: number; decisionBehind: number };

export function rankFactsOf(rows: ReadonlyArray<RankRow>, nowMs: number, ctx?: RankCtx): RankFacts {
  const candidates = promoteCandidates(rows, nowMs, { ctx });
  return { candidates, unsorted: rankAutoZone(rows, nowMs, ctx).length, decisionBehind: candidates.filter((c) => c.decision).length };
}
