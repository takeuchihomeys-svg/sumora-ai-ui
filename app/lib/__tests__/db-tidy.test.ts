// DB の整理整頓の物差し — 2026-12-26 統括役（柱9 #1785・#1784・KB 80941503）
// 実行: npx tsx app/lib/__tests__/db-tidy.test.ts
import { CURRENT_OWNERS, TIDY_LINES, isStale, kbP1Share, nearDupPairs, openWorklog, similarity, tidyReds, trigrams, type TidyCounts } from "../db-tidy";

let passed = 0, failed = 0;
const it = (name: string, fn: () => void) => { try { fn(); passed++; console.log(`  ✓ ${name}`); } catch (e) { failed++; console.log(`  ✗ ${name}\n      ${e instanceof Error ? e.message : String(e)}`); } };
const eq = (a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`expected ${JSON.stringify(b)} but got ${JSON.stringify(a)}`); };
const ok = (c: unknown, m = "") => { if (!c) throw new Error("assert " + m); };

const NOW = Date.parse("2026-12-26T00:00:00Z");
const base: TidyCounts = {
  ledgerOpen: 100, ledgerOwnerOpen: 60, ledgerFoundGapOpen: 10, ledgerBuiltOffOpen: 20, ledgerDupPairs: 3, ledgerOldOwner: 0, ledgerStale14: 5,
  kbCurrent: 1000, kbP0: 5, kbP1: 300, kbNew7: 10, metricNames: 500, metricStale7: 20, metricTiny: 10, worklogOpen: 30, worklogOpen14: 0, ownerQuestionsOpen: 3,
};

console.log("db-tidy");
it("同じ文は近さ 1・共通の無い文は 0・空は 0", () => {
  eq(similarity("地図の穴: route:progress_60d/station=hearing", "地図の穴: route:progress_60d/station=hearing"), 1);
  eq(similarity("バックデータ", "見積書"), 0);
  eq(similarity("", "見積書"), 0);
  eq(similarity(null, undefined), 0);
});
it("3つ組は語の前に空白2つ・後ろに1つ（pg_trgm に近い形）", () => {
  const t = trigrams("ab");
  ok(t.has("  a") && t.has(" ab") && t.has("ab "), JSON.stringify([...t]));
  eq(t.size, 3);
  ok(trigrams("A・B").has("  a") && trigrams("A・B").has("  b"), "中点で語に分ける・小文字にする");
});
it("同じ型の自動の穴（作業員の名前だけ違う）は似た題の組になる・別の話は組にならない", () => {
  const rows = [
    { id: 1, title: "連携: 印が無い 作業員L2（ブレイン 15件・AIX・出口 0件）" },
    { id: 2, title: "連携: 印が無い 作業員R3（ブレイン 1件・AIX・出口 0件）" },
    { id: 3, title: "連携: 印が無い W2（ブレイン 1件・AIX・出口 0件）" },
    { id: 4, title: "見積書の初期費用の欄に保証会社の料金を足す" },
    { id: 5, title: "内覧の日時を会話から自動で記録する" },
  ];
  const r = nearDupPairs(rows);
  ok(r.pairs >= 2, `pairs=${r.pairs}`);
  ok(r.rows >= 3, `rows=${r.rows}`);
  ok(!r.examples.some((e) => e.a === "4" || e.b === "4" || e.a === "5" || e.b === "5"), "別の話は組にならない");
});
it("全く同じ題の2行は1組・題の無い行は数えない", () => {
  const r = nearDupPairs([{ id: 845, title: "連携の切れ目: 締め（場面で変わる締め）" }, { id: 847, title: "連携の切れ目: 締め（場面で変わる締め）" }, { id: 9, title: null }, { id: 10, title: "" }]);
  eq([r.pairs, r.rows], [1, 2]);
});
it("線を越えない時は赤 0", () => {
  eq(tidyReds(base), []);
});
it("12/26 1時の DB の値なら、似た題・今いない持ち主・14日・自動の穴・P1・P0・物差しが赤", () => {
  const c: TidyCounts = { ...base, ledgerOpen: 1127, ledgerOwnerOpen: 260, ledgerFoundGapOpen: 448, ledgerBuiltOffOpen: 391, ledgerDupPairs: 343, ledgerOldOwner: 326, ledgerStale14: 193,
    kbCurrent: 3222, kbP0: 25, kbP1: 1639, kbNew7: 213, metricNames: 2327, metricStale7: 331, metricTiny: 519 };
  const keys = tidyReds(c).map((r) => r.key);
  eq(keys, ["ledger_dup_pairs", "ledger_old_owner", "ledger_stale14", "ledger_found_gap_open", "kb_p1_share", "kb_p0", "metric_stale7"]);
  eq(kbP1Share(c), 50.9);
});
it("線ちょうどは赤にしない（越えたら赤）・数えていない物（null）は赤にしない", () => {
  eq(tidyReds({ ...base, ledgerDupPairs: TIDY_LINES.ledgerDupPairs, kbP0: TIDY_LINES.kbP0 }), []);
  eq(tidyReds({ ...base, metricStale7: null, metricNames: null, metricTiny: null }), []);
  eq(tidyReds({ ...base, ledgerOldOwner: 1 }).map((r) => r.key), ["ledger_old_owner"]);
});
it("分野の名前（#1886 ③）: 数えていない時は赤にしない・7日の行に辞書に無い名前か空が1行でもあれば赤", () => {
  eq(tidyReds({ ...base, ledgerAreaUnknown7: null, ledgerAreaEmpty7: null }), []);
  eq(tidyReds({ ...base, ledgerAreaUnknown7: 0, ledgerAreaEmpty7: 0 }), []);
  eq(tidyReds({ ...base, ledgerAreaUnknown7: 2, ledgerAreaEmpty7: 195 }).map((r) => r.key), ["ledger_area_unknown7", "ledger_area_empty7"]);
  eq([TIDY_LINES.ledgerAreaUnknown7, TIDY_LINES.ledgerAreaEmpty7], [0, 0]);
});
it("設計知見が0行でも割り算で壊れない", () => {
  eq(kbP1Share({ kbP1: 0, kbCurrent: 0 }), 0);
});
it("途中経過: task ごとの最後の行で数える（done・stopped で閉じる・14日より前の続きは old）", () => {
  const d = (s: string) => new Date(NOW - Number(s) * 86_400_000).toISOString();
  const r = openWorklog([
    { task: "A", status: "started", created_at: d("20") },
    { task: "A", status: "done", created_at: d("19") },
    { task: "B", status: "progress", created_at: d("20") },
    { task: "C", status: "progress", created_at: d("1") },
    { task: "C", status: "blocked", created_at: d("0.5") },
    { task: "D", status: "stopped", created_at: d("30") },
  ], NOW);
  eq(r, { open: 2, old: 1 });
});
it("14日進んでいない: 本当に進んだ時刻か作った時刻の新しい方で見る（注記の更新は見ない）", () => {
  const d = (n: number) => new Date(NOW - n * 86_400_000).toISOString();
  eq(isStale({ progress_at: null, created_at: d(20) }, NOW), true);
  eq(isStale({ progress_at: d(3), created_at: d(20) }, NOW), false);
  eq(isStale({ progress_at: d(30), created_at: d(2) }, NOW), false);
  eq(isStale({ created_at: d(15) }, NOW), true);
  eq(isStale({ progress_at: "壊れた時刻", created_at: d(1) }, NOW), false);
});
it("今いる持ち主の名簿は3人", () => {
  eq([...CURRENT_OWNERS], ["作業員W1", "作業員W2", "統括役"]);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
