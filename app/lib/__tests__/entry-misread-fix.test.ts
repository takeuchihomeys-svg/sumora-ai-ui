// 2026-12-10 作業員C（aya ae321772）: 入口の読み違い2つ＋書き直しの今の日時（実物の本文をそのまま使う）
import { ESTIMATE_REQUEST_WISH_RE, estimateRequestWish, textForFormCheck, isImageReadText } from "../entry-misread-fix";
import { isMisumoriContextAppropriate } from "../estimate-context";
import { isConditionFormMessage } from "../reply-context";

let fail = 0;
const ok = (c: boolean, m: string) => { if (!c) { fail++; console.error("NG", m); } else console.log("OK", m); };
const ON = { ESTIMATE_REQUEST_ITADAKITAI: "on", IMAGE_READ_NOT_FORM: "on" };

const AYA = "お世話になっております。\n\nこちらの物件の初期費用の見積もりいただきたいです！";
const IMG = "[画像] 【物件の画面（ポータル）】\nレーベンハイム諏訪\n\n【物件情報】\n号室：301\n賃料：55,000円\n\n【初期費用項目】\n- ①火災保険（コンビニ）\n- ②初回保証料\n- ③鍵の交換費用\n\n【その他費用】\n鍵交換料：22,000円（税込）\n初回80%";
const FORM = "▶︎【お部屋お探し中！】\n①【ご入居の時期】⇒来年\n②【ご希望の家賃（〜10万円）】⇒\n③【希望の広さ・間取り】⇒1LDK2DK2LDK\n⑤【ご希望のエリア・駅名】⇒長田駅";

// A
ok(ESTIMATE_REQUEST_WISH_RE.test(AYA), "A: 見積もりいただきたい は依頼の言い方");
ok(!estimateRequestWish(AYA, {}), "A: off は今まで通り");
ok(estimateRequestWish(AYA, ON), "A: on で依頼");
ok(!ESTIMATE_REQUEST_WISH_RE.test("お送り頂いた見積書ありがとうございます"), "A: 見積書のお礼は依頼でない");
ok(ESTIMATE_REQUEST_WISH_RE.test("見積もりをお願いしたいです"), "A: お願いしたい");

const est = (env: Record<string, string>) => {
  const prev = { ...process.env };
  Object.assign(process.env, env);
  try {
    return isMisumoriContextAppropriate({ customerMessage: AYA, recentCustomerMessages: [IMG], lastStaffMessage: "ayaさん\nお世話になっております！！\nお引越し時期変更の件かしこまりました😊！！", sentPropertiesCount: 2, estimatePromised: true, estimateActuallySent: true, hasCustomerImage: true } as never);
  } finally { for (const k of Object.keys(env)) { if (prev[k] === undefined) delete process.env[k]; else process.env[k] = prev[k]; } }
};
ok(est({}).mode === "echo_only", "A: off は aya の番が echo_only（今の誤り）");
ok(est({ ESTIMATE_REQUEST_ITADAKITAI: "on" }).mode === "declare", "A: on は aya の番が declare（最大限割引の御見積書を作成しお送り）");

// B
ok(isImageReadText(IMG), "B: 画像の読みの札");
ok(textForFormCheck(IMG, {}) === IMG, "B: off はそのまま");
ok(textForFormCheck(IMG, ON) === "", "B: on は画像の読みを外す");
ok(textForFormCheck(AYA + "\n" + IMG, ON).trim() === AYA.trim(), "B: 添えた文は残す");
ok(isConditionFormMessage(IMG), "B: off は画像の読みを条件フォームと読む（今の誤り）");
{
  process.env.IMAGE_READ_NOT_FORM = "on";
  ok(!isConditionFormMessage(IMG), "B: on は画像の読みを条件フォームと読まない");
  ok(isConditionFormMessage(FORM), "B: on でもお客様の書いた条件フォームはフォーム");
  ok(isConditionFormMessage(FORM + "\n" + IMG), "B: フォームの後に画像の読みが付いてもフォーム");
  delete process.env.IMAGE_READ_NOT_FORM;
}

if (fail) { console.error(`${fail} NG`); process.exit(1); }
console.log("all OK");
