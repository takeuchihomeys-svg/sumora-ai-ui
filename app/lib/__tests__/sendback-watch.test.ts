// app/lib/__tests__/sendback-watch.test.ts — こちらの資料の送り返しの札（2026-12-10 作業員C・記録だけ・既定 off）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sendbackOf, sendbackItemsOf, nameDice, normSendbackName, stripRoomSuffix } from "../sendback-watch";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };
const read = (p: string) => readFileSync(join(__dirname, "..", "..", "..", p), "utf8").replace(/\r\n/g, "\n");

// 送った10件（effba46a 12/10 の aix_usage_logs.property_names の形・物件名は公開の建物名）
const SENT = [
  "クレストコート難波サウス 0306", "スプランディッド難波SOUTH 809", "大国町青山ビル別館 418", "プレサンス難波セレクト 303",
  "レオンコンフォート難波リオ 905", "プレサンス難波クチュール 0709", "プレサンスタワー難波WEST 0511", "N°77NANBA 1507",
  "エステムプラザ難波WESTIIプレディア", "エステムプラザ難波WESTⅡプレディア 224",
];
const doc = (name: string, room: string) => `[画像] 【物件の資料】\n物件種目：【住居用】マンション\n物件名：${name}\n号室名：${room}（9階部分）\n所在地：大阪府大阪市…\n賃料：64,900円`;

t("号室を落とす", stripRoomSuffix("スプランディッド難波SOUTH 809号室") === "スプランディッド難波SOUTH" && stripRoomSuffix("N°77NANBA 1507") === "N°77NANBA");
t("Ⅱ と II は同じ", normSendbackName("エステムプラザ難波WESTⅡプレディア") === normSendbackName("エステムプラザ難波WESTIIプレディア"));
t("資料の名前と号室を読む", JSON.stringify(sendbackItemsOf(doc("レオンコンフォート難波リオ", "905"))) === JSON.stringify([{ name: "レオンコンフォート難波リオ", room: "905" }]), sendbackItemsOf(doc("レオンコンフォート難波リオ", "905")));
t("資料でない文は読まない", sendbackItemsOf("物件名：なにか").length === 0);
// 画像の読みの誤り（実物 q585: 「難波」→「雑賀」）
t("読みの誤りは Dice 0.7 以上", nameDice(normSendbackName("レオンコンフォート雑賀リオ"), normSendbackName("レオンコンフォート難波リオ")) >= 0.7);
t("別の建物（セレクト／クチュール）は 0.7 未満", nameDice(normSendbackName("プレサンス難波セレクト"), normSendbackName("プレサンス難波クチュール")) < 0.7);

const r1 = sendbackOf({ customerTexts: ["なるほど\n" + doc("レオンコンフォート雑賀リオ", "905")], sentNames: SENT });
t("effba46a 型: 読み誤りでも1件当たる・関心の言葉なし", r1?.n === 1 && r1.interest === false, r1);

const r4 = sendbackOf({
  customerTexts: [doc("レオンコンフォート難波リオ", "905"), doc("プレサンス難波セレクト", "303"), doc("スプランディッド難波SOUTH", "809"), doc("N°77NANBA", "1507"), "ここの4つ気になってます"],
  sentNames: SENT,
});
t("4件の送り返し＋気になってます → n4・関心あり", r4?.n === 4 && r4.interest === true, r4);

const dup = sendbackOf({ customerTexts: [doc("エステムプラザ難波WESTⅡプレディア", "224"), doc("エステムプラザ難波WESTIIプレディア", "224")], sentNames: SENT });
t("同じ建物の表記ゆれは1件", dup?.n === 1, dup);

t("送っていない物件の資料は札なし", sendbackOf({ customerTexts: [doc("ローレルコート梅田", "301")], sentNames: SENT }) === null);
t("送った記録が無ければ札なし", sendbackOf({ customerTexts: [doc("レオンコンフォート難波リオ", "905")], sentNames: [] }) === null);
t("資料が無い番は札なし", sendbackOf({ customerTexts: ["こちら気になります"], sentNames: SENT }) === null);
t("資料の中の『内覧』の字では関心にしない", sendbackOf({ customerTexts: [doc("レオンコンフォート難波リオ", "905") + "\n備考：内覧可"], sentNames: SENT })?.interest === false);
t("号室が同じなら近い名前（0.5 以上）でも当たる", sendbackOf({ customerTexts: [doc("レオン難波リオ", "905")], sentNames: ["レオンコンフォート難波リオ 905号室"] })?.n === 1);

const route = read("app/api/generate-reply/route.ts");
t("返信の口: 段で読み materials.reply.sendback へ", route.includes('stagedOnGlobal("SENDBACK_WATCH_MARK", process.env)') && route.includes('noteWatchMaterials(conversationId, "reply", "sendback", sb'));
t("名簿に既定 off", /name: "SENDBACK_WATCH_MARK", defaultStage: \{ kind: "off" \}/.test(read("app/lib/switch-stage.ts")));

console.log(`sendback-watch: ${pass} 通過 / ${fail} 失敗`);
if (fail) process.exit(1);
