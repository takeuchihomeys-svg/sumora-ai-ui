// npx tsx app/lib/__tests__/aix-catalog-boundary-notes.test.ts
// 2026-12-12 作業員R1（#688・AIX_CATALOG_BOUNDARY_NOTES 既定 off）: AIX の一覧に足す隣の AIX との境目の1行と、30日の当ての読み。
// 文はこちらの送信の型（本番の形を写し、物件名・お名前は作り物に替えた）。お客様の字は作り物
import assert from "node:assert/strict";
import {
  aixCatalogBoundaryNotesOn, boundaryNoteFor, AIX_CATALOG_BOUNDARY_NOTES, N_CHECK_RESULT, N_ESTIMATE, N_PICKUP, N_MEETING,
  isRangeSlotOffer, isPickWithinOffer, isPickupOnlyPromise, pickupAfterCheckResult,
} from "../aix-catalog-boundary-notes";
import { catalogBlockForBrain } from "../aix-catalog";

let n = 0;
const t = (name: string, f: () => void) => { f(); n++; console.log("ok", name); };
const ON = { AIX_CATALOG_BOUNDARY_NOTES: "on" };
const OFF = {};

t("既定 off（env 無し）・=on で on", () => {
  assert.equal(aixCatalogBoundaryNotesOn(OFF), false);
  assert.equal(aixCatalogBoundaryNotesOn({ AIX_CATALOG_BOUNDARY_NOTES: "off" }), false);
  assert.equal(aixCatalogBoundaryNotesOn(ON), true);
  assert.equal(boundaryNoteFor("estimate_sheet", OFF), "");
  assert.equal(boundaryNoteFor("estimate_sheet", ON), N_ESTIMATE);
  assert.equal(boundaryNoteFor("viewing_invite", ON), "");
});

t("off の時は一覧の文が1文字も変わらない（場面ごと・全部）", () => {
  for (const scene of [null, "cost", "viewing", "ack", "property_share", "other"] as const) {
    const a = catalogBlockForBrain(scene, { env: OFF });
    assert.equal(a.includes("・境目: "), false, String(scene));
    for (const s of Object.values(AIX_CATALOG_BOUNDARY_NOTES)) assert.equal(a.includes(s), false);
  }
});

t("on の時は場面に出るボタンの下に1行ずつ（物件確認した は結果のピッカーの行の下）", () => {
  const all = catalogBlockForBrain(null, { env: ON });
  for (const s of [N_CHECK_RESULT, N_ESTIMATE, N_PICKUP, N_MEETING]) assert.equal(all.split(s).length - 1, 1, s.slice(0, 20));
  const L = all.split("\n");
  const ir = L.findIndex((x) => x.includes("・結果のピッカー（"));
  assert.ok(ir >= 0);
  assert.equal(L[ir + 1], `    ・境目: ${N_CHECK_RESULT}`);
  const ie = L.findIndex((x) => x.startsWith("- estimate_sheet【"));
  assert.ok(L.slice(ie + 1, ie + 4).includes(`    ・境目: ${N_ESTIMATE}`));
  const im = L.findIndex((x) => x.startsWith("- meeting_place【"));
  assert.ok(L.slice(im + 1, im + 4).includes(`    ・境目: ${N_MEETING}`));
  // on と off の違いは足した行だけ
  const off = catalogBlockForBrain(null, { env: OFF });
  assert.equal(L.filter((x) => !x.startsWith("    ・境目: ")).join("\n"), off);
});

t("場面の外のボタン（1行にまとめる物）には足さない", () => {
  const v = catalogBlockForBrain("viewing", { env: ON });
  assert.equal(v.includes(N_MEETING), true);
  assert.equal(v.includes(N_PICKUP), false); // 物件ピックアップした は場面 viewing の外
});

