// scripts/lib/__tests__/backlog-st2-shadow.test.ts — 2027-01-02 作業員W1（台帳 #2235）第2の竹内の見立て係の影（古い順の N本・4つの分け・効き目・採点・蛇口・朝の1行）
//   実行: npx tsx scripts/lib/__tests__/backlog-st2-shadow.test.ts
//   行は全部つくり物（番号・題の頭・日時・段だけ。本番の題・お客様の言葉・竹内さんの答えの本文は使わない）。
//   見る物: 柱のたどり（輪でも止まる）／外れの番の拾い（# の番号は拾わない）／効き目の順／分け v1（残すは効き目のある物だけ）と v2（根1〜3）／
//   並びと上限／採点（統括役だけ・2人・割れ・聞くを除いた当たり・先の1段違い）／蛇口（同じ頭の開いた行がある足し）／物差しの1行と朝の1行
import {
  pillarOf, missTurnsIn, effectOf, shadowClassV1Of, shadowClassOf, shadowListOf, shadowV1Of, shadowCountsOf, shadowClassText, scoreShadow, faucetHeadOf, faucetOf,
  shadowQdRowOf, shadowMorningLineOf, SHADOW_ROWS, SHADOW_LLM_BUDGET_USD, SHADOW_METRIC, type ShadowCtxRow, type ShadowEffect,
} from "../backlog-st2-shadow";
import type { St2PlanRow } from "../backlog-st2";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, note = "") { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${note}`); } }

// つくった台帳: 柱 1（柱3・作り中）→ 束 10（止まった束）→ 行 11・12 ／ 柱 1 → 行 13・14・15 ／ 柱 2（柱6・済み）→ 行 21 ／ 親なし 31 ／ 輪 41⇄42
const ctxRows: ShadowCtxRow[] = [
  { id: 1, title: "【絶対・柱3】つくった柱", parent_id: null, stage: "building", progress_at: "2027-01-01T00:00:00Z" },
  { id: 2, title: "【絶対・柱6】つくった柱", parent_id: null, stage: "done", progress_at: "2026-12-01T00:00:00Z" },
  { id: 10, title: "束: 「つくった型」3 本（柱 #1 の分）", parent_id: 1, stage: "todo", progress_at: null },
  { id: 11, title: "つくった型: 一つ目", parent_id: 10, stage: "todo", progress_at: null },
  { id: 12, title: "つくった型: 二つ目", parent_id: 10, stage: "todo", progress_at: null },
  { id: 13, title: "つくった行 13", parent_id: 1, stage: "todo", progress_at: null },
  { id: 14, title: "つくった行 14", parent_id: 1, stage: "todo", progress_at: null },
  { id: 15, title: "つくった行 15", parent_id: 1, stage: "todo", progress_at: null },
  { id: 16, title: "束: 「進んだ型」2 本（柱 #1 の分）", parent_id: 1, stage: "todo", progress_at: "2027-01-01T00:00:00Z" },
  { id: 21, title: "つくった行 21", parent_id: 2, stage: "todo", progress_at: null },
  { id: 31, title: "つくった行 31", parent_id: null, stage: "todo", progress_at: null },
  { id: 41, title: "輪の行 41", parent_id: 42, stage: "todo", progress_at: null },
  { id: 42, title: "輪の行 42", parent_id: 41, stage: "todo", progress_at: null },
];
const byId = new Map(ctxRows.map((r) => [r.id, r]));
const plan = (id: number, x: Partial<St2PlanRow> = {}): St2PlanRow => ({
  id, parent_id: byId.get(id)?.parent_id ?? null, ageDays: 20, order: 0, rank: 0, miss: 0, action: "keep", target: null, reason: "つくった訳", basis: "records",
  certainty: "仮説", confidence: "中", authority: "ask_batch", ownerRequest: false, evidence: [], st2: {}, ...x,
} as St2PlanRow);
const PIL: ShadowEffect = { kind: "柱", ref: "柱3（#1）" };
const NONE: ShadowEffect = { kind: "なし", ref: null };

console.log("柱のたどり・外れの番");
t("束の中の行は束の親の柱まで上がる", pillarOf(11, byId)?.no === 3 && pillarOf(11, byId)?.id === 1);
t("柱の直の子", pillarOf(13, byId)?.id === 1);
t("親なしは柱なし", pillarOf(31, byId) === null);
t("輪になっていても止まる", pillarOf(41, byId) === null);
t("表に無い行は柱なし", pillarOf(999, byId) === null);
const turns = new Set(["20001", "300002"]);
t("外れの番（5桁・6桁）を拾う", JSON.stringify(missTurnsIn("番 20001 と 300002 の外れ", turns)) === JSON.stringify(["20001", "300002"]));
t("# の付いた台帳の番号は拾わない", missTurnsIn("#20001 の続き", turns).length === 0);
t("外れの表に無い数は拾わない", missTurnsIn("番 20002", turns).length === 0);
t("長い数の一部は拾わない", missTurnsIn("1200011", turns).length === 0);

console.log("効き目の順（外れの番 → 根の鍵の外れ → 柱 → なし）");
const e1 = effectOf({ id: 13, title: "つくった行 番 20001", next_step: null }, { byId, missTurns: turns, miss: { n: 3, refs: ["det:つくった"] } });
t("題の外れの番が先", e1.kind === "外れの番" && e1.ref === "番 20001");
const e1b = effectOf({ id: 13, title: "つくった行", next_step: "番 300002 を直す\n番 20001 は2行目" }, { byId, missTurns: turns });
t("次の一手は1行目だけ読む", e1b.kind === "外れの番" && e1b.ref === "番 300002");
const e2 = effectOf({ id: 13, title: "つくった行", next_step: null }, { byId, missTurns: turns, miss: { n: 3, refs: ["det:つくった"] } });
t("次は根の鍵の外れ", e2.kind === "外れの番" && (e2.ref ?? "").startsWith("外れ 3"));
t("外れが無ければ柱", effectOf({ id: 13, title: "つくった行", next_step: null }, { byId, missTurns: turns, miss: { n: 0, refs: [] } }).kind === "柱");
t("柱も無ければ なし", effectOf({ id: 31, title: "つくった行", next_step: null }, { byId, missTurns: turns }).kind === "なし");

console.log("分け v1（見立て係の見立てのまま・残すは効き目のある物だけ）");
t("残す＋効き目 → 残す", shadowClassV1Of(plan(13), PIL).cls === "残す");
t("残す＋効き目なし（言葉の重なり）→ やめる", shadowClassV1Of(plan(31), NONE).cls === "やめる");
t("残す＋効き目なし（今も有効な決め）→ 聞く", shadowClassV1Of(plan(31, { basis: "kb_current" }), NONE).cls === "聞く");
const b1 = shadowClassV1Of(plan(11, { action: "bundle", target: 10, basis: "bundle_parent" }), PIL);
t("束ねる → まとめる（先はそのまま）", b1.cls === "まとめる" && b1.target === 10);
t("やめる → やめる", shadowClassV1Of(plan(13, { action: "drop", target: 5, basis: "switch_dropped" }), PIL).cls === "やめる");
t("分からない → 聞く", shadowClassV1Of(plan(13, { action: "ask", basis: "none" }), PIL).cls === "聞く");

console.log("分け v2（根1〜3）");
const r1 = shadowClassOf(plan(13, { action: "drop", target: 5, basis: "redetect_done" }), PIL, byId);
t("根1: 閉じた後にまた出た → 生きている柱へまとめる", r1.cls === "まとめる" && r1.target === 1 && r1.rule === "根1 閉じた後にまた出た");
const r1x = shadowClassOf(plan(21, { action: "drop", target: 5, basis: "redetect_done" }), PIL, byId);
t("根1: 柱が済んでいれば v1 のまま（やめる）", r1x.cls === "やめる" && r1x.rule === "v1");
const r2 = shadowClassOf(plan(11, { action: "bundle", target: 10, basis: "bundle_parent" }), PIL, byId);
t("根2: 一度も進んでいない束 → 束の親へ", r2.cls === "まとめる" && r2.target === 1 && r2.rule === "根2 止まった束の親へ");
const r2x = shadowClassOf(plan(13, { action: "bundle", target: 16, basis: "bundle_match" }), PIL, byId);
t("根2: 進んだ束はそのまま", r2x.target === 16 && r2x.rule === "v1");
const r2y = shadowClassOf(plan(13, { action: "bundle", target: 14, basis: "same_head" }), PIL, byId);
t("根2: 束でない先（同じ型の一番古い行）はそのまま", r2y.target === 14 && r2y.rule === "v1");
const r3 = shadowClassOf(plan(13, { action: "ask", basis: "none" }), PIL, byId);
t("根3: 材料なし＋生きている柱 → 柱へまとめる", r3.cls === "まとめる" && r3.target === 1 && r3.rule === "根3 材料なしは柱へ");
t("根3: 柱なしは 聞く のまま", shadowClassOf(plan(31, { action: "ask", basis: "none" }), NONE, byId).cls === "聞く");
t("根3: スイッチ名が無い（switch_absent）は 聞く のまま", shadowClassOf(plan(13, { action: "ask", basis: "switch_absent" }), PIL, byId).cls === "聞く");
t("表が無ければ v1 と同じ", shadowClassOf(plan(13, { action: "ask", basis: "none" }), PIL).rule === "v1");

console.log("分け v2（根4 地図の穴はやめない・01/02 夜 統括役）");
// 地図の穴の行（題「地図の穴: 」）: 51＝止まった束 10 の中（柱 1 は作り中）・52＝親なし・53＝済んだ柱 2 の子
const byIdH = new Map<number, ShadowCtxRow>([...ctxRows,
  { id: 51, title: "地図の穴: situation:match/scene=つくった場面", parent_id: 10, stage: "todo", progress_at: null },
  { id: 52, title: "地図の穴: situation:match/scene=つくった場面の二", parent_id: null, stage: "todo", progress_at: null },
  { id: 53, title: "地図の穴: situation:match/scene=つくった場面の三", parent_id: 2, stage: "todo", progress_at: null },
].map((r) => [r.id, r]));
const g41 = shadowClassOf(plan(51, { action: "drop", target: 5, basis: "switch_dropped" }), PIL, byIdH);
t("根4: 地図の穴の行のやめる → 生きている柱へまとめる", g41.cls === "まとめる" && g41.target === 1 && g41.rule === "根4 地図の穴はやめない" && g41.why.includes("同じ鍵の行が立つ"), JSON.stringify(g41));
const g42 = shadowClassOf(plan(52, { action: "keep", basis: "records" }), NONE, byIdH);
t("根4: 効き目なしの残す（v1 でやめる）も、柱が無ければ 聞く", g42.cls === "聞く" && g42.target === null && g42.rule === "根4 地図の穴はやめない", JSON.stringify(g42));
const g43 = shadowClassOf(plan(53, { action: "drop", target: 5, basis: "kb_retired" }), PIL, byIdH);
t("根4: 柱が済んでいれば 聞く（済んだ柱へはまとめない）", g43.cls === "聞く" && g43.target === null && g43.rule === "根4 地図の穴はやめない", JSON.stringify(g43));
const g44 = shadowClassOf(plan(51, { action: "drop", target: 5, basis: "redetect_done" }), PIL, byIdH);
t("根1 が先に当たる物は根1 のまま（根4 は やめる に残った物だけ）", g44.rule === "根1 閉じた後にまた出た" && g44.target === 1, JSON.stringify(g44));
t("地図の穴でない行のやめるはそのまま", shadowClassOf(plan(13, { action: "drop", target: 5, basis: "switch_dropped" }), PIL, byIdH).cls === "やめる");
const g45 = shadowClassOf(plan(51, { action: "bundle", target: 1966, basis: "map_hole_root" }), PIL, byIdH);
t("地図の穴の行のまとめる（根の行へ）は触らない", g45.cls === "まとめる" && g45.target === 1966 && g45.rule === "v1", JSON.stringify(g45));
t("表が無ければ 根4 も当てない（v1 のまま）", shadowClassOf(plan(51, { action: "drop", target: 5, basis: "switch_dropped" }), PIL).cls === "やめる");

console.log("一覧の並びと上限・数え");
const rows = [plan(13, { ageDays: 30 }), plan(11, { ageDays: 40, action: "bundle", target: 10, basis: "bundle_parent" }), plan(12, { ageDays: 40, action: "bundle", target: 10, basis: "bundle_parent" }),
  plan(14, { ageDays: 10, action: "drop", target: 5, basis: "redetect_done" }), plan(31, { ageDays: 50, ownerRequest: true }), plan(15, { ageDays: 35, action: "ask", basis: "none" })];
const effOf = (p: St2PlanRow) => effectOf({ id: p.id, title: "", next_step: null }, { byId, missTurns: turns });
const list = shadowListOf(rows, effOf, 4, byId);
t("古い順（日数の多い順・同じなら番号の小さい順）で上限まで", JSON.stringify(list.map((r) => r.id)) === JSON.stringify([31, 11, 12, 15]));
t("既定の本数は 30", SHADOW_ROWS === 30 && SHADOW_LLM_BUDGET_USD === 0);
t("竹内さんの印の行は閉じる人が竹内さん", list[0].closeBy === "竹内さん" && list[0].ownerRequest);
t("竹内さんの印の行（効き目なしの残す）は やめる", list[0].cls === "やめる");
t("v1 の分けも残る", list[1].v1.cls === "まとめる" && list[1].v1.target === 10 && list[1].target === 1);
t("v1 だけの一覧", JSON.stringify(shadowV1Of(list).map((r) => r.target)) === JSON.stringify([null, 10, 10, null]));
const all = shadowListOf(rows, effOf, 30, byId);
const cnt = shadowCountsOf(all, rows);
t("4つの分けの数", cnt.n === 6 && cnt.byClass["まとめる"] === 4 && cnt.byClass["残す"] === 1 && cnt.byClass["やめる"] === 1 && cnt.byClass["聞く"] === 0, JSON.stringify(cnt.byClass));
t("効き目の数", cnt.byEffect["柱"] === 5 && cnt.byEffect["なし"] === 1);
t("残すの見立てで効き目が書けなかった数", cnt.keepNoEffect === 1 && cnt.ownerRequest === 1);

console.log("採点");
t("分けの字を読む", shadowClassText("残す 柱3") === "残す" && shadowClassText("まとめる #1") === "まとめる" && shadowClassText("束ねる") === "まとめる" && shadowClassText("やめる（済んだ）") === "やめる" && shadowClassText("聞く") === "聞く" && shadowClassText("分からない") === "聞く" && shadowClassText("") === null && shadowClassText("ほか") === null);
const labels = {
  "31": { boss: "やめる", w1: "やめる" },
  "11": { boss: "まとめる", bossTarget: 1, w1: "まとめる" },
  "12": { boss: "まとめる", bossTarget: 99, w1: "残す 柱3" },
  "15": { boss: "やめる", w1: "やめる" },
  "14": { boss: "まとめる", bossTarget: 16 },
};
const parentOf = (id: number) => byId.get(id)?.parent_id ?? null;
const s1 = scoreShadow(all, labels, { bossOnly: true, parentOf });
t("統括役だけ: 分けのある行が正解", s1.gold === 5 && s1.labeled === 5);
t("統括役だけ: 当たり（31 やめる・11 まとめる・12 まとめる・14 まとめる）", s1.hits === 4 && s1.rate === 80, JSON.stringify({ h: s1.hits, r: s1.rate }));
t("先の当たり（11 → #1）と1段違い（14 → #1 は正解 #16 の親）", s1.targetGold === 3 && s1.targetHits === 1 && s1.targetNear === 1, JSON.stringify({ g: s1.targetGold, h: s1.targetHits, n: s1.targetNear }));
t("取り違えの表", s1.confusion["やめる→まとめる"] === 1 && s1.confusion["まとめる→まとめる"] === 3 && s1.confusion["やめる→やめる"] === 1);
t("聞くを除いた当たり", s1.decided === 5 && s1.decidedHits === 4);
const s2 = scoreShadow(all, labels);
t("2人: 割れた行は正解にしない（竹内さんの問いの候補）", JSON.stringify(s2.split) === JSON.stringify([12]) && s2.bossW1.n === 4 && s2.bossW1.agree === 3);
t("2人: w1 の無い行は正解にしない", s2.gold === 3 && s2.hits === 2, JSON.stringify({ g: s2.gold, h: s2.hits }));
t("2人: 片方ずつの当たり", s2.vsBoss.n === 5 && s2.vsBoss.hit === 4 && s2.vsW1.n === 4 && s2.vsW1.hit === 2);
t("分けの無い一覧は rate なし", scoreShadow(all, {}).rate === null);

console.log("蛇口（新しい行の元）");
const now = Date.parse("2027-01-02T00:00:00Z");
const fr = (id: number, title: string, at: string, x: { stage?: string; origin?: string; parent_id?: number | null; done_at?: string | null } = {}) =>
  ({ id, title, stage: x.stage ?? "todo", origin: x.origin ?? "found_gap", parent_id: x.parent_id === undefined ? 1 : x.parent_id, created_at: at, done_at: x.done_at ?? null, updated_at: x.done_at ?? at });
const frows = [
  fr(100, "つくった詰まり: 一つ目", "2026-12-20T00:00:00Z"),
  fr(101, "つくった詰まり: 二つ目", "2026-12-30T00:00:00Z"),
  fr(102, "つくった詰まり: 三つ目", "2026-12-31T00:00:00Z", { stage: "done", done_at: "2027-01-01T00:00:00Z" }),
  fr(103, "つくった詰まり: 四つ目", "2027-01-01T12:00:00Z", { parent_id: 2 }),
  fr(104, "頭の無い行", "2027-01-01T00:00:00Z"),
  fr(105, "頭の無い行", "2027-01-01T01:00:00Z"),
  fr(106, "束: 「つくった型」2 本（柱 #1 の分）", "2027-01-01T00:00:00Z", { origin: "bundle" }),
  fr(107, "別の頭: 一つ目", "2027-01-01T00:00:00Z", { origin: "owner_request" }),
  fr(108, "別の頭: 二つ目", "2027-01-01T05:00:00Z", { origin: "owner_request" }),
];
t("頭の語（束・頭なし）", faucetHeadOf("つくった詰まり: 一つ目") === "つくった詰まり" && faucetHeadOf("束: 「x」") === "束" && faucetHeadOf("頭の無い行") === "(頭なし)");
const f = faucetOf(frows, now, 7);
t("7日の行だけ数える（100 は外）", f.total === 8 && f.days === 7 && f.perDay === 1.1, JSON.stringify({ t: f.total, p: f.perDay }));
t("origin ごとの数", f.byOrigin["found_gap"] === 5 && f.byOrigin["owner_request"] === 2 && f.byOrigin["bundle"] === 1);
const h1 = f.heads.find((h) => h.head === "つくった詰まり")!;
t("型ごとの数と済み", h1.n === 3 && h1.done === 1 && h1.open === 2);
t("同じ頭・同じ親の開いた行が先にある足し（101 は 100・102 は 100 と 101。103 は親が違う）", h1.dupAtBirth === 2, String(h1.dupAtBirth));
t("頭なしは重なりに数えない", (f.heads.find((h) => h.head === "(頭なし)")?.dupAtBirth ?? -1) === 0);
t("別の型の重なり（108 は 107）", f.heads.find((h) => h.head === "別の頭")?.dupAtBirth === 1 && f.dupAtBirth === 3);
t("多い順", f.heads[0].head === "つくった詰まり");

console.log("物差しの1行と朝の1行");
const qd = shadowQdRowOf("2027-01-02", { total: 141, counts: cnt, faucet: f, score: s1, scoreV1: scoreShadow(shadowV1Of(all), labels, { bossOnly: true }), planByAction: { keep: 2 }, byRule: { v1: 2 } });
const det = qd.detail as Record<string, any>;
t("物差しの名と数", qd.metric === SHADOW_METRIC && qd.scope === "all" && qd.value === 6 && qd.n === 141);
t("中身（分け・効き目・蛇口・採点・影の印・費用 0）", det.by_class["まとめる"] === 4 && det.by_effect["柱"] === 5 && det.faucet.total === 8 && det.faucet.top.length <= 5 && det.score.hits === 4 && det.score.target_near === 1 && det.score_v1.gold === 5 && det.shadow === true && det.llm_usd === 0);
const line = shadowMorningLineOf([{ day: "2027-01-01", metric: SHADOW_METRIC, value: 1, n: 1, detail: {} }, qd]);
t("朝の1行は新しい晩を読む", line.includes("2027-01-02") && line.includes("止まった行 141") && line.includes("まとめる 4"), line);
t("朝の1行に採点と v1", line.includes("採点 4/5") && line.includes("見立てのまま"), line);
t("朝の1行に蛇口", line.includes("蛇口 7日 8行") && line.includes("同じ頭の開いた行がある足し 3"), line);
t("行が無ければ まだ", shadowMorningLineOf([]).includes("まだ書いていない"));

console.log(`\n${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
