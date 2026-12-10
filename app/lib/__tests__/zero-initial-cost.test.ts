// npx tsx app/lib/__tests__/zero-initial-cost.test.ts
// 2026-12-10 作業員L2（竹内さんの決め 12/10・KB 0dfb586e）: 言い切りの「初期費用ゼロ」→ 敷金礼金なし＋AD2ヶ月以上。
//   「抑えたい」（P1 483b3f92）の線と混ぜないことを分けて確かめる。お客様の文は本番 516631e4 の1通目の言い方（名前なし）・物件は作った文
import assert from "node:assert/strict";
import { zeroInitialPhrase, hasZeroInitialCost, zeroInitialFill, withZeroInitialFill, zeroInitAdCode, zeroInitialCostOn, ZERO_INIT_SHIKIREI_TEXT } from "../zero-initial-cost";
import { addedText } from "../cond-text-numeric";
import { buildCustomerProfile, judgeProperty, parsePropertyFacts, ngHitCodes } from "../property-brain";
import { itemizeWants } from "../customer-wants";

const EXT_RE = /敷礼なし|敷金[・･]?礼金なし|敷金礼金0|敷金0礼金0|敷0礼0|敷礼0|初期費用.*抑/; // chrome-extension/background.js _detectShikireiFlag の網（写し・読むだけ）
const KAWA = "浪速区、天王寺区エリアで１LDK初期費用ゼロの物件ありますでしょうか？";
let n = 0; const ok = (c: unknown, m: string) => { assert.ok(c, m); n++; };

// 1. 言い切りの読み（ゼロの線）
for (const s of [KAWA, "初期費用0円の物件", "初期費用なしで探してます", "初期費用は無しがいい", "初期費用がかからない部屋", "ゼロゼロ物件希望", "初期０円"]) ok(zeroInitialPhrase(s), `ゼロ: ${s}`);
ok(!EXT_RE.test(KAWA), "実物の言い方は今の拡張の網に当たらない（直す前の穴）");
// 2. 「抑えたい」の線（483b3f92）は当たらない
for (const s of ["初期費用を抑えたい", "初期費用はなるべく安く", "できれば初期費用ゼロだと嬉しい", "初期費用ゼロに近い物件", "初期費用はゼロでなくても大丈夫", "初期費用10万以内", "初期費用0.5ヶ月", "初期費用は気にしない"]) ok(!zeroInitialPhrase(s), `ゼロではない: ${s}`);

// 3. 欄に足す（関所の入口）
const cur = { preferences: "南向き", other_requests: null };
const f = zeroInitialFill({ other_requests: KAWA }, cur, addedText);
ok(f && f.preferences === `南向き・${ZERO_INIT_SHIKIREI_TEXT}`, `足す: ${JSON.stringify(f)}`);
ok(EXT_RE.test(f!.preferences), "足した文は拡張の敷礼なしの網に当たる");
ok(!/AD/.test(f!.preferences), "preferences（ブレインに届く）に AD の字は書かない");
ok(zeroInitialFill({ other_requests: KAWA }, { preferences: "敷金礼金なし", other_requests: null }, addedText) === null, "既に敷礼なし→足さない");
ok(zeroInitialFill({ other_requests: KAWA }, { preferences: null, other_requests: KAWA }, addedText) === null, "新しく足された文字でなければ足さない");
ok(zeroInitialFill({ other_requests: "初期費用を抑えたい" }, cur, addedText) === null, "抑えたい は足さない");
ok(zeroInitialFill({ rent_max: 80000 }, cur, addedText) === null, "文字の列が無い書き込み");
const fresh = zeroInitialFill({ other_requests: KAWA }, null, addedText);
ok(fresh?.preferences === ZERO_INIT_SHIKIREI_TEXT, "空の行");
ok(fresh && zeroInitialFill({ preferences: fresh.preferences }, { preferences: null, other_requests: KAWA }, addedText) === null, "2回目は足さない");
// スイッチ
const prevSw = process.env.ZERO_INITIAL_COST_COND;
delete process.env.ZERO_INITIAL_COST_COND;
ok(!zeroInitialCostOn({}), "既定 off");
const conds = { other_requests: KAWA };
ok(withZeroInitialFill(conds, cur, addedText, { env: {} }) === conds, "off は何もしない");
ok((withZeroInitialFill(conds, cur, addedText, { env: { ZERO_INITIAL_COST_COND: "on" } }) as { preferences?: string }).preferences?.includes(ZERO_INIT_SHIKIREI_TEXT), "on で足す");

// 4. 札の決め
const on = { ZERO_INITIAL_COST_COND: "on" };
ok(zeroInitAdCode(true, 2, on)?.code === "ZERO_INIT_AD_OK", "AD2");
ok(zeroInitAdCode(true, 1.995, on)?.code === "ZERO_INIT_AD_OK", "端数の丸め");
ok(zeroInitAdCode(true, 1.5, on)?.code === "ZERO_INIT_AD_UNDER_2" && zeroInitAdCode(true, 1.5, on)?.hold, "AD1.5 は保留");
ok(zeroInitAdCode(true, null, on)?.code === "ZERO_INIT_AD_UNKNOWN" && zeroInitAdCode(true, null, on)?.hold, "読めない AD は保留（外さない）");
ok(zeroInitAdCode(false, 1, on) === null, "ゼロでない方には付かない");
ok(zeroInitAdCode(true, 1, {}) === null, "off は付かない");

