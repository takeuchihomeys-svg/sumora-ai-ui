// 実行: npx tsx app/lib/__tests__/answer-only-brain-note.test.ts
// 2026-12-15 作業員W4: 答えるだけの番をブレインの材料に1行（BRAIN_ANSWER_ONLY_NOTE 既定 off・竹内さんの決め 1ce03414・統括役の案 (b)）
//   お客様の文は本番の実物（line_watch_turns・試験の問題の置き場・会話 id の頭8字を添える・お客様の名前は入っていない文だけ）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { answerOnlyBrainNoteOn, answerOnlyBeforeBrain, answerOnlyBrainText, answerOnlyBrainLine, ANSWER_ONLY_NOTE_HEAD } from "../answer-only-brain-note";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, note = "") { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${note}`); } }
const ON = { BRAIN_ANSWER_ONLY_NOTE: "on" };
const line = (customerText: string, extra: Partial<Parameters<typeof answerOnlyBrainLine>[0]> = {}, marks?: Record<string, number>) =>
  answerOnlyBrainLine({ customerText, ...extra }, marks ?? null, ON);

console.log("スイッチ");
t("既定 off", answerOnlyBrainNoteOn({}) === false);
t("=on で on", answerOnlyBrainNoteOn(ON) === true);
t("off は当たる文でも空（プロンプトが1文字も変わらない）", answerOnlyBrainLine({ customerText: "結構古くないですか？😭😭" }, {}, {}) === "");

console.log("直る側（実物・下書きが頼まれていないピックアップを足した番）");
// ceaae459 11/28（q629）: 送った物件に「結構古くないですか？」→ 実送信は事実の答えだけ
{
  const marks: Record<string, number> = {};
  const s = line("結構古くないですか？😭😭", {}, marks);
  t("古さの問い → 1行が出る", s.includes(ANSWER_ONLY_NOTE_HEAD), s);
  t("ルール⑨を問いに当てないと書く・竹内さんの決めの id", s.includes("ルール⑨") && s.includes("1ce03414"));
  t("印 answer_only_note（試験の道で数える）", (marks.answer_only_note ?? 0) === s.length && s.length > 0);
  t("見積も頼まれていない＝見積の約束も入れない", s.includes("御見積書"));
  t("資料に無い事の確認は答え（fca0a40e の線）", s.includes("確認させて頂きます"));
}
// af78236a 12/09（q630）: 「エクセルエルは？」→ 実送信「エクセルエルIも現在募集に出ていない」だけ
t("物件名だけの問い → 出る", line("エクセルエルは？") !== "");
// effba46a（q631）: 安さの理由の問い＋「ここぐらい安いとこが理想」→ 実送信は理由の答え
{
  const s = line("ここってなんでそんなに初期費用安いんですかね？\nここぐらい安いとこが理想です");
  t("理由の問い → 出る", s !== "", s);
  t("初期費用を口にした＝見積は頼まれた側（見積の約束は止めない）", !s.includes("御見積書"), s);
}
// 51bdf318 12/04: 条件の語（家賃）がある問いでも、相場を聞く問いは出る
t("相場の問い（条件の語あり）→ 出る", line("ですよね\n淀川区は家賃相場高いですか？") !== "");
// fc32c8f3（q634）: 「1月頃の引越しだと初期費用高くなりますか？」→ 正解は返信（2段:pickup も可）
t("時期で費用が変わるかの問い → 出る", line("1月頃の引越しだと初期費用高くなりますか？") !== "");

console.log("守り（ルール⑨・探す約束を残す番）");
// 43ec03ae（q170）: 送った物件への本当の懸念（言い切り）→ 正解 2段:pickup（ルール⑨のまま）
t("本当の懸念の言い切り（お風呂が狭い）→ 出ない", line("ありがとうございますm(_ _)m\nお風呂が狭いと赤ちゃんのお風呂入れるのが難しいなって思っちゃって…💦") === "");
// 2cb0feb7（q407）: 「場所的にちょっと高い」＋紹介の依頼 → 正解 2段:pickup
t("高いの懸念＋紹介の依頼 → 出ない", line("プレサンス立売堀アーバンスタイルが\n場所的にちょっと高いかと\n色々と紹介頂ける案件を\nお待ちしております。") === "");
// 7d5c6008（q632）: 「敷礼なしの物件ないでしょうか❓」→ 実送信はピックアップの約束
t("〜の物件ないでしょうか（探す依頼）→ 出ない", line("敷礼なしの物件ないでしょうか❓") === "");
// 58e0e507（q633）: 「粉浜駅付近とかはないですか！？」→ 実送信「お部屋探させていただきます」
t("〜付近とかはないですか（探す依頼）→ 出ない", line("粉浜駅付近とかはないですか！？") === "");
// 3623ee42（q563）: 「ペットの条件をなしにしたらだいぶ増えますか、？」→ 実送信はピックアップの約束
t("条件を外したら増えますか（探す依頼）→ 出ない", line("ペットの条件をなしにしたらだいぶ増えますか、？") === "");
// 51bdf318 12/04: 「家賃抑えて、築年をもう少し古めでもって感じでいけますかね?」→ 実送信はピックアップの約束
t("条件の語あり・事実の問いでない（〜でもいけますかね）→ 出ない", line("家賃抑えて、築年をもう少し古めでもって感じでいけますかね?\n会社がそちら付近なので定期にはなるとおもいます") === "");
// 51bdf318 12/04 04:41: 「〜あれば助かります」＋問い → 探す依頼
t("〜あれば助かります＋問い → 出ない", line("旭区の物件でもうちょい都心よりあれば助かります！\nこちらは一階ですか?") === "");
// 条件の語があり事実を聞く語の無い問い（3bc32fb5「もし入居するとなったら…手順」）はブレインの前では出さない（控えめな側・書き手の側の REPLY_NO_UNASKED_PROMISE が持つ）
t("条件の語（入居）あり・事実の語なしの問い → 出ない（控えめ）", line("もし入居するとなったらどうのような手順になりますか？") === "");

