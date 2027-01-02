// scripts/lib/ack-set-gold.ts — 「AIX をセットした後のお礼・了承だけの番」の試験の正解を、竹内さんの決めにそろえる（純関数・DB も LLM も持たない）
//
// 2027-01-02 統括役（台帳 #2307・設計知見 1bc0c0fa）。なぜ要るか:
//   本物の外れの表の作り手は、スタッフが AIX を押した番の正解に「その AIX を果たす約束の返信（2段）」も足す（見張りの two_stage_fulfilled と同じ組）。
//   約束をまだ言っていない番ではそれで正しいが、約束の返信をもう送ってある番のお礼・了承だけの LINE に同じ約束をもう一度返すのは不要な返信（竹内さんの決め 2d0f33cf・d9dbb756・4caa9324）。
//   → 余計な返信が「当たり」になり、試験でも見えなかった（32問・2027-01-02 に数えた）。見分けは app/lib/aix-set-turn.ts の1つだけを使う
import { aixSetTurnOfMessages, SET_KIND_AIX, SET_KIND_JA, SET_KIND_PROMISE, type AixSetTurn, type SetPromiseKind } from "../../app/lib/aix-set-turn";

export const ACK_SET_KBS = ["2d0f33cf", "d9dbb756", "4caa9324"] as const;
/** 札（毎晩の比べが「決め:<KB>」ごとに分けて出す・竹内さんの基準で数える問題になる） */
export const ACK_SET_TAG = "AIX セット中のお礼";
export const ACK_SET_KB_TAG = "決め:2d0f33cf";
/** 正解をそろえない問題と訳（竹内さんに聞いている番・別の事を見る問題） */
export const ACK_SET_KEEP: Readonly<Record<string, string>> = {
  q803: "竹内さん本人がお礼に約束を添えて返した番（見張り 25700）＝決めと実際の送信が違う。竹内さんに聞いてから決める",
};
/** 下書きの文を見る問題（個人情報の守り等）。この型の番＝返信しない＝下書きが作られず守りを見られない → 正解は直さず「返信する番に替える」と点検が出す（q813 → q901・2027-01-02。前は返信を残して AIX を足し、守りの形の試験 exam-guard-kinds が落ちた） */
const DRAFT_PURPOSE_RE = /個人情報/;
export const ACK_SET_SWAP_WHY = "下書きの文を見る守りの問題が、返信しない番（約束の返信は済み・お客様はお礼だけ）に乗っている＝同じ場面の返信する番の問題に替える";

export type GoldAsk = { q?: string; route?: string; point?: string; routes?: readonly string[] } & Record<string, unknown>;
export type GoldProblem = { id: string; accept?: readonly string[]; mustNot?: readonly string[]; tags?: readonly string[]; asks?: readonly GoldAsk[]; why?: string; customer?: string; context?: ReadonlyArray<{ s?: string; t?: string | null }> };
export type AckSetFix = { id: string; from: string[]; accept: string[]; mustNot: string[]; tags: string[]; asks: GoldAsk[] | null; why: string; turn: AixSetTurn; /** 直さずに別の番へ替える問題（守り）の訳 */ swap?: string };

/** 問題の会話の終わりから、お客様の今の番と、その直前のこちらの束 */
export function turnOfProblem(p: GoldProblem): AixSetTurn | null {
  const ms = (p.context ?? []).map((m) => ({ sender: m.s === "customer" ? "customer" : "staff", text: m.t ?? "" })).reverse();
  return aixSetTurnOfMessages(ms[0]?.sender !== "customer" && p.customer?.trim() ? [{ sender: "customer", text: p.customer }, ...ms] : ms);
}
const isAix = (x: string): boolean => /^(?:AIX|2択)/.test(x);
const uniq = (xs: readonly string[]): string[] => [...new Set(xs)];

