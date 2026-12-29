// app/lib/__tests__/brain-clocks.test.ts — ブレインの道の時計の正本（app/lib/brain-clocks.ts）: 時計の見落とし・正本の形・朝の赤の判定・表の行
// 実行: npx tsx app/lib/__tests__/brain-clocks.test.ts（全部通れば exit 0）
// 2026-12-26 作業員W2（台帳 #1834・KB 194847ce）。本番の数は quality_daily の形をそのまま使う（名前・本文は使わない）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  BRAIN_CLOCKS, BRAIN_CLOCK_FILES, CLOCK_ANCHOR_WINDOW, CLOCK_RED_PCT, CLOCK_MIN_N, CLOCK_METER_STALE_DAYS,
  clockSiteLines, clockFileProblems, clockCanonProblems, brainClockMetrics, brainClockGates, brainClockHoles, clockReadings, clockTimeoutVerdict, brainClockTableLines,
  type BrainClock, type BrainClockFacts, type ClockMeterRow,
} from "../brain-clocks";

let pass = 0, fail = 0;
const t = (name: string, f: () => void) => {
  try { f(); pass++; } catch (e) { fail++; console.error(`FAIL ${name}: ${e instanceof Error ? e.message : String(e)}`); }
};
const ROOT = join(__dirname, "..", "..", "..");
const src = (f: string) => readFileSync(join(ROOT, f), "utf8");

// ── 時計の見落とし（ファイルの本物）──
for (const f of BRAIN_CLOCK_FILES) {
  t(`${f}: 時計が全部正本にあり・anchor の回数と数が合う`, () => {
    const p = clockFileProblems(f, src(f));
    assert.deepEqual(p.unregistered, [], "正本に無い時計（brain-clocks.ts に1行足す）");
    assert.deepEqual(p.anchors, [], "anchor が無い・回数が違う（コードが動いた）");
    assert.equal(p.count, null, "ファイルの時計の数と正本の数が違う（同じ所に時計が足された）");
  });
}
t("正本の形（id の重なり・ファイル・秒・失う物・物差しの重なり）", () => assert.deepEqual(clockCanonProblems(), []));
t("正本のファイルは全部読む名簿の中・名簿のファイルは全部正本に時計がある", () => {
  for (const f of BRAIN_CLOCK_FILES) assert.ok(BRAIN_CLOCKS.some((c) => c.file === f), `時計の無いファイル ${f}`);
});
t("物差しの名は書く側（毎朝の台本）に実在する", () => {
  const writers = [src("scripts/lib/ext-speed-daily.ts"), src("scripts/self-improve.ts")].join("\n");
  for (const m of brainClockMetrics()) assert.ok(writers.includes(`"${m}"`), `書く側に無い物差し ${m}`);
});
// 2026-12-29 作業員W1（#1964 ①・統括役 12/29 12時台「メーター 3→4」）: 駅の想定の表の読みに物差し（gate STATION_EXPECT_LINE＝本番で効く前は数えない）
t("物差しのある時計は4つ（近い番の意見・駅の想定の表の読み・期日を過ぎた約束・入口の間に合い）", () => {
  assert.deepEqual(BRAIN_CLOCKS.filter((c) => c.meter).map((c) => c.id), ["mat_near_opinion", "mat_station_expect", "intake_overdue", "intake_ready_check"]);
  const se = BRAIN_CLOCKS.find((c) => c.id === "mat_station_expect")!.meter!;
  assert.deepEqual(se, { metric: "brain:material_timeout:station_expect", sense: "timeout_pct", gate: "STATION_EXPECT_LINE" }, "時間切れの割合・gate はスイッチの名");
  assert.deepEqual(brainClockGates(), ["STATION_EXPECT_LINE"], "gate のある物差しは駅の想定の1つ（地図の木は #2004 で足す）");
  assert.equal(BRAIN_CLOCKS.filter((c) => c.meter && !c.meter.gate).length, 3, "gate の無い物差しは今まで通り3つ");
  assert.equal(BRAIN_CLOCKS.find((c) => c.id === "intake_ready_check")!.meter!.sense, "in_time_pct", "in_time は間に合った割合");
});
t("穴＝物差しの無い時計（待つだけの sleep は数えない）", () => {
  const holes = brainClockHoles();
  assert.ok(holes.length > 30, `穴 ${holes.length}`);
  assert.ok(holes.every((c) => !c.meter && c.kind !== "sleep"));
  assert.ok(!holes.some((c) => c.id === "bg_burst_wait"), "8秒の待ちは穴に数えない");
});
t("流れの順の大事な時計が入っている（ブレインの 90秒・入口の 4秒・近い番の意見・直接の起動 3秒）", () => {
  const by = new Map(BRAIN_CLOCKS.map((c) => [c.id, c] as const));
  assert.equal(by.get("bg_brain_90s")!.ms, 90_000);
  assert.equal(by.get("intake_done_wait")!.ms, 4_000);
  assert.equal(by.get("mat_near_opinion")!.ms, 5_000, "NEAR_OPINION_WAIT all（12/26 14:51）の 5秒");
  assert.equal(by.get("lwt_bg_trigger")!.ms, 3_000);
  assert.equal(by.get("bg_burst_wait")!.kind, "sleep");
});

