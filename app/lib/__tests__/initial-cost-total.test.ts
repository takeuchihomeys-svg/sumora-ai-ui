// npx tsx app/lib/__tests__/initial-cost-total.test.ts
// 2026-12-11 作業員F（竹内さんの答え Q10・KB e7e50939）: 初期費用の合計 − AD の割引で上限と比べる。資料の文は 12/08〜12/10 の売上サポの実物の言い方（物件名なし）
import assert from "node:assert/strict";
import { parseCostExtras, initialCostTotal, initialCostVerdict, costBrandOf, SUMORA_BROKER_FEE_YEN, type CostExtras } from "../initial-cost-total";
import { buildCustomerProfile, judgeProperty, parsePropertyFacts } from "../property-brain";

let n = 0;
const eq = (a: unknown, b: unknown, m: string) => { assert.deepEqual(a, b, m); n++; };
const X = (t: string, rent = 70_000, total = 75_000) => parseCostExtras(t, rent, total);

// ── 鍵交換
eq(X("・カギ代：30,800円（契約時）").keyExchange?.yen, 30_800, "カギ代");
eq(X("・カギ交換費用：33,000円（契約時）・エステム安心クラブ").keyExchange?.yen, 33_000, "カギ交換費用");
eq(X("■鍵交換代33,000円■室内清掃費55,000円").keyExchange?.yen, 33_000, "鍵交換代（区切りが■）");
eq(X("安心サポート・カギ鍵交換代：27,500円・安心サポート：1,870円（月額）").keyExchange?.yen, 27_500, "カギ鍵交換代");
eq(X("・カギ交換費用：22,000円（税込）・退去時清掃費：44,000円（税込）").keyExchange?.yen, 22_000, "税込の注記");
eq(X("・カギ交換代：30,800円（契約時）新築未入居時は22,000円").keyExchange?.yen, 30_800, "最初の額");
eq(X("・カギ交換費用：無料 現状渡し交換任意").keyExchange?.yen, 0, "無料＝0円");
eq(X("(2)鍵交換:希望者のみ").keyExchange?.yen, 0, "希望者のみ＝頼まなければ0円");
eq(X("部屋鍵テンキーのため鍵交換なし").keyExchange?.yen, 0, "鍵交換なし");
eq(X("鍵渡し条件…入金、契約書、火災保険等全ての手続き完了次第原則郵送").keyExchange, null, "鍵渡しは鍵交換ではない");

// ── 火災保険
eq(X("保険：保険要加入 火災保険 2年契約 20,000円（初回家賃引き落とし時）").insurance?.yen, 20_000, "火災保険 2年契約");
eq(X("火災保険16,000円/2年").insurance?.yen, 16_000, "火災保険16,000円/2年");
eq(X("火災保険:月額1060円 (4)外国籍の方").insurance?.approx, true, "月額は全部の額と言い切れない");
eq(X("火災保険 個人11,000円～/1年 法人20,000円～/2年").insurance?.approx, true, "〜は下の額");
eq(X("火災保険 個人11,000円～/1年").insurance?.yen, 11_000, "〜の額");
eq(X("保険要加入").insurance, null, "額が無い");
eq(X("・保険：保険要加入 2年\n契約 18,000円・カギ交換費用：33,000円（契約時）").insurance?.yen, 18_000, "保険要加入 2年（改行）契約 18,000円");
eq(X("・保険：保険要加入 FLEX少額短期保険 2年契約 20,000円・鍵交換代：27,500円").insurance?.yen, 20_000, "保険の名前をまたぐ");
eq(X("■SBI少額短期保険800円/月■指定賃貸保証加入").insurance?.approx, true, "少額短期保険の月額");
eq(X("・保険：保険要加入・入居者アプリ設定費：22,000円（入居時）").insurance, null, "別の費用の額を拾わない");
eq(X("・保険：保険要\n加入 当社指定 2年契約 850円（850円/月）").insurance?.approx, true, "月額の保険");
eq(X("保険加⼊ ー 更新料 3 万円").insurance, null, "itandi の空欄");
eq(X("・カギ交換費用：22,000円（退去時）・室内清掃費").keyExchange?.yen, 0, "退去時の鍵交換は初期費用でない");

