// scripts/lib/compound-six.ts の試験（2026-12-25 作業員W1・台帳 #1666）＋夜の台本 scripts/compound-road-daily.ts の6つの元の読みを文字で読む（DB なし・値は作った値）
// 実行: npx tsx scripts/lib/__tests__/compound-six.test.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  lagOf, nextMilestoneOf, p01Of, failEpisodesOf, mentionsName, sixOf, mostBehindOf, compoundMorningLines, compoundQualityRows, compoundGapOf,
  SIX_KEYS, SIX_GOALS, SIX_OWNER, FLOW_RED_PREFIX, type SixInput, type CronRunLite, type LedgerMention,
} from "../compound-six";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, d?: unknown) => { if (ok) pass++; else { fail++; console.log("  NG  " + name + (d !== undefined ? "  " + JSON.stringify(d) : "")); } };
const NOW = Date.parse("2026-12-25T00:00:00Z");
const H = 3_600_000, Dm = 86_400_000;
const iso = (daysAgo: number) => new Date(NOW - daysAgo * Dm).toISOString();

// ── 越える線からの離れ ──
t("離れ: 少ない方が良い物は (値−線)÷線・越えたら 0", lagOf(SIX_GOALS.decisions_off, 237, null) === 3.74 && lagOf(SIX_GOALS.decisions_off, 50, null) === 0 && lagOf(SIX_GOALS.build_to_on, 8.8, 63) === 0.76);
t("離れ: 多い方が良い物は (線−値)÷線", lagOf(SIX_GOALS.p01_close, 0.18, 160) === 0.82 && lagOf(SIX_GOALS.owner_standard, 68, 595) === 0.32 && lagOf(SIX_GOALS.p01_close, 1.2, 10) === 0);
t("離れ: 数の足りない物（⑥ 30問）は足りない割合も（大きい方）", lagOf(SIX_GOALS.owner_hit, 95, 15) === 0.5 && lagOf(SIX_GOALS.owner_hit, 86.4, 22) === 0.27 && lagOf(SIX_GOALS.owner_hit, 92, 40) === 0);
t("離れ: 数が無い → null", lagOf(SIX_GOALS.decisions_off, null, null) === null && lagOf(SIX_GOALS.decisions_off, NaN, null) === null);
t("途中の目標: 12/25 の①は 12/31 の 120・1/01 からは最後の線 50", nextMilestoneOf(SIX_GOALS.decisions_off, "2026-12-25").v === 120 && nextMilestoneOf(SIX_GOALS.decisions_off, "2027-01-01").v === 50 && nextMilestoneOf(SIX_GOALS.decisions_off, "2027-01-01").by === null);
t("途中の目標: ②は 1/15 まで 10日・1/31 まで 5日", nextMilestoneOf(SIX_GOALS.build_to_on, "2026-12-25").v === 10 && nextMilestoneOf(SIX_GOALS.build_to_on, "2027-01-20").v === 5);

// ── ③ 週の P0/P1 ──
{
  const items = [
    { id: 1, priority: 0, createdAt: iso(2), doneAt: null, events: [] },                                   // 見つかった
    { id: 2, priority: 1, createdAt: iso(3), doneAt: null, events: [{ at: iso(1), to: "on" }] },              // 見つかった＋閉じた（on で終わる）
    { id: 3, priority: 1, createdAt: iso(20), doneAt: null, events: [{ at: iso(2), to: "dropped" }] },        // 閉じた
    { id: 4, priority: 0, createdAt: iso(20), doneAt: null, events: [{ at: iso(10), to: "done" }, { at: iso(2), to: "done" }] }, // 最初の閉じが7日より前＝数えない
    { id: 5, priority: 2, createdAt: iso(1), doneAt: iso(1), events: [] },                                  // P2＝数えない
    { id: 6, priority: 1, createdAt: iso(30), doneAt: iso(3), events: [] },                                 // 動きが無い→done_at
    { id: 7, priority: null, createdAt: iso(1), doneAt: null, events: [] },
    { id: 8, priority: 0, createdAt: iso(9), doneAt: null, events: [{ at: iso(1), to: "testing" }] },          // testing は閉じでない
  ];
  const r = p01Of(items, NOW);
  t("③: 見つかった＝7日の内に作った P0/P1・閉じた＝7日の内に初めて done/dropped/on（動きが無ければ done_at）", r.found === 2 && r.closed === 3 && r.ratio === 1.5, r);
  t("③: 見つかった 0 → 割合 null", p01Of([{ id: 9, priority: 0, createdAt: iso(20), doneAt: iso(1), events: [] }], NOW).ratio === null);
}

