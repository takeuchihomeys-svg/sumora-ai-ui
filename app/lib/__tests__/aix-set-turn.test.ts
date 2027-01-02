// app/lib/__tests__/aix-set-turn.test.ts — 「AIX をセットした後に来た LINE」の見分け（台帳 #2307・竹内さん 01/02「AIX セットして、で、他に LINE 来ても返信してない部分」）
//   文は本番の実送信・お客様の LINE の型（名前・物件名は入れない）。実行: npx tsx app/lib/__tests__/aix-set-turn.test.ts
import { aixSetTurnOf, aixSetTurnOfMessages, openPromisesOf, pureAckOf } from "../aix-set-turn";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, got?: unknown) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name} ${got === undefined ? "" : JSON.stringify(got)}`); } };
const PICK = "はい！！\n条件に合うお部屋をピックアップしてお送りさせて頂きます！！\n何卒よろしくお願い致します！！";
const CHECK = "募集状況を管理会社に確認させて頂きます！！\n確認出来次第ご連絡させて頂きます！！";
const EST = "かしこまりました！！\n御見積書を作成してお送りさせて頂きます！！";
const turn = (customerText: string, staffBurst: string, hasImage = false) => aixSetTurnOf({ customerText, staffBurst, hasImage });

// ① お礼・了承だけ＋約束は返してある＝返信しない番
for (const [name, c, s, k] of [
  ["探す約束の後のお礼", "ありがとうございます！\nよろしくお願いします", PICK, "pickup"],
  ["確認の約束の後のお礼", "ありがとうございます！", CHECK, "check"],
  ["見積の約束の後のお願い", "お願いします！", EST, "estimate"],
  ["スタンプだけ", "[スタンプ]", CHECK, "check"],
  ["了承だけ", "承知いたしました！", PICK, "pickup"],
  ["手数のお詫びは決まり文句", "ありがとうございます。\nお手数をおかけしてすみません。", CHECK, "check"],
  ["手数のお詫び（申し訳ございません）", "お手数をおかけして申し訳ございません。よろしくお願いいたします。", CHECK, "check"],
  ["「すみませんが」は決まり文句", "すみませんがよろしくお願いいたします🙇‍♀️", CHECK, "check"],
  ["代表への割引の確認", "ありがとうございます！", "弊社代表に初期費用更に割引可能か確認させていただきます！！", "check"],
  ["家賃の交渉", "よろしくお願いします！", "家賃交渉させて頂きます！！", "check"],
  ["内覧できるかの確認", "ありがとうございます！", "内覧可能か確認させて頂きます！！", "check"],
] as const) { const v = turn(c, s); t(`${name} → 返信しない・約束 ${k}`, v.noReply && v.promises.length === 1 && v.promises[0] === k, v); }
{ const v = turn("ありがとうございます！", `${CHECK}\n${EST}`); t("確認と見積の両方の約束", v.noReply && v.promises.includes("check") && v.promises.includes("estimate"), v); }

// ② 返信する番＝この部品は口を出さない
for (const [name, c, s] of [
  ["問いが一緒", "ありがとうございます！\n初期費用はいくらくらいですか？", CHECK],
  ["条件が一緒", "ありがとうございます！\nできれば駅近がいいです", PICK],
  ["一言足した（他の物件の頼み）", "お手数おかけします💦\n他物件でも良いところがあれば、教えてください！", CHECK],
  ["検討します（受けの返信をする番）", "ありがとうございます！検討します", PICK],
  ["約束をまだ返していない", "ありがとうございます！", "お部屋の資料お送りさせて頂きます！！\nお手隙の際にご査収ください！！"],
  ["こちらの束にお客様への問い", "よろしくお願いします！", "ご希望のエリアはどちらでしょうか？\nピックアップしてお送りさせて頂きます！！"],
  ["お客様の返事を待つ約束", "ありがとうございます！", "ご希望の条件をお送り頂けましたらピックアップしてお送りさせて頂きます！！"],
  ["もう済んだ報告（交渉しました）", "かしこまりました\nありがとうございます", "管理会社に交渉させていただきましたが、猫の飼育は出来ません。とのご返答でした！！"],
  ["もう送った（🌟の物件）", "ありがとうございます！", "ピックアップさせて頂きました！！\n🌟〇〇マンション 101号室"],
] as const) { const v = turn(c, s); t(`${name} → 口を出さない`, !v.noReply, v); }
t("画像が一緒の番は口を出さない", !turn("ありがとうございます！", CHECK, true).noReply);
// 謝り＋了承: 探す約束の後は了承と同じ・確認の約束の後は「一言足した」（11/25 の④＝返信）
t("謝り＋了承（探す約束）→ 返信しない", turn("遅くにすみません。よろしくお願いします", PICK).noReply);
t("謝り＋了承（確認の約束）→ 口を出さない", !turn("遅くにすみません。よろしくお願いします", CHECK).noReply);

// ③ 約束の読み（文の順・果たした文で閉じる）
t("果たした後にもう一度約束 → 開いている", openPromisesOf("管理会社に確認させて頂きましたところ、募集中で御座いました！！\n内覧可能か確認させて頂きます！！").join() === "check", openPromisesOf("管理会社に確認させて頂きましたところ、募集中で御座いました！！\n内覧可能か確認させて頂きます！！"));
t("「お待たせ致しました」で前の約束は閉じる", openPromisesOf("確認出来次第ご連絡させて頂きます！！\nお待たせ致しました！！\n御見積書となります！！").length === 0);
t("空の字", openPromisesOf("").length === 0 && !pureAckOf("").ack && !pureAckOf(null).ack);

// ④ 会話（新しい順）から同じ答えが出る（本番と試験の正解が使う口）
{ const ms = [{ sender: "customer", text: "よろしくお願いします" }, { sender: "customer", text: "ありがとうございます！" }, { sender: "staff", text: "何卒よろしくお願い致します！！" }, { sender: "staff", text: "募集状況を管理会社に確認させて頂きます！！" }, { sender: "customer", text: "ここ空いてますか？" }];
  const v = aixSetTurnOfMessages(ms); t("連投のお礼・束の中の約束", !!v?.noReply && v.promises[0] === "check", v); }
t("最後がこちらの発言なら番ではない", aixSetTurnOfMessages([{ sender: "staff", text: CHECK }, { sender: "customer", text: "はい" }]) === null);
t("こちらの発言が無い会話", aixSetTurnOfMessages([{ sender: "customer", text: "ありがとうございます" }]) === null);
t("画像の印つきの番", aixSetTurnOfMessages([{ sender: "customer", text: "[画像] ありがとうございます！" }, { sender: "staff", text: CHECK }])?.noReply === false);

console.log(`\n${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