// ── 保証料（初回）
eq(X("初回保証料:総賃料の50% 月額更新料:総賃料の1.5%").guarantee?.yen, 37_500, "総賃料の50%＝家賃＋管理費の半分");
eq(X("初回保証料:賃料総額100% 月次手数料2,330円").guarantee?.yen, 75_000, "賃料総額100%");
eq(X("初回保証料総賃料60%(年間更新料10,000円)").guarantee?.yen, 45_000, "総賃料60%");
eq(X("(3)保証会社初回保証料(いえらぶ):賃料総額の50% 口座引落手数料").guarantee?.yen, 37_500, "括弧の会社名");
eq(X("保証料1,000円/月 口座引落手数料440円/月 Jリース初回50% 更新料10,000円/年").guarantee?.yen, 35_000, "初回50%（総の語なし＝家賃で）");
eq(X("保証料:1%(最低:1,000円)・カギ交換費用：22,000円").guarantee, null, "月々の保証料は初期費用でない");
eq(X("保証人不要・保証会社利用必須").guarantee, null, "必須でも額が無い＝読めない");
eq(X("保証会社不要").guarantee?.yen, 0, "保証会社不要＝0円");
eq(X("初回保証料 30,000円").guarantee?.yen, 30_000, "円で書いた初回保証料");

// ── 合計と比べ
const all: CostExtras = { guarantee: { yen: 37_500, evidence: "" }, keyExchange: { yen: 22_000, evidence: "" }, insurance: { yen: 20_000, evidence: "" } };
const base = { rentYen: 70_000, adminFeeYen: 5_000, depositMonths: 0, keyMoneyMonths: 1, adYen: 140_000, brand: "sumora" as const, extras: all };
const t1 = initialCostTotal(base)!;
// 礼金 70,000 ＋ 前家賃 75,000 ＋ 仲介 2,980 ＋ 保証 37,500 ＋ 鍵 22,000 ＋ 保険 20,000 ＝ 227,480
eq(t1.sumKnownYen, 227_480, "全部の合計");
eq(t1.floorYen, SUMORA_BROKER_FEE_YEN + 75_000, "スモラの床＝2,980円＋前家賃");
eq(t1.lowerYen, 227_480 - 140_000, "合計 − AD（床より上）");
eq(t1.unknown, [], "全部読めた");
eq(initialCostVerdict(t1, 100_000), "INITIAL_COST_WITHIN_LIMIT", "割引を最大にすれば上限内");
eq(initialCostVerdict(t1, 80_000), "INITIAL_COST_OVER_LIMIT", "割引を最大にしても超える");
const t2 = initialCostTotal({ ...base, adYen: 300_000 })!;
eq(t2.lowerYen, SUMORA_BROKER_FEE_YEN + 75_000, "AD が大きくても床より下にならない");
const t3 = initialCostTotal({ ...base, extras: { ...all, guarantee: null } })!;
eq(t3.unknown, ["guarantee"], "保証料が読めない");
eq(initialCostVerdict(t3, 100_000), "INITIAL_COST_PARTIAL", "読めない項目があれば上限内と言い切らない");
eq(initialCostVerdict(t3, 40_000), "INITIAL_COST_OVER_LIMIT", "読めた分だけで確かに超える");
const t4 = initialCostTotal({ ...base, adYen: null })!;
eq(t4.lowerYen, t4.floorYen, "AD が読めない＝割引の最大が分からない＝下の線は床");
eq(t4.unknown.includes("ad"), true, "AD が読めない印");
const g1 = initialCostTotal({ ...base, brand: "giga", adYen: 0 })!;
eq(g1.unknown.includes("broker"), true, "ギガで AD なし＝仲介手数料を頂く（額は読めない）");
eq(g1.floorYen, 0, "ギガ・イエヤスに割引の最大の決まりは無い");
const g2 = initialCostTotal({ ...base, brand: "ieyasu" })!;
eq(g2.unknown, [], "イエヤスで AD あり＝仲介手数料 0円");
eq(initialCostTotal({ ...base, brand: null })!.unknown, ["broker"], "ブランドが分からない＝仲介手数料は読めない");
eq(initialCostTotal({ ...base, depositMonths: null })!.unknown, ["deposit_key"], "敷礼が読めない");
eq(initialCostTotal({ ...base, adminFeeYen: null })!.unknown, ["advance_rent"], "管理費が読めない＝前家賃が言い切れない");
eq(initialCostTotal({ ...base, rentYen: null }), null, "家賃が読めない");
eq(costBrandOf("sumora"), "sumora", "ブランド sumora");
eq(costBrandOf("giga"), "giga", "ブランド giga");
eq(costBrandOf(null), null, "ブランド無し");

