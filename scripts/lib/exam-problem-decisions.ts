// scripts/lib/exam-problem-decisions.ts — 問題が試す竹内さんの決め（spec.json の decisions 欄）の形・確かめ・付け方（純関数・LLM/DB なし）
//
// 2026-12-24 W2（台帳 #1622・統括役の頼み・竹内さんの決め 12/24 KB 4d192a1b「試験の土台とかもちゃんと整備して、ちゃんとできるように」）:
//   問題 595 のうち決めの id を持つのは 61（10%）・その中の4問は退役した決め・audit-decision-exam-align がつなげた決めは 1,553本のうち3本だけ
//   （「食い違い 0」は見せかけ）。問題の側に「どの決めを試すか」の欄が無く、決めの本文に問題の番号が書いてある時しかつながらなかった。
//   形は decision-exam-align の linked の1行 {problem, move, polarity, quote} から problem を問題の側に持った {kb(頭8字), move, polarity, quote}
//   （新しい形を作らない・足すより先につなぐ P0 3041baaa）。move は試験の符号（scripts/lib/brain-exam-score.ts の先頭・返信／2段:<種類>／なし／AIX:<action>[/<ピッカー>]／AIX:物件）。
//   ① 足す入口（brain-exam-add --add／--add-batch・realmiss-add-watch）で欄の無い・形の違う・正解と食い違う物は断る（止める EXAM_ADD_DECISIONS=off）
//   ② 今ある問題には、費用0の付け方（問題の欄・札・文の中の決めの id／決めの本文の問題の番号／近さのつなぎ）を先に使う。一手が決まらない物は「迷う」に残す（推測で埋めない）
//   ③ decision-exam-align はこの欄でも数える（欄の決めが退役・正解と食い違い）
//   決めの一手の読み方は decision-exam-align.movesOfDecision（同じ語の当て方）。問題の中身の hash（brain-exam-baseline.problemHash）には入れない＝前の取り置きを作り直さない
import { hasMove, movesOfDecision, scenesOfDecision, type KbDecision, type Polarity } from "./decision-exam-align";

/** 問題が試す決めの1行（decision-exam-align の linked の1行と同じ欄・problem は問題の側） */
export type ProblemDecision = { kb: string; move: string; polarity: Polarity; quote: string };
/** 正解の欄（spec の1問・問題のどちらでも） */
export type DecisionGold = {
  id?: string; accept?: readonly string[]; acceptStrict?: readonly string[]; mustNot?: readonly string[];
  decisions?: readonly ProblemDecision[] | null;
  kb?: readonly string[] | null; kbCheck?: string | null; tags?: readonly string[] | null; why?: string | null; writerNote?: string | null;
  ng?: readonly string[] | null; asks?: ReadonlyArray<{ point?: string | null }> | null; acceptWhen?: { note?: string | null } | null;
};

/** 試験の符号（brain-exam-score の先頭と同じ） */
export const MOVE_RE = /^(?:返信|なし|2段(?::[a-z_]+)?|AIX(?::(?:物件|左右|[a-z_]+(?:\/[a-z_]+)?))?|右:全力)$/;
export const KB8_RE = /^[0-9a-f]{8}$/;
/** 文の中の頭8字（前後が英数字でない8字の16進）。explicitKbIdsOf と決めを引く形の数え（citePlacesOf・#2061）が同じ物を使う */
const KB8_IN_TEXT_RE = /(?<![0-9a-zA-Z])([0-9a-f]{8})(?![0-9a-zA-Z])/g;
export const QUOTE_MAX = 160;
/** 足す入口の門（既定 on・止める EXAM_ADD_DECISIONS=off） */
export function decisionsGateOn(env: Record<string, string | undefined> = process.env): boolean {
  return String(env.EXAM_ADD_DECISIONS ?? "").trim().toLowerCase() !== "off";
}
/** 足す時の書き方（--decision= の値・断る時の言い添え） */
export const DECISION_ARG_HELP = '--decision="<決めの頭8字>|<一手（返信・2段:check・AIX:property_check_result 等）>|allow|forbid|<決めの言葉（決めの本文から・160字まで）>"（何本でも・決めの一手が正解の accept に入る＝allow／mustNot に入る＝forbid）';

/** --decision= の値を読む（形が違えば理由の文字列） */
export function parseDecisionArg(s: string): ProblemDecision | string {
  const [kb0, move0, pol0, ...rest] = String(s ?? "").split("|");
  const kb = String(kb0 ?? "").trim().toLowerCase().slice(0, 8), move = String(move0 ?? "").trim(), polarity = String(pol0 ?? "").trim(), quote = rest.join("|").trim();
  if (!KB8_RE.test(kb)) return `決めの頭8字が無い（${String(kb0 ?? "").trim() || "空"}）`;
  if (!MOVE_RE.test(move)) return `一手が試験の符号でない（${move || "空"}）`;
  if (polarity !== "allow" && polarity !== "forbid") return `向きは allow か forbid（${polarity || "空"}）`;
  if (!quote) return "決めの言葉が無い";
  return { kb, move, polarity, quote: quote.slice(0, QUOTE_MAX) };
}

/** ピッカーまで書いた符号（AIX:property_check_result/mgmt_parking）も、ピッカーの無い符号と同じ一手に数える */
const base = (m: string) => m.replace(/\/[a-z_]+$/, "");
export function goldHas(list: readonly string[] | null | undefined, m: string): boolean {
  const l = [...(list ?? [])];
  return hasMove(l, m) || hasMove(l.map(base), base(m));
}
// 2027-01-02 作業員W1（台帳 #2257・#2168 の子・統括役 01/02「ア」）: 門をピッカーまで比べる。
//   goldHas はピッカーを畳む（base）ので、ピッカーだけ違う「許す」と「禁じる」が正解と食い違うと断られていた
//   （#2168 の q891＝about_move_in を許して mgmt_move_in を禁じる・q892＝物件確認した を許して about／mgmt のピッカーを禁じる、で2回）。
//   当て方は採点（brain-exam-score.codeMatches）と同じ向き: ピッカーの無い符号はどのピッカーにも当たる・ピッカーつきの符号はそのピッカーだけ。
//   goldCovers＝並びのどれかが一手を全部含む／goldOverlaps＝どれかと重なる（片方がもう片方を含む）。ピッカー違いは重ならない。
//   goldHas（畳む当て方）は今まで通り残す（ほかの読み手の形を変えない）
const pickerOf = (m: string): string | null => /^AIX:[a-z_]+\/([a-z_]+)$/.exec(m)?.[1] ?? null;
/** x が一手 m を全部含むか（同じ符号・同じ族・「2段」は 2段:* を含む・ピッカーの無い AIX はそのピッカーつきを含む） */
function moveCovers(x: string, m: string): boolean {
  if (hasMove([x], m)) return true;
  return pickerOf(x) === null && pickerOf(m) !== null && hasMove([x], base(m));
}
export function goldCovers(list: readonly string[] | null | undefined, m: string): boolean {
  return (list ?? []).some((x) => moveCovers(x, m));
}
export function goldOverlaps(list: readonly string[] | null | undefined, m: string): boolean {
  return (list ?? []).some((x) => moveCovers(x, m) || moveCovers(m, x));
}
/** その問題がこの一手を試しているか（allow＝正解に重なる／forbid＝言ってはいけないに重なる・ピッカーまで比べる） */
export function testsMove(p: DecisionGold, move: string, polarity: Polarity): boolean {
  return polarity === "allow" ? goldOverlaps([...(p.accept ?? []), ...(p.acceptStrict ?? [])], move) : goldOverlaps(p.mustNot, move);
}
/**
 * 正解と食い違うか（decision-exam-align.alignConflicts と同じ決まりをピッカーまで）:
 *   許す一手を mustNot が全部含む（ピッカーつきの mustNot はそのピッカーだけを禁じる＝ピッカーの無い許す一手とは食い違わない）／
 *   禁じる一手と重なる accept があり、重なる所（狭い方）を mustNot が含まない
 */
