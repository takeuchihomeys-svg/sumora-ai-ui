// 実行: npx tsx app/lib/__tests__/aix-usage-context.test.ts（台帳 #688・AIX の種類ごとの使い方の表）
import assert from "node:assert/strict";
import { oursKindOf, contextOf, contextKey, buildUsageProfiles, usageProfileLine, contextDistributionLine, OURS_KIND_VERSION, type Decision } from "../aix-usage-context";
import { AIX_USAGE_CONTEXT, AIX_USAGE_CONTEXT_KIND_VERSION } from "../aix-usage-context-learned";
import { aixUsageContextLineFor, aixUsageContextLineOn, aixUsageContextFor } from "../aix-usage-context-server";

// 前のこちらの通の種類
assert.equal(oursKindOf("管理会社に確認してご連絡致します"), "確認の約束");
assert.equal(oursKindOf("条件に合うお部屋をお探しして、揃い次第お送りします"), "探す約束");
assert.equal(oursKindOf("内覧は土曜の14時でいかがでしょうか"), "内覧の日程");
assert.equal(oursKindOf("初期費用のお見積りです"), "見積の案内");
assert.equal(oursKindOf("ご希望のエリアはありますか？"), "問い返し");
assert.equal(oursKindOf(""), "なし");
// 2026-11-30 細かくした種類（手元の写しの実物の型・名前と物件名は作り物）
assert.equal(oursKindOf("テストさん、はじめまして😊！！お部屋探しを担当させて頂きます山田と申します！！"), "初回の挨拶");
assert.equal(oursKindOf("お送り頂きました物件の募集状況確認させて頂きましたところ、現在募集に出ていないお部屋となっております！！"), "確認の結果");
assert.equal(oursKindOf("テストハイツの管理会社より審査が否決とのご連絡がございました。"), "確認の結果");
assert.equal(oursKindOf("管理会社担当者よりご返事があり、中学生以上でしたらご入居可能です"), "確認の結果");
assert.equal(oursKindOf("テストハイツの募集状況確認させて頂きます！！\n確認出来次第ご連絡させて頂きます！！"), "確認の約束");
assert.equal(oursKindOf("代理契約可能か明日管理会社に確認出来次第ご連絡させて頂きます"), "確認の約束");
assert.equal(oursKindOf("かしこまりました！！\nご条件に合ったお部屋ピックアップしてお送りさせて頂きます😊！！"), "探す約束");
assert.equal(oursKindOf("引き続きご条件に合ったお部屋新着で出次第お送りさせて頂きます！！"), "探す約束");
assert.equal(oursKindOf("北区周辺全域からオススメできるお部屋ピックアップさせて頂きました！！\nお手隙の際にご査収ください😌！！"), "物件を送った");
assert.equal(oursKindOf("🌟テストハイツ 201号室\n\n（オススメポイント）\n・家賃59,000円"), "物件を送った");
assert.equal(oursKindOf("（室内イメージ）\nhttps://example.com/x"), "物件を送った");
assert.equal(oursKindOf("18:30にテストハイツよりお部屋ご案内させていただきます！！\n現地エントランス前待ち合わせ"), "内覧の日程");
assert.equal(oursKindOf("お気に召されましたらお申込しお部屋抑えさせて頂きます！！"), "申込の案内");
assert.equal(oursKindOf("審査について5分程お電話でお打ち合わせさせていただければと思います"), "電話の案内");
assert.equal(oursKindOf("こちらの電話をかけるボタンよりお電話お願い致します"), "電話の案内");
assert.equal(oursKindOf("お送りしたお部屋の中でもテストハイツが1番オススメできるお部屋となります！！"), "オススメ");
assert.equal(oursKindOf("【テストハイツ 201号室】\n初期費用さらに\n🌟30,000円割引させて頂き"), "見積の案内");
assert.equal(oursKindOf("はい😊！！\nごゆっくりご検討頂けますと幸いです！！"), "検討の待ち");
// v4: 挨拶の中の約束は中身で数える（統括役の決め 11/30・実物の型・名前と物件名は作り物）
assert.equal(OURS_KIND_VERSION, "v4");
assert.equal(oursKindOf("テストさん、はじめまして😊！！お部屋探しを担当させて頂きます山田と申します！！\n\nお送り頂きましたテストハイツの募集状況確認させて頂きます！！確認出来次第ご連絡させて頂きます！！"), "確認の約束");
assert.equal(oursKindOf("テストさん、はじめまして😊！！お部屋探しを担当させて頂きます山田と申します！！\n\n北区周辺全域から家賃7万円以内でオススメできるお部屋をピックアップしてお送りさせて頂きます！！"), "探す約束");
assert.equal(oursKindOf("はじめまして😊！！お部屋探しを担当させて頂きます山田と申します！！\nお送り頂きました2件の物件、募集状況を確認させて頂き、最大限割引しました御見積書とあわせてお送りさせて頂きます！！"), "確認の約束");
assert.equal(oursKindOf("テストさん、はじめまして😊！！お部屋探しを担当させて頂きます山田と申します！！\n何卒よろしくお願い致します！！"), "初回の挨拶");
assert.equal(oursKindOf("テストさん、こちらの2部屋現在募集中となっております😊！！\n最大限割引しました初期費用の御見積書同封させて頂きました！！"), "確認の結果");
// 済んだ形の「確認させて頂き、…ピックアップさせて頂きました」は約束ではない（物件を送った）
assert.equal(oursKindOf("北区周辺全域から現在募集が出ているお部屋全て確認させて頂き、オススメできるお部屋ピックアップさせて頂きました！！"), "物件を送った");
// v3: 資料の答え（設備・距離・入居時期・費用の決まり）
assert.equal(oursKindOf("エアコンはお部屋に1台ついている形となります😊！！"), "資料の答え");
assert.equal(oursKindOf("テスト駅までは徒歩29分となります！！"), "資料の答え");
assert.equal(oursKindOf("はい！！ペット飼育時敷金が1ヶ月分必要となります！！"), "資料の答え");
assert.equal(oursKindOf("10月末退去予定の為11月中旬〜下旬でのご入居となります！！"), "資料の答え");
assert.equal(oursKindOf("まもなく到着いたします！\n少々お待ちください！！"), "その他");
assert.equal(oursKindOf("全力でサポートさせていただきます😌！！\n何卒よろしくお願い致します！！"), "その他");