// ── 見落としの読みの悪い入力（自己点検）──
const FILE = "app/lib/brain-core.ts";
const one = (anchor: string, kind: BrainClock["kind"] = "race", sites?: number): BrainClock => ({ id: "x", ja: "x", ms: 1, file: FILE, anchor, layer: "material", kind, loses: "x", meter: null, ...(sites ? { sites } : {}) });
t("時計の行を数える（setTimeout と AbortSignal.timeout・1行に2つ）", () => {
  const s = clockSiteLines("a\nsetTimeout(() => 1, 5)\nfetch(u, { signal: AbortSignal.timeout(3_000) })\nx(setTimeout(a, 1), setTimeout(b, 2))\n");
  assert.deepEqual(s.map((x) => [x.line, x.count]), [[1, 1], [2, 1], [3, 2]]);
  assert.deepEqual(clockSiteLines(""), []);
  assert.deepEqual(clockSiteLines(undefined as unknown as string), [], "壊れた入力は空");
});
t("正本に無い時計を見つける（数も食い違う）", () => {
  const text = "const a = 1;\nconst x = await Promise.race([f(), new Promise((r) => setTimeout(() => r(null), 3_000))]);\n";
  const p = clockFileProblems(FILE, text, []);
  assert.equal(p.unregistered.length, 1);
  assert.match(p.unregistered[0], /brain-core\.ts:2 /);
  assert.equal(p.count, `${FILE}: ファイルの時計 1・正本 0`);
});
t("anchor の近く（上 CLOCK_ANCHOR_WINDOW 行）なら正本にある・遠ければ無い", () => {
  const near = ["mpf.register(\"z\"", ...Array(CLOCK_ANCHOR_WINDOW - 1).fill("//"), "setTimeout(r, 1)"].join("\n");
  assert.deepEqual(clockFileProblems(FILE, near, [one("mpf.register(\"z\"")]).unregistered, []);
  const far = ["mpf.register(\"z\"", ...Array(CLOCK_ANCHOR_WINDOW + 1).fill("//"), "setTimeout(r, 1)"].join("\n");
  assert.equal(clockFileProblems(FILE, far, [one("mpf.register(\"z\"")]).unregistered.length, 1);
});
t("anchor が無い・2回ある（sites と違う）", () => {
  assert.deepEqual(clockFileProblems(FILE, "nothing", [one("zzz")]).anchors, ["x: anchor が 0 回（正本は 1）"]);
  const twice = "A setTimeout(r, 1)\nA setTimeout(r, 2)\n";
  assert.deepEqual(clockFileProblems(FILE, twice, [one("A")]).anchors, ["x: anchor が 2 回（正本は 1）"]);
  assert.deepEqual(clockFileProblems(FILE, twice, [one("A", "race", 2)]).anchors, [], "sites: 2 なら合う");
});
t("同じ anchor の近くに時計を足すと数が合わない（見落としの抜け道を止める）", () => {
  const text = "A\nsetTimeout(r, 1)\nsetTimeout(r, 2)\n";
  const p = clockFileProblems(FILE, text, [one("A")]);
  assert.deepEqual(p.unregistered, [], "近くの anchor で覆われる");
  assert.equal(p.count, `${FILE}: ファイルの時計 2・正本 1`, "でも数で止まる");
});
t("budget・within・client の行は数に入れない（呼ぶ関数の中で切る）", () => {
  const text = "x({ budgetMs: 8_000 })\nsetTimeout(r, 1)\n";
  const p = clockFileProblems(FILE, text, [one("budgetMs: 8_000", "budget"), one("setTimeout(r, 1)")]);
  assert.equal(p.count, null);
});
t("正本の形の悪い入力", () => {
  const ok = BRAIN_CLOCKS[0];
  const bad: BrainClock[] = [
    ok, { ...ok }, // id の重なり
    { ...ok, id: "f", file: "app/lib/other.ts" },
    { ...ok, id: "ms", ms: Number.NaN },
    { ...ok, id: "loses", loses: " " },
    { ...ok, id: "sites", sites: 0 },
    { ...ok, id: "m1", meter: { metric: "m", sense: "timeout_pct" } }, { ...ok, id: "m2", meter: { metric: "m", sense: "timeout_pct" } },
    { ...ok, id: "sl", kind: "sleep", meter: { metric: "s", sense: "timeout_pct" } },
  ];
  const p = clockCanonProblems(bad);
  for (const re of [/id が空か重なる/, /読む名簿に無いファイル/, /秒が数でない/, /失う物・anchor のどれかが空/, /sites が 1 以上/, /2つの時計で使っている/, /sleep に時間切れの物差しは付けない/]) assert.ok(p.some((x) => re.test(x)), `出ない: ${re}`);
});

