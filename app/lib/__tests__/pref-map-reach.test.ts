// npx tsx app/lib/__tests__/pref-map-reach.test.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { prefMapReachSummary, prefMapReachMorningLine, prefMapReachMorningOn, hasCondition, REACH_SELECT, type ReachRow } from "../pref-map-reach";

let pass = 0, fail = 0;
function t(name: string, fn: () => void) {
  try { fn(); pass++; console.log(`ok - ${name}`); } catch (e) { fail++; console.log(`NG - ${name}: ${e instanceof Error ? e.message : e}`); }
}
function eq<T>(a: T, b: T, msg = "") { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${msg} got ${JSON.stringify(a)} want ${JSON.stringify(b)}`); }

const map = (items: Array<{ item: string; strength: string; src: string }>) => ({ pref_map: { v: 1, at: "2026-12-15T00:00:00Z", conv: "", items: items.map((x) => ({ ...x, emphasis: false, relax_rank: null, quote: "q" })), disagree: [] } });
const rows: ReachRow[] = [
  { id: "aaaaaaaa-1", desired_area: "西区", condition_tiers: map([{ item: "area", strength: "must", src: "form" }, { item: "rent", strength: "first", src: "columns" }]) },
  { id: "bbbbbbbb-2", rent_max: 8, condition_tiers: map([{ item: "floor_plan", strength: "ng", src: "message" }]) },
  { id: "cccccccc-3", floor_plan: "1K", condition_tiers: null },
  { id: "dddddddd-4", condition_tiers: null }, // 条件なし＝数えない
  { id: "eeeeeeee-5", status: "merged", desired_area: "北区", condition_tiers: null }, // merged＝数えない
  { id: "ffffffff-6", desired_area: "", rent_max: 0, condition_tiers: null }, // 空・0 は条件なし
];

t("数え: 条件のある客・地図あり・地図なしの id8・出どころ・必須/NG", () => {
  const s = prefMapReachSummary(rows, 7);
  eq(s.withCond, 3); eq(s.withMap, 2); eq(s.missing, ["cccccccc"]);
  eq(s.src, { form: 1, message: 1, columns: 1 }); eq(s.must, 1); eq(s.ng, 1);
});
t("hasCondition: 空・0・null は条件にしない", () => {
  eq(hasCondition({ id: "x", desired_area: " ", rent_max: 0 }), false);
  eq(hasCondition({ id: "x", move_in_time: "3月" }), true);
});
t("朝の1行: 地図なしがあれば 🟡・半分以上なら 🔴・全部あれば 🟢・0人は数だけ", () => {
  const l = prefMapReachMorningLine(prefMapReachSummary(rows, 7));
  if (!l.includes("🟡") || !l.includes("3人のうち地図あり 2人（67%）") || !l.includes("地図なし 1人（cccccccc）")) throw new Error(l);
  if (!prefMapReachMorningLine(prefMapReachSummary(rows.slice(2, 3), 7)).includes("🔴")) throw new Error("🔴");
  if (!prefMapReachMorningLine(prefMapReachSummary(rows.slice(0, 2), 7)).includes("🟢")) throw new Error("🟢");
  if (!prefMapReachMorningLine(prefMapReachSummary([], 7)).includes("0人")) throw new Error("0人");
});
t("地図なしの id8 は5人まで（…で切る）", () => {
  const many: ReachRow[] = Array.from({ length: 7 }, (_, i) => ({ id: `${i}0000000-x`, floor_plan: "1K" }));
  const l = prefMapReachMorningLine(prefMapReachSummary(many, 7));
  if (!l.includes("…") || (l.match(/0000000/g) ?? []).length !== 5) throw new Error(l);
});
t("off が既定（env に無ければ出さない）", () => {
  eq(prefMapReachMorningOn({}), false);
  eq(prefMapReachMorningOn({ PREF_MAP_REACH_MORNING: "on" }), true);
});
t("構造: 名簿に既定 off・朝の1行は self-improve から1か所・読むのは7日の行だけ（窓の絞りと上限）", () => {
  const ss = readFileSync(join(__dirname, "..", "switch-stage.ts"), "utf8");
  if (!/name: "PREF_MAP_REACH_MORNING", defaultStage: \{ kind: "off" \}/.test(ss)) throw new Error("名簿に無い");
  const si = readFileSync(join(__dirname, "..", "..", "..", "scripts", "self-improve.ts"), "utf8");
  const ls = si.split("\n").filter((l) => l.includes("pref-map-reach\")"));
  eq(ls.length, 1, "呼ぶ行");
  if (!/\.gte\("updated_at"/.test(ls[0]) || !/\.limit\(2000\)/.test(ls[0]) || !ls[0].includes("pr.REACH_SELECT")) throw new Error("軽い読みでない");
  if (!REACH_SELECT.startsWith("id,status,condition_tiers,")) throw new Error(REACH_SELECT);
});

console.log(`\n${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
