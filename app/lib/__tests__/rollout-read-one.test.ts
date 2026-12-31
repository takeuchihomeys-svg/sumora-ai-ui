// npx tsx app/lib/__tests__/rollout-read-one.test.ts
// 2026-12-24 作業員W2（台帳 #1631・統括役 12/24「試験は『同時に100番が来ても読みは1本』『読めない間も前の行が効く』『off で今と同じ』の3つ」）:
//   12/23 23:11:44〜23:13:01 JST に SIN の実体が同じ全件の読み（rollout_overrides）を4秒で125本出し、522／504 が120本。
//   ROLLOUT_READ_ONE（既定 on）: 読み直しは1つの実体で1本・読めなかった時の控えの時刻は落ちた時（止まった読みの後にすぐ次を出さない）
import {
  loadRolloutOverrides, __setRolloutTableReadForTest, __setRolloutCacheForTest, rolloutReadOne, rolloutReadInflight, lastKnownOverrides, stageOn, REFRESH_TIMEOUT_MS,
} from "../rollout";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, detail?: unknown) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`, detail ?? ""); } };
const ROWS = [{ switch_name: "X_TABLE_ALL", stage: "all" }];
const NEW_ROWS = [{ switch_name: "X_TABLE_ALL", stage: "all" }, { switch_name: "X_NEW", stage: "all" }];
const DENIED = { message: "permission denied for table rollout_overrides" }; // 読み直さない誤り（1回で落ちる）
/** 呼ばれた数を数え、gate を開けるまで止まる読み（DB が混んで読みが止まっている形） */
function gatedReader(result: { data?: unknown; error?: { message?: string } | null }) {
  let calls = 0, open: () => void = () => {};
  const gate = new Promise<void>((r) => { open = r; });
  const read = async () => { calls++; await gate; return { data: result.data ?? null, error: result.error ?? null }; };
  return { read, calls: () => calls, open: () => open() };
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

(async () => {
  delete process.env.ROLLOUT_STALE_OK;
  delete process.env.ROLLOUT_READ_ONE;
  delete process.env.VERCEL;
  const old = (ms: number) => ({ at: Date.now() - ms, rows: ROWS });

  t("既定は on（off と書いた時だけ今と同じ）", rolloutReadOne() && (() => { process.env.ROLLOUT_READ_ONE = " OFF "; const v = rolloutReadOne(); delete process.env.ROLLOUT_READ_ONE; return !v; })());

  // ── ① 同時に100番が来ても読みは1本 ──
  {
    __setRolloutCacheForTest(old(61_000));
    const r = gatedReader({ data: NEW_ROWS }); __setRolloutTableReadForTest(r.read);
    const ps = Array.from({ length: 100 }, () => loadRolloutOverrides());
    await sleep(5);
    t("① 控えが切れた後に100番が同時に来ても、読みは1本（読み直し中）", r.calls() === 1 && rolloutReadInflight(), r.calls());
    r.open();
    const got = await Promise.all(ps);
    t("① 100番とも読み直した同じ表を受け取る", got.every((x) => x.length === 2), got.map((x) => x.length).slice(0, 5));
    t("① 読み直しの1本は終われば片付く・次は控えから（読まない）", !rolloutReadInflight() && (await loadRolloutOverrides()).length === 2 && r.calls() === 1);
  }

  // ── ② 読めない間も前の行が効く（読みは1本・落ちた後は60秒読まない） ──
  {
    __setRolloutCacheForTest(old(61_000));
    const r = gatedReader({ error: DENIED }); __setRolloutTableReadForTest(r.read);
    const ps = Array.from({ length: 100 }, () => loadRolloutOverrides());
    await sleep(5);
    t("② 読めない読みが止まっている間も、読みは1本", r.calls() === 1, r.calls());
    r.open();
    const got = await Promise.all(ps);
    t("② 落ちた時は100番とも前の行（表の all が効く）", got.every((x) => x.length === 1 && stageOn("X_TABLE_ALL", null, {}, x)), got.map((x) => x.length).slice(0, 5));
    t("② 落ちた後は前の行を控えて、次の番は読みに行かない", (await loadRolloutOverrides()).length === 1 && r.calls() === 1 && (lastKnownOverrides()?.length ?? 0) === 1);
  }
  {
    // 止まった読み（90秒）が落ちた形: 控えの時刻は落ちた時＝すぐ次の読みを出さない（今は読みを始めた時の時刻＝落ちた時にはもう切れている）
    const realNow = Date.now.bind(Date);
    let shift = 0;
    Date.now = () => realNow() + shift;
    try {
      __setRolloutCacheForTest(old(61_000));
      let calls = 0;
      __setRolloutTableReadForTest(async () => { calls++; shift += 90_000; return { data: null, error: DENIED }; });
      const start = Date.now();
      const a = await loadRolloutOverrides(start);
      const b = await loadRolloutOverrides();
      t("② 90秒止まって落ちた読みの後も、前の行を60秒使う（次の番は読まない）", a.length === 1 && b.length === 1 && calls === 1, { calls });
      // off は今と同じ（控えの時刻は読みを始めた時＝次の番がまた読む）
      process.env.ROLLOUT_READ_ONE = "off";
      __setRolloutCacheForTest(old(61_000)); calls = 0;
      const c = await loadRolloutOverrides(Date.now());
      const d = await loadRolloutOverrides();
      t("③ off: 止まって落ちた読みの後は、次の番がまた読む（今と同じ）", c.length === 1 && d.length === 1 && calls === 2, { calls });
      delete process.env.ROLLOUT_READ_ONE;
    } finally { Date.now = realNow; delete process.env.ROLLOUT_READ_ONE; }
  }

  // ── ③ off で今と同じ（番ごとに読む） ──
  {
    process.env.ROLLOUT_READ_ONE = "off";
    __setRolloutCacheForTest(old(61_000));
    const r = gatedReader({ data: NEW_ROWS }); __setRolloutTableReadForTest(r.read);
    const ps = Array.from({ length: 100 }, () => loadRolloutOverrides());
    await sleep(5);
    t("③ off: 100番が来れば100本読む（今と同じ）", r.calls() === 100 && !rolloutReadInflight(), r.calls());
    r.open();
    const got = await Promise.all(ps);
    t("③ off: 答えは今と同じ（読み直した表）", got.every((x) => x.length === 2));
    delete process.env.ROLLOUT_READ_ONE;
  }

  // ── STALE_OK の道: 裏の1本が4秒で切れた後も、次の1本を始めずに止まっている1本に乗る ──
  {
    process.env.ROLLOUT_STALE_OK = "on";
    __setRolloutCacheForTest(old(61_000));
    const r = gatedReader({ data: NEW_ROWS }); __setRolloutTableReadForTest(r.read);
    const a = await loadRolloutOverrides();
    t("STALE_OK: 切れた控えでも前の行をすぐ返し、裏で1本読む", a.length === 1 && r.calls() === 1);
    await sleep(REFRESH_TIMEOUT_MS + 150);
    const b = await loadRolloutOverrides();
    t("STALE_OK＋READ_ONE: 裏の1本が4秒で切れた後の番も、新しい読みを出さない（止まっている1本に乗る）", b.length === 1 && r.calls() === 1, r.calls());
    r.open();
    await sleep(5);
    t("STALE_OK＋READ_ONE: 止まっていた1本が読めたら控えが新しくなる", (await loadRolloutOverrides()).length === 2 && r.calls() === 1);
    process.env.ROLLOUT_READ_ONE = "off";
    __setRolloutCacheForTest(old(61_000));
    const r2 = gatedReader({ data: NEW_ROWS }); __setRolloutTableReadForTest(r2.read);
    await loadRolloutOverrides();
    await sleep(REFRESH_TIMEOUT_MS + 150);
    await loadRolloutOverrides();
    t("STALE_OK＋off: 4秒で切れた後の番は、もう1本読む（今と同じ）", r2.calls() === 2, r2.calls());
    r2.open();
    await sleep(5);
    delete process.env.ROLLOUT_READ_ONE;
    delete process.env.ROLLOUT_STALE_OK;
  }

  __setRolloutTableReadForTest(null);
  __setRolloutCacheForTest(null);
  console.log(`rollout-read-one: ${pass} OK / ${fail} NG`);
  if (fail) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
