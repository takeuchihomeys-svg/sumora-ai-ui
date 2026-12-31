// scripts/lib/kb-scene-preview.ts — 場面の札を当てる計画の下見（純関数・DB/LLM なし・台帳 #506 ②）
//
// 2026-12-25 作業員W1（統括役 12/25 20時「当てるのは強い47行だけ。先に下見（読むだけ・LLM 0）。場面ごとに入る行と外れる行を出す。見る所は3つ:
//   rowInScene（tagOnly）・scene-skills の buildRuleBook・brain-priority の inScene。外れる行が 0 で、札が8個を超える行も 0 なら当ててよい。
//   P0 は案だけ。cross 65行と分からない行は当てない。外れるのは題が4つ以上の場面に当たる行だけ＝その行も出す」）。
//   札を当てた後の形は kb-scene-tag の applyPlan と同じ足し方（足すだけ・場面の札が1つも無ければ 場面:その他）＝写しなので、テストが元の2行を見張る。
//   読み手は本物の関数を呼ぶ: ① rowInScene（既定 tagOnly＝hybridRank の場面の点・週の整理の shareScene・考えの本・decision-exam-align も同じ）
//   ② buildRuleBook（SCENE_SKILL_DEFAULTS の brain／writer の字の上限）③ isReplyP1Decision。brain-priority の場面の行の選び（inScene と
//   2未満なら全部の決定から＝pool）は pickPulledRows の中の2行なので写しを持ち、テストが元の2行の形を見張る。
//   統括役の3つの外で同じ札を読む所も数える（線の外の見る所＝判定の ok には入れず okStrict に入れる）: ④ 第2の竹内の記録の場面
//   （second-takeuchi-records の kbSceneOf＝場面の並びの最初の1つ）は、札が足されると題で当たっていた場面より前の場面に変わる事がある。
//   ⑤ 土台×場面の表（foundation-scene-grid・11/21 の注の表）は、台本の側で本物の sceneGrid を前と後の行に当てて gridDiff で比べる（fakeKbSb）。
//   決まりの本は字の上限で行を落とす＝札で場面に入った行が、同じ本の別の行を押し出す事がある。「場面から外れる」と「字の上限で押し出される」を分けて数える。
//   題・本文は出さない（id の先頭8字と数だけ）。
// テスト: scripts/lib/__tests__/kb-scene-preview.test.ts
import { KB_SCENES, rowInScene, type KbScene, type RagRow } from "../../app/lib/design-knowledge-rag";
import { buildRuleBook, SCENE_SKILL_DEFAULTS, type RuleRow } from "../../app/lib/scene-skills";
import { isReplyP1Decision } from "../../app/lib/brain-priority-server";
import { kbSceneOf } from "../../app/lib/second-takeuchi-records";
import { estimateKbScenes } from "./kb-scene-estimate";

export type PreviewRow = { id: string; title: string; insight: string | null; priority: number | null; tags: string[] | null; parent: string | null; created_at: string };
export type PlanAdd = { id: string; add: ReadonlyArray<string> };
/** 下見する場面（KB_SCENES の並び・その他も入れる） */
export const PREVIEW_SCENES: ReadonlyArray<KbScene> = Object.keys(KB_SCENES) as KbScene[];
/** 返信の場面（reply-scene の ReplyScene）に無い場面＝決まりの本（generate-reply の replyScene）と brain-priority では使われない */
export const NOT_REPLY_SCENES: ReadonlySet<KbScene> = new Set<KbScene>(["property_send"]);
/** 1行の札の上限（CLAUDE.md「タグの書き方」） */
export const TAG_MAX = 8;

const SCENE_TAG_SET: ReadonlySet<string> = new Set(Object.values(KB_SCENES).map((s) => s.tag));
/** kb-scene-tag の applyPlan と同じ札の足し方（足すだけ・場面の札が1つも無ければ 場面:その他） */
export function tagsAfterAdd(cur: ReadonlyArray<string> | null, add: ReadonlyArray<string>): string[] {
  const next = [...(cur ?? [])];
  for (const t of add) if (!next.includes(t)) next.push(t);
  if (!next.some((t) => SCENE_TAG_SET.has(t))) next.push(KB_SCENES.other.tag);
  return next;
}
/**
 * 足さない札（--skip=<id8:場面,…>・kb-scene-tag の applyPlan の --skip と同じ書き方・場面は「質問」でも「場面:質問」でも）を計画から外す。
 *   2026-12-25 統括役 20時台「#506 の ④ の2行は (b)（--skip=95d3831d:質問,b87bfd8c:質問）。私の線は今いる場面から外れる行を 0。質問に入らないのは
 *   足し損ねるだけで済む＝間違った所へ移すより安全」。計画の札に当たらない指定（id の打ち間違い・もう無い札）は unused で返す（呼ぶ側で止める）
 */
