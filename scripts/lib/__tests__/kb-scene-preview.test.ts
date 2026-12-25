// scripts/lib/kb-scene-preview.ts（台帳 #506 ②・場面の札を当てる計画の下見）の試験。題・本文・札は作った物だけ（本番の行の文は入れない）
// 実行: npx tsx scripts/lib/__tests__/kb-scene-preview.test.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { tagsAfterAdd, rowsAfterPlan, priorityPool, previewScenePlan, previewLines, gridDiff, fakeKbSb, parseSceneSkip, applySceneSkip, PREVIEW_SCENES, NOT_REPLY_SCENES, TAG_MAX, type PreviewRow, type PlanAdd } from "../kb-scene-preview";
import { KB_SCENES, type KbScene, type RagRow } from "../../../app/lib/design-knowledge-rag";
import { fetchAllRowsResult } from "../fetch-all-rows";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra?: unknown) => { if (cond) pass++; else { fail++; console.error("✕", name, extra !== undefined ? JSON.stringify(extra) : ""); } };
const ROOT = join(__dirname, "..", "..", "..");
const src = (p: string) => readFileSync(join(ROOT, p), "utf8");
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const ja = (s: KbScene) => KB_SCENES[s].tag.replace("場面:", "");
const T = (s: KbScene) => KB_SCENES[s].tag;
/** 作った行（id は 8字の頭が分かる形） */
const row = (id: string, title: string, o: { p?: number; tags?: string[] | null; parent?: string | null; at?: string; body?: string } = {}): PreviewRow =>
  ({ id: `${id}-0000-4000-8000-000000000000`, title, insight: o.body ?? "合成の本文", priority: o.p ?? 1, tags: o.tags ?? null, parent: o.parent ?? null, created_at: o.at ?? "2026-12-01T00:00:00Z" });
const ID = (id: string) => `${id}-0000-4000-8000-000000000000`;

// ── 札の足し方（kb-scene-tag の applyPlan と同じ） ──
{
  ok("足す: 無い札だけ・並びは今の札の後ろ", eq(tagsAfterAdd(["AIX", T("question")], [T("question"), T("cost")]), ["AIX", T("question"), T("cost")]));
  ok("足す物が無く場面の札も無い行は 場面:その他（applyPlan と同じ）", eq(tagsAfterAdd(["AIX"], []), ["AIX", T("other")]));
  ok("札が null でも足せる", eq(tagsAfterAdd(null, [T("viewing")]), [T("viewing")]));
  const rs = [row("aaaa0001", "合成の題 A"), row("aaaa0002", "合成の題 B", { tags: ["AIX"] })];
  const after = rowsAfterPlan(rs, [{ id: ID("aaaa0002"), add: [T("apply")] }]);
  ok("計画の行だけ札が変わる（ほかの行はそのまま・前の行は書き換えない）", after[0] === rs[0] && eq(after[1].tags, ["AIX", T("apply")]) && eq(rs[1].tags, ["AIX"]));
  const tag = src("scripts/kb-scene-tag.ts");
  ok("元の applyPlan の足し方の2行がある（写しの見張り）", tag.includes("for (const t of p.add) if (!next.includes(t) && !sk.includes(t)) next.push(t);") && tag.includes("if (!next.some((t) => SCENE_TAG_SET.has(t))) next.push(KB_SCENES.other.tag);"));
}

