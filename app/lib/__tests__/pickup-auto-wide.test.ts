// npx tsx app/lib/__tests__/pickup-auto-wide.test.ts
// 2026-12-04 作業員A（竹内さんの決め 12/04 朝・PICKUP_AUTO_ANALYZE_ALL 既定 off）: 自動の画像の分析を、希望が無い回も台所が資料の字で決まっていない行に回す
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pickWideTargets, rowNeedsKitchenRead, autoWideDailyMax, AUTO_WIDE_DAILY_MAX_DEFAULT, AUTO_ACTION_WIDE, AUTO_ACTION, pickAutoTargets, type AutoRow } from "../pickup-auto-targets";
import { stageOn } from "../rollout";

let ok = 0, ng = 0;
const t = (name: string, f: () => unknown) => { try { if (f() === false) throw new Error("false"); ok++; } catch (e) { ng++; console.log("NG", name, e instanceof Error ? e.message : e); } };
const row = (id: number, o: Partial<AutoRow> = {}): AutoRow => ({ id, rank: id, site: "realpro", pdf_url: null, pdf_blob_url: "blob://x", pdf_text: "", pdf_has_text: false, summary_text: "", trim_image_url: null, page_image_url: null, image_analysis: null, verdict: "keep", equipment: null, ...o } as unknown as AutoRow);
const eq = (keys: string[]) => ({ facts: Object.fromEntries(keys.map((k) => [k, { s: "ok", ev: null }])) }) as never;

t("既定 off（段の名簿の既定）・名札は今の auto と分ける", () => !stageOn("PICKUP_AUTO_ANALYZE_ALL", "c", {}) && String(AUTO_ACTION_WIDE) !== String(AUTO_ACTION) && AUTO_ACTION_WIDE === "pickup_image_analysis_auto_wide");
t("1日の上限: 既定 60・env で替える・空や不正は既定", () => autoWideDailyMax({}) === AUTO_WIDE_DAILY_MAX_DEFAULT && AUTO_WIDE_DAILY_MAX_DEFAULT === 60 && autoWideDailyMax({ PICKUP_AUTO_ANALYZE_ALL_DAILY_MAX: "10" }) === 10 && autoWideDailyMax({ PICKUP_AUTO_ANALYZE_ALL_DAILY_MAX: "x" }) === 60 && autoWideDailyMax({ PICKUP_AUTO_ANALYZE_ALL_DAILY_MAX: "0" }) === 0);
t("台所が資料の字で決まっていない行だけ読む（カウンターキッチンの有無とコンロの両方が有れば読まない）", () =>
  rowNeedsKitchenRead(null) && rowNeedsKitchenRead(eq(["counter_kitchen"])) && rowNeedsKitchenRead(eq(["gas_stove"])) && !rowNeedsKitchenRead(eq(["counter_kitchen", "ih"])) && !rowNeedsKitchenRead(eq(["counter_kitchen", "burner2"])));
t("外す候補・保存済み・画像の元なし・台所が決まった行は読まない", () => {
  const r = pickWideTargets([row(1, { verdict: "drop" }), row(2, { image_analysis: {} as never }), row(3, { pdf_blob_url: null }), row(4, { equipment: eq(["counter_kitchen", "gas_stove"]) }), row(5)], 60);
  return r.targets.map((x) => x.id).join() === "5" && r.skipped.map((s) => s.why).join("|") === "外す候補|保存済み|資料なし|資料の字で台所が決まった";
});
t("1日の残りで切る・束の上限 20 は今と同じ", () => {
  const rows = Array.from({ length: 30 }, (_, i) => row(i + 1));
  const a = pickWideTargets(rows, 3), b = pickWideTargets(rows, 100), c = pickWideTargets(rows, 0);
  return a.targets.length === 3 && a.skipped.filter((s) => s.why === "1日の上限").length === 27 && b.targets.length === 20 && b.skipped.every((s) => s.why === "上限") && c.targets.length === 0;
});
t("今の推奨の回の選び方は変えない（pickAutoTargets はそのまま）", () => pickAutoTargets([row(1)], []).targets.length === 0 && pickAutoTargets([row(1)], ["wic"]).targets.length === 1);
const src = readFileSync(join(__dirname, "..", "pickup-auto-analyze.ts"), "utf8");
t("配線: 推奨でない回はスイッチの段の中だけ広げる・数えられない時は読まない・名札と印を分ける", () =>
  src.includes(`const wide = need.level !== "recommended" && await autoAnalyzeAllOn(input.conversationId);`) &&
  src.includes(`if (need.level !== "recommended" && !wide) return out;`) &&
  src.includes(`.catch(() => 0)`) &&
  src.includes(`wide ? AUTO_ACTION_WIDE : AUTO_ACTION`) &&
  src.includes(`...(wide ? { wide: true } : {})`));
console.log(`pickup-auto-wide: ${ok} OK / ${ng} NG`);
if (ng) process.exit(1);
