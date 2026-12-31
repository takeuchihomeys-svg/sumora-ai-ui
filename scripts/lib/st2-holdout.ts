// scripts/lib/st2-holdout.ts — 第2の竹内の当たりを測る「取っておいた竹内さんの番」の置き場の決まり（純関数・DB も LLM も呼ばない）
//   2027-01-01 作業員W2（台帳 #1639 ②・竹内さんの決め be7569b1・統括役 01/01 1時台「Q はア（試験の会話の中の番も入れる・問題の番の前後24時間は外す）。
//   条件1 RAG で引くのはその番より前の記録だけ（試験で止める）。条件2 会話ごと別の 312番だけの当たりも並べて出す」・同 1時55分「取っておいた竹内さんの番ごとに、
//   地図のマス（駅×細かい状態）の印も付けて（#2002 ② の薄い16マスの当たり n36 を同じ回で出す・費用を二重にしない）」）。
//   理解の書面（私の読み）:
//   ①形＝順に行う手5つ（近さの表の竹内さんの番を読む→外す→試験と同じ作り buildProblem で問題の形にする→竹内さんの一手を正解の符号に→軽い形でファイルに）＋
//     分かれ道2つ（会話ごと別か試験の会話の中か＝印 strict／作れない訳を数える）＋合流1つ（第2の竹内の当ての1つの表・金と同じ形 St2Problem）
//   ②前提＝入口は conductor_turn_vectors（竹内さん本人・送信の番・AIX の始まり 7/11 から）と試験の spec.json（問題の会話と時刻）。出口は exam-cache の別ファイル（試験に足さない）。
//     前と後＝近さの表の turn_at はお客様のまとまりの最初の通。問題の時刻 at は竹内さんの最初の送信の前の最後のお客様の通（試験の spec.at と同じ意味・作る台本が読む）。
//     例外＝試験の問題の番の前後24時間（同じ会話）・テストの会話・AIX の種類が分からない番・申込の門・伏せた後に個人の値が残る番・竹内さんの送信が写しに無い番
//     （審査の事情の番は外さない＝数えるだけ・版 @2・統括役 01/01 3時台 イ。DeepSeek 行きは送る時の関所で外す）
//   ③入れ物＝St2Problem の形（第2の竹内の台本がそのまま読む）＋印 holdout（strict＝会話ごと別・cell＝地図のマス「駅|細かい状態」・thin16＝#2002 の薄い16マス）
//   ④言い直し＝試験に使っていない竹内さん本人の番を、試験と同じ作りで問題の形にして別に置き、ここで当たりを測る。手本・RAG はその番より前の記録だけ（st2-move-predict.assertPriorOnly）
import { staffActsOf } from "../../app/lib/customer-sim-shadow";
import { aixCodeOf, fulfilCodeOf, replyCodesOf } from "./realmiss-table";
import { sceneOfSub, type St2LedgerRow, type St2Msg, type St2Problem } from "./st2-move-predict";
import { ST2_PROVIDERS, ST2_PROVIDER_JA, st2TurnBlockReason, st2WhyHeadCounts, type St2GateMask, type St2Provider } from "./st2-send-gate";

/** 置き場の版。@2（2027-01-01 統括役 01/01 3時台の答え イ）＝審査の事情は作る所では外さず数えるだけ（DeepSeek 行きは送る時の関所 st2-send-gate で外す）。
 *  @1＝作る所で外していた（書いた置き場は無い）。版の違う置き場は読まない（holdoutFileVersionReason・前の置き場と混ぜない） */
export const ST2_HOLDOUT_VERSION = "st2-holdout@2";
/** AIX の始まり（7/11）。それより前の番は AIX という一手が無かった＝外す */
export const ST2_HOLDOUT_SINCE = "2026-07-11T00:00:00+09:00";
/** 試験の問題の番の前後（同じ会話）。この内の竹内さんの番は取っておかない（統括役 01/01 1時台 ア） */
export const ST2_HOLDOUT_NEAR_MS = 24 * 3600_000;
/** 置き場（<exam-cache>/st2-holdout/holdout.json・試験には足さない） */
export const ST2_HOLDOUT_DIR = "st2-holdout";
export const ST2_HOLDOUT_FILE = "holdout.json";
/** 会話の写しは最後の何通まで残すか（第2の竹内の問いは最後の12通と前のこちらの通） */
export const ST2_HOLDOUT_CTX = 20;
export const HOLDOUT_ID_PREFIX = "h-";
/** buildProblem の staffText の通のつなぎ（brain-exam-add.ts と同じ字）と AIX の通の頭 */
export const STAFF_TEXT_JOIN = "\n―\n";
const AIX_HEAD = "【AIX】";
/** 竹内さんの返事のまとまりの窓（buildProblem の staffText と同じ: 最初の送信から30分・次のお客様の通の前まで） */
export const ST2_HOLDOUT_WINDOW_MS = 30 * 60_000;
/** AIX の押しの記録は送信の少し前に付く＝窓の頭はこの分だけ前から（お客様の最後の通より前には戻さない） */
export const ST2_HOLDOUT_PRESS_LEAD_MS = 2 * 60_000;

