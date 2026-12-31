// scripts/lib/kb-scene-estimate.ts（台帳 #506・設計知見の場面の札を決まった表で推定）の試験。題・札は作った物だけ（本番の行の文は入れない）
// 実行: npx tsx scripts/lib/__tests__/kb-scene-estimate.test.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { estimateKbScenes, entrySceneTags, isSceneRuleTarget, hasSceneTag, kbSceneUntaggedLine, AIX_LABEL_SCENES, TAG_SCENES, CROSS_TAGS, SCENE_KEYS, ENTRY_SCENE_MAX, SCENE_NAMES_JA, type SceneRow } from "../kb-scene-estimate";
import { KB_SCENES } from "../../../app/lib/design-knowledge-rag";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra?: unknown) => { if (cond) pass++; else { fail++; console.error("✕", name, extra !== undefined ? JSON.stringify(extra) : ""); } };
const ROOT = join(__dirname, "..", "..", "..");
const src = (p: string) => readFileSync(join(ROOT, p), "utf8");
const R = (title: string, tags: string[] | null, priority: number | null = 1): SceneRow => ({ title, tags, priority });
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// ── 対象の定義（owner-feedback-check の前の数えと同じ） ──
{
  ok("対象: P1・札 AIX", isSceneRuleTarget(R("ボタンの決め", ["AIX"])));
  ok("対象: P0・題に返信", isSceneRuleTarget(R("返信の締めの決め", ["竹内さんの決定"], 0)));
  ok("対象外: P2", !isSceneRuleTarget(R("返信の締めの決め", ["AIX"], 2)));
  ok("対象外: 段なし（null）", !isSceneRuleTarget(R("返信の締めの決め", ["AIX"], null)));
  ok("対象外: 拡張の行", !isSceneRuleTarget(R("AIX の画面の決め", ["AIX", "Chrome拡張"])));
  ok("対象外: 返信・AIX の札も題の語も無い", !isSceneRuleTarget(R("毎朝の点検の順", ["統括"])));
  ok("札の有無: 場面:その他 も札あり", hasSceneTag(R("x", ["場面:その他"])) && !hasSceneTag(R("x", ["AIX"])) && !hasSceneTag(R("x", null)));
}

// ── 3つの層 ──
{
  const t = estimateKbScenes(R("【決定】内覧の後の一手", ["竹内さんの決定"]));
  ok("①題の型: 内覧 → 内覧（題）", t.by.title.includes("viewing") && t.cls === "strong" && t.scenes[0] === "viewing", t);
  const a = estimateKbScenes(R("【決定】AIX【物件確認した】の物件名の初期値", ["AIX", "竹内さんの決定"]));
  ok("②AIX の名: 物件確認した → 物件を送ってきた・質問", eq(a.by.aix, ["property_share", "question"]) && !a.by.title.length && a.cls === "strong", a);
  const k = estimateKbScenes(R("【決定】AIX【管理会社に確認した】のピッカー", ["AIX"]));
  ok("②AIX の名: 管理会社に確認した → 質問", eq(k.by.aix, ["question"]), k);
  const s = estimateKbScenes(R("【決定】AIX【全力サポート】の後の一手", ["AIX"]));
  ok("②AIX の名: 全力サポート → 物件を送る", eq(s.by.aix, ["property_send"]), s);
  const g = estimateKbScenes(R("【決定】2通目の理由の書き方", ["AIX", "2通目"]));
  ok("③機能の札: 2通目 → 物件を送る", eq(g.by.tag, ["property_send"]) && g.cls === "strong", g);
  const c = estimateKbScenes(R("AIX の判断の点検の順", ["AIX", "分析強化の原則"]));
  ok("原則の札だけ → その他の候補（場面は空）", c.cls === "cross" && !c.scenes.length, c);
  const u = estimateKbScenes(R("AIX のボタンの重さ", ["AIX", "竹内さんの決定"]));
  ok("どれにも当たらない → 分からない（推測で埋めない）", u.cls === "unknown" && !u.scenes.length, u);
  const tg = estimateKbScenes(R("内覧の決め", ["場面:内覧"]));
  ok("札のある行は tagged（層の当たりは返す）", tg.cls === "tagged" && tg.by.title.includes("viewing"), tg);
  const many = estimateKbScenes(R("【決定】内覧の後の見積書と申込へ！と物件確認した", ["2通目"]));
  ok("層の順: 題→AIX の名→機能の札・重なりは1つ", many.scenes.indexOf("viewing") < many.scenes.indexOf("property_share") && new Set(many.scenes).size === many.scenes.length, many);
}

