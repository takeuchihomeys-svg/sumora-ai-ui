// scripts/lib/full-record-solve-both.ts — 全部の記録の解き直しで、返信＋AIX の組の当たりを数える（台帳 #2247 ②④・純関数・LLM 0・DB 0・本文は持たない＝札と数だけ）
//
// 2027-01-02 作業員W2（台帳 #2247・KB 6947f240・統括役 01/01 22時台の分担「②④ を 01/02 朝の --collect までに」）:
//   竹内さんの決め（統括役の知らせ 01/01 23時前）: (a) 昔の AIX は今の AIX に当てはめてから比べる（一手は now-button の ア・イ・ウ を使う・組の形の中の AIX も同じ当てはめ・
//   当てはめられない エ・迷う は外れにせず数える）(b) 報告に使う印の名前は、コードの定義を読んでから書く（01/01 晩の no_plan の読み違いの再発を防ぐ）。
//   理解の書面（CLAUDE.md 8）:
//   ① 形: 繰り返し（解き直した番ごと）と分かれ道（数えない訳が1つ／数える）。数える番の中は順に行う手が4つ＝map-tree-both-hit と同じ
//      判断 → この番に AIX を置いたか（2段の約束で果たす番は judge は合い・AIX は後＝two_stage）→ AIX の種類 → 返信の一言の役目。前の手で外れた番は後の手を数えない。
//   ② 前提: 竹内さんの組＝表 conductor_turn_vectors の本線の行（writer=takeuchi・鍵 turn の無い行）の actual.shape（付き物は外してある＝two-message-plan.shapeOfSends）と
//      act_kind（W1 の一手 reply／aix／both）。結ぶ鍵は 会話の頭8字｜表の turn_at（送信の直前から続いたお客様の通の一番古い物＝束の最初の通）。
//      解き直しの番の表の at（竹内さんの切れの最初の送信）の前の通を遡って束の最初の通を出す（solveBurstFirstOf・写しの台本が messages の送り手と時刻だけ読む）。
//      番の表の custAt（full-record-solve-build の custAtRead＝一番新しいお客様の通）で結ぶと、お客様の連投の番が結べない（01/01 夜の both1 で 55番中 24）。
//      母数は map-tree-both-hit と同じく 表の act_kind=both の番（W1 の move=both）。解き直しの turns.jsonl の both（moves の返信と AIX の押し）とは別の線＝違う番は not_both で数える。
//      ブレインの組＝答案の row.trace.two_message_plan_digest（統括役の ①・brain-exam の TRACE_KEYS）を --collect が行の brain.tm に写した物。
//      例外（数えない訳・番ごとに1つ・下の SOLVE_BOTH_SKIPS の順に見る）: 表に結べない・母数の外・型なし・型に A なし・今のボタンに当てはめられない・
//      正解に組の欄が無い古い行・同じ番（同じ表の行に2つの解き直しが結ぶ＝追客の切れ・先の番だけ数える）・解けなかった・止めた・答案に組の記録が無い・組なし・組の字が読めない・組の字と道が合わない。
//      map-tree-both-hit の no_plan（判断に tm が無い）は、ここでは3つ（no_tm_record・no_tm・tm_bad）に分けた＝記録が無いのか、ブレインが組を作らなかったのかを取り違えない。
//   ③ 入れ物: 行（solves.jsonl）の gold に shape・move（--collect が表から写す・無い＝結んでいない古い行）、brain に tm（無い＝組の記録の無い回・null＝記録あり・組なし）。
//      数えは下の solveBothOf（判断・種類・役目は map-tree-both-hit の bothShapeOf・bothRolesOf・bothRoleKeyOf をそのまま使う＝写さない）。
//   ④ 竹内さんの言葉の言い直し: 返信＋AIX を組んだ竹内さんの今までの番を今のブレインで解き直し、本番の見張りと同じ数え方で組の当たりを並べ、外れの段ごとに直す先を分ける。
import { bothRoleKeyOf, bothRolesOf, bothShapeOf, BOTH_STAGES, type BothStage } from "./map-tree-both-hit";
import { aixCodeOf, fulfilCodeOf } from "./realmiss-table";
import { codeMatches } from "./brain-exam-score";
import { APPLY_DOCS_PREV } from "../../app/lib/conductor-turn-vectors";
import { agreeOfRow, brainRoutesOf, flagYardOf, latestSolvedOf, rowProviderOf, solveBlockedItemsOf, type SolveRow } from "./full-record-solve";
import type { Yard } from "./full-record-turns";