// ── 朝の赤の判定 ──
const TODAY = "2026-12-26";
const row = (metric: string, value: number | null, n: number | null, day = "2026-12-25"): ClockMeterRow => ({ day, metric, value, n });
const NEAR = "brain:material_timeout:near_opinion", OVER = "brain:material_timeout:overdue", INTAKE = "core:intake_reach:in_time";
const facts = (rows: ClockMeterRow[]): BrainClockFacts => ({ today: TODAY, rows });
t("全部 10% 以下＝緑（入口は 100−間に合った割合）", () => {
  const v = clockTimeoutVerdict(facts([row(NEAR, 5, 27), row(OVER, 3.7, 27), row(INTAKE, 95, 24, TODAY)]));
  assert.equal(v.state, "ok", v.why);
  assert.match(v.why, /物差しのある時計 3 がどれも 10% 以下/);
  assert.match(v.why, /物差しの無い時計 \d+/);
});
t("12/25 の本番の数（近い番の意見 88.9%・期日を過ぎた約束 11.1%）＝赤・入口は前の数え（100）なら 0%", () => {
  const v = clockTimeoutVerdict(facts([row(NEAR, 88.9, 27), row(OVER, 11.1, 27), row(INTAKE, 100, 24, TODAY)]));
  assert.equal(v.state, "bad");
  assert.match(v.why, /時間切れ 10% 超え 2: /);
  assert.match(v.why, /近い番の意見（竹内さんの似た番の RAG） 88\.9%（27番・2026-12-25）/);
  assert.match(v.why, /期日を過ぎた約束の読み（入口の統括） 11\.1%/);
  assert.doesNotMatch(v.why, /材料を組み終えた時に入口の答えがあったか（待たない 0秒） /, "入口は赤に出ない");
});
t("入口の間に合いの新しい数え（itm の ready・0%）＝時間切れ 100%＝赤", () => {
  const rs = clockReadings(facts([row(NEAR, 5, 27), row(OVER, 3, 27), row(INTAKE, 0, 212, TODAY)]));
  const i = rs.find((r) => r.id === "intake_ready_check")!;
  assert.equal(i.missPct, 100); assert.equal(i.state, "red");
});
t("ちょうど 10% は赤にしない（超えたら赤）", () => {
  assert.equal(clockTimeoutVerdict(facts([row(NEAR, CLOCK_RED_PCT, 27), row(OVER, 0, 27), row(INTAKE, 90, 24)])).state, "ok");
  assert.equal(clockTimeoutVerdict(facts([row(NEAR, CLOCK_RED_PCT + 0.1, 27), row(OVER, 0, 27), row(INTAKE, 90, 24)])).state, "bad");
});
t("番が少ない日は赤にしない（few）", () => {
  const v = clockTimeoutVerdict(facts([row(NEAR, 80, CLOCK_MIN_N - 1), row(OVER, 0, 27), row(INTAKE, 95, 24)]));
  assert.equal(v.state, "ok", v.why);
  assert.match(v.why, /番が少ない日 1/);
});
t("物差しが止まった（2日より古い）・無い・値が数でない＝赤", () => {
  const old = `2026-12-${String(26 - CLOCK_METER_STALE_DAYS - 1).padStart(2, "0")}`;
  const v1 = clockTimeoutVerdict(facts([row(NEAR, 5, 27, old), row(OVER, 0, 27), row(INTAKE, 95, 24)]));
  assert.equal(v1.state, "bad"); assert.match(v1.why, /物差しが止まった・無い 1: 近い番の意見/);
  const ok2 = `2026-12-${String(26 - CLOCK_METER_STALE_DAYS).padStart(2, "0")}`;
  assert.equal(clockTimeoutVerdict(facts([row(NEAR, 5, 27, ok2), row(OVER, 0, 27), row(INTAKE, 95, 24)])).state, "ok", "ちょうど2日前は止まっていない");
  const v2 = clockTimeoutVerdict(facts([row(OVER, 0, 27), row(INTAKE, 95, 24)]));
  assert.equal(v2.state, "bad"); assert.match(v2.why, /最後 なし/);
  const v3 = clockTimeoutVerdict(facts([row(NEAR, null, 27), row(OVER, 0, 27), row(INTAKE, 95, 24)]));
  assert.equal(v3.state, "bad", "値が null は止まった扱い");
});
t("一番新しい日を使う・今日より後の日と壊れた日は読まない", () => {
  const rs = clockReadings(facts([row(NEAR, 90, 27, "2026-12-24"), row(NEAR, 4, 27, "2026-12-25"), row(NEAR, 99, 27, "2026-12-27"), row(NEAR, 99, 27, "x")]));
  const n = rs.find((r) => r.id === "mat_near_opinion")!;
  assert.equal(n.day, "2026-12-25"); assert.equal(n.missPct, 4); assert.equal(n.state, "ok");
});
t("集めていない＝？・読めない＝？", () => {
  assert.equal(clockTimeoutVerdict(undefined).state, "unknown");
  assert.equal(clockTimeoutVerdict(null).state, "unknown");
  assert.equal(clockTimeoutVerdict({ today: TODAY, rows: "x" } as unknown as BrainClockFacts).state, "unknown");
});
t("物差しのある時計が無い正本は赤（数えていない＝見られていない）", () => {
  const v = clockTimeoutVerdict(facts([]), BRAIN_CLOCKS.map((c) => ({ ...c, meter: null })));
  assert.equal(v.state, "bad"); assert.match(v.why, /物差しのある時計が 0/);
});


