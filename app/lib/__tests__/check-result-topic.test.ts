// npx tsx app/lib/__tests__/check-result-topic.test.ts
// 2026-12-12 作業員R2（型0 judge:aix_not_reply の続き・CHECK_RESULT_PICK_FROM_RESULT）
//   文は 30日の手打ちの結果・60日の AIX の送信から（物件名・お名前は伏せた・変えた）。正解はスタッフが AIX で選ぶピッカー（aix-pickers の定義）
import assert from "node:assert/strict";
import { resultTopicPickOf, resultTopicOfSentence, vacancyPickOfSentence } from "../check-result-topic";
import { staffResultTypedNudgeOf, resultPickOfTyped, checkResultPickFromResultOn, PAGE_INIT_CHECK_PATTERNS } from "../check-result-offer";
import { AIX_PICKERS } from "../aix-pickers";
import { STAGED_SWITCHES } from "../switch-stage";
import { CLIENT_STAGE_SWITCHES } from "../client-stages";

let n = 0; const ok = (c: unknown, m: string) => { assert.ok(c, m); n++; };
const cp = (t: string) => resultTopicPickOf(t)?.checkPattern ?? null;

// 1. 30日の手打ちの結果（今の読みが誤った形）
const CASES: Array<[string, string | null]> = [
  ["管理会社に交渉させていただきましたがどちらもご契約時に必須のものとこご返答でした。鍵交換と消毒は外せないとの事です", "mgmt_initial_cost"],
  ["取り外し出来るか交渉させていただきましたが、管理会社のパッケージ商品となり、取り外しができない費用となります!!", "mgmt_initial_cost"],
  ["鍵交換の件管理会社に交渉させていただきましたが、鍵交換必須とのご返答でした！！", "mgmt_initial_cost"],
  ["害虫防除施工費 管理会社に省く事が可能か交渉させていただきましたが契約時に必須とのご返事でした!!", "mgmt_initial_cost"],
  ["管理会社に外せるかの交渉させていただきましたが、こちら24時間のトラブル対応コールセンターとなり、入居者様にはご加入が必須のもの。", "mgmt_initial_cost"],
  ["管理会社に家賃の減額交渉させて頂きましたが空室期間長くなく家賃の減額等は考えていないとのご返答でした。", "mgmt_rent_negotiation"],
  ["管理会社に交渉させて頂きましたが、すでにお申し込みが入っており家賃の減額や礼金の減額は考えていないとのご返事でした。", "mgmt_rent_negotiation"],
  ["初期費用について、弊社代表に交渉させて頂き¥13,000円の割引の許可がおりましたので改めてお見積書お送りさせて頂きました!!", "mgmt_initial_cost"],
  ["メゾンAの募集状況確認させて頂きましたが現在募集に出ていないお部屋となります。", "unavailable"],
  ["Bハイツ確認させていただきましたが現在募集サイトに掲載されていないお部屋となります!!", "unavailable"],
  ["Cの募集状況確認させていただきましたが、募集サイトから掲載消えておりましたので、昨日お申込みが入ったと思われます。", "unavailable"],
  ["募集状況確認させて頂きましたが、D は現在募集中のお部屋ございませんでした!!", "unavailable"],
  ["Eレジデンス確認させていただきましたが、現在1Kのお部屋のみ募集中となります!!", "room_vacancies"],
  ["確認させていただきましたがFの空き部屋は現状4階のみとなります!!", "room_vacancies"],
  ["管理会社担当者に確認させていただき、ホワイト調の床もマンション内にはございます。とのことです!!", "mgmt_floor_color"],
  ["管理会社に確認しましたところまだ保証会社サービスから管理会社へはキャンセルのご連絡が入っていないとの事です!!", "mgmt_application_status"],
  ["管理会社に確認させていただきGは1番手の方が審査承認、契約手続き中となり2番手お申込みキャンセルとのご返答でした。", "mgmt_application_status"],
  ["管理会社に確認させて頂きましたがHはエレベーターなしのお部屋となります!!", "mgmt_equipment"],
  ["Iの管理会社に交渉させていただきましたが、猫の飼育は出来ません。とのご返答でした!!", "mgmt_pet"],
  ["建物管理会社に確認させていただき、月極駐車場では無くコインパーキング扱いとのことです。", "mgmt_parking"],
  ["管理会社に12/10日ご入居が可能か確認させていただきましたが、室内清掃等に3週間ほどは要しますので、12/10日ご入居は難しいとのご返事でした。", "mgmt_move_in"],
  ["審査継続不可能な理由確認させていただき、ご契約者様が大阪にいらっしゃるお時間が少ない点が理由とのことです。", "mgmt_screening"],
  ["管理会社に確認させていただき、1階のお部屋との事です!!", null],
];
for (const [t, want] of CASES) ok(cp(t) === want, `${t.slice(0, 30)} → ${want}（読み ${cp(t)}）`);

