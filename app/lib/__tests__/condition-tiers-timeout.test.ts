// npx tsx app/lib/__tests__/condition-tiers-timeout.test.ts
// 2026-12-05 作業員D: 条件の段の DB の読みの時間切れ（CONDITION_TIERS_TIMEOUT・既定 on・印 cond_tiers_timeout）
import { withCondTiersTimeout, condTiersTimeoutCount, condTiersTimeoutOn, loadConditionTiers, COND_TIERS_TIMEOUT_MS } from "../condition-tiers-server";
import { STAGED_SWITCHES } from "../switch-stage";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, detail?: unknown) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`, detail ?? ""); } };
const never = <T>() => new Promise<T>(() => undefined);

(async () => {
  t("既定は on（段階の名簿に all で入る）・8秒", condTiersTimeoutOn({}) && STAGED_SWITCHES.some((s) => s.name === "CONDITION_TIERS_TIMEOUT" && s.defaultStage.kind === "all") && COND_TIERS_TIMEOUT_MS === 8000);
  t("off にできる", !condTiersTimeoutOn({ CONDITION_TIERS_TIMEOUT: "off" }));

  const n0 = condTiersTimeoutCount();
  const t0 = Date.now();
  const r = await withCondTiersTimeout(never<string>(), "なし", "試験", 50, {});
  t("戻らない読みは時間切れで fallback を返す", r === "なし" && Date.now() - t0 < 1000);
  t("時間切れの回数を数える", condTiersTimeoutCount() === n0 + 1);
  t("間に合った読みはそのまま", (await withCondTiersTimeout(Promise.resolve("ok"), "なし", "試験", 50, {})) === "ok" && condTiersTimeoutCount() === n0 + 1);

  // off は今まで通り待つ（読みが戻ればその値）
  const slow = new Promise<string>((res) => setTimeout(() => res("遅い"), 120));
  t("off は時間切れにしない（待つ）", (await withCondTiersTimeout(slow, "なし", "試験", 50, { CONDITION_TIERS_TIMEOUT: "off" })) === "遅い");

  // loadConditionTiers: DB の select が戻らない時も止まらず null（試験では時間を短くできないので、戻らない sb の形だけ確かめる＝8秒待つ）
  const hang = { from: () => { const q: Record<string, unknown> = {}; for (const k of ["select", "in", "eq", "not", "order", "gt"]) q[k] = () => q; q.limit = () => never(); return q; } };
  const t1 = Date.now();
  const lt = await loadConditionTiers(hang as never, { id: "x" } as never, { PROPERTY_CONDITION_TIERS: "on" });
  t("段の読みの select が戻らなくても約8秒で段なし（null）で続く", lt === null && Date.now() - t1 >= 7900 && Date.now() - t1 < 9500, Date.now() - t1);

  console.log(`\ncondition-tiers-timeout: ${pass} pass / ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();
