// scripts/kb-scene-fill.ts — 場面の札の無い返信・AIX の決まり（P0/P1）を決まった表で埋める計画を作る（DB に書かない・LLM 0・台帳 #506 ②③④）
//
// 2026-12-25 作業員W1（統括役 12/25 08:00 の ②決定論の語の表→残りは OpenAI か手・DeepSeek 不可 ③P0 は案だけ・P1 は --plan で下見→当てる）。
//   表は scripts/lib/kb-scene-estimate.ts（題の型・題の AIX の名・機能の札の3層）。どれにも当たらない行は「分からない」で数える（推測で埋めない）。
// 実行: npx tsx --env-file=.env.local scripts/kb-scene-fill.ts [--plan-out=<plan.json>] [--cross-out=<plan.json>] [--json=<file>] [--days=7]
//   --plan-out  … 表で場面が決まった P1 の行の計画（kb-scene-tag.ts --apply-plan の形・題は書かない）。
//                 当てる（統括役の了承の後・書いた行は埋め込みを作り直す＝OpenAI の埋め込みの費用が少し要る）:
//                 npx tsx --env-file=.env.local scripts/kb-scene-tag.ts --apply-plan=<plan.json> --backup=<file>（戻す: --restore=<file>）
//   --cross-out … 原則の軸の札だけの P1 の行に「場面:その他」を足す計画（人が読んで確かめてから当てる。その他の札を付けると題の型が効かなくなる）
//   --json      … 分けの全部（id の先頭8字・場面・層）。P0 の行は計画に入れず案として出すだけ（竹内さんの物）
//   --preview [--preview-json=<file>] … 当てる前の下見（統括役 12/25 20時・scripts/lib/kb-scene-preview.ts）: 表で決まった P1 の計画を当てた前と後で、
//                 場面ごとに入る行・外れる行を ① rowInScene（tagOnly）② scene-skills の buildRuleBook ③ brain-priority の場面の決定 で比べ、
//                 ④ 第2の竹内の記録の場面 ⑤ 土台×場面の表（foundation-scene-grid の sceneGrid を前と後の行に当てる）も出す。
//                 外れる行 0・札が8個を超える行 0 なら当ててよい（統括役の線）。DB は現行の P0〜P2 を1回読むだけ（本文は字の上限の数えにだけ使い、出さない）
//   --skip=<id8:場面,…> … 足さない札（統括役 12/25 20時台・#506 ④ の2行）。下見と --plan-out の両方から外す＝当てる計画の形のまま下見する。
//                 計画の札に当たらない指定は止める（id の打ち間違いで黙って全部を当てない）。札が全部外れた行は計画に入れない
//   題・本文は画面にもファイルにも出さない（id の先頭8字と数だけ）。DB は設計知見の現行の P0/P1 を1回読むだけ（お客様の番は読まない）
import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { fetchAllRowsResult } from "./lib/fetch-all-rows";
import { KB_SCENES, type KbScene } from "../app/lib/design-knowledge-rag";
import { ENTRY_SCENE_MAX, estimateKbScenes, hasSceneTag, isSceneRuleTarget, kbSceneUntaggedLine, SCENE_KEYS, type SceneClass } from "./lib/kb-scene-estimate";
import { SCENE_EVIDENCE_RE, type SceneTagPlanRow } from "./kb-scene-tag";
import { applySceneSkip, fakeKbSb, gridDiff, parseSceneSkip, previewLines, previewScenePlan, rowsAfterPlan, type PreviewRow } from "./lib/kb-scene-preview";
import { sceneGrid } from "./foundation-scene-grid";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? "";
type Row = { id: string; title: string; tags: string[] | null; priority: number | null; created_at: string };
const ja = (s: KbScene) => KB_SCENES[s].tag.replace("場面:", "");

