// 依頼の取り合いの鍵（scripts/lib/exam-claim-lock.ts）の単体テスト（LLM も DB も使わない）
// 実行: npx tsx scripts/lib/__tests__/exam-claim-lock.test.ts（全 PASS で exit 0）
import { mkdtempSync, rmSync, writeFileSync, existsSync, utimesSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { claimLockOn, claimLockName, acquireClaimLock, releaseClaimLock, sweepClaimLocks, moveToDoneSafe, CLAIM_LOCK_DIR } from "../exam-claim-lock";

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

console.log(`exam-claim-lock: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