// 5. 採点（judgeProperty）で2つの線を分ける
const today = new Date("2026-12-10T00:00:00Z");
const J = (summary: string, cust: Record<string, unknown>) => judgeProperty(parsePropertyFacts(summary), buildCustomerProfile(cust, [], [], null, { today }), 0, {});
const ZZ_AD2 = "【1】A 101\n95,000円\n1LDK\n敷なし 礼なし\n○○駅 徒歩4分\nAD 2ヶ月";
const ZZ_AD1 = "【2】B 101\n95,000円\n1LDK\n敷なし 礼なし\n○○駅 徒歩4分\nAD 1ヶ月";
const ZZ_ADX = "【3】C 101\n95,000円\n1LDK\n敷なし 礼なし\n○○駅 徒歩4分";
const NOT_ZZ_AD2 = "【4】D 101\n95,000円\n1LDK\n敷金1ヶ月 礼金1ヶ月\n○○駅 徒歩4分\nAD 2ヶ月";
const zeroCust = { rent_max: 100000, floor_plan: "1LDK", other_requests: "1LDK初期費用ゼロの物件", preferences: ZERO_INIT_SHIKIREI_TEXT };
const lowCust = { rent_max: 100000, floor_plan: "1LDK", other_requests: "初期費用を抑えたい" };
try {
  process.env.ZERO_INITIAL_COST_COND = "on";
  const a2 = J(ZZ_AD2, zeroCust), a1 = J(ZZ_AD1, zeroCust), ax = J(ZZ_ADX, zeroCust), nz = J(NOT_ZZ_AD2, zeroCust);
  ok(a2.reasonCodes.includes("ZERO_INIT_AD_OK") && a2.verdict !== "drop", `ゼロ・AD2: ${a2.reasonCodes}`);
  ok(a1.reasonCodes.includes("ZERO_INIT_AD_UNDER_2") && a1.verdict === "hold", `ゼロ・AD1 は保留: ${a1.verdict} ${a1.reasonCodes}`);
  ok(ax.reasonCodes.includes("ZERO_INIT_AD_UNKNOWN") && ax.verdict === "hold", `ゼロ・AD 読めない は保留（外さない）: ${ax.verdict}`);
  ok(!ngHitCodes(ax.reasonCodes).includes("ZERO_INIT_AD_UNKNOWN"), "読めない AD はお客様の NG に数えない");
  ok(nz.reasonCodes.includes("INITIAL_COST_NOT_ZERO") && nz.verdict === "hold", `ゼロ・敷礼あり は今まで通り保留: ${nz.reasonCodes}`);
  ok(a2.score > a1.score, "AD2 が AD1 より上");
  // 抑えたい の線: AD の札は付かない（敷礼0の点・敷礼ありの保留は今まで通り）
  for (const s of [ZZ_AD2, ZZ_AD1, ZZ_ADX]) { const r = J(s, lowCust); ok(!r.reasonCodes.some((c) => c.startsWith("ZERO_INIT_")), `抑えたい に AD の札は付かない: ${r.reasonCodes}`); }
  ok(J(ZZ_AD1, lowCust).verdict !== "hold" || !J(ZZ_AD1, lowCust).reasonCodes.includes("ZERO_INIT_AD_UNDER_2"), "抑えたい は AD1 で保留にしない");
  // 項目（画面・AIX）
  const items = itemizeWants(zeroCust as never);
  ok(items.some((i) => i.key === "other:zero_initial_cost" && /AD2ヶ月以上/.test(i.label) && i.search), `項目: ${items.map((i) => i.label)}`);
  ok(!items.some((i) => i.key === "other:low_initial_cost"), "ゼロの方に 抑えたい の項目を重ねない");
  const lowItems = itemizeWants(lowCust as never);
  ok(lowItems.some((i) => i.key === "other:low_initial_cost") && !lowItems.some((i) => i.key === "other:zero_initial_cost"), "抑えたい の項目は今まで通り");
  // off は今まで通り
  delete process.env.ZERO_INITIAL_COST_COND;
  ok(!J(ZZ_AD1, zeroCust).reasonCodes.some((c) => c.startsWith("ZERO_INIT_")), "off は札なし");
  ok(!itemizeWants(zeroCust as never).some((i) => i.key === "other:zero_initial_cost"), "off は項目なし");
} finally {
  if (prevSw == null) delete process.env.ZERO_INITIAL_COST_COND; else process.env.ZERO_INITIAL_COST_COND = prevSw;
}
ok(hasZeroInitialCost({ other_requests: KAWA }) && !hasZeroInitialCost({ other_requests: "初期費用を抑えたい" }), "hasZeroInitialCost");
console.log(`zero-initial-cost: ${n} OK`);
