// app/lib/route-branch-split.ts — 申込までの地図の分かれ道を、こちらの前の通の種類（v4）で分けた時の竹内さん本人の一手（記録の1行・#752・2026-11-30 作業員A）
//
// 統括役の決め 11/30: gap-subdivide で 7割以上で決まる組が出た分かれ道だけ、その組を材料の1行（記録・決まりではない）にする。
//   今は 分:持ち込み（brought_property）× 前の通が 探す約束 → 確認の約束を返信して→物件確認した（2段:check）が 7番中6（86%・試験の写し・11/30）。
//   本番の6/1 以降の番（今夜の audit-branch-wide）で同じ組が7割に届くかを確かめてから on を決める（表の n・割合は出所ごと持つ）。
//   BRANCH_SPLIT_LINE（段階で読む・既定 off）・印 material_marks.branch_split。off は1文字も変えない。サーバーだけで読む
import { stagedOn, STAGE_OFF } from "./switch-stage";
import { oursKindOf, type OursKind } from "./aix-usage-context";

type Env = Record<string, string | undefined>;
export const branchSplitLineOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("BRANCH_SPLIT_LINE", env, STAGE_OFF);

/** 2026-12-02 作業員A: ours か prevAix（直前の AIX・"なし" を含む）のどちらかで分けた行。staged＝行ごとの段階のスイッチ（無ければ BRANCH_SPLIT_LINE だけ） */
export type BranchSplit = { branch: string; ours?: OursKind; prevAix?: string; staged?: string; act: string; actJa: string; n: number; share: number; source: string };
/** 7割以上で決まった組だけ（gap-subdivide の decidedGroups から人が写す・推して足さない） */
export const BRANCH_SPLITS: readonly BranchSplit[] = [
  // 2026-12-02 作業員A（夜の読み night-a-1201・audit-branch-wide）: 本番でも 持ち込み×探す約束 → 約束の返信 9番中8（89%）＝下の行と同じ向き（下は確認の約束）
  { branch: "screening_concern", ours: "なし", act: "2段", actJa: "約束の返信（確かめる・ご案内する）", n: 7, share: 0.71, source: "本番の照らし（6/1 以降・竹内さん本人の番・night-a-1201）" },
  { branch: "condition_change", prevAix: "property_recommendation", staged: "BRANCH_SPLIT_PREVAIX", act: "2段", actJa: "新しい条件で探す・確かめる約束の返信（すぐ物件の AIX にしない）", n: 49, share: 0.73, source: "本番の照らし（6/1 以降・竹内さん本人の番・night-a-1201）" },
  { branch: "condition_change", prevAix: "なし", staged: "BRANCH_SPLIT_PREVAIX", act: "2段", actJa: "新しい条件で探す約束の返信", n: 16, share: 0.81, source: "本番の照らし（6/1 以降・竹内さん本人の番・night-a-1201）" },
  { branch: "brought_property", ours: "探す約束", act: "2段:check", actJa: "確認の約束を返信して、結果は AIX【物件確認した】", n: 7, share: 0.86, source: "試験の写し 11/30（scripts/gap-subdivide-branches.ts）" },
];

/** 今の番に当たる組（純関数）。分かれ道が開いていない・前の通の種類が合わない時は null */
export function branchSplitOf(branch: string | null | undefined, prevOursText: string | null | undefined, table: readonly BranchSplit[] = BRANCH_SPLITS, o: { prevAix?: string | null; env?: Env } = {}): BranchSplit | null {
  if (!branch) return null;
  const k = oursKindOf(prevOursText);
  // 前の通の行が先（今までの行）・直前の AIX の行は行ごとのスイッチが on の時だけ
  return table.find((s) => s.branch === branch && !!s.ours && s.ours === k && (!s.staged || stagedOn(s.staged, o.env, STAGE_OFF)))
    ?? table.find((s) => s.branch === branch && !!s.prevAix && s.prevAix === (o.prevAix ?? "なし") && (!s.staged || stagedOn(s.staged, o.env, STAGE_OFF)))
    ?? null;
}
/** 材料の1行（記録・決まりではない） */
export function branchSplitLine(s: BranchSplit | null): string {
  if (!s) return "";
  const cond = s.ours ? `こちらの前の通が「${s.ours}」` : `直前に送った AIX が「${s.prevAix === "なし" ? "まだ無い" : s.prevAix}」`;
  return `\n【分かれ道の中の分け（記録・決まりではない）】この分かれ道で、${cond}だった番では、竹内さんは ${s.actJa}（${s.n}番中 ${Math.round(s.share * s.n)}・${Math.round(s.share * 100)}%・${s.source}）。どう返すかはあなたが会話を読んで決める。`;
}
