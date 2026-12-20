// scripts/lib/subdivide-leaves.ts — 細かくできる葉（純関数・LLM なし・DB なし・2026-12-07 作業員L 2代目）
//   竹内さん 12/06 23時ごろ「細かくしていく・見つかったら細かくできるように仕組化・細かくできる部分は細かくできていくように仕組化」（統括役の頼み）。
//   今ある穴の集め口（gap-intake）に足りない口を3つ足す（作り直さない）:
//     ① 本番の外れ: line_watch_turns の verdict different／partial を、地図の木と同じ葉（駅 > 細かい状態 > お客様の次の通）で数える
//        （葉は竹内さんの番の照らし route-progress の node／branch／sub1。line_watch の番は「お客様の最後の通の後、24時間以内の一番近い照らしの番」に結ぶ）
//     ② 影の比べで遠のいた直し: shadow_brain_runs（error なし・marked・differs）を A の shadowVerdictOf でそのまま数える（provider ごと・7日）
//     ③ 割れ: A の brainCellsOf（gap-layer-subdivide.ts）を、線を引数で渡して使う（中身は変えない）
//   細かくできる葉＝同じ葉で外れ 3件以上 かつ スタッフの実際の一手が 2種類以上に割れている葉。割れ方の案は DeepSeek（伏せて渡す）→ 台帳と owner_questions へ。
import type { Gap } from "./gap-types";
import { brainCellsOf, type BrainTurn } from "./gap-layer-subdivide";
import { shadowVerdictOf, type ShadowRunLite } from "../../app/lib/brain-shadow";

type G0 = Omit<Gap, "key">;
export const SUBDIVIDE_LINES = { minMiss: 3, minKinds: 2, joinHours: 24 } as const;
/** 台帳の行の題の頭（同じ葉の案を重ねない鍵）。origin は今の決まり（work_items_origin_chk）にある found_gap（subdivide を足すなら DDL・統括役の決め） */
export const SUBDIVIDE_TITLE_HEAD = "細分化: ";
export const SUBDIVIDE_ORIGIN = "found_gap";
export const MISS_VERDICTS: ReadonlySet<string> = new Set(["different", "partial"]);

export type RouteRowLite = { conv: string; at: string; node: string | null; branch?: string | null; sub1?: string | null; act: string };
export type LwRowLite = { conv: string; customer_last_at: string | null; verdict: string | null };
export type LeafTurn = { conv: string; at: string; leaf: string; verdict: string; act: string };

/** 葉の鍵（地図の木と同じ「 > 」でつなぐ形）。駅が無い番は葉にしない */
export function leafKeyOf(r: Pick<RouteRowLite, "node" | "branch" | "sub1">): string | null {
  if (!r.node) return null;
  return [r.node, r.branch, r.sub1].filter((x): x is string => !!x).join(" > ");
}

/** line_watch の番を照らしの番に結ぶ（同じ会話の頭8字・お客様の最後の通の時刻以後 24時間以内の一番近い番） */
export function joinLeafTurns(lw: ReadonlyArray<LwRowLite>, rp: ReadonlyArray<RouteRowLite>, hours: number = SUBDIVIDE_LINES.joinHours): LeafTurn[] {
  const byConv = new Map<string, RouteRowLite[]>();
  for (const r of rp) { const k = r.conv.slice(0, 8); const a = byConv.get(k) ?? []; a.push(r); byConv.set(k, a); }
  for (const a of byConv.values()) a.sort((x, y) => x.at.localeCompare(y.at));
  const out: LeafTurn[] = [];
  for (const t of lw) {
    if (!t.customer_last_at || !t.verdict) continue;
    const t0 = Date.parse(t.customer_last_at);
    const r = (byConv.get(t.conv.slice(0, 8)) ?? []).find((x) => { const d = Date.parse(x.at) - t0; return d >= 0 && d <= hours * 3_600_000; });
    const leaf = r ? leafKeyOf(r) : null;
    if (!r || !leaf) continue;
    out.push({ conv: t.conv.slice(0, 8), at: t.customer_last_at, leaf, verdict: t.verdict, act: r.act });
  }
  return out;
}

