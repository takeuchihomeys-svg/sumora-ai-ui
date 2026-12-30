// 2026-12-30 作業員W2（台帳 #1721 (3)・P0「当てはめの輪」・KB 52a707ff）: 係が晩の初めに当てはめの輪を自分で積む（fit-loop-auto）
// 実行: npx tsx scripts/lib/__tests__/fit-loop-auto.test.ts（env 不要・一時の置き場だけ・LLM 0・DB 0・全 OK で exit 0）
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  claimFitAuto, fitAutoAddArgv, fitAutoDue, fitAutoLabelOf, fitAutoMarkFile, fitAutoMode, fitAutoPlanOf, fitAutoSkipFile, fitAutoWindow, fitNightLabels, fitTurnUsdOf, inFitAutoWindow,
  readFitAutoMark, writeFitAutoMark, FIT_AUTO_MAX_TRIES, FIT_AUTO_MAX_TURNS, FIT_AUTO_STEPS, FIT_AUTO_TURN_USD_DEFAULT, FIT_TURN_MIN_CALLS,
  type FitAutoMark,
} from "../fit-loop-auto";
import { FIT_AUTO_DIR, FIT_LOOP_DIR, FIT_LOOP_MIN_TURNS, fitLoopFacts, newestFitAutoMark } from "../fit-loop-files";
import { DEFAULT_NIGHT_STEPS } from "../fit-loop";
import { isOpenaiNightJob, nightBudgetGate, type NightJob } from "../exam-cost-gate";

let ok = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; } catch (e) { console.error(`NG ${name}`); throw e; } };
const jst = (s: string) => Date.parse(`${s}+09:00`);
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
// 12/28 の晩の1行（runs.jsonl の実物の数: 120番・480回 $2.6927）
const L1228 = { usd: 2.6927, calls: 480 };

t("スイッチと窓: 既定 on・22時〜翌2時（2時ちょうどは外）・時の上書き・読めない値は既定", () => {
  assert.equal(fitAutoMode({}), "on"); assert.equal(fitAutoMode({ EXAM_FIT_LOOP_AUTO: "shadow" }), "shadow"); assert.equal(fitAutoMode({ EXAM_FIT_LOOP_AUTO: " OFF " }), "off");
  assert.equal(fitAutoMode({ EXAM_FIT_LOOP_AUTO: "0" }), "on", "知らない値は既定 on（止めるのは off だけ）");
  const w = fitAutoWindow({});
  assert.deepEqual(w, { start: 22, end: 2 });
  assert.ok(inFitAutoWindow(jst("2026-12-30T22:00:00"), w) && inFitAutoWindow(jst("2026-12-31T01:59:00"), w));
  assert.ok(!inFitAutoWindow(jst("2026-12-31T02:00:00"), w) && !inFitAutoWindow(jst("2026-12-30T21:59:00"), w) && !inFitAutoWindow(jst("2026-12-30T15:00:00"), w));
  assert.deepEqual(fitAutoWindow({ EXAM_FIT_LOOP_AUTO_HOUR: "23", EXAM_FIT_LOOP_AUTO_LAST_HOUR: "x" }), { start: 23, end: 2 });
  assert.deepEqual(fitAutoWindow({ EXAM_FIT_LOOP_AUTO_HOUR: "24", EXAM_FIT_LOOP_AUTO_LAST_HOUR: "" }), { start: 22, end: 2 }, "24時・空は既定");
  assert.ok(inFitAutoWindow(jst("2026-12-30T13:00:00"), { start: 9, end: 17 }), "日をまたがない窓");
});

