// 2026-12-02 夜 作業員A: 物件オススメの材料に資料の事実を話題ごとに並べる（property-facts-line）の純関数の試験
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { propertyFactsLines, propertyFactsLineOn } from "../property-facts-line";
import type { CandidateFacts } from "../candidate-facts";

let ok = 0, ng = 0;
const t = (name: string, f: () => unknown) => { try { const r = f(); if (r === false) throw new Error("false"); ok++; } catch (e) { ng++; console.log("NG", name, e instanceof Error ? e.message : e); } };
const c = { rent: 67000, admin_fee_yen: 4100, deposit_months: 0, key_money_months: 0, floor_plan: "1LDK", area_sqm: 40.52, building_age: 3, walk_minutes: 6, station: "長田", floor: 3, equipment: ["独立洗面台", "浴室乾燥機", "追い焚き", "オートロック", "カウンターキッチン"] } as unknown as CandidateFacts;

t("お金・建物・設備の3行・資料の値のまま", () => { const l = propertyFactsLines(c); return l.includes("お金:") && l.includes("敷金礼金なし") && l.includes("建物:") && l.includes("1LDK") && l.includes("40.52㎡") && l.includes("長田駅徒歩6分"); });
t("1行に「・」を4つ以上並べない（入れない事）", () => propertyFactsLines(c).split("\n").every((l) => (l.match(/・/g)?.length ?? 0) < 4));
t("資料に値が無い話題は出さない", () => { const l = propertyFactsLines({ floor_plan: "1K" } as CandidateFacts); return l.includes("1K") && !l.includes("お金:") && !l.includes("敷金"); });
t("敷金ありは敷金礼金なしと書かない", () => !propertyFactsLines({ ...c, deposit_months: 1 } as CandidateFacts).includes("敷金礼金なし"));
t("何も無ければ空", () => propertyFactsLines({} as CandidateFacts) === "" && propertyFactsLines(null) === "");
t("既定 off", () => !propertyFactsLineOn({}) && propertyFactsLineOn({ AIX_PROPERTY_FACTS_LINE: "on" }));
const server = readFileSync(join(__dirname, "..", "recommend-appeal-points-server.ts"), "utf8");
t("配線: 訴求の材料とは別のスイッチで行の事実から作る", () => server.includes("pf.propertyFactsLineOn() && input.row") && server.includes("pf.propertyFactsLines("));

console.log(`property-facts-line: ${ok} OK / ${ng} NG`);
if (ng) process.exit(1);
