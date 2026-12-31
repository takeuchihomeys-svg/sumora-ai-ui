// app/lib/turn-flow-line.ts — 流れの線（#1941 ⑦「流れの終わりをつなぐ」・スイッチ FULL_RECORD_FLOW_LINE・既定 off・純関数）
//
// 竹内さん（台帳 #1941）: 「ちゃんと初回の問い合わせから完了までで流れで整備せなあかん／流れちゃんと入れていないと今の状況も把握する力弱くなる」
// 統括役 12/27 23時台: 「⑦ のコードは OK です。…流れの線を LLM の材料の門に使わない試験（悪い入力の4つ）を必ず入れ、スイッチは既定 off にしてください。」
//
// 今は伏せの線（scripts/full-record-turns.ts の scope＝記録の申込・申込の門 turnApplicationReason・仮抑えの印）が1つで、
//   「LLM に渡せるか」と「地図のどこか」の2つを兼ねている。伏せの線は fail-closed（書類の印の通で切る）で伏せには正しい広さだが、
//   流れの申込の時刻としては早い（12/27 夜の数え: 内覧→申込の 53会話の間の竹内さんの番 112 のうち 65 が記録の申込より前に「申込の後」として切られ、
//   切った番から記録の申込まで中 136時間）。その番は駅が空になり、道のりが内覧の後で途切れる（申込／成約の駅の番は 0）。
// ここは目的の違う2つ目の線＝流れの線: 申込・成約の時点は申込・成約の記録（deal_outcomes の applied_at／screening_at・won_at、
//   outcome_events の applied・won）だけから取る。決めるのは場所（駅）だけ:
//   ・伏せの線で外した番のうち、記録の成約の後＝won・記録の申込の後＝applying（印 after＝申込の後・返信は対象外の決めのまま）
//   ・伏せの線で外したが、記録ではまだ申込の前＝地図に当てる（印 between・文は使わない）
//   ・伏せの線の中の番（scope in）と時刻の挨拶は何も変えない
// 伏せの線は1字も変えない（scope・APPLY_DOCS_RE・loadDeepseekCutoff・isFilledApplicationForm・applicationMaterialReason）。
//   この線が LLM の材料の門・伏せの式・試験の番の選びに入っていないかは、下の自己点検 flowLineLeaksOf が見る（試験で悪い入力4つを止める）。

type Env = Readonly<Record<string, string | undefined>>;

export const FLOW_LINE_SWITCH = "FULL_RECORD_FLOW_LINE";
/** 既定 off（"on" の時だけ。前後の空白と大文字は見ない・ほかの値は off） */
export function flowLineOn(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  return (env[FLOW_LINE_SWITCH] ?? "").trim().toLowerCase() === "on";
}

/** 流れの段: 記録の申込の前／記録の申込の後／記録の成約の後 */
export type FlowLine = "pre_apply" | "applied" | "won";
/** 伏せの線で外した番の印: between＝伏せでは外す・記録ではまだ申込の前（地図に当てる・文は使わない）／after＝記録の申込の後 */
export type FlowMark = "between" | "after";
/** 印の名（書くのはここ・読む側＝scripts/lib/map-check のゴールの手前はこの名を使う＝名前の辞書 #1966 ⓪-3・⓪-4・字を2か所に書かない）。
 *   名は FLOW_LINE_ で始める＝自己点検の FLOW_LINE_SYMBOL_RE が LLM の材料の門で読むのを止める */
export const FLOW_LINE_BETWEEN: FlowMark = "between";
export const FLOW_LINE_AFTER: FlowMark = "after";
export type FlowLineDeal = { applied_at?: string | null; screening_at?: string | null; won_at?: string | null };
export type FlowLineEvent = { kind?: string | null; at?: string | null };
export type FlowLineRecords = { appliedMs: number | null; wonMs: number | null };

const msOf = (s: unknown): number | null => {
  if (typeof s !== "string" || !s.trim()) return null;
  const x = Date.parse(s);
  return Number.isFinite(x) ? x : null;
};
const minOf = (xs: ReadonlyArray<number | null>): number | null => {
  let m: number | null = null;
  for (const x of xs) if (x !== null && (m === null || x < m)) m = x;
  return m;
};

