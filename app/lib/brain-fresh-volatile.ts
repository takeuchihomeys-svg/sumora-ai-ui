// app/lib/brain-fresh-volatile.ts — 今回の発言の層（brain_fresh）の材料を「変わりにくい物」と「毎回変わる物」に分け、変わりにくい物を前置きに入れて区切りを付ける（純関数・既定 off）
//   2026-12-02 作業員A（統括役の頼み・試験の費用の見直し: brain_fresh の入力の外れ 19%＝2.85M／当たり 11.8M・brain_full は 9%）。
//   試験の録音（同じ組・同じ問題の2回）を比べた（scripts/_tmp/fresh-*.ts・ファイルだけ）:
//     user のブロック [場面の一覧, A 顧客プロファイル, B 前回の全体分析＋セーブデータ＋出力の指定, 引いた知見, 材料＋会話履歴] のうち、
//     1字も同じだった組は 場面 65/70・A 0/70・B 13/70・引いた知見 58/70・材料＋会話履歴 0/70。材料＋会話履歴の同じ前置きは 5%（頭の 引いた手本・テンプレートが回ごとに違う）。
//     → A（ai_summary 由来・試験では毎回作り直し）が早くにあり、その後ろが全部読み直しになる。材料の中でも、頭の手本（RAG）・時刻・今の番の行が毎回変わる。
//   on の時（今回の層だけ）:
//     材料を「変わりにくい物」（状況・条件・送った物件・物件検索・内覧・タスク・予定・AIX の流れ・行動台帳・約束）と「毎回変わる物」（手本・時刻・事実の当て・今の番の行・会話履歴 ほか）に分け、
//     [変わりにくい物（区切り 1h）, A, B, 引いた知見, 毎回変わる物] の並びにする。中身は1字も変えない（並びと区切りだけ）。A・B の区切りは外す（区切りの数の上限 4 の内に収める）。
//   前例: 並べ替えだけで答えが動く（5380b7a6）＝既定 off・効く問題と守りで前後を比べてから。L の BRAIN_FRESH_STABLE_ORDER（B を最後へ）と両方 on の時はこちらを使う。
//   スイッチ BRAIN_FRESH_VOLATILE_LAST（既定 off・段階で読む・サーバーだけ）・印 material_marks.fresh_volatile_last（変わりにくい物の字数）
import { stagedOn, STAGE_OFF } from "./switch-stage";

type Env = Record<string, string | undefined>;
export const brainFreshVolatileLastOn = (env: Env = typeof process !== "undefined" ? process.env : {}): boolean => stagedOn("BRAIN_FRESH_VOLATILE_LAST", env, STAGE_OFF);

/** 変わりにくい材料の鍵（buildCustomerSpecific の今回の層の部品の名前） */
export const FRESH_STABLE_KEYS: ReadonlySet<string> = new Set(["aixCatalog", "status", "cond", "sentProps", "propertySearch", "viewings", "tasks", "scheduled", "aixHistory", "ledger", "promise"]);
export type FreshPart = { key: string; text: string };
/** 部品を並びのまま2つに分ける（それぞれの中の並びは今と同じ） */
export function splitFreshParts(parts: ReadonlyArray<FreshPart>): { stable: string; volatile: string } {
  return { stable: parts.filter((p) => FRESH_STABLE_KEYS.has(p.key)).map((p) => p.text).join(""), volatile: parts.filter((p) => !FRESH_STABLE_KEYS.has(p.key)).map((p) => p.text).join("") };
}
export type Block = { type: "text"; text: string; cache_control?: { type: "ephemeral"; ttl?: "1h" } };
/** user のブロックの並び（on の時）。stable が空なら区切りは付けない */
export function freshVolatileBlocks(o: { stable: string; conv: ReadonlyArray<Block>; mid: ReadonlyArray<Block>; volatile: string }): Block[] {
  const strip = (b: Block): Block => { const { cache_control: _cc, ...rest } = b; void _cc; return rest; };
  return [
    ...(o.stable.trim() ? [{ type: "text" as const, text: o.stable, cache_control: { type: "ephemeral" as const, ttl: "1h" as const } }] : []),
    ...o.conv.map(strip),
    ...o.mid.map(strip),
    { type: "text" as const, text: o.volatile },
  ];
}
/** 分けた後の字の合計が元と同じか（同じでなければ使わない＝安全の線） */
export function sameChars(original: string, stable: string, volatile: string): boolean {
  return original.length === stable.length + volatile.length;
}
/** buildCustomerSpecific の今回の層の部品の並び（会話履歴の前まで）。brain-core の並びと試験で照らす */
export const FRESH_PART_ORDER = ["aixCatalog", "templates", "status", "cond", "sentProps", "propertySearch", "viewings", "tasks", "scheduled", "examples", "timing", "timeFacts", "deadlineWords", "mgmtNight", "companyFacts", "sendReplyTiming", "flags", "aixHistory", "ledger", "promise", "seeMore", "customerState", "parallelSearch", "applyRoute", "applyReadiness", "appealTiming", "sceneEvidence", "judgeExamples", "routeType", "ragKnowledge"] as const;
export type FreshPartKey = (typeof FRESH_PART_ORDER)[number];
/** 速い道で落とせる部品（buildCustomerSpecific の d(...)） */
const DROPPABLE: ReadonlySet<string> = new Set(["templates", "examples", "judgeExamples", "routeType", "ragKnowledge"]);
/**
 * brain-core から呼ぶ1つの口（2026-12-02: brain-core の大きな関数が TypeScript の制御の流れの上限を越えたので、分け方はここに置く）。
 *   off・会話履歴の見出しが無い・字の合計が元と違う時は null（今まで通り）。分けた時は印 fresh_volatile_last
 */
export function freshSplitFor(o: { text: string; drop: ReadonlySet<string>; cacheOrderOn: boolean; t: Record<FreshPartKey, string> }, marks: Record<string, number> | ((k: string, n: number) => void), conversationId?: string | null, env?: Env): { stable: string; volatile: string } | null {
  try {
    if (!brainFreshVolatileLastOn(env)) return null;
    const hIdx = o.text.lastIndexOf("\n\n会話履歴（");
    const parts: FreshPart[] = FRESH_PART_ORDER.map((k) => ({ key: k, text: k === "aixCatalog" ? (o.cacheOrderOn ? "" : o.t[k]) : DROPPABLE.has(k) && o.drop.has(k) ? "" : o.t[k] }));
    parts.push({ key: "history", text: hIdx >= 0 ? o.text.slice(hIdx) : "" });
    const sp = splitFreshParts(parts);
    if (hIdx >= 0 && sameChars(o.text, sp.stable, sp.volatile)) { const put = typeof marks === "function" ? marks : (k: string, n: number) => { marks[k] = n; }; put("fresh_volatile_last", sp.stable.length); return sp; }
    console.log(JSON.stringify({ tag: "brain:fresh-volatile-skip", conversationId: conversationId ?? null, hIdx, len: o.text.length, split: sp.stable.length + sp.volatile.length }));
    return null;
  } catch { return null; }
}