export function parseSceneSkip(s: string): Map<string, string[]> {
  const m = new Map<string, string[]>();
  for (const x of s.split(",").map((y) => y.trim()).filter(Boolean)) {
    // 最初の「:」だけで分ける（「id8:場面:質問」も「id8:質問」も同じ札＝kb-scene-tag の split(":") は 場面:場面 になる）
    const i = x.indexOf(":");
    const id8 = i > 0 ? x.slice(0, i) : "", tag = i > 0 ? x.slice(i + 1) : "";
    if (!id8 || !tag) continue;
    m.set(id8, [...(m.get(id8) ?? []), tag.startsWith("場面:") ? tag : `場面:${tag}`]);
  }
  return m;
}
export function applySceneSkip(plan: ReadonlyArray<PlanAdd>, skip: ReadonlyMap<string, ReadonlyArray<string>>): { plan: PlanAdd[]; skipped: number; unused: string[] } {
  const used = new Set<string>();
  let skipped = 0;
  const out = plan.map((p) => {
    const sk = skip.get(p.id.slice(0, 8)) ?? [];
    const add = p.add.filter((t) => { const hit = sk.includes(t); if (hit) { used.add(`${p.id.slice(0, 8)}:${t}`); skipped++; } return !hit; });
    return { id: p.id, add };
  });
  const unused = [...skip].flatMap(([id8, ts]) => ts.map((t) => `${id8}:${t}`)).filter((k) => !used.has(k));
  return { plan: out.filter((p) => p.add.length), skipped, unused };
}
/** 計画を当てた後の行（計画に無い行はそのまま） */
export function rowsAfterPlan<T extends PreviewRow>(rows: ReadonlyArray<T>, plan: ReadonlyArray<PlanAdd>): T[] {
  const m = new Map(plan.map((p) => [p.id, p.add]));
  return rows.map((r) => (m.has(r.id) ? { ...r, tags: tagsAfterAdd(r.tags, m.get(r.id)!) } : r));
}

const idSet = (xs: ReadonlyArray<{ id: string }>): Set<string> => new Set(xs.map((x) => x.id));
const minus = (a: ReadonlySet<string>, b: ReadonlySet<string>): string[] => [...a].filter((x) => !b.has(x)).sort();
const asRag = (r: PreviewRow): RagRow => ({ id: r.id, title: r.title, insight: r.insight ?? "", tags: r.tags, is_current: true, created_at: r.created_at, priority: r.priority });
const asRule = (r: PreviewRow): RuleRow => ({ id: r.id, title: r.title, insight: r.insight ?? "", priority: r.priority, tags: r.tags, parent: r.parent, created_at: r.created_at });

/** brain-priority-server の pickPulledRows の場面の行の選び（写し・テストが元の2行を見張る）: 場面の決定が2つ以上ならその中から・2未満なら全部の決定から */
export function priorityPool(cand: ReadonlyArray<RagRow>, scene: KbScene): { inScene: RagRow[]; pool: RagRow[]; kind: "scene" | "all" } {
  const inScene = scene !== "other" ? cand.filter((r) => rowInScene(r, scene)) : [];
  const pool = inScene.length >= 2 ? inScene : [...cand];
  return { inScene, pool, kind: inScene.length >= 2 ? "scene" : "all" };
}