// ── ④ 夜の仕事の落ちの山 ──
{
  const runs: CronRunLite[] = [
    // job-a: 毎日・10日前から落ち続け（9日前の1回だけ ok）→ 山1（10日前の1回だけ＝数えない）・山2（8日前〜今・開いている）
    { name: "job-a", at: iso(10), ok: false }, { name: "job-a", at: iso(9), ok: true },
    ...[8, 7, 6, 5, 4, 3, 2, 1].map((d) => ({ name: "job-a", at: iso(d), ok: false as boolean | null })),
    // job-b: 5日前と4日前に落ちて3日前に戻った（持ち主なし）
    { name: "job-b", at: iso(6), ok: true }, { name: "job-b", at: iso(5), ok: false }, { name: "job-b", at: iso(4), ok: false }, { name: "job-b", at: iso(3), ok: true },
    // job-c: 1回だけの落ち＝山にしない・走っている回（null）は飛ばす
    { name: "job-c", at: iso(2), ok: false }, { name: "job-c", at: iso(1.5), ok: null }, { name: "job-c", at: iso(1), ok: true },
    // job-d: 20日前に落ちて18日前に戻った（7日より前＝数えない）
    { name: "job-d", at: iso(20), ok: false }, { name: "job-d", at: iso(19), ok: false }, { name: "job-d", at: iso(18), ok: true },
  ];
  const rows: LedgerMention[] = [
    { id: 11, createdAt: iso(5), doneAt: null, title: "落ちの直し", text: "job-a の誤りを読む" },            // 山2 の始まり（8日前）の後に作った＝持ち主（3日）
    { id: 12, createdAt: iso(30), doneAt: null, title: "古い行", text: "job-b に触れる古いメモ" },             // 始まりの前の普通の行＝数えない
  ];
  const ep = failEpisodesOf(runs, rows, NOW);
  const a = ep.find((e) => e.name === "job-a"), b = ep.find((e) => e.name === "job-b");
  t("④: 2回以上続けた落ちだけ山・1回の落ちと走っている回は山にしない", ep.length === 2 && !ep.some((e) => e.name === "job-c") && !ep.some((e) => e.name === "job-d"), ep);
  t("④: 開いている山（job-a）は始まり 8日前・落ち 8回・持ち主 #11 まで 3日", a?.end === null && a.fails === 8 && a.ownerId === 11 && a.days === 3 && a.start === iso(8), a);
  t("④: 始まりの前の普通の行は持ち主にしない・戻った山は戻るまでの日数（job-b 2日）", b?.ownerId === null && b.days === 2 && b.end === iso(3), b);
  t("④: 一番長い山から並ぶ", ep[0].name === "job-a");
  const flow: LedgerMention = { id: 13, createdAt: iso(12), doneAt: null, title: `${FLOW_RED_PREFIX}繰り返す仕事が止まっていない`, text: "job-b 2回続けて" };
  const b2 = failEpisodesOf(runs, [...rows, flow], NOW).find((e) => e.name === "job-b");
  t("④: 始まりに開いていた流れの点検の赤の行（名を書いた物）は持ち主＝始まりの時に付いた（0日）", b2?.ownerId === 13 && b2.days === 0, b2);
  const closedFlow: LedgerMention = { ...flow, id: 14, doneAt: iso(8) };
  t("④: 始まりの前に閉じた赤の行は持ち主にしない", failEpisodesOf(runs, [...rows, closedFlow], NOW).find((e) => e.name === "job-b")?.ownerId === null);
  const late: LedgerMention = { id: 15, createdAt: iso(1), doneAt: null, title: "後の行", text: "job-b の話" };
  t("④: 戻った後に作った行は持ち主にしない（山の終わりより後）", failEpisodesOf(runs, [late], NOW).find((e) => e.name === "job-b")?.ownerId === null);
  const at75 = failEpisodesOf(runs, rows, NOW - 7.5 * Dm), at65 = failEpisodesOf(runs, rows, NOW - 6.5 * Dm);
  const a65 = at65.find((e) => e.name === "job-a");
  t("④: 前の時点で見る（その後の回と行を使わない）＝7.5日前は job-a の落ち1回で山なし・6.5日前は落ち2回の開いた山で後に作った #11 は持ち主にしない", at75.every((e) => e.name !== "job-a") && a65?.fails === 2 && a65.ownerId === null && a65.days === 1.5, { at75, a65 });
  const ab: LedgerMention = { id: 16, createdAt: iso(6), doneAt: null, title: "別の仕事", text: "job-ab の誤り・update-knowledge:fold-usage" };
  t("④: 名を含む別の名（job-ab）の行は job-a の持ち主にしない（語として当てる）", failEpisodesOf(runs, [...rows, ab], NOW).find((e) => e.name === "job-a")?.ownerId === 11);
  t("④: 名の当て方: 前後が英数・-・: なら別の名・句読点や空白なら同じ名", mentionsName("job-a の誤り", "job-a") && mentionsName("（job-a）", "job-a") && !mentionsName("job-ab", "job-a") && !mentionsName("update-knowledge:fold-usage", "update-knowledge") && mentionsName("update-knowledge:fold-usage 3回", "update-knowledge:fold-usage") && !mentionsName("x", ""));
}

