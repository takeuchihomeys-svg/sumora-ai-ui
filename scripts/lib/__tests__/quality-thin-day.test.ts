// scripts/lib/__tests__/quality-thin-day.test.ts — 材料の足りない日の行（<族>:_thin）: 書く側・読み手の外し・族の止まりの見分け・表とコードの自己点検（2027-01-02 作業員W2・#2255）
//   実行: npx tsx scripts/lib/__tests__/quality-thin-day.test.ts
//   日の並びは 01/02 の本番の quality_daily の形（族の名と書かれた日だけ・控え exam-cache/metric-family-days.json と同じ）
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { THIN_DAY_FAMILIES, THIN_DAY_MAX_DAYS, isThinDayMetric, thinDayMetric, thinDayRegistryProblems, thinDayRowsFor, withoutThinDay, type ThinDayFamily } from "../../../app/lib/quality-thin-day";
import { CONDITIONAL_METRIC_FAMILIES, familyStalls, type FamilyDays } from "../stall-detectors";
import { missWeakestMorningLine, weakestFromQdRows, type MissDaily } from "../../../app/lib/search-miss-daily";
import { writeMissDaily } from "../../../app/lib/search-miss-daily-server";
import { estimateThinInputOf } from "../domain-close-metrics";
import { metricFamiliesVerdict } from "../improve-flow-bottlenecks";
import { metricFamilyFacts } from "../../check-improve-flow";

let ok = 0;
const t = async (name: string, fn: () => void | Promise<void>) => { await fn(); ok++; void name; };
const D = 86_400_000;
const span = (a: string, b: string) => { const out: string[] = []; for (let d = Date.parse(`${a}T00:00:00Z`); d <= Date.parse(`${b}T00:00:00Z`); d += D) out.push(new Date(d).toISOString().slice(0, 10)); return out; };
const ROOT = join(__dirname, "..", "..", "..");