// ── 入口で足す札 ──
{
  const e1 = entrySceneTags(R("【決定】AIX【物件確認した】の初期値", ["AIX"]));
  ok("入口: 対象の行は AIX の名の札を足す", eq(e1.add, ["場面:物件を送ってきた", "場面:質問"]) && !e1.warn, e1);
  const e2 = entrySceneTags(R("AIX のボタンの重さ", ["AIX"]));
  ok("入口: 推定できない対象の行は足さずに warn", !e2.add.length && e2.warn, e2);
  const e3 = entrySceneTags(R("内覧の画面の実装", ["内覧"], 2));
  ok("入口: P2 は題の型だけ（機能の札では足さない）", eq(e3.add, ["場面:内覧"]) && !e3.warn, e3);
  const e3b = entrySceneTags(R("カレンダーの画面の実装", ["内覧"], 2));
  ok("入口: P2 は札だけでは足さない・warn もしない", !e3b.add.length && !e3b.warn, e3b);
  const e4 = entrySceneTags(R("【決定】AIX【物件確認した】", ["AIX", "場面:質問"]));
  ok("入口: 札が1つでもある行は触らない", !e4.add.length && !e4.warn, e4);
  const e5 = entrySceneTags(R("【決定】内覧の後の見積書と申込へ！と物件確認した", ["AIX", "2通目"]));
  ok(`入口: 上限 ${ENTRY_SCENE_MAX} まで`, e5.add.length === ENTRY_SCENE_MAX, e5);
  ok("入口の上限は3（kb-scene-tag の DeepSeek の問いの最大3と同じ）", ENTRY_SCENE_MAX === 3);
  const e6 = entrySceneTags(R("AIX の判断の点検の順", ["AIX", "汎用"]));
  ok("入口: 原則の札だけの行は その他 を自動で付けない（warn）", !e6.add.length && e6.warn, e6);
}

// ── 見張りの1行 ──
{
  const now = Date.parse("2026-12-25T10:00:00Z");
  const rows = [
    { ...R("【決定】AIX【物件確認した】", ["AIX"]), created_at: "2026-12-24T00:00:00Z" },
    { ...R("AIX の判断の点検の順", ["AIX", "汎用"]), created_at: "2026-11-01T00:00:00Z" },
    { ...R("AIX のボタンの重さ", ["AIX"]), created_at: "2026-12-20T00:00:00Z" },
    { ...R("内覧の決め", ["AIX", "場面:内覧"]), created_at: "2026-12-24T00:00:00Z" },
    { ...R("返信の決め", ["AIX"], 2), created_at: "2026-12-24T00:00:00Z" },
  ];
  const w = kbSceneUntaggedLine(rows, now, 7);
  ok("見張り: 札なしの対象 3・入口 2（12/24 と 12/20）・赤", w.total === 3 && w.entry === 2 && w.red, w);
  ok("見張り: 分けの合計＝札なし", w.byCls.strong + w.byCls.cross + w.byCls.unknown === w.total && w.byCls.strong === 1 && w.byCls.cross === 1 && w.byCls.unknown === 1, w.byCls);
  const g = kbSceneUntaggedLine(rows.filter((r) => r.created_at < "2026-12-01"), now, 7);
  ok("見張り: 入口の漏れが無ければ緑", !g.red && g.entry === 0 && g.total === 1, g);
  ok("見張り: 行に数が出る", /札なし.*3行・直近7日の入口 2行/.test(w.line), w.line);
  const one = kbSceneUntaggedLine(rows.filter((r) => r.created_at !== "2026-12-20T00:00:00Z"), now, 7);
  ok("見張り: 入口の漏れが1つでも赤", one.entry === 1 && one.red, one);
}

