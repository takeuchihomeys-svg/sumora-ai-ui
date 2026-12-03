// 2026-12-03 作業員A: /api/aix/action の入口で番ごとの入れ物（enterSwitchStage）を作り、AIX の文の材料のスイッチが段階で読まれるか（D の見つけ）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { STAGED_SWITCHES } from "../switch-stage";

let ok = 0, ng = 0;
const t = (name: string, f: () => unknown) => { try { const r = f(); if (r === false) throw new Error("false"); ok++; } catch (e) { ng++; console.log("NG", name, e instanceof Error ? e.message : e); } };
const route = readFileSync(join(__dirname, "..", "..", "api", "aix", "action", "route.ts"), "utf8");
t("入口: 会話 id で入れ物を作る（generate-reply と同じ形）", () => route.includes("ss.enterSwitchStage(await ss.loadSwitchStageCtx(convId))"));
t("入口: 入れ物を作るのは材料を読む前（段の材料の読み pickupTiersReasonFor より前）", () => route.indexOf("ss.enterSwitchStage(await ss.loadSwitchStageCtx(convId))") < route.indexOf("pickupTiersReasonFor("));
const NAMES = ["PROPERTY_CONDITION_TIERS", "AIX_PICKUP_COND_WORDS", "AIX_PICKUP_AREA_ANCHOR", "AIX_TIER_FIT_LINE", "AIX_PICKUP_AREA_EXTRA_REASON", "AIX_PROPERTY_FACTS_LINE", "AIX_PROPERTY_FACTS_IMAGE", "AIX_RECOMMEND_ROOMS_JO", "PICKUP_SPEC_TIERS"];
const names = new Set(STAGED_SWITCHES.map((s) => s.name));
for (const n of NAMES) t(`名簿に有り既定 off: ${n}`, () => names.has(n) && STAGED_SWITCHES.find((s) => s.name === n)?.defaultStage.kind === "off");
const libs = ["pickup-tiers-reason.ts", "property-facts-line.ts", "recommend-rooms-jo.ts", "pickup-search-spec.ts", "condition-tiers-server.ts"].map((f) => readFileSync(join(__dirname, "..", f), "utf8")).join("\n");
for (const n of NAMES) t(`段階で読む（stagedOn）: ${n}`, () => libs.includes(`stagedOn("${n}"`));
console.log(`aix-action-switch-stage: ${ok} OK / ${ng} NG`);
if (ng) process.exit(1);
