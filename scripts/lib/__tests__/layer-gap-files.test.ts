// 実行: npx tsx scripts/lib/__tests__/layer-gap-files.test.ts（決定論・LLM/DB なし）
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { toIntakeGaps, gapsOfFileText, readLayerGapFiles, LAYER_GAP_FILES } from "../layer-gap-files";
let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) { pass++; console.log("  OK ", name); } else { fail++; console.log("  NG ", name); } };
const g = { source: "reply_miss" as const, layer: "writer", foundation: null, scene: "question", station: null, cause: "writer", what: "組み立て: 締めの抜け", count: 6, convs: [], examIds: [], firstSeen: "x", lastSeen: "x" };
const [k] = toIntakeGaps([g]);
t("鍵: 土台|場面|cause|what", k.key === "-|question|writer|" + k.key!.split("|")[3] && k.key!.startsWith("-|question|writer|"));
t("what は30字まで", toIntakeGaps([{ ...g, what: "あ".repeat(40) }])[0].what.length === 30);
t("{gaps} と配列のどちらも読む・壊れた物は空", gapsOfFileText(JSON.stringify({ gaps: [g] })).length === 1 && gapsOfFileText(JSON.stringify([g, g])).length === 2 && gapsOfFileText("{") .length === 0 && gapsOfFileText(null).length === 0);
const dir = mkdtempSync(join(tmpdir(), "lgf-"));
t("ファイルが無い晩は空", readLayerGapFiles(dir).length === 0);
writeFileSync(join(dir, LAYER_GAP_FILES.replyAssembly), JSON.stringify({ gaps: [g] }));
writeFileSync(join(dir, LAYER_GAP_FILES.aixLink), JSON.stringify({ gaps: [{ ...g, layer: "aix_link", cause: "misread", what: "AIX の連携: x" }] }));
t("3つのファイルを足す", readLayerGapFiles(dir).length === 2);
// 2026-12-02 作業員A: gap-intake の1行と晩の仕事の2本
{ const { readFileSync } = require("node:fs") as typeof import("node:fs"); const gi = readFileSync(join(__dirname, "..", "..", "gap-intake.ts"), "utf8"); t("gap-intake が readLayerGapFiles(C) を parts に足す", gi.includes("...(readLayerGapFiles(C)")); }
{ const { nightZeroCostSteps } = require("../exam-night-jobs") as typeof import("../exam-night-jobs"); const st = nightZeroCostSteps("x.json"); t("晩の仕事: 返信の組み立て（答案）と AIX の連携の地図を --write で", st.some((x) => x.args[0].includes("audit-reply-assembly") && x.args.includes("--src=exam") && x.args.includes("--write")) && st.some((x) => x.args[0].includes("audit-aix-linkage") && x.args.includes("--write"))); }
console.log(`layer-gap-files: ${pass} pass / ${fail} fail`);
if (fail) process.exitCode = 1;
