// npx tsx scripts/lib/__tests__/disk-space.test.ts
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { diskLine, dirSizeOf, freeBytesOf, DISK_WARN_GB } from "../disk-space";
const GB = 1024 ** 3;
assert.equal(diskLine(15.3 * GB, [{ label: "exam-cache", bytes: 2.5 * GB, complete: true }, { label: "Temp\\claude", bytes: 0.4 * GB, complete: false }]),
  "- C ドライブの空き 15.3GB｜大きい置き場: exam-cache 2.5GB・Temp\\claude 0.4GB 以上（数え途中）（11/29 に 3MB まで減って台本が落ちた）");
assert.match(diskLine(3 * 1024 ** 2, []), /^- ⚠ 5GB を切った・C ドライブの空き 0.0GB/);
assert.match(diskLine((DISK_WARN_GB - 0.1) * GB, []), /⚠/);
assert.doesNotMatch(diskLine(DISK_WARN_GB * GB, []), /⚠/);
assert.match(diskLine(null, [{ label: "x", error: "e" }]), /空き 読めない｜大きい置き場: x 読めない/);
// 置き場の大きさ（実物の小さいフォルダ）と時間の打ち切り
const d = mkdtempSync(join(tmpdir(), "ds-")); mkdirSync(join(d, "a")); writeFileSync(join(d, "a", "f1"), "x".repeat(1000)); writeFileSync(join(d, "f2"), "y".repeat(234));
assert.deepEqual(dirSizeOf(d), { bytes: 1234, complete: true });
let t = 0; assert.equal(dirSizeOf(d, 5, () => (t += 10)).complete, false, "時間を過ぎたら途中で止める");
rmSync(d, { recursive: true, force: true });
assert.ok((freeBytesOf("C:/") ?? 0) > 0, "C ドライブの空きを読める");
console.log("disk-space ok 9");