/** 数え方の版（数えない訳か段の分け方を変えたら上げる） */
export const SOLVE_BOTH_RULE = "solve-both@1";

// ─── 竹内さんの組（表の行 → 解き直しの番）────────────────────────────────────────────
/** W1 の一手（表の act_kind・map-tree-hit の moveOfKind と同じ3つ） */
export type SolveMove = "reply" | "aix" | "both";
const moveOf = (v: unknown): SolveMove | null => (v === "reply" || v === "aix" || v === "both" ? v : null);
/** 表の行の鍵（会話の頭8字｜turn_at の ms）＝map-tree-both-hit の bothRowKeyOf と同じ字 */
export const solveBothRowKeyOf = (conv: string, atIso: string): string | null => {
  const ms = Date.parse(atIso);
  return conv && Number.isFinite(ms) ? `${conv.slice(0, 8)}|${ms}` : null;
};
/** --collect が表（conductor_turn_vectors）から読む列（writer=takeuchi・会話の id で絞る＝表の全部は読まない） */
export const SOLVE_GOLD_TABLE_COLS = "source_key, conversation_id, turn_at, act_kind, writer, shape:actual->>shape, turn:actual->>turn";
/** 表から読む行（SOLVE_GOLD_TABLE_COLS の形） */
export type SolveTableRow = { conversation_id?: string | null; turn_at?: string | null; act_kind?: string | null; writer?: string | null; shape?: string | null; turn?: unknown };
/**
 * 竹内さんの組。key＝結んだ表の行の鍵（会話の頭8字｜turn_at の ms・同じ表の行に結ぶ2つの解き直しを見分ける）。結べない番は shape・move・key とも null。
 * why＝結べない訳のうち表の決まりで行が作られない物: no_burst＝送信の直前がお客様の通でない（追客・他の人の後の切れ＝表の作り手が「お客様の発言への一手でない」で作らない番）
 */
export type SolveGoldWhy = "no_burst";
export type SolveGoldShape = { shape: string | null; move: SolveMove | null; key?: string | null; why?: SolveGoldWhy | null };
/**
 * 表の行 → 表の鍵ごとの竹内さんの組（純関数）。竹内さん本人の行（writer=takeuchi）・本線（鍵 turn が無い＝turn-row-kind の本線と同じ線）だけ。
 * 同じ鍵が2つある時は先の行（map-tree-both-hit の bothShapesOf と同じ）
 */
export function solveGoldShapesOf(rows: ReadonlyArray<SolveTableRow>): Map<string, SolveGoldShape> {
  const m = new Map<string, SolveGoldShape>();
  for (const r of rows) {
    if (r.writer && r.writer !== "takeuchi") continue;
    if (r.turn !== null && r.turn !== undefined) continue;
    const k = solveBothRowKeyOf(String(r.conversation_id ?? ""), String(r.turn_at ?? ""));
    if (!k || m.has(k)) continue;
    m.set(k, { shape: typeof r.shape === "string" && r.shape.trim() ? r.shape.trim() : null, move: moveOf(r.act_kind) });
  }
  return m;
}
/**
 * お客様の束の最初の通（純関数）＝表の turn_at の決まり（conductor-turn-vectors-server: 送信の直前 APPLY_DOCS_PREV 通のうち、送信の直前から続いたお客様の通の一番古い物）。
 *   prev＝番の送信の時刻（番の表の at＝竹内さんの切れの最初の送信）より前の通（新しい順・SOLVE_BURST_PREV 通まで）。先頭がお客様でない（追客・他の人の後の切れ）・空は null＝表の本線の行が無い番。
 *   01/01 夜に本番の表で確かめた: 番の表の custAt（一番新しいお客様の通）で結ぶと 55番中 31 しか結べず、12番は ±30分に竹内さんの行があった（連投の番）
 */
