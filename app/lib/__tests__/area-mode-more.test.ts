// npx tsx app/lib/__tests__/area-mode-more.test.ts
// 2026-12-11 作業員C（竹内さんの答え 12/11 16時台・AREA_MODE_DIST_MORE 既定 off）: Q2「、」の並び・Q3 バイク／手段の混在・Q4 徒歩圏内
import assert from "node:assert/strict";
import { readAreaPhrases, readMixedModes } from "../area-phrases";
import { precedingTargets, concreteAreaTokens } from "../commute-reach-core";
import { readTargets, serverTransit } from "../commute-reach";
import { readWrittenWants } from "../property-brain";
import { itemizeWants } from "../customer-wants";
import { walkZoneMinutesOf, MOTORBIKE_KM_PER_MIN, WALK_ZONE_MINUTES, areaModeDistMoreOn } from "../walk-zone";

let n = 0;
const t = (name: string, f: () => void) => { f(); n++; console.log("ok", name); };
const T = serverTransit();
const setOn = (on: boolean) => { if (on) process.env.AREA_MODE_DIST_MORE = "on"; else delete process.env.AREA_MODE_DIST_MORE; };
const brief = (s: string) => JSON.stringify(readAreaPhrases(s).map((h) => [h.kind, h.base, h.stations.length, h.wards.length]));
const Q2 = "東大阪、太子橋、清水、梅田まで電車30分";
const ALL = [Q2, "梅田、新大阪まで車で10分", "梅田駅から徒歩圏内", "本町駅徒歩圏内で探してます", "梅田までバイクで15分", "バイクで梅田まで15分", "自転車か電車で梅田まで20分",
  "梅田まで自転車か電車で20分", "梅田まで電車か徒歩で15分", "梅田まで20分（バスで）", "難波駅・梅田駅まで電車で30分以内", "天満橋から自転車で10分", "自転車置き場がある所で梅田まで20分"];

// ── off は今と同じ ──
setOn(false);
t("スイッチは既定 off", () => assert.equal(areaModeDistMoreOn({}), false));
const offBrief = ALL.map(brief);
t("off: バイク・混在・徒歩圏内は読まない（今と同じ）", () => { for (const s of ["梅田駅から徒歩圏内", "梅田までバイクで15分", "自転車か電車で梅田まで20分"]) assert.equal(brief(s), "[]"); });
t("off: readMixedModes は呼ばれない（readAreaPhrases に混在の当たりが無い）", () => assert.ok(!readAreaPhrases("梅田まで自転車か電車で20分").some((h) => /両方の範囲/.test(h.why))));
t("off: 「、」の前の駅は今まで通り目的（太子橋・清水）", () => assert.deepEqual(precedingTargets(Q2, Q2.indexOf("梅田"), T), ["太子橋今市", "清水"]));
t("off: 徒歩圏内は徒歩の欄にならない", () => assert.equal(walkZoneMinutesOf("駅徒歩圏内希望"), null));

