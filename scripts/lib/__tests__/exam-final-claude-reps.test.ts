// 2026-12-05 作業員L 2代目（統括役の頼み）: 最後の Claude の確かめは依頼の repeat のまま（揺れ・夜の基準で上げない）
// 実行: npx tsx scripts/lib/__tests__/exam-final-claude-reps.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { finalClaudeRunPlan, isFinalClaudeEnv, FINAL_CLAUDE_MAX_CALLS } from "../exam-conductor-core";

let n = 0; const t = (name: string, ok: boolean) => { assert.ok(ok, name); n++; };
t("LLM_TEST_FINAL_CLAUDE=1 だけが Claude の確かめ", isFinalClaudeEnv({ LLM_TEST_FINAL_CLAUDE: "1" }) && isFinalClaudeEnv({ LLM_TEST_FINAL_CLAUDE: " 1 " }) && !isFinalClaudeEnv({ LLM_TEST_FINAL_CLAUDE: "0" }) && !isFinalClaudeEnv({}) && !isFinalClaudeEnv(undefined));
// 12/04 の l2-cl-viewed-1205: 6問・repeat=1 → 揺れる3問が ×4 に上がり --repeat=4（24回・40回で止まった）。今は全部1回・12回
const v = finalClaudeRunPlan(["q136", "q177", "q502", "q009", "q325", "q203"], 1);
t("6問 repeat=1 は全部1回", Object.values(v.reps).every((x) => x === 1) && Object.keys(v.reps).length === 6);
t("--repeat も依頼の repeat（夜の基準で上げない）", v.repeatArg === 1);
t("呼び出しは 6×1×2=12・20以内", v.calls === 12 && !v.over);
t("11問 repeat=1 は 22回で超える", finalClaudeRunPlan(Array.from({ length: 11 }, (_, i) => `q${i}`), 1).over);
t("5問 repeat=2 は 20回ちょうど＝超えない", !finalClaudeRunPlan(["a", "b", "c", "d", "e"], 2).over && FINAL_CLAUDE_MAX_CALLS === 20);
t("repeat が 0・壊れた値でも1回", finalClaudeRunPlan(["a"], 0).repeatArg === 1 && finalClaudeRunPlan(["a"], Number.NaN).repeatArg === 1);
// 配線: 係が Claude の確かめで揺れ・夜の基準の回数を使わない
const src = readFileSync(join(__dirname, "..", "..", "exam-conductor.ts"), "utf8");
t("jobRepsPlan の先頭で Claude の確かめは依頼の回数", /function jobRepsPlan\([^)]*\)[^{]*\{\s*\n\s*\/\/[^\n]*\n\s*if \(isFinalClaudeEnv\(j\.env\)\)/.test(src));
t("--repeat も Claude の確かめは夜の基準で上げない", /--repeat=\$\{fcPlan \? fcPlan\.repeatArg :/.test(src));
console.log(`exam-final-claude-reps: ${n} 通過`);
