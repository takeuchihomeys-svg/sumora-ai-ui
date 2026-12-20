// 実行: npx tsx app/lib/__tests__/company-fact-prorated-mgmt.test.ts（決定論・LLM/DB なし・文は作った物）
// 2026-12-09 作業員L2（竹内さんの決め 11/29）: 日割家賃は管理費（共益費）込み（COMPANY_FACT_PRORATED_MGMT・既定 off）
import { matchCompanyFacts, buildCompanyFactsNote } from "../company-facts";
import { STAGED_COMPANY_FACTS } from "../company-facts-staged";
import { STAGED_SWITCHES } from "../switch-stage";
let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) { pass++; console.log("  OK ", name); } else { fail++; console.log("  NG ", name); } };
const ON = new Set(["COMPANY_FACT_PRORATED_MGMT"]);
const Q = "15日に入居したら日割っていくらになりますか？";
t("段階の名簿に入っている", (STAGED_COMPANY_FACTS as readonly string[]).includes("COMPANY_FACT_PRORATED_MGMT"));
t("段の表に既定 off で入っている", STAGED_SWITCHES.some((s) => s.name === "COMPANY_FACT_PRORATED_MGMT" && s.defaultStage.kind === "off"));
t("既定 off では渡さない（今の prorated_rent だけ）", !matchCompanyFacts(Q).some((f) => f.id === "prorated_rent_mgmt") && matchCompanyFacts(Q).some((f) => f.id === "prorated_rent"));
t("on なら渡す・prorated_rent と両方", matchCompanyFacts(Q, { enabledStaged: ON }).some((f) => f.id === "prorated_rent_mgmt") && matchCompanyFacts(Q, { enabledStaged: ON }).some((f) => f.id === "prorated_rent"));
t("on の1行に（家賃＋管理費）÷その月の日数", /（家賃＋管理費）÷その月の日数/.test(buildCompanyFactsNote(Q, { enabledStaged: ON })));
t("金額の例を持たない（会社の事実は物件の金額を持たない決まり）・31日の月の割り方を書く", /31で割る/.test(buildCompanyFactsNote(Q, { enabledStaged: ON })) && !/[0-9][0-9,]{2,}円/.test(buildCompanyFactsNote(Q, { enabledStaged: ON }).split("日割家賃は管理費")[1] ?? ""));
t("日割を聞いていない通には on でも渡さない", !matchCompanyFacts("ペットは飼えますか？", { enabledStaged: ON }).some((f) => f.id === "prorated_rent_mgmt"));
console.log(`company-fact-prorated-mgmt: ${pass} pass / ${fail} fail`);
if (fail) process.exitCode = 1;
