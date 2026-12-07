// scripts/lib/mechanism-candidates.ts — 新しい仕組みの候補の貯め口（作業員D・2026-12-01・統括役の頼み・純関数・LLM/DB なし）
//   竹内さん 12/01「今ある土台やブレイン、仕組から更に強化できるように徹底的に強化していく仕組みを見つけて行っていく」。
//   元（どれも晩の置き場のファイル）: ①効いた型の横展開（fix-pattern-spread.json）②輪の表の「無い」「手」の段（loop-table.json）
//     ③付く先の無い穴→新しい土台・地図の案（gap-intake.json の unplaced）④毎週の外の調べ（mechanism-scout-<日>.md の「- 」の行）
//   候補ごとに 何を直すか・効く層／分野・効きの見込み・費用・竹内さんの決めが要るか を1行に。朝の1枚に上位3。
//   採った物は台帳へ（統括役が決める）・採らない物は理由つきで決め済みの表（mechanism-candidates-decided.json）に残し、同じ候補を二度出さない。
export type MechCandidate = { key: string; from: "横展開" | "輪の表" | "新しい土台・地図" | "外の調べ"; what: string; layer: string; gain: string; score: number; cost: string; needsOwner: boolean };
/** 扱い（2026-12-02 統括役の頼み・4つ）: 作った（どこで・スイッチ名）／作らない（理由）／竹内さん待ち／未定。表に無い候補は「未定」 */
export type MechState = "作った" | "作らない" | "竹内さん待ち" | "未定";
export const MECH_STATES: readonly MechState[] = ["作った", "作らない", "竹内さん待ち", "未定"];
export type MechDecision = { state?: MechState; where?: string; switchName?: string; reason?: string; note?: string; at: string; by: string; ledgerId?: number | null;
  /** 前の形（採る／採らない）。読む時に 作った／作らない に読み替える */ decision?: "採る" | "採らない" };
export const stateOf = (d: MechDecision | undefined): MechState => (!d ? "未定" : d.state ?? (d.decision === "採る" ? "作った" : d.decision === "採らない" ? "作らない" : "未定"));
/** 表の1行（統括役・竹内さんが読む形） */
export function decisionLine(what: string, d: MechDecision | undefined): string {
  const s = stateOf(d);
  const tail = s === "作った" ? `（${[d?.where, d?.switchName].filter(Boolean).join("・") || "どこで—"}）` : s === "作らない" ? `（${d?.reason || "理由—"}）` : d?.note ? `（${d.note}）` : "";
  return `${s}${tail}｜${what}`;
}
/** 表の手の行（候補の元に出ない、もう作った仕組み・竹内さん待ちの事。repo の scripts/lib/mechanism-decisions.json に置く） */
export type MechSeed = { from: string; what: string } & MechDecision;
export function decisionsOf(seed: readonly MechSeed[], cache: Readonly<Record<string, MechDecision>>): Record<string, MechDecision & { what?: string; from?: string }> {
  const out: Record<string, MechDecision & { what?: string; from?: string }> = {};
  for (const s of seed) out[mechKeyOf(s.from, s.what)] = { ...s };
  for (const [k, v] of Object.entries(cache)) out[k] = { ...(out[k] ?? {}), ...v }; // 晩の置き場の決め（CLI で書いた物）が後
  return out;
}
const norm = (s: string) => s.normalize("NFKC").replace(/\s+/g, "").slice(0, 80);
export const mechKeyOf = (from: string, what: string) => `${from}|${norm(what)}`;
const C = (from: MechCandidate["from"], what: string, o: Omit<MechCandidate, "key" | "from" | "what">): MechCandidate => ({ key: mechKeyOf(from, what), from, what, ...o });

type Spread = { candidates?: Array<{ pattern: string; axis: string; station: string; n: number; base: number; split: number; gain: number }>; patterns?: Array<{ id: string; layer: string }> };
type Loop = { cells?: Array<{ domain: string; stage: string; state: string; scripts: string[] }> };
type Intake = { unplaced?: { items?: Array<{ name: string; n: number; top: string; share: number; needsOwner: boolean; why?: string }> } };
const STAGE_JA: Record<string, string> = { find: "①見つける", subdivide: "②細分化の案", foundation: "③土台", link: "④つなぎ", close: "⑤閉じる" };

