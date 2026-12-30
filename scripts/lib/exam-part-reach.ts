// scripts/lib/exam-part-reach.ts — 試験の結果の行（brain-exam の results/<label>.jsonl）→ 連携の4つ（app/lib/part-reach.ts）の入力（台帳 #1770・純関数＋読むだけ）
// 2026-12-26 作業員W1（統括役の頼み「(a) は一手の一致と off→on の対で見た動きで測る」・brain-exam.ts と night-results.ts は変えない）
//   番の形 … digest と同じ形を答案から作る（mtk＝material_marks の鍵・aix＝最終の AIX（返信は ""）・cdv＝判断書の短い形 conductorDecisionDigest）。
//            答案に無い欄（cpf・ppf・bpn・dct・msm・nop・td）はその部品の勧めが「無い番」になる（partReachOf の why に出る＝一覧の理由）
//   判定 … 合否（score.pass）を same／different に（lift と対の 良くなった／悪くなった）
//   考えの文 … raw.reason・避ける話題／出した文 … 方向・話題・次の一手（下書きは試験に無い＝答案が書き手に渡す文）
//   1行 … 対（off＝前の版・on＝直した版の同じ問題・同じ回）の脳のプロンプト（カセットの brain_full・brain_fresh）の差で、on にだけある行を
//          新しく出た印（material_marks の鍵）の字数と同じ長さの塊に当てる（伏せ字 <md> 等の分は許す）。当たらない印は1行が見つからない（目印が作れない）
//   本文は数えるだけで出さない（プロンプトにはお客様の言葉が入る）
import { conductorDecisionDigest } from "../../app/lib/conductor-decision";
import { PART_ROWS, type ReachPair, type ReachTurn } from "../../app/lib/part-reach";
import type { OwnRow } from "../../app/lib/conductor-ownership";

export type ExamCall = { key: string; action: string | null };
export type ExamRow = {
  id: string; rep?: number | string | null; label?: string;
  brain?: Record<string, unknown> | null; raw?: Record<string, unknown> | null;
  score?: { pass?: boolean | null } | null; llmCalls?: readonly ExamCall[] | null;
};
const s0 = (v: unknown): string => String(v ?? "").trim();
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => (typeof x === "string" ? x : x == null ? "" : JSON.stringify(x))).filter(Boolean) : typeof v === "string" && v ? [v] : []);

/** 答案 → digest の形（読める欄だけ） */
export function examDigestOf(row: ExamRow): Record<string, unknown> {
  const b = row.brain ?? {}, raw = row.raw ?? {};
  const mm = b.material_marks && typeof b.material_marks === "object" ? Object.keys(b.material_marks as Record<string, unknown>) : [];
  const isAix = s0(b.reply_mode ?? raw.reply_mode) === "aix";
  const aix = isAix ? s0(b.action ?? raw.action ?? raw.aix) : "";
  const cdv = conductorDecisionDigest(b.conductor_decision);
  return { mtk: mm.join(","), aix, ...(cdv ? { cdv } : {}) };
}
export function examVerdictOf(row: ExamRow): "same" | "different" | null {
  const p = row.score?.pass;
  return p === true ? "same" : p === false ? "different" : null;
}
export function examThinkOf(row: ExamRow): string | null {
  const xs = [...strs(row.raw?.reason), ...strs(row.brain?.avoid_topics)];
  return xs.length ? xs.join("\n") : null;
}
export function examOutOf(row: ExamRow): string | null {
  const b = row.brain ?? {};
  const xs = [...strs(b.reply_direction), ...strs(b.key_topics), ...strs(b.next_steps)];
  return xs.length ? xs.join("\n") : null;
}
/** 脳の呼び出し（1層目 brain_full・2層目 brain_fresh） */
export const BRAIN_PROMPT_ACTIONS: readonly string[] = ["brain_full", "brain_fresh", "brain_fresh_claude"];
export const brainCallKeysOf = (row: ExamRow): string[] => (row.llmCalls ?? []).filter((c) => c.action != null && BRAIN_PROMPT_ACTIONS.includes(c.action)).map((c) => c.key);

/** カセットの要求の本文（normBody＝JSON）から文だけを取り出す（system・messages の text）。読めなければ "" */
export function promptTextOfBody(normBody: string): string {
  let j: unknown;
  try { j = JSON.parse(normBody); } catch { return ""; }
  if (!j || typeof j !== "object") return "";
  const o = j as { system?: unknown; messages?: unknown };
  const out: string[] = [];
  const take = (c: unknown) => {
    if (typeof c === "string") out.push(c);
    else if (Array.isArray(c)) for (const x of c) if (x && typeof x === "object" && typeof (x as { text?: unknown }).text === "string") out.push((x as { text: string }).text);
  };
  take(o.system);
  if (Array.isArray(o.messages)) for (const m of o.messages) if (m && typeof m === "object") take((m as { content?: unknown }).content);
  return out.join("\n");
}

