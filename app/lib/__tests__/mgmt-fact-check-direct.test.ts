// npx tsx app/lib/__tests__/mgmt-fact-check-direct.test.ts（決定論・LLM/DB なし）
// 2026-12-12 作業員R2（MGMT_FACT_CHECK_DIRECT・竹内さんの決め 12/02 昼 KB 9c749549 を広げる）
//   文は 30日の本番のお客様の通から（物件名・お名前は伏せた・変えた）
import assert from "node:assert/strict";
import { mgmtFactAskOf, mgmtOpenHour, MGMT_FACT_CHECK_DIRECT_FACT } from "../mgmt-fact-check-direct";
import { matchCompanyFacts } from "../company-facts";
import { STAGED_COMPANY_FACTS } from "../company-facts-staged";
import { STAGED_SWITCHES } from "../switch-stage";
import { checkDirectRow, mgmtFactCheckDirectOn, MGMT_FACT_DIRECT_PATTERNS } from "../aix-check-direct";
import { AIX_PICKERS } from "../aix-pickers";

let n = 0; const ok = (c: unknown, m: string) => { assert.ok(c, m); n++; };
const cp = (t: string) => mgmtFactAskOf(t)?.checkPattern;
const topic = (t: string) => mgmtFactAskOf(t)?.topic ?? null;

// 1. 当てる（30日の昼・夜の実物の形）
ok(cp("買ってるの猫でして行けますでしょうか？") === "mgmt_pet", "猫");
ok(cp("小型犬のみなんですか😵‍💫") === "mgmt_pet", "小型犬のみ");
ok(cp("ペット可ですか❓") === "mgmt_pet", "ペット可ですか");
ok(cp("この物件は大型犬行けそうですか？") === "mgmt_pet", "大型犬");
ok(cp("Aについて、原付の駐輪場はございますでしょうか？") === "mgmt_parking", "原付の駐輪場");
ok(cp("教えてくださったところに駐車場ってありますか？") === "mgmt_parking", "駐車場");
ok(cp("402号がフローリング白系ですか❓") === "mgmt_floor_color", "フローリング白系");
ok(cp("クリーニング代は記載がないように思えたのですが、別途かかることはありますか？") === "mgmt_contract_terms", "クリーニング代");
ok(topic("火災保険はいくらかかりますか？") === "火災保険" && cp("火災保険はいくらかかりますか？") === null, "火災保険（ピッカー無し）");

// 2. 外す（探す条件・条件の並び・交渉・申込の書類・問いでない）
ok(mgmtFactAskOf("他に堀江周辺ペット可の物件って探せたりしますかね、？") === null, "探す");
ok(mgmtFactAskOf("堀江周辺でペット可の所探していただけますか、？") === null, "探して");
ok(mgmtFactAskOf("ペットの条件をなしにしたらだいぶ増えますか、？") === null, "条件を外す");
ok(mgmtFactAskOf("大型犬行けるとこは中々ないですかね💦") === null, "行けるとこ＝探す");
ok(mgmtFactAskOf("①3月以降 ②駐車場代込み12万円 ③2ldk以上") === null, "条件の並び");
ok(mgmtFactAskOf("この間取りの床色白の物件って空きありますか？") === null, "床色白の物件の空き＝探す・募集状況");
ok(mgmtFactAskOf("在職証明書送らせて頂きます。これで大丈夫でしょうか？ 退去時のクリーニングは") === null, "申込の書類の番");
ok(mgmtFactAskOf("過去に契約していただいた方の火災保険の内容の確認方法もお聞きできますか") === null, "過去の契約");
ok(mgmtFactAskOf("保証人不要で緊急連絡先のみで審査可能という認識でよろしいでしょうか？\n駐車場は不要です") === null, "問いの文と駐車場が別の文");
ok(mgmtFactAskOf("猫を飼っています") === null, "問いでない");
ok(mgmtFactAskOf("鍵交換と消毒はぬけないですか？") === null, "交渉は外");
ok(mgmtFactAskOf("") === null && mgmtFactAskOf(null) === null, "空");

// 3. 時刻（管理会社の営業時間 9〜18時）
ok(mgmtOpenHour(9) && mgmtOpenHour(17) && !mgmtOpenHour(18) && !mgmtOpenHour(8), "9〜18時");
ok(/返信を挟まず/.test(MGMT_FACT_CHECK_DIRECT_FACT) && /営業時間外の為明日確認/.test(MGMT_FACT_CHECK_DIRECT_FACT) && /交渉/.test(MGMT_FACT_CHECK_DIRECT_FACT), "事実の文: 即答・約束なしの AIX・夜は明日・交渉は外");

// 4. 会社の事実: 段が on の時だけ渡る（off は今と同じ＝渡さない）
const ids = (t: string, on: boolean) => matchCompanyFacts(t, { enabledStaged: on ? new Set(["MGMT_FACT_CHECK_DIRECT"]) : new Set() }).map((f) => f.id);
ok(!ids("猫は飼えますか？", false).includes("mgmt_fact_check_direct"), "off は渡さない");
ok(ids("猫は飼えますか？", true).includes("mgmt_fact_check_direct"), "on で渡す");
ok(!ids("ペット可の所探して頂けますか？", true).includes("mgmt_fact_check_direct"), "on でも探す依頼には渡さない");
ok(STAGED_COMPANY_FACTS.includes("MGMT_FACT_CHECK_DIRECT"), "段階の事実の名簿");
ok(STAGED_SWITCHES.find((x) => x.name === "MGMT_FACT_CHECK_DIRECT")?.defaultStage.kind === "off", "段の名簿・既定 off");

// 5. AIX の行（aix-reply-set の sceneSafetyRow が通る checkDirectRow）: 昼だけ timing now
const ON = { MGMT_FACT_CHECK_DIRECT: "on" };
const row: { timing: "now" | "after_confirm"; bridge: string | null; urgency: string } = { timing: "after_confirm", bridge: "確認させて頂きます！！", urgency: "" };
ok(!mgmtFactCheckDirectOn({}) && mgmtFactCheckDirectOn(ON), "既定 off");
ok(checkDirectRow(row, "mgmt_pet", {}, 14) === row, "off は同じ行");
const r = checkDirectRow(row, "mgmt_pet", ON, 14);
ok(r.timing === "now" && r.bridge === null, "on・昼: ペットはすぐ AIX");
ok(checkDirectRow(row, "mgmt_pet", ON, 19) === row, "on・夜: 今まで通り（明日確認の約束）");
ok(checkDirectRow(row, "mgmt_pet", ON, 8) === row, "on・朝8時: 今まで通り");
for (const p of ["mgmt_initial_cost", "mgmt_rent_negotiation", "mgmt_proxy", "mgmt_move_in", "about_move_in", "mgmt_equipment", "mgmt_guarantor"]) ok(checkDirectRow(row, p, ON, 14) === row, `${p} は入れない`);
ok(checkDirectRow(row, "mgmt_two_person", { AIX_CHECK_DIRECT_NOW: "on" }, 20) !== row, "前からの3つ（AIX_CHECK_DIRECT_NOW）は時刻を見ない＝今まで通り");
const values = new Set((AIX_PICKERS.property_check_result?.pickers ?? []).find((p) => p.key === "check_pattern")?.options?.map((o) => o.value) ?? []);
for (const p of MGMT_FACT_DIRECT_PATTERNS) ok(values.has(p), `${p} は AIX のピッカーにある`);

console.log(`mgmt-fact-check-direct: ${n} passed`);
