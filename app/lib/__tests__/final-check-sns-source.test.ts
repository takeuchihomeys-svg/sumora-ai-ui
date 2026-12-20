// rule_check の SNS 言及の禁止の例外（app/lib/final-check-sns-source.ts）のテスト（自己完結ハーネス）
// 2026-12-10 作業員F（統括役）。指摘・引用・お客様の発言は 4e457b81 の実物（URL の id は伏せた）。
// 実行: npx tsx app/lib/__tests__/final-check-sns-source.test.ts
import { isSnsSourceEchoMisfire, snsSourceEchoAllowed, snsSourceEchoOn } from "../final-check-sns-source";

let passed = 0, failed = 0; const failures: string[] = [];
function it(name: string, fn: () => void) {
  try { fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { failed++; failures.push(name); console.log(`  ✗ ${name}\n      ${e instanceof Error ? e.message : String(e)}`); }
}
function eq<T>(a: T, b: T) { if (a !== b) throw new Error(`expected ${String(b)} got ${String(a)}`); }

const MSG = "顧客向け返信でTikTokに言及していますが、SNS・インターネット上の情報への言及は禁止されています。";
const EV = "お送り頂きましたTikTokのお部屋";
const CUST_URL = "https://vt.tiktok.com/XXXXXXXX/";

it("4e457b81 実物: TikTok の URL を送ったお客様への「お送り頂きましたTikTokのお部屋」は外す", () => {
  eq(isSnsSourceEchoMisfire("rule_check", "RULE_VIOLATION", MSG, EV, CUST_URL), true);
});
it("お客様が言葉で「インスタで見た」→「インスタで見て頂いたお部屋」は外す", () => {
  eq(isSnsSourceEchoMisfire("rule_check", "RULE_VIOLATION", "SNSへの言及は禁止", "インスタで見て頂いたお部屋", "インスタで見たこの部屋空いてますか"), true);
});
it("総称の「SNS」だけの引用でも、お客様がどれかを送っていれば外す", () => {
  eq(snsSourceEchoAllowed("SNSでご覧になったお部屋", CUST_URL), true);
});
it("お客様が何も SNS を言っていなければ残す", () => {
  eq(isSnsSourceEchoMisfire("rule_check", "RULE_VIOLATION", MSG, EV, "この部屋空いてますか"), false);
});
it("お客様は TikTok・こちらは Instagram を言う（別の元）は残す", () => {
  eq(isSnsSourceEchoMisfire("rule_check", "RULE_VIOLATION", MSG, "お送り頂きましたInstagramのお部屋", CUST_URL), false);
});
it("こちらから持ち出す言い方（TikTokで話題の）は受ける言い方でないので残す", () => {
  eq(isSnsSourceEchoMisfire("rule_check", "RULE_VIOLATION", MSG, "TikTokで話題のお部屋です", CUST_URL), false);
});
it("rule_check 以外・RULE_VIOLATION 以外は触らない", () => {
  eq(isSnsSourceEchoMisfire("context_check", "RULE_VIOLATION", MSG, EV, CUST_URL), false);
  eq(isSnsSourceEchoMisfire("rule_check", "FABRICATED_PROPERTY", MSG, EV, CUST_URL), false);
});
it("SNS と関係ない RULE_VIOLATION（引用に SNS が無い）は触らない", () => {
  eq(isSnsSourceEchoMisfire("rule_check", "RULE_VIOLATION", "文末の？は禁止", "いかがでしょうか？", CUST_URL), false);
});
it("instant 等の英語は Instagram と読まない", () => {
  eq(snsSourceEchoAllowed("お送り頂きましたinstantのお部屋", "instant"), false);
});
it("スイッチは既定 off・=on で on", () => {
  eq(snsSourceEchoOn({}), false);
  eq(snsSourceEchoOn({ FINAL_CHECK_SNS_SOURCE_ECHO: "on" }), true);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) { console.log(failures.join("\n")); process.exit(1); }