// 表の作り方: 同じ状況で竹内さんが選んだ他の一手（境目）と、前提（30日以内にあった AIX）
const ctxA = contextOf({ customerText: "ありがとうございます", prevOursText: "管理会社に確認してご連絡致します", prevAix: "property_send" });
const mk = (action: string, n: number, priors: string[] = ["property_send"]): Decision[] => Array.from({ length: n }, () => ({ action, ctx: ctxA, gapMin: 10, priors }));
const ds = [...mk("property_check_result", 8), ...mk("返信", 2), ...mk("estimate_sheet", 1, [])];
const t = buildUsageProfiles(ds, { min: 5 });
assert.deepEqual(Object.keys(t), ["property_check_result"]); // 5回未満の種類・返信は表にしない
const p = t.property_check_result;
assert.equal(p.n, 8); assert.equal(p.gapMedianMin, 10);
assert.deepEqual(p.priors, [["property_send", 1]]);
assert.equal(p.neighbors[0].ctx, contextKey(ctxA)); assert.equal(p.neighbors[0].n, 11);
assert.equal(p.neighbors[0].self, 0.73);
assert.deepEqual(p.neighbors[0].others.map(([a]) => a), ["返信", "estimate_sheet"]);
const line = usageProfileLine("property_check_result", "物件確認した", p)!;
assert.ok(line.includes("8回") && line.includes("物件を送った 100%"), line);

// 今の番と同じ状況の分布（記録・決まりではない）
const dl = contextDistributionLine(ctxA, t, { property_check_result: "物件確認した", estimate_sheet: "見積書送る", property_send: "物件ピックアップした" })!;
assert.ok(dl.includes("11番") && dl.includes("AIX【物件確認した】 73%") && dl.includes("返信 18%") && dl.includes("直前の AIX: 物件ピックアップした"), dl);
assert.equal(contextDistributionLine(contextOf({ customerText: "内覧したいです", prevOursText: null, prevAix: null }), t, {}), null);

// 生成物の形（数だけ・本文を持たない）
for (const [k, v] of Object.entries(AIX_USAGE_CONTEXT)) {
  assert.ok(v.n >= 5, k);
  assert.ok(!JSON.stringify(v).match(/https?:|様|号室/), `${k} に本文らしい物`);
}

// 読む側: 既定 off・新しい順の会話から状況を作る
assert.equal(aixUsageContextLineOn({}), false);
assert.equal(aixUsageContextLineOn({ AIX_USAGE_CONTEXT_LINE: "on" }), true);
const now = Date.parse("2026-11-20T03:00:00Z");
const iso = (m: number) => new Date(now - m * 60_000).toISOString();
const msgs = [
  { sender: "customer", text: "ありがとうございます", created_at: iso(1) },
  { sender: "staff", text: "管理会社に確認してご連絡致します", created_at: iso(5) },
  { sender: "customer", text: "ここ空いてますか", created_at: iso(6) },
];
// 実際の表に同じ状況が無ければ null（あれば1行）＝どちらでも型は崩れない
const r = aixUsageContextLineFor(msgs, [{ aix_type: "property_send", created_at: iso(60) }]);
assert.ok(r === null || r.startsWith("【竹内さんの実際の一手"), String(r));
assert.equal(aixUsageContextLineFor([{ sender: "staff", text: "x", created_at: iso(1) }], []), null);

// 版の守り（統括役の決め 11/30）: 表の分け方の版がコードと違う時は on でも出さない・版ずれの印
const tblCur = buildUsageProfiles([
  ...Array.from({ length: 6 }, () => ({ action: "property_check_result", ctx: contextOf({ customerText: "ありがとうございます", prevOursText: "管理会社に確認してご連絡致します", prevAix: "property_send" }), gapMin: 5, priors: [] })),
  ...Array.from({ length: 2 }, () => ({ action: "返信", ctx: contextOf({ customerText: "ありがとうございます", prevOursText: "管理会社に確認してご連絡致します", prevAix: "property_send" }), gapMin: 5, priors: [] })),
]);
const same = aixUsageContextFor(msgs, [{ aix_type: "property_send", created_at: iso(60) }], { table: tblCur, tableVersion: OURS_KIND_VERSION });
assert.equal(same.versionSkew, false); assert.ok(same.line?.includes("AIX【物件確認した（募集状況）】 75%"), String(same.line));
const skew = aixUsageContextFor(msgs, [{ aix_type: "property_send", created_at: iso(60) }], { table: tblCur, tableVersion: "v1" });
assert.deepEqual(skew, { line: null, versionSkew: true });
// 2026-12-25 作業員W2（#1724 の先の確かめ）: 生成物を v4 で作り直した（12/25 夜）。版を上げたら作り直すまで赤＝作り直しの抜けを試験が止める
assert.equal(String(AIX_USAGE_CONTEXT_KIND_VERSION), String(OURS_KIND_VERSION));
assert.equal(aixUsageContextFor(msgs, []).versionSkew, false);
console.log("aix-usage-context: PASS");