/** 束を遡る通の数（表の作り手と同じ APPLY_DOCS_PREV） */
export const SOLVE_BURST_PREV = APPLY_DOCS_PREV;
export function solveBurstFirstOf(prev: ReadonlyArray<{ sender: string | null; created_at: string }>): string | null {
  if (!prev.length || prev[0].sender !== "customer") return null;
  let first: string | null = null;
  for (const m of prev.slice(0, SOLVE_BURST_PREV)) { if (m.sender !== "customer") break; first = m.created_at; }
  return first;
}
/** 解き直しの番（会話の頭8字）とお客様の束の最初の通 → 竹内さんの組（結んだ表の鍵つき）。結べない番は { shape: null, move: null, key: null } */
export function solveItemShapeOf(item: { conv: string }, burstFirstIso: string | null, shapes: ReadonlyMap<string, SolveGoldShape>): SolveGoldShape {
  if (!burstFirstIso) return { shape: null, move: null, key: null, why: "no_burst" };
  const k = solveBothRowKeyOf(item.conv, burstFirstIso);
  const g = k ? shapes.get(k) : undefined;
  return g && k ? { shape: g.shape, move: g.move, key: k } : { shape: null, move: null, key: null };
}
/** 写しから番の組を引く（番の鍵 solve key で・写しに無い番は結べない扱い） */
export function solveGoldShapeOf(item: { key: string }, byItem: ReadonlyMap<string, SolveGoldShape>): SolveGoldShape {
  return byItem.get(item.key) ?? { shape: null, move: null, key: null };
}

/** --collect・写しの台本の1行: 番の表の番のうち表に結べた数と、結べた番の一手（表の act_kind）ごとの数（数だけ・会話 id は出さない）。同じ表の行に結んだ番（追客の切れ）も数える */
export function solveGoldShapeLineOf(items: ReadonlyArray<{ key: string }>, byItem: ReadonlyMap<string, SolveGoldShape>): string {
  const c = { both: 0, aix: 0, reply: 0, noMove: 0, noShape: 0, none: 0, noBurst: 0 };
  const keys = new Map<string, number>();
  for (const it of items) {
    const g = solveGoldShapeOf(it, byItem);
    if (!g.move && !g.shape) { c.none++; if (g.why === "no_burst") c.noBurst++; continue; }
    if (g.key) keys.set(g.key, (keys.get(g.key) ?? 0) + 1);
    if (g.move === "both") c.both++; else if (g.move === "aix") c.aix++; else if (g.move === "reply") c.reply++; else c.noMove++;
    if (!g.shape) c.noShape++;
  }
  const linked = items.length - c.none;
  const dup = [...keys.values()].filter((v) => v > 1).reduce((x, v) => x + v - 1, 0);
  return `  竹内さんの組（#2247・表 conductor_turn_vectors の竹内さん本人の本線の行を お客様の束の最初の通 で結ぶ）: 結べた ${linked}/${items.length}（表の一手 返信＋AIX ${c.both}・AIX ${c.aix}・返信 ${c.reply}${c.noMove ? `・一手の欄なし ${c.noMove}` : ""}${c.noShape ? `・型なし ${c.noShape}` : ""}${dup ? `・同じ表の行に先の番がある ${dup}` : ""}）・結べない ${c.none}${c.noBurst ? `（うち送信の直前がお客様の通でない＝表に本線の行が作られない番 ${c.noBurst}）` : ""}`;
}