// ── 6つをまとめる ──
const base: SixInput = {
  decisionsOff: { value: 237, gt3: 196, day: "2026-12-25" },
  buildToOn: { medianDays: 8.8, n: 63, p80Days: 11.1 },
  p01: { found: 160, closed: 29, ratio: 0.18 },
  nightFail: { episodes: [{ name: "job-a", start: iso(30), end: null, fails: 30, ownerId: 77, ownerAt: iso(2), days: 28 }] },
  ownerStandard: { owner: 404, problems: 595 },
  ownerHit: { value: 86.4, n: 22, day: "2026-12-24" },
};
{
  const six = sixOf(base, "2026-12-25");
  t("6つ: 並びは①〜⑥・鍵の名簿と同じ", six.map((s) => s.key).join(",") === SIX_KEYS.join(","));
  t("6つ: ⑤＝竹内さん基準の割合 67.9%・⑥の n は答えの数", six[4].value === 67.9 && six[4].n === 595 && six[5].n === 22);
  t("6つ: 途中の目標で ○×（①237 は 12/31 の 120 に届かない＝×・⑥ は 30問に満たない＝×）", six[0].onTrack === false && six[5].onTrack === false);
  t("一番遅れている数＝離れの一番大きい物（④ 28日÷線1日）", mostBehindOf(six)?.key === "night_fail_owner");
  const six2 = sixOf({ ...base, nightFail: { episodes: [] } }, "2026-12-25");
  t("落ちの山なし → ④ は 0（越えた）・一番遅れているのは①", six2[3].value === 0 && six2[3].lag === 0 && mostBehindOf(six2)?.key === "decisions_off");
  const none = sixOf({ decisionsOff: { value: null, gt3: null, day: null }, buildToOn: { medianDays: null, n: 0, p80Days: null }, p01: { found: 0, closed: 0, ratio: null }, nightFail: { episodes: [] }, ownerStandard: null, ownerHit: { value: null, n: null, day: null } }, "2026-12-25");
  t("数が無い物は ？（推測で埋めない）・一番遅れている数＝なし", none.filter((s) => s.onTrack === null).length === 5 && /？/.test(none[0].text) && /？/.test(none[4].text) && mostBehindOf(none) === null);
  const lines = compoundMorningLines(six, { decisions_off: 208, build_to_on: 9.0 }, { decisions_off: 200 }, { id: null, owner: "統括役" });
  t("朝の行: 6つ＋一番遅れている数の行・前の日との差 +29・7日前との差 +37・無い差は —", lines.length === 7 && /前の日 \+29・7日前 \+37/.test(lines[0]) && /前の日 -0\.2・7日前 —/.test(lines[1]) && /一番遅れている数＝④/.test(lines[6]) && /持ち主 統括役/.test(lines[6]), lines);
  t("朝の行: 線と途中の目標（12/31 まで 120本）と問題の数の条件", /線 ≦50本（12\/31 まで 120本）/.test(lines[0]) && /30問以上/.test(lines[5]));
  const q = compoundQualityRows("2026-12-25", six, "test");
  t("quality_daily の行: compound:<鍵>・scope all・値と n と離れ", q.length === 6 && q.every((r) => r.metric.startsWith("compound:") && r.scope === "all") && q[0].value === 237 && q[0].detail.lag === 3.74);
  const g = compoundGapOf(six);
  t("台帳の案: 一番遅れている数だけ・題の頭に鍵（毎朝同じ頭）・持ち主は持ち場", g?.key === "night_fail_owner" && g.title.split("（")[0] === "複利の線の一番遅れている数 night_fail_owner: ④夜の仕事の落ちに持ち主が付くまでの日数" && g.owner === SIX_OWNER.night_fail_owner, g);
  t("台帳の案: 全部の線を越えた → なし", compoundGapOf(sixOf({ ...base, decisionsOff: { value: 10, gt3: 1, day: "d" }, buildToOn: { medianDays: 2, n: 5, p80Days: 3 }, p01: { found: 2, closed: 3, ratio: 1.5 }, nightFail: { episodes: [] }, ownerStandard: { owner: 10, problems: 10 }, ownerHit: { value: 95, n: 40, day: "d" } }, "2026-12-25")) === null);
}

