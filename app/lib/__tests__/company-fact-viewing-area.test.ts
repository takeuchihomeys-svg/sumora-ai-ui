// 実行: npx tsx app/lib/__tests__/company-fact-viewing-area.test.ts（決定論・LLM/DB なし・文は作った物）
// 2026-12-02 作業員A（竹内さんの決め 12/01 23:50）: 内覧の対象エリア（大阪府の外は対象外・尼崎と三ノ宮は可）
import { isOutOfAreaViewingAsk, matchCompanyFacts, buildCompanyFactsNote, outOfAreaInTexts } from "../company-facts";
import { STAGED_COMPANY_FACTS } from "../company-facts-staged";
let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) { pass++; console.log("  OK ", name); } else { fail++; console.log("  NG ", name); } };
const ON = new Set(["COMPANY_FACT_VIEWING_AREA"]);
t("府外（神戸市）の内見の問いに当たる", isOutOfAreaViewingAsk("神戸市のこちらのお部屋、内見できますか？"));
t("京都・奈良も当たる", isOutOfAreaViewingAsk("京都のお部屋は見学できますか") && isOutOfAreaViewingAsk("奈良の物件も内覧可能ですか？"));
t("尼崎は内覧できる＝当てない", !isOutOfAreaViewingAsk("尼崎のお部屋内見できますか？"));
t("三ノ宮・三宮は内覧できる＝当てない", !isOutOfAreaViewingAsk("神戸の三ノ宮のお部屋、内覧できますか") && !isOutOfAreaViewingAsk("三宮の物件見学できますか"));
t("所在地が書いていない内覧の問いは当てない（決めつけない）", !isOutOfAreaViewingAsk("こちらのお部屋内見できますか？"));
t("大阪府内は当てない", !isOutOfAreaViewingAsk("梅田のお部屋内覧できますか"));
t("路線の名前（JR神戸線・阪急京都線）は所在地でない", !isOutOfAreaViewingAsk("JR神戸線の塚本駅のお部屋、内見できますか") && !isOutOfAreaViewingAsk("阪急京都線沿いで内覧したいです"));
t("内覧を聞いていない府外の話は当てない", !isOutOfAreaViewingAsk("神戸に職場があります"));
t("段階の名簿に入っている", (STAGED_COMPANY_FACTS as readonly string[]).includes("COMPANY_FACT_VIEWING_AREA"));
t("既定 off（段階が無い）では渡さない", !matchCompanyFacts("神戸市のお部屋内見できますか？").some((f) => f.id === "viewing_area"));
t("on なら渡す・1行に尼崎と三ノ宮が入る", matchCompanyFacts("神戸市のお部屋内見できますか？", { enabledStaged: ON }).some((f) => f.id === "viewing_area") && /尼崎と三ノ宮/.test(buildCompanyFactsNote("神戸市のお部屋内見できますか？", { enabledStaged: ON })));
t("前の通に府外の所在地: 地名の無い内覧の問いにも当てる（元の事例の形）", matchCompanyFacts("こちらのお部屋内見できますか？", { enabledStaged: ON, viewingOutOfAreaContext: true }).some((f) => f.id === "viewing_area"));
t("前の通に所在地が無ければ地名の無い問いには当てない", !matchCompanyFacts("こちらのお部屋内見できますか？", { enabledStaged: ON, viewingOutOfAreaContext: false }).some((f) => f.id === "viewing_area"));
t("前の通の所在地: 神戸市はあり・三ノ宮や尼崎だけ・JR神戸線は無し", outOfAreaInTexts(["神戸市中央区の物件です"]) && !outOfAreaInTexts(["三ノ宮駅から徒歩5分"]) && !outOfAreaInTexts(["尼崎市の物件"]) && !outOfAreaInTexts(["JR神戸線 塚本駅"]));
t("文脈ありでも内覧を聞いていない通には当てない", !matchCompanyFacts("ありがとうございます", { enabledStaged: ON, viewingOutOfAreaContext: true }).some((f) => f.id === "viewing_area"));
t("路線の区間の括弧（JR神戸線(大阪～神戸) 塚本駅）は所在地でない（作業員C の照らし・q045）", !outOfAreaInTexts(["JR神戸線(大阪～神戸) 塚本駅 徒歩5分"]) && !outOfAreaInTexts(["JR神戸線(大阪〜神戸)塚本駅"]) && outOfAreaInTexts(["神戸市中央区 JR神戸線(大阪～神戸) 三ノ宮駅 ではない物件"].map((x) => x.replace("三ノ宮駅 ではない物件", "元町駅"))));
// 2026-12-24 W1（統括役 12/24・KB 246945a7）: 移動の文・住む所の文・申込の書類・中川西・免許の行は所在地でない（段 all＝本番の全部の会話に効く）
t("移動の文（福岡を出て新大阪へ向かう）の内覧の問いは当てない", !isOutOfAreaViewingAsk("これから福岡の事務所を出まして、博多から2時間半かかります。内見よろしくお願いします") && !isOutOfAreaViewingAsk("京都から新幹線で伺います。内覧の時間に間に合いそうです"));
t("住む所の文（神戸在住）の内覧の問いは当てない", !isOutOfAreaViewingAsk("神戸在住ですが、梅田のお部屋内見できますか？") && !isOutOfAreaViewingAsk("奈良に住んでいます。難波のお部屋を見学したいです"));
t("前の通の移動の文は所在地に数えない（時刻の形も）", !outOfAreaInTexts(["本日福岡を出まして、博多から新大阪まで2時間半かかります", "新大阪着で向かいます"]) && !outOfAreaInTexts(["博多10:00-新大阪着12:30で伺います"]) && !outOfAreaInTexts(["京都に住んでいます"]));
t("移動の文と並んでも物件の行の府外は数える（行ごとに見る）", outOfAreaInTexts(["京都から新幹線で伺います\n神戸市中央区の物件です"]));
t("物件の行の『新幹線』（JR山陽新幹線 新神戸駅）は外さない", outOfAreaInTexts(["JR山陽新幹線 新神戸駅 徒歩5分 神戸市中央区"]));
t("申込の書類（欄の名前が2つ以上）の住所は数えない", !outOfAreaInTexts(["お申込書\n申込者氏名：〇〇\n現住所：京都府京都市〇〇\n緊急連絡先：〇〇"]) && !outOfAreaInTexts(["勤務先所在地：奈良県奈良市〇〇\n年収：〇〇万円"]));
t("条件の用紙の欄が1つ（保証人なし）なら希望エリアの府外は数える", outOfAreaInTexts(["希望エリア：京都市\n保証人：なし"]));
t("大阪市生野区の中川西は府外でない・川西市は府外", !outOfAreaInTexts(["中川西の一戸建て、募集中です"]) && !isOutOfAreaViewingAsk("中川西のお部屋内見できますか") && outOfAreaInTexts(["川西市の物件です"]));
t("不動産会社の免許の行（大阪府知事(1)第000000号）の地名は数えない・物件の行は数える", !outOfAreaInTexts(["〇〇住宅 大津・大阪府知事(1)第000000号"]) && outOfAreaInTexts(["滋賀県大津市の物件です"]));
t("元の形は残る: 神戸市の内見の問い・前の通の神戸市の所在地＋地名の無い内覧の問い", isOutOfAreaViewingAsk("神戸市のお部屋内見できますか？") && outOfAreaInTexts(["神戸市中央区の物件です"]) && matchCompanyFacts("こちらのお部屋内見できますか？", { enabledStaged: ON, viewingOutOfAreaContext: outOfAreaInTexts(["神戸市中央区の物件です"]) }).some((f) => f.id === "viewing_area"));
t("移動の文だけの前の通では地名の無い内覧の問いに当てない（2cb0feb7 11/24 の形）", !matchCompanyFacts("内見よろしくお願いします", { enabledStaged: ON, viewingOutOfAreaContext: outOfAreaInTexts(["これから福岡の事務所出まして、新大阪着で向かいます"]) }).some((f) => f.id === "viewing_area"));
console.log(`company-fact-viewing-area: ${pass} pass / ${fail} fail`);
if (fail) process.exitCode = 1;
