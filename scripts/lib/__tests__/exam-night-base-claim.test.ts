// 夜の基準の札（scripts/lib/exam-night-base-claim.ts）の単体テスト（LLM も DB も使わない・一時フォルダだけ）
// 実行: npx tsx scripts/lib/__tests__/exam-night-base-claim.test.ts（全 PASS で exit 0）
import { mkdtempSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { claimNightBase, nightBaseClaimMode, nightBaseFirstOn, nightBasePriority, nightBaseShouldEnqueue } from "../exam-night-base-claim";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, detail = "") => { if (cond) pass++; else { fail++; console.error(`✗ ${name}${detail ? `\n   ${detail}` : ""}`); } };

// 2026-12-27 夜 統括役（#1951）: 既定を記録だけ（warn）から on に（12/27 の晩も2本ずつ積まれた）
ok("札の既定は on（取れない係は積まない）", nightBaseClaimMode({}) === "on" && nightBaseClaimMode({ EXAM_NIGHT_BASE_CLAIM: "" }) === "on" && nightBaseClaimMode({ EXAM_NIGHT_BASE_CLAIM: "WARN" }) === "warn" && nightBaseClaimMode({ EXAM_NIGHT_BASE_CLAIM: "off" }) === "off" && nightBaseClaimMode({ EXAM_NIGHT_BASE_CLAIM: "ON" }) === "on");
ok("先に流すの既定は off", !nightBaseFirstOn({}) && nightBaseFirstOn({ EXAM_NIGHT_BASE_FIRST: "on" }));

const dir = join(mkdtempSync(join(tmpdir(), "nbclaim-")), "claim-locks");
ok("1つ目の係は札が取れる（フォルダが無くても作る）", claimNightBase(dir, "2026-12-12", "a") === true && existsSync(join(dir, "night-base-2026-12-12.lock")));
ok("2つ目の係は取れない（12/12 の同じ秒の2本）", claimNightBase(dir, "2026-12-12", "b") === false);
ok("札には先に取った係が残る", JSON.parse(readFileSync(join(dir, "night-base-2026-12-12.lock"), "utf8")).who === "a");
ok("次の日は取れる", claimNightBase(dir, "2026-12-13", "b") === true);

ok("warn は取れなくても積む（今まで通り）", nightBaseShouldEnqueue("warn", false) === true);
ok("on は取れない時だけ積まない", nightBaseShouldEnqueue("on", false) === false && nightBaseShouldEnqueue("on", true) === true);
ok("off は積む", nightBaseShouldEnqueue("off", false) === true);
{
  // 12/27 21:00:11 の形: 2つの係が同じ晩に札を取りに行く → 既定（env なし）では2つ目は積まない
  const d2 = join(mkdtempSync(join(tmpdir(), "nbclaim2-")), "claim-locks");
  const mode = nightBaseClaimMode({});
  const first = nightBaseShouldEnqueue(mode, claimNightBase(d2, "2026-12-27", "remote-2"));
  const second = nightBaseShouldEnqueue(mode, claimNightBase(d2, "2026-12-27", "remote-1"));
  ok("既定では同じ晩の2つ目の係は積まない（12/27 の2本ずつ）", first === true && second === false, `first=${first} second=${second}`);
  const warnSecond = nightBaseShouldEnqueue(nightBaseClaimMode({ EXAM_NIGHT_BASE_CLAIM: "warn" }), claimNightBase(d2, "2026-12-27", "remote-1"));
  ok("warn に戻すと今まで通り積む（戻し口）", warnSecond === true);
}

const job = { label: "night-base-2026-12-12", priority: 9, nightOnly: true };
ok("先に流す on → priority 0・他はそのまま", nightBasePriority(job, true).priority === 0 && nightBasePriority(job, true).nightOnly === true && job.priority === 9);
ok("先に流す off → そのまま", nightBasePriority(job, false) === job);

console.log(`exam-night-base-claim: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
