// app/lib/__tests__/foundation-gap.test.ts — 土台の穴の型（台帳 #2221 問3・純関数）。番は作った物（本番の会話の id・文は使わない）
import { factRootGapTypesOf, missLayerGapTypesOf, foundationGapQdRow, foundationGapLinesOf, foundationGapNightOf, FOUNDATION_GAP_METRIC, FOUNDATION_GAP_IDS_MAX } from "../foundation-gap";
import type { FactRootItem } from "../fact-root";
import type { MissLayerMark } from "../miss-layer";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra?: unknown) => { if (cond) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`, extra ?? ""); } };
const it = (root: FactRootItem["root"], kind: FactRootItem["kind"], side: FactRootItem["side"] = "conflict"): FactRootItem =>
  ({ kind, side, root, layerJa: "土台", staffReach: null, draftSource: null, unseen: [], why: root });
const mark = (o: Partial<MissLayerMark>): MissLayerMark => ({ ok: false, layer: "parts", sub: "x", brk: { part: "sentProps", stage: "delivered" }, flags: [], unseen: [], notes: [], ...o });

// ── 事実の根 → 型 ──
{
  const ts = factRootGapTypesOf([
    { conv8: "aaaaaaaa11", items: [it("no_foundation", "datetime"), it("no_foundation", "datetime", "draftOnly"), it("over_state", "name"), it("misread", "money")] },
    { conv8: "bbbbbbbb", items: [it("no_foundation", "datetime"), it("not_loaded", "property")] },
    { conv8: "cccccccc", items: [it("not_captured", "money"), it("staff_only", "datetime"), it("measure", "datetime"), it("fabricated", "name")] },
  ]);
  ok("土台の穴の根だけ（土台が無い・取り切れていない・材料に載らない）", ts.every((t) => /^fact_root\/(no_foundation|not_captured|not_loaded)\//.test(t.key)) && ts.length === 3, ts.map((t) => t.key));
  const nf = ts.find((t) => t.key === "fact_root/no_foundation/datetime");
  ok("同じ番の同じ鍵は1回・番をまたいで数える", nf?.n === 2, nf);
  ok("会話 id は頭8字", !!nf && nf.ids.join(",") === "aaaaaaaa,bbbbbbbb", nf?.ids);
  ok("多い順（同数は鍵の順）", ts[0].key === "fact_root/no_foundation/datetime" && ts[1].key === "fact_root/not_captured/money" && ts[2].key === "fact_root/not_loaded/property", ts.map((t) => t.key));
  ok("名前は根×種類（値なし）", nf?.ja === "土台が無い×日時", nf?.ja);
  ok("層は部品の届き（事実の根の印と同じ）", ts.every((t) => t.layer === "parts" && t.source === "fact_root"));
  ok("言い足し・作った値・読み違い・AIX の番・物差しは入れない", !ts.some((t) => /over_state|fabricated|misread|staff_only|measure/.test(t.key)));
  ok("空なら型 0", factRootGapTypesOf([]).length === 0 && factRootGapTypesOf([{ conv8: "x", items: [it("over_state", "name")] }]).length === 0);
  const many = factRootGapTypesOf(Array.from({ length: 15 }, (_, i) => ({ conv8: `c${String(i).padStart(7, "0")}`, items: [it("no_foundation", "name")] })));
  ok(`会話 id は多くて ${FOUNDATION_GAP_IDS_MAX}（番の数は全部）`, many[0].n === 15 && many[0].ids.length === FOUNDATION_GAP_IDS_MAX, many[0]);
}

// ── 外れの層 → 型 ──
{
  const ts = missLayerGapTypesOf([
    { conv: "dddddddd-1", mark: mark({}) },
    { conv: "eeeeeeee-2", mark: mark({}) },
    { conv: "ffffffff-3", mark: mark({ layer: "tree", brk: { part: "木", stage: "has" } }) },
    { conv: "gggggggg", mark: mark({ layer: "parts", brk: { part: "sentProps", stage: "used" } }) }, // 使う＝考え方の仕事（入れない）
    { conv: "hhhhhhhh", mark: mark({ layer: "exit_writer", brk: { part: "書き手", stage: "delivered" } }) }, // 出口・書き手の層（入れない）
    { conv: "iiiiiiii", mark: mark({ ok: true }) }, // 一致の番（入れない）
    { conv: "jjjjjjjj", mark: mark({ layer: "station", brk: null }) }, // 切れ目なし（入れない）
  ]);
  ok("木・駅・部品 × 持つ／届く の外れの番だけ", ts.length === 2 && ts.every((t) => t.source === "miss_layer"), ts.map((t) => t.key));
  ok("鍵は外れの層の切れ目の鍵", ts[0].key === "miss_layer/parts/sentProps:delivered" && ts[0].n === 2 && ts[1].key === "miss_layer/tree/木:has", ts.map((t) => `${t.key}:${t.n}`));
  ok("名前は層×部品×段", ts[0].ja === "部品の届き×送った物件×届く", ts[0].ja);
  ok("名前: 層と部品が同じ名なら1つ（木×届く）", ts[1].ja === "木×持つ", ts[1].ja);
}

// ── 行・朝の1枚・晩の鍵 ──
{
  const types = factRootGapTypesOf([{ conv8: "aaaaaaaa", items: [it("no_foundation", "datetime"), it("not_loaded", "property")] }]);
  const q = foundationGapQdRow({ day: "2027-01-01", source: "fact_root", types, script: "scripts/audit-fact-root.ts", extra: { days: 30 } });
  ok("行: 名・scope all・value＝型の数・n＝番の数・detail.types", q.metric === FOUNDATION_GAP_METRIC.fact_root && q.scope === "all" && q.value === 2 && q.n === 2 && Array.isArray(q.detail.types) && q.detail.days === 30, q);
  ok("行に値・本文の欄が無い（鍵・名前・数・id8 だけ）", JSON.stringify(q).length < 1000 && !/draft|staff"/.test(JSON.stringify(q.detail.types)));
  const ls = foundationGapLinesOf(types, { label: "本番" });
  ok("朝の1枚: 型の数と番の数", ls.length === 2 && /型 2（番 2）/.test(ls[0]) && /土台が無い×日時 1/.test(ls[1]), ls);
  ok("朝の1枚: 型 0", foundationGapLinesOf([], { label: "本番" })[0].endsWith("土台の穴の型 0"));
  const jst = (s: string) => Date.parse(`${s}+09:00`);
  ok("晩の鍵: 22時と翌3時は同じ晩", foundationGapNightOf(jst("2027-01-01T22:30:00")) === "2027-01-01" && foundationGapNightOf(jst("2027-01-02T03:00:00")) === "2027-01-01");
  ok("晩の鍵: 翌晩の23時50分は次の日（2晩が同じ日に重ならない）", foundationGapNightOf(jst("2027-01-02T23:50:00")) === "2027-01-02");
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
