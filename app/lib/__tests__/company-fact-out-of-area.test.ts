// 実行: npx tsx app/lib/__tests__/company-fact-out-of-area.test.ts（決定論・LLM/DB なし）
// 2026-12-15 作業員W2（竹内さんの決め 12/15 92b034a2・a70e61e9）: ①府外の網を46都道府県に（COMPANY_FACT_AREA_ALL_PREFS・=off で戻る）
//   ②関西の外（他県）のお部屋の答えの形（COMPANY_FACT_OUT_OF_AREA_INTRO・既定 off）。お客様の文は形だけ借りた作った文（名前なし）
import { isOutOfAreaViewingAsk, outOfAreaInTexts, matchCompanyFacts, buildCompanyFactsNote, isFarAreaRoomAsk, isFarAreaViewingAsk, farAreaInTexts, FAR_AREA_SRC, KANSAI_OUTSIDE_OSAKA_SRC, companyFactAreaAllPrefsOn } from "../company-facts";
import { STAGED_COMPANY_FACTS } from "../company-facts-staged";
import { STAGED_SWITCHES } from "../switch-stage";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, extra?: unknown) => { if (ok) pass++; else { fail++; console.log("  NG ", name, extra !== undefined ? JSON.stringify(extra) : ""); } };

// ── ① 46都道府県（大阪を除く）がどれも網に当たる ──
const PREFS = ["北海道", "青森県", "岩手県", "宮城県", "秋田県", "山形県", "福島県", "茨城県", "栃木県", "群馬県", "埼玉県", "千葉県", "東京都", "神奈川県",
  "新潟県", "富山県", "石川県", "福井県", "山梨県", "長野県", "岐阜県", "静岡県", "愛知県", "三重県", "滋賀県", "京都府", "兵庫県", "奈良県", "和歌山県",
  "鳥取県", "島根県", "岡山県", "広島県", "山口県", "徳島県", "香川県", "愛媛県", "高知県", "福岡県", "佐賀県", "長崎県", "熊本県", "大分県", "宮崎県", "鹿児島県", "沖縄県"];
t("都道府県は大阪を除いて46", PREFS.length === 46 && !PREFS.includes("大阪府"));
const missPref = PREFS.filter((p) => !outOfAreaInTexts([`${p}〇〇市の物件です`]));
t("46都道府県どれも府外として当たる", missPref.length === 0, missPref);
const missView = PREFS.filter((p) => !isOutOfAreaViewingAsk(`${p}のお部屋、内見できますか？`));
t("46都道府県どれも府外の内覧の問いに当たる", missView.length === 0, missView);
// 元の事例 af78236a（12/11）: 愛媛県松山市の物件
t("愛媛県松山市（元の事例）", outOfAreaInTexts(["メゾン〇〇／愛媛県松山市西長戸町000／築37年 / 4階"]));
t("主な市（札幌・仙台・横浜・名古屋・広島・松山市・博多・那覇）", ["札幌", "仙台", "横浜", "名古屋", "広島", "松山市", "博多", "那覇"].every((c) => outOfAreaInTexts([`${c}の物件`])));
// 大阪府内・名字と重ならない（誤当たり 0）
const OSAKA_OK = ["大阪市福島区の物件です", "JR東西線 新福島駅 徒歩5分", "河内長野市のお部屋", "泉大津市の物件", "茨木市のお部屋", "松原市の物件", "枚方市岡山手町",
  "千葉さんへのご連絡", "山口様のご希望", "石川さん", "宮崎さんのお部屋", "長崎さん", "熊本さん", "大分前にお送りした物件", "高知さん", "佐賀さん",
  "梅田のお部屋", "富田林市の物件", "岸和田市", "柏原市の物件", "長野さん", "秋田さん", "松山さんのお部屋", "金沢さん", "福井さん", "香川さん", "徳島さん", "鳥取さん", "宇都宮さん", "岡山さん", "山形さん", "青森さん", "栃木さん", "山梨さん"];
const fp = OSAKA_OK.filter((s) => outOfAreaInTexts([s]));
t("大阪府内の地名・名字には当たらない", fp.length === 0, fp);
t("尼崎・三ノ宮は今のまま当てない", !isOutOfAreaViewingAsk("尼崎のお部屋内見できますか？") && !outOfAreaInTexts(["三ノ宮駅徒歩5分"]));
t("JR神戸線・阪急京都線は今のまま所在地でない", !outOfAreaInTexts(["JR神戸線の塚本駅"]) && !outOfAreaInTexts(["阪急京都線 南方駅"]));
t("戻す: COMPANY_FACT_AREA_ALL_PREFS=off で前の表（愛媛は当たらない）", (() => { process.env.COMPANY_FACT_AREA_ALL_PREFS = "off"; const r = !outOfAreaInTexts(["愛媛県松山市"]) && outOfAreaInTexts(["神戸市"]); delete process.env.COMPANY_FACT_AREA_ALL_PREFS; return r; })());
t("既定 on", companyFactAreaAllPrefsOn({}) && !companyFactAreaAllPrefsOn({ COMPANY_FACT_AREA_ALL_PREFS: "off" }));
t("関西の府県は FAR に入れない（京都・兵庫・奈良・滋賀・和歌山は審査通過後にご案内の決まりのまま）", !new RegExp(FAR_AREA_SRC).test("京都 兵庫 奈良 滋賀 和歌山 神戸") && new RegExp(KANSAI_OUTSIDE_OSAKA_SRC).test("京都"));

