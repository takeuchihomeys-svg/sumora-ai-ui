// npx tsx scripts/lib/__tests__/det-audit-verdict.test.ts
// 2026-12-24 作業員W1: 決定論の当て直しの判定の1行が、段上げの表（verdictClassOf）にそのまま読め、係の結果を上書きしない
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { detVerdictLine, detResultOf, detResultsMdLine, writeDetResult, DET_AUDIT_WIRING, DET_RUNNER } from "../det-audit-verdict";
import { verdictClassOf } from "../exam-foundation";

let n = 0;
const t = (name: string, f: () => void) => { f(); n++; void name; };
const base = { label: "det-aim-nudge-test", owner: "作業員W1", switch: "AIX_BRAIN_AIM_NUDGE", source: "テスト", line: "誤添え＝悪化", claudeExempt: "出口の決定論（12/05）" };

t("悪化0 は『決まった』に読める", () => {
  const v = detVerdictLine({ compared: 120, worse: [], fixed: ["a", "b"] });
  assert.match(v, /^確かな悪化0・比べた 120・直った 2/);
  assert.equal(verdictClassOf(v), "決まった");
});
t("悪化ありは『悪化あり』に読め、番の id と理由が出る", () => {
  const v = detVerdictLine({ compared: 120, worse: [{ id: "abcd1234 11-02 property_send", why: "誤添え:viewing" }], fixed: [] });
  assert.match(v, /^確かな悪化 1（abcd1234 11-02 property_send\[誤添え:viewing\]）/);
  assert.equal(verdictClassOf(v), "悪化あり");
});
t("悪化10 でも『確かな悪化0』と取り違えない", () => {
  const v = detVerdictLine({ compared: 120, worse: Array.from({ length: 10 }, (_, i) => ({ id: `x${i}`, why: "誤添え" })), fixed: [] });
  assert.equal(verdictClassOf(v), "悪化あり");
});
t("比べた数が少ない時は『比べた問題が少ない』（悪化があっても決めない）", () => {
  const v = detVerdictLine({ compared: 2, worse: [{ id: "x", why: "y" }], fixed: [] });
  assert.equal(verdictClassOf(v), "比べた問題が少ない");
  assert.equal(verdictClassOf(detVerdictLine({ compared: 0, worse: [], fixed: [] })), "比べた問題が少ない");
});
t("結果の json は係の結果と同じ欄（label・switch・verdict・usd・worseSure・at）と runner=det-audit", () => {
  const r = detResultOf({ ...base, compared: 50, worse: [], fixed: ["a"], at: "2026-12-24T03:00:00.000Z" });
  assert.equal(r.runner, DET_RUNNER); assert.equal(r.usd, 0); assert.equal(r.better, 1); assert.deepEqual(r.worseSure, []);
  assert.equal(verdictClassOf(r.verdict), "決まった");
  const md = detResultsMdLine(r);
  assert.equal(md.split("|").length - 2, 8, "results.md の列は係と同じ8つ");
  assert.match(md, /^\| 2026-12-24T03:00 \| AIX_BRAIN_AIM_NUDGE \| 作業員W1 \| det-aim-nudge-test \| 確かな悪化0/);
});
t("label は det- で始める・Claude 不要の理由が要る", () => {
  assert.throws(() => detResultOf({ ...base, label: "w1-aim-on1", compared: 5, worse: [], fixed: [] }), /det- で始める/);
  assert.throws(() => detResultOf({ ...base, claudeExempt: " ", compared: 5, worse: [], fixed: [] }), /claudeExempt/);
  assert.throws(() => detResultOf({ ...base, compared: Number.NaN, worse: [], fixed: [] }), /compared/);
});
t("書く: 係の結果は上書きしない・同じ当て直しは --force の時だけ", () => {
  const dir = mkdtempSync(join(tmpdir(), "det-audit-"));
  const r = detResultOf({ ...base, compared: 50, worse: [], fixed: [] });
  const w1 = writeDetResult(dir, r);
  assert.ok(existsSync(w1.file) && !w1.overwrote);
  assert.equal(JSON.parse(readFileSync(w1.file, "utf8")).verdict, r.verdict);
  assert.match(readFileSync(join(dir, "results.md"), "utf8"), /det-aim-nudge-test \| 確かな悪化0/);
  assert.throws(() => writeDetResult(dir, r), /上書きは --force/);
  assert.ok(writeDetResult(dir, r, { force: true }).overwrote);
  writeFileSync(join(dir, "det-real-exam.json"), JSON.stringify({ label: "det-real-exam", runner: "brain-exam", verdict: "確かな悪化 2" }));
  assert.throws(() => writeDetResult(dir, { ...r, label: "det-real-exam" }, { force: true }), /係の結果.*上書きしない/);
  assert.equal(JSON.parse(readFileSync(join(dir, "det-real-exam.json"), "utf8")).runner, "brain-exam");
});
t("つなぎ方の表は分け1の5本・1311 だけつないだ", () => {
  assert.deepEqual(DET_AUDIT_WIRING.map((w) => w.ledger).sort((a, b) => a - b), [379, 421, 1233, 1235, 1311]);
  assert.deepEqual(DET_AUDIT_WIRING.filter((w) => w.wired).map((w) => w.switch), ["AIX_BRAIN_AIM_NUDGE"]);
});
console.log(`det-audit-verdict ok ${n}`);