/** 表の写しの置き場（番の表 run-<晩>[-<part>].json の隣の shapes-<晩>[-<part>].json）。run- で始まらない名は後ろに .shapes.json を付ける */
export function solveShapesFileOf(runFile: string): string {
  const m = /^(.*[\\/])?run-([^\\/]+\.json)$/.exec(runFile);
  return m ? `${m[1] ?? ""}shapes-${m[2]}` : `${runFile}.shapes.json`;
}
export const SOLVE_SHAPES_VERSION = "solve-shapes@2";
/** 表の写しの中身（番の表の印・番の鍵（頭8字｜時刻）ごとの組と結んだ表の鍵・full の会話 id と本文は持たない） */
export type SolveShapesFile = { v: string; label: string; at: string; convs: number; tableRows: number; rows: Array<{ id: string; k: string | null; shape: string | null; move: SolveMove | null; w?: SolveGoldWhy }> };
export function solveShapesFileBodyOf(label: string, atIso: string, convs: number, tableRows: number, byItem: ReadonlyMap<string, SolveGoldShape>): SolveShapesFile {
  return { v: SOLVE_SHAPES_VERSION, label, at: atIso, convs, tableRows, rows: [...byItem].map(([id, g]) => ({ id, k: g.key ?? null, shape: g.shape, move: g.move, ...(g.why ? { w: g.why } : {}) })) };
}
/** 表の写しを読む（版・番の表の印が違う・形が崩れた写しは使わない＝別の回の写しを混ぜない） */
export function parseSolveShapesFile(raw: unknown, label: string): { shapes: Map<string, SolveGoldShape> | null; why: string | null } {
  const f = raw as SolveShapesFile | null;
  if (!f || typeof f !== "object" || f.v !== SOLVE_SHAPES_VERSION || !Array.isArray(f.rows)) return { shapes: null, why: "写しの版か形が違う" };
  if (f.label !== label) return { shapes: null, why: `写しの番の表の印が違う（${String(f.label)}）` };
  const m = new Map<string, SolveGoldShape>();
  for (const r of f.rows) {
    if (!r || typeof r.id !== "string" || !/^[^|]{1,8}\|\S+$/.test(r.id) || !(r.k === null || (typeof r.k === "string" && /^[^|]{1,8}\|\d+$/.test(r.k))) || !(r.shape === null || typeof r.shape === "string") || !(r.w === undefined || r.w === "no_burst")) return { shapes: null, why: "写しの行が崩れている" };
    m.set(r.id, { shape: r.shape, move: moveOf(r.move), key: r.k, ...(r.w ? { why: r.w } : {}) });
  }
  return { shapes: m, why: null };
}

// ─── ブレインの組（答案の trace → 行の brain.tm）──────────────────────────────────────
/** 答案の row.trace から組の字（two_message_plan_digest）。字でない・空は null */
export function solveTmOfTrace(trace: unknown): string | null {
  if (!trace || typeof trace !== "object") return null;
  const v = (trace as Record<string, unknown>).two_message_plan_digest;
  return typeof v === "string" && v.trim() ? v.trim().slice(0, 60) : null;
}
/** この回の答案が組を記録しているか（1行でも trace に組の字がある回＝組の字の無い行は「記録あり・組なし」・1行も無い回＝古い brain-exam か combine が off の回＝記録なし） */
export function solveTmTrackedOf(results: ReadonlyArray<{ trace?: unknown }>): boolean {
  return results.some((r) => solveTmOfTrace(r.trace) !== null);
}

// ─── 数え ──────────────────────────────────────────────────────────────────────────
/** 数えない訳（番ごとに1つ・この順に見る） */
export type SolveBothSkip =
  | "no_lookup" | "same_turn" | "no_cust_turn" | "no_row" | "not_both" | "no_shape" | "shape_no_aix" | "now_unmapped" | "now_shape_unmapped"
  | "no_answer" | "blocked" | "no_tm_record" | "no_tm" | "tm_bad" | "plan_route_mismatch";
