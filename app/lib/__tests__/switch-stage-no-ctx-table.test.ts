// 2026-12-08 作業員C（統括役「入れ物の外の点検」(a)）: SWITCH_NO_CTX_TABLE の時だけ、入れ物の外でも前に読めた表の all（と off）が効く。
//   yuma・pct は会話 id が無いので効かない（今と同じ）。既定 off＝今と同じ（表は空）
import { stagedOn, runWithSwitchStage, __noCtxTableForTest, STAGED_SWITCHES, loadOverridesSafe, fallbackCounts } from "../switch-stage";
import { __setRolloutCacheForTest, loadRolloutOverrides, rolloutReadErrorCounts, lastKnownOverrides, COLD_RETRY_MS } from "../rollout";

let ok = 0, ng = 0;
const t = (name: string, f: () => unknown) => { try { const r = f(); if (r === false) throw new Error("false"); ok++; } catch (e) { ng++; console.log("NG", name, e instanceof Error ? e.message : e); } };
const A = STAGED_SWITCHES.find((s) => s.defaultStage.kind === "off")!.name;
const ALLDEF = STAGED_SWITCHES.find((s) => s.defaultStage.kind === "all")?.name;
const rows = (extra: Array<{ switch_name: string; stage: string }>) => extra as never;

t("名簿に入っている（既定 off）", () => STAGED_SWITCHES.find((s) => s.name === "SWITCH_NO_CTX_TABLE")?.defaultStage.kind === "off");

// 既定 off: 表に all があっても入れ物の外は効かない（今と同じ）
__setRolloutCacheForTest({ at: Date.now(), rows: rows([{ switch_name: A, stage: "all" }]) });
t("既定 off: 入れ物の外は表を使わない", () => __noCtxTableForTest({}).length === 0 && stagedOn(A, {}) === false);

// 表で on
__setRolloutCacheForTest({ at: Date.now(), rows: rows([{ switch_name: "SWITCH_NO_CTX_TABLE", stage: "all" }, { switch_name: A, stage: "all" }]) });
t("表で on: 入れ物の外でも表の all が効く", () => stagedOn(A, {}) === true);
t("env の =on でも on", () => { __setRolloutCacheForTest({ at: Date.now(), rows: rows([{ switch_name: A, stage: "all" }]) }); return stagedOn(A, { SWITCH_NO_CTX_TABLE: "on" }) === true; });

// yuma・pct は効かない（会話 id が無い）
__setRolloutCacheForTest({ at: Date.now(), rows: rows([{ switch_name: "SWITCH_NO_CTX_TABLE", stage: "all" }, { switch_name: A, stage: "yuma" }]) });
t("yuma は入れ物の外で効かない", () => stagedOn(A, {}) === false);
__setRolloutCacheForTest({ at: Date.now(), rows: rows([{ switch_name: "SWITCH_NO_CTX_TABLE", stage: "all" }, { switch_name: A, stage: "pct:50" }]) });
t("pct は入れ物の外で効かない", () => stagedOn(A, {}) === false);

// 表の off は既定 all の物を止める（悪化で戻した事が入れ物の外にも届く）
if (ALLDEF) {
  __setRolloutCacheForTest({ at: Date.now(), rows: rows([{ switch_name: "SWITCH_NO_CTX_TABLE", stage: "all" }, { switch_name: ALLDEF, stage: "off" }]) });
  t("表の off が入れ物の外にも届く", () => stagedOn(ALLDEF, {}, { kind: "all" }) === false);
}

// 古い表（5分より前）・表が無い時は使わない＝env だけ（今と同じ）
__setRolloutCacheForTest({ at: Date.now() - 6 * 60_000, rows: rows([{ switch_name: "SWITCH_NO_CTX_TABLE", stage: "all" }, { switch_name: A, stage: "all" }]) });
t("5分より古い表は使わない", () => stagedOn(A, {}) === false);
__setRolloutCacheForTest(null);
t("表が無い時は env だけ", () => stagedOn(A, {}) === false && stagedOn(A, { [A]: "on" }) === true);

