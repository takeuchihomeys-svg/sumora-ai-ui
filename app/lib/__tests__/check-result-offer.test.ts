// npx tsx app/lib/__tests__/check-result-offer.test.ts
// 2026-12-11 作業員D（竹内さん「交渉の結果とかはAIXから送る部分なぜAIXで送るようになっていないのか」・型0 judge:aix_not_reply）
//   文は 30日の実送信から（物件名・お名前は伏せた）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  looksLikeCheckResultText, looksLikeCheckPromiseText, checkResultPickOf, checkResultOfferOf, staffResultTypedNudgeOf,
  checkResultAixOfferOn, staffResultTypedNudgeOn, checkResultOfferLabel, OFFER_MAX_AGE_MS, PAGE_INIT_CHECK_PATTERNS,
} from "../check-result-offer";
import { aixMapRows } from "../aix-map";
import { STAGED_SWITCHES } from "../switch-stage";
import { CLIENT_STAGE_SWITCHES } from "../client-stages";

let n = 0; const ok = (c: unknown, m: string) => { assert.ok(c, m); n++; };

// 1. 結果の文（実送信の形）
const RESULTS = [
  "ありがとうございます！！\n\n管理会社に確認させいただきましたがカラーバリエーションの資料はございませんでした",
  "初期費用について、弊社代表に交渉させて頂き¥13,000円の割引の許可がおりました！！",
  "管理会社に家賃の減額交渉させて頂きましたが空室期間長くなく家賃の減額は難しいとの事です",
  "〇〇〇の募集状況確認させて頂きましたが現在募集に出ていないお部屋でした",
  "かしこまりました！！\n\n管理会社に確認しましたところまだ管理会社に届いていないとの事でした",
  "〇〇の床色の確認が出来ましたのでお送りさせていただきました😊",
  "管理会社に確認させていただき、1階のお部屋との事です！！",
  "〇〇304号室の管理会社に交渉させていただきましたが、猫の飼育は出来ませんでした",
  "ご入居日ですが最短確認しましたところ室内の清掃状況によるとの回答となります",
];
for (const t of RESULTS) ok(looksLikeCheckResultText(t), `結果: ${t.slice(0, 20)}`);

// 2. 結果でない（約束・途中・お願い・探した結果）
const NOT = [
  "お送り頂きました物件の募集状況確認させて頂きます！！",
  "〇〇の募集状況確認させて頂き、確認出来次第ご連絡させて頂きます",
  "ただいま原付駐輪場の空き状況確認しております！！",
  "お手隙の際にご確認ください！！",
  "本人確認書類として免許証もしくはマイナンバーカードのお写真をお願いします",
  "〇〇周辺全域から家賃11万円まで確認させていただきましたが現在募集中のお部屋こちらになります",
  "明日管理会社交渉結果分かり次第ご連絡させて頂きます",
  "弊社代表に割引出来るよう交渉させていただきます！！",
];
for (const t of NOT) ok(!looksLikeCheckResultText(t), `結果でない: ${t.slice(0, 20)}`);

// 3. 約束の文
ok(looksLikeCheckPromiseText("保証会社の種類を管理会社に確認させて頂きます！！"), "約束");
ok(looksLikeCheckPromiseText("確認出来次第ご連絡させて頂きます"), "約束 次第");
ok(!looksLikeCheckPromiseText(RESULTS[2]), "結果は約束でない");

// 4. 話題 → ピッカー（約束の【必ず】の行と同じ表・AIX の地図の選び肢にある物だけ）
const p1 = checkResultPickOf(["12月10日から入居できますか？"]);
ok(p1?.checkPattern === "mgmt_move_in", `入居日 ${JSON.stringify(p1)}`);
const p2 = checkResultPickOf(["猫は飼えますか？"]);
ok(p2?.checkPattern === "mgmt_pet", `ペット ${JSON.stringify(p2)}`);
const p3 = checkResultPickOf(["駐車場って空きありますか"]);
ok(p3?.checkPattern === "mgmt_parking", `駐車場 ${JSON.stringify(p3)}`);
ok(checkResultPickOf(["ありがとうございます！"]) === null, "話題なし");
// 地図（aix-map の property_check_result.check_pattern の選び肢）に無い値は渡さない
const mapValues = new Set(aixMapRows().filter((r) => r.aixType === "property_check_result" && r.pickerKey === "check_pattern").flatMap((r) => r.options));
for (const q of ["入居日はいつからですか？", "ペット可能ですか？", "保証会社はどこですか？", "初期費用の交渉できますか？", "この部屋まだ空いてますか？"]) {
  const p = checkResultPickOf([q]);
  ok(!p?.checkPattern || mapValues.has(p.checkPattern), `地図にある値: ${q} → ${p?.checkPattern}`);
}

