// npx tsx app/lib/__tests__/sendback-rooms.test.ts
// 2026-12-10 作業員L2: お客様が資料を送り返した部屋（竹内さん 19:40・提案 96dcbb67・はるか effba46a の形。物件名は公開の建物名・お客様の文は入れない）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sendbackRoomsOf, sendbackPreselectKeys, latestSendbackItemCount, sendbackLabel, sendbackMarkOn } from "../sendback-rooms";
import { CLIENT_STAGE_SWITCHES } from "../client-stages";

let n = 0; const ok = (c: unknown, m: string) => { assert.ok(c, m); n++; };
const doc = (name: string, room: string) => `[画像]\n【物件の資料】\n物件種目：【住居用】マンション\n物件名：${name}\n号室名：${room}（階部分）\n所在地：大阪府大阪市`;

const sent = [
  { name: "プレサンス難波クチュール", room: "0709", pickupId: 1 },
  { name: "プレサンス難波セレクト", room: "303", pickupId: 2 },
  { name: "プレサンスタワー難波WEST", room: "0511", pickupId: 3 },
  { name: "N°77NANBA", room: "1507", pickupId: 4 },
  { name: "レオンコンフォート難波リオ", room: "905", pickupId: 5 },
  { name: "クレストコート難波サウス", room: "0306", pickupId: 6 },
  { name: "レオンコンフォート雑賀リオ", room: "905" }, // 送付の記録の名前が画像の読みの誤りのまま
];
const rows = [...sent.filter((s) => s.pickupId), { name: "プレサンス難波クチュール", room: "709", pickupId: 7 }];
const T = "2026-12-10T03:14:";
const msgs = [
  { text: doc("レオンコンフォート雑賀リオ", "905"), at: `${T}30Z` },
  { text: doc("プレザンスタワー難波WEST", "0511"), at: `${T}32Z` }, // 読みの誤り（ザ）
  { text: doc("N°77NANBA", "1507"), at: `${T}34Z` },
  { text: doc("プレサンス難波クチュール", "0709"), at: `${T}37Z` },
  { text: doc("クレストコート難波サウス", "0306"), at: "2026-12-01T03:00:00Z" }, // 前の送り返し（まとまりの外）
  { text: "ここの4つ気になってます", at: `${T}38Z` },
];

// 1. はるかの4部屋＋前の1部屋・別の号室（セレクト）は当てない・名前の読みの誤りも当てる
const rooms = sendbackRoomsOf(sent, msgs, rows);
const latest = rooms.filter((r) => r.latest);
ok(rooms.length === 5 && latest.length === 4, `当たり ${rooms.length}・まとまり ${latest.length}`);
ok(!rooms.some((r) => r.name.includes("セレクト")), "同じ建物の別の部屋（セレクト 303）は当てない");
const leon = rooms.find((r) => r.room === "905")!;
ok(leon.name === "レオンコンフォート難波リオ" && leon.pickupIds.includes(5) && leon.keys.length === 2, `読みの誤りの送付の行を売上サポの行に寄せる: ${JSON.stringify(leon)}`);
const cou = rooms.find((r) => r.name.includes("クチュール"))!;
ok(cou.pickupIds.includes(1) && cou.pickupIds.includes(7), "同じ部屋の別の行（0709／709）も id に");
ok(!rooms.find((r) => r.name.includes("クレスト"))!.latest, "前の送り返しはまとまりの外");

// 2. 先に選ぶ: まとまりの資料が全部当たり、枠に収まる時だけ
ok(latestSendbackItemCount(msgs) === 4, "まとまりの資料 4");
ok(sendbackPreselectKeys(rooms, 4, 3).length === 0, "4部屋＞枠3 は選ばない");
ok(sendbackPreselectKeys(rooms, 4, 4).length === 4, "枠4 なら4");
ok(sendbackPreselectKeys(rooms, 5, 4).length === 0, "当たらない資料がある時は選ばない");
const one = sendbackRoomsOf(sent, [{ text: doc("N°77NANBA", "1507"), at: `${T}10Z` }], rows);
ok(sendbackPreselectKeys(one, 1, 1).length === 1, "1部屋・1枠");

// 3. 送っていない物・資料でない文は当てない
ok(sendbackRoomsOf(sent, [{ text: doc("エスリード本町", "504"), at: `${T}10Z` }], rows).length === 0, "送っていない部屋");
ok(sendbackRoomsOf(sent, [{ text: "プレサンス難波クチュール 709 気になります", at: `${T}10Z` }], rows).length === 0, "資料の読みでない文");
ok(sendbackRoomsOf([], msgs).length === 0, "送った物が無い");

// 4. 札・スイッチ
ok(sendbackLabel("2026-12-10T03:14:30Z") === "💌 お客様が送り返した 12/10", sendbackLabel("2026-12-10T03:14:30Z"));
ok(!sendbackMarkOn({}), "既定 off");
ok(sendbackMarkOn({ AIX_CHOICE_SENDBACK_MARK: "on" }), "on");
ok(CLIENT_STAGE_SWITCHES.includes("AIX_CHOICE_SENDBACK_MARK") && CLIENT_STAGE_SWITCHES.includes("AIX_CHOICE_SENDBACK_PRESELECT"), "画面の名簿");

// 5. つなぎの見張り
const root = join(__dirname, "..", "..", "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");
const sw = read("app/lib/switch-stage.ts");
ok(sw.includes('{ name: "AIX_CHOICE_SENDBACK_MARK", defaultStage: { kind: "off" } }') && sw.includes('{ name: "AIX_CHOICE_SENDBACK_PRESELECT", defaultStage: { kind: "off" } }'), "段の表（既定 off）");
ok(read("app/components/PickupReview.tsx").includes("<SendbackRoomsBar"), "AIX ツール（売上サポ）の上のまとめ");
ok(read("app/components/PickupReview.tsx").includes('sendbackIds.has(it.id) ? "3px solid #e91e63"'), "札のピンクの枠");
const modal = read("app/components/AixModal.tsx");
ok(modal.includes("sendback={{}}") && modal.includes("sendback={{ preselectMax: 1 }}"), "AIX 見積書の選ぶ所（複数・1件）");

console.log(`sendback-rooms: ${n} OK`);