// ── 2026-12-29 作業員W1（#1964 ①）: gate のある物差し（スイッチが本番で効いている時だけ行が出る・駅の想定の表の読み）──
const SXT = "brain:material_timeout:station_expect", SXG = "STATION_EXPECT_LINE";
const base3 = () => [row(NEAR, 5, 27), row(OVER, 3, 27), row(INTAKE, 95, 24)];
const gf = (rows: ClockMeterRow[], gateLive?: Record<string, boolean> | null): BrainClockFacts => ({ today: TODAY, rows, ...(gateLive !== undefined ? { gateLive } : {}) });
const seOf = (f: BrainClockFacts) => clockReadings(f).find((r) => r.id === "mat_station_expect")!;
t("gate: スイッチが効いていない・段が分からないで行が無い＝数えない（off）＝ほかが緑なら緑・名だけ出す", () => {
  for (const gl of [undefined, null, {}, { [SXG]: false }] as Array<Record<string, boolean> | null | undefined>) {
    const f = gf(base3(), gl);
    assert.equal(seOf(f).state, "off", JSON.stringify(gl));
    assert.equal(seOf(f).gate, SXG);
    const v = clockTimeoutVerdict(f);
    assert.equal(v.state, "ok", v.why);
    assert.match(v.why, /^物差しのある時計 3 がどれも 10% 以下（/, "数えるのは3つ（効く前の物差しは「どれも 10% 以下」に入れない）");
    assert.match(v.why, /・スイッチが効く前で数えない物差し 1（駅の想定の表の読み（[^＝]*）＝STATION_EXPECT_LINE）・物差しの無い時計 \d+/);
  }
});
t("gate: スイッチが効いているのに行が無い＝赤（物差しが流れていない）", () => {
  const f = gf(base3(), { [SXG]: true });
  assert.equal(seOf(f).state, "none");
  const v = clockTimeoutVerdict(f);
  assert.equal(v.state, "bad"); assert.match(v.why, /物差しが止まった・無い 1: 駅の想定の表の読み（[^＝]*）（brain:material_timeout:station_expect・最後 なし）/);
  assert.doesNotMatch(v.why, /スイッチが効く前で数えない/);
});
t("gate: 効いていて新しい行＝今まで通り数える（4つとも 10% 以下で緑・超えたら赤・番が少ない日は few）", () => {
  const ok4 = clockTimeoutVerdict(gf([...base3(), row(SXT, 2, 27)], { [SXG]: true }));
  assert.equal(ok4.state, "ok", ok4.why); assert.match(ok4.why, /^物差しのある時計 4 がどれも 10% 以下（近い番の意見（竹内さんの似た番の RAG） 5%・駅の想定の表の読み（[^＝]*） 2%・期日/);
  const red = clockTimeoutVerdict(gf([...base3(), row(SXT, 30, 27)], { [SXG]: true }));
  assert.equal(red.state, "bad"); assert.match(red.why, /時間切れ 10% 超え 1: 駅の想定の表の読み（[^＝]*） 30%（27番・2026-12-25）/);
  assert.equal(seOf(gf([...base3(), row(SXT, 50, CLOCK_MIN_N - 1)], { [SXG]: true })).state, "few");
});
t("gate: 段が効いていないと読めても新しい行があれば数える（yuma の日・段の表の直後）＝時間切れは赤", () => {
  for (const gl of [{ [SXG]: false }, undefined] as Array<Record<string, boolean> | undefined>) {
    const v = clockTimeoutVerdict(gf([...base3(), row(SXT, 40, 27)], gl));
    assert.equal(v.state, "bad", JSON.stringify(gl)); assert.match(v.why, /時間切れ 10% 超え 1: 駅の想定の表の読み/);
  }
});
t("gate: 止まった行（2日より古い）は、効いていない（戻した後）なら off・効いている／段が分からないなら赤", () => {
  const old = `2026-12-${String(26 - CLOCK_METER_STALE_DAYS - 1).padStart(2, "0")}`;
  assert.equal(seOf(gf([...base3(), row(SXT, 2, 27, old)], { [SXG]: false })).state, "off", "段上げを戻した後に毎朝赤にしない");
  assert.equal(clockTimeoutVerdict(gf([...base3(), row(SXT, 2, 27, old)], { [SXG]: false })).state, "ok");
  for (const gl of [{ [SXG]: true }, undefined, {}] as Array<Record<string, boolean> | undefined>) {
    assert.equal(seOf(gf([...base3(), row(SXT, 2, 27, old)], gl)).state, "stale", JSON.stringify(gl));
    const v = clockTimeoutVerdict(gf([...base3(), row(SXT, 2, 27, old)], gl));
    assert.equal(v.state, "bad"); assert.match(v.why, /物差しが止まった・無い 1: 駅の想定の表の読み/);
  }
  assert.equal(seOf(gf([...base3(), row(SXT, null, 27)], { [SXG]: true })).state, "stale", "値が null は止まった扱い（効いている時）");
  assert.equal(seOf(gf([...base3(), row(SXT, null, 27)], { [SXG]: false })).state, "off", "値が null でも効いていなければ数えない");
});
t("gate: gate の無い物差しは段の読みに関係なく今まで通り（行が無ければ赤）", () => {
  const f = gf([row(OVER, 3, 27), row(INTAKE, 95, 24)], { [SXG]: false, NEAR_OPINION_WAIT: false });
  const n = clockReadings(f).find((r) => r.id === "mat_near_opinion")!;
  assert.equal(n.state, "none"); assert.equal(n.gate, undefined);
  assert.equal(clockTimeoutVerdict(f).state, "bad");
});
t("gate: どれも効く前なら赤にしない（数える物差しが 0）・物差しの無い正本は今まで通り赤", () => {
  const only = BRAIN_CLOCKS.filter((c) => c.id === "mat_station_expect");
  const v = clockTimeoutVerdict(gf([], { [SXG]: false }), only);
  assert.equal(v.state, "ok", v.why); assert.match(v.why, /^数える物差しが 0（どれもスイッチが効く前）・スイッチが効く前で数えない物差し 1/);
  assert.equal(clockTimeoutVerdict(gf([], { [SXG]: true }), only).state, "bad", "効いているのに行が無い");
});
t("gate の形の点検（スイッチの名の形でない gate は止める）", () => {
  const ok = BRAIN_CLOCKS.find((c) => c.id === "mat_station_expect")!;
  for (const g of ["", "station_expect_line", "STATION EXPECT", "1ABC"]) {
    assert.ok(clockCanonProblems([{ ...ok, meter: { ...ok.meter!, gate: g } }]).some((p) => /gate はスイッチの名の形/.test(p)), g);
  }
  assert.deepEqual(clockCanonProblems([ok]), []);
});
t("gate のスイッチは名簿（STAGED_SWITCHES）に既定の段つきである＝流れの点検が段を読める", () => {
  const sw = src("app/lib/switch-stage.ts");
  for (const g of brainClockGates()) assert.match(sw, new RegExp(`\\{\\s*name:\\s*"${g}",\\s*defaultStage:\\s*\\{\\s*kind:\\s*"[a-z]+"`), `名簿に無い gate ${g}`);
});
t("表: gate の物差しは「本番で効いている時だけ」・数えない日は「今は数えない」", () => {
  const lines = brainClockTableLines(BRAIN_CLOCKS, clockReadings(gf(base3(), { [SXG]: false })));
  assert.ok(lines.some((l) => l.includes("駅の想定の表の読み") && l.includes("brain:material_timeout:station_expect（STATION_EXPECT_LINE が本番で効いている時だけ・今は数えない）")));
  const live = brainClockTableLines(BRAIN_CLOCKS, clockReadings(gf([...base3(), row(SXT, 2, 27)], { [SXG]: true })));
  assert.ok(live.some((l) => l.includes("brain:material_timeout:station_expect（STATION_EXPECT_LINE が本番で効いている時だけ） 2%（27番・2026-12-25）")));
});
// ── 表の行 ──
t("表: 時計ごとに1行・物差しの値・穴の印・待つだけ", () => {
  const rs = clockReadings(facts([row(NEAR, 88.9, 27), row(OVER, 11.1, 27), row(INTAKE, 100, 24, TODAY)]));
  const lines = brainClockTableLines(BRAIN_CLOCKS, rs);
  assert.equal(lines.length, BRAIN_CLOCKS.length);
  assert.ok(lines.some((l) => l.includes("近い番の意見") && l.includes("brain:material_timeout:near_opinion 88.9%（27番・2026-12-25）") && l.includes("直し: NEAR_OPINION_WAIT")));
  assert.ok(lines.some((l) => l.includes("ブレイン全体") && l.includes("90秒") && l.includes("穴（印: Vercel のログ degradation:T3")));
  assert.ok(lines.some((l) => l.includes("続けて届く通") && l.includes("（待つだけ）")));
});

console.log(`brain-clocks: PASS ${pass} / FAIL ${fail}`);
if (fail) process.exit(1);
