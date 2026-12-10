// npx tsx scripts/lib/__tests__/prod-stages.test.ts — 台本を本番と同じ段で読む入口（2026-12-10 作業員L2・DB なし・表は渡す）
import { envConflictsOf, useProdStages, stopProdStagesRefresh, reachedSwitchNames } from "../prod-stages";
import { stagedOn } from "../../../app/lib/switch-stage";
import { __setRolloutCacheForTest } from "../../../app/lib/rollout";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, extra?: unknown) => { if (ok) { pass++; console.log("  OK  " + name); } else { fail++; console.log("  NG  " + name + (extra !== undefined ? "  " + JSON.stringify(extra) : "")); } };

(async () => {
  const table = [
    { switch_name: "SWITCH_NO_CTX_TABLE", stage: "all" },
    { switch_name: "TEST_PS_ALL", stage: "all" },
    { switch_name: "TEST_PS_PCT", stage: "pct:50" },
    { switch_name: "TEST_PS_OFF", stage: "off" },
  ];
  // 食い違い（純関数）
  t("env が無い名前は食い違いにしない", envConflictsOf(table, {}).length === 0);
  t("env=on と表 all は同じ", envConflictsOf(table, { TEST_PS_ALL: "on" }).length === 0);
  t("env=on と表 off は食い違い", JSON.stringify(envConflictsOf(table, { TEST_PS_OFF: "on" })) === JSON.stringify([{ name: "TEST_PS_OFF", env: "on", table: "off" }]));
  t("NAME_STAGE も見る", envConflictsOf(table, { TEST_PS_PCT_STAGE: "pct:10" }).length === 1 && envConflictsOf(table, { TEST_PS_PCT_STAGE: "pct:50" }).length === 0);

  // 表が読めない
  let threw = "";
  try { await useProdStages({ label: "t", load: async () => [], env: {}, refreshMs: 0 }); } catch (e) { threw = String(e); }
  t("表が0行なら止める（既定）", /読めない/.test(threw));
  const soft = await useProdStages({ label: "t", load: async () => { throw new Error("鍵なし"); }, env: {}, requireTable: false, refreshMs: 0 });
  t("requireTable=false は env だけで続ける", soft.fromTable === false && soft.ctx === null);

  // strict の食い違いは止める
  threw = "";
  try { await useProdStages({ label: "t", load: async () => table, env: { TEST_PS_OFF: "on" }, strict: true, refreshMs: 0 }); } catch (e) { threw = String(e); }
  t("strict: env と表が食い違えば止める", /食い違う/.test(threw));

  // 入れ物の外の読みが表で効く
  __setRolloutCacheForTest(null);
  const env: Record<string, string | undefined> = {};
  t("前: 入れ物の外・表なし＝既定 off", stagedOn("TEST_PS_ALL", env, { kind: "off" }) === false);
  const r = await useProdStages({ label: "t", load: async () => table, env, refreshMs: 0, entry: __filename });
  t("後: 表の all が入れ物の外でも効く", stagedOn("TEST_PS_ALL", env, { kind: "off" }) === true);
  t("後: pct は会話 id なしで off 側", stagedOn("TEST_PS_PCT", env, { kind: "off" }) === false);
  t("ctx を返す（表の行）", (r.ctx?.overrides.length ?? 0) === table.length);
  // 非 strict の食い違いは env の方（その行を控えから外す）
  const env2: Record<string, string | undefined> = { TEST_PS_OFF: "on" };
  const r2 = await useProdStages({ label: "t", load: async () => table, env: env2, refreshMs: 0 });
  t("非 strict: 食い違いは env の方で読む（起動の前に入れた env）", r2.envConflicts.length === 1 && stagedOn("TEST_PS_OFF", env2, { kind: "off" }) === true);
  // 12/10 統括役: 表で off の物を、起動の後に台本が env=on にした時も on で読む（off/on を比べる台本の on の回）
  const env3: Record<string, string | undefined> = {};
  const r3 = await useProdStages({ label: "t", load: async () => table, env: env3, refreshMs: 0 });
  t("起動の後: env なしは表の off", stagedOn("TEST_PS_OFF", env3, { kind: "all" }) === false);
  env3.TEST_PS_OFF = "on";
  t("起動の後に env=on → on（表 off より env）", stagedOn("TEST_PS_OFF", env3, { kind: "off" }) === true);
  env3.TEST_PS_OFF = "off";
  env3.TEST_PS_ALL_STAGE = "off";
  t("起動の後に env=off／_STAGE=off → off（表 all より env）", stagedOn("TEST_PS_OFF", env3, { kind: "all" }) === false && stagedOn("TEST_PS_ALL", env3, { kind: "off" }) === false);
  delete env3.TEST_PS_ALL_STAGE;
  t("env を外せば表に戻る", stagedOn("TEST_PS_ALL", env3, { kind: "off" }) === true);
  const { runWithSwitchStage } = await import("../../../app/lib/switch-stage");
  env3.TEST_PS_OFF = "on";
  t("入れ物の中（ctx）でも env が勝つ", runWithSwitchStage(r3.ctx!, () => stagedOn("TEST_PS_OFF", env3, { kind: "off" })) === true);
  // strict（書き込みの台本）は表のまま: 起動の後の env は効かない
  const env4: Record<string, string | undefined> = {};
  await useProdStages({ label: "t", load: async () => table, env: env4, strict: true, refreshMs: 0 });
  env4.TEST_PS_OFF = "on";
  t("strict: 起動の後の env は表に負ける（今まで通り）", stagedOn("TEST_PS_OFF", env4, { kind: "off" }) === false);
  stopProdStagesRefresh();
  __setRolloutCacheForTest(null);

  // 届く名前（fs だけ）
  const names = reachedSwitchNames(require.resolve("../../pref-map-backfill.ts"));
  t("届く名前: pref-map-backfill は condition-tiers の段の名前に届く", names.has("CONDITION_TIERS_AREA_EXAMPLES"), [...names].slice(0, 5));

  console.log(`\n${pass} OK / ${fail} NG`);
  process.exit(fail ? 1 : 0);
})();