export const SOLVE_BOTH_SKIPS: readonly SolveBothSkip[] = [
  "no_lookup", "same_turn", "no_cust_turn", "no_row", "not_both", "no_shape", "shape_no_aix", "now_unmapped", "now_shape_unmapped",
  "no_answer", "blocked", "no_tm_record", "no_tm", "tm_bad", "plan_route_mismatch",
];
/** 報告に出す名（コードの定義そのまま・(b)） */
export const SOLVE_BOTH_SKIP_JA: Readonly<Record<SolveBothSkip, string>> = {
  no_lookup: "正解に組の欄が無い（表と結ぶ前の古い行）",
  same_turn: "同じ表の行に先の解き直しがある（追客の切れ＝同じお客様の通で切った問題）",
  no_cust_turn: "送信の直前がお客様の通でない（追客・他の人の後の切れ＝表に本線の行が作られない番）",
  no_row: "表に結べない（竹内さん本人の本線の行が無い）",
  not_both: "表の一手が返信＋AIX でない（母数の外）",
  no_shape: "表の行に型が無い",
  shape_no_aix: "型に A が無い",
  now_unmapped: "今のボタンに当てはめられない（エ・迷う）",
  now_shape_unmapped: "手打ちの AIX の組の中の場所が分からない（イ・ウ）",
  no_answer: "解けなかった（答案なし）",
  blocked: "歯止めで止めた（ブレインの段）",
  no_tm_record: "答案に組の記録が無い（古い答案・combine が off の回）",
  no_tm: "記録はあるがブレインが組を作らなかった",
  tm_bad: "組の字が読めない",
  plan_route_mismatch: "組の字と道が合わない",
};
export const SOLVE_BOTH_STAGE_JA: Readonly<Record<BothStage, string>> = { judge: "判断", two_stage: "AIX は後（2段）", kind: "種類", role: "役目" };

/** 数える行（solves.jsonl の行のうち使う欄だけ） */
export type SolveBothRow = {
  key: string; conv: string;
  gold: { route: "aix" | "reply"; kind: string | null; shape?: string | null; move?: SolveMove | null; shapeKey?: string | null; shapeWhy?: SolveGoldWhy | null };
  brain: { codes: string[]; twoChoice?: boolean; tm?: string | null } | null;
  blocked?: string[] | null;
};
/** 今のボタンの印（now-button.jsonl・番の鍵ごと） */
export type SolveNowLabel = "ア" | "イ" | "ウ" | "エ" | "迷う";
export type SolveBothTurn = {
  key: string; tk: string; br: string | null; judge: boolean; kind: boolean | null; role: boolean | null; hit: boolean; stage: BothStage | null;
  label: SolveNowLabel | null; twoChoice: boolean;
};
export type SolveBoth = {
  rule: string; rows: number; measured: number; hit: number;
  stage: Record<BothStage, number>; skipped: Partial<Record<SolveBothSkip, number>>;
  /** 竹内さんの役目の組 → [番, 当たり] */
  tk: Record<string, [number, number]>;
  /** 役目の外れの組（竹内さん→ブレイン）→ 番 */
  pairs: Record<string, number>;
  /** 種類の外れの組（竹内さんの AIX → ブレインの札の頭）→ 番 */
  kindMiss: Record<string, number>;
  /** 数えた番の今のボタンの印（印なし＝記録の外） */
  labels: Record<string, number>;
  twoChoice: number;
  turns: SolveBothTurn[];
};

const isAixCode = (c: string) => c.startsWith("AIX");
/** 止めた名札のうちブレインの段そのもの（full-record-solve の solveBlockedItemsOf で全部の物差しを外す名札＝brain_*・conductor_*） */
const blockedBrain = (tags: ReadonlyArray<string> | null | undefined) => (tags ?? []).some((t) => /^(brain|conductor)(_|$)/.test(String(t).trim()));

/**
 * 返信＋AIX の組の当たり（純関数）。rows＝番ごとの一番新しい解けた行（latestSolvedOf の値・並びは問わない）・labels＝番の鍵 → 今のボタンの印。
 * 段は map-tree-both-hit と同じ順（判断 → AIX は後 → 種類 → 役目）。判断＝ブレインの道に AIX があるか、竹内さんの AIX を果たす2段の約束（fulfilCodeOf＝見張りの two_stage_fulfilled と同じ組）
 */
