// 実行: npx tsx app/lib/__tests__/aix-second-third-line.test.ts
// 2026-12-16 W4（KB 2b64e02e）: 物件オススメの2通目の3行目（AIX_SECOND_THIRD_LINE・既定 off）。1通目は実際の🌟カードの形（建物名は架空・名前は伏せ）
import { pickThirdLine, thirdLineNote, aixSecondThirdLineOn } from "../aix-second-brain-plan";

let pass = 0, fail = 0;
function t(name: string, cond: boolean) { if (cond) pass++; else { fail++; console.error("FAIL:", name); } }

const first = "🌟サンプル南堀江 502号室\n家賃管理費込123,000円\n1LDK（リビング8帖、洋室4帖）32.38㎡\n独立洗面台・浴室乾燥機・ペット飼育可\n〈名〉さんにかなりオススメ出来るお部屋となります！！";
const p = pickThirdLine({ firstMessage: first, materialNote: "【資料の事実】敷金・礼金: どちらもなし", wishText: "梅田・独立洗面台・ペット・家賃10万円以内・2人入居" });
t("広さ: 帖を字のまま", p.size.includes("リビング8帖") && p.size.includes("洋室4帖"));
t("広さ: ㎡も", p.size.includes("32.38㎡"));
t("希望の言葉: 1通目にある物だけ", p.wishHits.includes("独立洗面台") && p.wishHits.includes("ペット") && !p.wishHits.includes("梅田") && !p.wishHits.includes("2人入居"));
t("希望の言葉: 家賃は拾わない", !p.wishHits.some((w) => /家賃|万円/.test(w)));
t("唯一: 無ければ null", p.onlyOne === null);
const p2 = pickThirdLine({ firstMessage: "🌟サンプル京橋 1302号室\n13階部分\n現在募集は1部屋のみとなります", wishText: "" });
t("唯一: 字のまま拾う", !!p2.onlyOne && /1部屋のみ/.test(p2.onlyOne));
t("帖が無ければ広さなし", p2.size.length === 0);
const none = pickThirdLine({ firstMessage: "🌟サンプル 101号室\n家賃管理費込70,000円", wishText: "なんば" });
t("拾えない時は注記なし", thirdLineNote(none, "〈名〉") === "");
const note = thirdLineNote(p, "〈名〉");
t("注記: 見出しと1つだけ", /【3行目/.test(note) && /使うなら1つだけ/.test(note));
t("注記: 事実の語だけ（費用・敷金の言い回しを入れない）", !/敷金|礼金|費用/.test(note));
t("注記: 名前", /〈名〉さんご希望/.test(note));
t("既定 off", aixSecondThirdLineOn({}) === false && aixSecondThirdLineOn({ AIX_SECOND_THIRD_LINE: "on" }) === true);

console.log(`aix-second-third-line: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