// 4b. 結果の文にだけ出る話題（床の色・家賃の交渉）・画面の型との一致
ok(staffResultTypedNudgeOf([], "管理会社に確認させいただきましたがカラーバリエーションの資料がございません。", false)?.checkPattern === "mgmt_floor_color", "床の色");
ok(staffResultTypedNudgeOf([], "管理会社に家賃の減額交渉させて頂きましたが空室期間長くなく家賃の減額等は考えていないとの事です", false)?.checkPattern === "mgmt_rent_negotiation", "家賃の交渉");
{
  const page = readFileSync(join(__dirname, "../../page.tsx"), "utf8");
  const m = page.match(/const \[aixInitCheckPattern, setAixInitCheckPattern\] = useState<([^>]+)>/);
  const union = new Set([...(m?.[1] ?? "").matchAll(/"([a-z_]+)"/g)].map((x) => x[1]));
  ok(union.size > 10 && [...PAGE_INIT_CHECK_PATTERNS].every((v) => union.has(v)) && [...union].every((v) => PAGE_INIT_CHECK_PATTERNS.has(v)), "画面の aixInitCheckPattern の型と同じ値");
}

// 5. (a) 約束が開いている間
const now = Date.parse("2026-12-11T05:00:00Z");
const at = "2026-12-11T04:00:00Z";
const cust = { sender: "customer", text: "12月20日から入居できますか？", rawCreatedAt: at };
const promise = { sender: "staff", text: "ご入居日につきまして管理会社に確認させて頂きます！！", rawCreatedAt: at };
const result = { sender: "staff", text: "管理会社に確認させて頂きましたが20日からご入居可能です！！", rawCreatedAt: at };
const a1 = checkResultOfferOf([cust, promise], null, now);
ok(a1?.reason === "promise_sent" && a1.checkPattern === "mgmt_move_in", `約束を送った後 ${JSON.stringify(a1)}`);
const a2 = checkResultOfferOf([cust], { text: "確認させて頂きます！！確認出来次第ご連絡させて頂きます", isAi: true }, now);
ok(a2?.reason === "promise_draft", "AI の約束の下書き");
ok(checkResultOfferOf([cust], { text: "確認させて頂きます！！", isAi: false }, now) === null, "手打ちの下書きは (a) に数えない");
ok(checkResultOfferOf([cust], null, now) === null, "約束が無い番は出さない（答えられる問いに出さない）");
ok(checkResultOfferOf([cust, promise, result], null, now) === null, "結果を送った後は出さない");
ok(checkResultOfferOf([{ ...cust, rawCreatedAt: new Date(now - OFFER_MAX_AGE_MS - 1).toISOString() }, promise], null, now) === null, "3日より古い");
ok(checkResultOfferOf([{ sender: "customer", text: "ありがとうございます", rawCreatedAt: at }, { sender: "staff", text: "確認させて頂きます！！", rawCreatedAt: at }], null, now) === null, "話題なし（お客様にも約束の文にも）");
ok(checkResultOfferOf([{ sender: "customer", text: "ありがとうございます", rawCreatedAt: at }, promise], null, now)?.checkPattern === "mgmt_move_in", "話題は約束の文からも読む");

ok(checkResultOfferOf([{ sender: "customer", text: "この物件の初期費用いくらですか？", rawCreatedAt: at }, { sender: "staff", text: "お送り頂きました物件の募集状況確認させて頂きます！！確認出来次第、最大限割引させて頂いた初期費用の御見積書お送りさせて頂きます！！", rawCreatedAt: at }], null, now) === null, "見積書の約束は 見積書送る の道（出さない）");

// 6. (b) 打った文が結果
const b1 = staffResultTypedNudgeOf([cust, promise], "管理会社に確認させて頂きましたが20日からご入居可能です", false);
ok(b1?.kind === "nudge" && b1.checkPattern === "mgmt_move_in", `打った結果 ${JSON.stringify(b1)}`);
ok(staffResultTypedNudgeOf([cust], "管理会社に確認させて頂きます！！", false) === null, "打った約束は出さない");
ok(staffResultTypedNudgeOf([cust], result.text, true) === null, "AI の下書きは出さない");
const b2 = staffResultTypedNudgeOf([{ sender: "customer", text: "了解です", rawCreatedAt: at }], "管理会社に交渉させていただきましたが、猫の飼育は出来ませんでした", false);
ok(b2?.checkPattern === "mgmt_pet", `話題は打った文から ${JSON.stringify(b2)}`);
ok(checkResultOfferLabel(b2!).startsWith("物件確認した→"), "札");

// 7. スイッチ（既定 off・段の名簿・画面の名簿）
ok(!checkResultAixOfferOn({}) && !staffResultTypedNudgeOn({}), "既定 off");
ok(checkResultAixOfferOn({ CHECK_RESULT_AIX_OFFER: "on" }) && staffResultTypedNudgeOn({ STAFF_RESULT_TYPED_NUDGE: "on" }), "on");
for (const s of ["CHECK_RESULT_AIX_OFFER", "STAFF_RESULT_TYPED_NUDGE"]) {
  const row = STAGED_SWITCHES.find((x: { name: string }) => x.name === s) as { defaultStage: { kind: string } } | undefined;
  ok(row?.defaultStage.kind === "off", `${s} 段の名簿・既定 off`);
  ok(CLIENT_STAGE_SWITCHES.includes(s), `${s} 画面の名簿`);
}

console.log(`check-result-offer: ${n} passed`);
