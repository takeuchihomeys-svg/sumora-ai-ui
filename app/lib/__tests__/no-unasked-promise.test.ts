// 実行: npx tsx app/lib/__tests__/no-unasked-promise.test.ts
// 2026-12-13 作業員W4: 答えるだけの番は頼まれていない約束を付けない（竹内さんの決め 1ce03414・REPLY_NO_UNASKED_PROMISE 既定 off）
//   お客様の文は本番の実物（30日の line_watch_turns・会話 id の頭8字を添える・名前は入っていない文だけ）
import {
  noUnaskedPromiseOn, customerAskedKinds, promiseKindsOfTopic, answerOnlyTurn, dropUnaskedPromiseTopics,
  applyNoUnaskedPromise, demoteUnaskedPromiseAsks, noUnaskedPromiseForWriter, noUnaskedPromiseNote,
  noUnaskedDirectionOn, stripUnaskedPromiseClauses, stepsForWriter, directionForWriter, customerSaidSearching,
  noUnaskedGapsOn, noUnaskedMustIncludeOn, isPickupDeclElement, answerOnlyConditionCell, answerOnlyVerdictWithRestate, ANSWER_ONLY_CONDITION_DIRECTION,
} from "../no-unasked-promise";
import { PAIR_MATRIX } from "../reply-context";
import { readFileSync } from "node:fs";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, note = "") { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${note}`); } }
const TWO_STAGE_TOPIC = "お客様の発言への答え（物件のご紹介が要る時はピックアップしお送りする約束）";

console.log("スイッチ");
t("既定 off", noUnaskedPromiseOn({}) === false);
t("=on で on", noUnaskedPromiseOn({ REPLY_NO_UNASKED_PROMISE: "on" }) === true);
t("off の時は何も変えない", (() => { const r = applyNoUnaskedPromise({ on: false, topics: [TWO_STAGE_TOPIC], direction: "x", input: { customerText: "淀川区は家賃相場高いですか？" } }); return !r.applied && r.topics.length === 1 && r.direction === "x"; })());

console.log("答えるだけの番（直る側・実物）");
// 51bdf318 12/04 06:18: 下書き「…旭区の都心寄りから、家賃6万円台前半のお部屋を改めてピックアップ」／実送信は相場の答えだけ
{
  const r = applyNoUnaskedPromise({ on: true, topics: ["家賃の相場の問いへの答え（💴 家賃の相場の文をそのまま）", TWO_STAGE_TOPIC], direction: null, input: { customerText: "ですよね\n淀川区は家賃相場高いですか？", conditionChangeType: "area_change", conditionPresented: true } });
  t("相場の問い（ブレインが area_change と読んでも）→ 当てる", r.applied, JSON.stringify(r));
  t("ピックアップの話題を外し・相場の答えは残す", r.topics.length === 1 && r.topics[0].startsWith("家賃の相場") && r.dropped[0] === TWO_STAGE_TOPIC, JSON.stringify(r.topics));
  t("但し書きに竹内さんの決めの id", !!r.direction && r.direction.includes("1ce03414"), String(r.direction));
}
// 51bdf318 12/04 06:40: 「大正区もたかいですよね」→ 下書き「旭区の中でも都心寄りに絞り…ピックアップしてお送り」／実送信は相場の説明だけ
t("「〜たかいですよね」も問い", answerOnlyTurn({ customerText: "ですよね\nちょっとどこがいいかわからなくなってきました\n大正区もたかいですよね" }).answerOnly);
// af78236a 12/09: 「エクセルエルは？」→ 下書きが「ご希望条件に合うお部屋をピックアップ」を足した（話題に約束は無い＝書き手が足した）
{
  const r = applyNoUnaskedPromise({ on: true, topics: ["エクセルエルIも募集に出ていないことの言い直し"], direction: null, input: { customerText: "エクセルエルは？" } });
  t("話題に約束が無くても但し書きは付く（書き手が足す型）", r.applied && r.topics.length === 1 && !!r.direction?.includes("ピックアップ"), JSON.stringify(r));
}
// ceaae459 11/28: 「結構古くないですか？😭😭」（ブレインは layout_change）→ 実送信は事実の答え
t("古さの問い（条件の番でも）→ 当てる", answerOnlyTurn({ customerText: "結構古くないですか？😭😭", conditionChangeType: "layout_change" }).answerOnly);
// 3bc32fb5 12/09: 手順の問い → 下書き「初期費用を抑えたお部屋もピックアップ出来次第お送り」
{
  const v = answerOnlyTurn({ customerText: "もし入居するとなったらどうのような手順になりますか？" });
  const d = dropUnaskedPromiseTopics(["申込から入居までの流れの答え", "初期費用を抑えたお部屋のピックアップ継続"], v);
  t("手順の問い → ピックアップの話題だけ外す", v.answerOnly && d.dropped.length === 1 && d.kept.length === 1, JSON.stringify(d));
}
// 3623ee42 12/01: 「初期費用を最大限安くしたいのですが可能ですか？」→ 見積は聞かれた（初期費用）＝見積は外さない
t("初期費用を聞いた番は見積を外さない", customerAskedKinds("今すぐ引っ越したくて初期費用を最大限安くしたいのですが可能ですか？").has("estimate"));

console.log("約束を付けるべき番（消さない側・実物）");
// 7d5c6008 12/01: 「敷礼なしの物件ないでしょうか❓」→ 実送信「…新たにピックアップしてお送りさせて頂きます」
t("「〜の物件ないでしょうか」は探す依頼", customerAskedKinds("敷礼なしの物件ないでしょうか❓").has("pickup"));
t("→ 条件の番では当てない", !answerOnlyTurn({ customerText: "敷礼なしの物件ないでしょうか❓", conditionChangeType: "equip_add" }).answerOnly);
// 58e0e507 12/04: 「粉浜駅付近とかはないですか！？」→ 実送信「…お部屋探させていただきます」
t("「〜付近とかはないですか」は探す依頼", customerAskedKinds("粉浜駅付近とかはないですか！？").has("pickup"));
// 4af14d77 12/03: 「平屋はないですか？」
t("「平屋はないですか」は探す依頼", customerAskedKinds("平屋はないですか？").has("pickup"));
// 51bdf318 12/02: 「なるほど、広めのワンルームや1kとかならどうですか？」→ 実送信はピックアップの約束
t("「〜ならどうですか」は探す依頼", customerAskedKinds("なるほど、広めのワンルームや1kとかならどうですか？").has("pickup"));
// 3623ee42 12/01: 「ペットの条件をなしにしたらだいぶ増えますか、？」→ 実送信「ペット飼育できないお部屋もピックアップさせていただきます」
t("「〜したら増えますか」は探す依頼", customerAskedKinds("ペットの条件をなしにしたらだいぶ増えますか、？").has("pickup"));
// fff5b6a3 11/17: 「12月中旬入居とかでも大丈夫なんですけど」
t("「〜とかでも大丈夫」は探す依頼", customerAskedKinds("検討します！\n他となると無いですよね😭\n12月中旬入居とかでも大丈夫なんですけど、、、").has("pickup"));
// 51bdf318 12/04 04:41: 「旭区の物件でもうちょい都心よりあれば助かります！」
t("「〜あれば助かります」は探す依頼", customerAskedKinds("旭区の物件でもうちょい都心よりあれば助かります！\nこちらは一階ですか?").has("pickup"));
// 条件の番で事実の問いでない物（51bdf318 12/04「家賃抑えて、築年をもう少し古めでもって感じでいけますかね?」→ 実送信はピックアップの約束）
t("条件の番の「〜でもいけますかね」は当てない", !answerOnlyTurn({ customerText: "家賃抑えて、築年をもう少し古めでもって感じでいけますかね?\n会社がそちら付近なので定期にはなるとおもいます", conditionChangeType: "condition_relax" }).answerOnly);
// b375bb14 12/11: 最初の条件の並び＋「任意整理中なんですがいけますか？」→ 実送信はピックアップの約束
t("条件を並べた発言は当てない", answerOnlyTurn({ customerText: "入居時期　急ぎ\n家賃は15万ぐらい\n1LDK\n築浅\n梅田から堀江ぐらいまでならどこでも\n10分以内\nできるだけ初期費用は安くしたい\n現在、任意整理中なんですがいけますか？" }).why === "condition_list");
// ac34b364 11/18: 持ち込み（URL）＋「上記の2件も至急、調べてもらえますか」→ 確認と見積は brought の決まり
t("持ち込み（URL）は当てない", answerOnlyTurn({ customerText: "リベラルパレス城東B棟 2階\nhttps://suumo.jp/chintai/bc_000/\nby SUUMO\n上記の2件も至急、調べてもらえますか" }).why === "brought");
// 82c4d3e8 11/23: 「その時また改めて伺ってもよろしいでしょうか？」→ 実送信「時期が近づきましたら改めてオススメできるお部屋をお送り」
t("後で連絡してよいかの問いは当てない", answerOnlyTurn({ customerText: "ただ引っ越しの時期が少し先になってしまったので、その時また改めて伺ってもよろしいでしょうか？" }).why === "later_contact");
// fc32c8f3 11/19: 開いているピックアップの約束の言い直し（実送信も同じ文）
{
  const r = applyNoUnaskedPromise({ on: true, topics: ["約束済みの物件ピックアップを出来次第お送り"], direction: null, input: { customerText: "1月頃の引越しだと初期費用高くなりますか？" } });
  t("「約束済み」の言い直しはピックアップを外さない", r.topics.length === 1 && r.asked.includes("pickup"), JSON.stringify(r));
}
t("台帳でピックアップの約束が開いている時もピックアップは外さない", answerOnlyTurn({ customerText: "こちらは一階ですか?", openPickupPromise: true }).asked.has("pickup"));
// a8a116e1（竹内さん 12/15）: 開いた約束が新着の待ち（new_arrival）なら「引き続き新着で…」の一言も付けない＝pickup も外す・実物 c5cda84c
t("新着の待ちの約束が開いている時はピックアップも外す", !answerOnlyTurn({ customerText: "やはり、賃貸より買った方がいいですかね？", openPickupPromise: true, openPickupKind: "new_arrival" }).asked.has("pickup"));
t("探す約束（pickup）が開いている時は残す", answerOnlyTurn({ customerText: "やはり、賃貸より買った方がいいですかね？", openPickupPromise: true, openPickupKind: "pickup" }).asked.has("pickup"));
t("但し書きに新着の一言も付けない（a8a116e1）", (noUnaskedPromiseNote(answerOnlyTurn({ customerText: "やはり、賃貸より買った方がいいですかね？" })) ?? "").includes("a8a116e1"));
t("了承だけの番は当てない（ack-form の決まり）", answerOnlyTurn({ customerText: "ありがとうございます！", ackOnly: true }).why === "ack_only");
t("入居が先（far_move_in）は当てない", answerOnlyTurn({ customerText: "1月30日入居って可能ですかね💦", farMoveIn: true }).why === "far_move_in");
t("申込以降は当てない", answerOnlyTurn({ customerText: "審査はいつ頃でますか？", postApply: true }).why === "post_apply");
t("問いでない発言は当てない", answerOnlyTurn({ customerText: "ありがとうございます。\nゆっくり見てみます。" }).why === "not_question");

// 2026-12-23 W1（竹内さんの決め 12/23「探している事を本人が言った番は、相場などの答えに探す約束も付ける」・q564）
console.log("探している事を本人が言った番（頼まれた側・何も外さない）");
{
  // d65c387a 12/04 06:48（q564）: 実物そのまま。スタッフは相場だけ答えたが、竹内さんの決めは探す約束も付ける
  const Q564 = "お世話になっております！\nお久しぶりです。\n今のリヴェントを2年更新で出ようかと思ってるのですが、2LDKを探してましておすすめの場所や安いところはありますでしょうか？💦\nよろしくお願いします。";
  const v = answerOnlyTurn({ customerText: Q564 });
  t("q564 実物: 答えるだけの番にしない（searching_said）", !v.answerOnly && v.why === "searching_said" && v.asked.has("pickup"), JSON.stringify({ ...v, asked: [...v.asked] }));
  const r = applyNoUnaskedPromise({ on: true, topics: ["エリアごとの家賃帯の答え", TWO_STAGE_TOPIC], direction: "家賃帯の高いエリアと落ち着いたエリアを答え、2LDKで安いお部屋をピックアップしてお送りする", input: { customerText: Q564 } });
  t("q564 実物: 話題も方針もそのまま（但し書きなし）", !r.applied && r.topics.length === 2 && r.direction === "家賃帯の高いエリアと落ち着いたエリアを答え、2LDKで安いお部屋をピックアップしてお送りする", JSON.stringify(r));
  t("q564 実物: 方向の文の約束の句を外さない", directionForWriter({ on: true, direction: "相場を答え、2LDKで安いお部屋をピックアップしてお送りする", input: { customerText: Q564 } }) === "相場を答え、2LDKで安いお部屋をピックアップしてお送りする");
  const tc = { asks: [{ quote: "安いところはありますでしょうか", topic: "other", kind: "question", route: "promise", answer: "2LDKで安いお部屋をピックアップしてお送り", basis: null, aixKey: null }] } as unknown as { asks: import("../turn-contract").ContractAsk[] };
  const w = noUnaskedPromiseForWriter({ on: true, topics: [TWO_STAGE_TOPIC], turnContract: tc, input: { customerText: Q564, conditionChangeType: "layout_change" } });
  t("q564 実物: 本質の約束の依頼を答えに戻さない", w.note === null && w.asked === null && tc.asks[0].route === "promise" && w.topics.length === 1, JSON.stringify(w));
  // 今までの網（「探して」）で拾えなかった言い方（拾えず、ピックアップの約束を外していた）
  for (const s of ["部屋探し中なんですが、淀川区の相場はどれくらいですか？", "1LDKで探そうと思っているのですが、家賃相場は高いですか？", "お部屋探しをしていて、北区は家賃高いですか？",
    "物件探しを始めたのですが、相場ってどれくらいですか？", "引っ越し先を探す予定なのですが、天王寺は家賃高いですか？", "自分でも探しても見つからなくて、相場ってこんなに高いんですか？",
    "色々探したんですけど高くて、相場ってどれくらいですか？"]) {
    t(`探している事を言った: ${s.slice(0, 18)}…`, answerOnlyTurn({ customerText: s }).why === "searching_said");
  }
}
// 守り: 探している事を言っていない番は今まで通り答えるだけ（q629・q630・q631 の実物）
t("守り: 「結構古くないですか？」は答えるだけのまま", answerOnlyTurn({ customerText: "結構古くないですか？😭😭" }).answerOnly);
t("守り: 「エクセルエルは？」は答えるだけのまま", answerOnlyTurn({ customerText: "エクセルエルは？" }).answerOnly);
t("守り: こちらが探した結果を聞く「探していただいた物件」は入れない", !answerOnlyTurn({ customerText: "探していただいた物件はまだ空いてますか？" }).why.startsWith("searching"));
t("守り: 打ち消し「まだ探していません」は入れない", answerOnlyTurn({ customerText: "まだ探していませんが、相場はどれくらいですか？" }).why === "question");
t("守り: 名詞の「家探しの相談」（#18627 の線）は入れない", answerOnlyTurn({ customerText: "東京での家探しの相談もできますか？" }).why !== "searching_said");
t("守り: お部屋でない物（内覧の日・駐車場）を探すのは入れない（q534 の実物）", !customerSaidSearching("かしこまりました！\n現場次第なのですが、18時に間に合う日を探してみます！") && !customerSaidSearching("駐車場を探していますが近くにありますか？"));
t("最初の問い合わせのフォームの見出し「お部屋お探し中」は探している側（今まで通り答えるだけにならない）", customerSaidSearching("▶︎【お部屋お探し中！】\n（ご希望のお部屋探しご条件）"));
t("守り: 「探してもらえますか」（依頼）は今まで通り探す依頼（searching_said ではない）", (() => { const v = answerOnlyTurn({ customerText: "古いですね、もっと新しいの探してもらえますか？" }); return v.asked.has("pickup") && v.why !== "searching_said"; })());

console.log("話題・本質の約束の種類");
t("二段の固定の話題はピックアップ", promiseKindsOfTopic(TWO_STAGE_TOPIC).has("pickup"));
t("「2件の募集状況と御見積書をお送りする約束」は見積", promiseKindsOfTopic("2件の募集状況と御見積書をお送りする約束").has("estimate"));
t("「301号室の広さは管理会社に確認」は約束の種類なし（確認は外さない）", promiseKindsOfTopic("301号室の広さは管理会社に確認").size === 0);
{
  const v = answerOnlyTurn({ customerText: "こちらは一階ですか?" });
  const d = demoteUnaskedPromiseAsks([
    { route: "promise" as const, answer: "旭区の都心寄りで2階以上を新たにピックアップして送る" },
    { route: "promise" as const, answer: "1階か管理会社に確認してご連絡" },
    { route: "reply" as const, answer: "資料の所在階" },
  ], v);
  t("本質: ピックアップの約束だけ答えの道に戻す・確認の約束は残す", d.demoted === 1 && d.asks[0].route === "reply" && d.asks[0].answer === null && d.asks[1].route === "promise" && d.asks[2].route === "reply", JSON.stringify(d));
}
{
  const tc = { asks: [{ quote: "淀川区は家賃相場高いですか？", topic: "other", kind: "question", route: "promise", answer: "旭区の都心寄りで改めてピックアップ", basis: null, aixKey: null }] } as unknown as { asks: import("../turn-contract").ContractAsk[] };
  const r = noUnaskedPromiseForWriter({ on: true, topics: [TWO_STAGE_TOPIC], turnContract: tc, input: { customerText: "淀川区は家賃相場高いですか？", conditionChangeType: "area_change" } });
  t("書き手の入口: 話題を外し・本質を書き換え・但し書きを返す", r.topics.length === 0 && tc.asks[0].route === "reply" && !!r.note, JSON.stringify({ r, tc }));
  const tc2 = { asks: [{ quote: "x", topic: "other", kind: "question", route: "promise", answer: "ピックアップ", basis: null, aixKey: null }] } as unknown as { asks: import("../turn-contract").ContractAsk[] };
  const r2 = noUnaskedPromiseForWriter({ on: false, topics: [TWO_STAGE_TOPIC], turnContract: tc2, input: { customerText: "淀川区は家賃相場高いですか？" } });
  t("off: 本質も話題もそのまま", r2.topics.length === 1 && r2.note === null && tc2.asks[0].route === "promise");
}


// 2026-12-16 作業員W4（統括役の案1）: 方向の文と予定ステップ（w4-nup-ans-on1 q629・会話 f7deb105 のブレインの出力そのまま）
console.log("方向の文・予定ステップ");
{
  const DIR = "築年数の事実を物件資料で確認して答え、古い場合は新しめの物件も探す約束をして不安を解消する";
  const STEPS = ["Step1: パシフィックリゾン小阪202号室の築年数を物件資料で確認する", "Step2: 築年数の事実を返信する", "Step3: 不安が続く場合、新しめの物件を条件に加えてピックアップする約束をする"];
  const IN = { customerText: "結構古くないですか？😭😭" };
  t("スイッチ既定 off", noUnaskedDirectionOn({}) === false && noUnaskedDirectionOn({ REPLY_NO_UNASKED_PROMISE_DIRECTION: "on" }) === true);
  const s = stripUnaskedPromiseClauses(DIR, new Set());
  t("q629: 約束の句だけ外す", s.text === "築年数の事実を物件資料で確認して答え" && s.dropped.length === 1, String(s.text));
  t("頼まれた種類は残す", stripUnaskedPromiseClauses(DIR, new Set(["pickup"])).text === DIR);
  t("約束の句が無い文はそのまま", stripUnaskedPromiseClauses("家賃の相場を答える。", new Set()).text === "家賃の相場を答える。");
  t("全部が約束なら null", stripUnaskedPromiseClauses("新たにピックアップしてお送りする旨を伝える", new Set()).text === null);
  t("見積の約束は見積を聞いた時だけ残す", stripUnaskedPromiseClauses("相場を答え、御見積書を作成しお送りする", new Set(["estimate"])).dropped.length === 0 && stripUnaskedPromiseClauses("相場を答え、御見積書を作成しお送りする", new Set()).text === "相場を答え");
  t("directionForWriter on: q629 の方向から約束を外す", directionForWriter({ on: true, direction: DIR, input: IN }) === "築年数の事実を物件資料で確認して答え");
  t("directionForWriter off: 元のまま", directionForWriter({ on: false, direction: DIR, input: IN }) === DIR);
  t("探す依頼の番は外さない", directionForWriter({ on: true, direction: DIR, input: { customerText: "古いですね、もっと新しいの探してもらえますか？" } }) === DIR);
  t("問いでない番は外さない", directionForWriter({ on: true, direction: DIR, input: { customerText: "古いのはちょっと嫌です" } }) === DIR);
  t("言い直し（約束済み）が話題にあれば外さない", directionForWriter({ on: true, direction: DIR, restateTexts: ["約束済みのピックアップを出来次第お送り"], input: IN }) === DIR);
  // 30日の当て（本番の方向の文・予定ステップ）で目で読んで直した所
  t("#18627 家探し（名詞）は約束に数えない＝答えの句を残す", stripUnaskedPromiseClauses("東京の家探しのご相談可否を会社の事実で答え、4月の異動の見込みを受け止め、大阪のお部屋探しも引き続きサポートする", new Set()).dropped.length === 0);
  t("#21828 句の後ろの「と」を落とす", stripUnaskedPromiseClauses("3月入居なら先に契約せず、入居の約1ヶ月前頃にお申込み頂く流れと、時期が来たら初期費用を抑えたお部屋をお送りする旨を伝え", new Set()).text === "3月入居なら先に契約せず、入居の約1ヶ月前頃にお申込み頂く流れ");
  t("#18487 再検索のステップも外す", stepsForWriter(["Step1（今すぐ）: 築浅・新築中心でリアプロ/itandiを再検索", "Step2: 候補が揃ったらAIX【物件ピックアップした】で送付"], [], true).length === 0);
  t("#19972 ステップの中の答えの句は残す", (() => { const w = stepsForWriter(["Step1（今すぐ）: 淀川区の相場に答え、旭区×都心寄り×1DK×家賃6.3万以下×2階以上×築浅でChrome拡張を使って再検索する", "Step2: AIX【物件ピックアップした】で送付する"], [], true); return w.length === 1 && w[0] === "Step1（今すぐ）: 淀川区の相場に答え"; })());
  // 統括役 12/16（竹内さんの決め 56d334a6 と同じ向き）: #22160 effba46a は割引の見積の依頼＝見積の約束を外さない
  { const DIR22160 = "12/11（金）お昼の内覧を受け止め、4件の最大限割引した御見積書をお送りする約束で返す";
    t("#22160 「この4つもこんな感じの行けるんですか？」は見積を頼んだ側", customerAskedKinds("明日のお昼行けますよ\nこの4つもこんな感じの行けるんですか？").has("estimate"));
    t("#22160 方向の文の見積の約束は外さない", directionForWriter({ on: true, direction: DIR22160, input: { customerText: "明日のお昼行けますよ\nこの4つもこんな感じの行けるんですか？" } }) === DIR22160);
    t("値下げを聞いたら見積を頼んだ側", customerAskedKinds("もう少し値下げできますか？").has("estimate")); }
  t("本体: 話題の「お部屋探し」（名詞）は約束に数えない", promiseKindsOfTopic("大阪のお部屋探しも引き続きサポートする").size === 0 && promiseKindsOfTopic("新たにピックアップしてお送りする").has("pickup"));
  t("本体: 「お探しします」は約束のまま", promiseKindsOfTopic("新しめのお部屋もお探しする約束").has("pickup"));
  t("#19935 地名の後の「あったりしますか」は探す依頼", directionForWriter({ on: true, direction: DIR, input: { customerText: "都島区はあったりしますか？そこは家賃相場高いですかね？" } }) === DIR);
  t("null の方向はそのまま", directionForWriter({ on: true, direction: null, input: IN }) === null);
  const w = stepsForWriter(STEPS, [], true);
  t("予定ステップ: Step3 だけ外す", w.length === 2 && w[0] === STEPS[0] && w[1] === STEPS[1]);
  t("予定ステップ: 当たらない番（asked=null）は元のまま", stepsForWriter(STEPS, null, true).length === 3);
  t("予定ステップ: off は元のまま", stepsForWriter(STEPS, [], false).length === 3);
  t("予定ステップ: 頼まれた種類は残す", stepsForWriter(STEPS, ["pickup"], true).length === 3);
  t("予定ステップ: null は空", stepsForWriter(null, [], true).length === 0);
  const tc = { asks: [] as never[] };
  const r = noUnaskedPromiseForWriter({ on: true, topics: ["直接回答 or 対象を復唱した確認宣言"], turnContract: tc, input: IN });
  t("書き手の口: applied の番は asked を返す（予定ステップの絞りに使う）", Array.isArray(r.asked) && r.asked.length === 0 && r.note !== null);
  t("書き手の口: off は asked=null", noUnaskedPromiseForWriter({ on: false, topics: [], turnContract: null, input: IN }).asked === null);
}
// ─── 2026-12-23 W2（台帳 #1488・本物の外れ「探す約束を足す」19番・REPLY_NO_UNASKED_PROMISE_GAPS 既定 off）───
console.log("入口の抜け: 送った・持ち込みの「他の物件」の状況を聞く問い（GAPS）");
{
  t("GAPS: 既定 off", noUnaskedGapsOn({}) === false);
  t("GAPS: =on で on", noUnaskedGapsOn({ REPLY_NO_UNASKED_PROMISE_GAPS: "on" }) === true);
  // 36bb96d9 12/18（#25122）: 7件の募集を伝えた後「他の物件は募集してなかったですか？」→ 下書きが「新着でオススメ…募集に出次第お送り」を足した／実送信は「確認できたお部屋は7件のみ」だけ
  const Q1 = "他の物件は募集してなかったですか？";
  // 36bb96d9 12/22（#26548）: 「他の物件はどのような感じですか？」→ 実送信は送った2件の「即日ご案内可能」だけ
  const Q2 = "他の物件はどのような感じですか？";
  t("off は今のまま（「他の物件」を探す依頼と読む）", customerAskedKinds(Q1, false).has("pickup") && customerAskedKinds(Q2, false).has("pickup"));
  t("既定（env なし）も今のまま", customerAskedKinds(Q1).has("pickup"));
  t("on: 状況を聞く問いは探す依頼に数えない（#25122）", !customerAskedKinds(Q1, true).has("pickup"));
  t("on: 「どのような感じですか」も（#26548）", !customerAskedKinds(Q2, true).has("pickup"));
  const v = answerOnlyTurn({ customerText: Q1, gaps: true });
  t("on: 答えるだけの番に数える・頼まれた種類なし", v.answerOnly && v.asked.size === 0, JSON.stringify({ ...v, asked: [...v.asked] }));
  t("off: 答えるだけでも pickup は頼まれた側（今のまま）", answerOnlyTurn({ customerText: Q1, gaps: false }).asked.has("pickup"));
  const r = applyNoUnaskedPromise({ on: true, topics: [TWO_STAGE_TOPIC], direction: null, input: { customerText: Q1, gaps: true } });
  t("on: 往復の型の探す約束の話題を外す", r.applied && r.dropped[0] === TWO_STAGE_TOPIC && r.topics.length === 0, JSON.stringify(r));
  t("on でも台帳の約束が開いている番は外さない（今の線のまま）", answerOnlyTurn({ customerText: Q1, gaps: true, openPickupPromise: true }).asked.has("pickup"));
  // 守り（on でも探す依頼のまま）: 実送信がピックアップの約束・物件の送付だった言い方と、同じ句に依頼の語がある言い方
  for (const s of [
    "他にもありますか？", // 3623ee42 12/01 #19063
    "他の物件はありますか？",
    "他の物件もありますか？",
    "他の物件は募集ありますか？",
    "ほかのお部屋は空いてないですか？",
    "他の物件はどんな感じか送ってください",
    "他の物件も探してほしいです",
    "他の物件は募集してなかったですか？他にもあれば送ってほしいです",
    "1K以外はありませんでしょうか？💦", // 9faff2ec 12/09 #21801
    "大国町の1DKで白基調のお部屋他にあったりしませんか？", // 5f455f99 12/15 #23891
  ]) t(`守り（on でも頼まれた側）: ${s}`, customerAskedKinds(s, true).has("pickup"));
  t("見積の読みは変えない", customerAskedKinds("他の物件はどのような感じですか？初期費用はいくらですか？", true).has("estimate"));
}

// ── 2026-12-24 作業員W2（型A の入口・q797・REPLY_NO_UNASKED_MUST_INCLUDE 既定 off）: 条件の型のセルを答えの形に差し替える ──
//   文は作り物か、上の既存の試験と同じ文（名前・物件名は入れない）
{
  console.log("条件の型のセル（答えるだけの番）");
  const cell = (id: string) => { const r = PAIR_MATRIX.find((x) => x.id === id); if (!r) throw new Error(`no cell ${id}`); return r; };
  t("スイッチ既定 off", noUnaskedMustIncludeOn({}) === false && noUnaskedMustIncludeOn({ REPLY_NO_UNASKED_MUST_INCLUDE: "on" }) === true);
  t("ピックアップ宣言の必須だけをピックアップに読む", ["CA_CONDITION", "PD_CONDITION_CHANGE", "ANY_CONDITION_CHANGE", "PS_CONDITION_CHANGE"].every((id) => cell(id).mustInclude.filter((m) => isPickupDeclElement(m.label)).length === 1));
  t("復唱・費用を抑える宣言・結果報告はピックアップに読まない", !isPickupDeclElement("新条件の復唱") && !isPickupDeclElement("前回条件の復唱（エリア／家賃／間取りのいずれか）") && !isPickupDeclElement("結果報告（過去形）")
    && cell("ANY_CONDITION_CHANGE").mustInclude.some((m) => m.label.startsWith("初期費用を抑える宣言") && !isPickupDeclElement(m.label)));
  t("見積の宣言を兼ねる必須は外さない", !isPickupDeclElement("ピックアップ宣言と御見積書作成の宣言"));
  const ask = answerOnlyTurn({ customerText: "淀川区は家賃相場高いですか？", conditionChangeType: "area_change", gaps: false });
  t("前提: 相場の問いは答えるだけの番", ask.answerOnly && !ask.asked.has("pickup"), ask.why);
  const any0 = cell("ANY_CONDITION_CHANGE"); const any0Json = JSON.stringify(any0.mustInclude.map((m) => m.label)) + any0.direction + any0.example + any0.closer;
  const r1 = answerOnlyConditionCell(any0, ask);
  t("ANY_CONDITION_CHANGE: ピックアップ宣言の必須を外す", r1.dropped.length === 1 && !!r1.rule && !r1.rule.mustInclude.some((m) => isPickupDeclElement(m.label)), JSON.stringify(r1.dropped));
  t("ANY_CONDITION_CHANGE: 費用を抑える宣言は残す", !!r1.rule && r1.rule.mustInclude.some((m) => m.label.startsWith("初期費用を抑える宣言")));
  t("方向の文は問いに答える形（ピックアップ宣言を書けと言わない）", r1.rule?.direction === ANSWER_ONLY_CONDITION_DIRECTION && !/ピックアップ宣言1文|ピックアップさせて頂きます/.test(r1.rule?.direction ?? ""));
  t("手本を出さない・締めは none", r1.rule?.example === "" && r1.rule?.exampleBySent === undefined && r1.rule?.exampleRequires === undefined && r1.rule?.exampleFallback === undefined && r1.rule?.closer === "none");
  t("id・tpoLabel・mustNot・precedence は変えない", r1.rule?.id === any0.id && r1.rule?.tpoLabel === any0.tpoLabel && JSON.stringify(r1.rule?.mustNot) === JSON.stringify(any0.mustNot) && r1.rule?.precedence === any0.precedence);
  t("元のセル（表）は書き換えない", JSON.stringify(any0.mustInclude.map((m) => m.label)) + any0.direction + any0.example + any0.closer === any0Json);
  const r2 = answerOnlyConditionCell(cell("PS_CONDITION_CHANGE"), ask);
  t("PS_CONDITION_CHANGE: ピックアップ宣言だけ外し、条件の復唱は残す", r2.dropped.length === 1 && !!r2.rule && r2.rule.mustInclude.some((m) => m.label === "新条件の復唱") && r2.rule.closer === "none");
  // 守る線（そのまま返す＝同じ物）
  const seek = answerOnlyTurn({ customerText: "淀川区でも探してもらえますか？", conditionChangeType: "area_change", gaps: false });
  t("探す依頼の番は差し替えない", answerOnlyConditionCell(any0, seek).rule === any0 && answerOnlyConditionCell(any0, seek).dropped.length === 0, seek.why);
  const open = answerOnlyTurn({ customerText: "淀川区は家賃相場高いですか？", conditionChangeType: "area_change", openPickupPromise: true, openPickupKind: "pickup", gaps: false });
  t("ピックアップの約束が台帳で開いている番は差し替えない", answerOnlyConditionCell(any0, open).rule === any0);
  const rest = answerOnlyVerdictWithRestate({ customerText: "淀川区は家賃相場高いですか？", conditionChangeType: "area_change", gaps: false }, ["前回の約束済みのピックアップ"]);
  t("話題に約束済みの言い直しがある番は差し替えない（書き手の入口と同じ見分け）", rest.asked.has("pickup") && answerOnlyConditionCell(any0, rest).rule === any0);
  t("約束済みの言い直しが無ければ書き手の入口と同じ答え", JSON.stringify([...answerOnlyVerdictWithRestate({ customerText: "淀川区は家賃相場高いですか？", conditionChangeType: "area_change", gaps: false }, ["x", null]).asked]) === JSON.stringify([...ask.asked]));
  t("条件の型でないセル（懸念の型）は差し替えない", answerOnlyConditionCell(cell("PS_CONCERN"), ask).rule === cell("PS_CONCERN") && answerOnlyConditionCell(cell("ANY_QUESTION"), ask).rule === cell("ANY_QUESTION"));
  t("ピックアップ宣言の必須が無い条件の型（結果報告）は差し替えない", answerOnlyConditionCell(cell("PS_CONDITION_CHANGE_SEARCHED"), ask).rule === cell("PS_CONDITION_CHANGE_SEARCHED"));
  t("セルが無い番は null のまま", answerOnlyConditionCell(null, ask).rule === null);
  const notQ = answerOnlyTurn({ customerText: "淀川区も希望エリアに追加します", conditionChangeType: "area_change", gaps: false });
  t("問いでない条件の言い直しは差し替えない", !notQ.answerOnly && answerOnlyConditionCell(any0, notQ).rule === any0, notQ.why);
  // 配線（generate-reply）: 往復文脈の方向を作る前に1回だけ差し替える・2つのスイッチの両方・書き手の入口と同じ入力
  const route = readFileSync("app/api/generate-reply/route.ts", "utf8");
  const iAck = route.indexOf("pairContext.rule = ackFormCell(pairContext.rule, turnContract.ackForm);");
  const iCell = route.indexOf("const cell = answerOnlyConditionCell(pairContext.rule, v);");
  const iDir = route.indexOf("const pairDirection = buildPairDirection(pairContext, {");
  t("配線: ackFormCell の後・往復文脈の方向の前で差し替える", iAck > 0 && iAck < iCell && iCell < iDir, `${iAck} ${iCell} ${iDir}`);
  t("配線: 2つのスイッチの両方が on の時だけ・条件の型だけ", /if \(noUnaskedMustIncludeOn\(\) && noUnaskedPromiseOn\(\) && !isFollowUp && !isTemplateOptimize && pairContext\.rule\?\.customer === "condition_change"\)/.test(route));
  t("配線: 差し替えた番だけ印とログ", /if \(cell\.dropped\.length\) \{\s*pairContext\.rule = cell\.rule;\s*noteWriterMark\("no_unasked_must_include"\);/.test(route));
  t("配線: 書き手の入口・方向の文の入口と同じ入力（noUnaskedInput）", route.split("input: noUnaskedInput, conversationId });").length - 1 === 2 && /answerOnlyVerdictWithRestate\(noUnaskedInput,/.test(route));
}

// 2026-12-24 W1（統括役の頼み・30日の当ての本当の悪化 #23971 ed7695c5 12/15 の形・文は作った例＝本番の文は写さない）:
//   問いの中で新しい条件を「〇〇の物件／お部屋」の形で言った番は、その条件で探す約束を頼まれた側（実送信は答え＋その条件でピックアップ）
console.log("問いの中の新しい条件（#23971 の形）");
{
  const Q = "検討してみます！\nお世話になっております。\n関西は都市ガスの物件って少ないのでしょうか？";
  const v = answerOnlyTurn({ customerText: Q });
  t("都市ガスの物件は少ないか → ピックアップは頼まれた側", v.asked.has("pickup"), JSON.stringify({ ...v, asked: [...v.asked] }));
  const r = applyNoUnaskedPromise({ on: true, topics: [TWO_STAGE_TOPIC, "都市ガスのお部屋もピックアップしてお送りする旨"], direction: null, input: { customerText: Q } });
  t("その条件で探す話題を外さない", r.dropped.length === 0 && r.topics.length === 2, JSON.stringify(r));
  t("但し書きは見積だけ・新着の一言を付けないとは言わない", !!r.direction && r.direction.includes("御見積書") && !r.direction.includes("ピックアップ・新着") && !r.direction.includes("a8a116e1"), String(r.direction));
  for (const s of ["オートロック付きの物件は家賃が上がりますか？", "ペット可のお部屋って少ないですかね？", "2人入居可の部屋はどのくらいありそうでしょうか？", "駐車場付きのマンションは高くなりますか？"])
    t(`頼まれた側: ${s}`, customerAskedKinds(s, false).has("pickup"));
  // 守り: 指した物件の設備の問い・相場の問いは今まで通り答えるだけ
  for (const s of ["この部屋は都市ガスですか？", "こちらは都市ガスの物件ですか？", "302号室は都市ガスの部屋でしょうか？", "先ほどのお部屋はペット可の部屋ですか？", "2件目は駐車場付きの物件でしょうか？", "淀川区は家賃相場高いですか？", "ここってなんでそんなに初期費用安いんですかね？"])
    t(`守り（答えるだけのまま）: ${s}`, answerOnlyTurn({ customerText: s }).answerOnly && !answerOnlyTurn({ customerText: s }).asked.has("pickup"));
  t("守り: 問いでない条件の言い直しは触らない（今の線）", answerOnlyTurn({ customerText: "都市ガスの物件がいいです" }).why !== "question");
  t("守り: 頼まれていない時の但し書きは今まで通り新着の一言も付けない", (noUnaskedPromiseNote({ answerOnly: true, asked: new Set(), why: "question" }) ?? "").includes("a8a116e1"));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