export function solveBothOf(rows: ReadonlyArray<SolveBothRow>, labels: ReadonlyMap<string, string> = new Map()): SolveBoth {
  const out: SolveBoth = { rule: SOLVE_BOTH_RULE, rows: rows.length, measured: 0, hit: 0, stage: { judge: 0, two_stage: 0, kind: 0, role: 0 }, skipped: {}, tk: {}, pairs: {}, kindMiss: {}, labels: {}, twoChoice: 0, turns: [] };
  const skip = (k: SolveBothSkip) => { out.skipped[k] = (out.skipped[k] ?? 0) + 1; };
  const inc = (m: Record<string, number>, k: string) => { m[k] = (m[k] ?? 0) + 1; };
  // 同じ表の行（gold.shapeKey）に2つの解き直しが結ぶ時は、番の鍵の時刻が先の物だけ（追客の切れは最初の切れと同じお客様の通で切った問題＝同じ時点の問題）
  const sorted = [...rows].sort((a, b) => a.key.localeCompare(b.key));
  const seenRow = new Set<string>();
  for (const r of sorted) {
    const g = r.gold;
    if (g.move === undefined && g.shape === undefined) { skip("no_lookup"); continue; }
    const rowKey = g.shapeKey ?? null;
    if (rowKey) { if (seenRow.has(rowKey)) { skip("same_turn"); continue; } seenRow.add(rowKey); }
    if (!g.move && !g.shape) { skip(g.shapeWhy === "no_burst" ? "no_cust_turn" : "no_row"); continue; }
    if (g.move !== "both") { skip("not_both"); continue; }
    const tkShape = bothShapeOf(g.shape);
    if (!tkShape) { skip("no_shape"); continue; }
    const tk = bothRoleKeyOf(bothRolesOf(tkShape));
    if (!tk) { skip("shape_no_aix"); continue; }
    const lb = labels.get(r.key) ?? null;
    if (lb === "エ" || lb === "迷う") { skip("now_unmapped"); continue; }
    if (lb === "イ" || lb === "ウ") { skip("now_shape_unmapped"); continue; }
    const b = r.brain;
    if (!b) { skip("no_answer"); continue; }
    if (blockedBrain(r.blocked)) { skip("blocked"); continue; }
    if (b.tm === undefined) { skip("no_tm_record"); continue; }
    if (b.tm === null) { skip("no_tm"); continue; }
    const brShape = bothShapeOf(b.tm);
    if (!brShape) { skip("tm_bad"); continue; }
    const aixNow = b.codes.some(isAixCode);
    if (aixNow !== brShape.includes("A")) { skip("plan_route_mismatch"); continue; }
    const goldCode = g.route === "aix" && g.kind ? aixCodeOf(g.kind) : null;
    const fulfil = goldCode ? fulfilCodeOf(goldCode) : null;
    const judge = aixNow || (!!fulfil && b.codes.includes(fulfil));
    const kind: boolean | null = aixNow && g.route === "aix" && g.kind ? codeMatches(`AIX:${g.kind}`, b.codes) : null;
    const kindOk = kind !== false;
    const br = aixNow ? bothRoleKeyOf(bothRolesOf(brShape)) : null;
    const role = judge && aixNow && kindOk ? br === tk : null;
    const stage: BothStage | null = !judge ? "judge" : !aixNow ? "two_stage" : !kindOk ? "kind" : role === false ? "role" : null;
    const hit = stage === null;
    out.measured++; if (hit) out.hit++;
    if (stage) out.stage[stage]++;
    const c = out.tk[tk] ?? (out.tk[tk] = [0, 0]); c[0]++; if (hit) c[1]++;
    if (role === false) inc(out.pairs, `${tk}→${br ?? "?"}`);
    if (kind === false) inc(out.kindMiss, `${g.kind}→${b.codes.find(isAixCode) ?? "?"}`);
    inc(out.labels, lb ?? "印なし");
    if (b.twoChoice) out.twoChoice++;
    out.turns.push({ key: r.key, tk, br, judge, kind, role, hit, stage, label: (lb as SolveNowLabel | null), twoChoice: !!b.twoChoice });
  }
  return out;
}

