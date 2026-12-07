// scripts/lib/gap-layer-subdivide.ts — 試験の外れを層（連携・統括・ブレイン・書き手）ごとに細分化する案（作業員A・2026-12-01・統括役の頼み）
//   L が外れを層に分ける仕組みを作る（gap-types）。A はその層ごとの「どこで落ちたか」の細分化の案をここに持つ。純関数・LLM なし・DB なし・案だけ。
//   層の決め方は L の型に合わせる: L の層の欄が入るまでは gap-types の cause から決める（material→連携・misread／aix_turn_as_reply→ブレイン・counting→数え方）。
//   連携の穴: どの材料が どの段（作る→届く→読まれる→判断に出る）で落ちたか（材料の印・入力の目録・判断の根拠の記録から呼ぶ側が段の有無を渡す）
//   統括の穴: 重点の選び（conductor-focus）・入口の統括の5つの判断（場面・担当・要る材料・やる事・迷い）・確認の順（CHECK_ORDER）・材料の優先（MATERIAL_PRIORITY）のどこか
//   ブレインの穴: 場面×駅×前の通 v4 で竹内さんの一手が割れる所（7割に届かない組＝決まりが要る所・決まる組＝材料の1行の当て先）
//   書き手の穴: 書き手の印（writerMarks）のうち、効くはずの印が出なかった所
import type { Gap, GapCause } from "./gap-types";
import type { GapTurn } from "./gap-subdivide";
import { aixLinkOf, type AixLinkTurn } from "./aix-linkage";
import { assemblyLeaves, type AssemblyCompare } from "./reply-assembly-map";

export type GapLayerKind = "連携" | "統括" | "ブレイン" | "書き手" | "数え方" | "AIX";
/** L の層の欄が無い間の決め方（cause から） */
/** 2026-12-01: L の層（exam-miss-layer・todo-old-1124 の 8d6e3c027）の cause（linkage／conductor／brain／writer）をそのまま層に。前からの cause は近い層へ */
export function layerOfCause(c: GapCause | "linkage" | "conductor" | "brain" | "writer" | "aix_link"): GapLayerKind | null {
  return c === "linkage" ? "連携" : c === "conductor" ? "統括" : c === "brain" ? "ブレイン" : c === "writer" ? "書き手" : c === "aix_link" ? "AIX"
    : c === "material" ? "連携" : c === "misread" || c === "aix_turn_as_reply" ? "ブレイン" : c === "counting" ? "数え方" : null;
}

// ── 連携 ──
export const LINK_STAGES = ["作る", "届く", "読まれる", "判断に出る"] as const;
export type LinkStage = typeof LINK_STAGES[number];
export type LinkEvidence = { material: string; made: boolean | null; delivered: boolean | null; read: boolean | null; decided: boolean | null };
const LINK_FIX: Record<LinkStage, string> = {
  作る: "作る側（材料の部品）が値を作っていない＝部品の条件・入力の写し（試験の写しに要る表）を直す",
  届く: "作った値がブレイン・統括の入力に入っていない＝配線（brain-core の材料の口・スイッチの親）を直す",
  読まれる: "入力に入ったが読まれていない＝材料の置き場所・優先（MATERIAL_PRIORITY・指示文の位置）を直す",
  判断に出る: "読まれたが判断に出ない＝材料の書き方（事実の1行の形・決まりとの食い違い）を直す",
};
/** 連携の葉: 段を順に見て、最初に落ちた段（どれも分からなければ null） */
export function linkLeafOf(e: LinkEvidence): { stage: LinkStage; fix: string } | null {
  const seq: Array<[LinkStage, boolean | null]> = [["作る", e.made], ["届く", e.delivered], ["読まれる", e.read], ["判断に出る", e.decided]];
  for (const [st, ok] of seq) { if (ok === false) return { stage: st, fix: `${e.material}: ${LINK_FIX[st]}` }; if (ok === null) return null; }
  return null;
}