export type ReadyLeaf = { leaf: string; n: number; miss: number; kinds: number; top: string; share: number; convs: string[]; samples: Array<{ conv: string; at: string }> };

/** 葉ごとの外れの数と一手の割れ（割れは A の brainCellsOf を線 decided=1＝一番多い一手が全部でない＝2種類以上 で使う） */
export function leafStatsOf(turns: ReadonlyArray<LeafTurn>): ReadyLeaf[] {
  const bt: BrainTurn[] = turns.map((t) => ({ conv: t.conv, act: t.act, axes: { station: t.leaf, ours: "-" }, scene: "-" }) as BrainTurn);
  const cells = new Map(brainCellsOf(bt, { minN: 1, decided: 1 }).map((c) => [c.station, c]));
  const by = new Map<string, LeafTurn[]>();
  for (const t of turns) { const a = by.get(t.leaf) ?? []; a.push(t); by.set(t.leaf, a); }
  const out: ReadyLeaf[] = [];
  for (const [leaf, ts] of by) {
    const c = cells.get(leaf);
    const misses = ts.filter((t) => MISS_VERDICTS.has(t.verdict));
    out.push({ leaf, n: ts.length, miss: misses.length, kinds: new Set(ts.map((t) => t.act)).size, top: c?.top ?? ts[0].act, share: c?.share ?? 1,
      convs: [...new Set(misses.map((t) => t.conv))].slice(0, 5), samples: misses.slice(0, 5).map((t) => ({ conv: t.conv, at: t.at })) });
  }
  return out.sort((a, b) => b.miss - a.miss || a.leaf.localeCompare(b.leaf));
}
/** 細かくできる葉（外れ 3件以上・一手 2種類以上） */
export const isSubdivideReady = (l: Pick<ReadyLeaf, "miss" | "kinds">): boolean => l.miss >= SUBDIVIDE_LINES.minMiss && l.kinds >= SUBDIVIDE_LINES.minKinds;

/** ① 本番の外れの穴（葉ごと・外れのある葉だけ）。細かくできる葉は what に印を付ける（鍵が別になる＝印の有無で数が二重にならないよう、同じ葉は1つだけ） */
export function gapsFromLeafMisses(leaves: ReadonlyArray<ReadyLeaf>, day: string): G0[] {
  return leaves.filter((l) => l.miss > 0).map((l) => ({
    source: "line_watch_miss" as const, foundation: null, scene: null, station: l.leaf.split(" > ")[0], cause: "misread" as const,
    what: `${isSubdivideReady(l) ? "細かくできる葉" : "本番の外れ"} ${l.leaf}`.slice(0, 60), count: l.miss, convs: l.convs, examIds: [], firstSeen: day, lastSeen: day, samples: l.samples,
  }));
}

/** ② 影の比べで遠のいた直し（A の shadowVerdictOf をそのまま・error なし・marked・differs の行だけ・provider は混ぜない） */
export function gapsFromShadowFarther(rows: ReadonlyArray<ShadowRunLite & { marked?: boolean | null; error?: string | null }>, day: string, nowMs: number = Date.now()): G0[] {
  const ok = rows.filter((r) => r.marked !== false && !r.error && r.differs);
  return shadowVerdictOf(ok, nowMs).filter((v) => v.farther > 0).map((v) => ({
    source: "shadow_farther" as const, foundation: null, scene: null, cause: "unknown" as const, what: `影で遠のいた ${v.switch_name}（${v.provider}）`,
    count: v.farther, convs: [], examIds: [], firstSeen: day, lastSeen: day, fixSwitch: v.switch_name,
  }));
}

/** 今週分けた葉（台帳の題の頭「細分化: 」・直しまで進んだ段・7日） */
export function subdivideDoneWeekOf(rows: ReadonlyArray<{ title: string | null; stage: string | null; updated_at: string | null }>, nowMs: number = Date.now()): number {
  const since = nowMs - 7 * 86_400_000;
  const done = new Set(["built_off", "testing", "passed", "on", "done"]);
  return rows.filter((r) => (r.title ?? "").startsWith(SUBDIVIDE_TITLE_HEAD) && done.has(String(r.stage)) && r.updated_at && Date.parse(r.updated_at) >= since).length;
}
/** 朝の1枚の1行 */
export function subdivideMorningLine(ready: number, doneWeek: number): string {
  return `### 芯: 細かくできる葉 ${ready} 件・今週分けた葉 ${doneWeek} 件（外れ ${SUBDIVIDE_LINES.minMiss}件以上・一手 ${SUBDIVIDE_LINES.minKinds}種類以上の葉）`;
}