export function candidatesOf(src: { spread?: Spread | null; loop?: Loop | null; intake?: Intake | null; scoutMd?: string | null; axisJa?: Record<string, string> }): MechCandidate[] {
  const out: MechCandidate[] = [];
  const layerOf = new Map((src.spread?.patterns ?? []).map((p) => [p.id, p.layer]));
  for (const c of src.spread?.candidates ?? []) {
    const ax = src.axisJa?.[c.axis] ?? c.axis;
    out.push(C("横展開", `${c.station} で「${ax}」で分けた事実の1行（型 ${c.pattern}）`, { layer: `${layerOf.get(c.pattern) ?? "ブレインの材料"}・地図 ${c.station}`, gain: `試験の写しの一致 ${Math.round(c.base * 100)}→${Math.round(c.split * 100)}%（${c.n}問）`, score: c.gain * 100 * Math.sqrt(c.n), cost: "費用0（決まった計算の1行・既定 off・試験 約$0.5）", needsOwner: false }));
  }
  for (const x of src.loop?.cells ?? []) if (x.state !== "自動")
    out.push(C("輪の表", `輪の表 ${x.domain}${STAGE_JA[x.stage] ?? x.stage} を${x.state === "無い" ? "作る" : "晩の仕事に入れる"}${x.scripts.length ? `（${x.scripts.join("・")}）` : ""}`, { layer: `分野 ${x.domain}`, gain: "輪の段が回る（効きは数えてから）", score: x.state === "無い" ? 15 : 10, cost: x.state === "無い" ? "台本1つ（費用0）" : "晩の仕事に1行（費用0）", needsOwner: false }));
  for (const u of src.intake?.unplaced?.items ?? [])
    out.push(C("新しい土台・地図", `新しい土台・地図の葉: ${u.name}`, { layer: "土台・地図", gain: `竹内さんの一手 ${u.top} ${Math.round(u.share * 100)}%（${u.n}番）`, score: Math.max(0, u.share - 0.5) * 100 * Math.sqrt(u.n) * 0.5, /* 7割で決まる組の「半々より上」の分だけ・横展開の上がりと同じ物差しに寄せる */ cost: "土台の行＋部品（費用0〜試験 約$0.5）", needsOwner: u.needsOwner }));
  for (const l of (src.scoutMd ?? "").split("\n")) {
    const m = /^\s*[-*]\s+(.{6,200})$/.exec(l); if (!m) continue;
    const t = m[1].trim();
    const f = (k: string) => new RegExp(`${k}[:：]\\s*([^｜|]+)`).exec(t)?.[1]?.trim() ?? "";
    out.push(C("外の調べ", t.split(/[｜|]/)[0].trim(), { layer: f("層") || f("分野") || "—", gain: f("効き") || "（見込み無し）", score: 5, cost: f("費用") || "（未見積り）", needsOwner: /決め[:：]\s*要る|竹内さんの決めが要る/.test(t) }));
  }
  return out;
}
/** 朝に出す候補＝扱いが「未定」の物（作った・作らない・竹内さん待ちを外す）。点の高い順・重なりは1つ */
export function openCandidates(cs: readonly MechCandidate[], decided: Readonly<Record<string, MechDecision>>): MechCandidate[] {
  const seen = new Set<string>();
  return cs.filter((c) => stateOf(decided[c.key]) === "未定" && !seen.has(c.key) && seen.add(c.key)).sort((a, b) => b.score - a.score);
}
/** 竹内さん待ちの行（候補に出た物＋表の手の行） */
export function waitingOwner(decided: Readonly<Record<string, MechDecision & { what?: string }>>, cs: readonly MechCandidate[]): string[] {
  const byKey = new Map(cs.map((c) => [c.key, c.what]));
  return Object.entries(decided).filter(([, d]) => stateOf(d) === "竹内さん待ち").map(([k, d]) => `${byKey.get(k) ?? d.what ?? k}${d.note ? `（${d.note}）` : ""}`);
}
/** 毎晩の出直しを見分ける: 初めて見た日の表（key → 日）を更新し、今日初めての候補の数を返す（純関数） */
export function seenUpdate(seen: Readonly<Record<string, string>>, cs: readonly MechCandidate[], day: string): { seen: Record<string, string>; fresh: number } {
  const out = { ...seen }; let fresh = 0;
  for (const c of cs) if (!out[c.key]) { out[c.key] = day; fresh++; }
  return { seen: out, fresh };
}
export function mechLine(c: MechCandidate): string {
  return `${c.what}｜効く所: ${c.layer}｜見込み: ${c.gain}｜費用: ${c.cost}｜竹内さんの決め: ${c.needsOwner ? "要る" : "要らない"}｜元: ${c.from}`;
}
/** 朝の1枚（未定と竹内さん待ちだけ・2026-12-02 統括役の決め）。decidedN は作った・作らないの数（数だけ） */
export function mechMorningLine(open: readonly MechCandidate[], decidedN: number, waiting: readonly string[] = [], fresh = 0): string {
  const u = open.length ? `未定 ${open.length}${fresh ? `（今日初めて ${fresh}）` : ""}: ${open.slice(0, 3).map((c, i) => `${i + 1}) ${c.what}（${c.gain}）`).join("／")}` : "未定 0";
  const w = waiting.length ? `｜竹内さん待ち ${waiting.length}: ${waiting.slice(0, 3).join("／")}` : "｜竹内さん待ち 0";
  return `- 新しい仕組みの候補（作った・作らない ${decidedN} は出さない）${u}${w}`;
}
