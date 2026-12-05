// npx tsx app/lib/__tests__/area-own-words.test.ts
// 2026-12-05 作業員A（P4_AREA_OWN_WORDS 既定 off）: 物件の話の地名で希望エリアを書き換えない（12/04 の実物の形・監査 30日の P4 の5番）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { areaInOwnWords, areaCores, p4AreaOwnWordsOn } from "../area-own-words";

let ok = 0, ng = 0;
const t = (name: string, f: () => unknown) => { try { if (f() === false) throw new Error("false"); ok++; } catch (e) { ng++; console.log("NG", name, e instanceof Error ? e.message : e); } };
const OLD = "京橋行きやすいエリア・東淀川・大阪・福島・野田・西九条・弁天町";
t("既定 off", () => !p4AreaOwnWordsOn({}) && p4AreaOwnWordsOn({ P4_AREA_OWN_WORDS: "on" }));
t("地名の芯: 駅周辺・(…)・大阪市を外す", () => areaCores("忍ケ丘駅周辺(片町線沿線付近)・大阪市旭区・都島区").join() === "忍ケ丘,旭区,都島区");
t("12/04 の実物: 「できるだけ近くで探せますかね？」で忍ケ丘に置き換え＝止める", () => !areaInOwnWords("忍ケ丘駅周辺(片町線沿線付近)", "できるだけ近くで探せますかね？", OLD).ok);
t("お客様が地名を言った＝止めない", () => areaInOwnWords("忍ケ丘駅周辺", "忍ケ丘の辺りでも探してほしいです", OLD).ok && areaInOwnWords("都島区", "都島も見たいです", OLD).ok);
t("路線・地域の言い方は止めない（環状線・御堂筋線沿い・ミナミ）", () => areaInOwnWords("大阪・福島・野田", "もし可能なら環状線や片町線とかであればたすかります", "東淀川").ok && areaInOwnWords("本町・心斎橋", "ミナミ近くの御堂筋線沿いで良い物件ありますか？", "").ok);
t("前の値と同じ地名だけ（足していない）は止めない", () => areaInOwnWords(OLD, "よろしくお願いします", OLD).ok);
const src = readFileSync(join(__dirname, "..", "line-webhook-text.ts"), "utf8");
t("配線: P4 の希望エリアのマージの前・on の時だけ外す・off はログだけ", () => src.includes("aow.areaInOwnWords(extracted.desired_area as string, customerText,") && src.includes("if (on) delete (extracted as Record<string, unknown>).desired_area;") && src.indexOf("P4:area-own-words") < src.indexOf("// desired_area: インテント分類してマージ"));
const arb = readFileSync(join(__dirname, "..", "condition-write-arbiter-server.ts"), "utf8");
t("配線: ブレインの橋・条件ブレインは書き込みの調停の入口で同じ判定（on の時だけ希望エリアを外す）", () => arb.includes("args.writer === \"brain_bridge\" || args.writer === \"condition_brain\"") && arb.includes("aow.brainAreaOwnWordsOnFor(args.convId ?? null)") && arb.indexOf("condition:area-own-words") < arb.indexOf("const mode = conditionWriteArbiterMode();"));
t("30日の実物（ブレインの橋）: 「ここって12階空いてるんですか？」で布施〜八戸ノ里＝止める", () => !areaInOwnWords("布施〜八戸ノ里", "ここって12階空いてるんですか？", "").ok);
console.log(`area-own-words: ${ok} OK / ${ng} NG`);
if (ng) process.exit(1);
