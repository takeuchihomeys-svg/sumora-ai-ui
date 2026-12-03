// 実行: npx tsx scripts/lib/__tests__/device-only.test.ts（決定論・LLM/DB なし）
// 2026-12-02 作業員A（統括役の決め）: 夜の読みの4本の --device-only（書き手が端末で竹内さんと決まった番だけ）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEVICE_WRITER_SOURCES } from "../guide-measure";
let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) { pass++; console.log("  OK ", name); } else { fail++; console.log("  NG ", name); } };
const src = (p: string) => readFileSync(join(__dirname, "..", "..", p), "utf8").replace(/\r\n/g, "\n");
t("端末の出所は device・group_speaker（L の REPLAY_WRITER_SOURCES と同じ）", JSON.stringify(DEVICE_WRITER_SOURCES) === JSON.stringify(["device", "group_speaker"]));
const gm = readFileSync(join(__dirname, "..", "guide-measure.ts"), "utf8").replace(/\r\n/g, "\n");
t("guide-measure: deviceOnly の時は出所が端末でない番を飛ばす・行に writerSrc", /deviceOnly && !DEVICE_WRITER_SOURCES\.includes\(String\(m\.staff_writer_source/.test(gm) && /writerSrc: m\.staff_writer_source/.test(gm));
const rp = src("audit-route-progress-takeuchi.ts");
t("route-progress: --device-only・出所の列を読む・行に writerSrc", /process\.argv\.includes\("--device-only"\)/.test(rp) && /staff_writer_source, is_aix_generated/.test(rp) && /writerSrc: \(t as/.test(rp));
t("branch-wide・closing-when: 行の writerSrc で絞る", /--device-only/.test(src("audit-branch-wide.ts")) && /--device-only/.test(src("audit-closing-when.ts")));
t("744: 書き手の出所で絞る", /--device-only/.test(src("audit-744-brought-split.ts")) && /staff_writer_source/.test(src("audit-744-brought-split.ts")));
console.log(`device-only: ${pass} pass / ${fail} fail`);
if (fail) process.exitCode = 1;
