// 2026-12-10 作業員L2代目: AIX【物件確認した】→物件について の広げ（aix-check-about.ts）の試験
// 実行: npx tsx app/lib/__tests__/aix-check-about.test.ts
// 書き写しは本番の image_read_ledgers の実物の行（物件の資料・個人の情報なし）
import {
  aboutizeText, aboutizeOutput, propertyAboutFacts, splitMonthPeriod, moveInTimingKind, aboutMoveInTemplate, aboutMoveInInputError, aboutMoveInInfo,
  ABOUT_PATTERNS, ABOUT_VIA_PATTERNS, aboutLabelOf,
} from "../aix-check-about";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, got?: unknown) => { if (cond) pass++; else { fail++; console.error("✕", name, got === undefined ? "" : JSON.stringify(got)); } };

// 選び肢
ok("前からの2つも入る", ABOUT_PATTERNS.has("room_vacancies") && ABOUT_PATTERNS.has("sent_equipment"));
ok("check_via を送るのは管理会社の型を使う物だけ", !ABOUT_VIA_PATTERNS.has("room_vacancies") && !ABOUT_VIA_PATTERNS.has("sent_equipment") && ABOUT_VIA_PATTERNS.has("about_move_in") && ABOUT_VIA_PATTERNS.has("mgmt_pet"));
ok("見出し", aboutLabelOf("about_move_in") === "入居日について" && aboutLabelOf("mgmt_guarantor") === "保証会社");

// 型の文の管理会社を外す（実際の型の行）
ok("ペットの型", aboutizeText("[物件名]のペット飼育について管理会社へ確認させて頂きました！！") === "[物件名]のペット飼育について確認させて頂きました！！");
ok("二人入居の型", aboutizeText("[物件名]に二人入居可能か管理会社に確認させて頂きましたところ") === "[物件名]に二人入居可能か確認させて頂きましたところ");
ok("ライフラインの型", aboutizeText("[物件名]のライフラインにつきまして管理会社に確認させて頂きましたところ、特に指定はございませんでした😊！！") === "[物件名]のライフラインにつきまして確認させて頂きましたところ、特に指定はございませんでした😊！！");
ok("指示の頭", aboutizeText("管理会社にペット飼育を確認した結果をお客様に報告する") === "物件のペット飼育を確認した結果をお客様に報告する");
ok("交渉", aboutizeText("[物件名]の初期費用について管理会社へ交渉させて頂きました！！") === "[物件名]の初期費用について交渉させて頂きました！！");
ok("管理会社の名前の答えは触らない", aboutizeText("こちら管理会社は[管理会社名]という管理会社となります！！") === "こちら管理会社は[管理会社名]という管理会社となります！！");

// 出口
const o1 = aboutizeOutput("こんにちは！！\nメゾン北の駐車場について管理会社へ確認させて頂きました！！\n空きが1台ございます😊！！");
ok("出口: 管理会社へを外す", o1.text === "こんにちは！！\nメゾン北の駐車場について確認させて頂きました！！\n空きが1台ございます😊！！" && o1.fixed === 1 && o1.left === 0, o1);
const o2 = aboutizeOutput("管理会社からの回答となります");
ok("出口: 確認・交渉の前でない物は外さず数える", o2.text === "管理会社からの回答となります" && o2.fixed === 0 && o2.left === 1, o2);
ok("出口: 何も無ければそのまま", aboutizeOutput("確認させて頂きました！！").fixed === 0);

// 資料の書き写しから
const t1 = "現況: 空き\n入居可能時期: 相談\n解約予告: －\n駐車場: 空きあり 1台 敷地内\n駐車場代: －\n保証会社: 利用必須,エポス,個人初回20%\n設備: 水道公営,ペット相談,二人入居可";
const f1 = propertyAboutFacts(t1);
ok("現況 空き→空室・相談", f1.status === "空室" && f1.moveInTiming === "相談", f1);
ok("駐車場 空きあり", f1.parking?.availability === "あり" && f1.parking?.vacancy === "空きあり", f1.parking);
ok("保証会社 エポス", f1.guarantor === "エポス");
ok("ペット相談・二人入居可", f1.pet?.policy === "相談可" && f1.twoPerson === "可能", f1);

const f2 = propertyAboutFacts("現況/入居時期: 空室 / 相談\n駐車場: 敷地内駐車場／空き1台／11,000円\n条件: 【条件】ペット相談（犬・猫可）・保証会社利用必須\n・保証会社：保証会社利用必須 全保連 【初回保証料】総賃料の40%");
ok("1行に2つ", f2.status === "空室" && f2.moveInTiming === "相談", f2);
ok("駐車場の料金", f2.parking?.fee === "11,000円" && f2.parking?.vacancy === "空きあり", f2.parking);
ok("保証会社 全保連", f2.guarantor === "全保連");

const f3 = propertyAboutFacts("入居予定日: 1月下旬頃（12月末日退去予定）\n駐車場: 無\n備考: 2人入居／法人／SOHO可・ペット飼育不可・全保連 初回50%\nペット飼育不可");
ok("入居予定日の中の退去予定", f3.status === "退去予定" && f3.vacateDate === "12月末日" && f3.moveInTiming === "1月下旬頃", f3);
ok("駐車場 無→なし", f3.parking?.availability === "なし", f3.parking);
ok("ペット不可", f3.pet?.policy === "不可", f3.pet);

const f4 = propertyAboutFacts("現況/入居時期: 退去予定 / 2026年11月上旬\n駐車場: 敷地内駐車場／空きなし\n条件: 【条件】単身者限定・保証会社利用必須\n株式会社スマートクレジット（プランS）");
ok("退去予定・年月", f4.status === "退去予定" && f4.moveInTiming === "2026年11月上旬", f4);
ok("空きなし・単身者限定", f4.parking?.vacancy === "空きなし" && f4.twoPerson === "不可", f4);

