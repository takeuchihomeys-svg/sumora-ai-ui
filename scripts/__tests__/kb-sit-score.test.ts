// 実行: npx tsx scripts/__tests__/kb-sit-score.test.ts（2027-01-02 統括役・台帳 #2304）
import { aixKindsOf, situationCompat, summarizeSitScore } from "../lib/kb-sit-score";
let ok = 0, ng = 0; const t = (n: string, c: boolean, d?: unknown) => { if (c) ok++; else { ng++; console.log("  NG", n, d === undefined ? "" : JSON.stringify(d)); } };
t("返信の決めは返信の番だけ合う", situationCompat({ action: "reply", aix: null }, ["返信"]) && !situationCompat({ action: "reply", aix: null }, ["AIX:property_send"]));
t("約束の決めは2段の番だけ合う", situationCompat({ action: "promise", aix: null }, ["2段:check"]) && !situationCompat({ action: "promise", aix: null }, ["返信"]));
t("AIX はボタンが同じ時だけ", situationCompat({ action: "aix", aix: "物件ピックアップした" }, ["AIX:property_send"]) && !situationCompat({ action: "aix", aix: "物件ピックアップした" }, ["AIX:estimate_sheet"]));
t("AIX:物件 は物件の AIX のどれでも・見積は合わない", situationCompat({ action: "aix", aix: "【物件オススメ】" }, ["AIX:物件"]) && !situationCompat({ action: "aix", aix: "見積書送る" }, ["AIX:物件"]));
t("返信だけの番に AIX の決めは合わない", !situationCompat({ action: "aix", aix: "物件について" }, ["返信"]));
t("書き方だけの決めは数えない", !situationCompat({ action: "style", aix: null }, ["返信"]));
t("内覧挨拶を内覧日調整と取り違えない", JSON.stringify(aixKindsOf("内覧挨拶")) === JSON.stringify(["greeting_viewing"]), aixKindsOf("内覧挨拶"));
const s = summarizeSitScore([
  { problem: "a", pulled: [{ id: "x", fits: true }, { id: "y", fits: false }], made: ["x"], triggers: [] }, { problem: "b", pulled: [{ id: "y", fits: false }], made: ["z"], triggers: [] }, { problem: "c", pulled: [], made: [], triggers: [] },
  ...Array.from({ length: 4 }, (_, i) => ({ problem: `d${i}`, pulled: [{ id: "y", fits: false }], made: [], triggers: [] })),
]);
t("数: 届く 1/2・合う番 1・合わない番 5・引かない番 1", s.reach === 1 && s.made === 2 && s.helped === 1 && s.misled === 5 && s.none === 1, s);
t("的外れに出る決め: 6回出て0回合う y だけ（出た数の少ない x は出さない）", s.worst.length === 1 && s.worst[0].id === "y" && s.worst[0].n === 6, s.worst);
t("空でも割り算で落ちない", summarizeSitScore([]).line.includes("-"));
console.log(`kb-sit-score: ${ok} OK / ${ng} NG`); process.exit(ng ? 1 : 0);