// 01/02 の本番の形: image_fill は 12/22〜12/29 の毎日（12/27 の日曜だけ抜け）・12/30〜01/01 は画像が種類ごとに5枚に届かず行が無い
const IMG = ["2026-12-10", "2026-12-11", "2026-12-12", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26", "2026-12-28", "2026-12-29"];
const MISMATCH = ["2026-12-08", "2026-12-10", "2026-12-31"];

(async () => {
  // ── 書く側 ──
  await t("書く行の無い族にだけ _thin の1行（value は null・n は材料の数・訳と線）", () => {
    const rows = [{ metric: "image_mismatch:counter_kitchen:agree" }, { metric: "image_reach:counter_kitchen" }];
    const th = thinDayRowsFor({ families: ["image_fill", "image_mismatch", "image_fill"], rows, day: "2026-12-31", source: "scripts/image-field-fill-daily.ts", inputN: 4.4, min: 5, why: "5枚未満は書かない" });
    assert.deepEqual(th, [{ day: "2026-12-31", metric: "image_fill:_thin", scope: "all", value: null, n: 4, source: "scripts/image-field-fill-daily.ts", detail: { why: "5枚未満は書かない", min: 5 } }]);
    // 前の _thin の行は本物の行に数えない（同じ日を2回流しても _thin が続く）
    assert.equal(thinDayRowsFor({ families: ["image_fill"], rows: [{ metric: "image_fill:_thin" }], day: "2026-12-31", source: "s.ts", inputN: 0, why: "w" }).length, 1);
    assert.equal(thinDayRowsFor({ families: ["image_fill"], rows: [{ metric: "image_fill:customer:property_screen:rent_yen" }], day: "2026-12-31", source: "s.ts", inputN: 9, why: "w" }).length, 0);
    assert.equal(thinDayRowsFor({ families: ["image_fill"], rows: [], day: "2026-12-31", source: "s.ts", inputN: Number.NaN, why: "w" })[0].n, 0);
    assert.equal(thinDayRowsFor({ families: ["image_fill"], rows: [], day: "2026-12-31", source: "s.ts", inputN: -3, why: "w" })[0].n, 0);
    assert.equal(thinDayMetric("image_fill"), "image_fill:_thin");
  });
  await t("悪い入力は止める（日付でない・書き手の名が空・族の名に「:」・空の族）", () => {
    const base = { families: ["image_fill"], rows: [], day: "2026-12-31", source: "s.ts", inputN: 1, why: "w" };
    assert.throws(() => thinDayRowsFor({ ...base, day: "2026/12/31" }), /日付でない/);
    assert.throws(() => thinDayRowsFor({ ...base, source: "  " }), /source が空/);
    assert.throws(() => thinDayRowsFor({ ...base, families: ["image_fill:customer"] }), /族の名/);
    assert.throws(() => thinDayRowsFor({ ...base, families: [""] }), /族の名/);
  });
  await t("読み手の外し: _thin は欄に数えない・名の形で見分ける", () => {
    const { rows, thin } = withoutThinDay([{ metric: "image_fill:_thin", n: 4 }, { metric: "image_fill:sent:check:rent" }]);
    assert.deepEqual(rows.map((r) => r.metric), ["image_fill:sent:check:rent"]);
    assert.equal(thin.length, 1);
    assert.equal(isThinDayMetric("image_fill:_thin"), true);
    assert.equal(isThinDayMetric("_thin"), false);
    assert.equal(isThinDayMetric("image_fill:_thin_x"), false);
    assert.equal(isThinDayMetric("image_fill:customer:x:rent_yen"), false);
  });

  // ── 族の止まりの見分け ──
  const by = (xs: ReturnType<typeof familyStalls>) => Object.fromEntries(xs.map((x) => [x.family, x]));
  await t("01/02 の実物: _thin が無いと image_fill は 12-29 から止まった（偽の赤）・_thin の3日があれば緑で、待つ日数と最後に書いた日を出す", () => {
    assert.equal(familyStalls({ image_fill: IMG }, "2027-01-01")[0].state, "stalled", "今までの赤の再現");
    const x = by(familyStalls({ image_fill: IMG }, "2027-01-01", { thin: { image_fill: span("2026-12-30", "2027-01-01") } })).image_fill;
    assert.equal(x.state, "ok");
    assert.equal(x.thinDays, 3);
    assert.equal(x.lastDay, "2026-12-29");
    assert.equal(x.lastRan, "2027-01-01");
    assert.ok(x.note?.includes("材料の足りない日 3") && x.note.includes("7日まで待つ"), x.note ?? "");
  });
  await t("書き手が止まったら、_thin があっても止まり（_thin も来なくなった＝書き手の止まり）", () => {
    const x = by(familyStalls({ image_fill: IMG }, "2027-01-02", { thin: { image_fill: ["2026-12-30"] } })).image_fill;
    assert.equal(x.state, "stalled");
    assert.equal(x.stallKind, "writer");
    assert.equal(familyStalls({ image_fill: IMG }, "2027-01-01", { thin: { image_fill: ["2026-12-30"] } })[0].state, "ok", "2日の抜けはまだ緑（毎日の族と同じ3日の線）");
  });
  await t("材料の足りない日だけが7日を超えたら材料の元の止まり（境: 7日は緑・8日で赤）", () => {
    assert.equal(THIN_DAY_FAMILIES.image_fill.maxThinDays, THIN_DAY_MAX_DAYS);
    const at = (ref: string) => by(familyStalls({ image_fill: IMG }, ref, { thin: { image_fill: span("2026-12-30", ref) } })).image_fill;
    assert.equal(at("2027-01-05").state, "ok");
    const x = at("2027-01-06");
    assert.equal(x.state, "stalled");
    assert.equal(x.stallKind, "material");
    assert.ok(x.note?.includes("材料の元"), x.note ?? "");
  });
  await t("先回り: image_mismatch は今のままだと 01/05 の分で赤になる所だった・_thin と族の待つ日数（30日）で緑", () => {
    assert.equal(familyStalls({ image_mismatch: MISMATCH }, "2027-01-04")[0].state, "ok");
    assert.equal(familyStalls({ image_mismatch: MISMATCH }, "2027-01-05")[0].state, "stalled", "今までの形の赤（21日空く族を2日ごとと読む）");
    assert.equal(familyStalls({ image_mismatch: MISMATCH }, "2027-01-05", { thin: { image_mismatch: span("2027-01-01", "2027-01-05") } })[0].state, "ok");
    assert.equal(familyStalls({ image_mismatch: MISMATCH }, "2027-01-30", { thin: { image_mismatch: span("2027-01-01", "2027-01-30") } })[0].state, "ok", "30日まで待つ");
    const x = familyStalls({ image_mismatch: MISMATCH }, "2027-01-31", { thin: { image_mismatch: span("2027-01-01", "2027-01-31") } })[0];
    assert.equal(x.state, "stalled"); assert.equal(x.stallKind, "material");
  });
  await t("_thin だけの族・条件つきの表の族・退いた族・本物の行と重なる _thin", () => {
    assert.equal(familyStalls({}, "2027-01-02", { thin: { fresh_fam: ["2027-01-01", "2027-01-02"] } })[0].state, "ok");
    assert.equal(familyStalls({}, "2027-01-09", { thin: { fresh_fam: span("2027-01-01", "2027-01-09") } })[0].state, "stalled", "材料の足りない日だけで9日");
    // 条件つきの表（見積は14日待つ）と族の待つ日数は大きい方
    const est = ["2026-12-10", "2026-12-11", "2026-12-12", "2026-12-23"];
    assert.equal(familyStalls({ estimate: est }, "2027-01-06", { thin: { estimate: span("2026-12-24", "2027-01-06") } })[0].state, "ok");
    assert.equal(familyStalls({ estimate: est }, "2027-01-07", { thin: { estimate: span("2026-12-24", "2027-01-07") } })[0].state, "stalled");
    assert.equal(familyStalls({ image_fill: IMG }, "2027-01-01", { thin: { image_fill: ["2027-01-01"] }, retired: { image_fill: "わざと止めた" } })[0].state, "retired");
    // 本物の行のある日に _thin があっても、その日は本物の行の日（前の形と同じ答え）
    assert.deepEqual(familyStalls({ image_fill: IMG }, "2027-01-01", { thin: { image_fill: ["2026-12-29", "2026-12-28"] } }), familyStalls({ image_fill: IMG }, "2027-01-01"));
  });
  await t("_thin の無い族は前の形と1つも変わらない（12/24 の実物の並び）", () => {
    const DAYS: FamilyDays = {
      route: ["2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13", "2026-12-23", "2026-12-24"],
      cost: [...span("2026-11-25", "2026-12-07"), "2026-12-11"],
      pro_search_miss: ["2026-12-08", ...span("2026-12-10", "2026-12-17"), "2026-12-20"],
      image_mismatch: ["2026-12-08", "2026-12-10"],
      weekly: ["2026-12-06", "2026-12-13", "2026-12-20"],
      old: ["2026-11-10", "2026-11-11", "2026-11-12", "2026-11-20"],
    };
    assert.deepEqual(familyStalls(DAYS, "2026-12-23", { thin: {} }), familyStalls(DAYS, "2026-12-23"));
    assert.deepEqual(familyStalls(DAYS, "2026-12-23", { thin: { other: ["2026-12-20"] } }).filter((x) => x.family !== "other"), familyStalls(DAYS, "2026-12-23"));
  });

  // ── 流れの点検の判定の文 ──
  await t("判定: _thin が無ければ赤（止まった 1・image_fill 最後 12-29）・あれば緑で「材料の足りない日で待つ」を出す", () => {
    const base = { refDay: "2027-01-01", days: { image_fill: IMG, core: span("2026-12-18", "2027-01-01") } as FamilyDays, writers: {} };
    const bad = metricFamiliesVerdict(base);
    assert.equal(bad.state, "bad"); assert.ok(bad.why.includes("image_fill 最後 12-29"), bad.why);
    const good = metricFamiliesVerdict({ ...base, thin: { image_fill: span("2026-12-30", "2027-01-01") } });
    assert.equal(good.state, "ok"); assert.ok(good.why.includes("材料の足りない日で待つ 1（image_fill 3日）"), good.why);
    const mat = metricFamiliesVerdict({ ...base, refDay: "2027-01-06", days: { image_fill: IMG, core: span("2026-12-18", "2027-01-06") }, thin: { image_fill: span("2026-12-30", "2027-01-06") } });
    assert.equal(mat.state, "bad"); assert.ok(mat.why.includes("材料の足りない日が 8日続く") && mat.why.includes("材料の元を確かめる"), mat.why);
    const wr = metricFamiliesVerdict({ ...base, refDay: "2027-01-02", days: { image_fill: IMG, core: span("2026-12-18", "2027-01-02") }, thin: { image_fill: ["2026-12-30"] } });
    assert.equal(wr.state, "bad"); assert.ok(wr.why.includes("材料の足りない日の行も 12-30 で止まった"), wr.why);
  });

  // ── 流れの点検の読み（metricFamilyFacts）: _thin の行は本物の日に入れず thin に分ける・控えにも残す ──
  await t("読み: _thin の日は days に入れず thin へ・遡りの読みも _thin を足さない・控えに thin を残す", async () => {
    type Row = { day: string; metric: string; source: string };
    const S = "scripts/image-field-fill-daily.ts";
    const rows: Row[] = [
      ...IMG.filter((d) => d >= "2026-12-19").map((day) => ({ day, metric: "image_fill:customer:property_screen:rent_yen", source: S })),
      ...span("2026-12-30", "2027-01-01").map((day) => ({ day, metric: "image_fill:_thin", source: S })),
      ...span("2026-12-19", "2027-01-02").map((day) => ({ day, metric: "core:x", source: "scripts/self-improve.ts" })),
      { day: "2026-12-25", metric: "rare:a", source: S }, { day: "2026-12-10", metric: "rare:a", source: S }, { day: "2026-12-05", metric: "rare:_thin", source: S },
    ];
    const fake = {
      from: () => {
        const f: { day?: string; gte?: string; lt?: string; fam?: string; range?: [number, number]; limit?: number } = {};
        const run = () => {
          let xs = rows.filter((r) => (f.day == null || r.day === f.day) && (f.gte == null || r.day >= f.gte) && (f.lt == null || r.day < f.lt) && (f.fam == null || r.metric === f.fam || r.metric.startsWith(`${f.fam}:`)));
          if (f.range) xs = xs.slice(f.range[0], f.range[1] + 1);
          if (f.limit != null) xs = xs.slice(0, f.limit);
          return { data: xs, error: null };
        };
        const q: Record<string, unknown> = {};
        Object.assign(q, {
          select: () => q, order: () => q,
          eq: (_k: string, v: string) => { f.day = v; return q; },
          gte: (_k: string, v: string) => { f.gte = v; return q; },
          lt: (_k: string, v: string) => { f.lt = v; return q; },
          or: (s: string) => { f.fam = s.match(/^metric\.eq\.([^,]+),/)?.[1]; return q; },
          range: (a: number, b: number) => { f.range = [a, b]; return q; },
          limit: (n: number) => { f.limit = n; return q; },
          then: (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => Promise.resolve(run()).then(res, rej),
        });
        return q;
      },
    };
    const cache = join(tmpdir(), `quality-thin-day-test-${process.pid}.json`);
    try {
      const m = await metricFamilyFacts(fake as unknown as SupabaseClient, Date.parse("2027-01-02T03:00:00Z"), cache, ROOT);
      assert.ok(m);
      assert.equal(m.refDay, "2027-01-01");
      assert.ok(!m.days.image_fill.some((d) => d >= "2026-12-30"), "_thin の日を本物の日に入れていない");
      assert.deepEqual(m.thin?.image_fill, span("2026-12-30", "2027-01-01"));
      assert.ok(m.days.rare.includes("2026-12-10") && !m.days.rare.includes("2026-12-05"), "遡りは本物の行だけ");
      assert.equal(metricFamiliesVerdict(m).state, "ok");
      assert.equal(metricFamiliesVerdict({ ...m, thin: undefined }).state, "bad", "thin を渡さなければ前の赤");
      const saved = JSON.parse(readFileSync(cache, "utf8")) as { thin?: FamilyDays };
      assert.deepEqual(saved.thin?.image_fill, span("2026-12-30", "2027-01-01"));
    } finally { if (existsSync(cache)) rmSync(cache); }
  });

  // ── 条件つきの表の4族の書き手を _thin に移した（01/02 夜・#2255 の次） ──
  await t("条件つきの表の族は全部 _thin の表にもあり、待つ日数が同じ（条件つきの表に手で足すだけの族を作らない）", () => {
    const fams = Object.entries(CONDITIONAL_METRIC_FAMILIES);
    assert.ok(fams.length >= 4, `条件つきの表 ${fams.length}`);
    for (const [fam, c] of fams) {
      assert.ok(THIN_DAY_FAMILIES[fam], `${fam}: 条件つきの表にあるのに THIN_DAY_FAMILIES に無い（書き手で thinDayRowsFor を書き、表に書き手と読み手を足す）`);
      assert.equal(THIN_DAY_FAMILIES[fam].maxThinDays, c.maxGapDays, `${fam}: 待つ日数が食い違う`);
    }
  });
  await t("移した族の止まり: _thin の前は条件つきの表の日数で待つ・_thin の後は書き手の止まりを4日で・材料の元の止まりを待つ日数で見分ける（ext の 01/01 までの本番の日）", () => {
    const EXT = ["2026-12-23", "2026-12-27", "2026-12-28", "2026-12-31", "2027-01-01"];
    const one = (ref: string, thin?: FamilyDays) => familyStalls({ ext: EXT }, ref, { thin }).find((x) => x.family === "ext")!;
    assert.equal(one("2027-01-05").state, "ok", "_thin の前: 条件つきの表の7日まで待つ");
    assert.equal(one("2027-01-06").state, "ok", "_thin の前は、止まった書き手も7日まで見えない（これを _thin で直す）");
    const w = one("2027-01-06", { ext: ["2027-01-02"] });
    assert.deepEqual([w.state, w.stallKind], ["stalled", "writer"], "_thin の後: 書き手が 01/02 で止まった＝4日で赤");
    assert.equal(one("2027-01-05", { ext: span("2027-01-02", "2027-01-05") }).state, "ok", "材料の足りない日が続いても7日までは待つ");
    const m = one("2027-01-09", { ext: span("2027-01-02", "2027-01-09") });
    assert.deepEqual([m.state, m.stallKind], ["stalled", "material"], "材料の足りない日が7日を超えた＝材料の元の止まり");
  });
  await t("読み手: 物件検索の外れの一番弱い所は _thin の行を外す（後の日の _thin で前の日の本物の行を見失わない）", () => {
    const real = [{ day: "2026-12-31", metric: "pro_search_miss_weakest:all", value: 2, n: 10, detail: { cells: [{ kind: "zero", item: "rent", n: 2 }], label: "テストの型" } }];
    const thin = [{ day: "2027-01-01", metric: thinDayMetric("pro_search_miss_weakest"), value: null, n: 0, detail: { why: "w", min: 1 } }];
    const w = weakestFromQdRows(real);
    assert.ok(w && w.day === "2026-12-31", "本物の行だけなら 12/31 の一番弱い所");
    assert.deepEqual(weakestFromQdRows([...real, ...thin]), w);
    assert.ok(missWeakestMorningLine(real).line);
    assert.equal(missWeakestMorningLine([...real, ...thin]).line, missWeakestMorningLine(real).line);
    assert.equal(weakestFromQdRows(thin), null);
    assert.equal(missWeakestMorningLine(thin).line, null);
  });
  await t("書き手: 物件検索が0回の日は pro_search_miss と _weakest の _thin を書く・回がある日は本物の行だけ（偽の DB）", async () => {
    const got: Array<Array<Record<string, unknown>>> = [];
    const sb = { from: (tb: string) => ({ upsert: async (p: Array<Record<string, unknown>>) => { assert.equal(tb, "quality_daily"); got.push(p); return { error: null }; } }) } as unknown as SupabaseClient;
    assert.equal(await writeMissDaily(sb, "2027-01-01", [], "cron/search-audit-daily"), 2);
    assert.deepEqual(got[0].map((r) => r.metric), ["pro_search_miss:_thin", "pro_search_miss_weakest:_thin"]);
    assert.ok(got[0].every((r) => r.value === null && r.n === 0 && r.source === "cron/search-audit-daily" && r.scope === "all" && r.day === "2027-01-01"));
    const d = { site: "all", runs: 3, judged: 0, kinds: { zero: 0, cond: 0, pref_must: 0, pref_soft_zero: 0 }, cells: [], with_map: 0, not_judged: { no_checks: 3 }, zero_relax: { zero_with_map: 0, zero_no_map: 0, no_relax: 0, cells: [] } } as unknown as MissDaily;
    const n = await writeMissDaily(sb, "2027-01-01", [d], "cron/search-audit-daily");
    assert.ok(n >= 2 && got[1].length === n, `回がある日の行 ${n}`);
    assert.ok(!got[1].some((r) => isThinDayMetric(String(r.metric))), "回がある日は _thin を書かない");
    assert.ok(got[1].some((r) => r.metric === "pro_search_miss_weakest:all"));
  });
  await t("見積: 今日の物件の地図があるのに見積の押下が0の日だけ estimate:_thin の材料（0）・地図が古い／本番の照らしが無い／押下がある日は書かない", () => {
    assert.equal(estimateThinInputOf({ day: "2027-01-01", prodMixups: { viewing_invite: { match: 3, miss: 0 } } }, "2027-01-01"), 0);
    assert.equal(estimateThinInputOf({ day: "2027-01-01", prodMixups: { estimate_sheet: { match: 0, miss: 0 } } }, "2027-01-01"), 0);
    assert.equal(estimateThinInputOf({ day: "2027-01-01", prodMixups: { estimate_sheet: { match: 2, miss: 1 } } }, "2027-01-01"), null, "押下がある日は本物の行（estimate:property_match）");
    assert.equal(estimateThinInputOf({ day: "2026-12-31", prodMixups: {} }, "2027-01-01"), null, "地図が古い日は書かない＝地図の止まりは書き手の止まりとして見える");
    assert.equal(estimateThinInputOf({ day: "2027-01-01" }, "2027-01-01"), null, "本番の照らしの無い地図は書かない");
    assert.equal(estimateThinInputOf(null, "2027-01-01"), null);
  });

  // ── 表とコードの自己点検（悪い形を止める） ──
  await t("自己点検: 今のコードは表と食い違いが無い（書き手が族を渡す・値の読み手が外す・LIKE で読む所は全部表にある）", () => {
    const list = execFileSync("git", ["ls-files", "--", "scripts", "app"], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 << 20 }).split(/\r?\n/)
      .filter((p) => /\.(ts|tsx)$/.test(p) && !/__tests__|\.test\./.test(p));
    const files = [...list, "app/lib/quality-thin-day.ts"].filter((p, i, a) => a.indexOf(p) === i && existsSync(join(ROOT, p)))
      .map((p) => ({ path: p, src: readFileSync(join(ROOT, p), "utf8") }));
    assert.ok(files.length > 100, `読めたコード ${files.length}`);
    assert.deepEqual(thinDayRegistryProblems(THIN_DAY_FAMILIES, files), []);
    const w = files.find((f) => f.path === "scripts/image-field-fill-daily.ts")!.src;
    assert.ok(!w.includes("if (write && metrics.length)"), "材料の足りない日に1行も書かない前の形が残っている");
    // 01/02 夜（#2255 の次）: 移した3つの書き手も、_thin を作るだけで書かない形に戻っていない
    const src = (p: string) => files.find((f) => f.path === p)!.src;
    assert.ok(!src("scripts/audit-ext-speed-daily.ts").includes("if (o.write && rows.length) {"), "ext: 材料の足りない日に1行も書かない前の形が残っている");
    assert.ok(!src("app/lib/search-miss-daily-server.ts").includes("const payload = days.flatMap((d) => missDailyRows(d))"), "pro_search_miss: _thin を足さない前の形が残っている");
    assert.ok(/rows\.push\(\.\.\.thinDayRowsFor\(\{ families: \["estimate"\]/.test(src("scripts/audit-domain-close-metrics.ts")), "estimate: _thin を書く行に積んでいない");
  });
  await t("自己点検: 悪い形は止める（外し忘れの読み手・表に無い読み手・族を渡さない書き手・表が古い・待つ日数）", () => {
    const fam: Record<string, ThinDayFamily> = { fam_x: { writer: "scripts/w.ts", readers: ["scripts/r.ts"], aliveReaders: [], maxThinDays: 7, why: "w" } };
    const W = { path: "scripts/w.ts", src: 'thinDayRowsFor({ families: ["fam_x"], rows, day, source, inputN: 1, why })' };
    const R = { path: "scripts/r.ts", src: 'const { rows } = withoutThinDay(data); sb.like("metric", "fam_x:%")' };
    assert.deepEqual(thinDayRegistryProblems(fam, [W, R]), []);
    const has = (xs: string[], mark: string) => assert.ok(xs.some((x) => x.startsWith(mark)), `${mark} が出ない: ${xs.join(" / ")}`);
    has(thinDayRegistryProblems(fam, [W, { path: "scripts/r.ts", src: 'sb.like("metric", "fam_x:%")' }]), "③");
    has(thinDayRegistryProblems(fam, [W, R, { path: "app/lib/new-reader.ts", src: "q.like('metric', 'fam_x:%')" }]), "④");
    has(thinDayRegistryProblems(fam, [{ path: "scripts/w.ts", src: "upsert(rows)" }, R]), "②");
    has(thinDayRegistryProblems(fam, [R]), "②");
    has(thinDayRegistryProblems(fam, [W, { path: "scripts/r.ts", src: "withoutThinDay(data)" }]), "③");
    has(thinDayRegistryProblems({ fam_x: { ...fam.fam_x, maxThinDays: 0 } }, [W, R]), "①");
    has(thinDayRegistryProblems({ "fam:x": fam.fam_x }, [W, R]), "①");
    has(thinDayRegistryProblems({ fam_x: { ...fam.fam_x, aliveReaders: ["scripts/gone.ts"] } }, [W, R]), "③");
  });

  console.log(`quality-thin-day: ${ok} ok`);
})().catch((e) => { console.error(e); process.exit(1); });