const f5 = propertyAboutFacts("現況: 居住中\n入居可能時期: 相談\n駐車場: なし\n保証会社: －");
ok("居住中・保証会社なし", f5.status === "居住中" && f5.guarantor === null && f5.parking?.availability === "なし", f5);

const f6 = propertyAboutFacts("現況: －\n入居可能時期: －\n駐車場: －");
ok("空の欄は読まない", f6.status === null && f6.moveInTiming === null && f6.parking === null, f6);

const f7 = propertyAboutFacts("現況: 空き\n入居可能時期: 2026/12/16");
ok("日付", f7.moveInTiming === "2026/12/16", f7);

const rows = "号室: 103 / 申込: / 間取り: 1K / 現況: 空き / 備考: 即入居可\n号室: 102 / 申込: New!! / 間取り: 1DK / 現況: 空き / 備考: 12/7内装完了予定\nペット: 猫1匹のみ可（飼育時は共益費3,000円UP） 犬不可";
const f8 = propertyAboutFacts(rows, "103");
ok("部屋の一覧の行", f8.status === "空室" && f8.moveInTiming === "即入居可", f8);
ok("ペット: 可（条件）", f8.pet?.policy === "可" && f8.pet?.condition === "猫1匹のみ可(飼育時は共益費3,000円UP) 犬不可", f8.pet);
ok("ペット: 可 だけの値は条件なし", propertyAboutFacts("ペット: 可").pet?.condition === null, propertyAboutFacts("ペット: 可").pet);
ok("部屋の一覧 102 の内装完了予定は入居の日にしない", propertyAboutFacts(rows, "102").moveInTiming === null, propertyAboutFacts(rows, "102"));
ok("退去日: 空室 の行は退去予定日にしない", propertyAboutFacts("退去日: 空室\n入居日: 即入居").vacateDate === null && propertyAboutFacts("退去日: 空室\n入居日: 即入居").moveInTiming === "即入居可");

// 入居可能時期を月・旬へ
ok("2026年12月下旬", JSON.stringify(splitMonthPeriod("2026年12月下旬")) === JSON.stringify({ month: "12月", period: "下旬" }));
ok("2026/12/16→中旬", JSON.stringify(splitMonthPeriod("2026/12/16")) === JSON.stringify({ month: "12月", period: "中旬" }));
ok("相談は分けない", splitMonthPeriod("相談") === null && splitMonthPeriod(null) === null);

// 入居日について の型
ok("種類", moveInTimingKind("即入居可") === "now" && moveInTimingKind("相談") === "consult" && moveInTimingKind("2026年12月下旬") === "date");
const g = { apply: "申込の文", viewing: "内覧の文" };
const tp1 = aboutMoveInTemplate({ status: "空室", vacateDate: null, moveInTiming: "即入居可" }, g);
ok("空室・即入", tp1.format.includes("現在空室となっております！！") && tp1.format.includes("すぐにご入居頂けます") && !tp1.format.includes("管理会社"));
const tp2 = aboutMoveInTemplate({ status: "居住中", vacateDate: "12月20日", moveInTiming: "2026年12月下旬" }, g);
ok("居住中・退去日・日付", tp2.format.includes("[退去予定日]退去予定") && tp2.format.includes("最短で[入居可能時期]から"));
ok("型の指示に管理会社と書かない決まり", tp2.rules.includes("「管理会社」という言葉は書かない"));
ok("入力の誤り", aboutMoveInInputError({ propertyName: "A", status: null, moveInTiming: "相談" }) !== null && aboutMoveInInputError({ propertyName: "A", status: "空室", moveInTiming: "即入居可" }) === null);
ok("材料の文", aboutMoveInInfo({ propertyName: "メゾン北", roomNo: "302", status: "居住中", vacateDate: "12月20日", moveInTiming: "2026年12月下旬", guidance: "内覧" }) === "物件名: メゾン北302号室\n現況: 居住中\n退去予定日: 12月20日\n入居可能時期: 2026年12月下旬\n誘導タイプ: 内覧誘導");

// 2026-12-10 作業員D: ライフラインの指定（本番の資料の行の形・水道局指定業者は工事の業者なので読まない・都市ガスの字だけでは決めない）
ok("ライフライン: ガス会社指定業者＋会社名", JSON.stringify(propertyAboutFacts("ガス会社指定業者（株）見本ガス").lifeline) === JSON.stringify({ designation: "指定あり", contacts: ["(株)見本ガス"] }), propertyAboutFacts("ガス会社指定業者（株）見本ガス").lifeline);
ok("ライフライン: プロパン＋会社名＋電話", propertyAboutFacts("備考: <プロパンガス> 株式会社見本エナジー:06-0000-0000").lifeline?.contacts[0] === "株式会社見本エナジー 06-0000-0000");
ok("ライフライン: 指定業者と契約（会社名なし）", JSON.stringify(propertyAboutFacts("備考: 電気・ガスは指定業者と契約いただきます").lifeline) === JSON.stringify({ designation: "指定あり", contacts: [] }));
ok("ライフライン: 水道局指定業者は読まない", propertyAboutFacts("水道局指定業者（株）見本").lifeline === null);
ok("ライフライン: 都市ガス・公営水道の字だけ→空", propertyAboutFacts("共用部: 公営水道・公共下水・都市ガス\n設備: 2口ガスコンロ").lifeline === null);
ok("ライフライン: 指定なしと書いてある時だけ指定なし", propertyAboutFacts("ライフライン: 指定なし").lifeline?.designation === "指定なし");

console.log(`aix-check-about: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
