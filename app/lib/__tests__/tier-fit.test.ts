// npx tsx app/lib/__tests__/tier-fit.test.ts — 物件が第何の段に合うか（tierFitOf）・間取り図を読む条件・届いた印の要約（2026-12-02 午後 作業員D・竹内さんの決め 38）
import assert from "node:assert/strict";
import { buildConditionTiers, tierFitOf, shouldReadFloorPlan, conditionTiersSummary, TIER_FIT_JA, FLOOR_PLAN_READ_MAX_PER_SEARCH } from "../condition-tiers";

// 実例（ギガ賃貸のお客様・名前は伏せる）: 第一 1DK／第二 1K・洋室5帖以上
const ct = buildConditionTiers({ form: { floor_plan: "1dkあれば嬉しいが1k5など、8畳あれば助かる" } })!;
assert.equal(ct.tiers.length, 2);
// 1DK は第一
assert.deepEqual(tierFitOf(ct.tiers, { plan: "1DK" }).codes, ["TIER_1"]);
// 1K で洋室6帖は第二
assert.deepEqual(tierFitOf(ct.tiers, { plan: "1K", rooms: [{ name: "洋室", jo: 6 }] }).codes, ["TIER_2"]);
// 1K で洋室4.5帖はどの段にも合わない
assert.deepEqual(tierFitOf(ct.tiers, { plan: "1K", rooms: [{ name: "洋室", jo: 4.5 }] }).codes, ["TIER_NONE"]);
// 1K で帖が読めない＝第二の候補に「帖数は確認」（竹内さんの決め②）
{
  const f = tierFitOf(ct.tiers, { plan: "1K", sqm: 20 });
  assert.deepEqual(f.codes, ["TIER_2", "JO_UNKNOWN"]);
  assert.equal(TIER_FIT_JA.JO_UNKNOWN, "帖数は確認");
  // 理由の文に帖の数字を入れない（決め③: 画像で読んだ帖数は AIX の文に書かない）
  assert.ok(!/\d+(?:\.\d)?帖(?!以上)/.test(tierFitOf(ct.tiers, { plan: "1K", rooms: [{ name: "洋室", jo: 6 }] }).why));
}
// キッチン・LDK の帖は居室に数えない
assert.deepEqual(tierFitOf(ct.tiers, { plan: "1K", rooms: [{ name: "キッチン", jo: 6 }] }).codes, ["TIER_2", "JO_UNKNOWN"]);
// 2LDK はどの段にも合わない
assert.deepEqual(tierFitOf(ct.tiers, { plan: "2LDK" }).codes, ["TIER_NONE"]);
// 段が無い
assert.deepEqual(tierFitOf(null, { plan: "1K" }).codes, []);

// 間取り図を読む条件: 帖の下限がある段の間取り・候補・前に読んだ帖が無い・上限の枚数より少ない
assert.equal(shouldReadFloorPlan(ct.tiers, { plan: "1K" }, { isCandidate: true, readSoFar: 0 }), true);
assert.equal(shouldReadFloorPlan(ct.tiers, { plan: "1K" }, { isCandidate: false, readSoFar: 0 }), false);
assert.equal(shouldReadFloorPlan(ct.tiers, { plan: "1K", rooms: [{ name: "洋室", jo: 6 }] }, { isCandidate: true, readSoFar: 0 }), false);
assert.equal(shouldReadFloorPlan(ct.tiers, { plan: "1DK" }, { isCandidate: true, readSoFar: 0 }), false); // 第一の 1DK は帖の下限なし
assert.equal(shouldReadFloorPlan(ct.tiers, { plan: "1K" }, { isCandidate: true, readSoFar: FLOOR_PLAN_READ_MAX_PER_SEARCH }), false);

// 届いた印の要約（個人の言葉を入れない）
{
  const s = conditionTiersSummary(ct)!;
  assert.equal(s.tiers, 2);
  assert.deepEqual(s.second_changed, ["floor_plan", "floor_area"]);
  assert.ok(!JSON.stringify(s).includes("嬉しい"));
  assert.equal(conditionTiersSummary(null), null);
}
console.log("tier-fit ok");

// 場面A・B（2026-12-02 午後・竹内さんの決め 38）
import { analyzeSumoraForm } from "../condition-format";
import { referencesFromImageTexts } from "../condition-tiers";
{
  // 場面A: ヒアリングの答えのスクショの書き起こし（"[画像] 【種類不明】\n①…"）も文と同じに読める
  const shot = ["[画像] 【種類不明】", "①【ご入居の時期】⇒1月", "②【ご希望の家賃（◯万円〜◯万円）】⇒7万", "③【希望の広さ・間取り】⇒1LDK", "⑤【ご希望のエリア・駅名】⇒本町"].join("\n");
  const v = analyzeSumoraForm(shot);
  assert.ok(v.isFilledForm && v.values.floor_plan === "1LDK");
  // 場面B: 気に入った物件の画像は参考・第一は書き換えない・食い違いは要確認
  const base = buildConditionTiers({ form: { floor_plan: "1LDK", rent: "7万" } })!;
  const img = "[画像] 【物件の資料】\nグランメゾン本町 302号室\n賃料 85,000円 管理費 5,000円\n2LDK 45.2㎡\n大阪メトロ御堂筋線 本町駅 徒歩5分";
  const refs = referencesFromImageTexts([img], base.tiers);
  assert.equal(refs.length, 1);
  assert.equal(refs[0].plan, "2LDK");
  assert.ok(refs[0].conflicts.some((c) => c.startsWith("間取り")));
  const withRef = buildConditionTiers({ form: { floor_plan: "1LDK", rent: "7万" }, imageTexts: [img] })!;
  assert.deepEqual(withRef.tiers[0].floor_plans, ["1LDK"]); // 第一は書き換えない
  assert.ok(withRef.unsure.some((u) => u.item === "floor_plan"));
  assert.equal(withRef.reference.length, 1);
  // 身分証などの見出しの画像は参考にしない
  assert.equal(referencesFromImageTexts(["[画像] 本人確認書類"], base.tiers).length, 0);
}
console.log("tier-fit 場面A・B ok");