async function main() {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");
  const days = Number(arg("days") || 7);
  const PREVIEW = process.argv.includes("--preview");
  // 下見は決まりの本と同じ読み（scene-skills-server の loadRuleRows＝現行の P0〜P2・本文と親）。下見でない時は今までどおり P0/P1 の軽い読み
  const { data, error } = PREVIEW
    ? await fetchAllRowsResult<PreviewRow>((f, t) => sb.from("system_design_thinking").select("id,title,insight,priority,tags,parent,created_at").eq("is_current", true).lte("priority", 2).order("id").range(f, t), { label: "kb-scene-fill の下見の設計知見" })
    : await fetchAllRowsResult<Row>((f, t) => sb.from("system_design_thinking").select("id,title,tags,priority,created_at").eq("is_current", true).lte("priority", 1).order("id").range(f, t), { label: "kb-scene-fill の設計知見" });
  if (error) throw new Error(error.message);
  const all = (data ?? []) as Array<Row & Partial<PreviewRow>>;
  const rows = all.filter((r) => (r.priority ?? 9) <= 1) as Row[];
  const target = rows.filter(isSceneRuleTarget);
  const un = target.filter((r) => !hasSceneTag(r));
  const est = un.map((r) => ({ r, e: estimateKbScenes(r) }));
  const n = (f: (x: (typeof est)[number]) => boolean) => est.filter(f).length;
  console.log(`現行 P0/P1 ${rows.length}行・場面で分かれる決まり ${target.length}行・札なし ${un.length}行（P0 ${un.filter((r) => r.priority === 0).length}）`);
  const cls = (c: SceneClass) => n((x) => x.e.cls === c);
  console.log(`  表で場面が決まる ${cls("strong")}（題の型 ${n((x) => x.e.by.title.length > 0)}・AIX の名 ${n((x) => x.e.by.aix.length > 0)}・機能の札 ${n((x) => x.e.by.tag.length > 0)}）・その他の候補（原則の札だけ）${cls("cross")}・分からない ${cls("unknown")}`);
  const byScene = SCENE_KEYS.map((s) => [s, n((x) => x.e.cls === "strong" && x.e.scenes.includes(s))] as const).filter(([, v]) => v > 0);
  console.log(`  表で決まる場面（重なりあり）: ${byScene.map(([s, v]) => `${ja(s)} ${v}`).join("・") || "なし"}`);
  // 分からない行のうち、題に場面の証拠の語がある物（kb-scene-tag の SCENE_EVIDENCE_RE・下見の候補＝計画には入れない）
  const evid = est.filter((x) => x.e.cls === "unknown").map((x) => ({ x, ev: SCENE_KEYS.filter((s) => SCENE_EVIDENCE_RE[s].test(x.r.title)) }));
  console.log(`  分からない ${evid.length} のうち 題に場面の証拠の語あり ${evid.filter((y) => y.ev.length).length}（下見の候補・計画に入れない）・無い ${evid.filter((y) => !y.ev.length).length}（OpenAI か手）`);
  const w = kbSceneUntaggedLine(rows, Date.now(), days);
  console.log(`見張りの1行（${w.key}・${w.red ? "赤" : "緑"}）: ${w.line}`);
  // P0 は案だけ
  const p0 = est.filter((x) => x.r.priority === 0);
  if (p0.length) console.log(`P0（案だけ・計画に入れない）: ${p0.map((x) => `${x.r.id.slice(0, 8)}=${x.e.scenes.map(ja).join("・") || x.e.cls}`).join(" ")}`);

  // 当てる計画（表で決まった P1 だけ・場面は題→AIX の名→機能の札の順に上限 ENTRY_SCENE_MAX＝入口の kb-insert と同じ）
  const sk = applySceneSkip(est.filter((x) => x.r.priority === 1 && x.e.cls === "strong").map((x) => ({ id: x.r.id, add: x.e.scenes.slice(0, ENTRY_SCENE_MAX).map((s) => KB_SCENES[s].tag) })), parseSceneSkip(arg("skip")));
  if (sk.unused.length) throw new Error(`--skip が計画の札に当たらない（打ち間違い・もう無い札）: ${sk.unused.join(" ")}`);
  if (arg("skip")) console.log(`足さない札（--skip）: ${sk.skipped}札・札が全部外れて計画から外した行 ${est.filter((x) => x.r.priority === 1 && x.e.cls === "strong").length - sk.plan.length}`);
  const strongP1 = sk.plan;
  if (PREVIEW) {
    const pv = previewScenePlan(all as PreviewRow[], strongP1);
    // ⑤ 土台×場面の表: 本物の sceneGrid を前と後の行に当てる（DB を読み直さない）
    const g0 = await sceneGrid(fakeKbSb(all as PreviewRow[])), g1 = await sceneGrid(fakeKbSb(rowsAfterPlan(all as PreviewRow[], strongP1)));
    const gd = gridDiff(g0.grid, g1.grid);
    for (const l of previewLines(pv, { ja, grid: gd })) console.log(l);
    const pj = arg("preview-json");
    if (pj) {
      const id8s = (xs: string[]) => xs.map((x) => x.slice(0, 8));
      writeFileSync(pj, JSON.stringify({
        at: new Date().toISOString(), plan: pv.plan, missing: pv.missing, ok: pv.ok, okStrict: pv.okStrict, leave: pv.leave, pushed: pv.pushed, grid: gd,
        over8: pv.over8.map((x) => ({ id8: x.id.slice(0, 8), n: x.n })), title4: pv.title4.map((x) => ({ id8: x.id.slice(0, 8), scenes: x.scenes })),
        firstScene: pv.firstScene.map((x) => ({ id8: x.id.slice(0, 8), before: x.before, after: x.after })),
        scenes: pv.scenes.map((s) => ({ scene: s.scene, inScene: { enter: id8s(s.inScene.enter), leave: id8s(s.inScene.leave) },
          book: Object.fromEntries((["brain", "writer"] as const).map((k) => [k, { before: s.book[k].before, after: s.book[k].after, enter: s.book[k].enter.map((x) => ({ id8: x.id.slice(0, 8), why: x.why })), leave: s.book[k].leave.map((x) => ({ id8: x.id.slice(0, 8), why: x.why })) }])),
          pool: { inBefore: s.pool.inBefore, inAfter: s.pool.inAfter, kindBefore: s.pool.kindBefore, kindAfter: s.pool.kindAfter, inEnter: id8s(s.pool.inEnter), inLeave: id8s(s.pool.inLeave), enter: s.pool.enter.length, leave: s.pool.leave.length } })),
      }, null, 1));
      console.log(`下見を書いた（id の先頭8字と数だけ）: ${pj}`);
    }
  }
  const planOut = arg("plan-out");
  if (planOut) {
    const plan: SceneTagPlanRow[] = strongP1.map((x) => ({ id: x.id, title: "", priority: 1, llm: [], add: [...x.add], removeCandidates: [], keptDisagree: [] }));
    writeFileSync(planOut, JSON.stringify({ at: new Date().toISOString(), source: "kb-scene-fill（表・LLM 0）", plan }, null, 1));
    console.log(`計画を書いた（表で決まった P1 ${plan.length}行・題は書かない）: ${planOut}`);
  }
  const crossOut = arg("cross-out");
  if (crossOut) {
    const plan: SceneTagPlanRow[] = est.filter((x) => x.r.priority === 1 && x.e.cls === "cross")
      .map((x) => ({ id: x.r.id, title: "", priority: 1, llm: [], add: [KB_SCENES.other.tag], removeCandidates: [], keptDisagree: [] }));
    writeFileSync(crossOut, JSON.stringify({ at: new Date().toISOString(), source: "kb-scene-fill（原則の札だけ・人が確かめてから）", plan }, null, 1));
    console.log(`その他の候補の計画を書いた（P1 ${plan.length}行・人が確かめてから当てる）: ${crossOut}`);
  }
  const json = arg("json");
  if (json) {
    writeFileSync(json, JSON.stringify({
      at: new Date().toISOString(), watch: w,
      strong: est.filter((x) => x.e.cls === "strong").map((x) => ({ id8: x.r.id.slice(0, 8), p: x.r.priority, scenes: x.e.scenes, by: x.e.by })),
      cross: est.filter((x) => x.e.cls === "cross").map((x) => ({ id8: x.r.id.slice(0, 8), p: x.r.priority })),
      unknown: evid.map((y) => ({ id8: y.x.r.id.slice(0, 8), p: y.x.r.priority, evidence: y.ev })),
    }, null, 1));
    console.log(`分けを書いた: ${json}`);
  }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