t("積む時か: 窓の内で印が無ければ積む・決まった印は同じ晩に試さない・積めなかった回は20分空けて3回まで・前の晩の印は見ない", () => {
  const at = jst("2026-12-30T22:30:00");
  const d0 = fitAutoDue(null, at, {});
  assert.equal(d0.due, true); assert.equal(d0.key, "2026-12-30");
  assert.equal(fitAutoDue(null, jst("2026-12-31T01:00:00"), {}).key, "2026-12-30", "0時を過ぎても同じ晩（台本の晩の鍵 fitNightKeyOf と同じ）");
  assert.deepEqual(fitAutoDue(null, at, { EXAM_FIT_LOOP_AUTO: "off" }), { due: false, key: "2026-12-30", why: "EXAM_FIT_LOOP_AUTO=off" });
  assert.equal(fitAutoDue(null, jst("2026-12-30T21:00:00"), {}).why, "窓の外");
  assert.equal(fitAutoDue(null, at, { EXAM_FIT_LOOP_AUTO: "shadow" }).due, true, "shadow も数える（印だけ）");
  const m = (status: FitAutoMark["status"], o: Partial<FitAutoMark> = {}): FitAutoMark => ({ key: "2026-12-30", at: new Date(at - 10 * 60_000).toISOString(), status, ...o });
  for (const s of ["stacked", "human", "held", "shadow"] as const) {
    assert.equal(fitAutoDue(m(s), at, {}).due, false, s);
    // 間の20分を過ぎても決まった印の晩は試さない（間の待ちと取り違えない・壊しの点検で見つけた）
    assert.deepEqual(fitAutoDue(m(s, { at: new Date(at - 3 * 3_600_000).toISOString() }), at, {}), { due: false, key: "2026-12-30", why: `この晩は済み（${s}）` }, `${s}（3時間前）`);
  }
  assert.equal(fitAutoDue(m("failed", { tries: 1 }), at, {}).due, false, "間を空ける");
  assert.equal(fitAutoDue(m("failed", { tries: 1 }), at + 11 * 60_000, {}).due, true, "20分たてばもう一度");
  assert.equal(fitAutoDue(m("failed", { tries: FIT_AUTO_MAX_TRIES }), at + 60 * 60_000, {}).due, false, "3回で止める");
  assert.equal(fitAutoDue({ ...m("stacked"), key: "2026-12-29" }, at, {}).due, true, "前の晩の印は見ない");
});

t("その晩の当てはめの輪の名: 列（積んだ時刻-名.json・.claimed）・結果（名.json・名.out.log）・晩の鍵か MMDD を語として持つ fit- の名だけ", () => {
  const key = "2026-12-30";
  const names = [
    "2026-12-30T06-37-17-366Z-fit-2026-12-30-oa.json", // 12/30 昼に作業員W2 が積んだ実物の名
    "2026-12-30T06-37-17-366Z-fit-2026-12-30-oa.json.claimed",
    "fit-2026-12-30-oa.json", "fit-2026-12-30-oa.out.log",
    "fit-p1-2026-12-29-oa-r1.out.log", "fit-2026-12-29-oa.json", // 前の晩
    "frs-oa-2026-12-29.json", "rf1771-off-1230.json", "rt-main-1230.json", "nmk1890s-off.json", // 別の台本
    "fit-12301.json", "nofit-2026-12-30.json", "fit-2026-12-30-oa.txt", // 語でない・fit- で始まらない・置き場の形でない
  ];
  assert.deepEqual(fitNightLabels(names, key), ["fit-2026-12-30-oa"]);
  assert.deepEqual(fitNightLabels(["fit-1230-oa.json", "2026-12-30T13-00-00-000Z-fit-p0-1230.json"], key), ["fit-1230-oa", "fit-p0-1230"], "MMDD の名");
  assert.deepEqual(fitNightLabels(["fit-p1-2026-12-29-oa-r1.out.log", "2026-12-29T07-00-00-000Z-fit-p1-2026-12-29-oa.json.claimed"], "2026-12-29"), ["fit-p1-2026-12-29-oa", "fit-p1-2026-12-29-oa-r1"], "12/29 の晩の2本");
  // 係が積む名もこの読みで見つかる（次の回の係が「もうある」と読む）
  const label = fitAutoLabelOf(key);
  assert.equal(label, "fit-2026-12-30-auto");
  assert.deepEqual(fitNightLabels([`2026-12-30T13-00-00-000Z-${label}.json`, `${label}.out.log`], key), [label]);
  assert.deepEqual(fitNightLabels([], key), []);
});

