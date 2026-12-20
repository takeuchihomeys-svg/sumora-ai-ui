// app/lib/final-check-sns-source.ts
// 最終チェック（rule_check）の SNS 言及の禁止（ai_prompt_rules GLOB-TIKTOK-001「TikTok・YouTube・SNS・インターネット上の情報への言及は絶対禁止」）の
// 例外: お客様が送ってきた元（TikTok の URL・「インスタで見た」等）を受ける言い方は外す（純関数・依存なし）。
//
// 2026-12-10 作業員F（統括役の指示「rule_check の SNS の例外（お客様が送ってきた元を受ける言い方は除く）・スイッチ既定 off」）:
//   4e457b81（12/10 04:48Z・初回）: お客様は TikTok の URL だけを送り、下書き「お送り頂きましたTikTokのお部屋の募集状況確認させて頂きます」に
//   rule_check が「TikTok に言及・SNS の言及は禁止」の RULE_VIOLATION を付けた（ブレインの判断と逆で brain_overruled に止まった）。
//   スタッフも同じ形（TikTok のお部屋）で送っている。禁止の本旨は「こちらから SNS の情報を持ち出さない」で、お客様の送った元の復唱ではない。
// 外す条件（全部そろった時だけ）:
//   ① rule_check の RULE_VIOLATION で、指摘か引用が SNS（TikTok・Instagram・YouTube・SNS・インターネット）を言う
//   ② 引用に出る SNS の名前を、お客様の発言（語か URL のドメイン）がすでに言っている（引用が「SNS」等の総称だけの時は、お客様がどれか1つを言っていればよい）
//   ③ 引用が受ける言い方（お送り頂いた／送って頂いた／ご覧になった／拝見 等）を含む
//   こちらから持ち出す言い方（「TikTokで話題の」「インスタでも紹介中」）は③で外れないので残る。
// 戻す: FINAL_CHECK_SNS_SOURCE_ECHO（stagedOn・既定 off）

import { stagedOnGlobal } from "./staged-global";

type Platform = "tiktok" | "instagram" | "youtube";

const PLATFORM_RES: Array<{ id: Platform; re: RegExp }> = [
  { id: "tiktok", re: /tik\s?tok|ティック\s?トック|ティクトク|ティックトク/i },
  { id: "instagram", re: /instagram|insta(?:gram)?\b|インスタ(?:グラム)?/i },
  { id: "youtube", re: /youtube|youtu\.be|ユーチューブ|ようつべ/i },
];
const GENERIC_RE = /SNS|ＳＮＳ|インターネット|ネット上/i;
const RECEIVE_RE = /(お送り(?:頂|いただ|下さ|くださ)|送って(?:頂|いただ|下さ|くださ)|送信(?:頂|いただ)|ご共有|共有(?:頂|いただ)|拝見|ご覧に?な|ご覧(?:頂|いただ)|見て(?:頂|いただ)|頂きました|いただきました|頂いた|いただいた|ご紹介(?:頂|いただ))/;

function platformsIn(text: string): Platform[] {
  const t = String(text ?? "");
  return PLATFORM_RES.filter((p) => p.re.test(t)).map((p) => p.id);
}

/** 引用が SNS の言及を含むか（名前か総称） */
function mentionsSns(text: string): boolean {
  return platformsIn(text).length > 0 || GENERIC_RE.test(String(text ?? ""));
}

/** 引用の SNS の言及が、お客様の送ってきた元を受ける言い方か */
export function snsSourceEchoAllowed(evidence: string, customerText: string): boolean {
  const ev = String(evidence ?? "");
  if (!mentionsSns(ev)) return false;
  if (!RECEIVE_RE.test(ev)) return false;
  const custPlatforms = platformsIn(customerText);
  if (custPlatforms.length === 0) return false;
  const evPlatforms = platformsIn(ev);
  if (evPlatforms.length === 0) return true; // 総称（SNS・インターネット）だけ: お客様がどれか1つを言っていればよい
  return evPlatforms.every((p) => custPlatforms.includes(p));
}

/** rule_check の SNS 言及の RULE_VIOLATION で、お客様の送った元を受ける言い方に付いた物か（外してよいか） */
export function isSnsSourceEchoMisfire(pass: string, code: string, message: string, evidence: string, customerText: string): boolean {
  if (pass !== "rule_check" || code !== "RULE_VIOLATION") return false;
  if (!mentionsSns(message) && !mentionsSns(evidence)) return false;
  return snsSourceEchoAllowed(evidence, customerText);
}

/** 既定 off（段階で読む・FINAL_CHECK_SNS_SOURCE_ECHO）。画面からも読まれる final-check から呼ぶので staged-global の口で読む */
export function snsSourceEchoOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return stagedOnGlobal("FINAL_CHECK_SNS_SOURCE_ECHO", env);
}