setOn(true);
try {
  // ── Q2（KB 00a8908c）「、」の並び ──
  t("Q2 on: 「東大阪、太子橋、清水、梅田まで電車30分」の目的は梅田だけ", () => assert.deepEqual(readTargets({ desired_area: Q2 }, T).map((x) => `${x.target}:${x.minutes}`), ["梅田:30"]));
  t("Q2 on: 前の駅（太子橋・清水）は希望の駅（具体的な場所）に残る", () => { const tg = readTargets({ desired_area: Q2 }, T); const c = concreteAreaTokens(Q2, tg, T).join(","); assert.ok(/太子橋/.test(c) && /清水/.test(c), c); });
  t("Q2 on: 通勤の列（スタッフが「梅田、難波」と並べた）は今まで通り両方目的（本番 0ab610f5 の形）", () => assert.deepEqual(readTargets({ commute_station: "梅田、難波", commute_minutes: 20 }, T).map((x) => x.target).sort(), ["なんば", "梅田"].sort()));
  t("Q2 on: 「、」の前は precedingTargets に入れない", () => assert.deepEqual(precedingTargets(Q2, Q2.indexOf("梅田"), T), []));
  t("Q2 on: 「・」で並べた駅は今まで通り両方目的（12/03 の決め）", () => assert.deepEqual(precedingTargets("難波駅・梅田駅まで30分", 4, T), ["なんば"]));
  t("Q2 on: 「日本橋又は谷町九丁目通勤20分」も今まで通り", () => assert.deepEqual(readTargets({ desired_area: "日本橋又は谷町九丁目通勤20分圏内" }, T).map((x) => x.target).sort(), ["上本町", "日本橋"].sort()));
  t("Q2 on: 範囲の読み（readAreaPhrases）は off と同じ＝起点は梅田だけ", () => assert.equal(brief(Q2), offBrief[0]));

  // ── Q3（KB c60a1370）バイク ──
  const bk = readAreaPhrases("梅田までバイクで15分");
  t("Q3 on: バイク15分＝約5.3km（1分0.35km）の区・市", () => { assert.equal(bk.length, 1); assert.equal(bk[0].kind, "car"); assert.ok(bk[0].why.includes(`${+(15 * MOTORBIKE_KM_PER_MIN).toFixed(1)}km`)); assert.ok(bk[0].wards.length > 0); });
  t("Q3 on: バイクは同じ分の車より狭いか同じ（車より少し遅い）", () => { const car = readAreaPhrases("梅田まで車で15分")[0]; assert.ok(bk[0].wards.every((w) => car.wards.includes(w)) && bk[0].wards.length <= car.wards.length); });
  t("Q3 on: 「バイクで梅田まで15分」の語順も", () => assert.equal(readAreaPhrases("バイクで梅田まで15分")[0]?.why.includes("バイク"), true));
  t("Q3 on: 通勤の手段の読み（commute_mode）はバイクのまま（車にしない）", () => { const { commuteModeOf } = require("../commute-mode-brain") as typeof import("../commute-mode-brain"); assert.equal(commuteModeOf("梅田までバイクで15分"), "motorbike"); });
  t("Q3 on: バスは答えが無いので今のまま（当たりなし）", () => assert.equal(brief("梅田まで20分（バスで）"), offBrief[9]));
  t("Q3 on: バイク置き場の語は手段にしない", () => assert.ok(!readAreaPhrases("バイク置き場がある梅田まで20分").some((h) => /バイク/.test(h.why))));

  // ── Q3 混在（KB 490a34f7）両方の範囲を足す ──
  const mx = readAreaPhrases("自転車か電車で梅田まで20分");
  t("混在 on: 自転車と電車の当たりが両方", () => assert.deepEqual(mx.map((h) => h.kind).sort(), ["bike", "ride_minutes"]));
  t("混在 on: 語順「梅田まで自転車か電車で20分」も同じ", () => assert.equal(brief("梅田まで自転車か電車で20分"), brief("自転車か電車で梅田まで20分")));
  t("混在 on: 電車か徒歩も両方", () => assert.deepEqual(readAreaPhrases("梅田まで電車か徒歩で15分").map((h) => h.kind).sort(), ["near", "ride_minutes"]));
  t("混在 on: 範囲は両方の和（電車だけ・自転車だけより広い）", () => { const st = new Set(mx.flatMap((h) => h.stations)); const tr = readAreaPhrases("梅田まで電車で20分")[0].stations; assert.ok(st.size > tr.length && tr.every((s) => st.has(s))); });
  t("混在 on: 同じ手段の並び（電車か地下鉄）は混在にしない", () => assert.deepEqual(readMixedModes("梅田まで電車か地下鉄で20分"), []));
  t("混在 on: 起点が駅でない（会社まで自転車か電車で20分）は読まない", () => assert.deepEqual(readMixedModes("会社まで自転車か電車で20分"), []));
  t("混在 on: 単独の手段は今まで通り（天満橋から自転車で10分）", () => assert.equal(brief("天満橋から自転車で10分"), offBrief[11]));

  // ── Q4（KB 7fa55f8e）徒歩圏内＝徒歩20分 ──
  const wz = readAreaPhrases("梅田駅から徒歩圏内");
  t("Q4 on: 「梅田駅から徒歩圏内」＝徒歩20分（約1.6km）の駅", () => { assert.equal(wz.length, 1); assert.ok(wz[0].why.includes(`徒歩${WALK_ZONE_MINUTES}分`) && wz[0].stations.includes("梅田")); });
  t("Q4 on: 駅近（徒歩10分・0.8km）より広い", () => { const w10 = readAreaPhrases("梅田まで徒歩10分")[0]; assert.ok(!w10 || wz[0].stations.length >= w10.stations.length); });
  t("Q4 on: 「本町駅徒歩圏内で探してます」も", () => assert.equal(readAreaPhrases("本町駅徒歩圏内で探してます")[0]?.base[0], "本町"));
  t("Q4 on: 数のある「徒歩圏内10分」は徒歩圏内の20分にしない", () => assert.equal(walkZoneMinutesOf("駅から徒歩圏内10分"), null));
  t("Q4 on: 自由文の「駅徒歩圏内」は徒歩の欄 20分（駅近の10分とは別）", () => {
    assert.equal(readWrittenWants({ other_requests: "駅徒歩圏内希望" } as never, { rentMax: null, walkMax: null, buildingAgeMax: null }).walkText?.max, 20);
    assert.equal(readWrittenWants({ other_requests: "駅近希望" } as never, { rentMax: null, walkMax: null, buildingAgeMax: null }).walkText?.max, 10);
  });
  t("Q4 on: 条件の一覧の札は「駅徒歩20分以内」", () => assert.ok(itemizeWants({ other_requests: "駅徒歩圏内希望" } as never).some((w) => w.key === "other:walk_text" && w.label === "駅徒歩20分以内")));
  t("Q4 on: 駅近と徒歩圏内が両方ある時は駅近（数の読みが先）", () => assert.equal(readWrittenWants({ other_requests: "駅近・徒歩圏内" } as never, { rentMax: null, walkMax: null, buildingAgeMax: null }).walkText?.max, 10));
  t("Q4 on: 「ミナミ徒歩圏内で候補を」（場所の名が前）は駅徒歩の欄にしない（本番 30be33e7）", () => assert.equal(readWrittenWants({ other_requests: "希望地域難波・ミナミ徒歩圏内で候補をいくつか提案してほしい" } as never, { rentMax: null, walkMax: null, buildingAgeMax: null }).walkText, null));
  t("Q4 on: 節の頭の「徒歩圏内希望」は駅徒歩20分", () => assert.equal(walkZoneMinutesOf("徒歩圏内希望"), 20));
  t("Q4 on: 起点の無い「徒歩圏内」だけは範囲にしない", () => assert.equal(brief("徒歩圏内がいいです"), "[]"));
  t("on: 自転車置き場の文は今まで通り", () => assert.equal(brief("自転車置き場がある所で梅田まで20分"), offBrief[12]));
} finally { setOn(false); }

console.log(`\n${n} passed`);
