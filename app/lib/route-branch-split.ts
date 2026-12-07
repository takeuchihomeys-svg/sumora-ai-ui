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
/** owner＝竹内さんの決め（KB の id・日付）。ある行は実データの割合ではなく決めで立つ（n・share は数えた時の実データ・決めと向きが違ってもよい） */
/** 行ごとのスイッチ（名前を直書きで読む＝合わせの点検が段階で読む名前として数える・2026-12-02） */
const ROW_SWITCHES: Readonly<Record<string, (env?: Env) => boolean>> = { BRANCH_SPLIT_PREVAIX: (env) => stagedOn("BRANCH_SPLIT_PREVAIX", env, STAGE_OFF) };
const rowOn = (staged: string | undefined, env?: Env) => !staged || (ROW_SWITCHES[staged]?.(env) ?? false);
export type BranchSplit = { branch: string; ours?: OursKind; prevAix?: string; staged?: string; act: string; actJa: string; n: number; share: number; source: string; owner?: string };
/** 7割以上で決まった組だけ（gap-subdivide の decidedGroups から人が写す・推して足さない） */
export const BRANCH_SPLITS: readonly BranchSplit[] = [
  // 2026-12-02 作業員A（竹内さんの決め 12/02 2時ごろ・KB 633b5aa4）: 審査の相談で、こちらがまだ何も送っていない番はその場で答える返信（確認の約束にしない）。
  //   端末で竹内さんの番は 6中4 が確認の約束だったが、決めはこちら（実データの多数より竹内さんの決めを優先）
  { branch: "screening_concern", ours: "なし", act: "返信", actJa: "その場で答える返信（審査・保証会社の事を確認の約束にせず、その場で答える）", n: 6, share: 0.33, source: "端末で竹内さんの番 6番（その場で答えた 2・確認の約束 4）", owner: "竹内さんの決め 12/02（KB 633b5aa4）" },
  // 2026-12-02 作業員A（夜の読み night-a-1201・audit-branch-wide）: 本番でも 持ち込み×探す約束 → 約束の返信（端末で竹内さんの番 7番中6・86%）＝下の行と同じ向き（下は確認の約束）
  //   端末だけで数え直して外した（竹内さん待ち）: 審査の相談×前の通なし 4/6（67%）・条件変更×まだ AIX なし 2/3（n<5・前の 13/16 のうち 13 番は文の癖の書き手）
  { branch: "condition_change", prevAix: "property_recommendation", staged: "BRANCH_SPLIT_PREVAIX", act: "2段", actJa: "新しい条件で探す・確かめる約束の返信（すぐ物件の AIX にしない）", n: 47, share: 0.74, source: "本番の照らし（6/1 以降・端末で竹内さんと決まった番（staff_writer_source が device・group_speaker）だけ・night-a-1201 の数え直し 12/02）" },
  { branch: "brought_property", ours: "探す約束", act: "2段:check", actJa: "確認の約束を返信して、結果は AIX【物件確認した】", n: 7, share: 0.86, source: "試験の写し 11/30（scripts/gap-subdivide-branches.ts）" },
];

/** 今の番に当たる組（純関数）。分かれ道が開いていない・前の通の種類が合わない時は null */
export function branchSplitOf(branch: string | null | undefined, prevOursText: string | null | undefined, table: readonly BranchSplit[] = BRANCH_SPLITS, o: { prevAix?: string | null; env?: Env } = {}): BranchSplit | null {
  if (!branch) return null;
  const k = oursKindOf(prevOursText);
  // 前の通の行が先（今までの行）・直前の AIX の行は行ごとのスイッチが on の時だけ
  return table.find((s) => s.branch === branch && !!s.ours && s.ours === k && rowOn(s.staged, o.env))
    ?? table.find((s) => s.branch === branch && !!s.prevAix && s.prevAix === (o.prevAix ?? "なし") && rowOn(s.staged, o.env))
    ?? null;
}
/** 材料の1行（記録・決まりではない） */
export function branchSplitLine(s: BranchSplit | null): string {
  if (!s) return "";
  const cond = s.ours ? `こちらの前の通が「${s.ours}」` : `直前に送った AIX が「${s.prevAix === "なし" ? "まだ無い" : s.prevAix}」`;
  // 2026-12-02 作業員A: 竹内さんの決めの行は割合でなく決めとして言う（決めるのはブレイン・AIX と返信の分け方の決まりより下）
  if (s.owner) return `\n【分かれ道の中の分け（${s.owner}）】この分かれ道で、${cond}だった番は、${s.actJa}。今の番を読んで決めるのはあなた。`;
  return `\n【分かれ道の中の分け（記録・決まりではない）】この分かれ道で、${cond}だった番では、竹内さんは ${s.actJa}（${s.n}番中 ${Math.round(s.share * s.n)}・${Math.round(s.share * 100)}%・${s.source}）。どう返すかはあなたが会話を読んで決める。`;
}