export type BookSide = { before: number; after: number; enter: Array<{ id: string; why: "直接" | "祖先" | "入れ替わり" }>; leave: Array<{ id: string; why: "場面から外れた" | "字の上限" }> };
export type ScenePreview = {
  scene: KbScene;
  /** ① rowInScene（tagOnly） */
  inScene: { enter: string[]; leave: string[] };
  /** ② 決まりの本（字の上限は SCENE_SKILL_DEFAULTS） */
  book: { brain: BookSide; writer: BookSide };
  /** ③ brain-priority の場面の決定（inEnter／inLeave）と選ぶ元（pool の enter／leave・全部→場面に変わると全部の決定の多くが選ぶ元から外れる） */
  pool: { inBefore: number; inAfter: number; inEnter: string[]; inLeave: string[]; kindBefore: "scene" | "all"; kindAfter: "scene" | "all"; enter: string[]; leave: string[] };
};
export type PlanPreview = {
  plan: number;
  missing: string[];
  scenes: ScenePreview[];
  /** ④ 第2の竹内の記録の場面（kbSceneOf）が変わる計画の行（無し→場面 は入る・場面→別の場面 は外れる） */
  firstScene: Array<{ id: string; before: KbScene | null; after: KbScene | null }>;
  over8: Array<{ id: string; n: number }>;
  title4: Array<{ id: string; scenes: KbScene[] }>;
  /** 場面から外れる（統括役の3つ ①②③・読み手×場面の id の数） */
  leave: { inScene: number; book: number; pool: number };
  /** 線の外の見る所: 字の上限で本から押し出される行・選ぶ元が全部の決定→場面の決定に変わる場面・④ 場面が別の場面に変わる行 */
  pushed: { book: number; poolFlip: number; firstScene: number };
  /** 統括役の線（外れる 0・札が8個を超える 0・見つからない 0） */
  ok: boolean;
  /** 線の外の見る所も 0 */
  okStrict: boolean;
};

function bookSide(before: RuleRow[], after: RuleRow[], scene: KbScene, target: "brain" | "writer", planIds: ReadonlySet<string>): BookSide {
  const d = SCENE_SKILL_DEFAULTS[scene];
  const budget = target === "brain" ? d.brainBudget : d.writerBudget;
  const b0 = idSet(buildRuleBook(before, scene, { budgetChars: budget, target }));
  const b1 = idSet(buildRuleBook(after, scene, { budgetChars: budget, target }));
  // 字の上限なしの本＝場面の行とその祖先（外れた訳を「場面から外れた」と「字の上限」に分ける）
  const w0 = idSet(buildRuleBook(before, scene, { budgetChars: Number.MAX_SAFE_INTEGER, target }));
  const w1 = idSet(buildRuleBook(after, scene, { budgetChars: Number.MAX_SAFE_INTEGER, target }));
  return {
    before: b0.size, after: b1.size,
    enter: minus(b1, b0).map((id) => ({ id, why: w0.has(id) ? "入れ替わり" : planIds.has(id) ? "直接" : "祖先" })),
    leave: minus(b0, b1).map((id) => ({ id, why: w1.has(id) ? "字の上限" : "場面から外れた" })),
  };
}

/** 計画の下見（前の行と計画から、5つの読み手の前と後を比べる） */
export function previewScenePlan(rows: ReadonlyArray<PreviewRow>, plan: ReadonlyArray<PlanAdd>): PlanPreview {
  const have = new Set(rows.map((r) => r.id));
  const missing = plan.filter((p) => !have.has(p.id)).map((p) => p.id.slice(0, 8));
  const planIds = new Set(plan.filter((p) => have.has(p.id)).map((p) => p.id));
  const after = rowsAfterPlan(rows, plan);
  const before = [...rows];
  const rule0 = before.map(asRule), rule1 = after.map(asRule);
  const cand0 = before.map(asRag).filter(isReplyP1Decision), cand1 = after.map(asRag).filter(isReplyP1Decision);
  const scenes: ScenePreview[] = PREVIEW_SCENES.map((scene) => {
    const in0 = idSet(before.filter((r) => rowInScene(r, scene))), in1 = idSet(after.filter((r) => rowInScene(r, scene)));
    const p0 = priorityPool(cand0, scene), p1 = priorityPool(cand1, scene);
    const pl0 = idSet(p0.pool), pl1 = idSet(p1.pool), ps0 = idSet(p0.inScene), ps1 = idSet(p1.inScene);
    return {
      scene,
      inScene: { enter: minus(in1, in0), leave: minus(in0, in1) },
      book: { brain: bookSide(rule0, rule1, scene, "brain", planIds), writer: bookSide(rule0, rule1, scene, "writer", planIds) },
      pool: { inBefore: p0.inScene.length, inAfter: p1.inScene.length, inEnter: minus(ps1, ps0), inLeave: minus(ps0, ps1), kindBefore: p0.kind, kindAfter: p1.kind, enter: minus(pl1, pl0), leave: minus(pl0, pl1) },
    };
  });
  const byId0 = new Map(before.map((r) => [r.id, r])), byId1 = new Map(after.map((r) => [r.id, r]));
  const firstScene = [...planIds].sort().map((id) => ({ id, before: kbSceneOf(byId0.get(id)!).scene, after: kbSceneOf(byId1.get(id)!).scene })).filter((x) => x.before !== x.after);
  const over8 = [...planIds].sort().map((id) => ({ id, n: (byId1.get(id)!.tags ?? []).length })).filter((x) => x.n > TAG_MAX);
  const title4 = [...planIds].sort().map((id) => ({ id, scenes: estimateKbScenes(byId0.get(id)!).by.title })).filter((x) => x.scenes.length >= 4);
  const sum = (f: (s: ScenePreview) => number) => scenes.reduce((a, s) => a + f(s), 0);
  const leave = {
    inScene: sum((s) => s.inScene.leave.length),
    book: sum((s) => [...s.book.brain.leave, ...s.book.writer.leave].filter((x) => x.why === "場面から外れた").length),
    // 場面の決定から外れた行（全部→場面の切り替わりで選ぶ元から外れる決定は pushed.poolFlip で別に数える）
    pool: sum((s) => s.pool.inLeave.length),
  };
  const pushed = {
    book: sum((s) => [...s.book.brain.leave, ...s.book.writer.leave].filter((x) => x.why === "字の上限").length),
    poolFlip: scenes.filter((s) => s.pool.kindBefore === "all" && s.pool.kindAfter === "scene").length,
    firstScene: firstScene.filter((x) => x.before !== null).length,
  };
  const ok = leave.inScene === 0 && leave.book === 0 && leave.pool === 0 && over8.length === 0 && missing.length === 0;
  return { plan: plan.length, missing, scenes, firstScene, over8, title4, leave, pushed, ok, okStrict: ok && pushed.book === 0 && pushed.poolFlip === 0 && pushed.firstScene === 0 };
}

