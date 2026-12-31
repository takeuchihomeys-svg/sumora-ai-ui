// scripts/lib/__tests__/aix-flip-watch.test.ts — 行き過ぎの見張り（AIX の順番・台帳 #1729 A・2026-12-25 作業員W1）の試験（合成の行だけ・DB/LLM なし）
// 実行: npx tsx scripts/lib/__tests__/aix-flip-watch.test.ts（リポジトリの根から）
// 見る物: 夜の書きの行（組×書き手・月ごとの先へ／遅れ・JST の月の境・形の違う外れは数えない）・朝の行（一番新しい晩だけ・読めない時は「読めない」）・
//   鎖（夜の台本 → 晩の費用0の仕事 → 見張りの見張り NIGHT_JOBS → 朝の aixRootBlock）がどこも欠けていないか
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { FLIP_PAIRS, FLIP_SCOPES, FLIP_METRIC_HEAD, FLIP_MORNING_MONTHS, flipMetricOf, flipQualityRows, flipMonthsOf, flipCellText, aixFlipLines } from "../aix-flip-watch";
import { aixRootBlock } from "../aix-root-block";
import { qualityChainNightSteps } from "../exam-night-jobs";
import { NIGHT_JOBS } from "../quality-chain-health";
import { AIX_BUTTON_LABELS } from "../../../app/lib/aix-taxonomy";
import type { FlipRow } from "../../../app/lib/aix-miss-layer";

let pass = 0, fail = 0;
const t = (name: string, cond: boolean, info?: unknown) => { if (cond) pass++; else { fail++; console.log(`  ✗ ${name}${info === undefined ? "" : ` ${JSON.stringify(info).slice(0, 300)}`}`); } };
const ROOT = join(__dirname, "..", "..", "..");
const src = (p: string) => readFileSync(join(ROOT, p), "utf8");

// 合成の行（会話・本文なし）
const fr = (at: string, brain: string, firstAix: string, directionSub: string): FlipRow => ({ at, brain, firstAix, directionSub });
const E = "estimate_sheet", C = "property_check_result", V = "viewing_invite", M = "meeting_place";
const all: FlipRow[] = [
  fr("2026-10-05T03:00:00Z", C, E, "behind"), fr("2026-10-20T03:00:00Z", C, E, "behind"), // 10月 遅れ 2
  fr("2026-11-02T03:00:00Z", E, C, "skip"), fr("2026-11-10T03:00:00Z", E, C, "skip_back"), fr("2026-11-28T03:00:00Z", E, C, "skip_quiet"), // 11月 先へ 3
  fr("2026-11-30T15:30:00Z", E, C, "skip"), // JST 12/01 00:30 → 12月
  fr("2026-12-20T03:00:00Z", E, C, "skip"), // 12月 先へ 2
  fr("2026-12-21T03:00:00Z", E, C, "repeat"), // 形が違う（数えない）
  fr("2026-12-22T03:00:00Z", V, M, "early"), // 待ち合わせの組の遅れは behind だけ（数えない）
  fr("2026-12-23T03:00:00Z", M, V, "skip"), // 待ち合わせ↔内覧日調整 先へ 1
];
const tk = [all[2], all[6]];

