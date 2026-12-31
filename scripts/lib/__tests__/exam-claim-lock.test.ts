// 依頼の取り合いの鍵（scripts/lib/exam-claim-lock.ts）の単体テスト（LLM も DB も使わない）
// 実行: npx tsx scripts/lib/__tests__/exam-claim-lock.test.ts（全 PASS で exit 0）
import { mkdtempSync, rmSync, writeFileSync, existsSync, utimesSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { claimLockOn, claimLockName, acquireClaimLock, releaseClaimLock, sweepClaimLocks, moveToDoneSafe, CLAIM_LOCK_DIR } from "../exam-claim-lock";
import { renameClaimed } from "../exam-claim-lock"; // 2026-12-27 統括役（#1888）: 取った時の時刻
import { statSync, readFileSync } from "node:fs";
import { staleClaimsOf } from "../exam-add-gates";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, detail = "") => { if (cond) pass++; else { fail++; console.error(`✗ ${name}${detail ? `\n   ${detail}` : ""}`); } };

ok("スイッチは既定 on・off で止める", claimLockOn({}) && !claimLockOn({ EXAM_CLAIM_LOCK: "off" }));
ok("名前に id と tries", claimLockName({ id: "abc-1", tries: 2 }) === "abc-1.t2.lock");
ok("名前の変な字は _", claimLockName({ label: "d/x y" }) === "d_x_y.t0.lock");

const root = mkdtempSync(join(tmpdir(), "claim-lock-"));
try {
  const j = { id: "d-turn-age-size-1209", tries: 0 };
  // 実際の事: レーン1とレーン2が同じ依頼を同時に取った → 鍵は片方だけ
  ok("1つ目のレーンは取れる", acquireClaimLock(root, j, "lane2"));
  ok("2つ目のレーンは取れない（飛ばす）", !acquireClaimLock(root, j, "lane1"));
  ok("順番待ちに戻した依頼（tries+1）は取り直せる", acquireClaimLock(root, { ...j, tries: 1 }, "lane1"));
  // 古い鍵（係が落ちた残り）は取り直せる
  const f = join(root, CLAIM_LOCK_DIR, claimLockName({ id: "old", tries: 0 }));
  writeFileSync(f, "{}"); const t = (Date.now() - 7 * 3600_000) / 1000; utimesSync(f, t, t);
  ok("6時間より古い鍵は取り直せる", acquireClaimLock(root, { id: "old", tries: 0 }, "lane1"));
  ok("取り直した後はまた排他", !acquireClaimLock(root, { id: "old", tries: 0 }, "lane2"));
  // 外す
  releaseClaimLock(root, j);
  ok("外した鍵は取り直せる", acquireClaimLock(root, j, "lane1"));
  // 片付け
  const g = join(root, CLAIM_LOCK_DIR, "gone.t0.lock"); writeFileSync(g, "{}"); const t8 = (Date.now() - 8 * 86_400_000) / 1000; utimesSync(g, t8, t8);
  ok("7日より古い鍵だけ片付ける", sweepClaimLocks(root) === 1 && !existsSync(g) && existsSync(join(root, CLAIM_LOCK_DIR, claimLockName(j))));
  // ② 済みへ移す
  mkdirSync(join(root, "done"), { recursive: true });
  const a = join(root, "x.json.claimed"); writeFileSync(a, "{}");
  ok("済みへ移せる", moveToDoneSafe(a, join(root, "done", "x.json")) && existsSync(join(root, "done", "x.json")));
  ok("元が無い（別のレーンが先に移した）時は落ちずに false", moveToDoneSafe(a, join(root, "done", "x.json")) === false);
  // 鍵のフォルダが作れない時は守りで係を止めない（true）
  const fileRoot = join(root, "afile"); writeFileSync(fileRoot, "x");
  ok("鍵のフォルダが作れない時は今まで通り取る", acquireClaimLock(fileRoot, j, "lane1"));
} finally { rmSync(root, { recursive: true, force: true }); }

// 2026-12-27 統括役（#1888）: 21時に積んで朝 08:08 に取った night-oa-2026-12-26 が「取った印から 672分」と読まれ、本線の係の起動し直しの直後に結果なしで済みに移された。
//   付け替えは時刻を変えない＝ .claimed の時刻を取った時にする（固まりの見張りが取った時から数える）
{
  const root = mkdtempSync(join(tmpdir(), "claim-mtime-"));
  try {
    const f = join(root, "2026-12-26T12-00-44-000Z-night-oa-2026-12-26.json");
    writeFileSync(f, "{}");
    const queuedAt = Date.parse("2026-12-26T12:00:44Z"), claimedAt = Date.parse("2026-12-26T23:08:07Z");
    utimesSync(f, new Date(queuedAt), new Date(queuedAt));
    const to = renameClaimed(f, claimedAt);
    ok("付け替えた名前は .claimed・元は無い", to === f + ".claimed" && existsSync(to) && !existsSync(f));
    const m = statSync(to).mtimeMs;
    ok("時刻は取った時（積んだ時のままでない）", Math.abs(m - claimedAt) < 2_000, `mtime ${new Date(m).toISOString()}`);
    const sweepAt = Date.parse("2026-12-26T23:12:49Z"); // 起動し直した係の最初の見回り（4.7分後）
    const asSeen = (ms: number) => staleClaimsOf([{ file: to, label: "night-oa-2026-12-26", runner: "cmd", claimedAtMs: ms, maxMin: 40 }], sweepAt, new Set<string>(), {});
    ok("取った時から数えると固まりでない（4.7分）", asSeen(m).length === 0);
    ok("積んだ時から数えると固まりに見えた（672分・直す前の形）", asSeen(queuedAt).length === 1);
    ok("元が無ければ投げる（呼ぶ側の catch で鍵を戻す）", (() => { try { renameClaimed(join(root, "nothing.json")); return false; } catch { return true; } })());
  } finally { rmSync(root, { recursive: true, force: true }); }
  const src = readFileSync(join(__dirname, "..", "..", "exam-conductor.ts"), "utf8");
  ok("係の claimJob は renameClaimed で取る（renameSync で .claimed にしない）", src.includes("j.file = cl.renameClaimed(j.file)") && !src.includes('renameSync(j.file, j.file + ".claimed")'));
}

console.log(`exam-claim-lock: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