const pct = (a: number, n: number): string => (n ? `${Math.round((1000 * a) / n) / 10}%` : "—");
const top = (m: Record<string, number>, k = 3) => Object.entries(m).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, k).map(([x, v]) => `${x} ${v}`).join("・");
/** --summarize の1行（数だけ・会話 id と本文は出さない）。数えた番が0でも数えない訳を出す＝静かに0にしない */
export function solveBothLineOf(s: SolveBoth): string {
  const sk = SOLVE_BOTH_SKIPS.filter((k) => s.skipped[k]).map((k) => `${SOLVE_BOTH_SKIP_JA[k]} ${s.skipped[k]}`).join("・") || "なし";
  const st = BOTH_STAGES.map((k) => `${SOLVE_BOTH_STAGE_JA[k]} ${s.stage[k]}`).join("・");
  const tk = Object.entries(s.tk).sort((a, b) => b[1][0] - a[1][0]).slice(0, 4).map(([k, [n, h]]) => `${k} ${pct(h, n)}（${n}）`).join("・") || "—";
  return `  返信＋AIX の組（#2247・${s.rule}・map-tree-both-hit と同じ数え: 判断→AIX は後→種類→返信の一言の役目）: 当たり ${pct(s.hit, s.measured)}（${s.hit}/${s.measured}）`
    + `・外れの段 ${st}｜竹内さんの役目ごと ${tk}${Object.keys(s.pairs).length ? `｜役目の外れ ${top(s.pairs)}` : ""}${Object.keys(s.kindMiss).length ? `｜種類の外れ ${top(s.kindMiss)}` : ""}`
    + `｜今のボタンの印 ${top(s.labels, 5) || "—"}・2択 ${s.twoChoice}｜数えない ${sk}（行 ${s.rows}）`;
}

// ─── 同じ問題の DeepSeek と OpenAI の並び（#2247・統括役 01/01 23時台「collect・summarize は OpenAI と DeepSeek の同じ問題の並びも数えられる形に
//     （種類ごとに OpenAI と DeepSeek の答えの一致・組の当たり）」・竹内さんの頼み KB 2f246422「DeepSeek も使って連動して費用を抑え質も高める」）────
/** 竹内さんの一手の種類（AIX の番は正解の AIX の種類・返信の番は「返信」）＝並びを分ける札 */
export const solvePairKindOf = (g: { route: "aix" | "reply"; kind: string | null }): string => (g.route === "aix" ? g.kind ?? "AIX（種類なし）" : "返信");
export type SolveBothPairKind = {
  kind: string; n: number;
  /** 竹内さんとの 返信か AIX か の一致（送り先ごと） */
  dsRoute: Yard; oaRoute: Yard;
  /** 2つの答えが同じ（道の集まりと AIX の種類の札が同じ・止めた名札で道を数えない番は入れない） */
  same: Yard;
  /** 返信＋AIX の組の当たり [数えた番, 当たり]（solveBothOf と同じ数え・送り先ごと） */
  dsHit: [number, number]; oaHit: [number, number];
};
export type SolveBothPair = {
  rule: string; n: number; same: Yard;
  /** 2つの答えの組（brain.tm）が同じ（両方が組を記録した番だけ・組なし同士も同じ） */
  sameTm: Yard;
  ds: SolveBoth; oa: SolveBoth; byKind: SolveBothPairKind[];
};
const hasShape = (g: SolveRow["gold"]) => g.move !== undefined || g.shape !== undefined;
/** 竹内さんの組は問題の物＝どちらかの置き場で結んでいれば、もう片方にも使う（DeepSeek の写しの回は表の写しを作らなくても並べられる） */
const withShapeOf = (r: SolveRow, other: SolveRow | undefined): SolveRow =>
  hasShape(r.gold) || !other || !hasShape(other.gold) ? r : { ...r, gold: { ...r.gold, shape: other.gold.shape, move: other.gold.move, shapeKey: other.gold.shapeKey, ...(other.gold.shapeWhy ? { shapeWhy: other.gold.shapeWhy } : {}) } };
const routeSetOf = (r: SolveRow) => [...brainRoutesOf(r.brain!.codes)].sort().join("+");
const aixKindsOf = (r: SolveRow) => r.brain!.codes.filter((c) => c.startsWith("AIX:")).sort().join("+");
/**
 * 同じ番を DeepSeek と OpenAI の両方が解いた番だけで並べる（純関数・番ごとに送り先ごとの一番新しい解けた行＝solvePairOf と同じ選び・行は送り先の札で分けて受ける＝混ぜない）。
 * 種類ごとに: 竹内さんとの 返信か AIX か の一致・2つの答えが同じか・返信＋AIX の組の当たり（solveBothOf を同じ番の集まりで送り先ごとに）
 */
