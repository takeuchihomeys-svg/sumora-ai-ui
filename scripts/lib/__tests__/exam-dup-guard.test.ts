// scripts/lib/__tests__/exam-dup-guard.test.ts — 同じ依頼を二重に積まない関所（作業員C・2026-12-09）
// 実行: npx tsx scripts/lib/__tests__/exam-dup-guard.test.ts（全 PASS で exit 0）
import { mkdtempSync, existsSync, readdirSync, utimesSync, rmSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { type QueuedJobLite, findDuplicateJob, duplicateJobLine, baseLabelOf, isQueuedJobFile, acquireAddLock, ADD_LOCK_MAX_AGE_MS } from "../exam-dup-guard";
import { refusalKindOf } from "../exam-add-gates";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, extra = "") => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}${extra ? ` -- ${extra}` : ""}`); } };

const CWD = "C:/Users/x/sumora-ai-ui/.claude/worktrees/c-search-brain-1209";
// 12/09 03:02Z の実物: on3d が p1（4問）・p2（5問）に分かれて順番待ち
const queued: { file: string; job: QueuedJobLite }[] = [
  { file: "2026-12-09T03-00-46-557Z-c-prefmap-brain-1209-on3d-p1.json", job: { label: "c-prefmap-brain-1209-on3d-p1", switch: "PREF_MAP_BRAIN", env: { PREF_MAP_BRAIN: "on" }, only: "q476,q035,q434,q565", cwd: CWD, runner: "brain-exam" } },
  { file: "2026-12-09T03-00-46-558Z-c-prefmap-brain-1209-on3d-p2.json.claimed", job: { label: "c-prefmap-brain-1209-on3d-p2", switch: "PREF_MAP_BRAIN", env: { PREF_MAP_BRAIN: "on" }, only: "q482,q521,q034,q547,q187", cwd: CWD, runner: "brain-exam" } },
  { file: "2026-12-09T01-02-04-993Z-l2-aim-nudge-exam-1210.json", job: { label: "l2-aim-nudge-exam-1210", switch: "AIX_BRAIN_AIM_NUDGE", env: {}, only: "", cwd: "C:/x/l2", runner: "cmd" } },
];

console.log("■ ラベルの元");
t("-p<n> を外す", baseLabelOf("c-prefmap-brain-1209-on3d-p2") === "c-prefmap-brain-1209-on3d");
t("-p の無い名はそのまま", baseLabelOf("c-prefmap-brain-1209-on3d") === "c-prefmap-brain-1209-on3d");
t("途中の -p は外さない", baseLabelOf("c-p2-x") === "c-p2-x");

console.log("■ 二重を断る");
{
  const h = findDuplicateJob({ label: "c-prefmap-brain-1209-on3d", switch: "PREF_MAP_BRAIN", env: { PREF_MAP_BRAIN: "on" }, only: "q476,q482,q521,q034,q035,q434,q547,q565", cwd: CWD }, queued);
  t("同じラベルの元（12/09 の二重）は断る", h?.kind === "label" && h.files.length === 2, JSON.stringify(h));
  t("流れている .claimed も数える", !!h?.files.some((f) => f.endsWith(".claimed")));
}
{
  // ラベルだけ変えた積み直し: 問題の組は分けた子を合わせた物（守り q187 を含む）と同じ・env の書き方の揺れ（大文字・空白）は同じ扱い
  const h = findDuplicateJob({ label: "c-prefmap-brain-1209-on3e", switch: "PREF_MAP_BRAIN", env: { PREF_MAP_BRAIN: " ON " }, only: "q565,q434,q035,q476,q482,q521,q034,q547,q187", cwd: CWD.replace(/\//g, "\\") }, queued);
  t("同じスイッチ・env・問題の組・作業ツリーは断る", h?.kind === "same_set" && h.label === "c-prefmap-brain-1209-on3d", JSON.stringify(h));
}
t("問題の組が違えば通す", findDuplicateJob({ label: "c-x", switch: "PREF_MAP_BRAIN", env: { PREF_MAP_BRAIN: "on" }, only: "q476,q482", cwd: CWD }, queued) === null);
t("env の値が違えば通す（親を足した組）", findDuplicateJob({ label: "c-x", switch: "PREF_MAP_BRAIN", env: { PREF_MAP_BRAIN: "on", PREF_MAP_MOVE_IN: "on" }, only: "q476,q035,q434,q565,q482,q521,q034,q547,q187", cwd: CWD }, queued) === null);
t("作業ツリーが違えば通す", findDuplicateJob({ label: "c-x", switch: "PREF_MAP_BRAIN", env: { PREF_MAP_BRAIN: "on" }, only: "q476,q035,q434,q565,q482,q521,q034,q547,q187", cwd: "C:/other" }, queued) === null);
t("問題の組が無い依頼（tsc）は名だけで見る・違う名は通す", findDuplicateJob({ label: "c-tsc", switch: "", env: {}, only: "", cwd: CWD }, queued) === null);
t("cmd の依頼も同じ名なら断る", findDuplicateJob({ label: "l2-aim-nudge-exam-1210", switch: "AIX_BRAIN_AIM_NUDGE", env: {}, only: "", cwd: "C:/x/l2" }, queued)?.kind === "label");
t("順番待ちが空なら通す", findDuplicateJob({ label: "c-prefmap-brain-1209-on3d", only: "q1", switch: "X", env: {}, cwd: CWD }, []) === null);

console.log("■ 断る文と数え");
{
  const line = duplicateJobLine({ kind: "label", label: "c-prefmap-brain-1209-on3d", files: ["a.json"] });
  t("断る文に --dup-ok と withdrawn", /--dup-ok/.test(line) && /withdrawn/.test(line));
  t("断りの種類は「二重」", refusalKindOf(line) === "二重");
  t("同じスイッチの組の文も「二重」（重なりと分ける）", refusalKindOf(duplicateJobLine({ kind: "same_set", label: "x", files: [] })) === "二重");
}

console.log("■ 順番待ちのファイル名");
t("待ち", isQueuedJobFile("2026-12-09T03-00-46-557Z-c-prefmap-brain-1209-on3d-p1.json"));
t("流れている", isQueuedJobFile("2026-12-09T03-00-46-557Z-c-prefmap-brain-1209-on3d-p1.json.claimed"));
t("係の設定は違う", !isQueuedJobFile("config.json") && !isQueuedJobFile("prod-env.json") && !isQueuedJobFile("runner-watch.json"));

console.log("■ 同じ時の --add の印");
{
  const root = mkdtempSync(join(tmpdir(), "dup-guard-"));
  const r1 = acquireAddLock(root, "c-prefmap-brain-1209-on3d");
  t("1つ目は取れる", typeof r1 === "function");
  t("同じ元の2つ目は取れない（12/09 の同時の2つ）", acquireAddLock(root, "c-prefmap-brain-1209-on3d") === null);
  t("別の元は取れる", typeof acquireAddLock(root, "c-search-pref-line-1209d") === "function");
  t("日本語の名どうしが同じ印にならない", typeof acquireAddLock(root, "試験の組あ") === "function" && typeof acquireAddLock(root, "試験の組い") === "function");
  r1!();
  t("消した後は取れる", typeof acquireAddLock(root, "c-prefmap-brain-1209-on3d") === "function");
  // 落ちた --add の古い印（20分より古い）は取り直す
  const f = join(root, "adding", readdirSync(join(root, "adding")).find((n) => n.startsWith("c-prefmap-brain-1209-on3d"))!);
  const old = (Date.now() - ADD_LOCK_MAX_AGE_MS - 60_000) / 1000;
  utimesSync(f, old, old);
  const r2 = acquireAddLock(root, "c-prefmap-brain-1209-on3d");
  t("古い印は取り直す", typeof r2 === "function" && JSON.parse(readFileSync(f, "utf8")).pid === process.pid);
  r2!(); r2!();
  t("2回消しても落ちない", !existsSync(f));
  rmSync(root, { recursive: true, force: true });
}

console.log("■ 配線");
{
  const src = readFileSync(join(__dirname, "../../exam-conductor.ts"), "utf8");
  t("--add の初めで印を取る", /acquireAddLock\(ROOT, dupBaseLabelOf\(label\)\)/.test(src));
  t("書く直前に突き合わせる（分ける時も1本の時も）", /dupGuardBeforeWrite\(job\);\s*\n\s*if \(parts\.length > 1\)/.test(src));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