/** ⑤ foundation-scene-grid の sceneGrid に前と後の行を渡す読み口（from→select→eq→lte→order→range の形だけ・行は呼ぶ側で現行の P0〜P2 に絞る・テストが元の読みの形を見張る） */
export function fakeKbSb(rows: ReadonlyArray<PreviewRow>) {
  const q = { select: () => q, eq: () => q, lte: () => q, order: () => q, range: (f: number, t: number) => Promise.resolve({ data: rows.slice(f, t + 1), error: null }) };
  return { from: (_t: string) => q };
}

export type GridLite = ReadonlyArray<{ id: string; cells: Record<string, number>; all: number }>;
export type GridDiff = { allBefore: number; allAfter: number; emptyBefore: number; emptyAfter: number; filled: number; opened: number; gapTitleChanged: string[] };
/** ⑤ 土台×場面の表（foundation-scene-grid の sceneGrid の出力）の前と後: 全場面の列・決まりの無い升・台帳の found_gap の題が変わる土台（--write が新しい行を足す） */
export function gridDiff(before: GridLite, after: GridLite): GridDiff {
  const a1 = new Map(after.map((g) => [g.id, g]));
  let filled = 0, opened = 0;
  const changed: string[] = [];
  for (const g0 of before) {
    const g1 = a1.get(g0.id);
    if (!g1) continue;
    const none0 = Object.keys(g0.cells).filter((s) => !g0.cells[s]), none1 = Object.keys(g1.cells).filter((s) => !g1.cells[s]);
    filled += none0.filter((s) => !none1.includes(s)).length;
    opened += none1.filter((s) => !none0.includes(s)).length;
    // foundation-scene-grid --write の題: 「場面ごとの決まりが無い（…）」＋ 全場面の決まりがあれば「・全場面の決まりはある」
    const t0 = none0.length ? `${none0.join("・")}|${g0.all ? 1 : 0}` : "", t1 = none1.length ? `${none1.join("・")}|${g1.all ? 1 : 0}` : "";
    if (t0 !== t1) changed.push(g0.id);
  }
  const all = (g: GridLite) => g.reduce((a, x) => a + x.all, 0);
  const empty = (g: GridLite) => g.reduce((a, x) => a + Object.values(x.cells).filter((n) => !n).length, 0);
  return { allBefore: all(before), allAfter: all(after), emptyBefore: empty(before), emptyAfter: empty(after), filled, opened, gapTitleChanged: changed.sort() };
}

