/**
 * 2.8.330: 第2希望の検索し直し・parseAreaTokens（行きやすい／も）・大阪環状の前後1駅
 */
"use strict";

const fs = require("fs");
const path = require("path");
const assert = require("assert");
const vm = require("vm");

const ROOT = path.resolve(__dirname, "../..");
let passed = 0;
function ok(name, cond) {
  assert.ok(cond, name);
  passed++;
  console.log("  ✓ " + name);
}
function eq(name, a, b) {
  assert.deepStrictEqual(a, b, name + " got=" + JSON.stringify(a) + " want=" + JSON.stringify(b));
  passed++;
  console.log("  ✓ " + name);
}

console.log("\n■ condition-tiers-ext（第2希望のし直し）");
{
  const src = fs.readFileSync(path.join(ROOT, "chrome-extension/condition-tiers-ext.js"), "utf8");
  const g = {};
  vm.runInNewContext(src, { self: g, module: { exports: {} }, console });
  const CT = g.AxlxConditionTiers;
  ok("API がある", !!(CT && CT.apply && CT.shouldRetry));

  const none = CT.apply({ floor_plan: "1DK", rent_max: 60000 }, 1);
  eq("欄が無い → そのまま・pass null", [none.pass, none.hasRetry, none.customer.floor_plan], [null, false, "1DK"]);

  const one = CT.apply({
    floor_plan: "1DK希望",
    condition_tiers: { tiers: [{ rank: 1, floor_plans: ["1DK"], floor_area_min: null }], retry: { minResults: 5 } },
  }, 1);
  eq("段が1つ → 第2希望なし・pass null", [one.pass, one.hasRetry, one.label], [null, false, null]);
  eq("段1の間取りは載せる", one.customer.floor_plan, "1DK");

  const cust = {
    floor_plan: "1DK希望（1Kでも可）",
    floor_area_min: 20,
    rent_max: 63000,
    desired_area: "京橋駅・桜ノ宮駅",
    condition_tiers: {
      tiers: [
        { rank: 1, floor_plans: ["1DK"], room_jo_min: null, floor_area_min: null, rent_max: 63000 },
        { rank: 2, floor_plans: ["1K"], room_jo_min: 5, floor_area_min: 16, rent_max: 73000 },
      ],
      retry: { minResults: 5 },
    },
  };
  const t1 = CT.apply(cust, 1);
  eq("第1希望 pass=tier1", t1.pass, "tier1");
  eq("第1希望 間取り", t1.customer.floor_plan, "1DK");
  eq("第1希望 家賃は段の rent_max", t1.customer.rent_max, 63000);
  eq("第1希望 エリアは変えない（area欄なし）", t1.customer.desired_area, "京橋駅・桜ノ宮駅");
  eq("第1希望 ラベル", t1.label, "第1希望");
  eq("minResults 既定5", t1.minResults, 5);
  ok("hasRetry", t1.hasRetry);
  ok("第1希望 rentApplied", t1.rentApplied);
  ok("第1希望 areaApplied=false", !t1.areaApplied);

  const t2 = CT.apply(cust, 2);
  eq("第2希望 pass=tier2", t2.pass, "tier2");
  eq("第2希望 間取り", t2.customer.floor_plan, "1K");
  eq("第2希望 広さ floor_area_min", t2.customer.floor_area_min, 16);
  eq("第2希望 広さ area_min（読む側の名前）", t2.customer.area_min, 16);
  ok("第2希望 帖が other_requests に入る", String(t2.customer.other_requests || "").indexOf("5帖") >= 0);
  eq("第2希望 家賃は段の rent_max に替える", t2.customer.rent_max, 73000);
  ok("第2希望 rentApplied", t2.rentApplied);

  // rent_max: null の段は家賃を触らない
  const t2null = CT.apply({
    rent_max: 60000,
    condition_tiers: {
      tiers: [
        { rank: 1, floor_plans: ["1DK"], rent_max: 60000 },
        { rank: 2, floor_plans: ["1K"], rent_max: null },
      ],
      retry: { minResults: 5 },
    },
  }, 2);
  eq("rent_max null → 家賃は元のまま", t2null.customer.rent_max, 60000);
  ok("rent_max null → rentApplied=false", !t2null.rentApplied);

  // B: 段に area があればエリアを差し替え
  const t2area = CT.apply({
    desired_area: "京橋",
    rent_max: 70000,
    condition_tiers: {
      tiers: [
        { rank: 1, floor_plans: ["1DK"], area: { stations: ["京橋"], wards: [], from: "first" } },
        { rank: 2, floor_plans: ["1DK"], rent_max: 80000, area: { stations: ["桜ノ宮", "天満"], wards: [], from: "adjacent", why: "前後1駅" } },
      ],
      retry: { minResults: 5 },
    },
  }, 2);
  eq("第2希望 area → desired_area", t2area.customer.desired_area, "桜ノ宮・天満");
  eq("第2希望 area → area_mode station", t2area.customer.area_mode, "station");
  ok("areaApplied", t2area.areaApplied);
  eq("area+rent 同時", t2area.customer.rent_max, 80000);

  ok("4件 → し直す", CT.shouldRetry(5, 4, false));
  ok("5件 → しない", !CT.shouldRetry(5, 5, false));
  ok("件数不明 → しない", !CT.shouldRetry(5, 0, true));
  ok("0件 → し直す", CT.shouldRetry(5, 0, false));
}