// ── 自己点検（表の形） ──
{
  const valid = new Set(SCENE_KEYS);
  ok("表: AIX の名の場面は全部 正しい鍵（その他は無い）", AIX_LABEL_SCENES.every((x) => x.scenes.length > 0 && x.scenes.every((s) => valid.has(s))));
  ok("表: AIX の名の型は自分の名に当たる", AIX_LABEL_SCENES.every((x) => x.re.test(x.label)), AIX_LABEL_SCENES.filter((x) => !x.re.test(x.label)).map((x) => x.label));
  ok("表: 機能の札の場面は全部 正しい鍵", Object.values(TAG_SCENES).every((ss) => ss.length > 0 && ss.every((s) => valid.has(s))));
  ok("表: 原則の札は機能の札の表と重ならない", [...CROSS_TAGS].every((t) => !(t in TAG_SCENES)));
  ok("表: 場面の鍵は KB_SCENES と同じ（その他を除く 9）", SCENE_KEYS.length === Object.keys(KB_SCENES).length - 1 && !SCENE_KEYS.includes("other" as never));
  ok("表: ⚠ の文の場面の名は9つ", SCENE_NAMES_JA.split("・").length === SCENE_KEYS.length);
  // 悪い入力: 表に「その他」を入れたら止まるか（自己点検の自己点検）
  const bad = [...AIX_LABEL_SCENES, { label: "x", re: /x/, scenes: ["other"] as never }];
  ok("自己点検: その他の入った表は止まる", !bad.every((x) => (x.scenes as string[]).every((s) => valid.has(s as never))));
}

// ── 構造: 入口2つと数えが同じ表を使う・埋める台本は DB に書かない ──
{
  const ki = src("scripts/kb-insert.ts");
  const iEntry = ki.indexOf("entrySceneTags("), iTree = ki.indexOf("planP0Insert("), iIns = ki.indexOf('.from("system_design_thinking").insert(rows)');
  ok("kb-insert: P0 の木の後・insert の前で entrySceneTags", iEntry > iTree && iEntry < iIns && iTree > 0, { iEntry, iTree, iIns });
  ok("kb-insert: 推定できない時の ⚠ がある", /es\.warn/.test(ki) && ki.includes("場面が推定できない"));
  const oq = src("scripts/owner-questions.ts");
  const fn = oq.slice(oq.indexOf("async function insertKb"), oq.indexOf(".insert([row])"));
  ok("owner-questions: insertKb の insert の前で entrySceneTags", fn.includes("entrySceneTags(") && fn.length > 0);
  const fc = src("scripts/owner-feedback-check.ts");
  ok("owner-feedback-check: 定義は isSceneRuleTarget・hasSceneTag（同じ式の写しを持たない）", fc.includes("isSceneRuleTarget(r) && !hasSceneTag(r)") && !fc.includes("generate-reply|返信|内覧|見積書|申込|TPO)$/.test(t)"));
  ok("owner-feedback-check: 題の形は前と同じ（台帳の重なりの鍵）", fc.includes("`場面で分かれていない返信・AIX の決まり（P0/P1・札「場面:」なし）${noScene.length}行`"));
  const fill = src("scripts/kb-scene-fill.ts");
  ok("kb-scene-fill: DB に書かない（update・insert・upsert・delete が無い）", !/\.(?:update|insert|upsert|delete)\(/.test(fill));
  ok("kb-scene-fill: P0 は計画に入れない", /priority === 1 && x\.e\.cls === "strong"/.test(fill) && /priority === 1 && x\.e\.cls === "cross"/.test(fill));
  ok("kb-scene-fill: 計画に題を書かない", (fill.match(/title: ""/g) ?? []).length === 2 && !/title: x\.r\.title/.test(fill));
}

console.log(`kb-scene-estimate: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
