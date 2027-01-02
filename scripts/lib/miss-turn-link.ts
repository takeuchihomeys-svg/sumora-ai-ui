// scripts/lib/miss-turn-link.ts — 竹内さんとの一致の外れの番（見張りの行）と、試験の問題を結ぶ（純関数・DB 0・LLM 0）
//
// 2027-01-02 統括役（KB b3532808・ca052b2a・56470b45・竹内さん 01/02 18時「試験で外したことはさ、ちゃんと外したことで問題集のようにしてさ、ちゃんと改善できるまで…反映した後にももう一回試すっていうところをちゃんとして」）。
//   見つけた穴: 竹内さんとの外れ18番（12/05〜01/01）のうち10番が毎晩の本物の外れの表に居なかった。訳は3つ。
//     ① 表は道を「返信／AIX」の2つでしか比べない＝AIX どうしの種類違い（21317・22145・22289）が一致に数えられて入らない。28日の物差しは外れに数えている
//     ② もう試験にある番（q582・q585・q667）は「もう試験にある」で飛ばすだけで、毎晩の組の名簿に入れる所が人の手だった
//     ③ 道は同じで文の中身だけの外れ（22003・24051・28133）は、道だけを見る表では測れない＝文の試験（台帳 #2301）の側
// 理解の書面（CLAUDE.md 8）
//   ① 形: 1番ごとの分かれ道（もう毎晩の組に居る／もうある問題を結ぶ／文の試験へ／新しく作る）。どの道も「その番を解く問題が毎晩の組にあるか」の1つに合流する。
//   ② 前提: 入口＝番の会話・お客様の時刻・スタッフの道の符号・本番の AI の道の符号と、spec.json の問題（会話・時刻・正解）。出口＝足した問題の名簿（realmiss-added.json の ids と meta＝毎晩の main と全部 on の組に入る）・
//        1番ずつの状態（scripts/lib/miss-cover.ts）。例外＝同じ番に問題が2つ以上（全部を返す・結ぶのは正解が番のスタッフの道を通す物だけ）・正解がスタッフの道を通さない問題（別の所を見る問題か古い正解＝使い回すと「直った」が嘘になる・#2254 の24行）。
//   ③ 入れ物: 番と問題を結ぶ印は watch（表の行・名簿の meta）だけで、手で作った問題（source の字だけ・番の字が無い q585 も）は結べなかった → 会話と時刻（10分以内）で結ぶ。会話の id は控えに書かない（読む所で引く）。
//   ④ 言い直し:「外した番は必ず問題集に入れ、もうある問題ならそれを毎晩の組に入れ、無ければ作り、道で測れない外れは文の試験へ送る。入っていない番を黙って残さない」。
import { aixFamily, codeMatches } from "./brain-exam-score";

/** 同じ番とみなす時刻の幅（表の作り・足す台本と同じ10分） */
export const LINK_WINDOW_MS = 10 * 60_000;
export type LinkSpec = { id: string; conv?: string | null; at?: string | null; accept?: readonly string[] | null; mustNot?: readonly string[] | null; /** 表の行か名簿の meta にある番（はっきり結んである物） */ watch?: number | null; /** 正解を竹内さんの決めで上書きした問題（札 正解:竹内さんの決め）＝その番の道と違ってよい */ ownerGold?: boolean };
export type LinkTurn = { id: number; conv: string; ats: ReadonlyArray<string | null | undefined>; /** スタッフの道の符号 */ staff: readonly string[]; /** 本番の AI の道の符号 */ ai: readonly string[] };

/** その番の問題（同じ会話・お客様の時刻と10分以内・近い順） */
export function problemsOfTurn<T extends LinkSpec>(t: Pick<LinkTurn, "conv" | "ats">, spec: readonly T[]): T[] {
  const ats = t.ats.map((x) => Date.parse(String(x ?? ""))).filter((x) => Number.isFinite(x));
  if (!t.conv || !ats.length) return [];
  return spec.flatMap((s) => {
    const a = Date.parse(String(s.at ?? ""));
    if (s.conv !== t.conv || !Number.isFinite(a)) return [];
    const d = Math.min(...ats.map((x) => Math.abs(x - a)));
    return d <= LINK_WINDOW_MS ? [{ s, d }] : [];
  }).sort((x, y) => x.d - y.d || (x.s.id < y.s.id ? -1 : 1)).map((x) => x.s);
}