/**
 * 記録 → 一番早い申込と一番早い成約（読めない時刻は捨てる）。
 *   申込＝deal_outcomes の applied_at（読めなければ screening_at）と outcome_events の applied。成約＝won_at と outcome_events の won。
 *   回が2つ以上ある会話も一番早い記録（full-record-turns の firstApplied と同じ取り方）
 */
export function flowLineRecordsOf(deals: ReadonlyArray<FlowLineDeal> | null | undefined, events?: ReadonlyArray<FlowLineEvent> | null): FlowLineRecords {
  const ds = deals ?? [], es = events ?? [];
  const appliedMs = minOf([...ds.map((d) => msOf(d.applied_at) ?? msOf(d.screening_at)), ...es.filter((e) => e.kind === "applied").map((e) => msOf(e.at))]);
  const wonMs = minOf([...ds.map((d) => msOf(d.won_at)), ...es.filter((e) => e.kind === "won").map((e) => msOf(e.at))]);
  return { appliedMs, wonMs };
}

/**
 * 番の時刻 → 流れの段（記録だけ・時刻か記録が読めない時は null＝場所を変えない）。
 *   成約を先に見る＝成約の記録の後は成約（成約だけ記録がある会話・成約が申込より前に書かれた記録の食い違いでも）。申込の記録が無い間は申込の前
 */
export function flowLineOf(atMs: number, rec: FlowLineRecords | null | undefined): FlowLine | null {
  if (!rec || typeof atMs !== "number" || !Number.isFinite(atMs)) return null;
  const won = typeof rec.wonMs === "number" && Number.isFinite(rec.wonMs) ? rec.wonMs : null;
  const ap = typeof rec.appliedMs === "number" && Number.isFinite(rec.appliedMs) ? rec.appliedMs : null;
  if (won !== null && atMs >= won) return "won";
  if (ap !== null && atMs >= ap) return "applied";
  return "pre_apply";
}

export type FlowLinePlace = { mark: FlowMark | null; station: "applying" | "won" | null; locate: boolean };
/**
 * 伏せの線の結果（scope）と流れの段 → 場所の決め方。
 *   scope が post_apply でない番（in・時刻の挨拶）と、段が分からない番は何も変えない（呼ぶ側の今までの場所のまま）。
 *   post_apply の番: 記録の成約の後＝won・記録の申込の後＝applying（印 after）／記録ではまだ申込の前＝地図に当てる（印 between・locate）。
 *   どの場合も scope（伏せの線）はここで変えない＝文・材料・試験の選びは伏せの線のまま
 */
export function flowLinePlaceOf(scope: string | null | undefined, line: FlowLine | null): FlowLinePlace {
  if (scope !== "post_apply" || line === null) return { mark: null, station: null, locate: false };
  if (line === "won") return { mark: FLOW_LINE_AFTER, station: "won", locate: false };
  if (line === "applied") return { mark: FLOW_LINE_AFTER, station: "applying", locate: false };
  return { mark: FLOW_LINE_BETWEEN, station: null, locate: true };
}

