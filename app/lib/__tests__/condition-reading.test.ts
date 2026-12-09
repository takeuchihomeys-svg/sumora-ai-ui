// app/lib/__tests__/condition-reading.test.ts — お客様の LINE から条件の発言を種類ごとに読む（実行: npx tsx app/lib/__tests__/condition-reading.test.ts）
// 2026-10-06 ⑫ 竹内さん（質問4「入居時期いれる」・質問5「会話によって読みとる部分でたりていないところあればつける」）。本番の実物で
import { readConditionStatements, moveInStatementOf } from "../condition-reading";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, extra = "") => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name} ${extra}`); } };
const kinds = (s: string) => readConditionStatements(s).map((x) => x.kind).sort().join(",");

// 入居時期（本番の実物）
t("「11月1日入居希望です。」→ 11月1日", moveInStatementOf("11月1日入居希望です。") === "11月1日");
t("「入居は年内くらい」→ 年内", moveInStatementOf("駅近家賃12万以内\n入居は年内くらい\n2dk以上") === "年内");
t("「2028/3月以降入居」→ 2028/3月以降", moveInStatementOf("2028/3月以降入居\n4~7万\n2LDK") === "2028/3月以降", String(moveInStatementOf("2028/3月以降入居\n4~7万\n2LDK")));
t("「入居時期が12月中旬になりそうです」→ 12月中旬", moveInStatementOf("入居時期が12月中旬になりそうです") === "12月中旬");
// 読まない（物件1件の入居可能日の質問）
t("「最短でも入居可能日は11月中旬でしょうか？」は読まない", moveInStatementOf("最短でも入居可能日は11月中旬でしょうか？") === null);
t("「ここは最短11月中旬でしょうか？」は読まない", moveInStatementOf("ここは最短11月中旬でしょうか？") === null);
t("物件の URL つきは読まない", moveInStatementOf("https://suumo.jp/chintai/bc_1/ ここ11月入居できますか") === null);

// まとめて読む
t("R の文 → エリア", kinds("詳細ありがとうございます！\n\nちなみに旭区、都島区、城東区、阿倍野区、今里方面で同じような条件でお部屋はありますか？") === "エリア");
t("条件の一覧 → エリア・家賃・間取り・入居時期・設備（二人入居）", kinds("彼女と二人で住む部屋探してます。\n天王寺か阿倍野あたりで1LDK、家賃10万までで探せますか？\n入居は12月希望です") === ["エリア", "家賃", "間取り", "入居時期", "設備"].sort().join(","), kinds("彼女と二人で住む部屋探してます。\n天王寺か阿倍野あたりで1LDK、家賃10万までで探せますか？\n入居は12月希望です"));
t("「ちなみに1LDKじゃなくて2LDKとかないでしょうか？」→ 間取り", kinds("ちなみに1LDKじゃなくて\n2LDKとかないでしょうか？").includes("間取り"));
t("「梅田まで30分以内」→ 通勤", kinds("梅田まで30分以内で、家賃7万くらいまでの1Kか1DK探してます！").includes("通勤"));
t("「1階はNGです」→ NG", kinds("1階はNGでお願いします").includes("NG"));
t("「猫を飼っています」→ ペット", kinds("猫を1匹飼っているのでペット可でお願いします").includes("ペット"));
t("「独立洗面台が欲しい」→ 設備", kinds("独立洗面台がある部屋がいいです").includes("設備"));
// 誤って捉えない（物件1件への質問・物件の問い合わせ）
t("「ガスコンロはついてないのですか？」は条件にしない", kinds("ガスコンロはついてないのですか？") === "");
t("「ここ駐車場と駐輪場ありますか？」は条件にしない", kinds("ここ駐車場と駐輪場ありますか？") === "");
t("物件の URL＋号室は条件にしない", kinds("https://www.homes.co.jp/chintai/b-1522840038291/\nこの物件の見積もりと入居可能日を教えていただきたいです。") === "");
t("初期費用の金額は家賃にしない", !kinds("初期費用10万以下だと助かります").includes("家賃"));

t("「即入居可ですか、？」は読まない（物件の質問）", moveInStatementOf("ありがとうございます！\n即入居可ですか、？") === null);
t("物件の一覧の見出し「＜北摂エリア＞」はエリアにしない", !kinds("ありがとうございます。\n＜北摂エリア＞\n・サンハイツ101\n・レオパレスイルリビエル 102号室").includes("エリア"));
t("物件の話と同居の「近大周辺でも同じ条件で探して欲しい」はエリア", kinds("この物件だと初期費用はどのくらいでしょうか？\nあと、近大周辺でも同じ条件で探して欲しいです。。").includes("エリア"));

// 2026-12-09 作業員D（CONDITION_RENT_NO_MAN 既定 off）: 万の無い家賃の上限（30日の監査の実物2通＋q521）
{
  const rentOf = (s: string) => readConditionStatements(s).find((x) => x.kind === "家賃")?.value ?? null;
  const A = "了解です。 家賃6,5以下で探そうと考えます。 風呂．トイレ別、二階以上";
  const B = "できるだけ綺麗な築年数安い所で 1DK or 1LDK 内装白め 家賃13以内 （地名）らへんでお願いします";
  delete process.env.CONDITION_RENT_NO_MAN;
  t("off（既定）: 今までどおり読まない（実物 A・B）", rentOf(A) === null && rentOf(B) === null, `${rentOf(A)}/${rentOf(B)}`);
  process.env.CONDITION_RENT_NO_MAN = "on";
  t("on: 家賃6,5以下 → 6.5万以下", rentOf(A) === "6.5万以下", String(rentOf(A)));
  t("on: 家賃13以内 → 13万以内", rentOf(B) === "13万以内", String(rentOf(B)));
  t("on: 家賃は前回お伝えしてた7が限界 → 7万まで（q521）", rentOf("家賃は前回お伝えしてた7が限界です") === "7万まで", String(rentOf("家賃は前回お伝えしてた7が限界です")));
  t("on: 万のある言い方は今までどおり", rentOf("7万までで") === "7万まで", String(rentOf("7万までで")));
  for (const s of ["家賃は7日までに振り込みます", "家賃の支払いは7時までですか", "予算的に7階までが良いです", "家賃安めで駅から7分以内", "家賃より7帖以上が優先", "家賃は2ヶ月以内に", "家賃70000円まで", "家賃は100まで", "家賃の件は3人までで相談", "家賃と初期費用合わせて30まで"])
    t(`on: 誤読しない「${s}」`, rentOf(s) === null, String(rentOf(s)));
  delete process.env.CONDITION_RENT_NO_MAN;
}

// 2026-12-09 作業員D（CONDITION_KINDS_MORE 既定 off）: 広さ・築年数・階・駅近（30日の実物の言い方）。読みは condition-tiers の1か所
{
  const of = (s: string, k: string) => readConditionStatements(s).find((x) => x.kind === k)?.value ?? null;
  const SZ = "ご提案ありがとうございます。実際に内見してみて、できれば居室は7畳以上あるお部屋だとありがたいと思っております。";
  const AG = "すみませんお部屋、一人暮らし用で、トイレお風呂別、オートロック、家賃8万円、築5年までがいいです";
  const FL = "了解です。家賃6,5以下で探そうと考えます。風呂.トイレ別、二階以上";
  const NR = "もう少し駅から近い物件ないでしょうか";
  delete process.env.CONDITION_KINDS_MORE;
  t("off（既定）: 広さ・築年数・階・駅近は読まない", [of(SZ, "広さ"), of(AG, "築年数"), of(FL, "階"), of(NR, "徒歩")].every((x) => x === null));
  process.env.CONDITION_KINDS_MORE = "on";
  t("on: 居室は7畳以上 → 広さ 7帖以上", of(SZ, "広さ") === "7帖以上", String(of(SZ, "広さ")));
  t("on: 築5年まで → 築年数 5年以内", of(AG, "築年数") === "5年以内", String(of(AG, "築年数")));
  t("on: 二階以上 → 階 2階以上", of(FL, "階") === "2階以上", String(of(FL, "階")));
  t("on: 駅から近い → 徒歩 近め（10分以内・竹内さんの決め 12/09）", of(NR, "徒歩") === "近め（10分以内）", String(of(NR, "徒歩")));
  t("on: 数のある徒歩は今までどおり", of("駅近で徒歩10分以内がいいです", "徒歩") === "10分", String(of("駅近で徒歩10分以内がいいです", "徒歩")));
  t("on: 25平米以上 → 25㎡以上", of("25平米以上でお願いします", "広さ") === "25㎡以上", String(of("25平米以上でお願いします", "広さ")));
  t("on: 築浅物件 → 築浅（10年以内・竹内さんの決め 12/09）", of("築浅物件をピックアップしてください。", "築年数") === "築浅（10年以内）", String(of("築浅物件をピックアップしてください。", "築年数")));
  t("on: 新築 → 新築・築浅（10年以内）（新築は印）", of("新築がいいです", "築年数") === "新築・築浅（10年以内）", String(of("新築がいいです", "築年数")));
  t("on: 築浅5年以内 → 5年以内（数が先）", of("こちらに変更御願いします。築浅5年以内。", "築年数") === "5年以内", String(of("こちらに変更御願いします。築浅5年以内。", "築年数")));
  t("on: 広め → 広め（数を決めつけない）", of("子供が3人いるので少し広めがいいです！", "広さ") === "広め", String(of("子供が3人いるので少し広めがいいです！", "広さ")));
  for (const s of ["キッチン広めのパントリーや収納多め希望です。", "クローゼットは少し広めでキッチンはガスが希望。"]) t(`on: 部屋の一部の広さは広さにしない「${s}」`, of(s, "広さ") === null, String(of(s, "広さ")));
  // 欄の見出しだけ・こだわらない言い方・物件1件への質問・物件の話は読まない
  for (const s of ["5【築年数】⇒", "築年数：特になし", "【広さ】", "6【階数】⇒こだわりなし", "新築じゃなくても大丈夫です", "築年数は問いません", "広さは気にしません", "この部屋は何畳ありますか？", "ここは2階以上ですか？", "築20年の物件ですね", "洋室 3.5帖 洋室 3.1帖 LDK 10.8帖", "駅近じゃなくても大丈夫です"])
    t(`on: 読まない「${s}」`, ["広さ", "築年数", "階"].every((k) => of(s, k) === null) && of(s, "徒歩") === null, JSON.stringify(readConditionStatements(s)));
  delete process.env.CONDITION_KINDS_MORE;
}

console.log(`\n合計: ${pass}/${pass + fail}`); if (fail) process.exit(1);