/** 画面の行（題・本文は出さない・id の先頭8字） */
export function previewLines(p: PlanPreview, o: { ja: (s: KbScene) => string; grid?: GridDiff | null; cap?: number }): string[] {
  const cap = o.cap ?? 30;
  const id8 = (id: string) => id.slice(0, 8);
  const list = (xs: string[]) => (xs.length ? `${xs.slice(0, cap).map(id8).join(" ")}${xs.length > cap ? ` …ほか ${xs.length - cap}` : ""}` : "なし");
  const side = (b: BookSide) => `${b.enter.length}/${b.leave.filter((x) => x.why === "場面から外れた").length}（字の上限 ${b.leave.filter((x) => x.why === "字の上限").length}）`;
  const kindJa = (k: "scene" | "all") => (k === "scene" ? "場面" : "全部");
  const out = [
    "── #506 の下見（強い P1 の行に場面の札を当てる前と後・読むだけ・LLM 0・題と本文は出さない）",
    `計画 P1 ${p.plan}行（見つからない・現行でない ${p.missing.length}）・札が${TAG_MAX}個を超える行 ${p.over8.length}・題が4つ以上の場面に当たる行 ${p.title4.length}${p.title4.length ? `（${p.title4.map((x) => `${id8(x.id)}=${x.scenes.map(o.ja).join("・")}`).join(" ")}）` : ""}`,
    "場面: ① rowInScene 入る/外れる ・② 決まりの本 brain 入る/外れる（字の上限）・writer 同じ ・③ brain-priority 場面の決定 前→後（選ぶ元）入る/外れる",
    ...p.scenes.map((s) => `  ${o.ja(s.scene)}${NOT_REPLY_SCENES.has(s.scene) ? "（返信の場面に無い＝②③は本番で使われない）" : ""}: ① ${s.inScene.enter.length}/${s.inScene.leave.length} ・② ${side(s.book.brain)} ・${side(s.book.writer)} ・③ ${s.pool.inBefore}→${s.pool.inAfter}（${kindJa(s.pool.kindBefore)}→${kindJa(s.pool.kindAfter)}）${s.pool.inEnter.length}/${s.pool.inLeave.length}${s.pool.kindBefore !== s.pool.kindAfter ? `・選ぶ元から外れる決定 ${s.pool.leave.length}` : ""}`),
    `入る行（①・場面ごと）: ${p.scenes.filter((s) => s.inScene.enter.length).map((s) => `${o.ja(s.scene)} ${list(s.inScene.enter)}`).join("／") || "なし"}`,
    `外れる行（①②③）: ① ${p.leave.inScene}・② ${p.leave.book}・③ ${p.leave.pool}${p.leave.inScene ? `（① ${p.scenes.filter((s) => s.inScene.leave.length).map((s) => `${o.ja(s.scene)} ${list(s.inScene.leave)}`).join("／")}）` : ""}`,
    `④ 第2の竹内の記録の場面（kbSceneOf・場面の並びの最初の1つ）: 無し→場面 ${p.firstScene.filter((x) => x.before === null).length}・場面が変わる ${p.pushed.firstScene}${p.pushed.firstScene ? `（${p.firstScene.filter((x) => x.before !== null).map((x) => `${id8(x.id)} ${o.ja(x.before!)}→${x.after ? o.ja(x.after) : "無し"}`).join(" ")}）` : ""}`,
  ];
  if (o.grid) out.push(`⑤ 土台×場面の表（foundation-scene-grid・11/21 の注の表）: 全場面の列 ${o.grid.allBefore}→${o.grid.allAfter}・決まりの無い升 ${o.grid.emptyBefore}→${o.grid.emptyAfter}（埋まる ${o.grid.filled}・新しく空く ${o.grid.opened}）・台帳の題が変わる土台 ${o.grid.gapTitleChanged.length}${o.grid.gapTitleChanged.length ? `（${o.grid.gapTitleChanged.join(" ")}＝--write で新しい行が足される）` : ""}`);
  out.push(`線の外の見る所: 字の上限で決まりの本から押し出される ${p.pushed.book}・選ぶ元が全部の決定→場面の決定に変わる場面 ${p.pushed.poolFlip}・④ 場面が変わる ${p.pushed.firstScene}`);
  out.push(`判定: ${p.ok ? "外れる行 0・札が8個を超える行 0 → 当ててよい（統括役 12/25 20時の線）" : "当てない（外れる行・札が8個を超える行・見つからない行のどれかがある）"}${p.ok && !p.okStrict ? "／線の外の見る所が 0 でない＝統括役に見せてから" : ""}`);
  return out;
}
