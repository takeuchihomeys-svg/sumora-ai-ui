// 2027-01-02 作業員W2（台帳 #2254・竹内さんの決め 67e3adcf・問い 41210539＝ア）: 全部の記録の解き直しで、追客・ほかの人が先に返した番を外さず、
//   正解の直前のこちらの通の後で切り直す（作る所 scripts/full-record-solve-build.ts・純関数は scripts/lib/full-record-solve-night.ts）
// 実行: npx tsx scripts/lib/__tests__/full-record-solve-recut.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { solveRecutOf, solveRecutOn, solveSpecOf, solveRunItemOf, parseSolveRun } from "../full-record-solve-night";
import type { SolvePick } from "../full-record-solve";

let ok = 0;
const t = (name: string, f: () => void) => { f(); ok++; console.log(`  ✓ ${name}`); };
const H = 3_600_000;
const iso = (ms: number) => new Date(ms).toISOString();
const T0 = Date.parse("2026-12-20T01:00:00.000Z");
const cust = iso(T0), gold = iso(T0 + 30 * H);

t("追客（こちらの通の後に長い空き→竹内さんの送信）: こちらの最後の通で切り直す・afterOurs", () => {
  const between = [{ sender: "staff", created_at: iso(T0 + 1 * H) }, { sender: "staff", created_at: iso(T0 + 2 * H) }];
  const r = solveRecutOf(cust, gold, between);
  assert.ok(r); assert.equal(r!.at, iso(T0 + 2 * H)); assert.equal(r!.afterOurs, true); assert.equal(r!.kind, "followup");
});
t("ほかの人が先に返した番（短い間）: その通で切り直す・ほかの人の後", () => {
  const g = iso(T0 + 10 * 60_000);
  const r = solveRecutOf(cust, g, [{ sender: "staff", created_at: iso(T0 + 5 * 60_000), staff_writer: "employee" }]);
  assert.ok(r); assert.equal(r!.at, iso(T0 + 5 * 60_000)); assert.equal(r!.kind, "after_other");
});
t("間に通が無い番（ずれ無し）は切り直さない", () => { assert.equal(solveRecutOf(cust, gold, []), null); });
t("正解より後の通・切れより前の通は見ない", () => {
  assert.equal(solveRecutOf(cust, gold, [{ sender: "staff", created_at: iso(T0 - H) }, { sender: "staff", created_at: iso(T0 + 31 * H) }]), null);
});
t("既定で切り直す・EXAM_SOLVE_RECUT=off で止める", () => { assert.equal(solveRecutOn({}), true); assert.equal(solveRecutOn({ EXAM_SOLVE_RECUT: "off" }), false); assert.equal(solveRecutOn({ EXAM_SOLVE_RECUT: "on" }), true); });

const pick = { key: "", conv: "abcd1234", at: gold, scene: null, group: "apply", why: "new", gold: { route: "reply", kind: null, aims: [], accept: ["reply"] } } as unknown as SolvePick;
t("問題の形: 切り直した番だけ afterOurs と札「こちらの通の後」・切れはこちらの通の時刻", () => {
  const a = solveSpecOf(pick, { fullConv: "full", custAt: cust });
  assert.equal("afterOurs" in a, false); assert.equal(a.at, cust); assert.equal((a.tags ?? []).includes("こちらの通の後"), false);
  const b = solveSpecOf(pick, { fullConv: "full", custAt: iso(T0 + 2 * H), afterOurs: true });
  assert.equal((b as { afterOurs?: boolean }).afterOurs, true); assert.equal(b.at, iso(T0 + 2 * H)); assert.ok((b.tags ?? []).includes("こちらの通の後"));
});
t("番の表: 切り直した番は cutAt と recut を持ち、お客様の通の時刻（custAt）はそのまま＝組の表の鍵は変わらない", () => {
  const rc = { at: iso(T0 + 2 * H), afterOurs: true as const, kind: "followup" as const };
  const a = solveRunItemOf("fr-1220-001", pick, cust), b = solveRunItemOf("fr-1220-001", pick, cust, rc);
  assert.equal("cutAt" in a, false); assert.equal(b.cutAt, rc.at); assert.equal(b.recut, "followup"); assert.equal(b.custAt, cust);
});
t("作る所の配線: 切り直しの読みは送信者と時刻だけ（本文を読まない）・問題にも番の表にも渡す", () => {
  const src = readFileSync(join(__dirname, "..", "..", "full-record-solve-build.ts"), "utf8").replace(/\r\n/g, "\n");
  assert.match(src, /select\("sender, created_at, staff_writer"\)/);
  assert.match(src, /fetchAllRows<[^>]*>\(\(a, b\) => sb\.from\("messages"\)\.select\("sender, created_at, staff_writer"\)/, "間の通は全部読む（切り捨てない）");
  assert.match(src, /solveSpecOf\(p, \{ fullConv: full, custAt: rc\?\.at \?\? custIso, afterOurs: rc\?\.afterOurs \}\)/);
  assert.match(src, /solveRunItemOf\(id, p, custIso, rc\)/);
});
void parseSolveRun;
console.log(`\nfull-record-solve-recut: ok ${ok}`);