export function conflictsGold(p: DecisionGold, move: string, polarity: Polarity): boolean {
  if (polarity === "allow") return goldCovers(p.mustNot, move);
  return (p.accept ?? []).some((x) => {
    if (!(moveCovers(x, move) || moveCovers(move, x))) return false;
    const narrow = moveCovers(x, move) ? move : x;
    return !goldCovers(p.mustNot, narrow);
  });
}

export type DecisionCheck = { ok: boolean; why: string[] };
/**
 * 欄の確かめ（足す入口の門・純関数）。current＝現行の決めの頭8字（P0・P1・札「竹内さんの決定」）・retired＝退役した行の頭8字。
 *   渡さない集合は確かめない（形と正解との食い違いだけ）
 */
export function checkProblemDecisions(p: DecisionGold, o: { current?: ReadonlySet<string> | null; retired?: ReadonlySet<string> | null } = {}): DecisionCheck {
  const ds = p.decisions;
  if (!Array.isArray(ds) || !ds.length) return { ok: false, why: [`試す決めの欄（decisions）が無い。${DECISION_ARG_HELP}`] };
  const why: string[] = [];
  const seen = new Set<string>();
  for (const d of ds) {
    const tag = `${String(d?.kb ?? "?")}|${String(d?.move ?? "?")}|${String(d?.polarity ?? "?")}`;
    if (!d || !KB8_RE.test(String(d.kb ?? ""))) { why.push(`${tag}: 決めの頭8字の形でない`); continue; }
    if (!MOVE_RE.test(String(d.move ?? ""))) { why.push(`${tag}: 一手が試験の符号でない`); continue; }
    if (d.polarity !== "allow" && d.polarity !== "forbid") { why.push(`${tag}: 向きは allow か forbid`); continue; }
    if (!String(d.quote ?? "").trim()) { why.push(`${tag}: 決めの言葉が無い`); continue; }
    if (String(d.quote).length > QUOTE_MAX) { why.push(`${tag}: 決めの言葉が ${QUOTE_MAX}字を超える`); continue; }
    if (seen.has(tag)) { why.push(`${tag}: 同じ行が2つ`); continue; }
    seen.add(tag);
    if (o.retired?.has(d.kb) && !o.current?.has(d.kb)) { why.push(`${tag}: 退役した決め（新しい行の頭8字に付け替える）`); continue; }
    if (o.current && !o.current.has(d.kb)) { why.push(`${tag}: 現行の決め（P0・P1・竹内さんの決定）に無い`); continue; }
    if (conflictsGold(p, d.move, d.polarity)) { why.push(`${tag}: 正解と食い違う（${d.polarity === "allow" ? "決めが許す一手を言ってはいけない（mustNot）に持つ" : "決めが禁じる一手を正解（accept）に持つ"}）`); continue; }
    if (!testsMove(p, d.move, d.polarity)) { why.push(`${tag}: この問題はその一手を試していない（${d.polarity === "allow" ? "正解（accept）" : "言ってはいけない（mustNot）"}に無い）`); continue; }
  }
  return { ok: why.length === 0, why };
}

/** 問題の文の欄（正解の訳・書き手の注・kbCheck・acceptWhen の注・言ってはいけない・要点）。決めの頭8字（explicitKbIdsOf）と日付と言葉（retiredDatedQuotes）が同じ欄を読む＝欄の並びは1か所 */
export function goldTextsOf(p: DecisionGold): string[] {
  return [p.why, p.writerNote, p.kbCheck, p.acceptWhen?.note, ...(p.ng ?? []), ...(p.asks ?? []).map((a) => a?.point)].map((x) => String(x ?? ""));
}
/** 問題の中に書いてある決めの頭8字（欄 kb・札「決め:」・正解の訳・書き手の注・要点・言ってはいけない・acceptWhen の注・kbCheck）。決めかどうかは呼ぶ側が設計知見の集合で確かめる */
export function explicitKbIdsOf(p: DecisionGold): string[] {
  const out = new Set<string>();
  for (const k of p.kb ?? []) if (KB8_RE.test(String(k).slice(0, 8).toLowerCase())) out.add(String(k).slice(0, 8).toLowerCase());
  for (const t of p.tags ?? []) { const m = /^決め[:：]([0-9a-f]{8})/.exec(String(t)); if (m) out.add(m[1]); }
  for (const t of goldTextsOf(p)) for (const m of t.matchAll(KB8_IN_TEXT_RE)) out.add(m[1]);
  return [...out];
}

