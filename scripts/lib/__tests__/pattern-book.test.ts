// scripts/lib/__tests__/pattern-book.test.ts — 型の帳面（#1601・KB c172733e・fb274b38 の原則7）の構造の試験
//   文言の有無でなく構造を見る: 帳面の自己点検が空・分野は辞書の正式の名前・物差しの書き手のファイルがあり物差しの頭を書いている・
//   7日の窓・範囲・悪くなった組（割合で比べる物も）・試験のファイル・原則7 の判定に乗る・流れの点検と正本につながっている。
//   壊した帳面（鍵の重なり・なぜが2段・辞書に無い分野・無い親・行き先の無い型・書き手でない書き手・名に数・同じ物差し2回）を止める自己点検も。
//   実行: npx tsx scripts/lib/__tests__/pattern-book.test.ts
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PATTERN_BOOK, patternBookProblems, patternBookMetrics, patternPairStates, patternBookFact, type PatternEntry, type PatternMetricRow } from "../pattern-book";
import { LEDGER_AREAS } from "../../../app/lib/ledger-area-dict";
import { EXAM_THINKING_PRINCIPLES, principleVerdict, type PrincipleFact } from "../exam-thinking-canon";

const ROOT = join(__dirname, "..", "..", "..");
const AREAS = new Set(LEDGER_AREAS.map((a) => a.name));
let ok = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; } catch (e) { console.error(`✕ ${name}`); throw e; } };
const NOW = Date.parse("2026-12-28T00:00:00Z"); // JST 12/28 9:00
const P7 = EXAM_THINKING_PRINCIPLES.find((p) => p.key === "doubt_spread")!;
const withSrc = (f: PrincipleFact): PrincipleFact => ({ ...f, sources: P7.sources.map(() => ({})) });

// ① 帳面の形
t("帳面の自己点検が空", () => assert.deepEqual(patternBookProblems(PATTERN_BOOK, AREAS), []));
t("12/24 の型 T1〜T7 と 12/28 の見つけ T8〜T13 が全部ある（#1601 の書き置きの順）", () =>
  assert.deepEqual(PATTERN_BOOK.map((p) => p.key), ["T1", "T2", "T3", "T4", "T5", "T6", "T7", "T8", "T9", "T10", "T11", "T12", "T13"]));
t("応用の繰り返し: 当てた先で見つけた型は親の型を持つ（T4←T2・T8←T1・T9←T10・T13←T12）", () => {
  const from = Object.fromEntries(PATTERN_BOOK.filter((p) => p.from).map((p) => [p.key, p.from]));
  assert.deepEqual(from, { T4: "T2", T8: "T1", T9: "T10", T13: "T12" });
});
t("物差しの書き手のファイルがあり、物差しの頭を書いている（T8 を帳面にも当てる）", () => {
  for (const p of PATTERN_BOOK) for (const d of p.domains) {
    if (d.how.kind !== "metric") continue;
    const f = join(ROOT, d.how.writer);
    assert.ok(existsSync(f), `${p.key}×${d.area}: 書き手 ${d.how.writer} が無い`);
    const head = d.how.metric.slice(0, d.how.metric.indexOf(":") + 1);
    assert.ok(readFileSync(f, "utf8").includes(head), `${p.key}×${d.area}: 書き手 ${d.how.writer} に ${head} が無い`);
  }
});
t("帳面が読む物差しは重ならない名前の一覧（流れの点検はこの一覧だけを読む）", () => {
  const ms = patternBookMetrics();
  assert.equal(new Set(ms).size, ms.length);
  assert.equal(ms.length, 17); // 12/28 #1970 で T5 × 返信（reply_match_28d:snapshot_gap）を足した
  assert.ok(ms.includes("backdata:missing_turns") && ms.includes("brain:material_timeout:near_opinion"));
});
t("当てた分野の無い型も行に残す（T7・T9 は次に当てる分野だけ・T5 は 12/28 #1970 で返信に当てた）", () => {
  const empty = PATTERN_BOOK.filter((p) => !p.domains.length).map((p) => p.key);
  assert.deepEqual(empty, ["T7", "T9"]);
  for (const k of empty) assert.ok(PATTERN_BOOK.find((p) => p.key === k)!.next.length > 0, k);
});

