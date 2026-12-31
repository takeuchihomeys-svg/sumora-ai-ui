// 2026-12-30 統括役（#2079・竹内さん 12/29「試験のたびの振り返りを作ってよいで」KB 8c118a18）: 試験の後の振り返りの追いつき（係の繰り返しの中の手）
// 実行: npx tsx scripts/lib/__tests__/exam-review-auto.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { REVIEW_AUTO_TIMEOUT_MS, reviewAutoArgv, reviewAutoDays, reviewAutoLineOf, reviewAutoOn } from "../exam-review-auto";
import { isExamJob } from "../exam-near-hook";

let n = 0; const t = (name: string, ok: boolean) => { assert.ok(ok, name); n++; };

// --- 止める・日数 ---
t("既定は on", reviewAutoOn({}) === true);
t("off で止まる（大文字・空白も）", reviewAutoOn({ EXAM_REVIEW_AUTO: "off" }) === false && reviewAutoOn({ EXAM_REVIEW_AUTO: " OFF " }) === false);
t("on・ほかの字は on", reviewAutoOn({ EXAM_REVIEW_AUTO: "on" }) === true && reviewAutoOn({ EXAM_REVIEW_AUTO: "1" }) === true);
t("日数の既定は 2", reviewAutoDays({}) === 2 && reviewAutoDays({ EXAM_REVIEW_AUTO_DAYS: "" }) === 2);
t("日数は 1〜8 に収める", reviewAutoDays({ EXAM_REVIEW_AUTO_DAYS: "5" }) === 5 && reviewAutoDays({ EXAM_REVIEW_AUTO_DAYS: "20" }) === 8 && reviewAutoDays({ EXAM_REVIEW_AUTO_DAYS: "1" }) === 1);
t("悪い日数は既定に戻す（0・負・字・小数は切り捨て）", reviewAutoDays({ EXAM_REVIEW_AUTO_DAYS: "0" }) === 2 && reviewAutoDays({ EXAM_REVIEW_AUTO_DAYS: "-3" }) === 2 && reviewAutoDays({ EXAM_REVIEW_AUTO_DAYS: "abc" }) === 2 && reviewAutoDays({ EXAM_REVIEW_AUTO_DAYS: "3.7" }) === 3);
t("時間の上限は 3分（係を長く止めない）", REVIEW_AUTO_TIMEOUT_MS === 180_000);

// --- 引数（shell: true で空白の道が2つに割れない） ---
{
  const a = reviewAutoArgv("C:\\Users\\A B\\repo\\scripts\\brain-exam\\results", 2);
  t("tsx で振り返りの台本を追いつきで流す", a[0] === "tsx" && a[1] === "scripts/exam-review.ts" && a[2] === "--catch-up=2");
  t("空白のある道は引用符で包む", a[3] === "\"--results=C:\\Users\\A B\\repo\\scripts\\brain-exam\\results\"");
  t("引数は4つだけ（--env-file を付けない＝DB 0）", a.length === 4 && !a.some((x) => x.includes("env-file")));
  const b = reviewAutoArgv("/repo/scripts/brain-exam/results", 5);
  t("空白の無い道は包まない・日数が入る", b[3] === "--results=/repo/scripts/brain-exam/results" && b[2] === "--catch-up=5");
}

// --- 係のログの1行 ---
{
  const ok = reviewAutoLineOf({ status: 0, sec: 5, stderr: "", stdout: "- q1 ...\n- 振り返りの追いつき（2 日・答案の名札 25）: 対 12（今書いた 1・前から 11・係が流れ中 0）・相手の無い名札 0\n  答案の無い側のある対 4\n" });
  t("済み: 要約の行を出す", ok.includes("済み・5秒") && ok.includes("対 12（今書いた 1・前から 11・係が流れ中 0）") && !ok.includes("- 振り返りの追いつき"));
  t("済み: 要約の行が無ければそう書く", reviewAutoLineOf({ status: 0, sec: 1, stderr: "", stdout: "何か\n" }).includes("要約の行が無い"));
  const bad = reviewAutoLineOf({ status: 1, sec: 2, stdout: "", stderr: "warn\nError: Cannot find module './lib/exam-review'\n    at x" });
  t("落ちた: 終わりの番号と最初の誤りの行・係は続ける", bad.includes("落ちた（終わりの番号 1）") && bad.includes("Cannot find module") && bad.includes("係は続ける") && bad.includes("EXAM_REVIEW_AUTO=off"));
  const to = reviewAutoLineOf({ status: null, sec: 180, stdout: "", stderr: "", error: "spawnSync npx ETIMEDOUT" });
  t("時間切れ: 時間切れと分かる", to.includes("時間切れか止められた") && to.includes("ETIMEDOUT"));
  const masked = reviewAutoLineOf({ status: 1, sec: 1, stdout: "", stderr: "Error: ENOENT C:\\Users\\Yamada Taro\\repo\\x.json" });
  t("道の中の利用者の名前を伏せる", !masked.includes("Yamada") && masked.includes("~\\repo"));
  const maskedOk = reviewAutoLineOf({ status: 0, sec: 1, stderr: "", stdout: "- 振り返りの追いつき（2 日）: 対 1 C:/Users/Yamada Taro/x\n" });
  t("済みの行でも伏せる", !maskedOk.includes("Yamada"));
}

// --- 流す頼み（試験だけ） ---
t("試験の頼みは流す", isExamJob({ runner: "brain-exam" }) && isExamJob({}) && isExamJob({ runner: "cmd" }));
t("型の確かめ・読むだけの頼みは流さない", !isExamJob({ runner: "tsc" }) && !isExamJob({ runner: "tsc-remote" }) && !isExamJob({ runner: "cmd", readOnly: true }));

// --- 構造: 係の繰り返しの「試験の後」の手に入っている（試験の後・--once の前・2つ目の流す役では流さない） ---
{
  const src = readFileSync(join(__dirname, "..", "..", "exam-conductor.ts"), "utf8");
  const i = src.indexOf("await runJob(picked);");
  const after = src.indexOf("nearResolveHook(picked, \"after\");", i);
  const hook = src.indexOf("if (!REMOTE_ONLY && isExamJob(picked)) await reviewAfterExam(picked);", i);
  const once = src.indexOf("if (flag(\"once\")) return;", hook);
  t("係の中で runJob の後・解きの後に振り返り", i > 0 && after > i && hook > after);
  t("--once の前（1本だけ流す時も1枚が出る）", once > hook && src.slice(hook, once).split("\n").length <= 2);
  t("呼び出しは1か所だけ", src.split("await reviewAfterExam(").length === 2);
  const fn = src.slice(src.indexOf("async function reviewAfterExam("), src.indexOf("async function runJob("));
  t("落ちても係は止めない（try と catch で包む）", fn.includes("try {") && fn.includes("} catch (e) {") && fn.includes("係は続ける"));
  t("止めるスイッチと時間の上限を使う", fn.includes("reviewAutoOn(process.env)") && fn.includes("REVIEW_AUTO_TIMEOUT_MS"));
  t("答案は頼みの cwd・台本は係の場所", fn.includes("resultsDirOf(j.cwd)") && fn.includes("cwd: process.cwd()"));
  t("動的に読む（部品が壊れても係の起動は止まらない）", fn.includes("await import(\"./lib/exam-review-auto\")") && !/^import .*exam-review-auto/m.test(src));
}

console.log(`exam-review-auto: ${n} 件 OK`);