// ③ 幅の候補日から時刻を選んだ（fff5b6a3・36bb96d9 の形）
t("幅の候補日の文を読む", () => {
  assert.equal(isRangeSlotOffer("〇〇さん お世話になっております！！ かしこまりました😊！！ 15日は13:00〜17:00でご案内可能です！！ 〇〇さんご都合よろしいお時間御座いますでしょうか😌！！"), true);
  assert.equal(isRangeSlotOffer("かしこまりました😊！！ 12/5(土) 13:00〜16:00にてご案内可能です！！ 〇〇さんご都合よろしいお時間御座いますでしょうか😌！！"), true);
  assert.equal(isRangeSlotOffer("かしこまりました！！ 12/5（土）ご案内させて頂きます！！ 12/5 13:00にサンプル荘 101号室 現地エントランスお待ち合わせで何卒よろしくお願い致します！！"), false); // 待ち合わせ（確定）
});
t("お客様が幅の中の時刻・その時間帯を選んだ／別の日を尋ねた", () => {
  assert.equal(isPickWithinOffer("返事遅くなりました💦 13:00から可能でしょうか？"), true);
  assert.equal(isPickWithinOffer("その時間帯でお願いいたします"), true);
  assert.equal(isPickWithinOffer("14時半からでお願いします！"), true);
  assert.equal(isPickWithinOffer("土曜日は難しいでしょうか？"), false);
  assert.equal(isPickWithinOffer("15日は厳しいでしょうか？"), false);
  assert.equal(isPickWithinOffer("ありがとうございます！"), false);
});

// ② 確認の結果を返した後の探す約束（dbe2cf9c・af1911b6 の形）／結果をまだ返していない（3783f340 の形）
const PROMISE_CE = "〇〇さんお世話になっております！！ お送り頂きましたお部屋の募集状況確認させて頂きます！！ 確認出来次第、最大限割引させて頂いた初期費用の御見積書とあわせてご連絡させて頂きます😌！！";
const RESULT_NG = "〇〇さん お送り頂きましたサンプルハイツ募集状況確認させて頂きましたところ、現在募集に出ていないお部屋となっております！！";
const RESULT_OK = "〇〇さんお送り頂きました物件の中で ・サンプル荘 301号室 こちら現在募集中となります！！ 最大限割引しました初期費用御見積書同封させて頂きました！！";
const PICK = "〇〇さんお世話になっております！！ ご条件お送り頂きありがとうございます😊！！ 北区周辺全域から2LDK以上でオススメできるお部屋ピックアップしてお送りさせて頂きます！！";
const BOTH = "あわせて、ご希望の家賃5.5万以内・1Kのお部屋全てピックアップしてお送りさせて頂きます！！";
t("探す約束だけの文を読む", () => {
  assert.equal(isPickupOnlyPromise(PICK), true);
  assert.equal(isPickupOnlyPromise(BOTH), true);
  assert.equal(isPickupOnlyPromise("お送り頂きましたサンプル荘の募集状況確認させて頂きます！！ 並行してオススメ出来るお部屋ピックアップしてお送りさせて頂きます😌！！"), false); // 確認も約束
  assert.equal(isPickupOnlyPromise(RESULT_OK), false);
});
t("確認＋見積の約束→結果（なかった／あった）→探す約束＝当たる", () => {
  assert.equal(pickupAfterCheckResult([PROMISE_CE, RESULT_NG, "[画像]", PICK]), true);
  assert.equal(pickupAfterCheckResult([PROMISE_CE, RESULT_OK, PICK]), true);
});
t("結果をまだ返していない（同じ時に確認と探すを約束）＝当たらない（物件確認した が先）", () => {
  const P3783 = "〇〇さん、はじめまして😊！！ お送り頂きましたサンプル荘203号室の募集状況確認させて頂き、確認出来次第ご連絡させて頂きます！！";
  assert.equal(pickupAfterCheckResult([P3783, BOTH]), false);
  assert.equal(pickupAfterCheckResult([PICK]), false); // 前に確認の約束が無い
  assert.equal(pickupAfterCheckResult([PROMISE_CE, RESULT_NG, "かしこまりました！！"]), false); // 最後が探す約束でない
  assert.equal(pickupAfterCheckResult([]), false);
});

console.log(`aix-catalog-boundary-notes: ${n} OK`);
