// 2026-12-02 夕 作業員A: q547・q549（条件の段で揃った了承だけの番はブレインの物件の AIX を守る）と q481（エリアの指定なしを数えない）の純関数の試験
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { tiersKeepPropertyAix, brainTiersKeepPickupAixOn } from "../brain-pickup-tiers";
import { buildConditionTiers, AREA_NONE_RE as TIERS_AREA_NONE_RE } from "../condition-tiers";
import { AREA_NONE_RE, areaNoneText, pickupAreaUnspecifiedOn } from "../area-none";
import { pickupConditionsReady } from "../hearing-form";

let ok = 0, ng = 0;
function t(name: string, f: () => unknown) {
  try { const r = f(); if (r === false) throw new Error("false"); ok++; } catch (e) { ng++; console.log("NG", name, e instanceof Error ? e.message : e); }
}
const ON = { BRAIN_TIERS_KEEP_PICKUP_AIX: "on" };
// 新しい順（brain-core の typedMessages と同じ）
const msgs = [
  { sender: "customer", text: "よろしくお願いします！", created_at: "2026-09-20T10:05:00Z" },
  { sender: "staff", text: "かしこまりました！！\n難波周辺全域から家賃7万円以内の1Kでオススメできるお部屋ピックアップしてお送りさせて頂きます！！", created_at: "2026-09-20T10:00:00Z" },
];
const ready = buildConditionTiers({ form: { area: "難波周辺", rent: "7万円以内", floor_plan: "1K" } });
const noRent = buildConditionTiers({ form: { area: "難波周辺", floor_plan: "1K" } });

t("今までの値（道の1行を渡した番）はそのまま true", () => tiersKeepPropertyAix({ given: true, messagesNewestFirst: [], pickupReady: false, tiers: null }, undefined, {}));
t("off では今までと同じ（false）", () => !tiersKeepPropertyAix({ given: false, messagesNewestFirst: msgs, pickupReady: true, tiers: ready }, undefined, {}) && !brainTiersKeepPickupAixOn({}));
t("on: 揃った段・探す約束への了承だけ → 守る・印", () => { const m: Record<string, number> = {}; return tiersKeepPropertyAix({ given: false, messagesNewestFirst: msgs, pickupReady: null, tiers: ready }, m, ON) && m.tiers_keep_pickup_aix === 1; });
t("on: 送れる候補の記録が無くても（pickupReady=false）条件が揃えば守る（竹内さんの決め 12/02 19時台）", () => tiersKeepPropertyAix({ given: false, messagesNewestFirst: msgs, pickupReady: false, tiers: ready }, undefined, ON));
t("on: 段が揃っていない（家賃なし）は守らない", () => !tiersKeepPropertyAix({ given: false, messagesNewestFirst: msgs, pickupReady: true, tiers: noRent }, undefined, ON));
t("on: 段が無い（PROPERTY_CONDITION_TIERS off）は守らない", () => !tiersKeepPropertyAix({ given: false, messagesNewestFirst: msgs, pickupReady: true, tiers: null }, undefined, ON));
t("on: お客様の番が質問つきは守らない", () => !tiersKeepPropertyAix({ given: false, messagesNewestFirst: [{ sender: "customer", text: "初期費用はどれくらいかかりますか？", created_at: "2026-09-20T10:05:00Z" }, msgs[1]], pickupReady: true, tiers: ready }, undefined, ON));

// q481
t("エリアの指定なしの正規表現は condition-tiers と同じ（写しのずれの見張り）", () => AREA_NONE_RE.source === TIERS_AREA_NONE_RE.source);
t("駅チカであれば問わない は指定なし", () => areaNoneText("駅チカであれば問わない") && areaNoneText("特になし。") && !areaNoneText("難波周辺"));
t("既定 off", () => !pickupAreaUnspecifiedOn({}));
const row = { desired_area: "駅チカであれば問わない", rent_max: 70000 } as never;
t("off: 今まで通りエリアありと数える", () => pickupConditionsReady(row, [], {}).ready === true);
t("on: 行のエリアが指定なしならエリア無し（聞き直す）", () => { const r = pickupConditionsReady(row, [], { PICKUP_AREA_UNSPECIFIED: "on" }); return !r.ready && r.missing.includes("area"); });
t("on: 通勤先があればエリアあり", () => pickupConditionsReady({ desired_area: "駅チカであれば問わない", commute_station: "梅田", rent_max: 70000 } as never, [], { PICKUP_AREA_UNSPECIFIED: "on" }).ready);
t("on: 具体的なエリアは今まで通り", () => pickupConditionsReady({ desired_area: "難波周辺", rent_max: 70000 } as never, [], { PICKUP_AREA_UNSPECIFIED: "on" }).ready);

const core = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8");
t("配線: brain-core は今までの値を渡す呼び出しだけ", () => core.includes("keepBrainPropertyAix: tiersKeepPropertyAix({ given: ackPickupPathGiven, messagesNewestFirst: typedMessages, pickupReady: pickupReadyMaterial, conversationId }, markSink)"));

console.log(`tiers-keep-pickup-aix: ${ok} OK / ${ng} NG`);
if (ng) process.exit(1);
