// npx tsx app/lib/__tests__/tiers-ready-initial-cost.test.ts
// 2026-12-10 作業員L2（竹内さんの決め 12/10「エリアと間取りと初期費用で揃っている扱い・家賃が無いことは止める理由にしない」）
//   516631e4 の行（46067a35 の欄そのまま・名前なし）と、自由文の1通目の言い方で、2か所の「揃った」の数えを確かめる
import assert from "node:assert/strict";
import { buildConditionTiers, tiersSearchReady } from "../condition-tiers";
import { tiersReadyForPickup, tiersHaveInitialCost } from "../tiers-ready-initial-cost";
import { initialCostCondText, tiersReadyInitialCostNoRentOn } from "../initial-cost-no-rent";
import { pickupConditionsReady } from "../hearing-form";
import { tiersKeepPropertyAix } from "../brain-pickup-tiers";

let n = 0; const ok = (c: unknown, m: string) => { assert.ok(c, m); n++; };
const ON = { TIERS_READY_INITIAL_COST_NO_RENT: "on" };
const KAWA = "お世話になっております。 浪速区、天王寺区エリアで１LDK初期費用ゼロの物件ありますでしょうか？";
const row = { desired_area: "浪速区・天王寺区", floor_plan: "1LDK", preferences: "敷金礼金なし（初期費用ゼロ）", other_requests: "天王寺区エリアで1LDK初期費用ゼロの物件ありますでしょうか?" };
const t = buildConditionTiers({ columns: row, texts: [KAWA] } as never);

// ① 条件の段（BRAIN_TIERS_KEEP_PICKUP_AIX が使う）
ok(!tiersSearchReady(t).ready && tiersSearchReady(t).missing.join() === "rent", "今は家賃だけ足りない");
ok(tiersHaveInitialCost(t), "preferences の敷金礼金なしを初期費用の条件と数える");
ok(!tiersReadyForPickup(t, {}).ready, "off は今まで通り");
const r1 = tiersReadyForPickup(t, ON);
ok(r1.ready && r1.by === "initial_cost_no_rent", `on は探せる: ${JSON.stringify(r1)}`);
const noCost = buildConditionTiers({ columns: { desired_area: "浪速区", floor_plan: "1LDK" } } as never);
ok(!tiersReadyForPickup(noCost, ON).ready, "初期費用の条件が無ければ今まで通り家賃を要る");
const noPlan = buildConditionTiers({ columns: { desired_area: "浪速区", preferences: "敷金礼金なし" } } as never);
ok(!tiersReadyForPickup(noPlan, ON).ready, "間取りが無ければ探せない");
const full = buildConditionTiers({ columns: { desired_area: "浪速区", floor_plan: "1LDK", rent_max: 100000 } } as never);
ok(tiersReadyForPickup(full, ON).ready && !tiersReadyForPickup(full, ON).by, "家賃がある時は今まで通り（例外の印なし）");

// 了承だけの番で物件の AIX を守る（BRAIN_TIERS_KEEP_PICKUP_AIX と合わせて）
const msgs = [
  { sender: "customer", text: "かしこまりました。 宜しくお願い致します！", created_at: "2026-12-10T04:32:00Z" },
  { sender: "staff", text: "浪速区・天王寺区周辺全域から初期費用ゼロの1LDKでオススメできるお部屋ピックアップしてお送りさせて頂きます！！", created_at: "2026-12-10T02:56:00Z" },
];
const keepOn = { BRAIN_TIERS_KEEP_PICKUP_AIX: "on" };
ok(!tiersKeepPropertyAix({ given: false, messagesNewestFirst: msgs, pickupReady: false, tiers: t }, undefined, keepOn), "新しいスイッチ off: 守らない（今まで通り）");
const m: Record<string, number> = {};
ok(tiersKeepPropertyAix({ given: false, messagesNewestFirst: msgs, pickupReady: false, tiers: t }, m, { ...keepOn, ...ON }) && m.tiers_keep_pickup_aix === 1 && m.tiers_ready_no_rent === 1, `on: 守る・印 ${JSON.stringify(m)}`);

// ② pickupConditionsReady は既定でエリアだけで揃う（PICKUP_READY_AREA_ONLY）＝触らない・今の答えを見張る
ok(pickupConditionsReady(row as never, [KAWA], {}).ready, "行で揃う（エリアだけで揃う既定）");
ok(pickupConditionsReady(null, [KAWA], {}).ready, "行が無くてもお客様の言葉で揃う");

// 網
for (const s of ["初期費用を抑えたい", "初期費用ゼロ", "敷金礼金なし", "敷礼0", "初期費用10万以内", "ゼロゼロ物件", "フリーレント希望"]) ok(initialCostCondText(s), `網: ${s}`);
for (const s of ["初期費用はいくらですか？", "初期費用の見積もりください", "敷金はいくら"]) ok(!initialCostCondText(s), `網に当たらない: ${s}`);
ok(!tiersReadyInitialCostNoRentOn({}), "既定 off");
console.log(`tiers-ready-initial-cost: ${n} OK`);
