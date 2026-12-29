// scripts/lib/near-opinion-use.ts — 入口の意見の「使う」の数え（台帳 #1832・柱2・純関数・DB/LLM なし）
//
// 2026-12-30 作業員W1（統括役 12/30 0時台「#1832: ① の段は閉じません…「使う」の数（判断の記録の意見の①とブレインの一手を並べる・LLM 0）を台本に
//   1行足してください。届いた 36番のうちブレインが外した 8番が、意見の①に従って外したのか（意見が誤らせた）を分けます。届いた番が 80 を越えたら測り直します」）。
//   ① 形: 繰り返し（上位2つの意見が届いた番ごと）→ 合流（1行）。② 前提: 一手は返信／AIX の2つ（staffFirstMove・brain_reply_mode と同じ粒）。
//     ブレインの答えが無い番は分母に入れない（別に数える）。ブレインが外した番は ①と同じ一手（①も外れ＝①に従って外した＝意見が誤らせた）か、
//     ①と違う一手（①は当たっていた＝意見を使わずに外した）のどちらか（2つの粒なので必ずどちらか）。
//   ④ 言い直し: 「意見の①とブレインの一手が同じだった番と違った番を数え、ブレインが外した番を、意見に従って外したか、意見に従わずに外したかに分ける」。
export type NearMove = "AIX" | "返信";
export type NearUseTurn = { op: NearMove; brain: NearMove | null; staff: NearMove };
export type NearUse = { n: number; noBrain: number; follow: number; followHit: number; followMiss: number; differ: number; differHit: number; differMiss: number };

export function nearOpinionUseOf(turns: ReadonlyArray<NearUseTurn>): NearUse {
  const u: NearUse = { n: 0, noBrain: 0, follow: 0, followHit: 0, followMiss: 0, differ: 0, differHit: 0, differMiss: 0 };
  for (const t of turns) {
    u.n++;
    if (!t.brain) { u.noBrain++; continue; }
    const hit = t.brain === t.staff;
    if (t.brain === t.op) { u.follow++; if (hit) u.followHit++; else u.followMiss++; }
    else { u.differ++; if (hit) u.differHit++; else u.differMiss++; }
  }
  return u;
}

/** 台本の1行（番が無い時は null＝出力を変えない） */
export function nearOpinionUseLine(u: NearUse): string | null {
  if (!u.n) return null;
  const d = u.n - u.noBrain;
  const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : "-");
  return `  使う（上位2つの番・判断の記録の意見の①とブレインの一手）: ①と同じ一手 ${u.follow}/${d}（${pct(u.follow, d)}）＝スタッフと同じ ${u.followHit}・外れ ${u.followMiss}（①に従って外した＝意見が誤らせた）／①と違う一手 ${u.differ}＝スタッフと同じ ${u.differHit}・外れ ${u.differMiss}（①は当たっていた＝意見を使わずに外した）${u.noBrain ? `・ブレインの答えなし ${u.noBrain}` : ""}`;
}