// ── 1. 夜の書きの行 ──
{
  const q = flipQualityRows({ all, takeuchi: tk }, "2026-12");
  t("組3×書き手2＝6行・scope は all／takeuchi", q.length === FLIP_PAIRS.length * FLIP_SCOPES.length && q.filter((r) => r.scope === "all").length === 3 && q.filter((r) => r.scope === "takeuchi").length === 3);
  t("metric の名は aix_flip:<先の駅の AIX>:<前の駅の AIX>", q.every((r) => r.metric.startsWith(FLIP_METRIC_HEAD)) && flipMetricOf(E, C) === "aix_flip:estimate_sheet:property_check_result" && new Set(q.map((r) => `${r.metric}|${r.scope}`)).size === q.length);
  const ec = q.find((r) => r.scope === "all" && r.metric === flipMetricOf(E, C))!;
  t("見積書↔物件確認した: 10月 遅れ 2・11月 先へ 3（skip・skip_back・skip_quiet）・12月 先へ 2（JST の月の境）", JSON.stringify(ec.detail.months) === JSON.stringify([{ month: "2026-10", ahead: 0, lag: 2 }, { month: "2026-11", ahead: 3, lag: 0 }, { month: "2026-12", ahead: 2, lag: 0 }]), ec.detail.months);
  t("value＝その月の先へ・n＝全部の月の和・合計の欄", ec.value === 2 && ec.n === 7 && ec.detail.ahead_total === 5 && ec.detail.lag_total === 2 && ec.detail.month === "2026-12", ec);
  t("形の違う外れ（repeat・early）は数えない", ec.n === 7 && q.find((r) => r.scope === "all" && r.metric === flipMetricOf(V, C))!.n === 0);
  const mv = q.find((r) => r.scope === "all" && r.metric === flipMetricOf(M, V))!;
  t("待ち合わせ↔内覧日調整: 先へ 1", mv.n === 1 && mv.value === 1, mv);
  t("数の無い組も行は書く（0 の月も書いたと分かる）・value 0・months 空", q.some((r) => r.n === 0) && q.filter((r) => r.n === 0).every((r) => r.value === 0 && r.detail.months.length === 0));
  const tkEc = q.find((r) => r.scope === "takeuchi" && r.metric === flipMetricOf(E, C))!;
  t("竹内さんの行は竹内さんの番だけ", tkEc.n === 2 && tkEc.detail.ahead_total === 2, tkEc);
  t("その月に数が無ければ value 0", flipQualityRows({ all }, "2027-01").every((r) => r.value === 0));
  t("書き手の行が無ければその書き手は書かない", flipQualityRows({ all }, "2026-12").length === 3 && flipQualityRows({ all }, "2026-12").every((r) => r.scope === "all") && flipQualityRows({}, "2026-12").length === 0);
  t("組の AIX は全部 AIX の名簿にある（ボタン名で出せる）", FLIP_PAIRS.every(([a, b]) => !!AIX_BUTTON_LABELS[a] && !!AIX_BUTTON_LABELS[b] && a !== b));
}
// ── 2. 朝の行 ──
{
  const day = "2026-12-25";
  const q = flipQualityRows({ all, takeuchi: tk }, "2026-12").map((r) => ({ day, ...r }));
  const lines = aixFlipLines([...q, { day: "2026-12-24", metric: flipMetricOf(E, C), scope: "all", value: 99, n: 99, detail: { months: [{ month: "2026-12", ahead: 99, lag: 99 }] } }, { day, metric: "aix_match:all", scope: "all", value: 50, n: 10, detail: null }]);
  t("見出し＋組3行", lines.length === 1 + FLIP_PAIRS.length, lines);
  t("見出しは一番新しい晩・記録だけ", lines[0].includes(`（${day}）`) && lines[0].includes("記録だけ"), lines[0]);
  t("ボタン名で出す（AIX の名簿）", lines[1].includes(`${AIX_BUTTON_LABELS[E]}↔${AIX_BUTTON_LABELS[C]}`), lines[1]);
  t("月の並びは古い順・先へ／遅れ", lines[1].includes("2026-10 先へ 0・遅れ 2｜2026-11 先へ 3・遅れ 0｜2026-12 先へ 2・遅れ 0"), lines[1]);
  t("竹内さんの数も並べる", lines[1].includes("／竹内さん 2026-11 先へ 1・遅れ 0｜2026-12 先へ 1・遅れ 0"), lines[1]);
  t("古い晩の行（99）は使わない", !lines.join("\n").includes("99"));
  t("数の無い組は該当なし", lines[2].includes("該当なし"), lines[2]);
  t("この晩の行が無い組は「この晩の行なし」", aixFlipLines(q.filter((r) => !(r.metric === flipMetricOf(M, V) && r.scope === "all")))[3].includes("この晩の行なし"));
  t("夜の数えが無い", aixFlipLines([])[0].includes("まだ夜の数えが無い") && aixFlipLines([{ day, metric: "aix_match:all", scope: "all", value: 1, n: 1, detail: null }]).length === 1);
  t("読めない時は「読めない」（まだ無いと取り違えない）", aixFlipLines(q, { readError: "boom" })[0].includes("読めない（boom）") && aixFlipLines(q, { readError: "boom" }).length === 1);
}
// ── 3. 月の読み・並べ方 ──
{
  t("形の違う月は捨てる・古い順", JSON.stringify(flipMonthsOf({ months: [{ month: "2026-12", ahead: 1, lag: 0 }, { month: "2026-1", ahead: 1, lag: 0 }, { month: "2026-11", ahead: -1, lag: 0 }, { month: "2026-10", ahead: 1.5, lag: 0 }, null, { month: "2026-09", ahead: 2, lag: 3 }] })) === JSON.stringify([{ month: "2026-09", ahead: 2, lag: 3 }, { month: "2026-12", ahead: 1, lag: 0 }]));
  t("detail が無い・months が配列でない", flipMonthsOf(null).length === 0 && flipMonthsOf({ months: "x" }).length === 0);
  const five = ["2026-08", "2026-09", "2026-10", "2026-11", "2026-12"].map((month, k) => ({ month, ahead: k, lag: 0 }));
  t(`朝は新しい方から ${FLIP_MORNING_MONTHS} か月（古い順）`, flipCellText(five) === "2026-09 先へ 1・遅れ 0｜2026-10 先へ 2・遅れ 0｜2026-11 先へ 3・遅れ 0｜2026-12 先へ 4・遅れ 0" && flipCellText(five, 2) === "2026-11 先へ 3・遅れ 0｜2026-12 先へ 4・遅れ 0");
  t("空は該当なし", flipCellText([]) === "該当なし");
}
// ── 4. 鎖（夜の台本 → 晩の予定 → 見張りの見張り → 朝の読み）──
{
  const steps = qualityChainNightSteps({}).filter((s) => s.args[0] === "scripts/aix-miss-layers.ts");
  t("夜: 晩の費用0の仕事に1本・--write", steps.length === 1 && steps[0].args.includes("--write"), steps);
  const runner = src("scripts/aix-miss-layers.ts");
  t("夜: 台本は組の表（FLIP_PAIRS）で書く・quality_daily へ・同じ晩は上書き", runner.includes("flipQualityRows(") && runner.includes("for (const [a, k] of FLIP_PAIRS)") && runner.includes('from("quality_daily").upsert(') && runner.includes('onConflict: "day,metric,scope"') && !runner.includes('[["estimate_sheet", "property_check_result"], ["viewing_invite"'));
  t("夜: 昼は書かない門（22〜8時・--force-day）", /h >= 8 && h < 22/.test(runner) && runner.includes('process.argv.includes("--force-day")'));
  const jobs = NIGHT_JOBS.filter((j) => FLIP_PAIRS.every(([a, b]) => j.re.test(flipMetricOf(a, b))));
  t("見張りの見張り: NIGHT_JOBS の1本が全部の組の metric に当たる・ほかの metric には当たらない", jobs.length === 1 && !jobs[0].re.test("aix_match:all") && !jobs[0].re.test("aix_root:material"), jobs.map((j) => j.name));
  t("見張りの見張り: 読みにも入る（名簿に足して読みを忘れると「書いていない」に見える）", src("scripts/lib/quality-chain-health.ts").includes('lite("aix_flip", (q) => q.like("metric", "aix\\\\_flip:%"), recent)'));
}
// ── 5. 朝の読み（aixRootBlock が flip の行を読んで出す・偽の表）──
const likeRe = (p: string) => new RegExp(`^${p.replace(/\\_/g, "_").replace(/%/g, ".*")}$`);
void (async () => {
  const day = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
  const rows = flipQualityRows({ all, takeuchi: tk }, "2026-12").map((r) => ({ day, ...r })) as unknown as Array<Record<string, unknown>>;
  const fakeSb = (o: { failLike?: RegExp } = {}) => ({
    from: (_t: string) => {
      const fs: Array<(r: Record<string, unknown>) => boolean> = [];
      let likeP = "";
      const b: Record<string, unknown> = {};
      Object.assign(b, {
        select: () => b,
        eq: (k: string, v: unknown) => { fs.push((r) => r[k] === v); return b; },
        like: (k: string, p: string) => { likeP = p; const re = likeRe(p); fs.push((r) => re.test(String(r[k]))); return b; },
        gte: (k: string, v: string) => { fs.push((r) => String(r[k]) >= v); return b; },
        order: () => b,
        limit: async () => (o.failLike && o.failLike.test(likeP) ? { data: null, error: { message: "boom" } } : { data: rows.filter((r) => fs.every((f) => f(r))), error: null }),
      });
      return b;
    },
  });
  const out = await aixRootBlock(fakeSb() as never);
  const i = out.findIndex((l) => l.startsWith("- 行き過ぎの見張り"));
  t("朝: aixRootBlock が行き過ぎの見張りの見出しと組3行を出す", i >= 0 && out[i].includes(`（${day}）`) && out.slice(i + 1, i + 1 + FLIP_PAIRS.length).length === FLIP_PAIRS.length && out.slice(i + 1, i + 1 + FLIP_PAIRS.length).every((l) => l.startsWith("  - ")), out.slice(i, i + 4));
  t("朝: 数は夜の行から（見積書↔物件確認した 12月 先へ 2）", !!out[i + 1] && out[i + 1].includes("2026-12 先へ 2・遅れ 0"), out[i + 1]);
  const bad = await aixRootBlock(fakeSb({ failLike: /aix\\_flip/ }) as never);
  t("朝: flip の読みが落ちたら「読めない」（ほかのブロックは出る）", bad.some((l) => l.startsWith("- 行き過ぎの見張り") && l.includes("読めない（boom）")) && bad.some((l) => l.includes("AIX のボタン・ピッカー")), bad.filter((l) => l.includes("行き過ぎ")));
  t("自己点検: 偽の表は like の _ を文字どおりに読む（aix_flip が aixXflip に当たらない）", likeRe("aix\\_flip:%").test("aix_flip:x") && !likeRe("aix\\_flip:%").test("aixXflip:x"));
  console.log(`aix-flip-watch: ${pass} pass / ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();
