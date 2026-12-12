// 空の希望エリアを1駅で埋める時、前の通の駅の列で書く（作業員S2・2026-12-12・実物 e8154cab）
import { describe, it, expect } from "vitest";
import { widenFromEarlierList, stationListOfLine, stationOfWord, areaListLookbackOn } from "../area-list-lookback";

// 実物 e8154cab（会話 37677382）のお客様の発言（新しい順・名前なし）
const E815_EARLIER = [
  "送っていただいた、千船・武庫川・神田南通・歌島橋・塚本の物件の内装写真送ってほしいです",
  "1DK〜1LDKでの間取りで探してるので1Kは少し狭いです",
  "早急にお願いします",
  "このあたりで至急探してほしいです",
  "最寄りは、阪神線で 千船・杭瀬・大物・阪神尼崎・出屋敷・尼崎センタープール・武庫川",
];

describe("area-list-lookback", () => {
  it("既定 off", () => {
    expect(areaListLookbackOn({})).toBe(false);
    expect(areaListLookbackOn({ AREA_LIST_LOOKBACK: "on" })).toBe(true);
  });
  it("e8154cab: 「大物」だけ → お客様の7駅の列（書いた語のまま）", () => {
    const w = widenFromEarlierList("大物", null, "大物で物件はないですか？", E815_EARLIER);
    expect(w?.value).toBe("千船・杭瀬・大物・阪神尼崎・出屋敷・尼崎センタープール・武庫川");
    expect(w?.stations.length).toBe(7);
  });
  it("駅の語: 「〇〇前」の省き・阪神の付いた名・駅の付いた名", () => {
    expect(stationOfWord("尼崎センタープール")).toBe("尼崎センタープール前");
    expect(stationOfWord("阪神尼崎")).toBeTruthy();
    expect(stationOfWord("大物駅")).toBe("大物");
    expect(stationOfWord("大阪")).toBeNull();
  });
  it("今の希望エリアがあれば何もしない", () => {
    expect(widenFromEarlierList("大物", "千船・杭瀬", "大物で物件はないですか？", E815_EARLIER)).toBeNull();
  });
  it("狭める言い方の番では広げない（大物だけで／やっぱり）", () => {
    expect(widenFromEarlierList("大物", null, "やっぱり大物だけで探してください", E815_EARLIER)).toBeNull();
    expect(widenFromEarlierList("大物", null, "大物のみでお願いします", E815_EARLIER)).toBeNull();
  });
  it("書こうとする駅が列に無ければ何もしない", () => {
    expect(widenFromEarlierList("梅田", null, "梅田はどうですか", E815_EARLIER)).toBeNull();
  });
  it("書こうとする値に駅でない語が混ざれば何もしない", () => {
    expect(widenFromEarlierList("大物周辺エリア", null, "", E815_EARLIER)).toBeNull();
    expect(widenFromEarlierList("尼崎市", null, "", E815_EARLIER)).toBeNull();
  });
  it("物件の話の行（送った物件の駅）は列に使わない", () => {
    expect(stationListOfLine("送っていただいた、千船・武庫川・神田南通・歌島橋・塚本の物件の内装写真送ってほしいです")).toBeNull();
    expect(widenFromEarlierList("千船", null, "", [E815_EARLIER[0]])).toBeNull();
  });
  it("列より書こうとする駅が多い・同じ数なら何もしない", () => {
    expect(widenFromEarlierList("千船・杭瀬", null, "", ["千船・杭瀬"])).toBeNull();
  });
  it("2駅の書き込みも列の一部なら列で（、や空白で並べた列も）", () => {
    const w = widenFromEarlierList("十三・塚本", null, "", ["十三、塚本、神崎川 あたりで"]);
    expect(w?.value).toBe("十三・塚本・神崎川");
  });
  it("駅が1つしか無い行は列にしない", () => {
    expect(stationListOfLine("十三で探しています")).toBeNull();
    expect(widenFromEarlierList("十三", null, "", ["十三で探しています"])).toBeNull();
  });
  it("一番新しい通の列を使う", () => {
    const w = widenFromEarlierList("十三", null, "", ["十三・塚本", "十三・塚本・神崎川"]);
    expect(w?.value).toBe("十三・塚本");
  });
});
