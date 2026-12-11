// BRAIN_COND_ORIGINAL_SIDE（brain-cond-original.ts・2026-12-11 作業員F）: 列の値の横に元の言い方。実物の形（583171e6 型・9faff2ec 型）を伏せて使う
// 実行: npx tsx app/lib/__tests__/brain-cond-original.test.ts
import { condOriginalSuffix } from "../brain-cond-original";
import { areaNoteFp } from "../area-note-fresh";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, d?: unknown) => { if (ok) pass++; else { fail++; console.log("  NG  " + n + (d !== undefined ? "  " + JSON.stringify(d) : "")); } };
const area = "京橋・野江・関目・蒲生四丁目";
const row = { desired_area: area, other_requests: "エリアの元の言い方: 野江駅まで自転車で20分\n駅近希望", floor_plan: "1LDK・2DK", desired_area_note: null, desired_area_note_fp: null };
t("off は空（今と同じ）", condOriginalSuffix(row, "area", false) === "");
t("on: エリアに元の言い方", condOriginalSuffix(row, "area", true) === "（元の言い方「野江駅まで自転車で20分」）", condOriginalSuffix(row, "area", true));
const fp = { desired_area: "1K以外", floor_plan: "1DK・1LDK", other_requests: "間取りの元の言い方: 1K以外（1DK・1LDK）" };
t("on: 間取りに元の言い方", condOriginalSuffix(fp, "floor_plan", true) === "（元の言い方「1K以外（1DK・1LDK）」）", condOriginalSuffix(fp, "floor_plan", true));
t("元の言い方が列と同じなら出さない", condOriginalSuffix({ desired_area: "難波", other_requests: "エリアの元の言い方: 難波" }, "area", true) === "");
t("元の言い方が無ければ出さない", condOriginalSuffix({ desired_area: "難波", other_requests: "駅近" }, "area", true) === "");
const fresh = { desired_area: "西区", desired_area_note: "西区（九条・阿波座あたり）", desired_area_note_fp: areaNoteFp("西区"), other_requests: null };
t("on: 新しい意味の欄も並べる", condOriginalSuffix(fresh, "area", true) === "（意味「西区（九条・阿波座あたり）」）", condOriginalSuffix(fresh, "area", true));
t("意味の欄が古い（desired_area が後で変わった）なら出さない", condOriginalSuffix({ ...fresh, desired_area: "北区" }, "area", true) === "");
t("長い元の言い方は 80字で切る", condOriginalSuffix({ desired_area: "難波", other_requests: "エリアの元の言い方: " + "あ".repeat(100) }, "area", true).includes("…"));
t("行が無ければ空", condOriginalSuffix(null, "area", true) === "");
t("既定（env なし）は off", condOriginalSuffix(row, "area") === "");
console.log(`brain-cond-original: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
