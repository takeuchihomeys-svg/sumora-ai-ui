// 前の基準の行の写し（scripts/lib/exam-base-snap.ts）の単体テスト（LLM も DB も使わない）
// 実行: npx tsx scripts/lib/__tests__/exam-base-snap.test.ts（全 PASS で exit 0）
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { baseSnapOn, baseSnapName, staleBaseSnaps, snapshotBaseRows } from "../exam-base-snap";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, detail = "") => { if (cond) pass++; else { fail++; console.error(`✗ ${name}${detail ? `\n   ${detail}` : ""}`); } };

ok("スイッチは既定 on・off で止める", baseSnapOn({}) && !baseSnapOn({ EXAM_BASE_SNAP: "off" }));
ok("名前: 依頼のラベルの写し", baseSnapName("c-x-p1", "main-090207e-04b2248a41") === "c-x-p1.base-snap.jsonl");
ok("名前: 依頼ごとの前の行（base-merged）は写さない", baseSnapName("c-x-p1", "c-x-p1.base-merged") === null && baseSnapName("c-x-p1", null) === null);
const now = Date.parse("2026-12-09T05:00:00Z");
ok("片付け: 14日より古い写しだけ", JSON.stringify(staleBaseSnaps([{ name: "a.base-snap.jsonl", mtimeMs: now - 15 * 86_400_000 }, { name: "b.base-snap.jsonl", mtimeMs: now - 86_400_000 }, { name: "main-x.jsonl", mtimeMs: 0 }], now)) === JSON.stringify(["a.base-snap.jsonl"]));
{
  const dir = mkdtempSync(join(tmpdir(), "base-snap-"));
  try {
    writeFileSync(join(dir, "main-090207e-cfg.jsonl"), "{\"id\":\"q071\"}\n");
    writeFileSync(join(dir, "old.base-snap.jsonl"), "x");
    const old = (now - 20 * 86_400_000) / 1000; utimesSync(join(dir, "old.base-snap.jsonl"), old, old);
    const r = snapshotBaseRows(dir, "c-movein-p1", "main-090207e-cfg", now);
    ok("写す: 同じ中身で依頼の名前", r.wrote === "c-movein-p1.base-snap.jsonl" && readFileSync(join(dir, r.wrote!), "utf8").includes("q071"));
    ok("片付ける: 古い写しを消し・前の行そのものは消さない", r.removed === 1 && !existsSync(join(dir, "old.base-snap.jsonl")) && existsSync(join(dir, "main-090207e-cfg.jsonl")));
    writeFileSync(join(dir, "main-090207e-cfg.jsonl"), "{\"id\":\"q204\"}\n");
    snapshotBaseRows(dir, "c-areaunread-p2", "main-090207e-cfg", now);
    ok("次の回が前の行を上書きしても前の写しは残る", readFileSync(join(dir, "c-movein-p1.base-snap.jsonl"), "utf8").includes("q071") && readFileSync(join(dir, "c-areaunread-p2.base-snap.jsonl"), "utf8").includes("q204"));
    ok("前の行が無ければ写さない（止めない）", snapshotBaseRows(dir, "c-y", "main-none", now).wrote === null);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
console.log(fail ? `FAIL ${fail}（PASS ${pass}）` : `ALL PASS ${pass}`);
process.exit(fail ? 1 : 0);
