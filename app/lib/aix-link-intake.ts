// app/lib/aix-link-intake.ts — AIX の連携の地図の⑤「統括につなぐ」の1: 入口の統括に、この場面で竹内さんが AIX で動いた割合と外れやすい段の1行（事実・決まりではない）
//   2026-12-02 作業員A（統括役の決め・竹内さん 11/25「AIX の中身と使う時を正確に・統括と連携」・#688）。
//   表 AIX_LINK_INTAKE_TABLE は静的（本番は読むだけ・DB を読まない）。晩の audit-aix-linkage が --intake-draft で表の案を書き、人が写す（推して足さない）。
//   スイッチ AIX_LINK_TO_INTAKE（既定 off・段階で読む・サーバーだけ）・印 material_marks.aix_link_intake（字数）。判断は上書きしない（P0 ca55d42b・9eb6aa9c）
import { stagedOn, STAGE_OFF } from "./switch-stage";

type Env = Record<string, string | undefined>;
export const aixLinkIntakeOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("AIX_LINK_TO_INTAKE", env, STAGE_OFF);

/** 1行の元（場面ごと）。n＝竹内さんの番の数・aix＝そのうち竹内さんが AIX の番・topAix＝一番多い AIX と数・miss＝AIX の番で地図が外れた一番多い段と数 */
export type AixLinkIntakeRow = { scene: string; n: number; aix: number; topAix: string; topAixN: number; miss: string | null; missN: number; source: string };

/** 表（晩の --intake-draft の案から写す・5番以上・竹内さんが AIX の番が半分以上の場面だけ）。今は空＝何も足さない */
export const AIX_LINK_INTAKE_TABLE: readonly AixLinkIntakeRow[] = [];

/** 今の場面の行（無ければ null） */
export function aixLinkIntakeRowOf(scene: string | null | undefined, table: readonly AixLinkIntakeRow[] = AIX_LINK_INTAKE_TABLE): AixLinkIntakeRow | null {
  if (!scene) return null;
  return table.find((r) => r.scene === scene) ?? null;
}
/** 入口の統括の材料の1行（行が無ければ ""） */
export function aixLinkIntakeLine(r: AixLinkIntakeRow | null): string {
  if (!r || !r.n) return "";
  const pct = (a: number) => Math.round((100 * a) / r.n);
  const miss = r.miss && r.missN ? `。この場面で地図が外れやすい段: 「${r.miss}」（${r.missN}番）` : "";
  return `【AIX の連携の地図（事実・決まりではない）】この場面の番では、竹内さんは ${r.n}番中 ${r.aix}番（${pct(r.aix)}%）で AIX を押した（一番多いのは ${r.topAix} ${r.topAixN}番）${miss}。返信か AIX かは、今の番を読んで決める（${r.source}）。`;
}

/** 晩の表の案を作る（純関数・audit-aix-linkage が使う）。turns は 場面・竹内さんの一手・地図の段 */
export function buildAixLinkIntakeRows(turns: ReadonlyArray<{ scene: string | null; takeuchi: string; stage: string }>, o: { minN?: number; minAixShare?: number; source?: string } = {}): AixLinkIntakeRow[] {
  const minN = o.minN ?? 5, minShare = o.minAixShare ?? 0.5;
  const by = new Map<string, Array<{ takeuchi: string; stage: string }>>();
  for (const t of turns) { if (!t.scene) continue; by.set(t.scene, [...(by.get(t.scene) ?? []), t]); }
  const out: AixLinkIntakeRow[] = [];
  for (const [scene, ts] of by) {
    if (ts.length < minN) continue;
    const ax = ts.filter((t) => /^AIX:/.test(t.takeuchi));
    if (ax.length / ts.length < minShare) continue;
    const cnt = (xs: string[]) => { const m: Record<string, number> = {}; for (const x of xs) m[x] = (m[x] ?? 0) + 1; return Object.entries(m).sort((a, b) => b[1] - a[1])[0] ?? null; };
    const top = cnt(ax.map((t) => t.takeuchi.replace(/^AIX:/, "")));
    // 「返信の番を AIX に」は竹内さんが返信の番の段＝AIX の番の外れに数えない（正解が「AIX:物件」の様な広い書き方だと地図が返信の番と読むため）
    const miss = cnt(ax.map((t) => t.stage).filter((s) => s !== "一致" && s !== "AIX の番でない" && !/返信の番を AIX に/.test(s)));
    out.push({ scene, n: ts.length, aix: ax.length, topAix: top?.[0] ?? "", topAixN: top?.[1] ?? 0, miss: miss?.[0] ?? null, missN: miss?.[1] ?? 0, source: o.source ?? "試験の写し（竹内さん本人の番の正解）" });
  }
  return out.sort((a, b) => b.n - a.n);
}
