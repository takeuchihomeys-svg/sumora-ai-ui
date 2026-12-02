// 実行: npx tsx app/lib/__tests__/company-fact-fee-switch.test.ts（決定論・LLM/DB なし・文は作った物）
// 2026-12-02 作業員A（竹内さんの決め 12/02 昼）: スモラの仲介手数料 2,980円・他社で申込中の乗り換え
import { matchCompanyFacts, isSwitchFromOtherAgencyAsk } from "../company-facts";
import { STAGED_COMPANY_FACTS } from "../company-facts-staged";
let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) { pass++; console.log("  OK ", name); } else { fail++; console.log("  NG ", name); } };
const FEE = new Set(["COMPANY_FACT_BROKERAGE_FEE"]), SW = new Set(["COMPANY_FACT_SWITCH_AGENCY"]);
const has = (txt: string, id: string, o: Parameters<typeof matchCompanyFacts>[1] = {}) => matchCompanyFacts(txt, o).some((f) => f.id === id);
t("段階の名簿に2つ", ["COMPANY_FACT_BROKERAGE_FEE", "COMPANY_FACT_SWITCH_AGENCY"].every((n) => (STAGED_COMPANY_FACTS as readonly string[]).includes(n)));
t("仲介手数料: off は出さない", !has("仲介手数料はいくらですか？", "brokerage_fee_sumora", { account: "sumora" }));
t("仲介手数料: on・スモラなら出す", has("仲介手数料はいくらですか？", "brokerage_fee_sumora", { account: "sumora", enabledStaged: FEE }));
t("仲介手数料: スモラの 2,980円はイエヤス・ギガには出さない（ブランドで違う）", !has("仲介手数料はいくらですか？", "brokerage_fee_sumora", { account: "ieyasu", enabledStaged: FEE }) && !has("仲介手数料はいくらですか？", "brokerage_fee_sumora", { account: "giga", enabledStaged: FEE }));
t("仲介手数料: イエヤス・ギガは基本 0円の事実（on の時だけ・スモラには出さない）", has("仲介手数料はいくらですか？", "brokerage_fee_ieyasu_giga", { account: "ieyasu", enabledStaged: FEE }) && has("仲介手数料はいくらですか？", "brokerage_fee_ieyasu_giga", { account: "giga", enabledStaged: FEE }) && !has("仲介手数料はいくらですか？", "brokerage_fee_ieyasu_giga", { account: "ieyasu" }) && !has("仲介手数料はいくらですか？", "brokerage_fee_ieyasu_giga", { account: "sumora", enabledStaged: FEE }));
{ const f = matchCompanyFacts("仲介手数料はいくらですか？", { account: "giga", enabledStaged: FEE }).find((x) => x.id === "brokerage_fee_ieyasu_giga")!.fact;
  t("イエヤス・ギガの1行: 基本 0円・AD が出ない物件は手数料あり・額は見積書・管理会社の名前で決めつけない", /基本 0円/.test(f) && /広告料（AD）が出ない物件は仲介手数料をいただく/.test(f) && /御見積書/.test(f) && /管理会社の名前だけで決めつけない/.test(f) && !/2,980円の/.test(f)); }
const fee = matchCompanyFacts("仲介手数料はいくらですか？", { account: "sumora", enabledStaged: FEE }).find((f) => f.id === "brokerage_fee_sumora")!.fact;
t("仲介手数料の1行: 2,980円・例外なし・スモ割の最大とは別の事実（混ぜない）", /例外なし/.test(fee) && /仲介手数料は 2,980円/.test(fee) && /別の事実＝混ぜない/.test(fee) && /初期費用の全部が 2,980円とは言わない/.test(fee));
t("乗り換えの問い: 他社で申込中＋こちらでお願いしたい", isSwitchFromOtherAgencyAsk("他社で申込中なのですが、こちらに乗り換えたいです") && isSwitchFromOtherAgencyAsk("別の不動産で申し込んでいるのですが御社でお願いできますか？"));
t("乗り換えの問いでない: 他社で内覧予定・申込の話が無い", !isSwitchFromOtherAgencyAsk("他社で内覧予定ですがこちらでお願いできますか") && !isSwitchFromOtherAgencyAsk("申込したいです"));
t("乗り換え: off は出さない・on で出す", !has("他社で申込中なのですが、こちらに乗り換えたいです", "switch_from_other_agency") && has("他社で申込中なのですが、こちらに乗り換えたいです", "switch_from_other_agency", { enabledStaged: SW }));
const sw = matchCompanyFacts("他社で申込中なのですが、こちらに乗り換えたいです", { enabledStaged: SW }).find((f) => f.id === "switch_from_other_agency")!.fact;
t("乗り換えの1行: 可能・交渉の約束・結果は AIX", /乗り換えは可能/.test(sw) && /交渉させて頂きます/.test(sw) && /AIX【確認した（条件・交渉）】/.test(sw));
console.log(`company-fact-fee-switch: ${pass} pass / ${fail} fail`);
if (fail) process.exitCode = 1;
