// scripts/lib/owner-question-principles.ts — 竹内さんに聞く前に「もう決めがあるか」を設計知見で確かめた印（純・LLM 0・DB なし）
// 2027-01-01 統括役（台帳 #2005 (5'')・竹内さん 01/01 1時台「足りてないところはさ、大の竹内と協力してさ、そこ埋めていく」・11時台「おすすめで全部進めていって」）:
//   12/31 の問い 69749c06 は決め e97d7467 を引かずに2択で作った＝第2の竹内の予想の外れで一番多い型「原則の取り違え」
//   （owner_model:question_hit 86.4%→71.4%・オススメ無しの問いは 47.1%・12/31）。
//   問いの文で設計知見を RAG で引き（scripts/owner-question-principles.ts・kb.ts と同じ searchKbPinned）、P0・P1 の近い決め
//   （近さ 0.40 以上＝kb.ts の P0 の線 P0_PIN.minSim と同じ）を 2つまで「原則」の欄に〔KB: <id8> P<段> <題の頭>〕で付ける。
//   近い決めが無ければ〔KB: なし〕＝引いたが決めが無い（＝聞く）。印の無い開いた問い＝まだ引いていない。
//   予想の一手・軸・自信は変えない（どの選択肢が決めに合うかは統括役が読んで決める＝LLM に選ばせない・決め 4512d30f の「仮説」の段の入口）。
//   並びは近い順（段で先にしない）: 69749c06 で P0 を先にすると、どの問いにも近い大きな P0（ca55d42b 0.54・75e7121d 0.42）が枠を取り、
//   入居日の細かい決め（3b053f2f 0.81・fad739c4 0.79・820275ca 0.78・7b576a28 0.73）が押し出された＝「もう決めがあるか」は細かい決めの方が答えになる。
import { P0_PIN } from "../../app/lib/design-knowledge-priority";
import { parseVerdictText } from "../../app/lib/second-takeuchi-records";
import { verdictLine } from "./owner-question-intake";

export const PRINCIPLE_MIN_SIM = P0_PIN.minSim;
export const PRINCIPLE_MAX = 3;
export type PrincipleHit = { id: string; title: string; priority: number | null | undefined; raw: number | null | undefined };
export type PrincipleCand = { id8: string; title: string; priority: 0 | 1; sim: number };
const TITLE_MAX = 28;
/** 題の頭（印の中に置くので「｜」「〔〕」は「・」に・頭の札【…】は落とす） */
const cleanTitle = (s: string) => String(s ?? "").replace(/[｜|〔〕]/g, "・").replace(/^【[^】]{0,12}】/, "").replace(/\s+/g, " ").trim().slice(0, TITLE_MAX);

/** 近い P0・P1 の決め（純）: 段 0 か 1・近さ PRINCIPLE_MIN_SIM 以上・同じ id は1つ・近い順（同じ近さなら P0 が先）・PRINCIPLE_MAX まで */
export function principleCandidatesOf(hits: ReadonlyArray<PrincipleHit>, opts: { minSim?: number; max?: number } = {}): PrincipleCand[] {
  const min = opts.minSim ?? PRINCIPLE_MIN_SIM, max = opts.max ?? PRINCIPLE_MAX;
  const seen = new Set<string>();
  const out: PrincipleCand[] = [];
  for (const h of hits) {
    const p = h.priority, sim = Number(h.raw);
    if ((p !== 0 && p !== 1) || !Number.isFinite(sim) || sim < min || !h.id || seen.has(h.id)) continue;
    seen.add(h.id);
    out.push({ id8: h.id.slice(0, 8), title: cleanTitle(h.title), priority: p, sim: Math.round(sim * 100) / 100 });
  }
  return out.sort((a, b) => b.sim - a.sim || a.priority - b.priority).slice(0, max);
}

export const KB_MARK_RE = /〔KB: ([^〕]*)〕/;
/** 原則の欄の印（純）: 候補があれば〔KB: id8 P1 題…・…〕・無ければ〔KB: なし〕 */
export function kbMarkOf(cands: ReadonlyArray<PrincipleCand>): string {
  return `〔KB: ${cands.length ? cands.map((c) => `${c.id8} P${c.priority} ${c.title}`).join("・") : "なし"}〕`;
}
/** 予想の行に印があるか（引いた事があるか・読めない行は false） */
export function hasKbMark(aiVerdict: string | null | undefined): boolean {
  return KB_MARK_RE.test(parseVerdictText(aiVerdict)?.principle ?? "");
}
/** 印の中の決めの id8（〔KB: なし〕・印なし＝空） */
export function kbMarkIds(aiVerdict: string | null | undefined): string[] {
  const m = KB_MARK_RE.exec(parseVerdictText(aiVerdict)?.principle ?? "");
  return m ? [...m[1].matchAll(/(?:^|・)([0-9a-f]{8}) P[01]/g)].map((x) => x[1]) : [];
}
/** 予想の行の原則の欄に印を付け直す（純）。読めない行・空は null（書かない）。予想・軸・自信はそのまま・前の印は置き換える */
export function withKbMark(aiVerdict: string | null | undefined, cands: ReadonlyArray<PrincipleCand>): string | null {
  const v = parseVerdictText(aiVerdict);
  if (!v) return null;
  const base = v.principle.replace(KB_MARK_RE, "").replace(/\s+/g, " ").trim();
  return verdictLine({ predicted: v.predicted, axis: v.axis, principle: `${base && base !== "なし" ? `${base} ` : ""}${kbMarkOf(cands)}`, confidence: v.confidence });
}
/** 開いた問いの印の数え（純・流れの点検と台本の終わりの行）: 印なし＝まだ引いていない・候補あり＝決めがある（予想に入れたか統括役が確かめる） */
export function kbMarkTally(rows: ReadonlyArray<{ ai_verdict: string | null | undefined }>): { open: number; marked: number; unmarked: number; withCand: number; noVerdict: number } {
  let marked = 0, withCand = 0, noVerdict = 0;
  for (const r of rows) {
    if (!parseVerdictText(r.ai_verdict)) { noVerdict++; continue; }
    if (hasKbMark(r.ai_verdict)) { marked++; if (kbMarkIds(r.ai_verdict).length) withCand++; }
  }
  return { open: rows.length, marked, unmarked: rows.length - marked - noVerdict, withCand, noVerdict };
}
