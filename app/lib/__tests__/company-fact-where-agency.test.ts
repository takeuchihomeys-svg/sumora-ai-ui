// 実行: npx tsx app/lib/__tests__/company-fact-where-agency.test.ts（決定論・LLM/DB なし・文は作った物）
// 2026-12-02 作業員A（D の A-3・cd0503c7）: 「どこの不動産に行けば・どこで申込すれば」を他社の内覧の事実に当てる（COMPANY_FACT_WHERE_AGENCY・既定 off）
import { isWhereAgencyAsk, matchCompanyFacts } from "../company-facts";
import { STAGED_COMPANY_FACTS } from "../company-facts-staged";
let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) { pass++; console.log("  OK ", name); } else { fail++; console.log("  NG ", name); } };
const ON = new Set(["COMPANY_FACT_WHERE_AGENCY"]);
const has = (txt: string, o = {}) => matchCompanyFacts(txt, o).some((f) => f.id === "other_company_viewing");
t("どこの不動産に行けば", isWhereAgencyAsk("お部屋があった場合、どこの不動産に行けばいいですか？"));
t("どちらの会社で申込", isWhereAgencyAsk("どちらの会社で申し込みすればいいですか"));
t("どこで申込すれば", isWhereAgencyAsk("良い部屋があったらどこで申込すればいいですか"));
t("どこで内覧だけ（待ち合わせ場所の問い）は数えない", !isWhereAgencyAsk("どこで内覧しますか？") && !isWhereAgencyAsk("当日はどこに行けばいいですか"));
t("会社の場所（住所）の問いは数えない", !isWhereAgencyAsk("会社はどこにありますか"));
t("段階の名簿に入っている", (STAGED_COMPANY_FACTS as readonly string[]).includes("COMPANY_FACT_WHERE_AGENCY"));
t("既定 off では広げた網で当てない", !has("お部屋があった場合、どこの不動産に行けばいいですか？"));
t("on なら他社の内覧の事実が出る", has("お部屋があった場合、どこの不動産に行けばいいですか？", { enabledStaged: ON }));
t("守り（q166 の形）: 今の網は off でも当たる", has("他の不動産屋さんで内覧予定なのですが、こちらでお願いとかもできますか？"));
t("短い問い: どこの不動産になりますか・どこの不動産屋さんでお願いするんですか", isWhereAgencyAsk("その場合どこの不動産になりますか？") && isWhereAgencyAsk("どこの不動産屋さんでお願いするんですか？"));
t("保証会社の問い（どこの会社ですか）は数えない", !isWhereAgencyAsk("保証会社はどこの会社ですか？"));
console.log(`company-fact-where-agency: ${pass} pass / ${fail} fail`);
if (fail) process.exitCode = 1;