// holdout の読み漏れの直し・竹内さんの決め ⑭⑰⑱（2026-12-02 夕）
import { readAreaPhrases } from "../area-phrases";
{
  const ph = (s: string) => readAreaPhrases(s);
  const k = ph("浪速区近辺");
  assert.ok(k.some((h) => h.kind === "ward_near" && h.wards.includes("大阪市浪速区") && !h.stations.includes("心斎橋")), "⑭ 区の近辺は区の中だけ");
  const c = ph("希望はないが市内に電車で30分以内で行ける距離");
  assert.ok(c.some((h) => h.base.length === 2 && h.stations.length > 10), "⑱ 市内に電車で30分は梅田・なんばの両方から");
  assert.ok(ph("北新地からタクシー10分以内").some((h) => h.kind === "car" && h.wards.length > 0), "⑰ タクシーは車と同じ");
  assert.ok(ph("梅田(大阪)へ通勤しやすいところ").some((h) => h.kind === "soft" && h.stations.length > 5), "通勤しやすい＝行きやすい（15分）");
  assert.deepEqual(buildConditionTiers({ form: { floor_plan: "2L D K以上" } })!.tiers[0].floor_plans, ["2LDK"]);
  assert.ok(buildConditionTiers({ form: { move_in: "まだ決めていません" } })!.unsure.some((u) => u.item === "move_in"));
  assert.ok(buildConditionTiers({ form: { initial_cost: "まだ費用を貯めてる途中なので分かりません" } })!.unsure.some((u) => u.item === "initial_cost"));
  assert.ok(buildConditionTiers({ form: { floor_plan: "1K" } })!.unsure.some((u) => u.item === "rent"), "家賃の欄が空は要確認");
  const v = analyzeSumoraForm(["①ご入居時期", "8月", "③ご希望間取り", "1DK以上", "⑤ご希望エリア・最寄り駅", "四ツ橋駅、堀江付近", "⑧その他こだわり条件（ペット・保証人・駐車場等）", "ペット可能", "3階以上"].join("\n"));
  assert.ok(!v.isFilledForm && v.values.area === "四ツ橋駅、堀江付近", "見出しの次の行の値も読む（受信の見分けは変えない）");
}
console.log("tier-fit holdout ok");

// ⑬⑮⑯（竹内さんの決め 12/02 夕・L2 station-direct）
{
  const ph = (s: string) => readAreaPhrases(s);
  const t1 = ph("野田阪神駅・住之江駅へ乗り換え1回で行けるところ");
  assert.ok(t1.some((h) => h.kind === "transfer1" && h.base.includes("野田阪神") && h.base.includes("住ノ江") && h.stations.length > 20), "⑬ 乗り換え1回まで・2つの起点・住之江＝住ノ江");
  assert.ok(ph("谷町四丁目に乗り換え一回以内").some((h) => h.kind === "transfer1" && h.base.includes("谷町四丁目")));
  const lp = ph("環状線圏内、おおさか東線(野江～放出)");
  assert.ok(lp.some((h) => h.kind === "loop" && h.stations.includes("天王寺") && h.stations.includes("本町") && !h.stations.includes("江坂")), "⑮ 環状線の駅＋内側");
  const bt = ph("松屋町など北新地(梅田)と難波の間希望");
  assert.ok(bt.some((h) => h.kind === "between" && h.base.includes("北新地") && h.stations.length > 0), "⑯ 2つの起点の積");
}
console.log("tier-fit ⑬⑮⑯ ok");

// 探せる条件が揃っているか（q547・q549）・エリアの指定なしの見分け（q481）
import { tiersSearchReady, areaUnspecified } from "../condition-tiers";
{
  const full = buildConditionTiers({ form: { area: "藤井寺市", rent: "9万以内", floor_plan: "1LDK以上" } })!;
  assert.deepEqual(tiersSearchReady(full), { ready: true, missing: [] });
  const noArea = buildConditionTiers({ form: { area: "駅チカであれば問わない", rent: "9万以内", floor_plan: "1LDK" } })!;
  assert.deepEqual(tiersSearchReady(noArea).missing, ["area"]);
  assert.equal(areaUnspecified("駅チカであれば問わない"), true);
  assert.equal(areaUnspecified("特になし。"), true);
  assert.equal(areaUnspecified("藤井寺市"), false);
  assert.equal(tiersSearchReady(null).ready, false);
}
console.log("tier-fit 揃い ok");
