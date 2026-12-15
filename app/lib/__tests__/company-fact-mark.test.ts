// 実行: npx tsx app/lib/__tests__/company-fact-mark.test.ts（決定論・LLM/DB なし）
// 2026-12-01 作業員A（D の調べ）: 会社の事実が材料に出た番に印 company_fact:<id>（記録だけ）。当て方は材料の1行（buildCompanyFactsNote）と同じ matchCompanyFacts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { COMPANY_FACTS } from "../company-facts";
let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) { pass++; console.log("  OK ", name); } else { fail++; console.log("  NG ", name); } };
const src = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8").replace(/\r\n/g, "\n");
t("材料の1行と同じ当て方（account・applying・enabledStaged）で id を取る", /const companyFactIds = matchCompanyFacts\(customerTextsForCompanyFacts\(\[\.\.\.typedMessages\]\.reverse\(\)\), \{ account: convAccount, applying: isPostApplyStatus\(convStatus\), enabledStaged: cfStaged, viewingOutOfAreaContext, farAreaContext \}\)/.test(src)); // 2026-12-15 作業員W2: farAreaContext も材料の1行と同じ
t("印は company_fact:<id>", /materialMarks\[`company_fact:\$\{id\}`\] = 1/.test(src));
t("D が数える事実 other_company_viewing がある", COMPANY_FACTS.some((f) => f.id === "other_company_viewing"));
console.log(`company-fact-mark: ${pass} pass / ${fail} fail`);
if (fail) process.exitCode = 1;
