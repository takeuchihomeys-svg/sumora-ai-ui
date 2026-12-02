// 2026-11-29 作業員L（竹内さんの決定 11/29・KB 380bc8eb）: 支払いの文の順（COMPANY_FACT_PAYMENT_TRANSFER_FIRST・既定 off・段階で読む）
// 実行: npx tsx app/lib/__tests__/payment-transfer-first.test.ts
import assert from "node:assert/strict";
import { paymentTransferFirstOn, CREDIT_CARD_FACT_TRANSFER_FIRST, matchCompanyFacts } from "../company-facts";
import { STAGED_SWITCHES } from "../switch-stage";

assert.equal(paymentTransferFirstOn({}), false, "既定 off＝今の文のまま");
assert.equal(paymentTransferFirstOn({ COMPANY_FACT_PAYMENT_TRANSFER_FIRST: "on" }), true);
assert.ok(STAGED_SWITCHES.some((r) => r.name === "COMPANY_FACT_PAYMENT_TRANSFER_FIRST" && r.defaultStage.kind === "off"), "段階の名簿に既定 off");
assert.match(CREDIT_CARD_FACT_TRANSFER_FIRST, /お振込での一括が基本/);
assert.match(CREDIT_CARD_FACT_TRANSFER_FIRST, /3\.24%/);
const cc = () => matchCompanyFacts("初期費用の分割払いとか対応可能でしょうか").find((f) => f.id === "credit_card");
assert.ok(cc(), "分割の問いで credit_card が当たる");
const prev = process.env.COMPANY_FACT_PAYMENT_TRANSFER_FIRST;
assert.doesNotMatch(cc()!.fact, /お振込での一括が基本/, "off の時は今の文");
process.env.COMPANY_FACT_PAYMENT_TRANSFER_FIRST = "on";
assert.match(cc()!.fact, /お振込での一括が基本/, "on の時は振込を先に");
if (prev === undefined) delete process.env.COMPANY_FACT_PAYMENT_TRANSFER_FIRST; else process.env.COMPANY_FACT_PAYMENT_TRANSFER_FIRST = prev;
console.log("payment-transfer-first ok 8");