/** 正解が、その番で竹内さん（スタッフ）がした道を通すか。通さない問題でその番を測ると、竹内さんの一手をしても外れになる */
export function goldCoversTurn(p: LinkSpec, staff: readonly string[]): boolean {
  const accept = [...(p.accept ?? [])], mustNot = [...(p.mustNot ?? [])];
  // 道の字 → 当てる符号（族まで。表の「AIX:物件」は 送る・オススメ・ピックアップ・探す の4つの族）
  const codes = (c: string): string[] => (c.startsWith("AIX:") ? [c, `AIX:${aixFamily(c.slice(4).split("/")[0])}`, "AIX"] : c.startsWith("2段") ? [c, "2段"] : [c]);
  const want = (a: string): string => (a.startsWith("AIX:") && !a.includes("/") ? `AIX:${aixFamily(a.slice(4))}` : a);
  return accept.length > 0 && staff.some((c) => accept.some((a) => codeMatches(a, codes(c)) || codeMatches(want(a), codes(c))) && !mustNot.some((m) => codeMatches(m, codes(c))));
}
/** その番を測ってよい問題か: 正解が番の道を通すか、竹内さんの決めで正解を上書きした物 */
export const fitsTurn = (p: LinkSpec, staff: readonly string[]): boolean => !!p.ownerGold || goldCoversTurn(p, staff);
/** 本番の AI の道が、その番のスタッフの道の中か（＝道は同じ・文の中身だけの外れ） */
export const sameRoute = (t: Pick<LinkTurn, "staff" | "ai">): boolean => t.ai.length > 0 && t.staff.length > 0 && t.ai.every((a) => t.staff.includes(a));

export type LinkKind = "linked" | "link" | "text_only" | "stale_gold" | "build";
export const LINK_JA: Record<LinkKind, string> = {
  linked: "もう毎晩の組に居る", link: "もうある問題を毎晩の組に入れる", text_only: "道は同じ・文の中身だけの外れ＝文の試験（#2301）へ",
  stale_gold: "毎晩の組に居るが、正解がこの番の竹内さんの道を通さない＝正解を見直す", build: "問題が無い＝作る",
};
export type LinkPlan = { turn: number; kind: LinkKind; id: string | null; others: string[]; why: string };
/** 1番の行き先（純関数）。nightly＝毎晩の組に居る問題（表の行と足した問題の名簿） */
export function linkPlanOf(t: LinkTurn, spec: readonly LinkSpec[], nightly: ReadonlySet<string>): LinkPlan {
  const near = problemsOfTurn(t, spec), cover = near.filter((p) => fitsTurn(p, t.staff)), old = near.filter((p) => !cover.includes(p)).map((p) => p.id);
  const mk = (kind: LinkKind, id: string | null, why: string): LinkPlan => ({ turn: t.id, kind, id, others: near.map((p) => p.id).filter((x) => x !== id), why });
  const oldWhy = old.length ? `（${old.join("・")} は正解がこの番の竹内さんの道を通さない）` : "";
  const on = cover.find((p) => nightly.has(p.id));
  if (on) return mk("linked", on.id, `問題 ${on.id}`);
  // 道だけの問題では、文の中身だけの外れを「当たり」に数える＝結ばない
  if (sameRoute(t)) return mk("text_only", null, `AI もスタッフも ${t.ai.join("・")}`);
  if (cover.length) return mk("link", cover[0].id, `問題 ${cover[0].id}（正解 ${(cover[0].accept ?? []).join("|")}）`);
  const stale = near.find((p) => nightly.has(p.id) && p.watch === t.id);
  if (stale) return mk("stale_gold", stale.id, `問題 ${stale.id}（正解 ${(stale.accept ?? []).join("|")}・この番の道 ${t.staff.join("・")}）`);
  return mk("build", null, `この番の問題が無い${oldWhy}`);
}

/** 番 → 毎晩の組に居る問題（1番に2つ以上あれば全部）。正解が番の道を通さない問題は入れない */
export function nightlyProblemsOf(t: LinkTurn, spec: readonly LinkSpec[], nightly: ReadonlySet<string>): string[] {
  return problemsOfTurn(t, spec).filter((p) => nightly.has(p.id) && fitsTurn(p, t.staff)).map((p) => p.id);
}