// ── 統括 ──
export const CONDUCTOR_DECISIONS = ["場面", "担当", "要る材料", "やる事", "迷い"] as const;
export type ConductorDecision = typeof CONDUCTOR_DECISIONS[number];
export type ConductorEvidence = { focusOk?: boolean | null; decisions: Partial<Record<ConductorDecision, boolean | null>>; checkOrderOk?: boolean | null; priorityOk?: boolean | null };
export type ConductorLeaf = { where: ConductorDecision | "重点の選び" | "確認の順" | "材料の優先"; fix: string };
/** 統括の葉: 重点の選び（conductor-focus・竹内さんの P0 575a7cd5）→ 5つの判断（入口の統括の答えの欄）→ 確認の順 → 材料の優先 の順に、最初に外れた所 */
export function conductorLeafOf(e: ConductorEvidence): ConductorLeaf | null {
  if (e.focusOk === false) return { where: "重点の選び", fix: "この番の重点（conductor-focus の focus_read・近い竹内さんの番の重点）が竹内さんの番と違う＝重点の選び方・近い番の引き方を見る" };
  for (const d of CONDUCTOR_DECISIONS) if (e.decisions[d] === false) return { where: d, fix: `入口の統括の「${d}」の読みが竹内さんの番と違う＝入口の指示文・重みの表の当たり（conductor-intake）を見る` };
  if (e.checkOrderOk === false) return { where: "確認の順", fix: "確かめる順番（CHECK_ORDER・竹内さんの P0 7d6fe3eb）が番に合っていない＝確認の順の表を見る" };
  if (e.priorityOk === false) return { where: "材料の優先", fix: "まず見る材料（MATERIAL_PRIORITY）が竹内さんの一手の根拠と違う＝優先の選び方を見る" };
  return null;
}

