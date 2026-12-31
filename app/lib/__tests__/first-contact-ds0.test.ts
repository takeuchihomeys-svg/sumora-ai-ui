// 2026-12-24 作業員W2（統括役・台帳 #1496）: 初回の守りが ds を上書きする前の出所を ds0 に残す（記録だけ）
// 実行: npx tsx app/lib/__tests__/first-contact-ds0.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DS0_MARK_PREFIX, DS0_NONE, ds0FromMarks, firstContactDs0Of, noteFirstContactDs0, sourceBeforeGuard } from "../first-contact-ds0";
import { brainDecisionDigestExtra } from "../brain-decision-ledger";

let n = 0; const t = (name: string, ok: boolean) => { assert.ok(ok, name); n++; };

// ─── 短い形 ───
t("前の出所が無い（null・空）は llm", firstContactDs0Of(null) === DS0_NONE && firstContactDs0Of("  ") === DS0_NONE);
t("前の出所はそのまま（実物 eb72d9fe・d65c387a の形）", firstContactDs0Of("rule:conditions_incomplete_hearing(area+rent)") === "rule:conditions_incomplete_hearing(area+rent)");
t("80字まで", Array.from(firstContactDs0Of("x".repeat(200))).length === 80);

// ─── 印の箱に1つだけ ───
{
  const m: Record<string, number> = { company_fact: 1, "company_fact:fee": 1 };
  noteFirstContactDs0(m, "rule:conditions_incomplete_hearing(area+rent)");
  noteFirstContactDs0(m, "llm+not_pickup_turn");
  const keys = Object.keys(m).filter((k) => k.startsWith(DS0_MARK_PREFIX));
  t("同じ番で2回呼ばれても ds0 の印は1つ（後の物）", keys.length === 1 && keys[0] === "ds0:llm+not_pickup_turn" && m[keys[0]] === 1);
  t("ほかの印は触らない", m.company_fact === 1 && m["company_fact:fee"] === 1);
}
t("印の箱から読む・無い／形違いは null", ds0FromMarks({ "ds0:rule:x(area)": 1, a: 2 }) === "rule:x(area)" && ds0FromMarks({ a: 1 }) === null && ds0FromMarks(null) === null && ds0FromMarks([1]) === null && ds0FromMarks({ "ds0:": 1 }) === null && ds0FromMarks({ "ds0:rule:x": 0 }) === null);

// ─── digest に ds0（ds の形は変えない）───
{
  const d = brainDecisionDigestExtra({ material_marks: { "ds0:rule:conditions_incomplete_hearing(area+rent)": 1 }, decision_source: "guard:first_contact+keep_hearing" }, {}) as Record<string, unknown>;
  t("digest に ds0 が入る", d.ds0 === "rule:conditions_incomplete_hearing(area+rent)");
  t("ds は digest の extra では触らない（toFreshDigest の ds のまま）", !("ds" in d));
  const none = brainDecisionDigestExtra({ material_marks: { company_fact: 1 } }, {}) as Record<string, unknown>;
  t("印が無い番は ds0 を入れない", !("ds0" in none));
}

// ─── 数える時の出所 ───
t("守りの下の ds0 を使う", sourceBeforeGuard({ ds: "guard:first_contact+keep_hearing", ds0: "rule:conditions_incomplete_hearing(area)" }) === "rule:conditions_incomplete_hearing(area)");
t("ds0 が llm（前に出所なし）なら ds のまま", sourceBeforeGuard({ ds: "guard:first_contact+keep_hearing", ds0: "llm" }) === "guard:first_contact+keep_hearing");
t("守りでない ds は ds0 があっても ds", sourceBeforeGuard({ ds: "rule:conditions_incomplete_hearing(area)", ds0: "llm+x" }) === "rule:conditions_incomplete_hearing(area)");
t("ds0 の無い前の行は ds のまま・空は null", sourceBeforeGuard({ ds: "guard:first_contact" }) === "guard:first_contact" && sourceBeforeGuard({}) === null && sourceBeforeGuard(null) === null);

// ─── 配線: brain-core の初回の守りが上書きする直前に1行（呼び出しを消すと落ちる）───
{
  const src = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8");
  const at = src.indexOf("noteFirstContactDs0(markSink, decisionSource)");
  const keep = src.indexOf('decisionSource = "guard:first_contact+keep_hearing";');
  const plain = src.indexOf('decisionSource = "guard:first_contact";');
  t("brain-core が守りの上書きの前で ds0 を残す（呼び出しは1か所）", at > 0 && at < keep && at < plain && src.split("noteFirstContactDs0(").length === 2 && keep - at < 400);
}
console.log(`first-contact-ds0 ok ${n}`);
