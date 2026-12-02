// 2026-11-30 作業員L（輪の表）
// 実行: npx tsx scripts/lib/__tests__/loop-table.test.ts
import assert from "node:assert/strict";
import { loopCellsOf, loopCountsOf, loopGapsOf, loopMorningLine, scriptsReferencedIn, LOOP_TABLE } from "../loop-table";

assert.equal(Object.keys(LOOP_TABLE).length, 12, "分野12");
const t = { X: { find: ["a"], subdivide: ["b"], foundation: [], link: ["gone"], close: ["c"] } } as const;
const cells = loopCellsOf(new Set(["a", "c"]), (n) => n !== "gone", t);
assert.deepEqual(cells.map((x) => x.state), ["自動", "手", "無い", "無い", "自動"], "自動＝回っている・手＝あるが人・無い＝台本なし（消えた台本も無い）");
assert.deepEqual(loopCountsOf(cells), { 自動: 2, 手: 1, 無い: 2 });
const g = loopGapsOf(cells, "2026-11-30");
assert.equal(g.length, 3); assert.ok(g.every((x) => x.cause === "unknown" && x.source === "found_gap"));
assert.ok(g.some((x) => x.what === "輪の段が手: X②細分化の案"));
assert.ok(loopMorningLine(cells).includes("自動 2・手 1・無い 2"));
assert.deepEqual(scriptsReferencedIn('run("scripts/foo-bar.ts"); await import("./baz-q"); // scripts/foo-bar.ts'), ["foo-bar", "baz-q"]);
console.log("loop-table ok 5");
// 2026-11-30 作業員L（統括役の決め・表の自動の行）: 土台の表の新しい分野・土台・名前から、輪の表・受け持ち表・場面の語が自動で出る
import { loopTableWithFoundations } from "../loop-table";
import { dutyRowsWithFoundations } from "../conductor-duty";
import { termOfName } from "../../foundation-scene-grid";
{
  const t = loopTableWithFoundations([{ domain: "新しい分野" }, { domain: "返信" }, {}]);
  assert.deepEqual(t["新しい分野"], { find: [], subdivide: [], foundation: [], link: [], close: [] }, "無い分野は5段とも空の行");
  assert.ok(t["返信"].find.length > 0, "手の行はそのまま");
  const d = dutyRowsWithFoundations([{ id: "n.a", name: "A", owner: "L", have: ["x"], use: [], reflect: [] }], [{ id: "n.a", name: "A2", owner: "A" }, { id: "n.new", name: "新しい", owner: "作業員A" }]);
  assert.deepEqual(d.map((r) => [r.id, r.name, r.have.length]), [["n.a", "A", 1], ["n.new", "新しい", 0]], "手の行が上書き・無い土台は3段空");
  assert.ok(termOfName("決めに行く（クロージング）")!.test("ここで決めに行く"), "括弧の後を外して名前を語に");
  assert.equal(termOfName(""), null);
  console.log("loop-table 表の自動の行 ok 5");
}
// 2026-12-01 作業員L（統括役の頼み）: 輪の表の7分野（見積・内覧・物件出し・学び・本番の健康・設計知見・竹内さんへの質問）
import { LOOP_TABLE_EXTRA } from "../loop-table";
import { DOMAIN_CLOSE_METRICS_NEW, domainMetricGaps, domainOfArea } from "../domain-close";
import { DOMAIN_OWNER_PROVISIONAL } from "../handoff-drafts";
{
  const t = loopTableWithFoundations([]);
  for (const d of Object.keys(LOOP_TABLE_EXTRA)) { assert.ok(t[d], `輪の表に ${d}`); assert.ok(DOMAIN_CLOSE_METRICS_NEW[d], `物差しの案 ${d}`); assert.ok(DOMAIN_OWNER_PROVISIONAL[d], `持ち主 ${d}`); }
  assert.equal(Object.keys(LOOP_TABLE_EXTRA).length, 15, "7分野＋地図8つ（自動返信・AIXの連携・返信の組み立て・頼み事・物件・時間・条件の連携 L2・条件の読み取り D）");
  assert.deepEqual(domainMetricGaps(new Set(["estimate:property_match"]) /* 12/02 作業員D: 見積の物差しの名前を変えた・合わせ 12/02: L2 の条件の連携と D の条件の読み取りを両方 */, "2026-12-01").length, 16, "quality_daily に無い物差しは穴（17のうち1つある）");
  assert.equal(domainOfArea("見積書"), "見積"); assert.equal(domainOfArea("統括"), "統括");
  console.log("loop-table 7分野 ok 4");
}
