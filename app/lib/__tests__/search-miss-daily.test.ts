// npx tsx app/lib/__tests__/search-miss-daily.test.ts — 物件検索の外れの1日の数え（純関数・DB/LLM なし）
import { buildMissDaily, missOfRun, isZeroRun, condItemOf, missDailyLine, missDailyRows, missWeakestMorningLine, type MissRun } from "../search-miss-daily";
import type { PrefMap } from "../pref-map";

let pass = 0, fail = 0;
const t = (name: string, cond: boolean, extra?: unknown) => { if (cond) { pass++; console.log("  OK  " + name); } else { fail++; console.log("  NG  " + name + (extra !== undefined ? "  " + JSON.stringify(extra).slice(0, 300) : "")); } };
const AT = "2026-12-09T00:00:00.000Z";
const item = (it: string, strength: string, needs_check = false) => ({ item: it, strength, emphasis: false, relax_rank: null, quote: "x", src: "columns", at: AT, ...(needs_check ? { needs_check: true } : {}) });
const map = (items: ReturnType<typeof item>[]): PrefMap => ({ v: 1, at: AT, conv: "c", items: items as never, disagree: [] });
const run = (o: Partial<MissRun>): MissRun => ({ run_id: "r0000000-x", created_at: AT, site: "realpro", status: "finished", intended: { rent_max: 10, floor_plan: "1LDK", station_names: ["梅田"] }, ...o });
const zc = (key = "zero_confirmed:realpro") => ({ code: "ZERO_CONFIRMED", severity: "warn", cause_key: key, title: "", detail: "" }) as never;

// 0件
t("0件: ZERO_CONFIRMED", isZeroRun({ checks: [zc()] }));
t("0件でない: 前回の後に新しい物件なし", !isZeroRun({ checks: [zc("zero_confirmed:realpro:no_newer_than_last")] }));
t("0件: 手順の印 rows=0（count_from_steps）", isZeroRun({ result: { count_from_steps: { rows_after_search: 0 } } }));
t("0件: 手順そのものから rows0 を読む", isZeroRun({ steps: [{ k: "dl:flow_atom_gap_after_search_rows", d: "rows=0" }] }));
t("0件でない: 行が67", !isZeroRun({ steps: [{ k: "dl:flow_atom_ok_after_search_rows", d: "rows=67" }] }));

// 条件違いの項目
t("条件違い: 賃料の上限が狭い（bad）→家賃", condItemOf({ code: "RENT_MISMATCH", severity: "bad", cause_key: "rent_mismatch:realpro:lower" }) === "rent");
t("条件違いでない: 賃料が広すぎる（warn）", condItemOf({ code: "RENT_MISMATCH", severity: "warn", cause_key: "rent_mismatch:realpro:higher" }) === null);
t("条件違い: 築年数が入っていない（MISREAD age）", condItemOf({ code: "CONDITION_MISREAD", severity: "warn", cause_key: "condition_misread:realpro:age" }) === "building_age");

// 判定しない回
t("判定しない: 人が止めた", !missOfRun(run({ error_kind: "stopped" }), null).judged);
t("判定しない: 終わっていない", !missOfRun(run({ status: "abandoned" }), null).judged);

// 地図との食い違い
{
  const m = missOfRun(run({ intended: { rent_max: 10, station_names: ["梅田"] } }), map([item("floor_plan", "must"), item("rent", "first")]));
  t("地図: 必須の間取りが検索に入っていない→pref_must（間取り）", m.misses.some((x) => x.kind === "pref_must" && x.item === "floor_plan"));
  t("地図: 第一の家賃は入っている→外れでない", !m.misses.some((x) => x.item === "rent"));
}
{
  const m = missOfRun(run({ checks: [zc()], intended: { rent_max: 10, building_age: 15, station_names: ["梅田"] } }), map([item("building_age", "second"), item("walk", "unsure")]));
  t("地図: 0件で第二の築年数を入れたまま→pref_soft_zero（築年数）", m.misses.some((x) => x.kind === "pref_soft_zero" && x.item === "building_age"));
  t("地図: 入れていない要確認の徒歩は数えない", !m.misses.some((x) => x.item === "walk"));
}
t("地図: 要確認に下げた項目（needs_check）は使わない", missOfRun(run({ intended: {} }), map([item("floor_plan", "must", true)])).misses.length === 0);
t("地図: 0件でない回の第二は数えない", missOfRun(run({}), map([item("rent", "second")])).misses.length === 0);

// 1日のまとめ
{
  const cust = new Map([["c1", { condition_tiers: { pref_map: map([item("building_age", "second")]) } }]]);
  const runs: MissRun[] = [
    run({ run_id: "a1", property_customer_id: "c1", checks: [zc()], intended: { building_age: 15, station_names: ["x"] } }),
    run({ run_id: "a2", property_customer_id: "c1", checks: [zc()], intended: { building_age: 15, station_names: ["x"] } }),
    run({ run_id: "a3", checks: [{ code: "FLOOR_PLAN_DROPPED", severity: "bad", cause_key: "floor_plan_dropped:realpro:all", title: "", detail: "" } as never] }),
    run({ run_id: "a4", site: "itandi", error_kind: "stopped" }),
  ];
  const ds = buildMissDaily(runs, cust);
  const rp = ds.find((d) => d.site === "realpro")!, all = ds.find((d) => d.site === "all")!;
  t("まとめ: realpro 3回判定・0件 2・条件違い 1", rp.judged === 3 && rp.kinds.zero === 2 && rp.kinds.cond === 1, rp);
  t("まとめ: 一番弱い所は 0件（2回・型の順で zero が先）", rp.cells[0].kind === "zero" && rp.cells[0].n === 2, rp.cells);
  t("まとめ: ゆるめてよい築年数で0件が2回", rp.cells.some((c) => c.kind === "pref_soft_zero" && c.item === "building_age" && c.n === 2));
  t("まとめ: all は 4回・判定 3・人が止めた 1", all.runs === 4 && all.judged === 3 && all.not_judged["人が止めた"] === 1, all);
  t("まとめ: all は最後に並ぶ", ds[ds.length - 1].site === "all");
  t("1行: 一番弱い所が出る", /一番弱い所 0件 2回/.test(missDailyLine(rp)), missDailyLine(rp));
  const rows = missDailyRows(rp);
  t("quality_daily の行: 型4つ＋一番弱い所", rows.length === 5 && rows.some((r) => r.metric === "pro_search_miss:zero:realpro" && r.value === 2 && r.n === 3) && rows.some((r) => r.metric === "pro_search_miss_weakest:realpro"));
}

// 毎朝の1行
{
  t("朝の1行: 行が無ければ出さない（off の間）", missWeakestMorningLine([]).line === null);
  const r = missWeakestMorningLine([
    { day: "2026-12-08", metric: "pro_search_miss_weakest:all", value: 2, n: 9, detail: { label: "0件" } },
    { day: "2026-12-09", metric: "pro_search_miss_weakest:all", value: 4, n: 11, detail: { label: "0件" } },
    { day: "2026-12-09", metric: "pro_search_miss:zero:all", value: 4, n: 11 },
  ]);
  t("朝の1行: 最新の日と前の日の差", /2026-12-09/.test(r.line ?? "") && /all 0件 4回／判定 11回（前の日 \+2）/.test(r.line ?? ""), r.line);
  t("朝の1行: 増えたら直しの候補", r.fixes.length === 1 && /2→4/.test(r.fixes[0]), r.fixes);
}

console.log(`\n${pass} OK / ${fail} NG`);
if (fail) process.exit(1);