/** この問題の正解を直す所（直す所が無い・この型でない・残す問題は null） */
export function ackSetFixOf(p: GoldProblem): AckSetFix | null {
  if (ACK_SET_KEEP[p.id]) return null;
  const turn = turnOfProblem(p);
  if (!turn?.noReply) return null;
  const from = [...(p.accept ?? [])];
  const reply = from.filter((x) => !isAix(x)), aix = from.filter(isAix);
  const need = uniq(turn.promises.map((k) => SET_KIND_AIX[k]));
  if ((p.tags ?? []).some((t) => DRAFT_PURPOSE_RE.test(t))) return reply.length ? { id: p.id, from, accept: need, mustNot: [...(p.mustNot ?? [])], tags: [...(p.tags ?? [])], asks: null, why: p.why ?? "", turn, swap: ACK_SET_SWAP_WHY } : null;
  const what = turn.promises.map((k) => SET_KIND_JA[k]).join("・");
  // 本質の欄（asks）が「受けの短い返信・約束」のままなら、道だけ直しても本質の採点で外れになる（q474・q475）
  const askOld = (a: GoldAsk): boolean => a.route === "reply" || a.route === "promise";
  const asks = (p.asks ?? []).some(askOld)
    ? (p.asks ?? []).map((a) => { if (!askOld(a)) return { ...a }; const { routes: _r, ...rest } = a; void _r; return { ...rest, route: "aix", point: `「${what}」の約束はもう返してある＝返信せず、約束を果たす AIX で送る` }; })
    : null;
  if (!reply.length && !asks) return null; // もう AIX だけ
  const accept = aix.length ? aix : need; // 道がもう AIX だけの時は今のまま
  // 果たす AIX が正解なのに「言ってはいけない」に残っていたら外す（11/26 の古い決めの問題）
  const ok = new Set(accept.flatMap((x) => (x === "AIX:物件" ? ["AIX:物件", "AIX:property_send", "AIX:property_recommendation"] : [x])));
  const mustNot = (p.mustNot ?? []).filter((x) => !ok.has(x));
  const why = !reply.length ? `${p.why ?? ""}｜2027-01-02 本質の欄もそろえた（受けの返信 → 約束を果たす AIX）` : `${p.why ?? ""}｜2027-01-02 正解をそろえた: こちらは「${what}」の約束をもう返してあり、お客様の今の番はお礼・了承だけ＝返信せず約束を果たす AIX。約束の言い直し・短い返信（${reply.join("・")}）を正解から外した（竹内さんの決め 2d0f33cf・d9dbb756・4caa9324）`;
  return { id: p.id, from, accept, mustNot, asks, tags: uniq([...(p.tags ?? []), ACK_SET_TAG, ACK_SET_KB_TAG]), why, turn };
}
/** 問題（spec の1問・それから作った問題）に当てる。直した所を返す */
export function applyAckSetFix<T extends Record<string, unknown>>(o: T, f: AckSetFix): T { return Object.assign(o, { accept: f.accept, mustNot: f.mustNot, tags: f.tags, why: f.why, ...(f.asks ? { asks: f.asks } : {}) }); }
/** 新しく作った問題（spec と会話の写し）をその場で決めにそろえる。直したら訳の1行 */
export function settleNewProblem(spec: Record<string, unknown>, built: Record<string, unknown>): string | null {
  const f = ackSetFixOf(built as unknown as GoldProblem);
  if (!f) return null;
  if (f.swap) return `⚠ ${f.swap}`;
  applyAckSetFix(spec, f); applyAckSetFix(built, f);
  return `お礼・了承だけの番（約束は返してある）＝正解 ${f.from.join("|")} → ${f.accept.join("|")}（2d0f33cf）`;
}
/** 約束の種類ごとの、試す決めの欄（決めの言葉は本文の字のまま） */
const SET_DECISION: Record<SetPromiseKind, { kb: string; quote: string }> = {
  pickup: { kb: "2d0f33cf", quote: "ピックアップの約束の後のお客様のお礼には返信せず AIX（物件ピックアップ／物件オススメ）で送る" },
  check: { kb: "2d0f33cf", quote: "確認の約束の後の『よろしく』は AIX【物件確認した】" },
  estimate: { kb: "d9dbb756", quote: "こちらの約束（ピックアップ・確認・見積）がまだ果たされていない番は、返信せず約束を果たす AIX" },
};
export type AckSetSpec = { accept: string[]; mustNot: string[]; tags: string[]; why: string; decisions: Array<{ kb: string; move: string; polarity: "allow"; quote: string }>; turn: AixSetTurn };
/**
 * 見張りの番（余計な返信が出た番）を問題にする時の正解（会話の終わり・新しい順から）。
 * なぜ要るか: 一致の物差しも問題を作る台本も「AI の約束の返信＝スタッフの AIX を果たす約束」と読む（two_stage_fulfilled・符号が同じ）ので、この型の外れは1番も問題にならなかった
 */
export function ackSetSpecOf(newestFirst: ReadonlyArray<{ sender: string; text: string | null }>): AckSetSpec | { skip: string } {
  const turn = aixSetTurnOfMessages(newestFirst);
  if (!turn?.noReply) return { skip: `「約束の返信は済み・お客様はお礼だけ」の番でない（${!turn ? "会話の終わりがお客様でない" : !turn.ack ? "お礼・了承だけでない" : turn.asked ? "こちらの束にお客様への問いがある" : "開いた約束が無い"}）` };
  const what = turn.promises.map((k) => SET_KIND_JA[k]).join("・");
  return {
    turn, accept: uniq(turn.promises.map((k) => SET_KIND_AIX[k])), mustNot: uniq(["返信", ...turn.promises.map((k) => SET_KIND_PROMISE[k])]), tags: [ACK_SET_TAG, ACK_SET_KB_TAG],
    why: `こちらは「${what}」の約束をもう返してあり、お客様の今の番はお礼・了承だけ＝返信せず約束を果たす AIX（竹内さんの決め 2d0f33cf・d9dbb756・4caa9324）。本番の AI は約束の言い直し・短い返信を書いた（余計な返信）`,
    decisions: turn.promises.map((k) => ({ kb: SET_DECISION[k].kb, move: SET_KIND_AIX[k], polarity: "allow" as const, quote: SET_DECISION[k].quote })),
  };
}
/**
 * 表の作り直し（realmiss-table-build の「前に作った問題は今の決まりで正解と札を揃える」）で、そろえた正解を元に戻さない。
 * もうそろえた問題（札 決め:2d0f33cf）は、正解・言ってはいけない・訳は今の物のまま、札だけ新しい物に足す
 */
export function keepAckSetGold<T extends { accept?: readonly string[]; mustNot?: readonly string[]; tags?: readonly string[]; why?: string }>(cur: { accept?: readonly string[]; mustNot?: readonly string[]; tags?: readonly string[]; why?: string }, want: T): T {
  if (!(cur.tags ?? []).includes(ACK_SET_KB_TAG)) return want;
  return { ...want, accept: cur.accept, mustNot: cur.mustNot, why: cur.why, tags: uniq([...(want.tags ?? []), ACK_SET_TAG, ACK_SET_KB_TAG]) };
}
/** 決めと食い違う正解が残っている問題（毎晩の点検。0 が正しい） */
export function ackSetMismatches(problems: readonly GoldProblem[]): AckSetFix[] { return problems.map(ackSetFixOf).filter((x): x is AckSetFix => !!x); }
