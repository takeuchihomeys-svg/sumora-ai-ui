// 2026-11-30 作業員L（台帳の on と本番の照らし）
// 実行: npx tsx scripts/lib/__tests__/ledger-on-prod.test.ts
import assert from "node:assert/strict";
import { prodOnOf, ledgerOnProdMismatches, ledgerOnProdGaps, ledgerOnProdMorningLine, type LifeLedgerRow } from "../ledger-on-prod";

const L = (id: number, stage: string, switch_default: string | null = null) => ({ id, stage, owner: "作業員L", switch_default });
// 決め方の順: 本番の env → 段階 → コードの既定 → 台帳の既定
assert.deepEqual(prodOnOf({ prod: "on", staged: "off", code: "off", ledger: L(1, "on") }).on, "on");
assert.deepEqual(prodOnOf({ prod: null, staged: "pct:10", code: "off", ledger: L(1, "on") }).on, "on");
assert.deepEqual(prodOnOf({ prod: null, staged: "yuma", code: "on", ledger: L(1, "on") }).on, "off");
assert.deepEqual(prodOnOf({ prod: null, staged: null, code: "shadow", ledger: L(1, "on") }).on, "shadow");
assert.deepEqual(prodOnOf({ prod: null, staged: null, code: null, ledger: L(1, "on", "off") }), { on: "off", by: "台帳の既定=off（コードの既定が読めない）", weak: true });
assert.deepEqual(prodOnOf({ prod: null, staged: null, code: null, ledger: L(1, "on") }).on, "unknown");
const rows: LifeLedgerRow[] = [
  { sw: "SEND_COMBO_TABLE", code: null, prod: null, staged: null, ledger: L(407, "on", "off") },
  { sw: "A_ON", code: "on", prod: null, staged: null, ledger: L(1, "on") },
  { sw: "B_SHADOW", code: "shadow", prod: null, staged: null, ledger: L(2, "done") },
  { sw: "C_OFF_BUT_BUILT", code: "off", prod: null, staged: null, ledger: L(3, "built_off") },
  { sw: "D_UNKNOWN", code: null, prod: null, staged: null, ledger: L(4, "on") },
];
const m = ledgerOnProdMismatches(rows);
assert.equal(m.checked, 4, "台帳の on・done だけ");
assert.deepEqual(m.off.map((x) => x.sw), ["SEND_COMBO_TABLE"]);
assert.deepEqual(m.shadow.map((x) => x.sw), ["B_SHADOW"]);
assert.deepEqual(m.unknown.map((x) => x.sw), ["D_UNKNOWN"]);
const g = ledgerOnProdGaps(m, "2026-11-30");
assert.equal(g.length, 1); assert.equal(g[0].cause, "counting"); assert.equal(g[0].ledgerId, 407);
assert.equal(ledgerOnProdMorningLine(m), "- 台帳の on と本番の照らし（台帳 on・done 4行）: 本番 off 1（#407 SEND_COMBO_TABLE・うち台帳の既定で決めた 1）・記録だけで動いている 1・読めない 1");
console.log("ledger-on-prod ok 4");
