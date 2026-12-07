// scripts/lib/deploy-watch.ts — 出しの見張りの1行（純関数・作業員L・2026-12-02）
//   12/02 の見つけ: 本番は 11/28 22:03（c982eb7b9）から 12/01 21:00 まで出し直されず、11/30 に main に入った直し（端末の書き手）が本番に無いまま、
//   見張りが3日分を古い版で付けていた。本番の一番新しい出しが READY か・main の先頭か・main より遅れているなら何時間かを毎晩1行で見る。
//   線: main にあって本番に無い一番古いコミットが 24時間を超えたら ⚠（9〜22時の出しはまとめる決まり＝1日1回の出しより短い線にしない）
export type ProdDeploy = { state: string; sha: string | null; createdAt: number };
export const DEPLOY_LAG_WARN_H = 24;

export function deployWatchLine(i: { prod: ProdDeploy | null; mainSha: string | null; behind: number | null; oldestUndeployedAt: number | null; nowMs: number }): { warn: boolean; line: string } {
  const s7 = (s: string | null | undefined) => (s ? s.slice(0, 7) : "?");
  const jst = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(5, 16).replace("T", " ");
  if (!i.prod) return { warn: true, line: "- ⚠ 本番の出しを読めない（vercel ls --prod）" };
  if (i.prod.state !== "READY") return { warn: true, line: `- ⚠ 本番の一番新しい出しが ${i.prod.state}（${s7(i.prod.sha)}・${jst(i.prod.createdAt)}）` };
  if (!i.mainSha || i.behind == null) return { warn: false, line: `- 本番の出し: READY（${s7(i.prod.sha)}・${jst(i.prod.createdAt)}）・main と比べられない` };
  if (i.behind === 0) return { warn: false, line: `- 本番の出し: READY・main の先頭（${s7(i.prod.sha)}・${jst(i.prod.createdAt)}）` };
  const lagH = i.oldestUndeployedAt != null ? Math.round((i.nowMs - i.oldestUndeployedAt) / 3_600_000) : null;
  const warn = lagH != null && lagH > DEPLOY_LAG_WARN_H;
  return { warn, line: `- ${warn ? "⚠ " : ""}本番の出しが main より ${i.behind}コミット遅れ${lagH != null ? `・一番古い未出しは ${lagH}時間前` : ""}（本番 ${s7(i.prod.sha)}・${jst(i.prod.createdAt)}／main ${s7(i.mainSha)}）` };
}
