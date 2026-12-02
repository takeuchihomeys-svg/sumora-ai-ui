// npx tsx scripts/lib/__tests__/exam-ledger-floor.test.ts
import assert from "node:assert/strict";
import { ledgerTableAllowed, sentFactsFloorOn } from "../exam-ledger-floor";
assert.equal(ledgerTableAllowed("sent_facts", "2026-09-13T14:59:00Z", {}), false, "9/14 JST の前は写さない");
assert.equal(ledgerTableAllowed("sent_facts", "2026-09-13T15:00:00Z", {}), true, "9/14 0時 JST から写す");
assert.equal(ledgerTableAllowed("sent_properties", "2026-09-01T00:00:00Z", {}), true, "他の表は変えない");
assert.equal(ledgerTableAllowed("sent_facts", "2026-09-01T00:00:00Z", { EXAM_SENT_FACTS_FLOOR: "off" }), true, "off で今までどおり");
assert.equal(ledgerTableAllowed("sent_facts", "bad", {}), false);
assert.equal(sentFactsFloorOn({}), true);
console.log("exam-ledger-floor ok 6");
