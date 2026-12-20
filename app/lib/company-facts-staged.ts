// app/lib/company-facts-staged.ts（サーバー専用・画面から import しない）— 段階で読む会社の事実のうち、今の会話で on の物の名前
// 2026-11-29 作業員A（台帳 #881）: company-facts.ts は画面からも読まれるので段階の入れ物（node:async_hooks）を持てない。
//   ここで stagedOn を読み、呼ぶ側（brain-core・generate-reply）が opts.enabledStaged に渡す。渡さない所（最終チェック等）には段階の事実は出ない＝off と同じ
import { stagedOn, STAGE_OFF } from "./switch-stage";
// 2026-12-02 作業員A: 名前の表（name: "X"）を stagedOn(表[i].name) で読む＝合わせの点検（stage-coverage の名簿の突き合わせ）が段階で読む名前として数えられる形
export const STAGED_COMPANY_FACT_TABLE = [
  { name: "COMPANY_FACT_RESIDENTIAL_ONLY" }, // 2026-11-29 #881
  { name: "COMPANY_FACT_VIEWING_AREA" }, // 2026-12-02 作業員A: 内覧の対象エリア（竹内さんの決め 12/01）
  { name: "COMPANY_FACT_OUT_OF_AREA_INTRO" }, // 2026-12-15 作業員W2: 関西の外（他県）のお部屋は紹介可・内覧は地場の業者・申込は全国対応（竹内さんの決め 12/15 92b034a2）
  { name: "COMPANY_FACT_WHERE_AGENCY" }, // 2026-12-02 作業員A: どこの不動産に行けば（D の A-3）
  { name: "COMPANY_FACT_BROKERAGE_FEE" }, // 2026-12-02 作業員A: スモラの仲介手数料 2,980円（竹内さんの決め 12/02 昼）
  { name: "COMPANY_FACT_SWITCH_AGENCY" }, // 2026-12-02 作業員A: 他社で申込中の乗り換え（竹内さんの決め 12/02 昼）
  { name: "COMPANY_FACT_PRORATED_MGMT" }, // 2026-12-09 作業員L2: 日割家賃は管理費（共益費）込み（竹内さんの決め 11/29）
  { name: "MGMT_FACT_CHECK_DIRECT" }, // 2026-12-12 作業員R2: ペット・駐車場・床の色・契約の条件・火災保険は資料にあれば即答・無ければ約束を挟まず AIX（竹内さんの決め 12/02 9c749549）
] as const;
export const STAGED_COMPANY_FACTS: readonly string[] = STAGED_COMPANY_FACT_TABLE.map((x) => x.name);
export function companyFactsEnabledStaged(env: Record<string, string | undefined> = process.env): Set<string> {
  return new Set(STAGED_COMPANY_FACT_TABLE.map((_, i) => i).filter((i) => stagedOn(STAGED_COMPANY_FACT_TABLE[i].name, env, STAGE_OFF)).map((i) => STAGED_COMPANY_FACT_TABLE[i].name));
}