// ── 夜の台本の文字（6つの元の読み）──
const sc = readFileSync(join(__dirname, "..", "..", "compound-road-daily.ts"), "utf8");
t("台本 ①⑥: quality_daily の4つの物差しだけ（今日から10日）", /\.in\("metric", \["core:decision_built_off", "core:decision_off_days_gt3", "owner_model:question_hit", "compound:owner_standard"\]\)\.gte\("day", since10\)/.test(sc));
t("台本 ④: 落ちの名前（ok=false・--only の回を除く・60日）→ その名前の回の ok と時刻だけ（頁読み）", /select\("cron_name, started_at"\)\.eq\("ok", false\)\.is\("result_json->>only", null\)\.gte\("started_at", since60\)/.test(sc) && /select\("started_at, ok"\)\.eq\("cron_name", name\)\.is\("result_json->>only", null\)/.test(sc));
t("台本 ⑤: writer-labels.json の正解の元（送信＋決め）÷問題の数・係の作業ツリーから", /c\["from:takeuchi_send"\] \?\? 0\) \+ \(c\["from:owner_decision"\] \?\? 0\)/.test(sc) && /EXAM_SYNC_WORKTREES \?\? "exam-night"/.test(sc));
t("台本 ②③: 地図の buildToOnOf と p01Of を前の日・7日前の時点でも当てる", /const six = sixAt\(now\), six1 = sixAt\(now - D\), six7 = sixAt\(now - 7 \* D\);/.test(sc) && /buildToOnOf\(items, t\)/.test(sc) && /p01Of\(p01Items, t\)/.test(sc));

console.log(`compound-six: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
