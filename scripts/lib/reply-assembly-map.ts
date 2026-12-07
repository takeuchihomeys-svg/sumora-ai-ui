// scripts/lib/reply-assembly-map.ts — 返信の組み立ての地図（葉と数え方・純関数・LLM/DB なし・2026-12-01 作業員A・統括役の頼み②）
//   竹内さん本人の返信を部品（受け・答え・約束・次の一手・寄り添い・締め）の並びにし、下書きと部品ごとに照らして「抜けた・余計・順番違い」を数える。
//   部品は今ある文の札（app/lib/compose-blueprint の tagSentence＝SQL の数えと同じ線）をまとめた物＝新しい読みは作らない。
//   葉＝場面 × 部品 × 外れの種類（抜け・余計・順番）。葉ごとの外れは層 writer の穴（gap-intake）として流し、細分化の案（gap-layer-subdivide）につなぐ。
//   型の表（L が明日出す地図の型）に合わせるのは明日。ここは葉と数え方の中身だけ
import { sentencesOf, tagSentence, type SentenceTag } from "../../app/lib/compose-blueprint";

export const REPLY_PARTS = ["受け", "答え", "約束", "次の一手", "寄り添い", "締め"] as const;
/** 細かい部品（AIX の文の2通目用・2026-12-01 統括役の頼み）: 次の一手を 訴求（物件を勧める）・誘い（内覧・申込）・問い に分ける */
//   2026-12-01 AIX の2通目を読んで: info は「事実」（物件の事実で推す文）・申込してお部屋を抑えるの文（札は promise）は「誘い」
export const FINE_PARTS = ["受け", "答え", "事実", "約束", "訴求", "誘い", "問い", "寄り添い", "締め"] as const;
export type ReplyPart = typeof REPLY_PARTS[number] | typeof FINE_PARTS[number];
/** 文の札 → 部品（list・other は部品にしない＝定型の行と読めない文） */
export const TAG_TO_PART: Readonly<Partial<Record<SentenceTag, ReplyPart>>> = {
  opener: "受け", greet: "受け", ack: "受け", thanks: "受け",
  info: "答え", decline: "答え",
  promise: "約束",
  ask: "次の一手", cta_viewing: "次の一手", cta_apply: "次の一手", appeal: "次の一手",
  support: "寄り添い",
  close: "締め",
};
export const TAG_TO_FINE_PART: Readonly<Partial<Record<SentenceTag, ReplyPart>>> = { ...TAG_TO_PART, info: "事実", appeal: "訴求", cta_viewing: "誘い", cta_apply: "誘い", ask: "問い" };
/** 細かい部品の1文（札が promise でも「お申込…抑えさせて」は申込の誘い） */
export function finePartOf(s: string): ReplyPart | undefined {
  const tag = tagSentence(s);
  if (tag === "promise" && /お申込|申込し/.test(s) && /抑え|押さえ/.test(s)) return "誘い";
  return TAG_TO_FINE_PART[tag];
}
/** 1つの文（または複数の通）の部品の並び（続く同じ部品は1つにまとめる）。fine＝細かい部品 */
export function partsOf(texts: string | ReadonlyArray<string>, o: { fine?: boolean } = {}): ReplyPart[] {

  const out: ReplyPart[] = [];
  for (const t of typeof texts === "string" ? [texts] : texts) {
    for (const s of sentencesOf(t)) { const p = o.fine ? finePartOf(s) : TAG_TO_PART[tagSentence(s)]; if (p && out[out.length - 1] !== p) out.push(p); }
  }
  return out;
}
export type AssemblyCompare = { staff: ReplyPart[]; draft: ReplyPart[]; missing: ReplyPart[]; extra: ReplyPart[]; orderOff: string[] };
/** 竹内さんの通と下書きを部品で照らす。順番違い＝両方にある部品の組で、前後が逆の組（"答え>受け"＝竹内さんは答えが先・下書きは受けが先） */
export function compareAssembly(staffTexts: string | ReadonlyArray<string>, draft: string, o: { fine?: boolean } = {}): AssemblyCompare {
  const staff = partsOf(staffTexts, o), dr = partsOf(draft, o);
  const sSet = new Set(staff), dSet = new Set(dr);
  const missing = [...sSet].filter((p) => !dSet.has(p));
  const extra = [...dSet].filter((p) => !sSet.has(p));
  const firstS = new Map<ReplyPart, number>(), firstD = new Map<ReplyPart, number>();
  staff.forEach((p, i) => { if (!firstS.has(p)) firstS.set(p, i); });
  dr.forEach((p, i) => { if (!firstD.has(p)) firstD.set(p, i); });
  const common = [...firstS.keys()].filter((p) => firstD.has(p));
  const orderOff: string[] = [];
  for (let i = 0; i < common.length; i++) for (let j = i + 1; j < common.length; j++) {
    const a = common[i], b = common[j]; // 竹内さんは a が先
    if (firstD.get(a)! > firstD.get(b)!) orderOff.push(`${a}>${b}`);
  }
  return { staff, draft: dr, missing, extra, orderOff };
}
export type AssemblyKind = "抜け" | "余計" | "順番";
/** 1番の葉（場面×部品×種類）。順番は「場面×順番×答え>受け」 */
export function assemblyLeaves(scene: string | null | undefined, c: AssemblyCompare): string[] {
  const sc = scene || "(場面なし)";
  return [...c.missing.map((p) => `${sc}×${p}×抜け`), ...c.extra.map((p) => `${sc}×${p}×余計`), ...c.orderOff.map((o) => `${sc}×順番×${o}`)];
}
export type AssemblyTally = {
  turns: number; perfect: number;
  /** 場面ごとの番の数と、竹内さんの文に部品があった番の数（抜けの割合の分母） */
  scenes: Record<string, { turns: number; has: Partial<Record<ReplyPart, number>>; draftHas: Partial<Record<ReplyPart, number>> }>;
  leaves: Record<string, number>;
};
export function tallyAssembly(rows: ReadonlyArray<{ scene: string | null | undefined; c: AssemblyCompare }>): AssemblyTally {
  const t: AssemblyTally = { turns: 0, perfect: 0, scenes: {}, leaves: {} };
  for (const r of rows) {
    if (!r.c.staff.length) continue; // 竹内さんの文が部品に読めない番は数えない
    t.turns++;
    const sc = r.scene || "(場面なし)";
    const s = (t.scenes[sc] ??= { turns: 0, has: {}, draftHas: {} }); s.turns++;
    for (const p of new Set(r.c.staff)) s.has[p] = (s.has[p] ?? 0) + 1;
    for (const p of new Set(r.c.draft)) s.draftHas[p] = (s.draftHas[p] ?? 0) + 1;
    const lv = assemblyLeaves(sc, r.c);
    if (!lv.length) t.perfect++;
    for (const k of lv) t.leaves[k] = (t.leaves[k] ?? 0) + 1;
  }
  return t;
}
export type AssemblyGap = { layer: "writer"; leaf: string; scene: string; part: string; kind: AssemblyKind; n: number; of: number; rate: number };
/** 葉ごとの外れを層 writer の穴の形に（gap-intake へ流す元）。of＝抜けは竹内さんに部品があった番・余計は下書きに部品があった番・順番は場面の番。minN 未満は出さない */
export function assemblyGaps(t: AssemblyTally, o: { minN?: number; minRate?: number } = {}): AssemblyGap[] {
  const minN = o.minN ?? 3, minRate = o.minRate ?? 0.2;
  const out: AssemblyGap[] = [];
  for (const [leaf, n] of Object.entries(t.leaves)) {
    const [scene, a, b] = leaf.split("×");
    const kind: AssemblyKind = a === "順番" ? "順番" : (b as AssemblyKind);
    const part = a === "順番" ? b : a;
    const s = t.scenes[scene]; if (!s) continue;
    const of = kind === "抜け" ? s.has[part as ReplyPart] ?? 0 : kind === "余計" ? s.draftHas[part as ReplyPart] ?? 0 : s.turns;
    if (!of || n < minN) continue;
    const rate = n / of; if (rate < minRate) continue;
    out.push({ layer: "writer", leaf, scene, part, kind, n, of, rate: Math.round(rate * 100) / 100 });
  }
  return out.sort((x, y) => y.n - x.n);
}