/**
 * #2002 ② の薄い16マス（12/29 22:16 の数え・竹内さん本人の行が5番未満のマスのうち従業員だけで終わった番が入る16マス）。
 *   マスの形は「駅|細かい状態」（同じ数えの形）。#2002 の【線】②「同じマスの竹内さん本人の番で第2の竹内の当たりを測る（n36 以上）」の的。
 *   01/01 の数え直し（「竹内さんが続けた番を外す」の会話の照らし合わせを頭8字に直した・W1 の #2004 の見つけ）でも同じ16マス（入る従業員の番は 41→40）
 */
export const THIN16_CELLS_1229: ReadonlyArray<string> = [
  "hearing|cost_over_budget", "viewing_arrange|proposing_considering", "pickup|cost_over_budget", "hearing|apply_screening_worry",
  "interested|apply_screening_worry", "interested|proposing_considering", "interested|proposing_liked_one", "interested|cost_over_budget",
  "pickup|proposing_considering", "pickup|proposing_liked_one", "viewing_arrange|apply_intent", "interested|viewing_dates",
  "inquiry|apply_screening_worry", "pickup|apply_intent", "viewed|proposing_considering", "inquiry|cost_over_budget",
];
const THIN16 = new Set(THIN16_CELLS_1229);
export const inThin16 = (cell: string | null | undefined): boolean => !!cell && THIN16.has(cell);

/** 候補を選ぶ所で外す訳 */
export const HOLDOUT_DROP = {
  notTakeuchi: "竹内さん本人でない",
  notSend: "送信の番でない",
  badTime: "時刻が読めない",
  beforeAix: "AIX の始まりより前",
  test: "テストの会話",
  dup: "同じ番の重なり",
  noRoute: "道が分からない",
  aixUnknown: "AIX の種類が分からない",
  nearExam: "試験の問題の番の前後24時間",
} as const;
/** 問題に作る所で外す訳（作る台本 scripts/st2-holdout-build.ts が数える・buildProblem の訳はそのまま。審査の事情は @2 から作る所では外さない＝送る時の関所で外す） */
export const HOLDOUT_SKIP = {
  noSend: "送信の通が読めない",
  convMismatch: "送信の会話が近さの表と違う",
  noCustomer: "お客様の通が読めない",
  staffBetween: "送信の前にこちらの別の通",
  firstPart: "最初の通の形が近さの表と違う",
  pii: "伏せた後に個人の値が残る",
  noGold: "竹内さんの送信が写しに無い",
} as const;

export type HoldoutVecRow = {
  source_key: string; conversation_id: string; scene?: string | null; turn_at: string; writer?: string | null;
  actual?: { route?: string | null; aix?: string | null; picker?: string | null } | null;
  route_node?: string | null; route_substate?: string | null;
};
export type ExamTurnLite = { id: string; conv: string; at: string };
export type HoldoutCand = {
  key: string; sendId: string; conv: string; turnAt: string; strict: boolean;
  node: string | null; substate: string | null; cell: string | null;
  vecScene: string; route: "reply" | "aix"; aix: string | null; picker: string | null;
};

const str = (v: unknown): string | null => { const s = typeof v === "string" ? v.trim() : ""; return s || null; };
const uniq = (xs: ReadonlyArray<string>): string[] => [...new Set(xs)];
const nonNull = <T>(x: T | null | undefined): x is T => x != null;
/** 地図のマス（「駅|細かい状態」・#2002 の数えと同じ形）。どちらかが無い番は null（マスに数えない） */
export function cellOf(node: string | null | undefined, substate: string | null | undefined): string | null {
  const n = str(node), s = str(substate);
  return n && s ? `${n}|${s}` : null;
}

