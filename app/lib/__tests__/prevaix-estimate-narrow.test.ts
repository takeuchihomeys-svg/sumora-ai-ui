// 実行: npx tsx app/lib/__tests__/prevaix-estimate-narrow.test.ts
// 2026-12-13 作業員W1: PREVAIX_ESTIMATE_NARROW（見積の番の語の読みを狭める・既定 off）
//   文は 30日の当て（scripts/audit-prevaix-boundary-v2.ts）で見積の行が当たった本番の番のお客様の文（名前は伏せた・会話 id の頭8字）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ESTIMATE_TURN_RE, estimateTurnNarrowText, prevAixEstimateNarrowOn } from "../aix-boundary";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, note = "") { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${note}`); } }
const withEnv = <T>(v: string | undefined, f: () => T): T => { const o = process.env.PREVAIX_ESTIMATE_NARROW; if (v == null) delete process.env.PREVAIX_ESTIMATE_NARROW; else process.env.PREVAIX_ESTIMATE_NARROW = v; try { return f(); } finally { if (o == null) delete process.env.PREVAIX_ESTIMATE_NARROW; else process.env.PREVAIX_ESTIMATE_NARROW = o; } };
const on = (s: string) => withEnv("on", () => ESTIMATE_TURN_RE.test(s));
const off = (s: string) => withEnv(undefined, () => ESTIMATE_TURN_RE.test(s));

console.log("スイッチ");
t("既定 off", prevAixEstimateNarrowOn({}) === false);
t("=on で on", prevAixEstimateNarrowOn({ PREVAIX_ESTIMATE_NARROW: "on" }) === true);
const ss = readFileSync(join(__dirname, "..", "switch-stage.ts"), "utf8");
t("段階の名簿に既定 off で載っている", /\{ name: "PREVAIX_ESTIMATE_NARROW", defaultStage: \{ kind: "off" \} \}/.test(ss));
t("brain-core は ab.ESTIMATE_TURN_RE.test のまま（行を足さない）", /ab\.ESTIMATE_TURN_RE\.test\(/.test(readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8")));
t("RegExp のまま（match・source が使える）", ESTIMATE_TURN_RE instanceof RegExp && ESTIMATE_TURN_RE.source === "見積|初期費用|費用|いくら|おいくら" && "初期費用知りたい".match(ESTIMATE_TURN_RE)?.[0] === "初期費用");

// 外す型（スタッフは最初の挨拶＋探す約束の返信・見積の AIX は0）
const FORM_54f4 = "▶︎【お部屋お探し中！】 （ご希望のお部屋探しご条件） ①【ご入居の時期】⇒早め ②【ご希望の家賃（◯万円〜◯万円）】⇒10万以内 ③【希望の広さ・間取り】⇒最大1LDK ⑥【ご希望の駅徒歩分数】⇒特になし ⑦【初期費用の限度額】⇒なるべく休め ⑧【その他ご要望あれば】⇒";
const FORM_51bd = "❷【お部屋お探し中！】 （ご希望のお部屋探しご条件） ⑥【ご希望の駅徒歩分数】⇒特になし ⑦【初期費用の限度額】⇒140000くらいで押されれば ⑧【その他ご要望あれば】⇒";
const FORM_821c = "⑥【ご希望の駅徒歩分数】⇒こだわらない ⑦【初期費用の限度額】⇒特にないが敷礼ゼロだと嬉しい ⑧【その他ご要望あれば】⇒";
const COND = [
  ["516631e4 初期費用ゼロの物件", "お世話になっております。 浪速区、天王寺区エリアで１LDK初期費用ゼロの物件ありますでしょうか？"],
  ["65c2df5b 初期費用○円くらいの物件", "ほか、西宮市の下辺りで1LDKから家賃80000円くらいで初期費用50000円くらいの物件あったりしますか"],
  ["43e1cbb5 初期費用を安く済ませたくて", "初めまして😊 Threadsの投稿を拝見して、LINE追加させて頂きました！ 引っ越しを考えてるんですが、初期費用を安く済ませたくてご相談に乗って頂きたいです！"],
  ["57d1c516 なるべく初期費用抑えられる物件", "心斎橋 あたりのミナミ徒歩圏内でなるべく初期費用抑えられる物件をいくつか候補頂きたいです！"],
  ["d4d6f389 初期費用もできるだけ抑えたい", "・1月末頃入居希望 初期費用もできるだけ抑えたいと考えています。"],
  ["b375bb14 できるだけ初期費用は安くしたい", "入居時期 急ぎ 家賃は15万ぐらい 1LDK 築浅 梅田から堀江ぐらいまでならどこでも 10分以内 できるだけ初期費用は安くしたい 現在、任意整理中なんですがいけますか？"],
] as const;
console.log("外す型（off では当たる・on では当たらない）");
for (const [n, s] of [["54f412ce 条件フォーム ⑦【初期費用の限度額】", FORM_54f4], ["51bdf318 条件フォーム（❷・金額）", FORM_51bd], ["82c4d3e8 フォームの値に敷礼ゼロ", FORM_821c], ...COND] as const) t(n, off(s) && !on(s), `off=${off(s)} on=${on(s)} 残り「${estimateTurnNarrowText(s)}」`);

// 残す型（竹内さん 12/12 b7836765「送った物件の初期費用はいくら？は基本は見積書」・見積の依頼・追いの問い）
const KEEP = [
  ["7d5c6008 この物件の初期費用教えて", "出てないんですか💦 この物件の初期費用教えてください <URL>"],
  ["af1911b6 この物件だとお見積もり", "ありがとうございます 何度もすみません💦 この物件だとお見積もりどうなりますでしょうか？💦"],
  ["4e5daff0 ここは初期費用いくらくらい", "初期費用が思ってたよりもかなり高めですね。 調べて貰ったのにすみません、 ここは初期費用いくらくらいになりそうですか？"],
  ["af78236a 初期費用の金額がいくらか", "お世話になっております！ 先日はお見積りありがとうございました！ 現在下記物件への転居を検討しております。 ご紹介可能か、また初期費用の金額がいくらかご教示いただきたいです"],
  ["3bc32fb5 礼金と鍵交換費用", "礼金と鍵交換費用はかかりそうですか？🤔"],
  ["af78236a 他社の見積の画像（【見積書・…】の後に ⇒ が無い）", "本日行って確認しました！ [画像] 【見積書・初期費用の明細】 賃用の概算計算書 作成日 2026/12/11"],
  ["見積の語そのもの", "見積もりお願いします"],
  ["フォームの後に見積の依頼を足した番", `${FORM_54f4}\nあとこの物件の見積もりも頂けますか`],
  ["初期費用は安いですか（問い・条件でない）は残す", "この部屋の初期費用はおいくらですか"],
] as const;
console.log("残す型（off でも on でも当たる）");
for (const [n, s] of KEEP) t(n, off(s) && on(s), `off=${off(s)} on=${on(s)} 残り「${estimateTurnNarrowText(s)}」`);

console.log("当たらない文は on でも当たらない");
t("内覧のお願い", !off("内覧お願いします") && !on("内覧お願いします"));

console.log(`prevaix-estimate-narrow: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