console.log("\n■ parseAreaTokens／環状／配線（字面＋実物）");
{
  const resSrc = fs.readFileSync(path.join(ROOT, "chrome-extension/resolution-core.js"), "utf8");
  const popSrc = fs.readFileSync(path.join(ROOT, "chrome-extension/popup.js"), "utf8");
  ok("行きやすいを分ける前に消す", /行き\|出\|通い\)やすい/.test(resSrc) && /かや\]/.test(resSrc));
  ok("末尾の「も」を外す", /\.replace\(\/\[かやも\]\$\/, ""\)/.test(resSrc));
  ok("1文字の助詞を捨てる", /もやのかとへにで/.test(resSrc));
  ok("popup も行きやすいを消す", /行き\|出\|通い\)やすい/.test(popSrc));
  ok("popup も末尾も", /\.replace\(\/\[かやも\]\$\/, ""\)/.test(popSrc));
  ok("環状を輪にする", /line === "大阪環状線"/.test(resSrc));
  ok("popup も環状を輪にする", /line === "大阪環状線"/.test(popSrc));

  const bg = fs.readFileSync(path.join(ROOT, "chrome-extension/background.js"), "utf8");
  ok("condition-tiers-ext を import", /condition-tiers-ext\.js/.test(bg));
  ok("手動一括で tier_retry", /tier_retry/.test(bg));
  ok("pass: tier2", /pass:\s*"tier2"/.test(bg) || /pass: "tier2"/.test(bg));
  ok("心拍に lastSearchAt", /lastSearchAt:\s*_searchWatch/.test(bg));
  const man = JSON.parse(fs.readFileSync(path.join(ROOT, "chrome-extension/manifest.json"), "utf8"));
  ok("版 ≥2.8.330", /^2\.8\.(33\d|3[4-9]\d|[4-9]\d{2})$/.test(String(man.version || "")));
  ok("一括は ?id= 読み直しの後に段を見る", /_refreshCustomerBeforeSearch\(_bc, _bulkSite\)[\s\S]{0,6000}AxlxConditionTiers\.apply\(_bcRaw/.test(bg));
  ok("autofill が tierRank で差し替え", /Number\(opts\.tierRank\)[\s\S]{0,200}AxlxConditionTiers\.apply\(customer/.test(bg));
  ok("手動一括が tierRank: 1 を渡す", /tierRank:\s*1/.test(bg) && /tierRank:\s*2/.test(bg));
  const snap = fs.readFileSync(path.join(ROOT, "chrome-extension/snapshot-core.js"), "utf8");
  ok("heartbeatState が lastSearchAt を載せる", /hb\.lastSearchAt/.test(snap));
}

async function runLive() {
  console.log("\n■ resolution-core 実物");
  const fileUrl = path.join(ROOT, "chrome-extension/resolution-core.js").replace(/\\/g, "/").replace(/^([A-Za-z]):/, "file:///$1:");
  await import(fileUrl);
  const R = globalThis.SUMORA_RESOLUTION;
  ok("SUMORA_RESOLUTION がある", !!(R && R.parseAreaTokens && R.getAdjacentStations));
  const a = R.parseAreaTokens("京橋行きやすいエリア、東淀川なども");
  ok("京橋行きやすい → 京橋が残る", a.indexOf("京橋") >= 0);
  ok("すい に割れない", a.indexOf("すい") < 0 && a.indexOf("京橋行き") < 0);
  ok("東淀川が残る", a.indexOf("東淀川") >= 0);
  ok("助詞「も」だけの語が無い", a.every(function (t) { return t !== "も"; }));
  const b = R.parseAreaTokens("京橋行きやすいエリア・東淀川");
  ok("要約形でも京橋・東淀川", b.indexOf("京橋") >= 0 && b.indexOf("東淀川") >= 0 && b.indexOf("すい") < 0);
  const adj = R.getAdjacentStations("大阪", ["大阪環状線"]).slice().sort();
  eq("大阪の前後＝福島と天満", adj, ["天満", "福島"].sort());
  console.log("\nOK " + passed + " checks");
}

runLive().catch(function (e) {
  console.error(e);
  process.exit(1);
});