/** on のプロンプトの行のうち off に無い行の位置（空行は数えない・同じ行が off のどこかにあれば差ではない） */
export function addedLineIdx(onLines: readonly string[], offLines: readonly string[]): number[] {
  const off = new Set(offLines.map((l) => l.trim()).filter(Boolean));
  const out: number[] = [];
  onLines.forEach((l, i) => { const t = l.trim(); if (t && !off.has(t)) out.push(i); });
  return out;
}
const MASK_RE = /<(?:uuid|ts|date|md|hm|ms|altid|mask)>/g;
/**
 * 差の行を、新しく出た印の字数（material_marks の値＝その1行の文の長さ）と同じ長さの塊に当てる（純関数）。
 *   塊＝差の行が続く所（間の空行は含める）の中の続いた行。長さ＝行を改行でつないだ字数。伏せ字1つにつき3字までの違いと ±1 を許す。
 *   字数が 8 より小さい印（1＝あった印だけ）は当てない。大きい印から当て、使った行は二度使わない。
 */
export function attributeByLength(onLines: readonly string[], added: readonly number[], marks: Readonly<Record<string, unknown>>, newMarks: readonly string[]): Record<string, string[]> {
  const runs: number[][] = [];
  for (const i of added) {
    const last = runs[runs.length - 1];
    const prev = last?.[last.length - 1];
    if (last && prev != null && onLines.slice(prev + 1, i).every((l) => !l.trim())) last.push(i); else runs.push([i]);
  }
  const used = new Set<number>();
  const out: Record<string, string[]> = {};
  const want = newMarks.map((k) => ({ k, v: typeof marks[k] === "number" ? (marks[k] as number) : Number(marks[k]) })).filter((x) => Number.isFinite(x.v) && x.v >= 8).sort((a, b) => b.v - a.v);
  for (const { k, v } of want) {
    let best: { a: number; b: number; diff: number } | null = null;
    for (const run of runs) {
      for (let x = 0; x < run.length; x++) {
        if (used.has(run[x])) continue;
        for (let y = x; y < run.length; y++) {
          if (used.has(run[y])) break;
          const text = onLines.slice(run[x], run[y] + 1).join("\n");
          const tol = 1 + 3 * (text.match(MASK_RE)?.length ?? 0);
          const diff = Math.abs(text.length - v);
          if (diff <= tol && (!best || diff < best.diff)) best = { a: run[x], b: run[y], diff };
          if (text.length - v > tol) break;
        }
      }
    }
    if (best) {
      const lines = onLines.slice(best.a, best.b + 1);
      for (let i = best.a; i <= best.b; i++) used.add(i);
      out[k] = lines.filter((l) => l.trim());
    }
  }
  return out;
}
/** 印 → 部品の鍵の1行（同じ印の部品が2つあれば両方に） */
export function linesByPartKey(byMark: Readonly<Record<string, readonly string[]>>, rows: readonly OwnRow[] = PART_ROWS): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const r of rows) if (r.mark && byMark[r.mark]) out[r.key] = [...byMark[r.mark]];
  return out;
}

/**
 * 2026-12-30 統括役（台帳 #1770 (3)）: 両脚で on の部品は印が off にもある＝差の行に出ず、1行が取れない
 *   （全部 on の晩の組 12/28 m: 使うの目印が無い 48 のうち「1行が記録に無い」15・持つの多い 物件出しの条件の段 45・確かめる順番 40・入居の時期 30 …）。
 *   そこで1行を作る関数の決まった書き出し（見出し）で、on のプロンプトから直に当てる。見出しの字は file に同じ字があることを試験が見る（字が変わったら止める）。
 *   見出しが何回出ても、取り出した中身が全部同じ時だけ当てる（脳の呼び出し 1層目 brain_full・2層目 brain_fresh・やり直しに同じ材料が入る＝12/28 m の組で
 *   物件出しの条件の段 43/45・入居の時期 29/30 が2回以上・1つの呼び出しの中で2回は 0）。中身が違えば当てない（取り違えるより無い方が良い・数は split に）。
 *   block の部品は続く行（空行か次の【で止める・20行まで）も入れる。
 *   見出しの名前（毎回同じ字・中身を表さない）は目印にしない＝1行から落とす（確かめる順番の型の名前「お礼・了承だけの番」で 0/32 と出ていた＝使ったかは引用で決まらない）。
 *   label: bracket（既定）＝見出しを閉じる 】 まで落とす／prefix＝見出しの字だけ落とす（まだ答えていない事は1行全体が【】の中）
 *   印の値とは字数を比べない（伏せ字で字数がずれる・unanswered や condition_tiers の印は字数でなく数）
 */
