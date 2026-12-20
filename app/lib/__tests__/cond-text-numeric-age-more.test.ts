// COND_TEXT_NUMERIC_AGE_MORE（2026-12-11 作業員F・直す順5の目読み）: 築の言い方の取りこぼし3つ。実物の文そのまま（13f37ce2・eb4e5d3b・58e0e507）
// 実行: npx tsx app/lib/__tests__/cond-text-numeric-age-more.test.ts
import { numericFromText } from "../cond-text-numeric";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, d?: unknown) => { if (ok) pass++; else { fail++; console.log("  NG  " + n + (d !== undefined ? "  " + JSON.stringify(d) : "")); } };
const age = (s: string, on: boolean) => numericFromText(s, on).updates.building_age ?? null;
// 効き（on）
for (const s of ["なるべく新築", "築年数は浅いほど良い", "浅ければ浅い方がいい", "築年数はできるだけ新しい"]) {
  t(`on: ${s} → 10`, age(s, true) === 10, age(s, true));
  t(`off: ${s} → なし（今のまま）`, age(s, false) === null, age(s, false));
}
// 今の言い方は on/off とも同じ
t("築浅 → 10（off）", age("なるべく築浅", false) === 10);
t("築15年以内 → 15（on）", age("築15年以内", true) === 15);
// 守り（on でも作らない）
t("新築でなくても可", age("新築でなくても可", true) === null, age("新築でなくても可", true));
t("築年数はこだわらない", age("築年数はこだわらない", true) === null);
t("築浅にはこだわらない", age("築浅にはこだわらない", true) === null);
t("築30年以上でも可", age("築30年以上でも可", true) === null);
t("浅いキッチン（築でない）", age("浅いシンクは嫌", true) === null, age("浅いシンクは嫌", true));
t("新しい職場（築でない）", age("新しい職場に近い所", true) === null, age("新しい職場に近い所", true));
t("家賃の文", age("家賃は8万以内", true) === null);
t("既定（env なし）は off", numericFromText("なるべく新築").updates.building_age === undefined);
console.log(`cond-text-numeric-age-more: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
