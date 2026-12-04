// npx tsx app/lib/__tests__/customer-jo-words.test.ts
// 2026-12-05 竹内さんの答え（朝）: 2通目でも、お客様自身が書いた条件の字の言い直し（例「1Kでも8畳あれば可」）なら帖数を書いてよい。
//   書かないのは、こちらが読んだ・計算した・推測した帖数だけ。0fd7dd27d の外しがお客様の元の字まで外していないかの守り
import { condWordsNote, secondSizeNote, stripSizeNumbers, tiersReasonNote } from "../pickup-tiers-reason";
import { specTiersOf } from "../pickup-search-spec";
import type { ConditionTiers } from "../condition-tiers";

let ok = 0, ng = 0;
const t = (name: string, f: () => unknown) => { try { if (f() === false) throw new Error("false"); ok++; } catch (e) { ng++; console.log("NG", name, e instanceof Error ? e.message : e); } };
const T = { v: 1, source: "form", parts: [
  { item: "floor_plan", strength: "first", text: "1DK", why: "" },
  { item: "floor_plan", strength: "second", text: "1Kでも8畳あれば可", why: "" },
], tiers: [
  { rank: 1, floor_plans: ["1DK"], room_jo_min: null, floor_area_min: null, rent_max: null, changed: [] },
  { rank: 2, floor_plans: ["1K"], room_jo_min: 8, floor_area_min: null, rent_max: null, changed: ["floor_plan"] },
], area: null, renovated_first: false, relax: [], reference: [], retry: { minResults: 5 }, unsure: [], unread: [] } as unknown as ConditionTiers;
const U = { firstPlans: ["1DK"], usedPlans: ["1K"], roomJoMin: 8, floorAreaMin: null } as never;

t("お客様の元の字の行は「8畳」を残す（外さない）", () => condWordsNote(T).includes("1Kでも8畳あれば可"));
t("段の1行（こちらで作った字）からは数字を外す", () => stripSizeNumbers("第二の段: 1K（洋室8帖以上）") === "第二の段: 1K");
t("理由の材料: 数字は出さないが、お客様の字の言い直しは可と書く", () => { const n = tiersReasonNote(U, "第一: 1DK／第二: 1K（洋室8帖以上）"); return !/8帖/.test(n) && n.includes("お客様が書いた条件の字の言い直しは可") && secondSizeNote(U).includes("こちらが読んだ・計算した帖数"); });
t("探す条件の1枚の段の1行も同じ言い方", () => { const s = specTiersOf(T); return !!s && !/8帖|8畳/.test(s.line) && s.line.includes("お客様が書いた条件の字の言い直しは可"); });
console.log(`customer-jo-words: ${ok} OK / ${ng} NG`);
if (ng) process.exit(1);