export function solveBothPairOf(deepseekRows: ReadonlyArray<SolveRow>, openaiRows: ReadonlyArray<SolveRow>, labels: ReadonlyMap<string, string> = new Map()): SolveBothPair {
  const a = latestSolvedOf(deepseekRows.filter((r) => rowProviderOf(r) === "deepseek"));
  const b = latestSolvedOf(openaiRows.filter((r) => rowProviderOf(r) === "openai"));
  const keys = [...a.keys()].filter((k) => b.has(k)).sort();
  const A = new Map(keys.map((k) => [k, withShapeOf(a.get(k)!, b.get(k))] as const));
  const B = new Map(keys.map((k) => [k, withShapeOf(b.get(k)!, a.get(k))] as const));
  const ds = solveBothOf([...A.values()], labels), oa = solveBothOf([...B.values()], labels);
  const sameOf = (k: string): boolean | null => {
    const x = A.get(k)!, y = B.get(k)!;
    if (solveBlockedItemsOf(x.blocked).has("route") || solveBlockedItemsOf(y.blocked).has("route")) return null;
    return routeSetOf(x) === routeSetOf(y) && aixKindsOf(x) === aixKindsOf(y);
  };
  const sameTm = flagYardOf(keys.map((k) => { const x = A.get(k)!.brain!.tm, y = B.get(k)!.brain!.tm; return x === undefined || y === undefined ? null : (x ?? "") === (y ?? ""); }));
  const hitOf = (s: SolveBoth, ks: ReadonlySet<string>): [number, number] => { const t = s.turns.filter((x) => ks.has(x.key)); return [t.length, t.filter((x) => x.hit).length]; };
  const groups = new Map<string, string[]>();
  for (const k of keys) { const g = solvePairKindOf(A.get(k)!.gold); (groups.get(g) ?? groups.set(g, []).get(g)!).push(k); }
  const byKind: SolveBothPairKind[] = [...groups].map(([kind, ks]) => {
    const set = new Set(ks);
    return {
      kind, n: ks.length,
      dsRoute: flagYardOf(ks.map((k) => agreeOfRow(A.get(k)!).route)), oaRoute: flagYardOf(ks.map((k) => agreeOfRow(B.get(k)!).route)),
      same: flagYardOf(ks.map(sameOf)), dsHit: hitOf(ds, set), oaHit: hitOf(oa, set),
    };
  }).sort((x, y) => y.n - x.n || x.kind.localeCompare(y.kind));
  return { rule: SOLVE_BOTH_RULE, n: keys.length, same: flagYardOf(keys.map(sameOf)), sameTm, ds, oa, byKind };
}
const yd = (x: Yard) => (x.n ? `${x.pct}%（${x.k}/${x.n}）` : "—");
const hp = ([n, h]: [number, number]) => (n ? `${pct(h, n)}（${h}/${n}）` : "—");
/** --summarize の並びの行（両方が解いた番が無ければ null＝出さない・数だけ・会話 id と本文は出さない）。種類は番の多い順に maxKinds まで */
export function solveBothPairLinesOf(p: SolveBothPair | null | undefined, maxKinds = 8): string[] | null {
  if (!p || !p.n) return null;
  const head = `- 同じ問題の DeepSeek と OpenAI の並び（#2247・${p.rule}・同じ番 ${p.n}・記録だけ・1つの数に混ぜない）: 2つの答えが同じ ${yd(p.same)}・組が同じ ${yd(p.sameTm)}`
    + `｜返信＋AIX の組の当たり DeepSeek ${hp([p.ds.measured, p.ds.hit])}・OpenAI ${hp([p.oa.measured, p.oa.hit])}`;
  const rest = p.byKind.length > maxKinds ? p.byKind.length - maxKinds : 0;
  return [head, ...p.byKind.slice(0, maxKinds).map((k) => `  ${k.kind} ${k.n}番: 竹内さんとの 返信か AIX か DeepSeek ${yd(k.dsRoute)}・OpenAI ${yd(k.oaRoute)}｜答えが同じ ${yd(k.same)}｜組の当たり DeepSeek ${hp(k.dsHit)}・OpenAI ${hp(k.oaHit)}`), ...(rest ? [`  ほかの種類 ${rest}`] : [])];
}