// ── 足さない札（--skip・統括役 12/25 20時台の (b)） ──
{
  const m = parseSceneSkip("aaaa0001:質問, aaaa0002:場面:質問,aaaa0002:申込,,bad,:質問");
  ok("--skip: 場面の名だけでも 場面: つきでも同じ札・最初の : で分ける・空と形の悪い物は捨てる", eq([...m], [["aaaa0001", [T("question")]], ["aaaa0002", [T("question"), T("apply")]]]), [...m]);
  const plan: PlanAdd[] = [{ id: ID("aaaa0001"), add: [T("property_send"), T("question")] }, { id: ID("aaaa0002"), add: [T("question"), T("apply")] }, { id: ID("aaaa0003"), add: [T("viewing")] }];
  const r = applySceneSkip(plan, m);
  ok("--skip: 指定の札だけ外す・札が全部外れた行は計画から外す・ほかの行はそのまま", eq(r.plan, [{ id: ID("aaaa0001"), add: [T("property_send")] }, { id: ID("aaaa0003"), add: [T("viewing")] }]) && r.skipped === 3 && !r.unused.length, r);
  const r2 = applySceneSkip(plan, parseSceneSkip("aaaa0009:質問,aaaa0003:内覧,aaaa0003:申込"));
  ok("--skip: 計画の札に当たらない指定は unused（id の打ち間違い・もう無い札）", eq(r2.unused, ["aaaa0009:場面:質問", "aaaa0003:場面:申込"]) && r2.skipped === 1, r2.unused);
  ok("--skip: 空なら計画はそのまま", eq(applySceneSkip(plan, parseSceneSkip("")).plan, plan));
  const fill = src("scripts/kb-scene-fill.ts");
  ok("kb-scene-fill: --skip は下見と --plan-out の両方の計画（strongP1）から外す・当たらない指定は止める",
    /const strongP1 = sk\.plan;/.test(fill) && /previewScenePlan\(all as PreviewRow\[\], strongP1\)/.test(fill) && /strongP1\.map\(\(x\) => \(\{ id: x\.id, title: "", priority: 1/.test(fill) && /if \(sk\.unused\.length\) throw new Error/.test(fill));
}

// ── brain-priority の選ぶ元（写し） ──
{
  const bp = src("app/lib/brain-priority-server.ts");
  ok("元の pickPulledRows の場面の決定と選ぶ元の3行がある（写しの見張り）",
    bp.includes("const cand = cur.filter(isReplyP1Decision);") && bp.includes(`const inScene = ks !== "other" ? cand.filter((r) => rowInScene(r, ks)) : [];`) && bp.includes("const pool = inScene.length >= 2 ? inScene : cand;"));
  const rag = (id: string, title: string, tags: string[]): RagRow => ({ id, title, insight: "", tags, is_current: true, created_at: "2026-12-01T00:00:00Z", priority: 1 });
  const cand = [rag("a", "合成", [T("question")]), rag("b", "合成", [T("viewing")]), rag("c", "合成", [T("question")])];
  const q = priorityPool(cand, "question"), v = priorityPool(cand, "viewing"), o = priorityPool(cand, "other");
  ok("場面の決定が2つ以上 → その中から", q.kind === "scene" && eq(q.pool.map((r) => r.id), ["a", "c"]));
  ok("場面の決定が1つ → 全部の決定から", v.kind === "all" && v.inScene.length === 1 && v.pool.length === 3);
  ok("その他 → 場面の決定は無し・全部から", o.kind === "all" && o.inScene.length === 0 && o.pool.length === 3);
}

// ── 読みの形（本物の読みと同じ行を下見が読む） ──
{
  const ss = src("app/lib/scene-skills.ts"), ssv = src("app/lib/scene-skills-server.ts"), fill = src("scripts/kb-scene-fill.ts"), grid = src("scripts/foundation-scene-grid.ts");
  ok("決まりの本の字の上限は SCENE_SKILL_DEFAULTS の brain／writer（下見と同じ）", ss.includes(`buildRuleBook(rows, scene, { budgetChars: d.brainBudget, target: "brain" })`) && ss.includes(`buildRuleBook(rows, scene, { budgetChars: d.writerBudget, target: "writer" })`));
  ok("決まりの本の行は現行の P0〜P2（loadRuleRows）＝下見の読みも P0〜P2・本文と親", /\.eq\("is_current", true\)\.lte\("priority", 2\)/.test(ssv) && ssv.includes(`select("id, title, insight, priority, tags, parent, created_at")`)
    && fill.includes(`select("id,title,insight,priority,tags,parent,created_at").eq("is_current", true).lte("priority", 2)`));
  ok("土台×場面の表の読みは from→select→eq→lte→order→range だけ（fakeKbSb で前と後を渡せる）", grid.includes(`sb.from("system_design_thinking").select("id,title,insight,tags,priority").eq("is_current", true).lte("priority", 2).order("id").range(f, t)`));
  ok("下見は DB に書かない（kb-scene-fill に update・insert・upsert・delete が無い）", !/\.(?:update|insert|upsert|delete)\(/.test(fill));
}

// ── fakeKbSb は頁読みでも全部の行を返す ──
void (async () => {
  const many = Array.from({ length: 2345 }, (_, i) => row(`f${String(i).padStart(7, "0")}`, "合成"));
  const r = await fetchAllRowsResult<PreviewRow>((f, t) => fakeKbSb(many).from("system_design_thinking").select().eq().lte().order().range(f, t));
  ok("fakeKbSb: 1,000行の頁を越えて 2,345行を全部返す", !r.error && r.data?.length === 2345 && r.data?.[2344].id === many[2344].id, r.data?.length);

  // ── 下見の本体（場面 A: 子の行が場面に入り、決まりの本の字の上限で古い行を押し出す） ──
  // P0 を15行（各 220字）＝ 3,300字。P0a が一番古い＝その子（C1・R1）は P0 の組の最後＝字の上限の境目
  const P0 = Array.from({ length: 15 }, (_, i) => row(i === 0 ? "p0aa0000" : `p0bb00${String(i).padStart(2, "0")}`, `【絶対】合成 P0-${i}`, { p: 0, tags: ["AIX"], at: i === 0 ? "2026-01-01T00:00:00Z" : `2026-02-${String(i + 1).padStart(2, "0")}T00:00:00Z`, body: "あ".repeat(300) }));
  const C1 = row("c1aa0000", "【決定】合成 C1", { tags: ["竹内さんの決定"], parent: ID("p0aa0000"), at: "2026-12-20T00:00:00Z", body: "う".repeat(100) });
  const R1 = row("r1aa0000", "【決定】合成 R1", { tags: [T("question"), "竹内さんの決定"], parent: ID("p0aa0000"), at: "2026-11-01T00:00:00Z", body: "い".repeat(100) });
  const D1 = row("d1aa0000", "【決定】合成 D1", { tags: [T("viewing"), "竹内さんの決定"], at: "2026-11-02T00:00:00Z", body: "え".repeat(100) });
  const base = [...P0, C1, R1, D1];
  const planA: PlanAdd[] = [{ id: C1.id, add: [T("question")] }];
  const a = previewScenePlan(base, planA);
  const qa = a.scenes.find((s) => s.scene === "question")!;
  ok("場面は KB_SCENES の全部（その他も）", eq(a.scenes.map((s) => s.scene), PREVIEW_SCENES) && PREVIEW_SCENES.includes("other") && NOT_REPLY_SCENES.has("property_send"));
  ok("① 質問に C1 が入る・外れる 0", eq(qa.inScene.enter, [C1.id]) && qa.inScene.leave.length === 0);
  ok("① ほかの場面は動かない", a.scenes.filter((s) => s.scene !== "question").every((s) => !s.inScene.enter.length && !s.inScene.leave.length));
  ok("② brain の本: C1 が直接入り、R1 が字の上限で押し出される", eq(qa.book.brain.enter, [{ id: C1.id, why: "直接" }]) && eq(qa.book.brain.leave, [{ id: R1.id, why: "字の上限" }]) && qa.book.brain.before === 16 && qa.book.brain.after === 16, qa.book.brain);
  ok("② writer の本（2,500字）は P0 だけで上限を超える＝P1 は前も後も入らない", qa.book.writer.enter.length === 0 && qa.book.writer.leave.length === 0 && qa.book.writer.before === 15);
  ok("③ 質問の決定 1→2・選ぶ元が全部→場面・D1 が選ぶ元から外れる", qa.pool.inBefore === 1 && qa.pool.inAfter === 2 && qa.pool.kindBefore === "all" && qa.pool.kindAfter === "scene" && eq(qa.pool.inEnter, [C1.id]) && !qa.pool.inLeave.length && eq(qa.pool.leave, [D1.id]), qa.pool);
  ok("④ C1 は無し→質問（変わるではない）", eq(a.firstScene, [{ id: C1.id, before: null, after: "question" }]) && a.pushed.firstScene === 0);
  ok("判定: 外れる 0 → ok・線の外（字の上限 1・選ぶ元の切り替わり 1）→ okStrict でない", a.ok && !a.okStrict && eq(a.leave, { inScene: 0, book: 0, pool: 0 }) && eq(a.pushed, { book: 1, poolFlip: 1, firstScene: 0 }), { leave: a.leave, pushed: a.pushed });
  ok("前の行を書き換えない（C1 の札はそのまま）", eq(C1.tags, ["竹内さんの決定"]));

  const L = previewLines(a, { ja });
  ok("行: 頭は下見の見出し・最後は判定", L[0].startsWith("── #506 の下見") && L[L.length - 1].startsWith("判定: "));
  ok("行: 計画の数・札の上限・題が4つ以上", L.includes(`計画 P1 1行（見つからない・現行でない 0）・札が${TAG_MAX}個を超える行 0・題が4つ以上の場面に当たる行 0`), L[1]);
  ok("行: 質問の場面の行", L.includes("  質問: ① 1/0 ・② 1/0（字の上限 1） ・0/0（字の上限 0） ・③ 1→2（全部→場面）1/0・選ぶ元から外れる決定 1"), L.find((l) => l.startsWith("  質問")));
  ok("行: 物件を送るは返信の場面に無い印", L.some((l) => l.startsWith("  物件を送る（返信の場面に無い＝②③は本番で使われない）: ")));
  ok("行: 入る行は id の先頭8字", L.includes("入る行（①・場面ごと）: 質問 c1aa0000"));
  ok("行: 外れる行・④・線の外", L.includes("外れる行（①②③）: ① 0・② 0・③ 0") && L.includes("④ 第2の竹内の記録の場面（kbSceneOf・場面の並びの最初の1つ）: 無し→場面 1・場面が変わる 0")
    && L.includes("線の外の見る所: 字の上限で決まりの本から押し出される 1・選ぶ元が全部の決定→場面の決定に変わる場面 1・④ 場面が変わる 0"));
  ok("行: 判定は線の上で ok・線の外は統括役に見せる", L[L.length - 1] === "判定: 外れる行 0・札が8個を超える行 0 → 当ててよい（統括役 12/25 20時の線）／線の外の見る所が 0 でない＝統括役に見せてから");
  ok("行: 題・本文を出さない", !L.some((l) => /合成|あああ|ううう/.test(l)));

  // ── 場面 B: 題が4つの場面に当たる行（上限3で1つ外れる）・題の場面より前の場面が足される行（④ 変わる） ──
  const T4 = row("t4aa0000", "【決定】質問・初期費用・内覧・申込の合成", { tags: ["竹内さんの決定"], at: "2026-12-21T00:00:00Z", body: "お".repeat(300) });
  const V = row("vvaa0000", "【決定】内覧の合成", { tags: ["竹内さんの決定"], at: "2026-12-22T00:00:00Z" });
  const T3 = row("t3aa0000", "【決定】質問・初期費用・内覧の合成", { tags: ["竹内さんの決定"], at: "2026-12-23T00:00:00Z" });
  const b = previewScenePlan([...base, T4, V, T3], [...planA, { id: T4.id, add: [T("question"), T("cost"), T("viewing")] }, { id: V.id, add: [T("viewing"), T("question")] }, { id: T3.id, add: [T("question"), T("cost"), T("viewing")] }]);
  const ap = b.scenes.find((s) => s.scene === "apply")!, vw = b.scenes.find((s) => s.scene === "viewing")!;
  ok("題が4つ以上: T4（質問・初期費用・内覧・申込）だけ（題が3つの T3 は入らない・外れない）", eq(b.title4, [{ id: T4.id, scenes: ["question", "cost", "viewing", "apply"] }]) && b.scenes.every((s) => !s.inScene.leave.includes(T3.id) && !s.inScene.enter.includes(T3.id)), b.title4);
  ok("① 申込から T4 が外れる（上限3）・内覧の V は外れない", eq(ap.inScene.leave, [T4.id]) && !vw.inScene.leave.length);
  ok("③ 申込の決定から T4 が外れる", eq(ap.pool.inLeave, [T4.id]) && b.leave.pool === 1);
  ok("④ V は内覧→質問（場面の並びで前）＝線の外", eq(b.firstScene.filter((x) => x.before !== null), [{ id: V.id, before: "viewing", after: "question" }]) && b.pushed.firstScene === 1);
  ok("判定: 外れる行がある → ok でない", !b.ok && !b.okStrict && b.leave.inScene === 1);
  const LB = previewLines(b, { ja });
  ok("行: 題が4つ以上の行と外れる行を id の先頭8字で出す", LB[1].endsWith("題が4つ以上の場面に当たる行 1（t4aa0000=質問・初期費用・内覧・申込）") && LB.includes("外れる行（①②③）: ① 1・② 0・③ 1（① 申込 t4aa0000）")
    && LB.some((l) => l.endsWith("場面が変わる 1（vvaa0000 内覧→質問）")) && LB[LB.length - 1] === "判定: 当てない（外れる行・札が8個を超える行・見つからない行のどれかがある）");

  // ── 場面 C: 字の上限に余裕のある本で、場面から外れた行（「字の上限」と分ける） ──
  const small = [row("p0cc0000", "【絶対】合成 P0", { p: 0, tags: ["AIX"] }), T4];
  const c = previewScenePlan(small, [{ id: T4.id, add: [T("question"), T("cost"), T("viewing")] }]);
  const apc = c.scenes.find((s) => s.scene === "apply")!;
  ok("② 申込の本から T4 が「場面から外れた」（brain と writer）", eq(apc.book.brain.leave, [{ id: T4.id, why: "場面から外れた" }]) && eq(apc.book.writer.leave, [{ id: T4.id, why: "場面から外れた" }]) && c.leave.book === 2 && c.pushed.book === 0, apc.book);
  // P0 12行（2,640字）＋T4（220字）で申込の brain（3,000字）は 2,860字＝古い A2（150字）は前は入らない → T4 が外れると入る＝「入れ替わり」
  const A2 = row("a2aa0000", "【決定】申込の合成 A2", { tags: ["竹内さんの決定"], at: "2026-11-05T00:00:00Z", body: "か".repeat(135) });
  const c2 = previewScenePlan([...P0.slice(0, 12), T4, A2], [{ id: T4.id, add: [T("question"), T("cost"), T("viewing")] }]);
  const apc2 = c2.scenes.find((s) => s.scene === "apply")!;
  ok("② 申込の brain: T4 が場面から外れ、字の上限で入らなかった A2 が入れ替わりで入る", eq(apc2.book.brain.leave, [{ id: T4.id, why: "場面から外れた" }]) && eq(apc2.book.brain.enter, [{ id: A2.id, why: "入れ替わり" }]), apc2.book.brain);

  // ── 場面 D: 札が8個を超える・見つからない ──
  const O8 = row("o8aa0000", "【決定】合成 O8", { tags: ["AIX", "竹内さんの決定", "札1", "札2", "札3", "札4", "札5"] });
  const d = previewScenePlan([...small.slice(0, 1), O8], [{ id: O8.id, add: [T("question"), T("cost")] }, { id: ID("zzzz9999"), add: [T("ack")] }]);
  ok("札が8個を超える行（7＋2＝9）", eq(d.over8, [{ id: O8.id, n: 9 }]));
  ok("見つからない行（現行でない・消えた）", eq(d.missing, ["zzzz9999"]) && !d.ok);
  const d2 = previewScenePlan([...small.slice(0, 1), O8], [{ id: O8.id, add: [T("question"), T("cost")] }]);
  ok("札が8個を超える行だけでも ok でない", d2.over8.length === 1 && !d2.missing.length && !d2.ok && d2.leave.inScene === 0);

  // ── 場面 F: 外れる 0・線の外は ④ だけ（題の内覧より前の質問が足される）→ ok だが okStrict でない ──
  const Q1 = row("q1aa0000", "【決定】合成 Q1", { tags: [T("question"), "竹内さんの決定"] }), Q2 = row("q2aa0000", "【決定】合成 Q2", { tags: [T("question"), "竹内さんの決定"] });
  const f = previewScenePlan([small[0], Q1, Q2, V], [{ id: V.id, add: [T("viewing"), T("question")] }]);
  const qf = f.scenes.find((s) => s.scene === "question")!;
  ok("場面 F: 質問の本に V が直接入る・押し出し 0・選ぶ元は場面のまま（2→3）", eq(qf.book.brain.enter, [{ id: V.id, why: "直接" }]) && !qf.book.brain.leave.length && qf.pool.kindBefore === "scene" && qf.pool.inAfter === 3);
  ok("場面 F: ok・④ が 1 だけ → okStrict でない", f.ok && !f.okStrict && eq(f.pushed, { book: 0, poolFlip: 0, firstScene: 1 }), f.pushed);

  // ── 自己点検: 計画が空なら何も動かない ──
  const e = previewScenePlan(base, []);
  ok("計画が空 → どの読み手も入る・外れる 0・ok・okStrict", e.ok && e.okStrict && e.scenes.every((s) => !s.inScene.enter.length && !s.book.brain.enter.length && !s.book.writer.leave.length && !s.pool.leave.length) && !e.firstScene.length);

  // ── ⑤ 土台×場面の表の前と後 ──
  const g = gridDiff(
    [{ id: "n.a", cells: { ack: 0, question: 1 }, all: 2 }, { id: "n.b", cells: { ack: 0, question: 0 }, all: 1 }, { id: "n.c", cells: { ack: 1, question: 1 }, all: 0 }],
    [{ id: "n.a", cells: { ack: 1, question: 1 }, all: 1 }, { id: "n.b", cells: { ack: 0, question: 0 }, all: 0 }, { id: "n.c", cells: { ack: 1, question: 1 }, all: 0 }]);
  ok("⑤ 全場面の列 3→1・決まりの無い升 3→2・埋まる 1・新しく空く 0", g.allBefore === 3 && g.allAfter === 1 && g.emptyBefore === 3 && g.emptyAfter === 2 && g.filled === 1 && g.opened === 0, g);
  ok("⑤ 台帳の題が変わる土台: n.a（空きが埋まった）・n.b（全場面の決まりが無くなった）・n.c は変わらない", eq(g.gapTitleChanged, ["n.a", "n.b"]));
  const g2 = gridDiff([{ id: "n.x", cells: { ack: 1 }, all: 0 }], [{ id: "n.x", cells: { ack: 0 }, all: 0 }]);
  ok("⑤ 自己点検: 新しく空く升を数える（札を足すだけなら 0 のはず＝0 でなければ下見の読みが壊れている）", g2.opened === 1 && g2.filled === 0 && eq(g2.gapTitleChanged, ["n.x"]));
  const LG = previewLines(a, { ja, grid: g });
  ok("行: ⑤ は線の外の見る所の前", LG.findIndex((l) => l.startsWith("⑤ 土台×場面の表")) === LG.findIndex((l) => l.startsWith("線の外の見る所")) - 1
    && LG.includes("⑤ 土台×場面の表（foundation-scene-grid・11/21 の注の表）: 全場面の列 3→1・決まりの無い升 3→2（埋まる 1・新しく空く 0）・台帳の題が変わる土台 2（n.a n.b＝--write で新しい行が足される）"));

  console.log(`kb-scene-preview: ${pass} ok / ${fail} ng`);
  if (fail) process.exit(1);
})();
