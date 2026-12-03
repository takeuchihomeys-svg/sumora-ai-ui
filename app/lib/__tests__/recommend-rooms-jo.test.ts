// 2026-12-02 作業員A: 物件オススメの材料に、間取り図の読みで段の広さの条件に合うかの判定だけを渡す（recommend-rooms-jo）の純関数の試験
//   竹内さんの答え（12/02 午後）: 読んだ帖数は AIX の文に書かない・判定にだけ使う・読めない時は「帖数は確認」
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sizeJudgeOf, sizeJudgeLine, recommendRoomsJoNote, recommendRoomsJoOn, recommendTierFitLine, recommendTierFitOn } from "../recommend-rooms-jo";
import type { ConditionTiers } from "../condition-tiers";

let ok = 0, ng = 0;
async function t(name: string, f: () => unknown | Promise<unknown>) {
  try { const r = await f(); if (r === false) throw new Error("false"); ok++; } catch (e) { ng++; console.log("NG", name, e instanceof Error ? e.message : e); }
}
const tiers = (jo: number | null, sqm: number | null = null): ConditionTiers => ({
  v: 1, parts: [], unsure: [], unread: [], area: null, retry: { minResults: 5 }, source: "form",
  tiers: [
    { rank: 1, floor_plans: ["1DK"], room_jo_min: null, floor_area_min: null, rent_max: null, changed: [], line: "" },
    { rank: 2, floor_plans: ["1K"], room_jo_min: jo, floor_area_min: sqm, rent_max: null, changed: ["floor_plan", "floor_area"], line: "" },
  ],
} as unknown as ConditionTiers);
const k6 = { floor_plan: "1K", area_sqm: 22.4, rooms: [{ name: "洋室", jo: 6.2 }, { name: "K", jo: 2 }] };
const k4 = { floor_plan: "1K", rooms: [{ name: "洋室", jo: 4.5 }] };
const noNum = (s: string) => !/\d/.test(s.replace(/【[^】]*】/, ""));

