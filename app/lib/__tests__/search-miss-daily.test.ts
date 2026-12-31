// npx tsx app/lib/__tests__/search-miss-daily.test.ts — 物件検索の外れの1日の数え（純関数・DB/LLM なし）
import { buildMissDaily, missOfRun, isZeroRun, condItemOf, missDailyLine, missDailyRows, missWeakestMorningLine, zeroRelaxOfRun, zeroRelaxLines, type MissRun } from "../search-miss-daily";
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

// 2026-12-25 作業員W2（#474・統括役 12/25 19時の決め・記録だけ）: 0件の回のゆるめてよい項目をゆるめる順の位置ごとに・比べられない項目は別の行
{
  const itemR = (it: string, strength: string, rank: number | null, needs_check = false) => ({ ...item(it, strength, needs_check), relax_rank: rank });
  const big = map([
    itemR("rent", "second", 1), itemR("building_age", "first", 2), itemR("equipment", "second", 3), itemR("walk", "unsure", null), itemR("move_in", "unsure", null),
    itemR("floor_plan", "must", null), itemR("area", "first", null), itemR("floor_area", "second", null, true),
  ] as never);
  const zr = zeroRelaxOfRun(run({ checks: [zc()], intended: { rent_max: 10, station_names: ["x"] } }), big);
  const cell = (it: string) => zr.find((c) => c.item === it);
  t("ゆるめる: 0件でない回は数えない", zeroRelaxOfRun(run({}), big).length === 0);
  t("ゆるめる: 地図が無い回は数えない", zeroRelaxOfRun(run({ checks: [zc()] }), null).length === 0);
  t("ゆるめる: ゆるめる順1の家賃を入れたまま", cell("rent")?.pos === "rank1" && cell("rent")?.state === "kept", zr);
  t("ゆるめる: 順のある第一の築年数は2以降・外していた", cell("building_age")?.pos === "rank2p" && cell("building_age")?.state === "dropped", zr);
  t("ゆるめる: 比べられない設備は2以降・別（not_comparable）", cell("equipment")?.pos === "rank2p" && cell("equipment")?.state === "not_comparable", zr);
  t("ゆるめる: 順の無い要確認の徒歩は順なし・外していた", cell("walk")?.pos === "none" && cell("walk")?.state === "dropped", zr);
  t("ゆるめる: 順の無い要確認の入居時期は順なし・別", cell("move_in")?.pos === "none" && cell("move_in")?.state === "not_comparable", zr);
  t("ゆるめる: 必須・順の無い第一・要確認に下げた項目は入れない", !cell("floor_plan") && !cell("area") && !cell("floor_area") && zr.length === 5, zr);
  const tie = zeroRelaxOfRun(run({ checks: [zc()] }), map([itemR("walk", "second", 1), itemR("rent", "second", 1)] as never));
  t("ゆるめる: 同じ順位は項目の並び（家賃が1・徒歩は2以降＝条件の段の最初の1手と同じ）", tie.find((c) => c.item === "rent")?.pos === "rank1" && tie.find((c) => c.item === "walk")?.pos === "rank2p", tie);

  const cust = new Map<string, { condition_tiers?: unknown }>([
    ["c1", { condition_tiers: { pref_map: big } }],
    ["c3", { condition_tiers: { pref_map: map([item("floor_plan", "must")]) } }],
  ]);
  const runs: MissRun[] = [
    run({ run_id: "z1", property_customer_id: "c1", checks: [zc()], intended: { rent_max: 10, station_names: ["x"] } }),
    run({ run_id: "z2", property_customer_id: "c2", checks: [zc()] }),
    run({ run_id: "z3", property_customer_id: "c3", checks: [zc()], intended: { floor_plan: "1LDK" } }),
    run({ run_id: "n1", property_customer_id: "c1" }),
    run({ run_id: "s1", property_customer_id: "c1", checks: [zc()], error_kind: "stopped" }),
  ];
  const ds = buildMissDaily(runs, cust);
  const rp = ds.find((d) => d.site === "realpro")!;
  const z = rp.zero_relax;
  t("ゆるめる まとめ: 地図あり0件 2・地図なし0件 1・ゆるめてよい項目なし 1（人が止めた回は数えない）", z.zero_with_map === 2 && z.zero_no_map === 1 && z.no_relax === 1, z);
  t("ゆるめる まとめ: 地図あり＋なし＝0件の回（外れの型の zero と同じ）", z.zero_with_map + z.zero_no_map === rp.kinds.zero, { z, zero: rp.kinds.zero });
  t("ゆるめる まとめ: 位置の順（1→2以降→なし）に並ぶ", z.cells.map((c) => c.pos).join(",") === "rank1,rank2p,rank2p,none,none", z.cells);
  t("ゆるめる まとめ: 回の例は頭8字", z.cells[0].runs.join(",") === "z1" && z.cells[0].n === 1, z.cells[0]);
  t("ゆるめる まとめ: quality_daily の行は今のまま（型4つ＋一番弱い所）", missDailyRows(rp).length === 5 && !missDailyRows(rp).some((r) => /relax/.test(r.metric)));
  const [l1, l2] = zeroRelaxLines(rp);
  t("ゆるめる 1行目: 回の数と ゆるめる順1 の入れたまま", /地図あり0件 2回（ゆるめてよい項目なし 1回）・地図なし0件 1回/.test(l1 ?? "") && /ゆるめる順1 入れたまま 1（家賃 1）・外していた 0/.test(l1 ?? ""), l1);
  t("ゆるめる 1行目: 2以降の外していた築年数・順なしの外していた徒歩", /ゆるめる順2以降 入れたまま 0・外していた 1（築年数 1）/.test(l1 ?? "") && /ゆるめる順なし（第二・要確認） 入れたまま 0・外していた 1（徒歩 1）/.test(l1 ?? ""), l1);
  t("ゆるめる 1行目: 比べられない項目を混ぜない", !/設備|入居時期/.test((l1 ?? "").split("｜")[1] ?? ""), l1);
  t("ゆるめる 2行目: 比べられない項目は別の行（設備・入居時期）", /検索の欄と比べられない項目/.test(l2 ?? "") && /ゆるめる順1 0／ゆるめる順2以降 1（設備 1）／ゆるめる順なし（第二・要確認） 1（入居時期 1）/.test(l2 ?? ""), l2);
  t("ゆるめる: 0件の回が無い日は行を出さない", zeroRelaxLines(buildMissDaily([run({ run_id: "n2" })], new Map())[0]).length === 0);
}

console.log(`\n${pass} OK / ${fail} NG`);
if (fail) process.exit(1);