// 入れ物の中は今と同じ（入れ物の表で読む）
__setRolloutCacheForTest({ at: Date.now(), rows: rows([{ switch_name: "SWITCH_NO_CTX_TABLE", stage: "all" }, { switch_name: A, stage: "all" }]) });
t("入れ物の中は入れ物の表だけで読む", () => runWithSwitchStage({ conversationId: "c1", overrides: [], loadedAt: 0, fellBack: false }, () => stagedOn(A, {})) === false);
__setRolloutCacheForTest(null);


// 入れ物の中: 表の読みが時間切れ・失敗の時、SWITCH_NO_CTX_TABLE なら前に読めた表に倒す（D の見つけ・冷えた起動の時間切れ）
async function fb() {
  const fail = () => Promise.reject(new Error("x"));
  const slow = () => new Promise<never>(() => undefined);
  __setRolloutCacheForTest({ at: Date.now(), rows: rows([{ switch_name: A, stage: "all" }]) });
  const c0 = fallbackCounts();
  const r1 = await loadOverridesSafe(fail, 50, () => null, () => false);
  t("既定 off: 失敗は空（今と同じ）", () => r1.fellBack && r1.rows.length === 0);
  const r2 = await loadOverridesSafe(fail, 50, () => null, () => true);
  t("on: 失敗は前に読めた表", () => r2.fellBack && r2.rows.some((o) => o.switch_name === A));
  const r3 = await loadOverridesSafe(slow, 30, () => null, () => true);
  t("on: 時間切れも前に読めた表", () => r3.fellBack && r3.rows.some((o) => o.switch_name === A));
  const c1 = fallbackCounts();
  t("倒れた回数を数える（cache 2・empty 1）", () => c1.cache - c0.cache === 2 && c1.empty - c0.empty === 1);
  t("理由を分ける（error 2・timeout 1）", () => c1.error - c0.error === 2 && c1.timeout - c0.timeout === 1);
  __setRolloutCacheForTest(null);
  const r4 = await loadOverridesSafe(fail, 50, () => null, () => true);
  t("on でも表が無ければ空", () => r4.fellBack && r4.rows.length === 0);
  const r5 = await loadOverridesSafe(() => Promise.resolve(rows([{ switch_name: A, stage: "yuma" }])), 50, () => null, () => true);
  t("読めた時は読めた表（倒れない）", () => !r5.fellBack && r5.rows[0].stage === "yuma");
}
// 表の読みの失敗（fetch failed）: 前の行があれば前の行・冷えていれば空を数秒だけ覚えて読み直す
async function readErr() {
  const keep = { u: process.env.NEXT_PUBLIC_SUPABASE_URL, k: process.env.SUPABASE_SERVICE_ROLE_KEY };
  process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:9"; process.env.SUPABASE_SERVICE_ROLE_KEY = "x";
  try {
    __setRolloutCacheForTest(null);
    const e0 = rolloutReadErrorCounts();
    const r1 = await loadRolloutOverrides(Date.now(), { fresh: true });
    const e1 = rolloutReadErrorCounts();
    t("冷えた失敗は空・cold_error を数える", () => r1.length === 0 && e1.cold_error - e0.cold_error === 1);
    t("冷えた失敗は数秒で読み直す（1分覚えない）", () => { const now = Date.now(); return lastKnownOverrides(now) !== null && COLD_RETRY_MS <= 10_000; });
    __setRolloutCacheForTest({ at: Date.now() - 120_000, rows: rows([{ switch_name: A, stage: "all" }]) });
    const r2 = await loadRolloutOverrides(Date.now(), { fresh: true });
    const e2 = rolloutReadErrorCounts();
    t("温まった失敗は前の行を返す・error を数える", () => r2.some((o) => o.switch_name === A) && e2.error - e1.error === 1);
  } finally { process.env.NEXT_PUBLIC_SUPABASE_URL = keep.u; process.env.SUPABASE_SERVICE_ROLE_KEY = keep.k; __setRolloutCacheForTest(null); }
}
fb().then(readErr).then(() => {
console.log(`switch-stage-no-ctx-table ok ${ok}${ng ? ` ng ${ng}` : ""}`);
if (ng) process.exit(1);
});