// ─── 割れ方の案（DeepSeek・伏せて渡す・試験と同じ）────────────────────────────────────────────────
export type SubdivideSample = { act: string; customer: string; staff: string };
/** 案を頼む文（純関数）。customer／staff は呼ぶ側で伏せた物（名前・電話・住所・物件名）だけを渡す */
export function subdividePromptOf(leaf: string, samples: ReadonlyArray<SubdivideSample>): string {
  const ex = samples.slice(0, 8).map((s, i) => `例${i + 1}［スタッフの一手: ${s.act}］\nお客様: ${s.customer.slice(0, 300)}\nスタッフ: ${s.staff.slice(0, 300)}`).join("\n\n");
  return [
    `不動産仲介の LINE 対応で、同じ場面「${leaf}」なのに、スタッフの次の一手が分かれています。`,
    "下の例を読み、どの材料・どの言葉で一手が分かれるかを、場面を細かく分ける案として JSON だけで答えてください。",
    '形: {"splits":[{"name":"分けた後の場面の名前","when":"どの材料・言葉がある時","act":"その時のスタッフの一手"}],"needs_owner":true か false,"owner_question":"竹内さんに決めてもらう問い（needs_owner が true の時だけ・無ければ空）"}',
    "材料から決められない分かれ（人の好み・その時の都合）は needs_owner を true にする。例に無い事は書かない。",
    "",
    ex,
  ].join("\n");
}
export type SubdividePlan = { splits: Array<{ name: string; when: string; act: string }>; needs_owner: boolean; owner_question: string };
/** 答えを読む（JSON 以外・形の違う物は null） */
export function parseSubdividePlan(text: string): SubdividePlan | null {
  const m = /\{[\s\S]*\}/.exec(text ?? ""); if (!m) return null;
  try {
    const j = JSON.parse(m[0]) as Partial<SubdividePlan>;
    const splits = (Array.isArray(j.splits) ? j.splits : []).filter((s) => s && typeof s.name === "string" && typeof s.when === "string" && typeof s.act === "string").slice(0, 6);
    if (splits.length < 2) return null; // 分かれが2つ未満は案にならない
    return { splits, needs_owner: j.needs_owner === true, owner_question: typeof j.owner_question === "string" ? j.owner_question.slice(0, 300) : "" };
  } catch { return null; }
}
/** 台帳の行（同じ題があれば足さない＝呼ぶ側で題を照らす） */
export function subdivideLedgerRowOf(l: ReadyLeaf, p: SubdividePlan): { title: string; origin: string; stage: string; next: string } {
  return { title: `${SUBDIVIDE_TITLE_HEAD}${l.leaf}`.slice(0, 120), origin: SUBDIVIDE_ORIGIN, stage: p.needs_owner ? "waiting_owner" : "todo",
    next: `外れ ${l.miss}・一手 ${l.kinds}種（多いのは ${l.top} ${Math.round(l.share * 100)}%）→ 分け方の案: ${p.splits.map((s) => `${s.name}＝${s.when}→${s.act}`).join("／")}`.slice(0, 600) };
}
/** owner_questions の行（竹内さんの決めが要る時だけ） */
export function subdivideOwnerQuestionOf(l: ReadyLeaf, p: SubdividePlan): { kind: "question"; status: "open"; topic: string; question: string; source_kind: string; dedupe_key: string; why: string } | null {
  if (!p.needs_owner || !p.owner_question.trim()) return null;
  return { kind: "question", status: "open", topic: "細分化", question: `【細分化・${l.leaf}】${p.owner_question}`.slice(0, 400), source_kind: "subdivide", dedupe_key: `subdivide:${l.leaf}`.slice(0, 200),
    why: `同じ場面で外れ ${l.miss}・スタッフの一手が ${l.kinds}種に割れている（材料だけでは決まらない分かれ）` };
}