export type DerivedDecisions = { entries: ProblemDecision[]; conflicts: ProblemDecision[]; moves: number };
/** 決めの本文の一手（movesOfDecision）を問題の正解に当てる（純関数）。別の問題を名指しした一手は当てない */
export function deriveDecisions(p: DecisionGold, d: KbDecision): DerivedDecisions {
  const kb = d.id.slice(0, 8).toLowerCase();
  const mv = movesOfDecision(d).filter((m) => !m.problem || !p.id || m.problem === p.id);
  const entries: ProblemDecision[] = [], conflicts: ProblemDecision[] = [];
  const seen = new Set<string>();
  for (const m of mv) {
    const key = `${m.move}|${m.polarity}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const row: ProblemDecision = { kb, move: m.move, polarity: m.polarity, quote: m.quote.trim().slice(0, QUOTE_MAX) };
    if (conflictsGold(p, m.move, m.polarity)) conflicts.push(row);
    else if (testsMove(p, m.move, m.polarity)) entries.push(row);
  }
  return { entries, conflicts, moves: mv.length };
}

/** 付け方の出どころ（計画の表にだけ書く・欄の形には入れない） */
export type DecisionVia = "欄" | "id" | "本文の問題番号" | "近さ";
export type PlanRow = {
  id: string;
  /**
   * 付ける行（確か: 欄・id・本文の問題番号で決めが決まり、一手が正解に当たった物／近さ: 近さ minSim 以上・一手が正解に当たり・決めの場面が問題の場面と同じ物）。
   *   text＝文の決め（決めの本文に一手の語が無い・書き方の決め）を、問題が名指しした時に問題の正解の一手（accept の先頭）で付けた行
   */
  entries: Array<ProblemDecision & { via: DecisionVia; sim?: number; text?: true }>;
  /** 決めは決まったが一手が正解に当たらない（文の決め・一手の語が無い）＝迷う（安い時間に DeepSeek か人） */
  ambiguous: Array<{ kb: string; via: DecisionVia; why: string; sim?: number }>;
  conflicts: Array<ProblemDecision & { via: DecisionVia }>;
  /** 問題が持つ退役した決め（頭8字 → 新しい行の頭8字） */
  retired: Array<{ kb: string; by: string | null }>;
  /** 問題が持つ決めでない設計知見（P2・P3 の行）・設計知見に無い id */
  notDecision: string[];
};
export type PlanInput = {
  /** 現行の決め（P0・P1・札「竹内さんの決定」） */
  decisions: readonly KbDecision[];
  /** 退役した行（頭8字 → 上書きした新しい行の頭8字・無ければ null） */
  retired: ReadonlyMap<string, string | null>;
  /** 決めでない現行の行の頭8字（P2・P3） */
  otherCurrent: ReadonlySet<string>;
  /** 近さのつなぎ（問題 id → 決めの頭8字と近さ） */
  near?: ReadonlyMap<string, ReadonlyArray<{ kb: string; sim: number }>>;
  minSim?: number;
  /** 近さで付ける決めの数の上限（問題ごと） */
  maxNear?: number;
  /** 問題の場面（resolveReplyScene の9つ・お客様の通から）。渡した時だけ、近さの行は決めの場面（札・題の型）が同じ物に絞る */
  sceneOf?: ReadonlyMap<string, string | null>;
};
/** 近さの既定の線（2026-12-24 の目録のつなぎ 1,575本: 近さ 中央 0.62・上位1割 0.68＝中央より上だけ） */
export const NEAR_MIN_SIM = 0.62;
/** 1問の計画（純関数）。今の欄があればそれを先頭に残し、足りない物だけ足す */
export function planProblem(p: DecisionGold & { id: string }, inp: PlanInput, byId8: ReadonlyMap<string, KbDecision>, namedBy: ReadonlyMap<string, readonly string[]>): PlanRow {
  const row: PlanRow = { id: p.id, entries: [], ambiguous: [], conflicts: [], retired: [], notDecision: [] };
  const have = new Set<string>();
  const push = (e: ProblemDecision, via: DecisionVia, sim?: number, text?: true) => { const k = `${e.kb}|${e.move}|${e.polarity}`; if (have.has(k)) return; have.add(k); row.entries.push({ ...e, via, ...(sim !== undefined ? { sim } : {}), ...(text ? { text } : {}) }); };
  for (const e of p.decisions ?? []) push(e, "欄");
  const certain: Array<{ kb: string; via: DecisionVia }> = [
    ...explicitKbIdsOf(p).map((kb) => ({ kb, via: "id" as const })),
    ...(namedBy.get(p.id) ?? []).map((kb) => ({ kb, via: "本文の問題番号" as const })),
  ];
  const done = new Set<string>((p.decisions ?? []).map((e) => e.kb));
  for (const c of certain) {
    if (done.has(c.kb)) continue;
    done.add(c.kb);
    if (inp.retired.has(c.kb) && !byId8.has(c.kb)) { row.retired.push({ kb: c.kb, by: inp.retired.get(c.kb) ?? null }); continue; }
    const d = byId8.get(c.kb);
    if (!d) { if (inp.otherCurrent.has(c.kb)) row.notDecision.push(c.kb); continue; } // 設計知見に無い 8桁（日付・hash）は数えない
    const r = deriveDecisions(p, d);
    for (const e of r.entries) push(e, c.via);
    for (const e of r.conflicts) row.conflicts.push({ ...e, via: c.via });
    // 文の決め（決めの本文に一手の語が無い＝書き方・挨拶・言い回しの決め）を問題が名指しした時は、問題の正解の一手（accept の先頭）で付ける＝「この一手の文でこの決めを守る」
    //   （決めと問題のつながりは問題の側に書いてある＝確か。一手は問題の正解のまま・推測で別の一手にしない）。一手の語はあるのに正解に当たらない物は迷う
    if (!r.entries.length && !r.conflicts.length && !r.moves && (p.accept ?? []).length && MOVE_RE.test(String(p.accept![0]))) push({ kb: c.kb, move: String(p.accept![0]), polarity: "allow", quote: d.title.trim().slice(0, QUOTE_MAX) }, c.via, undefined, true);
    else if (!r.entries.length && !r.conflicts.length) row.ambiguous.push({ kb: c.kb, via: c.via, why: r.moves ? "決めの一手がこの問題の正解（accept・mustNot）に無い" : "決めの本文に一手の語が無い（文の決め）・正解の一手が無い" });
  }
  // 近さ: 確かな行が無い問題だけ・近い順に上限まで。一手が正解に当たり、決めの場面（札・題の型）が問題の場面と同じ物だけ付ける。
  //   それ以外の近い決めは「迷う」（近さだけでは決めと言えない＝安い時間に DeepSeek か人で確かめる）
  if (!row.entries.length && inp.near) {
    let n = 0;
    const scene = inp.sceneOf?.get(p.id) ?? null;
    for (const x of [...(inp.near.get(p.id) ?? [])].sort((a, b) => b.sim - a.sim)) {
      if (n >= (inp.maxNear ?? 2) || x.sim < (inp.minSim ?? NEAR_MIN_SIM)) break;
      if (done.has(x.kb)) continue;
      const d = byId8.get(x.kb);
      if (!d) continue;
      done.add(x.kb);
      const sim = Math.round(x.sim * 1000) / 1000;
      const r = deriveDecisions(p, d);
      const scs = inp.sceneOf ? scenesOfDecision(d) : [];
      const sceneOk = !inp.sceneOf || (!!scene && scs.includes(scene as never));
      if (r.entries.length && sceneOk) { for (const e of r.entries) push(e, "近さ", sim); n++; }
      else if (r.conflicts.length && sceneOk) for (const e of r.conflicts) row.conflicts.push({ ...e, via: "近さ" });
      else row.ambiguous.push({ kb: x.kb, via: "近さ", why: r.entries.length || r.conflicts.length ? `近く一手も当たるが決めの場面（${scs.join("・") || "札なし"}）が問題の場面（${scene ?? "-"}）と違う` : "近いが決めの一手が正解に当たらない", sim });
    }
  }
  return row;
}
/** 決めの本文が名指しした問題（問題 id → 決めの頭8字）。movesOfDecision の problem から */
export function namedProblemsOf(ds: readonly KbDecision[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const d of ds) for (const m of movesOfDecision(d)) if (m.problem) { const l = out.get(m.problem) ?? []; const k = d.id.slice(0, 8).toLowerCase(); if (!l.includes(k)) l.push(k); out.set(m.problem, l); }
  return out;
}
/** 計画の数え（型ごとに全体で何件か） */
export type PlanCount = { problems: number; withEntries: number; byVia: Record<DecisionVia, number>; ambiguous: number; ambiguousProblems: number; conflicts: number; conflictProblems: number; retired: number; retiredProblems: number; notDecision: number; none: number };
export function countPlan(rows: readonly PlanRow[]): PlanCount {
  const byVia: Record<DecisionVia, number> = { 欄: 0, id: 0, 本文の問題番号: 0, 近さ: 0 };
  for (const r of rows) for (const v of new Set(r.entries.map((e) => e.via))) byVia[v]++;
  return {
    problems: rows.length,
    withEntries: rows.filter((r) => r.entries.length).length,
    byVia,
    ambiguous: rows.reduce((a, r) => a + r.ambiguous.length, 0), ambiguousProblems: rows.filter((r) => !r.entries.length && r.ambiguous.length).length,
    conflicts: rows.reduce((a, r) => a + r.conflicts.length, 0), conflictProblems: rows.filter((r) => r.conflicts.length).length,
    retired: rows.reduce((a, r) => a + r.retired.length, 0), retiredProblems: rows.filter((r) => r.retired.length).length,
    notDecision: rows.reduce((a, r) => a + r.notDecision.length, 0),
    none: rows.filter((r) => !r.entries.length && !r.ambiguous.length && !r.conflicts.length && !r.retired.length).length,
  };
}
/** 欄に書く形（via・sim を外し、決めの頭8字・一手・向き・言葉だけ） */
export function toField(entries: PlanRow["entries"]): ProblemDecision[] {
  return entries.map(({ kb, move, polarity, quote }) => ({ kb, move, polarity, quote }));
}

/** decision-exam-align を欄で数え直す（純関数）: linked は alignConflicts と同じ形（決めの頭8字 → {problem, move, polarity, quote}） */
export type FieldAlign = {
  linked: Map<string, Array<{ problem: string; move: string; polarity: Polarity; quote: string }>>;
  conflicts: Array<{ kb: string; problem: string; move: string; polarity: Polarity; quote: string; kind: "試験が禁じる" | "試験が正解にしている" }>;
  /** 欄の決めが退役した問題（見直し待ち・by＝上書きした新しい行の頭8字） */
  retired: Array<{ kb: string; problem: string; by: string | null }>;
  /** 欄の決めが現行の決めにも退役にも無い */
  unknown: Array<{ kb: string; problem: string }>;
  problems: number; withField: number;
};
export function alignByField(probs: ReadonlyArray<DecisionGold & { id: string }>, current: ReadonlySet<string>, retired: ReadonlyMap<string, string | null>): FieldAlign {
  const out: FieldAlign = { linked: new Map(), conflicts: [], retired: [], unknown: [], problems: probs.length, withField: 0 };
  for (const p of probs) {
    const ds = Array.isArray(p.decisions) ? p.decisions : [];
    if (ds.length) out.withField++;
    for (const d of ds) {
      const kb = String(d.kb ?? "").slice(0, 8).toLowerCase();
      if (!current.has(kb)) { if (retired.has(kb)) out.retired.push({ kb, problem: p.id, by: retired.get(kb) ?? null }); else out.unknown.push({ kb, problem: p.id }); continue; }
      if (conflictsGold(p, d.move, d.polarity)) out.conflicts.push({ kb, problem: p.id, move: d.move, polarity: d.polarity, quote: d.quote, kind: d.polarity === "allow" ? "試験が禁じる" : "試験が正解にしている" });
      const l = out.linked.get(kb) ?? [];
      l.push({ problem: p.id, move: d.move, polarity: d.polarity, quote: d.quote });
      out.linked.set(kb, l);
    }
  }
  return out;
}

// ── 退役の見張り（2026-12-24 W2 台帳 #1623・試験の考え方の正本 exam-thinking-canon.ts の原則3「正解は今の決めと合う」の点検の中身）──────────
//   決めが退役したら、その決めを持つ問題の正解を「見直し待ち」にする。持ち方は3つ: 問題の文の id（正解の訳・書き手の注・要点など）・試す決めの欄・
//   結んだつなぎ（exam_problem_kb_links の kind=fixed＝直して通った問題を知見に結んだ物）。近さのつなぎ（kind=auto）は問題の正解の根拠ではない＝数だけ出し、
//   晩の目録の作り直し（exam-rag --index・日曜は --relink）で付け替わる。
// 2026-12-24 W2（統括役 12/24「q777 を #1623 の見直し待ちの最初の実物に」）: 4つ目の持ち方「決めが名指し」＝退役した決めの本文（題・中身・根拠・状況）が
//   問題の番号（q777）か、問題の会話の頭8字（後ろに日付 12/09 が続けばその日の問題だけ）を書いている物。q777 は問題の文に決めの id が無く、欄もつなぎも無かった＝
//   3つの持ち方では見えなかった（退役した b1aa3683 の根拠「実送信がこの形（2cc8695b 12/09）」）。
//   見直した組は問題の欄 retiredReviewed（[{ kb, at, note }]・note が理由）に書く。書いた組は見直し待ちから外す（名指しは退役した行に残り消えない＝印が無いと台帳の行が閉じない）
// 2026-12-29 W2（台帳 #2060・#1623 の子・統括役 12/29「拾っていなければ見張りの穴なので、#1623 の子に1行足して、拾えるようにしてください」）:
//   5つ目の持ち方「日付と言葉」＝問題の文が決めを id でなく「日付＋決めの言葉」で引く物（q195 は 12/28 に退役した決めを「10/20 P1: 物件資料への『…』」で引くのに
//   12/28 晩の見張りは 0＝4つの持ち方のどれでもない: 文に id 無し・欄は別の決め・結んだつなぎ無し（近さだけ）・退役した行の本文は問題も会話も名指ししない）。
//   形は retiredDatedQuotes の頭。候補は晩の数えを統括役に見せてから見直し待ちに入れる（CLI の --dated-quotes・既定は数えるだけ）
export type RetiredVia = "文の id" | "欄" | "結んだつなぎ" | "決めが名指し" | "日付と言葉";
export type RetiredReview = { kb: string; by: string | null; problems: Array<{ id: string; via: RetiredVia[] }> };
const jstMd = (ms: number) => { const d = new Date(ms + 9 * 3_600_000); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`; };
/** 退役した決めの本文が名指しした問題（純関数）。texts＝退役した行の頭8字 → 本文。問題番号（q123）か、会話の頭8字＋前後16字の日付（12/09・12月9日）＝その日の問題だけ。
 *  日付の無い会話の名指しは番が決まらない（12/24 の数え: 会話だけ 9本が 65問に広がる＝見直し待ちを溢れさせる）＝見直しに入れず convOnly に数だけ */
export function retiredCitations(texts: ReadonlyMap<string, string>, problems: ReadonlyArray<{ id: string; conv?: unknown; at?: unknown }>, current: ReadonlySet<string>): { pairs: Array<{ kb: string; problem: string }>; convOnly: Array<{ kb: string; conv: string; problems: number }> } {
  const ids = new Set(problems.map((p) => p.id));
  const byConv = new Map<string, Array<{ id: string; md: string }>>();
  for (const p of problems) {
    const c = String(p.conv ?? "").slice(0, 8).toLowerCase(); if (!/^[0-9a-f]{8}$/.test(c)) continue;
    const ms = Date.parse(String(p.at ?? ""));
    byConv.set(c, [...(byConv.get(c) ?? []), { id: p.id, md: Number.isFinite(ms) ? jstMd(ms) : "" }]);
  }
  const out: Array<{ kb: string; problem: string }> = [], seen = new Set<string>(), convOnly: Array<{ kb: string; conv: string; problems: number }> = [];
  const push = (kb: string, problem: string) => { const k = `${kb}|${problem}`; if (!seen.has(k)) { seen.add(k); out.push({ kb, problem }); } };
  for (const [kb, text] of texts) {
    if (current.has(kb)) continue;
    const t = String(text ?? "").normalize("NFKC");
    for (const m of t.matchAll(/(?<![0-9A-Za-z])q(\d{3,4})(?![0-9A-Za-z])/g)) if (ids.has(`q${m[1]}`)) push(kb, `q${m[1]}`);
    for (const m of t.matchAll(/(?<![0-9a-zA-Z])([0-9a-f]{8})(?![0-9a-zA-Z])/g)) {
      const ps = byConv.get(m[1]); if (!ps) continue;
      const i = m.index ?? 0;
      const d = /^[\s（(・,、:：]*(\d{1,2})[\/月](\d{1,2})/.exec(t.slice(i + 8, i + 24)) ?? /(\d{1,2})[\/月](\d{1,2})日?[^\d]{0,6}$/.exec(t.slice(Math.max(0, i - 16), i));
      if (!d) { convOnly.push({ kb, conv: m[1], problems: ps.length }); continue; }
      const md = `${Number(d[1])}/${Number(d[2])}`;
      for (const p of ps) if (p.md === md) push(kb, p.id);
    }
  }
  return { pairs: out, convOnly };
}
/** 5つ目の持ち方「日付と言葉」の幅と長さ（問題の文の日付の前後 DATED_WINDOW 字の中の『』「」の言葉・DATED_MIN_LEN 字以上） */
export const DATED_WINDOW = 40;
export const DATED_MIN_LEN = 5;
/** 退役した行の題と作った日（loadRetiredRows の2列） */
export type RetiredTitleRow = { kb: string; title: string; createdAt?: string | null };
const DATE_IN_TEXT_RE = /(?<!\d)(\d{1,2})(?:\/|月)(\d{1,2})(?!\d)/g;
const QUOTE_IN_TEXT_RE = /[『「]([^『「』」]{1,160})[』」]/g;
const normPhrase = (s: string) => s.normalize("NFKC").replace(/\s+/g, "");
const mdOf = (m: string, d: string): string | null => { const M = Number(m), D = Number(d); return M >= 1 && M <= 12 && D >= 1 && D <= 31 ? `${M}/${D}` : null; };
// 2026-12-31 W2（#2061）: 日付と言葉の読み（下の3つ）は日付と言葉の持ち方（retiredDatedQuotes）と決めを引く形の数え（citePlacesOf）が同じ物を使う＝写しを作らない
/** 文の中の日付の所（月/日・月日・形の正しい日付だけ） */
const datesInText = (t: string): Array<{ md: string; s: number; e: number }> =>
  [...t.matchAll(DATE_IN_TEXT_RE)].flatMap((m) => { const md = mdOf(m[1], m[2]); return md ? [{ md, s: m.index ?? 0, e: (m.index ?? 0) + m[0].length }] : []; });
/** 文の中の『』「」の言葉の所（空白を除いて minLen 字以上） */
const quotesInText = (t: string, minLen: number): Array<{ s: number; e: number; q: string }> =>
  [...t.matchAll(QUOTE_IN_TEXT_RE)].map((m) => ({ s: m.index ?? 0, e: (m.index ?? 0) + m[0].length, q: normPhrase(m[1]) })).filter((x) => x.q.length >= minLen);
/** 言葉が日付の後か前の w 字の内（言葉の中の日付・重なる物は入れない） */
const quoteNearDate = (q: { s: number; e: number }, d: { s: number; e: number }, w: number): boolean => (q.s >= d.e && q.s - d.e <= w) || (q.e <= d.s && d.s - q.e <= w);
/** 退役した決めを「日付＋言葉」で引いた問題（純関数・#2060）。退役した行の日付＝作った日（JST）と題に書いた日付・言葉＝題の『』「」の中（DATED_MIN_LEN 字以上）。
 *  問題の文（goldTextsOf）の日付の前後 DATED_WINDOW 字に『』「」の言葉があり、その日付の退役した行の題が言葉を含む（か題の言葉を言葉が含む）組だけ。
 *  日付だけ・言葉だけでは組にしない（同じ日の決めは何本もある・お客様の言葉は他の問題にも出る＝見直し待ちを溢れさせない） */
export function retiredDatedQuotes(rows: ReadonlyArray<RetiredTitleRow>, problems: ReadonlyArray<DecisionGold & { id: string }>, current: ReadonlySet<string>, o: { window?: number; minLen?: number } = {}): Array<{ kb: string; problem: string }> {
  const W = o.window ?? DATED_WINDOW, L = o.minLen ?? DATED_MIN_LEN;
  const byMd = new Map<string, Array<{ kb: string; title: string; phrases: string[] }>>();
  for (const r of rows) {
    const kb = String(r.kb ?? "").slice(0, 8).toLowerCase();
    if (!KB8_RE.test(kb) || current.has(kb)) continue;
    const raw = String(r.title ?? "").normalize("NFKC");
    const title = normPhrase(raw); if (!title) continue;
    const phrases = [...raw.matchAll(QUOTE_IN_TEXT_RE)].map((m) => normPhrase(m[1])).filter((x) => x.length >= L);
    const mds = new Set<string>();
    const ms = Date.parse(String(r.createdAt ?? "")); if (Number.isFinite(ms)) mds.add(jstMd(ms));
    for (const m of raw.matchAll(DATE_IN_TEXT_RE)) { const md = mdOf(m[1], m[2]); if (md) mds.add(md); }
    for (const md of mds) byMd.set(md, [...(byMd.get(md) ?? []), { kb, title, phrases }]);
  }
  const out: Array<{ kb: string; problem: string }> = [], seen = new Set<string>();
  if (!byMd.size) return out;
  for (const p of problems) for (const text of goldTextsOf(p)) {
    const t = text.normalize("NFKC");
    const quotes = quotesInText(t, L);
    if (!quotes.length) continue;
    for (const d of datesInText(t)) {
      const cands = byMd.get(d.md); if (!cands) continue;
      for (const q of quotes) {
        if (!quoteNearDate(q, d, W)) continue;
        for (const c of cands) if (c.title.includes(q.q) || c.phrases.some((x) => q.q.includes(x))) { const k = `${c.kb}|${p.id}`; if (!seen.has(k)) { seen.add(k); out.push({ kb: c.kb, problem: p.id }); } }
      }
    }
  }
  return out;
}

// 2026-12-31 W2（台帳 #2061・#2060 の型「持ち方の抜け」を数で先に見つける・KB e6d3fb79 ⑤ 見つかった事を他に応用する）:
//   問題の文（goldTextsOf と同じ欄）が決めを引く所を形に分け、形ごとの問題の数と、退役の見張りのどの持ち方にも当たらない問題を数える
//   （数えるだけ・見直し待ちの組と台帳の行は変えない）。日付と言葉の読みは日付と言葉の持ち方と同じ（datesInText・quotesInText・quoteNearDate・DATED_WINDOW・DATED_MIN_LEN）。
//   形: id＝設計知見の頭8字（explicitKbIdsOf と同じ欄・札・kb）／日付＋言葉＝決めの印のある日付の後か前 DATED_WINDOW 字に DATED_MIN_LEN 字以上の『』「」／
//   日付＋段＝日付の直後の P0〜P3（10/20 P1）で言葉が無い／日付だけ＝決めの印のある日付で id・言葉・段が無い／
//   言葉だけ＝決めの印の近くの『』「」で、近くに日付も id も無い。日付と言葉の近く（CITE_ID_WINDOW 字）に頭8字があれば id の所に入れる（id で引ける）。
//   決めの印に「竹内さん」は入れない（12/31 の spec で、竹内さんだけが印の日付 59か所は決めの語が無く、26か所が「番」の語＝竹内さんの通を引く所・決めではない）。
//   段の語（P0〜P3）は日付の直後の段だけを印にする（12/31 の目の読み 10問: 決めを引く 6・取り違え 4。うち3つは W1 の 12/20 の照らしの注（同じ場面に新しい段の
//   食い違いが無い）の P1 を印にした＝照らしの日付で決めではない。同じ型の6問は全部この注。印の幅を 15字に狭めても同じ6問は消えるが、日付＋言葉 2問も消える＝幅でなく段の読み方を直した）。
//   12/31 の数え（669問・8字の16進を全部 id とした下見）: 決めを引く 196問・日付だけ 64・日付＋言葉 28・言葉だけ 3・日付＋段 0（10/20 P1 の3問は言葉が近い）・
//   欄の無い問題で読まない形を持つ 48問（日付だけ 46・言葉だけ 2）。晩は設計知見の頭8字だけを id にする（会話の頭8字は id にしない）
export type CiteForm = "id" | "日付＋言葉" | "日付＋段" | "日付だけ" | "言葉だけ";
export const CITE_FORMS: readonly CiteForm[] = ["id", "日付＋言葉", "日付＋段", "日付だけ", "言葉だけ"];
/** 形ごとに、その形を読む退役の見張りの持ち方（空＝読む持ち方が無い）。欄・結んだつなぎ・決めが名指しは問題の文を読まない（問題ごとに otherHeld で数える） */
export const CITE_FORM_READERS: Readonly<Record<CiteForm, readonly RetiredVia[]>> = { id: ["文の id"], "日付＋言葉": ["日付と言葉"], "日付＋段": [], "日付だけ": [], "言葉だけ": [] };
/** 日付・言葉の前後で決めの印を探す幅（字） */
export const CITE_MARK_WINDOW = 20;
/** 日付・言葉の前後で決めの頭8字を探す幅（字） */
export const CITE_ID_WINDOW = 60;
/** 決めの印（決め・決定・承認・指示・訂正）。竹内さんは入れない・段 P0〜P3 は日付の直後だけ（CITE_TIER_AFTER_RE・上の注） */
export const CITE_MARK_RE = /決め|決定|承認|指示|訂正/;
/** 日付の直後の段（10/20 P1・10月20日のP0）。これだけで印にもなる */
const CITE_TIER_AFTER_RE = /^日?\s*(?:の\s*)?P[0-3](?![0-9])/;
type Span = { s: number; e: number };
/** 2つの所が w 字の内（重なりも入れる） */
const spanWithin = (a: Span, b: Span, w: number): boolean => a.s <= b.e + w && b.s <= a.e + w;
/** 1問の決めを引く所の形（純関数・所ごとに1つ・並びは id → 欄ごとに日付 → 言葉）。isKb＝設計知見の頭8字か（渡さなければ8字の16進は全部 id） */
export function citePlacesOf(p: DecisionGold, o: { isKb?: (id8: string) => boolean } = {}): CiteForm[] {
  const isKb = o.isKb ?? (() => true);
  const out: CiteForm[] = explicitKbIdsOf(p).filter((k) => isKb(k)).map((): CiteForm => "id");
  for (const raw of goldTextsOf(p)) {
    const t = raw.normalize("NFKC");
    const ids: Span[] = [...t.matchAll(KB8_IN_TEXT_RE)].filter((m) => isKb(m[1])).map((m) => ({ s: m.index ?? 0, e: (m.index ?? 0) + m[0].length }));
    const quotes = quotesInText(t, DATED_MIN_LEN), dates = datesInText(t);
    const idNear = (x: Span) => ids.some((i) => spanWithin(i, x, CITE_ID_WINDOW));
    const marked = (x: Span) => CITE_MARK_RE.test(t.slice(Math.max(0, x.s - CITE_MARK_WINDOW), x.e + CITE_MARK_WINDOW));
    for (const d of dates) {
      const tier = CITE_TIER_AFTER_RE.test(t.slice(d.e, d.e + 6));
      if (!(tier || marked(d)) || idNear(d)) continue;
      if (quotes.some((q) => quoteNearDate(q, d, DATED_WINDOW))) out.push("日付＋言葉");
      else if (tier) out.push("日付＋段");
      else out.push("日付だけ");
    }
    for (const q of quotes) if (marked(q) && !idNear(q) && !dates.some((d) => spanWithin(q, d, DATED_WINDOW))) out.push("言葉だけ");
  }
  return out;
}
/** 形の数え（毎晩の退役の見張りの記録 citeForms・流れの点検 gold_cite_forms_held の元） */
export type CiteFormCount = {
  /** 見た問題・決めを引く所のある問題・所の数 */
  problems: number; citing: number; places: number;
  /** 形ごとの問題の数（1問が2つの形を持てば両方に数える） */
  byForm: Record<CiteForm, number>;
  /** 形ごとの、どの持ち方にも当たらない問題の数（読む持ち方の無い形の所を持ち、試す決めの欄・otherHeld も無い問題）。読む形は 0 */
  unheldByForm: Record<CiteForm, number>;
  /** どの持ち方にも当たらない問題（id の順） */
  unheld: string[];
  /** 当たらない問題が1つでもある形（CITE_FORMS の順・流れの点検の赤の元） */
  unreadForms: CiteForm[];
};
/** 形の数え（純関数）。otherHeld＝問題の文を読まない持ち方（結んだつなぎ・決めが名指し）が持つ問題 id。試す決めの欄（decisions）はここで見る */
export function citeFormCounts(problems: ReadonlyArray<DecisionGold & { id: string }>, o: { isKb?: (id8: string) => boolean; otherHeld?: ReadonlySet<string> } = {}): CiteFormCount {
  const zero = () => Object.fromEntries(CITE_FORMS.map((f) => [f, 0])) as Record<CiteForm, number>;
  const byForm = zero(), unheldByForm = zero(), unheld: string[] = [];
  let citing = 0, places = 0;
  for (const p of problems) {
    const ps = citePlacesOf(p, { isKb: o.isKb });
    if (!ps.length) continue;
    citing++; places += ps.length;
    const forms = new Set(ps);
    for (const f of forms) byForm[f]++;
    const unread = CITE_FORMS.filter((f) => forms.has(f) && !CITE_FORM_READERS[f].length);
    const held = (Array.isArray(p.decisions) && p.decisions.length > 0) || !!o.otherHeld?.has(p.id);
    if (!unread.length || held) continue;
    unheld.push(p.id);
    for (const f of unread) unheldByForm[f]++;
  }
  unheld.sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  return { problems: problems.length, citing, places, byForm, unheldByForm, unheld, unreadForms: CITE_FORMS.filter((f) => unheldByForm[f] > 0) };
}
/** 毎晩の1行（退役の見張りの記録 citeLine・標準出力） */
export function citeFormsLine(c: CiteFormCount): string {
  const head = `- 試験の正解の訳が決めを引く形（#2061・問題 ${c.problems}・引く所のある ${c.citing}問 ${c.places}か所）: ${CITE_FORMS.map((f) => `${f} ${c.byForm[f]}`).join("・")}`;
  if (!c.unheld.length) return `${head}｜どの持ち方にも当たらない 0問`;
  const by = c.unreadForms.map((f) => `${f} ${c.unheldByForm[f]}`).join("・");
  return `${head}｜どの持ち方にも当たらない ${c.unheld.length}問（${by}・${c.unheld.slice(0, 8).join(",")}${c.unheld.length > 8 ? " ほか" : ""}）→ 問題に決めの頭8字（札「決め:<頭8字>」か試す決めの欄）を足す`;
}
/** 流れの点検の行 gold_cite_forms_held の事実（problem-decisions-retired.json の at と citeForms）。error＝読めない */
export type CiteFormsFact = { at: string | null; citeForms: CiteFormCount | null; error: string | null };
/** 記録が古いとみなす時間（晩の仕事は毎晩1回） */
export const CITE_FORMS_STALE_H = 36;
/** 記録の読み（readCacheJson の json と missing）→ 事実。ファイルが無い＝null */
export function citeFormsFactOf(json: unknown, missing: string | null): CiteFormsFact | null {
  if (missing) return /が無い$/.test(missing) ? null : { at: null, citeForms: null, error: missing };
  const j = json as { at?: unknown; citeForms?: unknown } | null;
  if (!j || typeof j !== "object") return { at: null, citeForms: null, error: "記録の形が違う（中身が読めない）" };
  const c = j.citeForms as Partial<CiteFormCount> | null | undefined;
  const okShape = !!c && typeof c === "object" && Array.isArray(c.unheld) && Array.isArray(c.unreadForms) && !!c.byForm && !!c.unheldByForm && typeof c.problems === "number";
  return { at: typeof j.at === "string" ? j.at : null, citeForms: okShape ? (c as CiteFormCount) : null, error: null };
}
/** 流れの点検の判定（純関数）。読んでいない＝？・記録が無い・読めない・古い＝赤（持ち主の止まり owner_stalled）・前の版の記録（citeForms なし）＝？（次の晩待ち）・
 *  当たらない形がある＝赤（持ち方か問題の頭8字をまだ作っていない not_built）。止まりの型は判定が付ける（id の表 STALL_TYPE_BY_ID には入れない＝赤の訳で型が2つに分かれる） */
export function citeFormsVerdict(f: CiteFormsFact | null | undefined, nowMs: number): { state: "ok" | "bad" | "unknown"; why: string; stall?: "owner_stalled" | "not_built" } {
  if (f === undefined) return { state: "unknown", why: "退役の見張りの記録を読んでいない（check-improve-flow の goldCiteForms）" };
  if (f === null) return { state: "bad", why: "退役の見張りの記録（exam-cache/problem-decisions-retired.json）が無い＝晩の「試験の正解の見直し待ち」の手が動いていない", stall: "owner_stalled" };
  if (f.error) return { state: "bad", why: `退役の見張りの記録が読めない（${f.error}）`, stall: "owner_stalled" };
  const atMs = f.at ? Date.parse(f.at) : NaN;
  if (!Number.isFinite(atMs)) return { state: "bad", why: "退役の見張りの記録に書いた時刻が無い", stall: "owner_stalled" };
  const ageH = Math.round(((nowMs - atMs) / 3_600_000) * 10) / 10;
  if (ageH > CITE_FORMS_STALE_H) return { state: "bad", why: `退役の見張りの記録が ${ageH}時間前（${CITE_FORMS_STALE_H}時間を超えた＝晩の手が止まっている）`, stall: "owner_stalled" };
  if (!f.citeForms) return { state: "unknown", why: "前の版の記録（決めを引く形の数え citeForms が無い）＝この版の晩の手が流れるのを待つ" };
  const line = citeFormsLine(f.citeForms).replace(/^- /, "");
  return f.citeForms.unreadForms.length ? { state: "bad", why: `${line}（${ageH}時間前の晩）`, stall: "not_built" } : { state: "ok", why: `${line}（${ageH}時間前の晩）` };
}
/** 見直した組の印（問題の欄 retiredReviewed: [{ kb, at, note }]）→ 問題 id → 決めの頭8字（純関数）。頭8字でない・理由（note）の無い印は使わない */
export function reviewedPairsOf(problems: ReadonlyArray<{ id: string; retiredReviewed?: unknown }>): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const p of problems) for (const r of Array.isArray(p.retiredReviewed) ? p.retiredReviewed : []) {
    const kb = String((r as { kb?: unknown } | null)?.kb ?? "").trim().toLowerCase().slice(0, 8);
    if (!/^[0-9a-f]{8}$/.test(kb) || !String((r as { note?: unknown } | null)?.note ?? "").trim()) continue;
    const set = out.get(p.id) ?? new Set<string>(); set.add(kb); out.set(p.id, set);
  }
  return out;
}
/** 見直した組のうち退役した決めの組の数（朝の1行の「見直し済み」） */
export function reviewedRetiredCount(reviewed: ReadonlyMap<string, ReadonlySet<string>>, retired: ReadonlyMap<string, string | null>, current: ReadonlySet<string>): number {
  let n = 0; for (const s of reviewed.values()) for (const kb of s) if (retired.has(kb) && !current.has(kb)) n++; return n;
}
/** 退役した決めごとに、持っている問題をまとめる（純関数）。links＝問題 id → つなぎ（kind と決めの頭8字） */
export function retiredReviews(
  rows: ReadonlyArray<Pick<PlanRow, "id" | "retired">>,
  field: Pick<FieldAlign, "retired">,
  links: ReadonlyMap<string, ReadonlyArray<{ kb: string; kind: string }>> | null,
  retired: ReadonlyMap<string, string | null>,
  current: ReadonlySet<string>,
  extra: { cited?: ReadonlyArray<{ kb: string; problem: string }>; dated?: ReadonlyArray<{ kb: string; problem: string }>; reviewed?: ReadonlyMap<string, ReadonlySet<string>> } = {},
): RetiredReview[] {
  const by = new Map<string, Map<string, Set<RetiredVia>>>();
  const add = (kb: string, problem: string, via: RetiredVia) => { const m = by.get(kb) ?? new Map<string, Set<RetiredVia>>(); const s = m.get(problem) ?? new Set<RetiredVia>(); s.add(via); m.set(problem, s); by.set(kb, m); };
  for (const r of rows) for (const x of r.retired) add(x.kb, r.id, "文の id");
  for (const x of field.retired) add(x.kb, x.problem, "欄");
  for (const [pid, ls] of links ?? []) for (const l of ls) { const kb = String(l.kb).slice(0, 8).toLowerCase(); if (l.kind === "fixed" && retired.has(kb) && !current.has(kb)) add(kb, pid, "結んだつなぎ"); }
  for (const x of extra.cited ?? []) if (retired.has(x.kb) && !current.has(x.kb)) add(x.kb, x.problem, "決めが名指し");
  for (const x of extra.dated ?? []) if (retired.has(x.kb) && !current.has(x.kb)) add(x.kb, x.problem, "日付と言葉");
  const order: RetiredVia[] = ["文の id", "欄", "結んだつなぎ", "決めが名指し", "日付と言葉"];
  return [...by.entries()]
    .map(([kb, m]) => ({ kb, by: retired.get(kb) ?? null, problems: [...m.entries()].filter(([id]) => !extra.reviewed?.get(id)?.has(kb)).map(([id, s]) => ({ id, via: order.filter((v) => s.has(v)) })).sort((a, b) => a.id.localeCompare(b.id)) }))
    .filter((r) => r.problems.length)
    .sort((a, b) => b.problems.length - a.problems.length || a.kb.localeCompare(b.kb));
}
/** 近さのつなぎ（kind=auto）のうち退役した決めにつながる本数（作り直しで消える分・正解の見直しではない） */
export function retiredAutoLinks(links: ReadonlyMap<string, ReadonlyArray<{ kb: string; kind: string }>> | null, retired: ReadonlyMap<string, string | null>, current: ReadonlySet<string>): number {
  let n = 0;
  for (const ls of links?.values() ?? []) for (const l of ls) { const kb = String(l.kb).slice(0, 8).toLowerCase(); if (l.kind === "auto" && retired.has(kb) && !current.has(kb)) n++; }
  return n;
}
/** 朝の1行（morning-cache-lines が problem-decisions-retired.json の morning を出す） */
export function retiredMorningLine(reviews: ReadonlyArray<RetiredReview>, o: { problems: number; retiredRead: number; autoLinks: number; reviewed?: number; datedHeld?: number }): string {
  const holding = new Set(reviews.flatMap((r) => r.problems.map((p) => p.id))).size;
  const head = `- 試験の正解の見直し待ち（退役した決めを持つ問題・#1623・試験の考え方 ③）: ${holding}問`;
  const scope = `問題 ${o.problems} を見た・退役の行 ${o.retiredRead} を読んだ${o.reviewed ? `・見直し済み ${o.reviewed}組` : ""}`;
  // #2060: 5つ目の持ち方（日付と言葉）が見直し待ちに入る前（--dated-quotes の無い晩）は候補の数だけ出す＝見せかけの 0 にしない
  const held = o.datedHeld ? `・日付と言葉の候補 ${o.datedHeld}組（見直し待ちにはまだ入れない・#2060）` : "";
  if (!reviews.length) return `${head}（${scope}）${o.autoLinks ? `・近さのつなぎの退役 ${o.autoLinks}本（晩の作り直しで消える）` : ""}${held}`;
  const list = reviews.slice(0, 6).map((r) => `${r.kb}→${r.by ?? "上書き先なし"} ${r.problems.length}問`).join("・");
  return `${head}（決め ${reviews.length}本: ${list}${reviews.length > 6 ? ` ほか${reviews.length - 6}本` : ""}・${scope}）${o.autoLinks ? `・近さのつなぎの退役 ${o.autoLinks}本（晩の作り直しで消える）` : ""}${held}→ 台帳の「${RETIRED_LEDGER_PREFIX}…」の行で正解を新しい決めで読み直す`;
}

