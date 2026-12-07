// 実行: npx tsx app/lib/__tests__/company-fact-check-direct.test.ts（決定論・LLM/DB なし）
// 2026-12-02 作業員A（竹内さんの決め 12/02 昼・KB 7e13c776・9c749549）: 二人入居・ライフラインは 資料にあれば即答・無ければ約束を挟まず AIX【確認した（条件・交渉）】
import { COMPANY_FACTS, companyFactCheckDirectOn } from "../company-facts";
let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) { pass++; console.log("  OK ", name); } else { fail++; console.log("  NG ", name); } };
const fact = (id: string) => COMPANY_FACTS.find((f) => f.id === id)!.fact;
const withEnv = <T,>(k: string, v: string | undefined, f: () => T): T => { const old = process.env[k]; if (v === undefined) delete process.env[k]; else process.env[k] = v; try { return f(); } finally { if (old === undefined) delete process.env[k]; else process.env[k] = old; } };
t("既定 off", !companyFactCheckDirectOn({}) && companyFactCheckDirectOn({ COMPANY_FACT_CHECK_DIRECT: "on" }));
const offTwo = withEnv("COMPANY_FACT_CHECK_DIRECT", undefined, () => fact("proxy_two_person_check"));
const onTwo = withEnv("COMPANY_FACT_CHECK_DIRECT", "on", () => fact("proxy_two_person_check"));
t("off: 二人入居は今まで通り（資料に無い時は確認の約束）", /二人入居可能か管理会社に確認させて頂きます/.test(offTwo));
t("on: 二人入居は資料にあれば即答・無ければ約束を挟まず AIX【確認した（条件・交渉）→管理会社に確認した→二人入居について】", /資料のとおりに本文で即答/.test(onTwo) && /確認の約束の返信を挟まず/.test(onTwo) && /二人入居について】ですぐ送る/.test(onTwo) && !/二人入居可能か管理会社に確認させて頂きます/.test(onTwo));
t("on: 代理契約の交渉の約束は今まで通り", /代理契約可能か管理会社に交渉させて頂きます/.test(onTwo));
t("on: 「資料に記載がなかったため」とは書かない（と書いてある）", /「資料に記載がなかったため」とは書かない/.test(onTwo));
const offLife = withEnv("COMPANY_FACT_CHECK_DIRECT", undefined, () => fact("utilities_procedure"));
const onLife = withEnv("COMPANY_FACT_CHECK_DIRECT", "on", () => fact("utilities_procedure"));
t("off: ライフラインは今まで通り（別途ご案内の約束）", /別途ご案内させて頂きます/.test(offLife));
t("on: ライフラインの指定・連絡先は資料にあれば即答・無ければ約束を挟まず AIX【…→ライフラインについて】", /資料に書いてあれば本文で即答/.test(onLife) && /約束の返信を挟まず/.test(onLife) && /ライフラインについて】ですぐ送る/.test(onLife) && !/別途ご案内させて頂きます！！/.test(onLife));
console.log(`company-fact-check-direct: ${pass} pass / ${fail} fail`);
if (fail) process.exitCode = 1;
