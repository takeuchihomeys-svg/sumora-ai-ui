// app/lib/__tests__/aix-picker-move-1219.test.ts — 2026-12-19 作業員W1 AIX_PICKER_MOVE_1219（竹内さんの決め 8ede0717・187445ce）
//   実行: npx tsx app/lib/__tests__/aix-picker-move-1219.test.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { aixPickerMove1219On, mgmtMenuVisible, koshoWhoVisible, aboutOtherChoicesFor, aboutPatternHas, nearbyParkingPath, vacancyTopicCheckPattern } from "../aix-picker-move-1219";
import { ABOUT_OTHER_CHOICES, ABOUT_PATTERNS, ABOUT_VIA_PATTERNS } from "../aix-check-about";
import { pickerSourceOf } from "../check-source";
import { propertyCheckKindFor } from "../aix-taxonomy";
import { checkResultPickOf } from "../check-result-offer";
import { BRAIN_CHECK_PATTERN_VALUES } from "../brain-check-pattern";
import { CLIENT_STAGE_SWITCHES } from "../client-stages";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`); } };
const withEnv = <T>(v: string | undefined, f: () => T): T => { const o = process.env.AIX_PICKER_MOVE_1219; if (v == null) delete process.env.AIX_PICKER_MOVE_1219; else process.env.AIX_PICKER_MOVE_1219 = v; try { return f(); } finally { if (o == null) delete process.env.AIX_PICKER_MOVE_1219; else process.env.AIX_PICKER_MOVE_1219 = o; } };
const src = (p: string) => readFileSync(join(__dirname, "..", p), "utf8");

t("既定 off", aixPickerMove1219On({}) === false);
t("env on で on", aixPickerMove1219On({ AIX_PICKER_MOVE_1219: "on" }) === true);
t("名簿にある（既定 off）", /name: "AIX_PICKER_MOVE_1219", defaultStage: \{ kind: "off" \}/.test(src("switch-stage.ts")));
// 2026-12-25 #1664: 名簿の最後とは限らない（PICKER_SUGGEST_PROMISE を後ろに足した）＝名簿の中身で見る
t("画面の段の名簿にある", CLIENT_STAGE_SWITCHES.includes("AIX_PICKER_MOVE_1219"));
t("画面から読まれる部品は switch-stage を import しない", !/from "\.\/switch-stage"/.test(src("aix-picker-move-1219.ts")) && /from "\.\/staged-global"/.test(src("aix-picker-move-1219.ts")));

// ① 管理会社に確認した→募集状況について
t("off は 募集状況について を出す", mgmtMenuVisible("mgmt_availability", false) === true);
t("on は 募集状況について を外す", mgmtMenuVisible("mgmt_availability", true) === false);
t("on でも他の管理会社のピッカーは出す", mgmtMenuVisible("vacate_date", true) && mgmtMenuVisible("mgmt_move_in", true) && mgmtMenuVisible("mgmt_parking", true));
t("on は話題『募集状況』で 管理会社→募集状況 を開かない", vacancyTopicCheckPattern(true) === null && vacancyTopicCheckPattern(false) === "mgmt_availability");
t("確かめた結果の話題: off は今まで通り mgmt_availability", withEnv(undefined, () => checkResultPickOf(["募集状況確認させて頂きます"]))?.checkPattern === "mgmt_availability");
t("確かめた結果の話題: on はピッカー無し", withEnv("on", () => checkResultPickOf(["募集状況確認させて頂きます"]))?.checkPattern === null);

// ② 近隣の月極駐車場
t("off は 誰に確認したか に 近隣の月極駐車場 を出す", koshoWhoVisible("nearby_parking", false) === true);
t("on は 誰に確認したか から外す", koshoWhoVisible("nearby_parking", true) === false && koshoWhoVisible("mgmt", true) && koshoWhoVisible("owner", true));
t("off は 物件について の選び肢が今まで通り", aboutOtherChoicesFor(ABOUT_OTHER_CHOICES, false).length === ABOUT_OTHER_CHOICES.length);
const onChoices = aboutOtherChoicesFor(ABOUT_OTHER_CHOICES, true);
t("on は その他物件の事 の最後に 近くの月極駐車場", onChoices.length === ABOUT_OTHER_CHOICES.length + 1 && onChoices.at(-1)?.key === "nearby_parking" && onChoices.at(-1)?.label === "近くの月極駐車場");
t("on は 物件について から nearby_parking を選べる・off は選べない", aboutPatternHas(ABOUT_PATTERNS, "nearby_parking", true) && !aboutPatternHas(ABOUT_PATTERNS, "nearby_parking", false));
t("nearby_parking は check_via=about にしない（送る文の型は今まで通り）", !ABOUT_VIA_PATTERNS.has("nearby_parking"));
t("言葉: off は 確認した（条件・交渉）→近隣の月極駐車場を確認した", nearbyParkingPath(false) === "確認した（条件・交渉）→近隣の月極駐車場を確認した");
t("出所の表: off は今の言葉", withEnv(undefined, () => pickerSourceOf("nearby_parking"))?.path === nearbyParkingPath(false));
t("出所の表: on は 物件確認した→物件について→近くの月極駐車場", withEnv("on", () => pickerSourceOf("nearby_parking"))?.path === "物件確認した→物件について→近くの月極駐車場");
t("出所の表: 物件について から開いても nearby_parking は 資料（about:other にしない）", withEnv("on", () => pickerSourceOf("nearby_parking", "about"))?.source === "document");
t("ボタンの名前: off は 確認した（条件・交渉）", withEnv(undefined, () => propertyCheckKindFor("nearby_parking"))?.ui_button === "確認した（条件・交渉）");
const onKind = withEnv("on", () => propertyCheckKindFor("nearby_parking"));
t("ボタンの名前: on は 物件について", onKind?.ui_button === "物件について" && /近くの月極駐車場/.test(onKind?.note ?? ""));

// 入居日確認した（move_in_date）と 募集状況について はブレインの出せる値に無い
t("ブレインは 入居日確認した・管理会社→募集状況 を選べない", !(BRAIN_CHECK_PATTERN_VALUES as readonly string[]).includes("move_in_date") && !(BRAIN_CHECK_PATTERN_VALUES as readonly string[]).includes("mgmt_availability"));
t("出所の表: 入居日確認した は使わない", pickerSourceOf("move_in_date")?.source === "unused" && pickerSourceOf("mgmt_availability")?.source === "unused");

// 画面の呼び出し（page.tsx・AixModal.tsx）
const page = readFileSync(join(__dirname, "..", "..", "page.tsx"), "utf8");
const modal = readFileSync(join(__dirname, "..", "..", "components", "AixModal.tsx"), "utf8");
t("page: 管理会社に確認した の一覧を mgmtMenuVisible で絞る", /\.filter\(\(\{ key \}\) => mgmtMenuVisible\(key, aixPickerMove1219On\(\)\)\)/.test(page));
t("page: 誰に確認したか の一覧を koshoWhoVisible で絞る", /\.filter\(\(\{ key \}\) => koshoWhoVisible\(key, aixPickerMove1219On\(\)\)\)/.test(page));
t("AixModal: その他物件の事 は aboutOtherChoices を使う", /aboutOtherChoices\.map\(/.test(modal) && !/\{ABOUT_OTHER_CHOICES\.map\(/.test(modal));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