export const RETIRED_LEDGER_PREFIX = "試験の正解の見直し待ち: 退役した決め ";
const LEDGER_CLOSED = new Set(["on", "done", "dropped"]);
export const retiredLedgerTitle = (r: Pick<RetiredReview, "kb" | "by">) => `${RETIRED_LEDGER_PREFIX}${r.kb}（→ ${r.by ?? "上書き先なし"}）`;
export const retiredNextStep = (r: RetiredReview) =>
  `問題 ${r.problems.length}: ${r.problems.slice(0, 30).map((p) => `${p.id}（${p.via.join("・")}）`).join("、")}${r.problems.length > 30 ? " ほか" : ""}。正解（accept・mustNot・正解の訳）を新しい決め ${r.by ?? "（上書き先なし＝決めが消えた）"} で読み直し、問題の文の id・試す決めの欄・結んだつなぎを新しい行に付け替える。見直した組は問題の欄 retiredReviewed に { kb, at, note } を書く（決めが名指しした組は印で閉じる）。正解が変わる問題は brain-exam の前後で悪くなった問題を確かめる`;
export type RetiredLedgerPlan = {
  create: Array<{ kb: string; title: string; next: string; kbIds: string[] }>;
  update: Array<{ id: number; kb: string; next: string }>;
  close: Array<{ id: number; kb: string }>;
};
/** 台帳の計画（純関数）: 開いた行が無い決め→作る／開いた行がある→次の一手を今の問題に／開いた行の決めがもう無い（見直し済み）→閉じる。
 *  題の頭（「…退役した決め <頭8字>」）で同じ決めの行を探す（上書き先の頭8字が変わっても同じ行） */
