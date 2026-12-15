// 実行: npx tsx scripts/lib/__tests__/exam-base-problems.test.ts
// 2026-12-16 作業員W4: 共有の基準（brain-exam-main）の problems.json を減らさない（12/15 夜 465→6問）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { mergeBaseProblems, problemsArrayOf, baseMergeOn, isBaseWorktree, baseShrinkRefusal } from "../exam-base-problems";

let pass = 0, fail = 0;
const t = (name: string, c: boolean) => { if (c) pass++; else { fail++; console.log(`  ✗ ${name}`); } };

// ① id で上書き・足すだけ
const base = Array.from({ length: 465 }, (_, i) => ({ id: `q${String(i + 1).padStart(3, "0")}`, v: "base" }));
const inc = [{ id: "q074", v: "new" }, { id: "q200", v: "new" }, { id: "q999", v: "new" }];
const r = mergeBaseProblems(base, inc);
t("465問の基準に依頼の3問（うち新しい1問）を足すと 466問", r.merged.length === 466 && r.replaced === 2 && r.added === 1);
t("基準にだけある問題は残る", r.merged.find((p) => p.id === "q001")?.v === "base");
t("同じ id は依頼の物で上書き", r.merged.find((p) => p.id === "q074")?.v === "new");
t("並びは基準のまま・新しい id は後ろ", r.merged[73].id === "q074" && r.merged[465].id === "q999");
t("12/15 夜の形: 6問の依頼でも基準は減らない", mergeBaseProblems(base, base.slice(0, 6)).merged.length === 465);
t("空の依頼でも基準は減らない", mergeBaseProblems(base, []).merged.length === 465);
t("基準を書き換えない（元の配列はそのまま）", base.length === 465 && base[73].v === "base");
t("配列・{problems} のどちらも読む", problemsArrayOf([{ id: "a" }])?.length === 1 && problemsArrayOf({ problems: [{ id: "a" }] })?.length === 1 && problemsArrayOf({ x: 1 }) === null);
t("既定 on・=off で丸ごと写しに戻す", baseMergeOn({}) === true && baseMergeOn({ EXAM_BASE_PROBLEMS_MERGE: "off" }) === false);

// ② --rebuild の書き先が基準で問題数が減る時は断る
const wt = "C:\\Users\\x\\sumora-ai-ui\\.claude\\worktrees\\brain-exam-main";
t("基準の作業ツリーを見分ける", isBaseWorktree(wt, {}) && !isBaseWorktree("C:\\Users\\x\\sumora-ai-ui\\.claude\\worktrees\\w4-x", {}));
t("EXAM_MAIN_WORKTREE も基準", isBaseWorktree("C:\\tmp\\base", { EXAM_MAIN_WORKTREE: "C:\\tmp\\base" }));
t("基準で 465→6 は断る", (baseShrinkRefusal(wt, 465, 6, {}) ?? "").includes("465問 → 6問"));
t("基準で減らない（同じ・増える）は通す", baseShrinkRefusal(wt, 465, 465, {}) === null && baseShrinkRefusal(wt, 6, 10, {}) === null);
t("基準でない作業ツリーは減っても通す", baseShrinkRefusal("C:\\Users\\x\\sumora-ai-ui\\.claude\\worktrees\\w4-x", 465, 4, {}) === null);

// spec も同じ形: 同じ id は依頼の正解が勝つ（12/15 夜の q565 の正解の書き換え）
const specBase = [{ id: "q565", accept: ["AIX:property_check_result"] }, { id: "q001", accept: ["返信"] }];
const sm = mergeBaseProblems(specBase, [{ id: "q565", accept: ["AIX:property_check_result/sent_equipment"] }]);
t("spec: 新しい正解は依頼が勝つ・ほかは残る", sm.merged.length === 2 && sm.merged[0].accept[0] === "AIX:property_check_result/sent_equipment" && sm.merged[1].id === "q001");

// 配線（コードの文がある＝静かに外れない）
const src = (f: string) => readFileSync(join(__dirname, "..", "..", f), "utf8");
t("prepareMainWorktree は問題と spec を足すだけで写す", src("brain-exam.ts").includes('(f === PROBLEMS_FILE || f === "scripts/brain-exam/spec.json") && baseMergeOn() ? copyProblemsMerged(f, join(wt, f)) : copy(f)'));
t("--rebuild は書く前に断りを見る", /baseShrinkRefusal\(process\.cwd\(\), prev\.size, out\.length\)[\s\S]{0,200}\n\s*writeFileSync\(PROBLEMS_FILE, JSON\.stringify\(out, null, 1\)\)/.test(src("brain-exam-add.ts")));

console.log(`exam-base-problems: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