t("係の印: 置き場は流れの点検の読む口と同じ（fit-loop/auto/<晩>.json）・書いて読む・晩の違う物と壊れた物は読まない・一番新しい晩", () => {
  const root = mkdtempSync(join(tmpdir(), "fit-auto-"));
  try {
    assert.equal(fitAutoMarkFile(root, "2026-12-30"), join(root, FIT_LOOP_DIR, FIT_AUTO_DIR, "2026-12-30.json"));
    assert.equal(fitAutoSkipFile(root, "2026-12-30"), join(root, FIT_LOOP_DIR, FIT_AUTO_DIR, "skip-2026-12-30"));
    assert.equal(readFitAutoMark(root, "2026-12-30"), null); assert.equal(newestFitAutoMark(root), null, "置き場が無ければ null");
    writeFitAutoMark(root, { key: "2026-12-29", at: "2026-12-29T13:00:00.000Z", status: "stacked", why: "30番" });
    writeFitAutoMark(root, { key: "2026-12-30", at: "2026-12-30T13:00:00.000Z", status: "held", why: "試験の OpenAI の晩の残り $0.20 が届かない", tries: 1 });
    assert.equal(readFitAutoMark(root, "2026-12-30")?.status, "held");
    assert.equal(newestFitAutoMark(root)?.key, "2026-12-30");
    writeFileSync(fitAutoSkipFile(root, "2026-12-31"), "");
    writeFileSync(join(root, FIT_LOOP_DIR, FIT_AUTO_DIR, "2026-12-31.json"), "{書きかけ");
    assert.equal(newestFitAutoMark(root)?.key, "2026-12-30", "書きかけの印と止めの印は飛ばす");
    writeFileSync(join(root, FIT_LOOP_DIR, FIT_AUTO_DIR, "2027-01-01.json"), JSON.stringify({ key: "2026-12-25", at: "x", status: "held" }));
    assert.equal(newestFitAutoMark(root)?.key, "2026-12-30", "名と中の晩が違う印は飛ばす");
    assert.equal(readFitAutoMark(root, "2027-01-01"), null);
    // 流れの点検の読む口（fitLoopFacts）が同じ印を持つ
    mkdirSync(join(root, FIT_LOOP_DIR), { recursive: true });
    writeFileSync(join(root, FIT_LOOP_DIR, "runs.jsonl"), JSON.stringify({ at: "2026-12-29T15:00:00.000Z", night: "2026-12-29", turns: 30 }) + "\n");
    assert.equal(fitLoopFacts(root)?.auto?.key, "2026-12-30");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

t("札: 同じ晩の同じ回はどちらか一方（2つの係）・次の回は取れる", () => {
  const dir = mkdtempSync(join(tmpdir(), "fit-claim-"));
  try {
    assert.equal(claimFitAuto(join(dir, "claim-locks"), "2026-12-30", 1, "a"), true);
    assert.equal(claimFitAuto(join(dir, "claim-locks"), "2026-12-30", 1, "b"), false);
    assert.equal(claimFitAuto(join(dir, "claim-locks"), "2026-12-30", 2, "a"), true);
    assert.equal(claimFitAuto(join(dir, "claim-locks"), "2026-12-31", 1, "a"), true);
    assert.match(readFileSync(join(dir, "claim-locks", "fit-auto-2026-12-30-1.lock"), "utf8"), /"who":"a"/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

t("1番の額: 前の晩の1行の 1回の額×既定の段の数（4）・読めない／回が少ない／0ドル／行なしは既定 $0.03", () => {
  assert.equal(FIT_AUTO_STEPS, DEFAULT_NIGHT_STEPS.length, "台本の既定の段の数と同じ");
  assert.ok((DEFAULT_NIGHT_STEPS as readonly string[]).includes("P0"), "既定の段は P0 を含む（12/29 の P0 なしで断られた形にならない）");
  const a = fitTurnUsdOf(L1228);
  assert.equal(a.from, "last_run"); assert.ok(near(a.usd, (2.6927 / 480) * 4), `${a.usd}`);
  assert.ok(near(fitTurnUsdOf({ usd: 0.634, calls: 120 }).usd, (0.634 / 120) * 4), "P0,P1 だけの晩（2段）も4段の1番に直す");
  assert.ok(near(fitTurnUsdOf({ usd: "2.6927" as unknown as number, calls: "480" as unknown as number }).usd, a.usd), "数の欄が文字でも読む");
  for (const x of [null, undefined, { usd: 0, calls: 480 }, { usd: 2, calls: 0 }, { usd: -1, calls: 480 }, { usd: 0.3, calls: FIT_TURN_MIN_CALLS - 1 }, { usd: "x" as unknown as number, calls: 480 }]) {
    assert.deepEqual(fitTurnUsdOf(x), { usd: FIT_AUTO_TURN_USD_DEFAULT, from: "default" }, JSON.stringify(x));
  }
  assert.equal(fitTurnUsdOf({ usd: 0.3, calls: FIT_TURN_MIN_CALLS }).from, "last_run", "40回からは前の晩の数");
});

const U = fitTurnUsdOf(L1228).usd; // 0.02244
const plan = (leftUsd: number | null, env: Record<string, string> = {}, turnUsd = U) => fitAutoPlanOf({ leftUsd, turnUsd, turnFrom: "last_run", env });

t("お金の順（統括役 12/30 15時台）: ①最低の分 30番×1番×1.25 → ②余りの道の取り分 $2 → ③上乗せ（上限 $3・120番）", () => {
  const p = plan(10);
  assert.ok(near(p.unitUsd, U * 1.25) && near(p.minUsd, 30 * U * 1.25), `${p.unitUsd} ${p.minUsd}`);
  assert.equal(p.reserveUsd, 2); assert.equal(p.capUsd, 3);
  assert.equal(p.turns, 106); assert.equal(p.jobCapUsd, 2.97); assert.equal(p.hold, false, "残り $10: 上限 $3 で止まる");
  // 12/30 の晩の実の数（frs-oa 4.696・nmk1890s 1.744＋0.997・fit-2026-12-30-oa の上限 1.5 → 残り 1.063）
  const jobs: NightJob[] = [
    { label: "frs-oa-2026-12-29", createdAt: "2026-12-30T03:05:00.000Z", usd: 4.696, state: "done", planUsd: null, actualUsd: 4.696 },
    { label: "fit-p1-2026-12-29-oa-r1", createdAt: "2026-12-29T13:00:00.000Z", usd: 0.634, state: "done", planUsd: null, actualUsd: 0.634 }, // 前の晩（12時より前）は数えない
    { label: "nmk1890s-off", createdAt: "2026-12-30T03:30:00.000Z", usd: 1.744, state: "done", planUsd: null, actualUsd: 1.744 },
    { label: "nmk1890s-on", createdAt: "2026-12-30T04:30:00.000Z", usd: 0.997, state: "done", planUsd: null, actualUsd: 0.997 },
    { label: "fit-2026-12-30-oa", createdAt: "2026-12-30T06:37:17.366Z", usd: 1.5, state: "queued", planUsd: null, actualUsd: null },
  ];
  const now = jst("2026-12-30T22:00:00");
  const left = 10 - nightBudgetGate(jobs, 0, now, 10).usedUsd;
  assert.ok(near(left, 1.063, 1e-9), `${left}`);
  const real = plan(left);
  assert.equal(real.hold, false); assert.equal(real.turns, 30); assert.equal(real.jobCapUsd, 0.84, "最低の分だけ（余りの道の取り分より先に P0 の線を取る）");
  // 最低の分は余りの道の取り分より先: 残り $2.00（取り分と同じ）でも 30番は積む
  const two = plan(2);
  assert.equal(two.hold, false); assert.equal(two.turns, FIT_LOOP_MIN_TURNS); assert.equal(two.jobCapUsd, 0.84);
  assert.equal(plan(2.56).turns, 30, "残り $2.56: 最低の分＋取り分 $2 を引いた後の上乗せ 0");
  // 上乗せは取り分の後: 残り $3.50 → 上乗せ $0.66 → 53番
  const mid = plan(3.5);
  assert.equal(mid.turns, 53); assert.equal(mid.jobCapUsd, 1.48);
  assert.ok(3.5 - mid.jobCapUsd >= mid.reserveUsd, "積んだ後も余りの道の取り分が残る");
  for (let l = 2.85; l <= 12; l += 0.37) { const x = plan(l); assert.ok(!x.hold && l - x.jobCapUsd >= x.reserveUsd - 1e-9, `残り $${l.toFixed(2)}: 取り分を食わない（${x.jobCapUsd}）`); }
  assert.ok(real.why.startsWith("30番・上限 $0.84（試験の OpenAI の晩の残り $1.06 → 最低の分 $0.84（30番）→ 余りの道の取り分 $2.00 → 上乗せ $0.00"), real.why);
});

t("積まない晩（held と訳）: 残りが最低の分に届かない・上限が最低の分より小さい・依頼の下 $0.5 が残りを越える", () => {
  const low = plan(0.5);
  assert.equal(low.hold, true); assert.equal(low.turns, 0); assert.equal(low.jobCapUsd, 0);
  assert.ok(low.why.startsWith("試験の OpenAI の晩の残り $0.50 が当てはめの輪の最低の分 $0.84（30番・1番 $0.028＝前の晩の1番 $0.022×1.25）に届かない"), low.why);
  assert.equal(plan(0.84).hold, true, "残り $0.84 は最低の分 $0.8415 に届かない");
  assert.equal(plan(0.85).hold, false);
  assert.equal(plan(-3).hold, true, "負の残りは 0");
  const cap = plan(10, { EXAM_FIT_LOOP_AUTO_CAP_USD: "0.5" });
  assert.equal(cap.hold, true); assert.match(cap.why, /^上限 \$0\.50（EXAM_FIT_LOOP_AUTO_CAP_USD）が当てはめの輪の最低の分/);
  const tiny = plan(0.3, {}, 0.001);
  assert.equal(tiny.hold, true, "1番が安くても依頼の下 $0.5 が残りを越えれば積まない"); assert.match(tiny.why, /^依頼の上限 \$0\.50（台本の下 \$0\.50）が試験の OpenAI の晩の残り \$0\.30 を越える/);
});

t("上限・取り分・上限なし・前の晩の1行なし: env で変える（読めない値は既定）", () => {
  const big = plan(100, { EXAM_FIT_LOOP_AUTO_CAP_USD: "10" });
  assert.equal(big.turns, FIT_AUTO_MAX_TURNS); assert.equal(big.jobCapUsd, 3.36, "120番まで");
  const none = plan(null);
  assert.equal(none.turns, 106); assert.ok(none.why.includes("残り 上限なし"), none.why);
  const r0 = plan(2.56, { EXAM_FIT_LOOP_AUTO_SPARE_RESERVE_USD: "0" });
  assert.equal(r0.reserveUsd, 0); assert.equal(r0.turns, 91); assert.equal(r0.jobCapUsd, 2.55);
  assert.equal(plan(2.56, { EXAM_FIT_LOOP_AUTO_SPARE_RESERVE_USD: "x" }).reserveUsd, 2); assert.equal(plan(2.56, { EXAM_FIT_LOOP_AUTO_SPARE_RESERVE_USD: "-1" }).reserveUsd, 2);
  assert.equal(plan(10, { EXAM_FIT_LOOP_AUTO_CAP_USD: "0" }).capUsd, 3, "上限 0 は既定");
  const d = fitAutoPlanOf({ leftUsd: 2.56, turnUsd: FIT_AUTO_TURN_USD_DEFAULT, turnFrom: "default", env: {} });
  assert.ok(near(d.minUsd, 1.125)); assert.equal(d.turns, 30); assert.equal(d.jobCapUsd, 1.12);
  assert.ok(d.why.includes("1番 $0.038＝前の晩の1行なし・既定 $0.030×1.25"), d.why);
});

t("積む引数: 人と同じ --add（夜だけ・cmd・係・上限＝台本の --max-usd）・段は台本の既定（--steps なし）・--force／--read-only なし・OpenAI の晩に数える", () => {
  const p = plan(1.063);
  const argv = fitAutoAddArgv({ label: fitAutoLabelOf("2026-12-30"), cwd: "C:/wt/exam-night", capUsd: p.jobCapUsd, turns: p.turns });
  assert.equal(argv[0], "scripts/exam-conductor.ts"); assert.equal(argv[1], "--add");
  for (const x of ["--night", "--runner=cmd", "--label=fit-2026-12-30-auto", "--owner=係", "--notify=main", "--cwd=C:/wt/exam-night", "--cap-usd=0.84", "--max-min=60"]) assert.ok(argv.includes(x), x);
  assert.equal(argv.at(-1), "--cmd=scripts/fit-loop.ts --run --max-turns=30 --max-usd=0.84");
  assert.ok(!argv.some((x) => /--force|--read-only|--steps|--day-ok|--not-before/.test(x)), argv.join(" "));
  const envArg = argv.find((x) => x.startsWith("--env="))!.slice("--env=".length);
  const env = Object.fromEntries(envArg.split(",").filter(Boolean).map((kv) => { const i = kv.indexOf("="); return [kv.slice(0, i), kv.slice(i + 1)]; }));
  assert.deepEqual(env, { LLM_TEST_MODE: "deepseek-all", EXAM_BRAIN_PROVIDER: "openai" });
  assert.equal(isOpenaiNightJob({ label: "fit-2026-12-30-auto", createdAt: "2026-12-30T13:00:00.000Z", runner: "cmd", env, readOnly: false }), true, "試験の OpenAI の晩の関所に数える（d2c52b34）");
  assert.equal(fitAutoAddArgv({ label: "x", cwd: "c", capUsd: 2.968, turns: 106.4 }).at(-1), "--cmd=scripts/fit-loop.ts --run --max-turns=106 --max-usd=2.97");
});

t("入れ物の読む口: fit-loop-auto は node と晩の鍵と流れの点検の読む口だけを読む（輪の部品＝scripts/lib/fit-loop は型だけ）", () => {
  const src = readFileSync(join(__dirname, "..", "fit-loop-auto.ts"), "utf8");
  const imps = src.split(/\r?\n/).filter((l) => /^import /.test(l));
  assert.ok(imps.length >= 4 && imps.every((l) => /from "node:(fs|path)";$/.test(l) || /from "\.\/(exam-night-jobs|fit-loop-files)";$/.test(l) || /^import type .* from "\.\/fit-loop";$/.test(l)), imps.join(" | "));
});

t("係の中の順（文言でなく並び）: 本物の外れの表の次・晩の費用0の仕事より先・REMOTE_ONLY でない係・印→名→手の止め→鍵→札→お金→shadow→積む", () => {
  const src = readFileSync(join(__dirname, "..", "..", "exam-conductor.ts"), "utf8").replace(/\r\n/g, "\n");
  const call = src.indexOf("await fitLoopAutoHook();");
  assert.ok(call > 0 && src.indexOf("await fitLoopAutoHook();", call + 1) < 0, "呼ぶ所は1か所");
  const rm = src.indexOf("await realmissAutoHook();");
  assert.ok(rm > 0 && rm < call, "本物の外れの表の次");
  assert.ok(src.indexOf('const nzFile = join(MARKS, "night-zero-cost-last.json");', call) > call, "晩の費用0の仕事より先（22時に列へ入れる）");
  const block = src.lastIndexOf("if (!REMOTE_ONLY) {", call);
  assert.ok(block > 0 && block === src.lastIndexOf("if (!REMOTE_ONLY) {", rm) && src.indexOf("\n      }\n", block) > call, "本物の外れの表と同じ係の中");
  const start = src.indexOf("async function fitLoopAutoHook()");
  const body = src.slice(start, src.indexOf("\n}\n", start));
  const at = (x: string) => { const i = body.indexOf(x); assert.ok(i > 0, `無い: ${x}`); return i; };
  const order = [
    "FA.readFitAutoMark(", "FA.fitAutoDue(", "FA.fitNightLabels(", "FA.fitAutoSkipFile(", "jobEnvGate(", "serviceKeyPresentOrNotify(", "FA.claimFitAuto(",
    "FA.fitTurnUsdOf(", "examOpenaiNightCapUsd()", "nightBudgetGate(openaiJobsForBudget(), 0, now, oaCap)", "FA.fitAutoPlanOf(", "if (plan.hold) { put({ status: \"held\"",
    "FA.fitAutoMode(process.env) === \"shadow\"", "FA.fitAutoAddArgv(", "spawnSyncBeat(\"npx\", [\"tsx\", \"--env-file=.env.local\", ...argv.map(q)]", "if (ra.status === 0) { put({ status: \"stacked\"", "put({ status: \"failed\"",
  ].map(at);
  assert.deepEqual([...order].sort((a, b) => a - b), order, "順が入れ替わっていない");
  assert.ok(body.includes("[...names(ROOT), ...names(DONE), ...names(RES), ...names(join(ROOT, \"withdrawn\"))]"), "列・済み・結果・取り下げの名を見る（人が積んだ晩）");
  assert.ok(!body.includes("--force") && !body.includes("force"), "--force を付けない");
  assert.ok(/^\s*\} catch \(e\) \{ log\(`当てはめの輪（#1721）を飛ばした/m.test(body), "失敗しても試験の列は止めない（外側の catch）");
});

console.log(`fit-loop-auto ok ${ok}`);