// ── ブレイン ──
export type BrainTurn = GapTurn & { scene?: string | null };
export type BrainCell = { scene: string; station: string; ours: string; n: number; top: string; share: number; split: boolean };
/** ブレインの葉: 場面×駅×前の通 v4 の組ごとに竹内さんの一手を数え、割れる組（7割に届かない・minN 番以上）を先に並べる */
export function brainCellsOf(turns: readonly BrainTurn[], o: { minN?: number; decided?: number } = {}): BrainCell[] {
  const minN = o.minN ?? 5, dec = o.decided ?? 0.7;
  const g = new Map<string, BrainTurn[]>();
  for (const t of turns) { const k = [t.scene ?? "-", String(t.axes.station ?? "-"), String(t.axes.ours ?? "-")].join("|"); g.set(k, [...(g.get(k) ?? []), t]); }
  const out: BrainCell[] = [];
  for (const [k, ts] of g) {
    if (ts.length < minN) continue;
    const c = new Map<string, number>(); for (const t of ts) c.set(t.act, (c.get(t.act) ?? 0) + 1);
    const [top, n] = [...c.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
    const share = Math.round((n / ts.length) * 100) / 100;
    const [scene, station, ours] = k.split("|");
    out.push({ scene, station, ours, n: ts.length, top, share, split: share < dec });
  }
  return out.sort((a, b) => Number(b.split) - Number(a.split) || b.n - a.n);
}

// ── 書き手 ──
/** 書き手の葉: 効くはずの書き手の印（スイッチ→印）のうち、答案の writerMarks に出なかった物 */
export function writerLeafOf(expected: readonly string[], writerMarks: Readonly<Record<string, unknown>> | null | undefined): string[] {
  return expected.filter((m) => !(writerMarks && Number(writerMarks[m]) > 0));
}

// ── AIX ──
/** AIX の層の葉（2026-12-01 統括役の頼み・aix-linkage の段）: ブレイン→統括の指示書→AIX の統括→竹内さんの一手 のどこで食い違ったか */
export function aixLeafOf(t: AixLinkTurn): { stage: string; fix: string } | null {
  const v = aixLinkOf(t);
  if (v.stage === "一致" || v.stage === "AIX の番でない") return null;
  const fix = /統括は AIX と読んだ/.test(v.stage) ? "統括の指示書は AIX と読んだのにブレインに届いていない＝統括→ブレインの受け渡し（重点・形の1行）を見る"
    : /統括も返信と読んだ/.test(v.stage) ? "統括の重点も返信に寄った＝統括の重点の選び・AIX の使い方の表（#688）を見る"
    : /統括の読みなし/.test(v.stage) ? "統括の指示書が無い番＝指示書が作られる条件を見る"
    : /返信の番を AIX/.test(v.stage) ? "ブレインが AIX に寄った＝AIX と返信の境目（aix-boundary）・P0 ca55d42b を見る"
    : /合っていた/.test(v.stage) ? "AIX の統括は合っていたが判断に届いていない＝AIX_DESK_COMMAND の on（読み直しの口）を見る"
    : /動いていない/.test(v.stage) ? "AIX の統括が動いていない（ブレインが AIX と決めた番だけ動く）＝AIX の統括の入口を見る"
    : "AIX の統括も外れ＝AIX の統括の札（aix_desk_cards）と境目の表を見る";
  return { stage: v.stage + (v.pair ? `（境目 ${v.pair}）` : ""), fix };
}

// ── まとめ ──
export type LayerPlan = { layer: GapLayerKind | null; leaf: string | null; fix: string | null; cells?: BrainCell[] };
/** 穴1つの層ごとの案（層は L の欄が来るまで cause から） */
export function layerPlanOf(g: Pick<Gap, "cause">, ev: { layer?: GapLayerKind | null; link?: LinkEvidence; conductor?: ConductorEvidence; brainTurns?: readonly BrainTurn[]; writer?: { expected: readonly string[]; marks: Readonly<Record<string, unknown>> | null }; aix?: AixLinkTurn; assembly?: { scene: string | null; c: AssemblyCompare } }): LayerPlan {
  const layer = ev.layer ?? layerOfCause(g.cause);
  if (layer === "連携" && ev.link) { const l = linkLeafOf(ev.link); return { layer, leaf: l ? `${ev.link.material}・${l.stage}` : null, fix: l?.fix ?? null }; }
  if (layer === "統括" && ev.conductor) { const l = conductorLeafOf(ev.conductor); return { layer, leaf: l?.where ?? null, fix: l?.fix ?? null }; }
  if (layer === "ブレイン" && ev.brainTurns) {
    const cells = brainCellsOf(ev.brainTurns); const s = cells.find((c) => c.split);
    return { layer, leaf: s ? `${s.scene}×${s.station}×${s.ours}` : null, fix: s ? `竹内さんの一手が割れる（${s.top} ${Math.round(s.share * 100)}%・${s.n}番）＝竹内さんの決めが要る` : cells.length ? "割れる組は無い＝決まる組の材料の1行の当て先を見る" : null, cells };
  }
  if (layer === "AIX" && ev.aix) { const l = aixLeafOf(ev.aix); return { layer, leaf: l?.stage ?? null, fix: l?.fix ?? null }; }
  // 2026-12-01 作業員A（返信の組み立ての地図・統括役の頼み②）: 書き手の穴を 場面×部品×（抜け・余計・順番）の葉に。印の葉（writerLeafOf）より先に見る
  if (layer === "書き手" && ev.assembly) { const lv = assemblyLeaves(ev.assembly.scene, ev.assembly.c); if (lv.length) return { layer, leaf: lv.join("・"), fix: "竹内さんの返信の部品と下書きの部品が食い違う＝その場面の書き手の型（compose の型・writing-blueprint）の部品と順番を見る" }; }
  if (layer === "書き手" && ev.writer) { const miss = writerLeafOf(ev.writer.expected, ev.writer.marks); return { layer, leaf: miss.length ? miss.join("・") : null, fix: miss.length ? "効くはずの書き手の印が出ていない＝書き手の on の枝の条件か、材料が書き手に届いていない" : null }; }
  return { layer, leaf: null, fix: null };
}