export function planRetiredLedger(reviews: ReadonlyArray<RetiredReview>, open: ReadonlyArray<{ id: number; title: string; stage: string; next_step?: string | null }>): RetiredLedgerPlan {
  const plan: RetiredLedgerPlan = { create: [], update: [], close: [] };
  const kbOfTitle = (t: string) => (t.startsWith(RETIRED_LEDGER_PREFIX) ? t.slice(RETIRED_LEDGER_PREFIX.length, RETIRED_LEDGER_PREFIX.length + 8) : null);
  const openByKb = new Map<string, Array<{ id: number; next_step?: string | null }>>();
  for (const r of open) { if (LEDGER_CLOSED.has(r.stage)) continue; const kb = kbOfTitle(r.title); if (kb) openByKb.set(kb, [...(openByKb.get(kb) ?? []), r]); }
  const live = new Set(reviews.map((r) => r.kb));
  for (const r of reviews) {
    const rows = openByKb.get(r.kb) ?? [];
    const next = retiredNextStep(r);
    if (!rows.length) plan.create.push({ kb: r.kb, title: retiredLedgerTitle(r), next, kbIds: [r.kb, ...(r.by ? [r.by] : []), "e6d3fb79", "2e17981f"] });
    else for (const row of rows) if ((row.next_step ?? "") !== next) plan.update.push({ id: row.id, kb: r.kb, next });
  }
  for (const [kb, rows] of openByKb) if (!live.has(kb)) for (const row of rows) plan.close.push({ id: row.id, kb });
  return plan;
}
