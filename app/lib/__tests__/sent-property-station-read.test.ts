// app/lib/__tests__/sent-property-station-read.test.ts — 送ってきた物件の駅の読みの足し（案2「駅 間取り」の行・案3 徒歩の数字の落ちた交通の行）
//   2026-12-08 作業員A。実例は監査（scripts/audit-sent-property-station.ts）で駅が取れていなかった物の形（建物名は伏せて変えた）
// 実行: npx tsx app/lib/__tests__/sent-property-station-read.test.ts
import { factsFromPropertyText, factsFromShareText, stationByExactCanon, sentPropertyStationReadOn, collectCustomerSentProperties } from "../customer-sent-property";
import { buildStationTokenIndex } from "../station-token-index";

const L = ["x線"];
const idx = buildStationTokenIndex(["谷町九丁目", "新加美", "加美", "芦原橋", "河内山本", "桜川", "本町", "難波", "西大橋"].map((token) => ({ token, confidence: 100, source: "hardcoded", realpro_lines: L })));
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };

// 案2: アプリの画面「物件情報 谷町九丁目 1LDK 3階」（a59bedf9 の形）
const app = "17:33 4G 90%\n物件情報\n谷町九丁目 1LDK 3階\n1/20\n最近見た物件です";
t("表なし（off）は今までどおり駅なし", factsFromPropertyText(app).station === null);
t("案2: アプリの画面 → 谷町九丁目", factsFromPropertyText(app, { idx }).station === "谷町九丁目", factsFromPropertyText(app, { idx }));
t("案2: 同じ行に並んだ形（空白区切り）", stationByExactCanon("物件情報 谷町九丁目 2LDK 8階 1/10", idx) === "谷町九丁目");
// 案2: 共有文の2行目以降（a3cc571e・110b3053 の形）
const share = "同じ物件で家賃なんで違うんですか?\n河内山本 3LDK 1-2階\nhttps://suumo.jp/chintai/jnc_000000000001/\nby SUUMO";
t("案2: 共有文の2行目の「駅 間取り」 → 河内山本", factsFromShareText(share, { idx }).station === "河内山本", factsFromShareText(share, { idx }));
t("案2: 共有文も表なしは今までどおり", factsFromShareText(share).station === null);
const multi = "メゾン〇〇南堀江 7階\n芦原橋 1K 15階\nhttps://suumo.jp/chintai/b/";
t("案2: 名前の切れ端の一部（〇〇南堀江）は読まず、切れ端まるごとの芦原橋を読む", factsFromShareText(multi, { idx }).station === "芦原橋");
const many = "メゾン〇〇南堀江 7階\nhttps://suumo.jp/chintai/a/\n芦原橋 1K 15階\nhttps://suumo.jp/chintai/b/";
t("URL が2つ以上の共有文は駅の読みの足しをしない（どの URL の行か分からない）", factsFromShareText(many, { idx }).station === null);
// 案3: 徒歩の数字が落ちた交通の行（3783f340 の形）
const ocr = "大阪市平野区〇〇6丁目\n交通:おおさか東「新加美」徒歩分 阪西線「加美」徒歩0分\n建築構造:鉄骨造";
t("案3: 「新加美」徒歩分 → 新加美（徒歩は空）", (() => { const f = factsFromPropertyText(ocr, { idx }); return f.station === "新加美" && f.walk === null; })(), factsFromPropertyText(ocr, { idx }));
t("案3: 「〇〇駅 徒歩分」の形", stationByExactCanon("最寄り 西大橋駅 徒歩分", idx) === "西大橋");
// 読まない物
t("建物名の中の駅の語（〇〇桜川駅前△△）は読まない", stationByExactCanon("セレニテ桜川駅前プリエ(1LDK/9階/32.67m2)の賃貸住宅情報", idx) === null);
t("建物名の頭の駅の語＋間取り（桜川レジデンス 1K）は切れ端まるごとでないので読まない", stationByExactCanon("桜川レジデンス 1K 5階", idx) === null);
t("バスの行は読まない", stationByExactCanon("交通:バス「加美」停歩3分", idx) === null && stationByExactCanon("バス:〇〇学校 徒歩160m 「加美」徒歩分", idx) === null);
t("正本に無い語は読まない（推測しない）", stationByExactCanon("物件情報 〇〇ハイツ 1LDK\n「松山市駅」徒歩分", idx) === null);
t("表が空・無い時は null", stationByExactCanon(app, null) === null && stationByExactCanon(app, buildStationTokenIndex([])) === null);
t("徒歩の数字がある普通の行は今までどおり（読みの足しより前）", factsFromPropertyText("地下鉄御堂筋線 本町駅 徒歩5分", { idx }).station === "本町" && factsFromPropertyText("地下鉄御堂筋線 本町駅 徒歩5分", { idx }).walk === 5);
// 集める所に表が届く
const r = collectCustomerSentProperties([{ sender: "customer", text: share, image_type: null, created_at: "2026-12-01T00:00:00Z" }], { idx });
t("collectCustomerSentProperties に idx を渡すと駅が入る", r.items[0]?.station === "河内山本", r.items);
t("スイッチは既定 off・on で on", !sentPropertyStationReadOn({}) && sentPropertyStationReadOn({ SENT_PROPERTY_STATION_READ: "on" }));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