/**
 * 会話の照らし合わせの鍵＝会話 id の頭8字（小文字）。全部の記録の写し（full-record の turns.jsonl）は頭8字・試験の spec.json と近さの表は全部の id なので、
 *   どちらで渡されても同じ会話になるように、照らし合わせ（試験の前後・会話ごと別・重なり・試験の問題のマス）は全部この鍵で行う。DB を引く時は全部の id のまま。
 *   2027-01-01 作業員W2（統括役 01/01 2時台の頼み: W1 の #2004 の数えで、#2002 ② の「竹内さんが続けた番を外す」が写しを全部の id で引いて外す番が 0 になっていた・頭8字なら 2番）
 */
export function convKeyOf(id: string | null | undefined): string {
  return String(id ?? "").trim().slice(0, 8).toLowerCase();
}
/** 試験の問題の時刻を会話ごとに（鍵は頭8字） */
export function examIndexOf(exam: ReadonlyArray<ExamTurnLite>): Map<string, number[]> {
  const idx = new Map<string, number[]>();
  for (const e of exam) {
    const t = Date.parse(e.at);
    const k = convKeyOf(e.conv);
    if (!k || !Number.isFinite(t)) continue;
    const a = idx.get(k) ?? [];
    a.push(t);
    idx.set(k, a);
  }
  return idx;
}
/** 同じ会話の試験の問題の番の前後 nearMs の内か（会話は頭8字で照らす・時刻が読めない時は内とみなす＝取っておかない側に倒す） */
export function nearExamOf(idx: ReadonlyMap<string, ReadonlyArray<number>>, conv: string, tMs: number, nearMs: number = ST2_HOLDOUT_NEAR_MS): boolean {
  const ex = idx.get(convKeyOf(conv));
  if (!ex || !ex.length) return false;
  if (!Number.isFinite(tMs)) return true;
  return ex.some((x) => Math.abs(x - tMs) <= nearMs);
}

/**
 * 近さの表の行から取っておく番の候補を選ぶ（外した訳ごとの数も）。
 *   会話ごと別（strict）＝その会話に試験の問題が1つも無い。試験の会話の中の番は、同じ会話の試験の問題の番の前後24時間を外して残す（ア）
 */
export function holdoutCandidatesOf(
  rows: ReadonlyArray<HoldoutVecRow>, exam: ReadonlyArray<ExamTurnLite>,
  opts: { isTest: (conv: string) => boolean; since?: string; nearMs?: number },
): { cands: HoldoutCand[]; dropped: Record<string, number> } {
  const since = Date.parse(opts.since ?? ST2_HOLDOUT_SINCE);
  const idx = examIndexOf(exam);
  const dropped: Record<string, number> = {};
  const drop = (k: string) => { dropped[k] = (dropped[k] ?? 0) + 1; };
  const seen = new Set<string>();
  const cands: HoldoutCand[] = [];
  for (const r of rows) {
    if (r.writer !== "takeuchi") { drop(HOLDOUT_DROP.notTakeuchi); continue; }
    const key = String(r.source_key ?? "");
    if (!key.startsWith("msg:") || key.length <= 4) { drop(HOLDOUT_DROP.notSend); continue; }
    const t = Date.parse(r.turn_at);
    if (!Number.isFinite(t)) { drop(HOLDOUT_DROP.badTime); continue; }
    if (!(t >= since)) { drop(HOLDOUT_DROP.beforeAix); continue; }
    if (opts.isTest(r.conversation_id)) { drop(HOLDOUT_DROP.test); continue; }
    const route = r.actual?.route === "aix" ? "aix" : r.actual?.route === "reply" ? "reply" : null;
    if (!route) { drop(HOLDOUT_DROP.noRoute); continue; }
    const aix = route === "aix" ? str(r.actual?.aix) : null;
    if (route === "aix" && (!aix || aix === "aix_unknown")) { drop(HOLDOUT_DROP.aixUnknown); continue; }
    if (nearExamOf(idx, r.conversation_id, t, opts.nearMs)) { drop(HOLDOUT_DROP.nearExam); continue; }
    const dupKey = `${convKeyOf(r.conversation_id)}|${t}`;
    if (seen.has(dupKey)) { drop(HOLDOUT_DROP.dup); continue; }
    seen.add(dupKey);
    const node = str(r.route_node), substate = str(r.route_substate);
    cands.push({
      key, sendId: key.slice(4), conv: r.conversation_id, turnAt: new Date(t).toISOString(), strict: !idx.has(convKeyOf(r.conversation_id)),
      node, substate, cell: cellOf(node, substate), vecScene: str(r.scene) ?? "-", route, aix, picker: route === "aix" ? str(r.actual?.picker) : null,
    });
  }
  return { cands, dropped };
}