// 2. AIX の送信の形（スタッフは 物件あった／物件なかった を選んだ）: 見積書の定型の「割引」・添えた入居日・ペットで別のピッカーにしない
ok(cp("Jさん確認させていただきました！！ K 402号室現在募集中となります！！ 11月末退去予定のため、12月1日以降にご内覧可能です！！ 最大限割引しました御見積書同封させて頂きました！！") === "available", "募集中＋見積の定型");
ok(cp("お送りいただきました物件の中で L 202号室 11/30日退去予定12月中旬ごろ入居可能で募集中となります！！ 初期費用御見積書同封させて頂きました！！") === "available", "募集中＋入居日を添えた");
ok(cp("M募集中となります！！ 小型犬のみ飼育可能なお部屋となり現在1番手でお申込みが入っている為、2番手以降でのお申込となります！！") === "available", "募集中＋ペット＋番手");
ok(cp("【N 701号室】 初期費用さらに 🌟12,000円割引させて頂き 初期費用：323,000円") === null, "見積書の画像の文は読まない");
ok(cp("Oさん駐車場の空き状況確認させていただきました！！ 合計7区画空きあり 屋根なし1区画22,000円となっております！！") === "mgmt_parking", "駐車場の空きは駐車場（募集状況にしない）");
ok(cp("新大阪Pにつきまして募集状況を管理会社に確認させて頂きましたところ、2LDKタイプのお部屋は現在305号室のみで独立洗面台のお部屋募集しておりませんでした。") === "unavailable", "のみ＋募集しておりません");
ok(cp("Qは現在募集中ですが管理会社に交渉させていただきましたが小型犬1匹のみの飼育が可能なお部屋とのことです。") === "available", "小型犬1匹のみ は部屋の数にしない");

// 3. 1文の順・募集状況
ok(resultTopicOfSentence("すでにお申込みが入っておりまして家賃の値下げは出来ないとの事です")?.checkPattern === "mgmt_rent_negotiation", "1文の中は交渉が先");
ok(vacancyPickOfSentence("ご入居日は2月上旬です") === null, "募集の語が無い");
ok(vacancyPickOfSentence("お申込みが入っておりまして")?.checkPattern === null, "申込ありだけは決めない");
ok(resultTopicPickOf("") === null && resultTopicPickOf(null) === null, "空");

// 4. 誘い（staffResultTypedNudgeOf）: off は今まで通り・on は結果の文→お客様の連投の順
const msgs = [{ sender: "customer", text: "鍵交換と消毒はぬけないですか？" }];
const typed = "管理会社に交渉させていただきましたがどちらもご契約時に必須のものとこご返答でした。";
ok(staffResultTypedNudgeOf(msgs, typed, false)?.checkPattern !== "mgmt_initial_cost", "off: 今の読み（問いの語彙）のまま");
ok(staffResultTypedNudgeOf(msgs, typed, false, { fromResult: true })?.checkPattern === "mgmt_initial_cost", "on: 結果の文に項目が無ければお客様の連投を結果の表で読む");
ok(staffResultTypedNudgeOf(msgs, typed, true, { fromResult: true }) === null, "AI の下書きには出さない");
ok(staffResultTypedNudgeOf(msgs, "鍵交換について確認させて頂きます！！", false, { fromResult: true }) === null, "約束の文には出さない");
const vac = staffResultTypedNudgeOf([{ sender: "customer", text: "ここ空いてますか？" }], "R確認させていただきましたが募集に出ていないお部屋となります!!", false, { fromResult: true });
ok(vac?.checkPattern === "unavailable", `物件なかった ${JSON.stringify(vac)}`);
ok(resultPickOfTyped("お申込みが入っておりまして確認させて頂きました") === null, "募集状況だけでピッカーが決まらない時は次の読みへ");

// 5. 返す値は AIX_PICKERS と画面が受け取れる値だけ
const values = new Set((AIX_PICKERS.property_check_result?.pickers ?? []).find((p) => p.key === "check_pattern")?.options?.map((o) => o.value) ?? []);
for (const [t, want] of CASES) if (want) ok(values.has(want) && PAGE_INIT_CHECK_PATTERNS.has(want), `${want} は選び肢にあり画面が受け取れる`);

// 6. スイッチ: 既定 off・段の名簿・画面の名簿
ok(checkResultPickFromResultOn({}) === false, "既定 off");
ok(checkResultPickFromResultOn({ CHECK_RESULT_PICK_FROM_RESULT: "on" }) === true, "env の on");
const row = STAGED_SWITCHES.find((x) => x.name === "CHECK_RESULT_PICK_FROM_RESULT");
ok(row?.defaultStage.kind === "off", "段の名簿・既定 off");
ok(CLIENT_STAGE_SWITCHES.includes("CHECK_RESULT_PICK_FROM_RESULT"), "画面の名簿");

console.log(`check-result-topic: ${n} passed`);