export type PartLineHead = { head: string; file: string; block?: boolean; label?: "bracket" | "prefix" };
export const PART_LINE_HEADS: Readonly<Record<string, PartLineHead>> = {
  condition_tiers: { head: "【物件出しの条件の段（お客様の答えから", file: "app/lib/brain-pickup-tiers.ts", block: true },
  check_order_guide: { head: "【確かめる順番（材料・竹内さんの型", file: "app/lib/check-order-guide.ts" },
  move_in_line: { head: "【入居の時期と期限】", file: "app/lib/move-in-line.ts" },
  unanswered: { head: "【まだ答えていない事（前の番まで", file: "app/lib/unanswered-asks.ts", label: "prefix" },
  topic_state: { head: "【前回の全体分析の古い所", file: "app/lib/strategy-freshness.ts" },
  pickup_why: { head: "【送った物件を選んだ理由（売上サポの判定の札", file: "app/lib/pickup-why-line.ts" },
};
/** 見出しの名前を1行から落とす（純関数・見出しで始まらない行はそのまま）。bracket は見出しを閉じる 】 まで（見出しが 】 で終われば見出しの字だけ）・prefix は見出しの字だけ */
export function stripHeadLabel(line: string, h: PartLineHead): string {
  const t = line.trimStart();
  if (!t.startsWith(h.head)) return line;
  const rest = t.slice(h.head.length);
  if (h.label === "prefix" || h.head.endsWith("】")) return rest.trim();
  const close = rest.indexOf("】");
  return close >= 0 ? rest.slice(close + 1).trim() : rest.trim();
}
/** 見出しで on のプロンプトの行を当てる（純関数）。keys＝部品の鍵・skip＝もう差で当てた行の字（同じ行を二度使わない）・split＝中身が違って当てなかった鍵を入れる。返すのは部品の鍵 → 1行（見出しの名前は落とした形） */
export function attributeByHead(onLines: readonly string[], keys: readonly string[], heads: Readonly<Record<string, PartLineHead>> = PART_LINE_HEADS, skip: ReadonlySet<string> = new Set<string>(), split?: Set<string>): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const k of keys) {
    const h = heads[k];
    if (!h || h.head.length < 6) continue;
    const at: number[] = [];
    onLines.forEach((l, i) => { if (l.trimStart().startsWith(h.head) && !skip.has(l.trim())) at.push(i); });
    if (!at.length) continue;
    const blocks = at.map((a) => {
      const lines = [onLines[a]];
      if (h.block) {
        for (let i = a + 1; i < onLines.length && lines.length <= 20; i++) {
          const t = onLines[i].trim();
          if (!t || t.startsWith("【")) break;
          lines.push(onLines[i]);
        }
      }
      return lines.map((l) => l.trim()).filter(Boolean);
    });
    if (new Set(blocks.map((b) => b.join("\n"))).size !== 1) { split?.add(k); continue; }
    const lines = blocks[0].map((l) => stripHeadLabel(l, h)).filter(Boolean);
    if (lines.length) out[k] = lines;
  }
  return out;
}
/** 差で当てた1行からも見出しの名前を落とす（見出しの表の部品だけ・同じ部品は当て方によらず同じ目印に）。空になった部品は消す */
export function stripHeadLabels(byKey: Readonly<Record<string, readonly string[]>>, heads: Readonly<Record<string, PartLineHead>> = PART_LINE_HEADS): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [k, ls] of Object.entries(byKey)) {
    const h = heads[k];
    const xs = h ? ls.map((l) => stripHeadLabel(l, h)).filter((l) => l.trim()) : [...ls];
    if (xs.length) out[k] = xs;
  }
  return out;
}

export const examRowKey = (r: ExamRow): string => `${r.id}#${r.rep ?? 0}`;
export function examTurnOf(row: ExamRow, lines: Readonly<Record<string, readonly string[]>> = {}): ReachTurn {
  return { d: examDigestOf(row), sent: null, verdict: examVerdictOf(row), think: examThinkOf(row), out: examOutOf(row), lines };
}
export type ExamPairStats = { onRows: number; offRows: number; pairs: number; withPrompt: number; newMarks: number; attributed: number; /** 見出しで当てた部品の1行（両脚で on の部品・#1770 (3)） */ headAttributed: number; /** 見出しが呼び出しごとにあるが中身が違って当てなかった部品 */ headSplit: number };
/**
 * on と off の行を同じ問題・同じ回で対にし、on の番に差の1行を付ける（読むのは promptOf だけ＝カセットを読む関数を外から渡す・試験では fake を渡す）。
 *   turns は on の全部の番（対の無い番も・1行なし）。pairs は対になった番。
 */
