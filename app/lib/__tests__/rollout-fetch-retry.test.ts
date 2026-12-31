// npx tsx app/lib/__tests__/rollout-fetch-retry.test.ts
// 2026-12-23 作業員W2（台帳 #1487）: 段の表の読みが「TypeError: fetch failed」で落ちた時だけ、短く1回読み直す（rollout.readTableRetryOnFetchFailed）
//   ①1回目 fetch failed→2回目成功で表の段が効く ②2回とも落ちたら今と同じ（空＝env だけ） ③fetch failed 以外は読み直さない
import {
  readTableRetryOnFetchFailed, isFetchFailed, FETCH_FAILED_RETRY_MS, __setRolloutTableReadForTest, __setRolloutCacheForTest,
  loadRolloutOverrides, lastKnownOverrides, stageOn, rolloutRetryCounts, rolloutReadErrorCounts,
} from "../rollout";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, detail?: unknown) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`, detail ?? ""); } };
const ROWS = [{ switch_name: "X_TABLE_ALL", stage: "all" }];
const FETCH_FAILED = { message: "TypeError: fetch failed" }; // 本番の postgrest の返りの文（[rollout] rollout_overrides を読めない: TypeError: fetch failed）
type Step = { data?: unknown; error?: { message?: string } | null; throws?: unknown };
/** 呼ばれるたびに steps を1つずつ返す読み（回数を数える） */
function reader(steps: Step[]) {
  let calls = 0;
  const read = async () => {
    const s = steps[Math.min(calls, steps.length - 1)]; calls++;
    if (s.throws) throw s.throws;
    return { data: s.data ?? null, error: s.error ?? null };
  };
  return { read, calls: () => calls };
}
const noSleep = () => { const waits: number[] = []; return { sleep: async (ms: number) => { waits.push(ms); }, waits }; };

(async () => {
  delete process.env.ROLLOUT_STALE_OK;
  delete process.env.VERCEL;

  // ── 部品（待ちは差し替え） ──
  t("fetch failed の見分け: 返りの文・投げられた TypeError・文字列", isFetchFailed(FETCH_FAILED) && isFetchFailed(new TypeError("fetch failed")) && isFetchFailed("TypeError: fetch failed"));
  t("fetch failed の見分け: 権限・SQL・時間切れの文は違う", !isFetchFailed({ message: "permission denied for table rollout_overrides" }) && !isFetchFailed({ message: 'relation "rollout_overrides" does not exist' }) && !isFetchFailed(new Error("timeout")) && !isFetchFailed(null));
  {
    const r = reader([{ error: FETCH_FAILED }, { data: ROWS }]); const s = noSleep();
    const got = await readTableRetryOnFetchFailed(r.read, FETCH_FAILED_RETRY_MS, s.sleep);
    t("① 1回目 fetch failed → 待って1回読み直して読めた", got.rows?.length === 1 && got.retried && r.calls() === 2 && s.waits.join() === String(FETCH_FAILED_RETRY_MS), { got, calls: r.calls(), waits: s.waits });
  }
  {
    const r = reader([{ throws: new TypeError("fetch failed") }, { data: ROWS }]); const s = noSleep();
    const got = await readTableRetryOnFetchFailed(r.read, 150, s.sleep);
    t("① 投げられた TypeError: fetch failed も1回読み直す", got.rows?.length === 1 && got.retried && r.calls() === 2, { got, calls: r.calls() });
  }
  {
    const r = reader([{ error: FETCH_FAILED }, { error: FETCH_FAILED }, { data: ROWS }]); const s = noSleep();
    const got = await readTableRetryOnFetchFailed(r.read, 150, s.sleep);
    t("② 2回とも落ちたら読めない（読み直しは1回だけ・3回目は読まない）", got.rows === null && got.retried && r.calls() === 2 && got.message.includes("fetch failed"), { got, calls: r.calls() });
  }
  {
    const r = reader([{ error: { message: "permission denied for table rollout_overrides" } }, { data: ROWS }]); const s = noSleep();
    const got = await readTableRetryOnFetchFailed(r.read, 150, s.sleep);
    t("③ 権限の誤りは読み直さない（すぐ返す）", got.rows === null && !got.retried && r.calls() === 1 && s.waits.length === 0 && !got.thrown, { got, calls: r.calls() });
  }
  {
    const r = reader([{ throws: new Error("boom") }, { data: ROWS }]); const s = noSleep();
    const got = await readTableRetryOnFetchFailed(r.read, 150, s.sleep);
    t("③ fetch failed でない例外も読み直さない（投げられた印は残す）", got.rows === null && !got.retried && r.calls() === 1 && got.thrown, { got, calls: r.calls() });
  }
  {
    const r = reader([{ data: ROWS }]); const s = noSleep();
    const got = await readTableRetryOnFetchFailed(r.read, 150, s.sleep);
    t("1回目で読めた時は今と同じ（1回だけ・待たない）", got.rows?.length === 1 && !got.retried && r.calls() === 1 && s.waits.length === 0);
  }

  // ── 表の読みの口（loadRolloutOverrides・本物の 150ms の待ち） ──
  {
    __setRolloutCacheForTest(null);
    const r = reader([{ error: FETCH_FAILED }, { data: ROWS }]); __setRolloutTableReadForTest(r.read);
    const before = rolloutRetryCounts();
    const t0 = Date.now();
    const rows = await loadRolloutOverrides();
    const ms = Date.now() - t0;
    t("① 口: 1回目 fetch failed→2回目成功で表の段が効く（env が off でも表の all）", stageOn("X_TABLE_ALL", null, { X_TABLE_ALL: "off" }, rows) && r.calls() === 2, { rows, calls: r.calls() });
    t("① 口: 読めた表は控えに入る（次の読みは読みに行かない）", (lastKnownOverrides()?.length ?? 0) === 1 && (await loadRolloutOverrides()).length === 1 && r.calls() === 2);
    t("① 口: 待ちは 150ms ほど（1回分）", ms >= FETCH_FAILED_RETRY_MS - 5 && ms < 1000, ms);
    t("① 口: 読み直しの回数（ok）を数える", rolloutRetryCounts().ok === before.ok + 1);
  }
  {
    __setRolloutCacheForTest(null);
    const r = reader([{ error: FETCH_FAILED }]); __setRolloutTableReadForTest(r.read);
    const cold0 = rolloutReadErrorCounts().cold_error, ng0 = rolloutRetryCounts().ng;
    const now = Date.now();
    const rows = await loadRolloutOverrides(now);
    t("② 口: 2回とも落ちたら空の表＝env だけ（env on は on・env off は off）", rows.length === 0 && stageOn("X_TABLE_ALL", null, { X_TABLE_ALL: "on" }, rows) && !stageOn("X_TABLE_ALL", null, {}, rows) && r.calls() === 2, { rows, calls: r.calls() });
    t("② 口: 落ちた後は今と同じ（冷えた落ち＝cold_error・5秒は読み直さない・空の控え）", rolloutReadErrorCounts().cold_error === cold0 + 1 && rolloutRetryCounts().ng === ng0 + 1 && (await loadRolloutOverrides(now + 1000)).length === 0 && r.calls() === 2 && (lastKnownOverrides(now)?.length ?? -1) === 0);
  }
  {
    __setRolloutCacheForTest(null);
    const r = reader([{ error: { message: "permission denied for table rollout_overrides" } }, { data: ROWS }]); __setRolloutTableReadForTest(r.read);
    const t0 = Date.now();
    const rows = await loadRolloutOverrides();
    t("③ 口: fetch failed 以外は読み直さない（1回・待たない・空＝env だけ）", rows.length === 0 && r.calls() === 1 && Date.now() - t0 < FETCH_FAILED_RETRY_MS, { calls: r.calls(), ms: Date.now() - t0 });
  }
  {
    // 起動の時に始めた読みが止まって再開した形: 読みの途中で時計が10分進む。読み直しで読めた控えは「今」の時刻で持つ（古い起動の時刻だと5分より古い扱いで捨てられる）
    __setRolloutCacheForTest(null);
    const realNow = Date.now.bind(Date);
    let shift = 0;
    Date.now = () => realNow() + shift;
    try {
      const startedAt = Date.now();
      const r = reader([{ error: FETCH_FAILED }, { data: ROWS }]);
      __setRolloutTableReadForTest(async () => { if (r.calls() === 0) shift = 10 * 60_000; return r.read(); });
      await loadRolloutOverrides(startedAt);
      t("① 口: 止まって再開した読みでも、読み直しで読めた表は今の控えになる", (lastKnownOverrides()?.length ?? 0) === 1, { at: Date.now() - startedAt });
    } finally { Date.now = realNow; }
  }
  {
    // STALE_OK の時: 番の読みは読み直し中の1本に乗る（読みは増えない）
    process.env.ROLLOUT_STALE_OK = "on";
    __setRolloutCacheForTest(null);
    const r = reader([{ error: FETCH_FAILED }, { data: ROWS }]); __setRolloutTableReadForTest(r.read);
    const [a, b] = await Promise.all([loadRolloutOverrides(), loadRolloutOverrides()]);
    t("STALE_OK: 同時の2つの読みは1本に乗り、両方とも読み直しの表を受け取る", a.length === 1 && b.length === 1 && r.calls() === 2, { a: a.length, b: b.length, calls: r.calls() });
    delete process.env.ROLLOUT_STALE_OK;
  }

  {
    // 2027-01-01 統括役（#2197 ②）: 返りが配列でない（試験の偽の fetch が LLM の答えを返した・壊れた中継）時は読めない扱い。読み直さず、前に読めた行を使う
    const r = reader([{ data: { choices: [] } }]); const s = noSleep();
    const got = await readTableRetryOnFetchFailed(r.read, FETCH_FAILED_RETRY_MS, s.sleep);
    t("②b 返りが配列でない → 読めない扱い（rows null・読み直さない）", got.rows === null && !got.retried && r.calls() === 1 && s.waits.length === 0, { got, calls: r.calls() });
  }
  {
    __setRolloutCacheForTest(null);
    const r = reader([{ data: { choices: [] } }]); __setRolloutTableReadForTest(r.read);
    const rows = await loadRolloutOverrides();
    const known = lastKnownOverrides();
    t("②b 冷えた実体で配列でない返り → 表は空の配列（覚えた物も配列か null＝stageOf の .find で落ちない）", Array.isArray(rows) && rows.length === 0 && (known === null || Array.isArray(known)) && stageOn("X_TABLE_ALL", null, {}, known ?? []) === false, { rows, known });
  }

  __setRolloutTableReadForTest(null);
  __setRolloutCacheForTest(null);
  console.log(`rollout-fetch-retry: ${pass} OK / ${fail} NG`);
  if (fail) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