// ─── 自己点検: 流れの線が LLM の材料の門に入っていないか（悪い入力は試験で止める）────────────────
/** LLM に渡す材料を決める門のファイル（伏せの線の正本と、その線で文を外す所）。流れの線の名を1つも読まないこと */
export const FLOW_LINE_GATE_FILES: readonly string[] = [
  "app/lib/turn-application-gate.ts", // 過去の番の伏せの線（turnApplicationReason）
  "app/lib/turn-application-gate-server.ts", // その記録の読み
  "app/lib/post-apply.ts", // loadDeepseekCutoff・isFilledApplicationForm
  "app/lib/conductor-turn-vectors.ts", // APPLY_DOCS_RE
  "app/lib/conductor-turn-vectors-server.ts", // 近い番の表を作る時の APPLY_DOCS_RE
  "app/lib/conductor-near-opinion-server.ts", // 読む時の loadDeepseekCutoff と APPLY_DOCS_RE
  "app/lib/conductor-focus-server.ts", // 今の番の isFilledApplicationForm
  "app/lib/second-takeuchi-records.ts", // 第2の竹内の記録の APPLY_DOCS_RE
  "app/lib/test-pii-guard.ts", // 試験の材料の applicationMaterialReason
];
/** 伏せの線（scope の式）を持つ所。式に流れの線が入らないこと */
export const FLOW_LINE_SCOPE_FILE = "scripts/full-record-turns.ts";
/** 全部の記録の表（turns.jsonl）から LLM の試験・解かせる番を選ぶ所。伏せの線（scope が in）で選び、流れの線を読まないこと */
export const FLOW_LINE_PICK_FILES: readonly string[] = [
  "scripts/lib/exam-pick-turns.ts", // 試験の問題を選ぶ門（pickSkipOf）
  "scripts/lib/full-record-solve.ts", // 毎晩解かせる番（solveEligible）
  "scripts/fit-loop.ts", // 合わせの輪の番
];
export const FLOW_LINE_SYMBOL_RE = /turn-flow-line|\bflowLine[A-Za-z]*\b|\bFULL_RECORD_FLOW_LINE\b|\bFLOW_LINE_[A-Z_]+\b|\bflowMark\b/;
const SCOPE_FLOW_RE = /flow|Flow|FLOW|between/;
const PICK_SCOPE_RE = /\.scope\s*(?:!==|===)\s*"in"/;
export type FlowLineLeak = { file: string; why: "missing" | "gate_reads_flow" | "scope_reads_flow" | "pick_without_scope" | "pick_reads_flow" };
export const FLOW_LINE_LEAK_JA: Readonly<Record<FlowLineLeak["why"], string>> = {
  missing: "見るファイルか伏せの式が無い（点検できない＝止める）",
  gate_reads_flow: "LLM の材料の門が流れの線を読む",
  scope_reads_flow: "伏せの線（scope の式）が流れの線を読む",
  pick_without_scope: "試験・解かせる番の選びが伏せの線（scope が in）で選んでいない",
  pick_reads_flow: "試験・解かせる番の選びが流れの線を読む",
};

/** 行の注（// と /* *\/）を外す（注の中の名は数えない。https:// のような : の後の // は残す） */
export function stripCodeComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/gm, "$1");
}
/** scope の式（const scope = … ; の1文）。無ければ null */
export function flowLineScopeStatementOf(src: string): string | null {
  const i = src.indexOf("const scope = ");
  if (i < 0) return null;
  const end = /;[ \t]*\r?\n/g;
  end.lastIndex = i;
  const m = end.exec(src);
  return m ? src.slice(i, m.index + 1) : src.slice(i);
}
/**
 * 自己点検（純関数）: ファイルの中身（相対パス → 中身・読めない時は null）を受け、流れの線が LLM の材料の門に入っている所を返す（無ければ []）。
 *   ① 門のファイルが流れの線の名を読む ② 伏せの式が流れの線を読む ③ 番の選びが scope の in で選ばない／流れの線を読む ④ 見るファイルが無い
 */
export function flowLineLeaksOf(files: ReadonlyMap<string, string | null | undefined>): FlowLineLeak[] {
  const out: FlowLineLeak[] = [];
  const get = (f: string): string | null => {
    const s = files.get(f);
    return typeof s === "string" ? stripCodeComments(s) : null;
  };
  for (const f of FLOW_LINE_GATE_FILES) {
    const s = get(f);
    if (s === null) out.push({ file: f, why: "missing" });
    else if (FLOW_LINE_SYMBOL_RE.test(s)) out.push({ file: f, why: "gate_reads_flow" });
  }
  const sc = get(FLOW_LINE_SCOPE_FILE);
  const stmt = sc === null ? null : flowLineScopeStatementOf(sc);
  if (stmt === null) out.push({ file: FLOW_LINE_SCOPE_FILE, why: "missing" });
  else if (SCOPE_FLOW_RE.test(stmt) || FLOW_LINE_SYMBOL_RE.test(stmt)) out.push({ file: FLOW_LINE_SCOPE_FILE, why: "scope_reads_flow" });
  for (const f of FLOW_LINE_PICK_FILES) {
    const s = get(f);
    if (s === null) out.push({ file: f, why: "missing" });
    else if (!PICK_SCOPE_RE.test(s)) out.push({ file: f, why: "pick_without_scope" });
    else if (FLOW_LINE_SYMBOL_RE.test(s)) out.push({ file: f, why: "pick_reads_flow" });
  }
  return out;
}