export function examPairsOf(onRows: readonly ExamRow[], offRows: readonly ExamRow[], promptOf: (row: ExamRow) => string | null, rows: readonly OwnRow[] = PART_ROWS): { turns: ReachTurn[]; pairs: ReachPair[]; stats: ExamPairStats } {
  const off = new Map(offRows.map((r) => [examRowKey(r), r]));
  const stats: ExamPairStats = { onRows: onRows.length, offRows: offRows.length, pairs: 0, withPrompt: 0, newMarks: 0, attributed: 0, headAttributed: 0, headSplit: 0 };
  const turns: ReachTurn[] = [], pairs: ReachPair[] = [];
  for (const r of onRows) {
    const o = off.get(examRowKey(r));
    if (!o) { turns.push(examTurnOf(r)); continue; }
    stats.pairs++;
    const mOn = (r.brain?.material_marks ?? {}) as Record<string, unknown>, mOff = (o.brain?.material_marks ?? {}) as Record<string, unknown>;
    const newMarks = Object.keys(mOn).filter((k) => !(k in mOff));
    stats.newMarks += newMarks.length;
    let byKey: Record<string, string[]> = {};
    // 見出しで当てる部品（on の番に印がある・見出しの表にある）。差の当ての後に、まだ1行の無い物だけ（#1770 (3)）
    const headKeys = rows.filter((x) => !!x.mark && x.mark in mOn && !!PART_LINE_HEADS[x.key]).map((x) => x.key);
    const pOn = newMarks.length || headKeys.length ? promptOf(r) : null, pOff = newMarks.length ? promptOf(o) : null;
    if (pOn && pOff) {
      stats.withPrompt++;
      const onLines = pOn.split("\n");
      const byMark = attributeByLength(onLines, addedLineIdx(onLines, pOff.split("\n")), mOn, newMarks);
      stats.attributed += Object.keys(byMark).length;
      byKey = linesByPartKey(byMark, rows);
    }
    if (pOn && headKeys.length) {
      const skip = new Set(Object.values(byKey).flat().map((l) => l.trim()));
      const split = new Set<string>();
      const byHead = attributeByHead(pOn.split("\n"), headKeys.filter((k) => !byKey[k]), PART_LINE_HEADS, skip, split);
      stats.headAttributed += Object.keys(byHead).length;
      stats.headSplit += split.size;
      byKey = { ...byKey, ...byHead };
    }
    byKey = stripHeadLabels(byKey);
    const on = examTurnOf(r, byKey);
    turns.push(on);
    pairs.push({ off: examTurnOf(o), on });
  }
  return { turns, pairs, stats };
}

/** 2026-12-26 作業員W1（#1786・統括役「直した後を同じ問題と連携の4つの数で確かめる」）: 本物の外れの表の晩の組（rt-main-MMDD-{m,a,g}・rt-on-MMDD-{m,a,g}）から、
 *  両方の組がそろった一番新しい晩を選ぶ（want＝MMDD の名指し・1224r のような作り直しの印も1つの晩）。並べは on の組の一番新しい時刻（年をまたいでも新しい方）。
 *  対にするのは on と main の両方にある部分（m・a・g）だけ。純関数 */
export type ResultFile = { name: string; mtimeMs: number };
export function realmissLabelsOf(files: readonly ResultFile[], want?: string | null): { night: string; on: string[]; off: string[] } | null {
  const re = /^rt-(main|on)-(\d{4}[a-z]?)-([a-z])\.jsonl$/;
  const by = new Map<string, { on: Map<string, number>; off: Map<string, number> }>();
  for (const f of files) {
    const m = f.name.match(re);
    if (!m) continue;
    const g = by.get(m[2]) ?? { on: new Map<string, number>(), off: new Map<string, number>() };
    (m[1] === "on" ? g.on : g.off).set(m[3], f.mtimeMs);
    by.set(m[2], g);
  }
  const cands = [...by.entries()]
    .map(([night, g]) => ({ night, parts: [...g.on.keys()].filter((p) => g.off.has(p)).sort(), t: Math.max(0, ...g.on.values()) }))
    .filter((c) => c.parts.length && (!want || c.night === want))
    .sort((a, b) => b.t - a.t);
  const c = cands[0];
  if (!c) return null;
  return { night: c.night, on: c.parts.map((p) => `rt-on-${c.night}-${p}`), off: c.parts.map((p) => `rt-main-${c.night}-${p}`) };
}