// ── ② 関西の外（他県）のお部屋の答えの形 ──
t("他県の地名＋のお部屋（紹介できますか）", isFarAreaRoomAsk("福岡のお部屋も紹介してもらえますか？"));
t("愛媛でお部屋を探せますか", isFarAreaRoomAsk("愛媛で部屋探してもらうことはできますか"));
t("他県・県外・関西以外のお部屋", isFarAreaRoomAsk("他県の物件も扱っていますか？") && isFarAreaRoomAsk("関西以外のお部屋も探せますか") && isFarAreaRoomAsk("県外の賃貸も紹介できますか"));
t("他県から大阪へ引越す人には当てない（ほとんどのお客様）", !isFarAreaRoomAsk("東京から大阪に引っ越すので大阪のお部屋を探しています") && !isFarAreaRoomAsk("福岡在住ですが大阪の物件を探しています"));
t("関西（京都・神戸）は当てない（内覧の対象エリアの事実の受け持ち）", !isFarAreaRoomAsk("京都のお部屋も紹介できますか") && !isFarAreaRoomAsk("神戸の物件も探せますか"));
t("大阪のお部屋は当てない", !isFarAreaRoomAsk("梅田のお部屋を探しています"));
t("他県の地名のある内覧の問い", isFarAreaViewingAsk("松山市のお部屋は内見できますか？") && !isFarAreaViewingAsk("京都のお部屋は内見できますか？"));
t("前の通の他県の所在地（元の事例の形）", farAreaInTexts(["セントラル〇〇／愛媛県松山市〇〇町／2LDK"]) && !farAreaInTexts(["兵庫県神戸市の物件"]));
t("段階の名簿・スイッチの名簿に入っている", (STAGED_COMPANY_FACTS as readonly string[]).includes("COMPANY_FACT_OUT_OF_AREA_INTRO") && (STAGED_SWITCHES as ReadonlyArray<{ name: string }>).some((s) => s.name === "COMPANY_FACT_OUT_OF_AREA_INTRO"));
const ON = new Set(["COMPANY_FACT_OUT_OF_AREA_INTRO", "COMPANY_FACT_VIEWING_AREA"]);
t("既定 off（段階が無い）では渡さない", !matchCompanyFacts("福岡のお部屋も紹介してもらえますか？").some((f) => f.id === "out_of_area_intro"));
const note = buildCompanyFactsNote("福岡のお部屋も紹介してもらえますか？", { enabledStaged: ON });
t("on なら1行: 紹介できる・地場の仲介業者・申込は全国対応・関西のみと断らない", /紹介はできる/.test(note) && /地場の不動産仲介業者/.test(note) && /全国対応/.test(note) && /関西エリアのみ/.test(note), note.slice(0, 200));
t("元の事例 af78236a: 地名の無い「内見したいです」＋前の通に愛媛 → 他県の形と内覧の対象エリアの両方", (() => {
  const hits = matchCompanyFacts("セントラル〇〇内見したいです", { enabledStaged: ON, farAreaContext: true, viewingOutOfAreaContext: true }).map((f) => f.id);
  return hits.includes("out_of_area_intro") && hits.includes("viewing_area");
})());
t("文脈なしの地名の無い内覧の問いには当てない", !matchCompanyFacts("こちらのお部屋内見できますか？", { enabledStaged: ON, farAreaContext: false }).some((f) => f.id === "out_of_area_intro"));
t("文脈ありでも内覧・お部屋を聞いていない通には当てない", !matchCompanyFacts("そうなんですね！", { enabledStaged: ON, farAreaContext: true }).some((f) => f.id === "out_of_area_intro"));
t("関西（神戸）の内覧の問いは内覧の対象エリアだけ（他県の形は出さない）", (() => { const ids = matchCompanyFacts("神戸市のお部屋内見できますか？", { enabledStaged: ON }).map((f) => f.id); return ids.includes("viewing_area") && !ids.includes("out_of_area_intro"); })());


