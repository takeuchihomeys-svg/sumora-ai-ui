// npx tsx app/lib/__tests__/rollout-stale.test.ts
// 2026-12-03 作業員D: 冷えた起動の1回目・控えの切れ目で段の表が抜ける件（ROLLOUT_STALE_OK・既定 off）
import { loadOverridesSafe, PREPARE_TIMEOUT_MS } from "../switch-stage";
import { loadRolloutOverrides, __setRolloutCacheForTest, lastKnownOverrides, withTimeout, REFRESH_TIMEOUT_MS, STALE_MAX_MS } from "../rollout";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, detail?: unknown) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`, detail ?? ""); } };
const ROW = [{ switch_name: "PROPERTY_CONDITION_TIERS", stage: "all" }];
const after = (ms: number, rows = ROW) => () => new Promise<typeof ROW>((res) => setTimeout(() => res(rows), ms));

(async () => {
  // 鍵が無い環境でも表を読みに行かないように（試験は DB に触らない）
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;

  // ① スイッチ off は今まで通り（時間切れは空・冷えた時も 300ms）
  delete process.env.ROLLOUT_STALE_OK;
  __setRolloutCacheForTest({ at: 0, rows: ROW });
  const offSlow = await loadOverridesSafe(after(2000), 50);
  t("off: 時間切れは空（前に読めた表があっても使わない＝今まで通り）", offSlow.rows.length === 0 && offSlow.fellBack, offSlow);
  __setRolloutCacheForTest(null);
  const offCold = await loadOverridesSafe(after(PREPARE_TIMEOUT_MS + 400));
  t("off: 冷えた時も 300ms で切る（今まで通り）", offCold.fellBack, offCold);

  // ② on: 時間切れ・失敗は前に読めた表
  process.env.ROLLOUT_STALE_OK = "on";
  __setRolloutCacheForTest({ at: Date.now() - 2 * 60_000, rows: ROW });
  const onSlow = await loadOverridesSafe(after(2000), 50);
  t("on: 時間切れは前に読めた表（fellBack は印として残す）", onSlow.rows.length === 1 && onSlow.fellBack, onSlow);
  const onBad = await loadOverridesSafe(() => Promise.reject(new Error("db down")), 50);
  t("on: DB の失敗も前に読めた表", onBad.rows.length === 1 && onBad.fellBack, onBad);

  // ③ on: 冷えた起動（前に読めた表が無い）の1回目だけ 1.5秒まで待つ
  __setRolloutCacheForTest(null);
  t("on: 冷えた時は前に読めた表が無い", lastKnownOverrides() === null);
  const t0 = Date.now();
  const onCold = await loadOverridesSafe(after(PREPARE_TIMEOUT_MS + 400));
  t("on: 冷えた1回目は 0.7秒の読みでも表が届く", onCold.rows.length === 1 && !onCold.fellBack, onCold);
  t("on: 待ちは読み終わりまで（1.5秒を待たない）", Date.now() - t0 < 1400, Date.now() - t0);
  __setRolloutCacheForTest({ at: Date.now(), rows: ROW });
  const warm = await loadOverridesSafe(after(PREPARE_TIMEOUT_MS + 400));
  t("on: 前に読めた表がある時は 300ms のまま（2回目から待ちを増やさない）", warm.fellBack && warm.rows.length === 1, warm);

  // ④ on: 1分の控えが切れても前の行をすぐ返す（裏で読み直す）
  __setRolloutCacheForTest({ at: 8 * 60_000, rows: ROW });
  const t1 = Date.now();
  const stale = await loadRolloutOverrides(10 * 60_000);
  t("on: 控えが切れても前の行をすぐ返す", stale.length === 1 && Date.now() - t1 < 50, { n: stale.length, ms: Date.now() - t1 });

  // ⑤ 統括役の頼み①: 前の行を返すのは控えが5分以内の時だけ
  const now = 100 * 60_000;
  __setRolloutCacheForTest({ at: now - 4 * 60_000, rows: ROW });
  const fresh4 = await loadRolloutOverrides(now);
  t("on: 4分前の控えはすぐ返す", fresh4.length === 1, fresh4);
  __setRolloutCacheForTest({ at: now - 6 * 60_000, rows: ROW });
  t("on: 6分前の控えは前に読めた表として扱わない", lastKnownOverrides(now) === null);
  const old6 = await loadRolloutOverrides(now);
  t("on: 6分前の控えは返さず読み直しを待つ（この試験は鍵が無いので空）", old6.length === 0, old6);
  __setRolloutCacheForTest({ at: Date.now() - 6 * 60_000, rows: ROW });
  const t2 = Date.now();
  const oldSafe = await loadOverridesSafe(after(PREPARE_TIMEOUT_MS + 400));
  t("on: 5分より古い時は冷えた時と同じく 1.5秒まで待って届く", oldSafe.rows.length === 1 && !oldSafe.fellBack && Date.now() - t2 >= PREPARE_TIMEOUT_MS, oldSafe);

  // ⑥ 統括役の頼み②: 裏の読み直しに時間切れ（止まった1本を残さない）
  __setRolloutCacheForTest({ at: 0, rows: ROW });
  const t3 = Date.now();
  const hung = await withTimeout(new Promise(() => undefined), 80);
  t("読み直しが止まっても時間切れで前の控えを返して終わる", hung.length === 1 && Date.now() - t3 < 1000, { n: hung.length, ms: Date.now() - t3 });
  t("読み直しの時間切れは 3〜5秒", REFRESH_TIMEOUT_MS >= 3000 && REFRESH_TIMEOUT_MS <= 5000 && STALE_MAX_MS === 5 * 60_000);

  // ⑦ 統括役の頼み③: 見張り（fresh）は控えを使わず必ず読み直す
  __setRolloutCacheForTest({ at: Date.now(), rows: ROW });
  const watch = await loadRolloutOverrides(Date.now(), { fresh: true });
  t("見張りは1分以内の控えがあっても読み直す（この試験は鍵が無いので空）", watch.length === 0, watch);

  delete process.env.ROLLOUT_STALE_OK;
  __setRolloutCacheForTest(null);
  console.log(`\nrollout-stale: ${pass} pass / ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();
