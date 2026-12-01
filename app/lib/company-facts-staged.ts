// app/lib/company-facts-staged.ts（サーバー専用・画面から import しない）— 段階で読む会社の事実のうち、今の会話で on の物の名前
// 2026-11-29 作業員A（台帳 #881）: company-facts.ts は画面からも読まれるので段階の入れ物（node:async_hooks）を持てない。
//   ここで stagedOn を読み、呼ぶ側（brain-core・generate-reply）が opts.enabledStaged に渡す。渡さない所（最終チェック等）には段階の事実は出ない＝off と同じ
import { stagedOn, STAGE_OFF } from "./switch-stage";
export const STAGED_COMPANY_FACTS = ["COMPANY_FACT_RESIDENTIAL_ONLY", "COMPANY_FACT_VIEWING_AREA", "COMPANY_FACT_WHERE_AGENCY"] as const; // 2026-12-02 作業員A: 内覧の対象エリア（竹内さんの決め 12/01）
export function companyFactsEnabledStaged(env: Record<string, string | undefined> = process.env): Set<string> {
  return new Set(STAGED_COMPANY_FACTS.filter((n) => stagedOn(n, env, STAGE_OFF)));
}
