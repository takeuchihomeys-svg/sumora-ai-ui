// 物件確認した→別の部屋が募集してた の部屋の読み取りと竹内さんの形（2026-12-10 作業員D・竹内さん 12/10 19:15）
// 実行: npx tsx app/lib/__tests__/check-alt-room.test.ts
import { roomOfText, endedRoomFromConversation, altRoomFromDocs, takeuchiAltSameText, ONE_ROOM_LINE, checkAltAssistOn, checkAltTakeuchiFormOn, dropAltSlot, ALT_FLOOR_SLOT } from "../check-alt-room";

let passed = 0, failed = 0;
const ok = (c: boolean, m: string) => { if (c) passed++; else { failed++; console.log(`✗ ${m}`); } };

// 部屋の読み
ok(JSON.stringify(roomOfText("〇〇ツインマークスNR 9階 https://suumo.jp/chintai/bc_100537625029/")) === JSON.stringify({ floor: 9, unit: null }), "建物名＋9階（URL の数字は読まない）");
ok(JSON.stringify(roomOfText("〇〇 905号室")) === JSON.stringify({ floor: 9, unit: "905" }), "号室から階");
ok(JSON.stringify(roomOfText("〇〇 1203号室")) === JSON.stringify({ floor: 12, unit: "1203" }), "4桁の号室");
ok(roomOfText("ありがとうございます") === null, "部屋の無い文は null");
ok(JSON.stringify(roomOfText("四階のお部屋")) === JSON.stringify({ floor: 4, unit: null }), "漢数字の階");

// 会話から募集終了だった部屋（紗季さんの 12/10 の形・名前と建物名は伏せた）
const conv = [
  { sender: "staff", text: "はい！！\nお送りいただきました2部屋の募集状況都度確認させていただきます😊！！" },
  { sender: "customer", text: "これのノースのこの部屋も埋まってますかね🥲\nややこしくてよく分からなくなってしまってすみません\n〇〇ツインマークスNR 9階 https://suumo.jp/chintai/bc_100537625029/ by SUUMO" },
  { sender: "staff", text: "〇〇さんお世話になっております！！\nかしこまりました！！\nお送り頂きました〇〇ツインマークスNR 9階の募集状況確認させて頂きます😊！！\n確認出来次第ご連絡させて頂きます！！" },
];
ok(JSON.stringify(endedRoomFromConversation(conv, "〇〇ツインマークスNR")) === JSON.stringify({ floor: 9, unit: null }), "確認の約束の文から 9階");
ok(JSON.stringify(endedRoomFromConversation(conv.slice(0, 2), null)) === JSON.stringify({ floor: 9, unit: null }), "約束が無ければお客様の文から");
ok(endedRoomFromConversation([...conv, { sender: "staff", text: "〇〇 9階のお部屋につきまして確認させて頂きましたところ、現在募集に出ていないお部屋となっております！！" }], null) === null, "結果を送った後は読まない（別の番）");
ok(endedRoomFromConversation([{ sender: "customer", text: "他の物件 5階 どうですか" }], "〇〇ツインマークスNR") === null, "建物名が違う文は採らない");

// 代わりの部屋（見積書・資料の読み）
ok(JSON.stringify(altRoomFromDocs(["御見積書 〇〇ツインマークスNR 402号室"], { floor: 9, unit: null })) === JSON.stringify({ floor: 4, unit: "402" }), "見積書の見出しの号室");
ok(altRoomFromDocs(["〇〇 9階"], { floor: 9, unit: null }) === null, "終わった部屋と同じ階は採らない");
ok(JSON.stringify(altRoomFromDocs([null, "所在階 4階"], null)) === JSON.stringify({ floor: 4, unit: null }), "資料の所在階");

// 竹内さんの形（12/10 19:12 の実物と同じ並び）
const t = takeuchiAltSameText({ callName: "〇〇", ended: { floor: 9, unit: null }, alt: { floor: 4, unit: null }, oneRoom: true, estimateEnclosed: false });
ok(t === "〇〇さんお送り頂きました[物件名] 9階のお部屋につきまして確認させて頂きましたところ、現在募集に出ていないお部屋となっております！！\n同じ間取りのお部屋でこちら4階部分のお部屋募集でております！！\n" + ONE_ROOM_LINE + "\nお手隙の際にご査収ください😌！！", "竹内さんの実物と同じ文（[物件名] だけ置き換え）");
ok(!takeuchiAltSameText({ ended: null, alt: null, oneRoom: false, estimateEnclosed: false }).includes("1部屋のみ"), "残り1部屋を押さない時は入れない");
ok(takeuchiAltSameText({ ended: null, alt: null, oneRoom: false, estimateEnclosed: true }).includes("御見積書"), "見積書を同封した時だけ見積書の文");
ok(!takeuchiAltSameText({ ended: null, alt: null, oneRoom: false, estimateEnclosed: false }).includes("御見積書"), "同封していなければ見積書の文を書かない");
ok(takeuchiAltSameText({ greeting: "〇〇さんお世話になっております！！", ended: null, alt: null, oneRoom: false, estimateEnclosed: false }).startsWith("〇〇さんお世話になっております！！\nお送り頂きました[物件名]のお部屋"), "挨拶がある時は挨拶の行の後");

const ph = takeuchiAltSameText({ ended: { floor: 9, unit: null }, alt: null, altPlaceholder: true, oneRoom: false, estimateEnclosed: false });
ok(ph.includes(`こちら${ALT_FLOOR_SLOT}の`) && dropAltSlot(ph).includes("同じ間取りのお部屋でこちらのお部屋募集でております！！") && !dropAltSlot(ph).includes(ALT_FLOOR_SLOT), "資料の画像を読む印・読めなければ消す");
ok(checkAltAssistOn(undefined) === false && checkAltAssistOn("on") === true, "画面のスイッチは既定 off");
ok(checkAltTakeuchiFormOn({}) === false && checkAltTakeuchiFormOn({ CHECK_ALT_TAKEUCHI_FORM: "on" }) === true, "文のスイッチは既定 off");

console.log(`check-alt-room: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