// 2026-12-23 W1（竹内さんの決め 12/23「探している事を本人が言った番は、相場などの答えに探す約束も付ける」）
// d65c387a 12/04（q564）: 実物そのまま → 出ない（探す約束を入れるなと言わない）
t("q564 実物: 2LDKを探してまして…安いところはありますでしょうか → 出ない", line("お世話になっております！\nお久しぶりです。\n今のリヴェントを2年更新で出ようかと思ってるのですが、2LDKを探してましておすすめの場所や安いところはありますでしょうか？💦\nよろしくお願いします。") === "");
t("部屋探し中＋相場の問い → 出ない（今までは出ていた）", line("部屋探し中なんですが、淀川区の相場はどれくらいですか？") === "");
t("探そうと思って＋相場の問い → 出ない（今までは出ていた）", line("1LDKで探そうと思っているのですが、家賃相場は高いですか？") === "");
t("守り: 探している事を言っていない相場の問いは今まで通り出る", line("ですよね\n淀川区は家賃相場高いですか？") !== "");

console.log("当てない番（別の決まりが持つ）");
t("台帳でピックアップの約束が開いている → 出ない", line("こちらは一階ですか?", { openPickupPromise: true }) === "");
t("新着の待ちの約束が開いている → 出る（a8a116e1）", line("やはり、賃貸より買った方がいいですかね？", { openPickupPromise: true, openPickupKind: "new_arrival" }).includes("a8a116e1"));
t("了承だけ → 出ない", line("ありがとうございます！", { ackOnly: true }) === "");
t("申込以降 → 出ない", line("審査はいつ頃でますか？", { postApply: true }) === "");
t("画像がある番 → 出ない", line("こちらはどうですか？", { hasImage: true }) === "");
t("問いでない → 出ない", line("ありがとうございます。\nゆっくり見てみます。") === "");
t("持ち込み（URL）→ 出ない", line("リベラルパレス城東B棟 2階\nhttps://suumo.jp/chintai/bc_000/\nby SUUMO\n上記の2件も至急、調べてもらえますか") === "");
t("条件を並べた発言 → 出ない", line("入居時期　急ぎ\n家賃は15万ぐらい\n1LDK\n築浅\n梅田から堀江ぐらいまでならどこでも\n10分以内") === "");
t("後で連絡してよいか → 出ない", line("ただ引っ越しの時期が少し先になってしまったので、その時また改めて伺ってもよろしいでしょうか？") === "");
t("空の発言 → 出ない", line("") === "");

console.log("見分けと文の分け（純関数）");
t("answerOnlyBeforeBrain の why（画像）", answerOnlyBeforeBrain({ customerText: "x?", hasImage: true }).why === "has_image");
t("answerOnlyBrainText は答えるだけでない番は空", answerOnlyBrainText({ answerOnly: false, asked: new Set(), why: "not_question" }) === "");
t("改行で始まる（材料の前の行とつながらない）", line("結構古くないですか？").startsWith("\n"));

console.log("構造（brain-core の口）");
{
  const src = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8");
  const lines = src.split(/\r?\n/);
  const hit = lines.filter((l) => l.includes("answer-only-brain-note"));
  t("brain-core の呼び口は1か所", hit.length === 1, String(hit.length));
  t("既存の行（こだわりの地図の印）の末尾につないだ＝行を足していない", hit.length === 1 && hit[0].includes("prefMapMarkInto(materialMarks, condText);"));
  t("材料は customerStateBlockText（番ごとの材料・固定の前置き STATIC_BRAIN_SYSTEM でない）", hit.length === 1 && hit[0].includes("customerStateBlockText +="));
  t("印は markSink に書く", hit.length === 1 && hit[0].includes("markSink"));
  const ss = readFileSync(join(__dirname, "..", "switch-stage.ts"), "utf8");
  t("スイッチの名簿に既定 off で載る", /name: "BRAIN_ANSWER_ONLY_NOTE", defaultStage: \{ kind: "off" \}/.test(ss));
}

console.log(`\n${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
