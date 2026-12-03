// npx tsx app/lib/__tests__/counter-kitchen-analysis.test.ts
// 2026-12-04 作業員A（#476 の続き・朝の1枚「カウンターキッチンの有無が届いていない」）: 画像の分析の字（image_analysis.kitchen）の向きを
//   カウンターキッチンの有無に使う（COUNTER_KITCHEN_FROM_ANALYSIS・既定 off）。字は 30日の「届いていない」64行の実物の形
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { counterKitchenOfAnalysis, counterKitchenValueWith, counterKitchenFromAnalysisOn, applyCounterKitchenImage } from "../counter-kitchen-image-judge";
import { imageEquipmentOf } from "../property-facts-line";
import { buildBatchEquipment } from "../pickup-equipment";

let ok = 0, ng = 0;
const t = (name: string, f: () => unknown) => { try { if (f() === false) throw new Error("false"); ok++; } catch (e) { ng++; console.log("NG", name, e instanceof Error ? e.message : e); } };
const ON = { COUNTER_KITCHEN_FROM_ANALYSIS: "on" };
const A = (kitchen: unknown) => ({ kitchen });

t("既定 off", () => !counterKitchenFromAnalysisOn({}) && counterKitchenFromAnalysisOn(ON));
t("対面は分からない扱い（監査の誤り1件の形: 分析は「対面・システムキッチン」・図と写真は壁付け）", () => [A("対面"), A("対面・システムキッチン"), A("対面・ガス・2口")].every((a) => counterKitchenOfAnalysis(a) === null));
t("壁付け＝無い（実物「壁付け・ガス・2口・システムキッチン」「壁付け」「壁付け・IH・1口」）", () => [A("壁付け・ガス・2口・システムキッチン"), A("壁付け"), A("壁付け・IH・1口")].every((a) => counterKitchenOfAnalysis(a) === false));
t("カウンター・アイランド・ペニンシュラも分析の字だけでは有るにしない", () => [A("カウンターキッチン"), A("アイランドキッチン"), A("ペニンシュラ型")].every((a) => counterKitchenOfAnalysis(a) === null));
t("向きの字が無い・両方・「非対面」は分からない", () => [A("ガス・2口・システムキッチン"), A(""), A(null), A("対面と壁付け"), A("非対面")].every((a) => counterKitchenOfAnalysis(a) === null) && counterKitchenOfAnalysis(null) === null);
t("{type} の形も読む（壁付け）", () => counterKitchenOfAnalysis({ kitchen: { type: "壁付け" } }) === false && counterKitchenOfAnalysis({ kitchen: { type: "対面" } }) === null);
t("画像の読み（image_facts）が先・決まっていなければ分析（on の時だけ）", () =>
  counterKitchenValueWith({ counter_kitchen: false }, A("対面"), ON) === false &&
  counterKitchenValueWith({ counter_kitchen: null }, A("対面"), ON) === null &&
  counterKitchenValueWith({ counter_kitchen: true }, A("壁付け"), ON) === true &&
  counterKitchenValueWith(null, A("壁付け"), ON) === false &&
  counterKitchenValueWith(null, A("対面"), {}) === null);
t("AIX の資料の事実: 分析の字の対面だけでは書かない・画像の読みが有る時だけ書く", () =>
  !imageEquipmentOf([], null, A("対面"), ON).includes("カウンターキッチン") &&
  !imageEquipmentOf([], null, A("壁付け・ガス"), ON).includes("カウンターキッチン") &&
  !imageEquipmentOf([], null, A("対面"), {}).includes("カウンターキッチン") &&
  imageEquipmentOf([], { counter_kitchen: true }).includes("カウンターキッチン"));
t("送る前の照合: 分析の字の壁付けで記載なし→×・対面は記載なしのまま・off は今のまま", () => {
  const m = buildBatchEquipment([{ key: 1, pdfText: "設備 バス・トイレ別 エアコン" }], { preferences: "カウンターキッチン" }).rows[0].match;
  const yes = applyCounterKitchenImage(m, counterKitchenValueWith(null, A("対面"), ON));
  const no = applyCounterKitchenImage(m, counterKitchenValueWith(null, A("壁付け"), ON));
  const off = applyCounterKitchenImage(m, counterKitchenValueWith(null, A("壁付け"), {}));
  return yes === null && no?.rows.find((r) => r.want.key === "counter_kitchen")?.result === "ng" && off === null;
});
const route = readFileSync(join(__dirname, "..", "..", "api", "aix", "action", "route.ts"), "utf8");
const rej = readFileSync(join(__dirname, "..", "pickup-rejudge-equipment.ts"), "utf8");
const rap = readFileSync(join(__dirname, "..", "recommend-appeal-points-server.ts"), "utf8");
t("配線: AIX の押下で読む売上サポの行に image_facts・image_analysis を選ぶ", () => /reason_codes, equipment, image_facts, image_analysis"\)/.test(route));
t("配線: 資料の事実の行に分析の字を渡す", () => rap.includes("pf.imageEquipmentOf(r0.image_lines, r0.image_facts, r0.image_analysis)"));
t("配線: 送る前の付け直しも分析の字を見る", () => rej.includes("image_facts, image_analysis\")") && (rej.match(/counterKitchenValueWith\(r\.image_facts, r\.image_analysis\)/g) ?? []).length === 2);
console.log(`counter-kitchen-analysis: ${ok} OK / ${ng} NG`);
if (ng) process.exit(1);
