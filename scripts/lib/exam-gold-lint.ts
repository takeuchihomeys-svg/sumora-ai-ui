// scripts/lib/exam-gold-lint.ts — 試験の正解（spec.json）の形の点検（純関数・LLM 0・DB 0）
//
// 2026-12-25 作業員W2（台帳 #1689 の見直しの中で見つけた・試験の考え方 ③「正解は今の決めと合う」の隣・⑤「使えない試験は積まない」）:
//   正解（accept・acceptStrict）の一手をブレインが出した時の符号が、同じ問題の禁止（mustNot）にも必ず当たる＝決して合格しない正解を数える。
//   実物（12/25 の spec.json 658問で4問）:
//     q039 の acceptStrict … 11/05（8cc9bade0）に accept・mustNot だけを竹内さんの決定 No.40 に直し、厳しい採点の正解は 10/13 の前の形
//       （別の物件）のまま＝厳しい採点の正解が禁止 AIX:物件・2段:pickup に当たり、厳しい採点では何を出しても合格しない
//     q520・q524・q525 … 禁止 AIX:property_send は族の採点（物件の AIX は種類を分けない）で物件の AIX 全部に当たる＝正解の
//       AIX:property_recommendation も必ず外れる（12/01 brain-exam-add --add-batch・まだ夜の試験に1度も選ばれていない）
//   符号は採点と同じ部品（brainPathCode・judgePath）で作る＝採点の決まりが変わってもこの点検は採点とずれない。
//   作れない一手（AIX:左右・AIX だけ・初回:…）は数えない（推測で符号を作らない）。族の正解 AIX:物件 は種類3つが全部禁止に当たる時だけ数える。
//   acceptWhen（日付で変わる正解）は見ない（accept と acceptStrict だけ）。
import { brainPathCode, judgePath, type BrainExamOutput } from "./brain-exam-score";

export type GoldLintProblem = { id: string; accept?: readonly string[]; acceptStrict?: readonly string[]; mustNot?: readonly string[] };
export type GoldContradiction = { id: string; field: "accept" | "acceptStrict"; move: string; mustNot: string };

const PROPERTY_KINDS = ["property_send", "property_recommendation", "property_search"] as const;

/** 正解の一手 → その一手を出したブレインの出力の形（採点の部品で符号にするため）。作れない一手は null */
export function brainsOfMove(move: string): BrainExamOutput[] | null {
  const m = String(move ?? "").trim();
  if (m === "返信") return [{ reply_mode: "auto_reply", reply_direction: "" }];
  if (m === "なし") return [{ reply_mode: "auto_reply", reply_direction: "お客様の連絡待ち" }];
  const two = /^2段:(pickup|check|estimate)$/.exec(m);
  if (two) return [{ reply_mode: "auto_reply", two_stage: two[1] }];
  if (m === "2段:photo") return [{ reply_mode: "auto_reply", two_stage: "check", reply_direction: "室内の写真はスタッフが撮影" }];
  if (m === "AIX:物件") return PROPERTY_KINDS.map((a) => ({ reply_mode: "aix", action: a }));
  const aix = /^AIX:([a-z_]+)(?:\/(.+))?$/.exec(m);
  if (aix) return [{ reply_mode: "aix", action: aix[1], check_pattern: aix[2] ?? null }];
  return null;
}

/** 1問の矛盾: 正解の一手の符号が、その一手自身には当たり（作り方の確かめ）、禁止にも必ず当たる物 */
export function goldContradictionsOf(p: GoldLintProblem): GoldContradiction[] {
  const out: GoldContradiction[] = [];
  const mustNot = [...(p.mustNot ?? [])];
  if (!mustNot.length) return out;
  for (const [field, list, strict] of [["accept", p.accept ?? [], false], ["acceptStrict", p.acceptStrict ?? [], true]] as const) {
    for (const move of list) {
      const bs = brainsOfMove(move);
      if (!bs) continue;
      const vs = bs.map((b) => judgePath(brainPathCode(b), [move], mustNot, { strict })).filter((v) => !!v.acceptHit);
      if (!vs.length) continue; // 作った形が一手自身に当たらない＝作り方が採点とずれた（数えない）
      if (vs.every((v) => !!v.mustNotHit)) out.push({ id: p.id, field, move, mustNot: vs[0].mustNotHit! });
    }
  }
  return out;
}

/** spec の全部の問題の矛盾（問題 id の順） */
export function goldContradictions(problems: ReadonlyArray<GoldLintProblem>): GoldContradiction[] {
  return problems.flatMap((p) => goldContradictionsOf(p));
}
