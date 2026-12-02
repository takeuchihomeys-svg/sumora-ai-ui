// 2026-12-02 作業員L 2代目（晩の段の出力を残す）
// 実行: npx tsx scripts/lib/__tests__/night-out.test.ts
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, existsSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { nightOutNameOf, clipNightOut, nightOutBodyOf, staleNightOutDirs, saveNightOut, pruneNightOut, nightOutDirOf } from "../night-out";

const used = new Set<string>();
assert.equal(nightOutNameOf(["scripts/audit-time-map.ts", "--write"], used), "audit-time-map");
assert.equal(nightOutNameOf(["scripts/audit-time-map.ts"], used), "audit-time-map-2", "同じ晩に2回は -2");
assert.equal(nightOutNameOf(["scripts\\x y.ts"], used), "x_y", "道の区切り・空白");
const long = Array.from({ length: 1000 }, (_, i) => `L${i}`).join("\n");
const c = clipNightOut(long).split("\n");
assert.equal(c.length, 601); assert.equal(c[0], "L0"); assert.equal(c[399], "L399"); assert.ok(c[400].includes("真ん中の 400行を切った")); assert.equal(c[600], "L999");
assert.equal(clipNightOut("a\nb"), "a\nb", "短い物はそのまま");
assert.ok(clipNightOut("x".repeat(3000)).includes("1000字を切った"));
const body = nightOutBodyOf({ name: "時間の地図", args: ["scripts/audit-time-map.ts", "--write"], status: 0, sec: 7, stdout: "- 時間の地図 …", stderr: "", at: "2026-12-02T13:00:00Z" });
assert.ok(body.startsWith("# 時間の地図\n# 引数: scripts/audit-time-map.ts --write\n# 終わりの番号: 0・7秒"));
assert.ok(!body.includes("# stderr"), "stderr が空なら書かない");
assert.ok(nightOutBodyOf({ name: "x", args: [], status: 1, sec: 0, stdout: "", stderr: "Error: boom", at: "" }).includes("# stderr\nError: boom"));
assert.deepEqual(staleNightOutDirs(["2026-11-24", "2026-11-25", "2026-11-26", "2026-12-01", "memo"], "2026-12-02"), ["2026-11-24", "2026-11-25"], "7日以上古い晩だけ・日付でない名前は消さない");
console.log("night-out 純関数 ok 13");

const root = mkdtempSync(join(tmpdir(), "night-out-"));
const f = saveNightOut(nightOutDirOf(root, "2026-12-02"), "audit-time-map", "abc");
assert.ok(f && existsSync(f)); assert.equal(readFileSync(f!, "utf8"), "abc");
mkdirSync(join(root, "night-out", "2026-11-20"), { recursive: true });
assert.deepEqual(pruneNightOut(root, "2026-12-02"), ["2026-11-20"]);
assert.deepEqual(readdirSync(join(root, "night-out")), ["2026-12-02"]);
assert.deepEqual(pruneNightOut(join(root, "nothing"), "2026-12-02"), [], "置き場が無くても落ちない");
console.log("night-out 書く・消す ok 4");