// ② 壊した帳面を止める（悪い入力）
const base = PATTERN_BOOK[0];
const bad = (e: Partial<PatternEntry>) => patternBookProblems([{ ...base, ...e } as PatternEntry, ...PATTERN_BOOK.slice(1)], AREAS);
const has = (xs: string[], w: string) => xs.some((x) => x.includes(w));
t("壊れた帳面: 鍵が重なる", () => assert.ok(has(patternBookProblems([base, base], AREAS), "重なる")));
t("壊れた帳面: なぜが3段でない", () => assert.ok(has(bad({ why: ["a", "b", ""] as unknown as PatternEntry["why"] }), "3段")));
t("壊れた帳面: 分野が辞書の正式の名前でない（英語の名前）", () => assert.ok(has(bad({ domains: [{ ...base.domains[0], area: "reply" }] }), "正式の名前")));
t("壊れた帳面: 次に当てる分野が辞書に無い", () => assert.ok(has(bad({ next: [{ area: "brain", ja: "x" }] }), "次に当てる分野")));
t("壊れた帳面: 親の型が帳面に無い", () => assert.ok(has(bad({ from: "T99" }), "親の型")));
t("壊れた帳面: 当てた分野も次に当てる分野も無い", () => assert.ok(has(bad({ domains: [], next: [] }), "当てた分野も次に当てる分野も無い")));
t("壊れた帳面: 書き手が台本のファイルでない（T8）", () => assert.ok(has(bad({ domains: [{ ...base.domains[0], how: { kind: "metric", metric: "tidy:x", writer: "どこか", dir: "down" } }] }), "書き手")));
t("壊れた帳面: 物差しの名前に頭が無い", () => assert.ok(has(bad({ domains: [{ ...base.domains[0], how: { kind: "metric", metric: "x", writer: "scripts/x.ts", dir: "down" } }] }), "頭が無い")));
t("壊れた帳面: 名に数（台帳の題が毎回変わる）", () => assert.ok(has(bad({ title: "作ったまま止まる 159本" }), "数を含む")));
t("壊れた帳面: 同じ物差しを2回当てた", () => assert.ok(has(bad({ domains: [base.domains[0], base.domains[0]] }), "2回")));
t("壊れた帳面: 試験のファイルが .test.ts でない", () => assert.ok(has(bad({ domains: [{ ...base.domains[0], how: { kind: "test", path: "app/lib/x.ts" } }] }), ".test.ts")));
t("壊れた帳面: 設計知見の id8 の形が違う", () => assert.ok(has(bad({ kb: ["c172733"] }), "id8")));

// ③ 組の今（純）
const book1: PatternEntry[] = [{
  ...base, key: "T1", from: undefined, next: [],
  domains: [
    { area: "改善の流れ", how: { kind: "metric", metric: "tidy:a", writer: "scripts/x.ts", dir: "down" }, ja: "a", since: "2026-12-26" },
    { area: "物差し", how: { kind: "metric", metric: "tidy:b", writer: "scripts/x.ts", dir: "up" }, ja: "b", since: "2026-11-01" },
    { area: "把握", how: { kind: "metric", metric: "w:c", writer: "scripts/x.ts", scope: "draft", dir: "up" }, ja: "c", since: "2026-11-01" },
    { area: "ブレイン", how: { kind: "metric", metric: "own:r", writer: "scripts/x.ts", dir: "up", ratio: true }, ja: "r", since: "2026-11-01" },
    { area: "DB", how: { kind: "metric", metric: "tidy:old", writer: "scripts/x.ts", dir: "down" }, ja: "old", since: "2026-11-01" },
    { area: "試験", how: { kind: "test", path: "app/lib/__tests__/x.test.ts" }, ja: "t", since: "2026-12-27" },
  ],
}];
const rows: PatternMetricRow[] = [
  { day: "2026-12-21", metric: "tidy:a", value: 10 }, { day: "2026-12-27", metric: "tidy:a", value: 12 }, // down で増えた＝悪くなった
  { day: "2026-12-21", metric: "tidy:b", value: "50" }, { day: "2026-12-27", metric: "tidy:b", value: "60" }, // up で増えた＝良い（文字の数も読む）
  { day: "2026-12-27", metric: "w:c", scope: "all", value: 10 }, // 範囲が違う＝数えない
  { day: "2026-12-26", metric: "w:c", scope: "draft", value: 90 },
  { day: "2026-12-21", metric: "own:r", value: 9, n: 30 }, { day: "2026-12-27", metric: "own:r", value: 10, n: 40 }, // 割合 0.3→0.25＝悪くなった（数は増えた）
  { day: "2026-12-19", metric: "tidy:old", value: 3 }, // 7日より前だけ＝書かれていない
];
const testOn = (p: string) => p === "app/lib/__tests__/x.test.ts";
const st = patternPairStates(rows, { nowMs: NOW, testExists: testOn, book: book1 });
const at = (area: string) => st.find((s) => s.area === area)!;
t("7日のうちに書かれた組だけが生きている（範囲も見る）", () => {
  assert.deepEqual(st.map((s) => [s.area, s.live]), [["改善の流れ", true], ["物差し", true], ["把握", true], ["ブレイン", true], ["DB", false], ["試験", true]]);
  assert.equal(at("把握").latest, 90, "範囲 draft の行だけ");
  assert.equal(at("DB").lastDay, "2026-12-19");
});
t("悪くなった組: down で増えた・ratio は割合で比べる（数が増えても割合が下がれば悪い）・up で増えたのは悪くない・1行だけは比べない", () => {
  assert.equal(at("改善の流れ").worse, true);
  assert.equal(at("物差し").worse, false);
  assert.equal(at("ブレイン").worse, true);
  assert.equal(at("把握").worse, false);
  assert.equal(at("DB").worse, false, "書かれていない組は悪くなったに数えない");
});
t("型の内訳: 当てたのに書かれていない分野は「当てた分野なし」と言わない（T3）", () => {
  const f0 = patternBookFact([], { nowMs: NOW, testExists: () => false, book: book1 });
  assert.ok(f0.sub![0].note!.startsWith("当てた分野 6 は7日書かれていない"), f0.sub![0].note);
  const f1 = patternBookFact(rows, { nowMs: NOW, testExists: testOn, book: book1 });
  assert.ok(f1.sub![0].note!.includes("書かれていない: DB"), f1.sub![0].note);
  const subs = patternBookFact([], { nowMs: NOW, testExists: () => false }).sub!;
  const t7 = subs.find((x) => x.ja.startsWith("T7 "))!;
  assert.ok(t7.note!.startsWith("当てた分野なし・次: 改善の流れ"), t7.note);
  // 12/28 #1970: T5 は返信に当てた＝書かれていない時は「当てた分野 1 は7日書かれていない（返信）」と言う（当てた分野なしと言わない）
  const t5 = subs.find((x) => x.ja.startsWith("T5 "))!;
  assert.ok(t5.note!.startsWith("当てた分野 1 は7日書かれていない（返信）"), t5.note);
});
t("試験の組はファイルがある時だけ生きている", () => {
  const st2 = patternPairStates(rows, { nowMs: NOW, testExists: () => false, book: book1 });
  assert.equal(st2.find((s) => s.area === "試験")!.live, false);
});