// ── ③ 2026-12-24 W1（統括役 12/24・決め 92b034a2 の元の文・見分けの精度）──
// 決めの元の文（ed7695c5 12/13・お客様の文そのまま・名前や個人の値は入っていない）。前の網は地名と「物件」が別の文で拾わなかった
const SOURCE_1213 = "お世話になっております。\nご紹介いただける物件についてですが、関西のみでしょうか？\n福岡県は可能ですか？";
t("元の文（関西のみ？＋福岡県は可能？）を他県のお部屋の問いに拾う", isFarAreaRoomAsk(SOURCE_1213));
t("元の文に段が on なら他県の形の事実が付く", matchCompanyFacts(SOURCE_1213, { enabledStaged: ON }).some((f) => f.id === "out_of_area_intro"));
t("他県＋は／も＋対応・紹介・探せる", isFarAreaRoomAsk("静岡も対応していますか？") && isFarAreaRoomAsk("東京都はご紹介可能でしょうか") && isFarAreaRoomAsk("名古屋の物件も探せますか"));
t("大阪だけ？＋同じ1通に他県の地名", isFarAreaRoomAsk("大阪だけですか？\n広島のお部屋もお願いしたいです"));
t("他県への転居（その県のお部屋を探す人）", isFarAreaRoomAsk("来年2月頃に静岡への転居を予定しております。\nこちらの初期費用教えていただけますでしょうか？"));
t("関西のみ？だけで他県の地名が無い通には当てない", !isFarAreaRoomAsk("ご紹介いただけるのは関西のみでしょうか？") && !isFarAreaRoomAsk("大阪だけですか？"));
t("他県＋は／もの後が審査・申込・契約の話には当てない（住む所の話）", !isFarAreaRoomAsk("東京は審査可能ですか？") && !isFarAreaRoomAsk("福岡も申込できますか") && !isFarAreaRoomAsk("東京からでも申込できますか？"));
t("他県に住んでいて大阪のお部屋の対応を聞く人には当てない", !isFarAreaRoomAsk("福岡在住ですが大阪のお部屋は対応できますか？"));
t("関西（京都）は今のまま当てない（内覧の対象エリアの事実の受け持ち）", !isFarAreaRoomAsk("京都も対応していますか？"));
// 移動の文（2cb0feb7 11/13・11/24 の形を借りた作った文・物件の名前と時刻は替えた）: 他県は出発の所で、大阪の内覧に来る人
const TRAVEL = ["これから福岡の事務所出まして\n博多10:00-新大阪着12:30で\n向かいます。\n〇〇から内覧先でもいいですか？", "福岡から向かわさせ頂きます。\n事前に内覧させて頂ける物件何点か送って頂ければと思います。", "博多から2時間半かかりますので内見は午後でお願いします"];
t("移動の文は他県の内覧の問いに当てない", TRAVEL.every((x) => !isFarAreaViewingAsk(x)), TRAVEL.filter((x) => isFarAreaViewingAsk(x)));
t("移動の文は他県のお部屋の問いにも当てない", TRAVEL.every((x) => !isFarAreaRoomAsk(x)));
t("移動の文は前の通の他県の所在地に数えない（その後の地名の無い内覧の問いに他県の形を付けない）", !farAreaInTexts(TRAVEL) && !matchCompanyFacts("〇〇桜川 11/18内覧させて頂ければ有難いです。", { enabledStaged: ON, farAreaContext: farAreaInTexts(TRAVEL) }).some((f) => f.id === "out_of_area_intro"));
t("移動の行と物件の所在地の行が同じ通: 所在地の行で数える（行ごと）", farAreaInTexts(["福岡から向かいます。\nセントラル〇〇／愛媛県松山市〇〇町／2LDK"]));
// 申込の書類（43e1cbb5 11/28 の形を借りた作った文・値は替えた）: 欄の名前と住所が別の行
const FORM = "・勤務先名 〇〇\n・勤務先所在地\n〒000-0000\n岐阜県〇〇郡〇〇町0-0\n・勤続年数 3年\n・年収 300万";
t("申込の書類の勤務先の住所は前の通の他県の所在地に数えない", !farAreaInTexts([FORM]));
t("前のまま: 物件の所在地の通は数える", farAreaInTexts(["メゾン〇〇／愛媛県松山市西長戸町000／築37年 / 4階"]) && farAreaInTexts(["物件の所在地: 静岡県静岡市葵区〇〇"]));

// 2026-12-24 W1（統括役 12/24・KB 246945a7）: 内覧の対象エリアと同じ網に揃えた時の他県の側の守り
t("条件の用紙の欄が1つ（保証人なし）なら希望の他県は数える（申込の書類は欄2つ以上）", farAreaInTexts(["希望エリア：福岡市\n保証人：なし"]) && !farAreaInTexts(["現住所：福岡県福岡市〇〇\n緊急連絡先：〇〇"]));
t("物件の行の『新幹線』（JR山陽新幹線 博多駅）は外さない・地名に付いた移動の行は外す", farAreaInTexts(["JR山陽新幹線 博多駅 徒歩5分 福岡市博多区〇〇"]) && !farAreaInTexts(["博多から新幹線で伺います"]));
t("免許の行（〇〇県知事(1)第000000号）の地名は他県の所在地に数えない", !farAreaInTexts(["〇〇住宅・静岡県知事(1)第000000号"]) && farAreaInTexts(["物件の所在地: 静岡県静岡市葵区〇〇"]));
console.log(`company-fact-out-of-area: ${pass} pass / ${fail} fail`);
if (fail) process.exitCode = 1;
