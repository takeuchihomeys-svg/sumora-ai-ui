// 2026-12-02 夕 作業員A: q547・q549（条件の段で揃った了承だけの番はブレインの物件の AIX を守る）と q481（エリアの指定なしを数えない）の純関数の試験
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { tiersKeepPropertyAix, brainTiersKeepPickupAixOn, searchNowKeepAix, allReplyKeepSearchNowOn } from "../brain-pickup-tiers";
import { alignAixToContract } from "../aix-follows-contract";
import { STAGED_SWITCHES } from "../switch-stage";
import { OWN_ROWS } from "../conductor-ownership";
import { PART_SPEC } from "../part-reach";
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

// 2026-12-30 作業員W1（台帳 #598 ③・ALL_REPLY_KEEP_SEARCH_NOW 既定 off）: 探す約束の後のお礼だけ・条件そろいと読んだ番（印 ack_pickup_search_now）の守り
const S = { ALL_REPLY_KEEP_SEARCH_NOW: "on" };
const base = { given: false, messagesNewestFirst: msgs, pickupReady: false as boolean | null };
t("既定 off（ALL_REPLY_KEEP_SEARCH_NOW）・=on で on", () => !allReplyKeepSearchNowOn({}) && allReplyKeepSearchNowOn(S));
t("off: 探す今の番でも今まで通り false・印なし", () => { const m: Record<string, number> = {}; return !tiersKeepPropertyAix({ ...base, tiers: null, searchNow: true }, m, {}) && Object.keys(m).length === 0; });
t("on: 探す今の番（段が無い）→ 守る・印は search_now_keep_aix だけ", () => { const m: Record<string, number> = {}; return tiersKeepPropertyAix({ ...base, tiers: null, searchNow: true }, m, S) && m.search_now_keep_aix === 1 && !("tiers_keep_pickup_aix" in m); });
t("on: searchNow が無い・false は守らない（印なし）", () => { const m: Record<string, number> = {}; return !tiersKeepPropertyAix({ ...base, tiers: null }, m, S) && !tiersKeepPropertyAix({ ...base, tiers: null, searchNow: false }, m, S) && Object.keys(m).length === 0; });
t("順番: 両方 on で条件の段の守りが当たる番は今までの印だけ（search_now の印は付けない＝on でも tiers_keep_pickup_aix の数は変わらない）", () => { const m: Record<string, number> = {}; return tiersKeepPropertyAix({ ...base, pickupReady: null, tiers: ready, searchNow: true }, m, { ...ON, ...S }) && m.tiers_keep_pickup_aix === 1 && !("search_now_keep_aix" in m); });
t("順番: 条件の段の守りが外れる番（家賃なし）は探す今の番の守り", () => { const m: Record<string, number> = {}; return tiersKeepPropertyAix({ ...base, pickupReady: true, tiers: noRent, searchNow: true }, m, { ...ON, ...S }) && m.search_now_keep_aix === 1 && !("tiers_keep_pickup_aix" in m); });
t("順番: 道の1行（given）が一番先・印は付けない", () => { const m: Record<string, number> = {}; return tiersKeepPropertyAix({ given: true, messagesNewestFirst: [], pickupReady: false, tiers: null, searchNow: true }, m, S) && Object.keys(m).length === 0; });
t("searchNowKeepAix: 真の true だけ・off は false", () => !searchNowKeepAix(undefined, undefined, S) && !searchNowKeepAix(false, undefined, S) && searchNowKeepAix(true, undefined, S) && !searchNowKeepAix(true, undefined, {}));
// 出口（alignAixToContract）とつないで: 依頼が全部 none の番（① all_reply が当たる形）
const noneAsks = [{ route: "none", about: "other", aix: null }];
t("出口: off は今まで通り ① all_reply で返信に戻す", () => { const keep = tiersKeepPropertyAix({ ...base, tiers: null, searchNow: true }, undefined, {}); const v = alignAixToContract({ finalAix: "property_send", rawAix: "property_send", asks: noneAsks, keepBrainPropertyAix: keep, env: {} }); return v?.to === "reply" && v.rule === "all_reply"; });
t("出口: on でブレイン自身の aix が物件の AIX なら書き換えない（null）", () => { const keep = tiersKeepPropertyAix({ ...base, tiers: null, searchNow: true }, undefined, S); return keep && alignAixToContract({ finalAix: "property_send", rawAix: "property_send", asks: noneAsks, keepBrainPropertyAix: keep, env: {} }) === null; });
t("出口: on でもブレインの aix が空（物件の AIX は合図・規則から来た）なら今まで通り all_reply", () => { const v = alignAixToContract({ finalAix: "property_send", rawAix: null, asks: noneAsks, keepBrainPropertyAix: tiersKeepPropertyAix({ ...base, tiers: null, searchNow: true }, undefined, S), env: {} }); return v?.to === "reply" && v.rule === "all_reply"; });
t("出口: on でもブレインの aix が物件でない（物件確認した）なら守らない", () => { const v = alignAixToContract({ finalAix: "property_send", rawAix: "property_check_result", asks: noneAsks, keepBrainPropertyAix: tiersKeepPropertyAix({ ...base, tiers: null, searchNow: true }, undefined, S), env: {} }); return v?.to === "reply" && v.rule === "all_reply"; });
t("出口: on の守りは物件の AIX でない最後の道（確認の AIX）を変えない（null のまま）", () => alignAixToContract({ finalAix: "property_check_result", rawAix: "property_send", asks: noneAsks, keepBrainPropertyAix: true, env: {} }) === null);

const core = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8");
t("配線: brain-core は今ある呼び出しの物に探す今の番の値を1つ足すだけ", () => core.includes("keepBrainPropertyAix: tiersKeepPropertyAix({ given: aixSetNow.pickupOr(ackPickupPathGiven), messagesNewestFirst: typedMessages, pickupReady: pickupReadyMaterial, conversationId, searchNow: ackPickupSearchNowRec /*"));
t("配線: 渡す値は印 ack_pickup_search_now を付ける物と同じ変数", () => core.includes("if (ackPickupSearchNowRec) materialMarks.ack_pickup_search_now = 1;"));
t("名簿: switch-stage に既定 off で1行", () => { const r = STAGED_SWITCHES.filter((s) => s.name === "ALL_REPLY_KEEP_SEARCH_NOW"); return r.length === 1 && r[0].defaultStage.kind === "off"; });
t("名簿: conductor-ownership の印・part-reach の出口の型（tiers_keep_pickup_aix と同じ）", () => OWN_ROWS.some((r) => r.key === "search_now_keep_aix" && r.mark === "search_now_keep_aix") && !!PART_SPEC.search_now_keep_aix?.mech && PART_SPEC.search_now_keep_aix.mech === PART_SPEC.tiers_keep_pickup_aix?.mech);
t("名簿: 試験の届いたかの見張り（exam-snapshot-need）でスイッチ→印", () => /ALL_REPLY_KEEP_SEARCH_NOW: "search_now_keep_aix"/.test(readFileSync(join(__dirname, "..", "..", "..", "scripts", "lib", "exam-snapshot-need.ts"), "utf8")));

console.log(`tiers-keep-pickup-aix: ${ok} OK / ${ng} NG`);
if (ng) process.exitCode = 1;