/** 作った問題の最初の通が近さの表の道と同じ形か（AIX の番は最初の通が【AIX】・返信の番はそうでない）。送信が写しに無い時は false */
export function firstPartMatchesRoute(route: "reply" | "aix", staffText: string | null | undefined): boolean {
  const s = String(staffText ?? "");
  if (!s.trim()) return false;
  const first = (s.split(STAFF_TEXT_JOIN)[0] ?? "").trim();
  return route === "aix" ? first.startsWith(AIX_HEAD) : !first.startsWith(AIX_HEAD);
}

/**
 * 竹内さんの一手の正解の符号（試験の accept と同じ語彙・本物の外れの表 realmiss-table.staffCodesOf と同じ組）。
 *   AIX の番＝最初の AIX の符号（物件の4種は族 AIX:物件）＋窓の中のほかの AIX の符号＋それぞれが果たす約束（物件確認した→2段:check・物件→2段:pickup・見積書→2段:estimate）。
 *   返信の番＝窓の手打ちの通（AIX の通は除く）の言った事 → 2段:<種類>（約束があれば）か 返信 ＋ 窓の中の AIX が果たす約束（穴2: 約束の後の AIX で二段を果たした番）。
 *   staffText は buildProblem の形（通を「\n―\n」でつなぎ、AIX の通は頭に【AIX】）。windowAix は窓の中の AIX の押しの種類（作る台本が aix_usage_logs から読む）。
 *   返信の番で窓に AIX も混ざった物は burstAix の印（数えて見る・外さない）。竹内さんの送信が写しに無い（字の通が無い）番は符号を作らない（codes 空＝呼ぶ側で外す）
 */
export function goldCodesOf(
  c: Pick<HoldoutCand, "route" | "aix">, staffText: string | null | undefined, windowAix: ReadonlyArray<string | null | undefined> = [],
): { codes: string[]; burstAix: boolean } {
  const parts = String(staffText ?? "").split(STAFF_TEXT_JOIN).map((s) => s.trim()).filter(Boolean);
  if (!parts.length) return { codes: [], burstAix: false };
  const winCodes = windowAix.map((a) => aixCodeOf(a)).filter(nonNull);
  const winFul = winCodes.map(fulfilCodeOf).filter(nonNull);
  if (c.route === "aix") {
    const code = aixCodeOf(c.aix);
    if (!code) return { codes: [], burstAix: false };
    const ful = fulfilCodeOf(code);
    return { codes: uniq([code, ...(ful ? [ful] : []), ...winCodes, ...winFul]), burstAix: false };
  }
  const texts = parts.filter((p) => !p.startsWith(AIX_HEAD));
  return { codes: uniq([...replyCodesOf(staffActsOf(texts.join("\n"))), ...winFul]), burstAix: texts.length < parts.length || winCodes.length > 0 };
}

/** 窓の時刻（AIX の押しを読む範囲）: 頭＝送信の2分前（お客様の最後の通より前には戻さない）・尻＝送信から30分か次のお客様の通の前の早い方 */
export function holdoutWindowOf(custAt: string, sendAt: string, nextCustAt: string | null | undefined): { from: string; to: string } | null {
  const c = Date.parse(custAt), s = Date.parse(sendAt);
  if (!Number.isFinite(c) || !Number.isFinite(s) || s < c) return null;
  const n = nextCustAt ? Date.parse(nextCustAt) : NaN;
  const to = Number.isFinite(n) && n > s ? Math.min(n - 1, s + ST2_HOLDOUT_WINDOW_MS) : s + ST2_HOLDOUT_WINDOW_MS;
  return { from: new Date(Math.max(c, s - ST2_HOLDOUT_PRESS_LEAD_MS)).toISOString(), to: new Date(to).toISOString() };
}

