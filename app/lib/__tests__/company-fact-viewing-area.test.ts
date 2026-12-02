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
console.log(`company-fact-viewing-area: ${pass} pass / ${fail} fail`);
if (fail) process.exitCode = 1;
