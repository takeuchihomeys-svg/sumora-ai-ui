// npx tsx app/lib/__tests__/first-contact-area-ask.test.ts
// 2026-12-02 夜 作業員D: 初回のフォームでエリアが指定なしなら、ピックアップの約束にせずエリアを聞き直す（q481）
import { firstContactAreaAsk, formAreaOf } from "../first-contact-area-ask";

let ok = 0, ng = 0;
const t = (name: string, cond: boolean, detail?: unknown) => { if (cond) { ok++; console.log(`  OK  ${name}`); } else { ng++; console.log(`  NG  ${name}`, detail ?? ""); } };

const form = (area: string) => `▶︎【お部屋お探し中！】\n\n（ご希望のお部屋探しご条件）\n①【ご入居の時期】⇒12月前半\n②【ご希望の家賃（◯万円〜◯万円）】⇒9万円以内\n③【希望の広さ・間取り】⇒1LDK以上(2人で住める広さ)\n④【希望築年数】出来れば新しい方がいい\n⑤【ご希望のエリア・駅名】⇒${area}\n⑥【ご希望の駅徒歩分数】⇒15分以内\n⑦【初期費用の限度額】⇒30万\n⑧【その他ご要望あれば】⇒和室NG`;

t("フォームの⑤を読む", formAreaOf([form("駅チカであれば問わない")]) === "駅チカであれば問わない", formAreaOf([form("駅チカであれば問わない")]));
const q481 = firstContactAreaAsk({ formSent: true, conditionTexts: [form("駅チカであれば問わない")] });
t("q481「駅チカであれば問わない」はピックアップにしない", q481.skipPickup && q481.why === "area_none", q481);
t("q481 は聞き直しの1行を返す", /エリア/.test(q481.line) && /聞き直/.test(q481.line), q481.line);
t("「特になし」も聞き直す", firstContactAreaAsk({ formSent: true, conditionTexts: [form("特になし")] }).skipPickup);
t("「梅田・本町」はそのまま（ピックアップしてよい）", !firstContactAreaAsk({ formSent: true, conditionTexts: [form("梅田・本町")] }).skipPickup);
t("「京橋に行きやすいエリア」はそのまま", !firstContactAreaAsk({ formSent: true, conditionTexts: [form("京橋行きやすいエリア、東淀川なども")] }).skipPickup);
t("フォームが来ていない初回は何もしない", !firstContactAreaAsk({ formSent: false, conditionTexts: [form("駅チカであれば問わない")] }).skipPickup);
t("フォームの⑤が無く登録のエリアが「どこでも」も聞き直す", firstContactAreaAsk({ formSent: true, conditionTexts: ["9万以内で1LDK探してます"], known: { desired_area: "どこでも" } }).why === "area_none");
t("フォームの⑤が無く登録のエリアも無い時は missing で聞き直す", firstContactAreaAsk({ formSent: true, conditionTexts: ["9万以内で1LDK探してます"], known: { rent_max: 90000 } }).why === "area_missing");
t("フォームの⑤が具体なら登録の欄が空でもそのまま", !firstContactAreaAsk({ formSent: true, conditionTexts: [form("天満橋")], known: {} }).skipPickup);

console.log(`\n結果: ${ok} OK / ${ng} NG`);
if (ng) process.exit(1);