/** 第2の竹内の問いが読む台帳の欄だけ（stateOf と同じ表・同じ欄）。文・物件名・金額は持たない */
const LEDGER_KEEP: Readonly<Record<string, ReadonlyArray<string>>> = {
  sent_properties: ["recruitment_checked_at"], estimate_records: [], property_pickups: [], viewings: [], viewing_history: [], aix_usage_logs: ["aix_type", "check_pattern"],
};
export type HoldoutMeta = {
  key: string; strict: boolean; node: string | null; substate: string | null; cell: string | null; thin16: boolean; vecScene: string;
  route: "reply" | "aix"; aix: string | null; picker: string | null; burstAix: boolean; sendAt: string; version: string;
};
export type HoldoutProblem = St2Problem & { holdout: HoldoutMeta };
/** 作った問題（buildProblem の形）を、第2の竹内の当てに要る物だけの軽い形にする（竹内さんの文 staffText・当時のブレイン・画像の道・引用の印は持たない） */
export function slimHoldoutProblem(p: St2Problem, c: HoldoutCand, gold: { codes: string[]; burstAix: boolean }, sendAt: string): HoldoutProblem {
  const ledger: Record<string, St2LedgerRow[]> = {};
  for (const [t, keep] of Object.entries(LEDGER_KEEP)) {
    const rows = p.ledger?.[t];
    if (!rows || !rows.length) continue;
    ledger[t] = rows.map((r) => {
      const row: Record<string, unknown> = {};
      for (const k of keep) if (r.row && r.row[k] !== undefined) row[k] = r.row[k];
      return { ago: typeof r.ago === "number" ? r.ago : null, row };
    });
  }
  const context: St2Msg[] = (p.context ?? []).slice(-ST2_HOLDOUT_CTX).map((m) => ({ s: m.s, t: m.t ?? null, aix: !!m.aix, ago: typeof m.ago === "number" ? m.ago : null, ...(m.it ? { it: m.it } : {}) }));
  return {
    id: `${HOLDOUT_ID_PREFIX}${c.sendId}`, conv: c.conv, at: p.at, sub: p.sub ?? null, hourJst: typeof p.hourJst === "number" ? p.hourJst : null, customer: p.customer ?? null,
    context, pc: p.pc ?? null, ledger, accept: [...gold.codes], mustNot: [],
    holdout: {
      key: c.key, strict: c.strict, node: c.node, substate: c.substate, cell: c.cell, thin16: inThin16(c.cell), vecScene: c.vecScene,
      route: c.route, aix: c.aix, picker: c.picker, burstAix: gold.burstAix, sendAt, version: ST2_HOLDOUT_VERSION,
    },
  };
}

/**
 * 試験の問題（竹内さん本人の番）の地図のマス（#2002 ② を金の回でも数える）: 同じ会話の近さの表の行のうち、turn_at ≤ 問題の at ＜ 送信の時刻 の一番早い送信の行。
 *   無ければ入れない（従業員の番・近さの表に無い番）。sendAt の無い行は使わない
 */
export function examCellsOf(
  exam: ReadonlyArray<ExamTurnLite>, rows: ReadonlyArray<HoldoutVecRow & { sendAt?: string | null }>,
): Record<string, { key: string; cell: string | null }> {
  const byConv = new Map<string, Array<{ key: string; cell: string | null; turn: number; send: number }>>();
  for (const r of rows) {
    const turn = Date.parse(r.turn_at), send = r.sendAt ? Date.parse(r.sendAt) : NaN;
    if (!Number.isFinite(turn) || !Number.isFinite(send) || !String(r.source_key ?? "").startsWith("msg:")) continue;
    const k = convKeyOf(r.conversation_id);
    const a = byConv.get(k) ?? [];
    a.push({ key: r.source_key, cell: cellOf(r.route_node, r.route_substate), turn, send });
    byConv.set(k, a);
  }
  const out: Record<string, { key: string; cell: string | null }> = {};
  for (const e of exam) {
    const at = Date.parse(e.at);
    if (!Number.isFinite(at)) continue;
    let best: { key: string; cell: string | null; send: number } | null = null;
    for (const r of byConv.get(convKeyOf(e.conv)) ?? []) if (r.turn <= at && at < r.send && (!best || r.send < best.send)) best = r;
    if (best) out[e.id] = { key: best.key, cell: best.cell };
  }
  return out;
}

// ─── 数え（場面×会話ごと別・地図のマス） ─────────────────────────────────────────