// ── judgeProperty への配線（スイッチは options の on で渡す）
const cust = { rent_max: 80_000, initial_cost_limit: 100_000, floor_plan: "1K" };
const prof = buildCustomerProfile(cust);
const facts = { ...parsePropertyFacts("【1】テスト\n1K\n徒歩5分"), rentYen: 70_000, adminFeeYen: 5_000, depositMonths: 0, keyMoneyMonths: 1, adMonths: 2 };
const doc = "初回保証料:総賃料の50%・カギ交換費用：22,000円・火災保険 2年契約 20,000円";
const off = judgeProperty(facts, prof, 0, { initialCost: { on: false, text: doc, brand: "sumora" } });
eq(off.reasonCodes.includes("INITIAL_COST_WITHIN_LIMIT"), true, "off は今まで通り（敷礼だけ 70,000 ≦ 上限×1.2）");
const on = judgeProperty(facts, prof, 0, { initialCost: { on: true, text: doc, brand: "sumora" } });
eq(on.reasonCodes.includes("INITIAL_COST_WITHIN_LIMIT"), true, "on: 227,480 − AD 140,000 ＝ 87,480 ≦ 100,000");
const tight = judgeProperty(facts, buildCustomerProfile({ ...cust, initial_cost_limit: 60_000 }), 0, { initialCost: { on: true, text: doc, brand: "sumora" } });
eq(tight.reasonCodes.includes("INITIAL_COST_OVER_LIMIT"), true, "on: 87,480 ＞ 60,000×1.2＝確かに超える");
const margin = judgeProperty(facts, buildCustomerProfile({ ...cust, initial_cost_limit: 75_000 }), 0, { initialCost: { on: true, text: doc, brand: "sumora" } });
eq(margin.reasonCodes.includes("INITIAL_COST_WITHIN_LIMIT"), true, "竹内さんの答え①: 87,480 ≦ 75,000×1.2＝保留にしない");
eq(tight.flagCodes.includes("INITIAL_COST_OVER_LIMIT"), true, "超える時は今と同じ保留");
const offTight = judgeProperty(facts, buildCustomerProfile({ ...cust, initial_cost_limit: 60_000 }), 0, { initialCost: { on: false, text: doc, brand: "sumora" } });
eq(offTight.reasonCodes.includes("INITIAL_COST_WITHIN_LIMIT"), true, "off: 敷礼 70,000 ≦ 60,000×1.2（今の線）");
const partial = judgeProperty(facts, prof, 0, { initialCost: { on: true, text: null, brand: "sumora" } });
eq(partial.reasonCodes.includes("INITIAL_COST_PARTIAL"), true, "資料が無い＝保証料等が読めない＝PARTIAL（0点）");

console.log(`initial-cost-total: ${n} ok`);