(async () => {
  await t("第二の段（洋室5帖以上）に合う", () => JSON.stringify(sizeJudgeOf(tiers(5), k6)) === JSON.stringify([{ rank: 2, verdict: "fit" }]));
  await t("合わない", () => sizeJudgeOf(tiers(5), k4)[0].verdict === "unfit");
  await t("部屋が読めない時は帖数は確認", () => sizeJudgeOf(tiers(5), {})[0].verdict === "check" && sizeJudgeOf(tiers(5), null)[0].verdict === "check");
  await t("居室の数が間取りと合わない読みは確認（読み違いの恐れ）", () => sizeJudgeOf(tiers(5), { floor_plan: "2DK", rooms: [{ name: "DK", jo: 8 }, { name: "洋室", jo: 6 }] })[0].verdict === "check");
  await t("㎡の条件: 読めれば照らす・無ければ確認", () => sizeJudgeOf(tiers(null, 20), k6)[0].verdict === "fit" && sizeJudgeOf(tiers(null, 25), k6)[0].verdict === "unfit" && sizeJudgeOf(tiers(null, 20), k4)[0].verdict === "check");
  await t("広さの条件の無い段は照らさない", () => sizeJudgeOf(tiers(null), k6).length === 0);
  await t("段なしは空", () => sizeJudgeOf(null, k6).length === 0 && sizeJudgeLine([]) === "");
  await t("1行は判定の言葉だけで数字が無い（読んだ帖数・㎡・条件の字を出さない）", () => {
    const ls = [sizeJudgeLine(sizeJudgeOf(tiers(5), k6)), sizeJudgeLine(sizeJudgeOf(tiers(5), k4)), sizeJudgeLine(sizeJudgeOf(tiers(5), {})), sizeJudgeLine(sizeJudgeOf(tiers(5, 20), k6))];
    return ls.every((l) => l && noNum(l)) && ls[0].includes("第二の段の広さの条件に合う") && ls[1].includes("合わない") && ls[2].includes("帖数は確認");
  });
  await t("既定 off", () => !recommendRoomsJoOn({}) && recommendRoomsJoOn({ AIX_RECOMMEND_ROOMS_JO: "on" }));
  await t("off では DB に触らない", async () => { delete process.env.AIX_RECOMMEND_ROOMS_JO; return (await recommendRoomsJoNote({ from: () => { throw new Error("触った"); } } as never, { id: "x" }, "c")) === ""; });
  await t("on: お客様が無ければ空", async () => { process.env.AIX_RECOMMEND_ROOMS_JO = "on"; const r = await recommendRoomsJoNote({} as never, { id: "x", image_facts: k6 }, null, { loadTiers: async () => tiers(5) }); delete process.env.AIX_RECOMMEND_ROOMS_JO; return r === ""; });
  await t("on: 段が無ければ空（PROPERTY_CONDITION_TIERS off）", async () => { process.env.AIX_RECOMMEND_ROOMS_JO = "on"; const r = await recommendRoomsJoNote({} as never, { id: "x", image_facts: k6 }, "c", { loadTiers: async () => null }); delete process.env.AIX_RECOMMEND_ROOMS_JO; return r === ""; });
  await t("on: 行の image_facts があれば読まずに判定", async () => {
    process.env.AIX_RECOMMEND_ROOMS_JO = "on";
    const r = await recommendRoomsJoNote({ from: () => { throw new Error("触った"); } } as never, { id: "x", image_facts: k6 }, "c", { loadTiers: async () => tiers(5) });
    delete process.env.AIX_RECOMMEND_ROOMS_JO;
    return r.includes("合う") && noNum(r);
  });
  await t("on: 行に無ければ id で1行読む", async () => {
    process.env.AIX_RECOMMEND_ROOMS_JO = "on";
    let n = 0;
    const db = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => { n++; return { data: { image_facts: k4 } }; } }) }) }) } as never;
    const r = await recommendRoomsJoNote(db, { id: "x" }, "c", { loadTiers: async () => tiers(5) });
    delete process.env.AIX_RECOMMEND_ROOMS_JO;
    return n === 1 && r.includes("合わない");
  });
  await t("on: 読みの失敗は空", async () => { process.env.AIX_RECOMMEND_ROOMS_JO = "on"; const r = await recommendRoomsJoNote({} as never, { id: "x" }, "c", { loadTiers: async () => { throw new Error("db"); } }); delete process.env.AIX_RECOMMEND_ROOMS_JO; return r === ""; });
  const server = readFileSync(join(__dirname, "..", "recommend-appeal-points-server.ts"), "utf8");
  await t("配線: 訴求の材料とは別のスイッチ・お客様の id を渡す", () => server.includes("recommendRoomsJoNote(db, input.row") && server.includes("input.propertyCustomerId ?? null)") && server.includes("async function loadAppealBase("));

  // 2026-12-02 夜: この物件が第何の段に合うか（AIX_TIER_FIT_LINE）
  await t("段の1行: 第二の段に合う・帖数は確認（数字なし）", () => { const l = recommendTierFitLine(tiers(5), { plan: "1K" }); return l.includes("第二の段に合う") && l.includes("帖数は確認") && noNum(l); });
  await t("段の1行: 帖が読めて足りれば確認なし", () => { const l = recommendTierFitLine(tiers(5), { plan: "1K", rooms: [{ name: "洋室", jo: 6 }] }); return l.includes("第二の段に合う") && !l.includes("帖数は確認") && noNum(l); });
  await t("段の1行: 第一に合う", () => recommendTierFitLine(tiers(5), { plan: "1DK" }).includes("第一の段に合う"));
  await t("段の1行: 間取りが無い・段なしは空", () => recommendTierFitLine(tiers(5), { plan: null }) === "" && recommendTierFitLine(null, { plan: "1K" }) === "");
  await t("段の1行: 既定 off・on なら広さの判定が off でも届く", async () => {
    process.env.AIX_TIER_FIT_LINE = "on";
    const r = await recommendRoomsJoNote({} as never, { id: "x", image_facts: k4, floor_plan: "1K" }, "c", { loadTiers: async () => tiers(5) });
    delete process.env.AIX_TIER_FIT_LINE;
    return !recommendTierFitOn({}) && r.includes("この物件と条件の段") && !r.includes("広さの条件との照らし");
  });
  await t("配線: 行の間取りを渡す", () => server.includes("floor_plan: planOf"));

  console.log(`recommend-rooms-jo: ${ok} OK / ${ng} NG`);
  if (ng) process.exit(1);
})();