export type HoldoutCount = { key: string; all: number; strict: number; reply: number; aix: number; burstAix: number };
function countsBy(ps: ReadonlyArray<HoldoutProblem>, keyOf: (p: HoldoutProblem) => string): HoldoutCount[] {
  const m = new Map<string, HoldoutCount>();
  for (const p of ps) {
    const key = keyOf(p);
    const c = m.get(key) ?? { key, all: 0, strict: 0, reply: 0, aix: 0, burstAix: 0 };
    c.all++;
    if (p.holdout.strict) c.strict++;
    if (p.holdout.route === "aix") c.aix++; else c.reply++;
    if (p.holdout.burstAix) c.burstAix++;
    m.set(key, c);
  }
  return [...m.values()].sort((a, b) => b.all - a.all || a.key.localeCompare(b.key));
}
/** 場面（試験の sub の頭）ごと。多い順・同じ数は名前の順 */
export const holdoutSceneCounts = (ps: ReadonlyArray<HoldoutProblem>): HoldoutCount[] => countsBy(ps, (p) => sceneOfSub(p.sub));
/** 地図のマスごと（マスの無い番は「マスなし」） */
export const holdoutCellCounts = (ps: ReadonlyArray<HoldoutProblem>): HoldoutCount[] => countsBy(ps, (p) => p.holdout.cell ?? "マスなし");
/** 1行（数と場面・マスの名前だけ・会話の文は出さない） */
export function holdoutCountLine(c: HoldoutCount): string {
  return `- ${c.key}: ${c.all}（会話ごと別 ${c.strict}・返信 ${c.reply}・AIX ${c.aix}${c.burstAix ? `・返信の番に AIX も混ざった ${c.burstAix}` : ""}）`;
}

export type HoldoutFile = {
  version: string; builtAt: string; since: string; nearMs: number;
  /** vecRows は本線の行の数。a3＝本線の外の行（追客・ほかの後・型の読めない行）の数（有る時だけ・2027-01-01 統括役 03:0x） */
  counts: { vecRows: number; cands: number; built: number; strict: number; thin16: number; a3?: { followup: number; after_other: number; unknown: number } };
  dropped: Record<string, number>; skipped: Record<string, number>;
  /** 試験の問題 id → 地図のマス（金の回で #2002 ② を数える） */
  examCells: Record<string, { key: string; cell: string | null }>;
  /** 送る時の関所で外れる見込み（作る所では外さない・訳の頭ごと・@2 から・統括役 01/01 3時台 イ） */
  gate: Record<St2Provider, Array<[string, number]>>;
  problems: HoldoutProblem[];
};
/** 置き場を読む時の版の確かめ（今の版でない・版の無い置き場は読まない＝前の置き場と混ぜない）。読んでよい＝null */
export function holdoutFileVersionReason(f: { version?: unknown } | null | undefined): string | null {
  const v = typeof f?.version === "string" ? f.version : "";
  return v === ST2_HOLDOUT_VERSION ? null : `置き場の版が違う（${v || "版なし"}・今は ${ST2_HOLDOUT_VERSION}）＝読まない`;
}
/** 送る時の関所で外れる見込み（作る所では外さない＝数えるだけ・@2・統括役 01/01 3時台 イ）。送り先ごとに訳の頭で束ねた数（問題は減らさない）。
 *  関所は送る時と同じ st2-send-gate.st2TurnBlockReason・伏せは台本と同じ物を渡す（作る台本は st2-move-predict の mask と同じ形） */
export function holdoutGateOf(problems: ReadonlyArray<HoldoutProblem>, mask: St2GateMask): HoldoutFile["gate"] {
  const gate = {} as HoldoutFile["gate"];
  for (const to of ST2_PROVIDERS) gate[to] = st2WhyHeadCounts(problems.flatMap((p) => { const w = st2TurnBlockReason(p, to, mask); return w ? [w] : []; }));
  return gate;
}
/** 見込みの1行（送り先ごと・0 の時も出す＝黙って外さない） */
export function holdoutGateLine(gate: HoldoutFile["gate"]): string {
  const txt = (xs: ReadonlyArray<[string, number]>) => `${xs.reduce((a, [, v]) => a + v, 0)}${xs.length ? `（${xs.map(([k, v]) => `${k} ${v}`).join("・")}）` : ""}`;
  return `送る時の関所で外れる見込み（作る所では外さない・数えるだけ）: ${ST2_PROVIDERS.map((to) => `${ST2_PROVIDER_JA[to]} 行き ${txt(gate[to] ?? [])}`).join("｜")}`;
}
