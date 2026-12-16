// app/lib/watch-first-move.ts
// 見張り（line_watch_turns）の「この番の最初の一手」の物差し（記録だけ・決定論・LLM なし）。
//
// 2026-12-16 W2（統括役の決め・KB 1c850ca2）: 返信か AIX かの外れ 75番を読むと、24番は「スタッフはこの番では約束の文を送り
//   （ブレインの返信と同じ）、結果の AIX は1〜11時間後」だった。今の判定は窓（次のお客様の発言まで・無ければ24時間）の中の AIX を
//   全部この番に付けるので、後段の AIX がこの番の正解に数えられる。
//   → 今の数え方は残し、並べて「その番の次のお客様の通より前の、スタッフの最初の送信」が文か AIX かで数える欄を verdict_detail.first_move に足す。
//   列は足さない（verdict_detail の中だけ）。スイッチ WATCH_FIRST_MOVE（既定 off）。
//
// 線:
//   ・最初の文＝窓の texts の最初（AIX の文でないスタッフの文）
//   ・最初の AIX＝窓の presses（押した時刻）と aixTexts（AIX の文の時刻）の早い方
//   ・AIX の押した時刻は送信より少し前になるので、AIX が文より 60秒以内の後でも「同じ時」とみなし AIX を先にする（AIX の後に文を足す送り方）
//   ・窓に何も無い → none（数えない）
import { stagedOn } from "./switch-stage";
import type { StaffWindow } from "./line-watch-judge";

export const FIRST_MOVE_V = "fm1-2026-12-16";
const SAME_MS = 60_000;

export type FirstMove = {
  v: string;
  /** スタッフの最初の一手 */
  kind: "text" | "aix" | "none";
  at: string | null;
  /** 最初の一手が AIX の時の種類（押した記録が窓に無ければ null） */
  aix_type: string | null;
  /** ブレインの道 */
  brain: "AIX" | "返信";
  /** 道（返信／AIX）が最初の一手と合うか（none は null） */
  path_match: boolean | null;
  /** AIX 同士の時、種類まで同じか（それ以外は null） */
  type_match: boolean | null;
  /** 今の数え方（窓の中に AIX が1つでもあれば AIX）と道が変わったか */
  differs_from_window: boolean;
};

export function watchFirstMoveOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return stagedOn("WATCH_FIRST_MOVE", env);
}

type WindowLike = Pick<StaffWindow, "texts" | "presses"> & { aixTexts?: StaffWindow["aixTexts"] };

const P = (s: string) => Date.parse(s);

/** この番の最初の一手（純関数）。brainAction が空・null なら返信 */
export function firstMoveOf(w: WindowLike, brainAction: string | null | undefined): FirstMove {
  const brain: "AIX" | "返信" = brainAction ? "AIX" : "返信";
  const firstText = [...w.texts].sort((a, b) => P(a.at) - P(b.at))[0] ?? null;
  const pressSorted = [...w.presses].sort((a, b) => P(a.at) - P(b.at));
  const aixTextSorted = [...(w.aixTexts ?? [])].sort((a, b) => P(a.at) - P(b.at));
  const aixAts = [pressSorted[0]?.at, aixTextSorted[0]?.at].filter((x): x is string => !!x);
  const firstAixAt = aixAts.length ? aixAts.reduce((a, b) => (P(a) <= P(b) ? a : b)) : null;
  const windowPath: "AIX" | "返信" | null = w.presses.length || (w.aixTexts?.length ?? 0) ? "AIX" : w.texts.length ? "返信" : null;

  let kind: FirstMove["kind"] = "none";
  let at: string | null = null;
  if (firstText && firstAixAt) {
    if (P(firstAixAt) <= P(firstText.at) + SAME_MS) { kind = "aix"; at = firstAixAt; } else { kind = "text"; at = firstText.at; }
  } else if (firstAixAt) { kind = "aix"; at = firstAixAt; }
  else if (firstText) { kind = "text"; at = firstText.at; }

  // 最初の AIX の種類: 最初の一手の時刻から 5分以内の最初の押下（AIX の文だけで押下が窓に無い時は null）
  const aix_type = kind === "aix" ? (pressSorted.find((p) => Math.abs(P(p.at) - P(at!)) <= 5 * 60_000)?.aix_type ?? pressSorted[0]?.aix_type ?? null) : null;
  const movePath: "AIX" | "返信" | null = kind === "aix" ? "AIX" : kind === "text" ? "返信" : null;
  return {
    v: FIRST_MOVE_V,
    kind, at, aix_type, brain,
    path_match: movePath ? movePath === brain : null,
    type_match: kind === "aix" && brainAction ? (aix_type ? aix_type === brainAction : null) : null,
    differs_from_window: movePath !== windowPath,
  };
}