// ④ 原則7 の事実と判定
const fact = patternBookFact(rows, { nowMs: NOW, testExists: testOn, book: book1 });
const subOf = (f: PrincipleFact, head: string) => f.sub!.find((x) => x.ja.startsWith(head))!;
t("主の数＝生きている組の数・分母＝組の数・内訳に型ごと・書かれていない組・悪くなった組", () => {
  assert.equal(fact.value, 5); assert.equal(fact.n, 6);
  assert.deepEqual(fact.scope, { seen: 5, total: 6 });
  assert.equal(subOf(fact, "T1 ").value, 5);
  assert.equal(subOf(fact, "物差しが7日").value, 1); assert.ok(subOf(fact, "物差しが7日").note!.includes("tidy:old"));
  assert.equal(subOf(fact, "8日の窓で悪くなった").value, 2);
  assert.ok(subOf(fact, "8日の窓で悪くなった").note!.includes("0.3→0.25"), subOf(fact, "8日の窓で悪くなった").note);
});
t("直近の動き＝7日に新しく当てた分野（帳面の since）", () => assert.deepEqual(fact.activity, { n: 2, days: 7, ja: "新しく当てた分野" }));
t("原則7 の判定に乗る: 1組以上は緑・0組は赤・読めない（null）は ？", () => {
  assert.equal(principleVerdict(P7, withSrc(fact), NOW).state, "ok", principleVerdict(P7, withSrc(fact), NOW).why);
  const zero = patternBookFact([], { nowMs: NOW, testExists: () => false, book: book1 });
  assert.equal(zero.value, 0);
  assert.equal(principleVerdict(P7, withSrc(zero), NOW).state, "bad");
  assert.equal(principleVerdict(P7, null, NOW).state, "unknown");
});
t("本物の帳面: 行が1つも無い日は 0（書かれていない組に全部の組・見せかけの緑にしない）", () => {
  const f = patternBookFact([], { nowMs: NOW, testExists: () => false });
  assert.equal(f.value, 0);
  assert.equal(subOf(f, "物差しが7日").value, f.n);
  assert.equal(subOf(f, "7日に新しく見つけた型").value, 13, "12/21 より後に見つけた型（12/24 の T1〜T7・12/28 の T8〜T13）");
  const later = patternBookFact([], { nowMs: Date.parse("2027-01-02T00:00:00Z"), testExists: () => false });
  assert.equal(subOf(later, "7日に新しく見つけた型").value, 6, "1/2 から見ると 12/26 より後の T8〜T13 だけ");
});

// ⑤ つながり（流れの点検と正本）
t("原則7 の数の元は型の帳面（まだ無い、でない）", () => {
  assert.ok(!P7.sources.some((s) => s.kind === "none"));
  assert.ok(P7.sources.some((s) => s.kind === "db" && s.table.includes("pattern-book")));
  assert.ok(P7.parts.some((x) => x.includes("#1601")));
});
t("流れの点検が型の帳面を読む（物差しの名前の一覧で quality_daily を読み、事実を作る）", () => {
  const src = readFileSync(join(ROOT, "scripts", "check-improve-flow.ts"), "utf8");
  assert.ok(src.includes("patternBookMetrics("));
  assert.ok(src.includes("patternBookFact("));
  assert.ok(!src.includes("型の帳面（#1601）がまだ無い"));
});

console.log(`pattern-book ok ${ok}`);
