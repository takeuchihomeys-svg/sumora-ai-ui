// npx tsx scripts/lib/__tests__/pref-map-backfill.test.ts — こだわりの地図の埋め戻しの1人分（LLM も DB も使わない）
// 2026-12-09 作業員L2（統括役の頼み）: 上書きしない・無い項目だけ足す・merged は外す・列が空は作らない
import { backfillOf, requoteOf, verifyBackfillRow } from "../pref-map-backfill-core";

let pass = 0, fail = 0;
const t = (name: string, cond: boolean, extra?: unknown) => { if (cond) { pass++; console.log("  OK  " + name); } else { fail++; console.log("  NG  " + name + (extra !== undefined ? "  " + JSON.stringify(extra).slice(0, 300) : "")); } };
const AT = "2026-12-09T00:00:00.000Z";
const base = { id: "c1", status: null, desired_area: "梅田", floor_plan: "1LDK", rent_max: 120000, rent_min: null, building_age: 20, walk_minutes: 10, initial_cost_limit: null, move_in_time: "1月中", preferences: null, ng_points: null, floor_area_min: null, condition_tiers: null };

{
  const b = backfillOf(base, AT);
  t("地図なし→新しく作る（家賃・間取り・築年・徒歩・エリアが入る）", b.why === "地図なし・新しく作る" && ["rent", "floor_plan", "building_age", "walk", "area"].every((k) => b.next?.items.some((x) => x.item === k)), b);
  t("足した項目は src=columns・強く言った=false・ゆるめる順なし", !!b.next && b.add.every((x) => x.src === "columns" && x.emphasis === false && x.relax_rank === null && x.at === AT));
}
{
  const prevItem = { item: "rent", strength: "must", emphasis: true, relax_rank: null, quote: "絶対12万まで", src: "message", at: "2026-12-01T00:00:00.000Z" };
  const row = { ...base, condition_tiers: { v: 1, tiers: [{ rank: 1, floor_plans: ["1LDK"] }], search_mode: { mode: "area" }, pref_map: { v: 1, at: "2026-12-01T00:00:00.000Z", conv: "abcd1234", items: [prevItem], disagree: [] } } };
  const b = backfillOf(row, AT);
  const rent = b.next?.items.find((x) => x.item === "rent");
  t("地図がある項目（家賃 must・強く言った）は上書きしない", rent?.strength === "must" && rent.emphasis === true && rent.quote === "絶対12万まで", rent);
  t("地図に無い項目だけ足す", b.why === "地図あり・足りない項目を足す" && !b.add.some((x) => x.item === "rent") && b.add.some((x) => x.item === "floor_plan"));
}
t("merged は外す", backfillOf({ ...base, status: "merged" }, AT).why === "merged（外す）");
t("条件の列が空は作らない", backfillOf({ id: "c2", status: null, condition_tiers: null }, AT).why === "条件の列が空");
// --verify（--apply の後の確かめ）
{
  const prevItem = { item: "rent", strength: "must", emphasis: true, relax_rank: null, quote: "絶対12万まで", src: "message", at: "2026-12-01T00:00:00.000Z" };
  const before = { v: 1, tiers: [{ rank: 1, floor_plans: ["1LDK"] }], search_mode: { mode: "area" }, pref_map: { v: 1, at: "x", conv: "a", items: [prevItem], disagree: [] } };
  const b = backfillOf({ ...base, condition_tiers: before }, AT);
  const after = { ...before, pref_map: b.next };
  t("確かめ: 書いた通り＝書けている", verifyBackfillRow({ before, after }, after).join() === "書けている");
  t("確かめ: 行が無い", verifyBackfillRow({ before, after }, undefined).join() === "行が無い");
  t("確かめ: 段が消えた・search_mode が消えた を数える", (() => { const v = verifyBackfillRow({ before, after }, { pref_map: b.next }); return v.includes("段（tiers）が消えた・変わった") && v.includes("search_mode が消えた・変わった"); })());
  t("確かめ: 前の地図の項目（家賃 must）が消えた を数える", verifyBackfillRow({ before, after }, { ...after, pref_map: { ...b.next!, items: b.next!.items.filter((x) => x.item !== "rent") } }).includes("前の地図の項目が消えた"));
  t("確かめ: 地図が控えと違う", verifyBackfillRow({ before, after }, before).includes("地図が控えと違う"));
}
// 2026-12-10 作業員L2（台帳 #1080）: --requote は、今の字が同じ項目・同じ強さの節の字のどれかなら書き換えない（字の選び方が違うだけ）
{
  const mk = (quote: string, strength = "first") => ({ ...base, desired_area: "梅田・難波", floor_plan: null, rent_max: null, building_age: null, walk_minutes: null, move_in_time: null, condition_tiers: { pref_map: { v: 1, at: AT, conv: "backfill", items: [{ item: "area", strength, emphasis: false, relax_rank: null, quote, src: "columns", at: AT }] } } });
  t("requote: 同じ強さの節の字そのままなら書き換えない", requoteOf(mk("梅田・難波")).next === null);
  t("requote: 節の字の頭と同じでも書き換えない", requoteOf(mk("梅田")).next === null);
  t("requote: どの節にも無い字（「・」の切れ端）は直す", requoteOf(mk("・梅田・難波")).changed.length === 1);
}
console.log(`\n${pass} OK / ${fail} NG`);
process.exit(fail ? 1 : 0);
