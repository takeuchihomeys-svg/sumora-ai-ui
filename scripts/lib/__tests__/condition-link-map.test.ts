// 2026-12-02 作業員L 2代目（物件出しの条件の連携の地図）
// 実行: npx tsx scripts/lib/__tests__/condition-link-map.test.ts
import assert from "node:assert/strict";
import { CONDITION_LINK_STAGES, linkHolesOf, linkDropsOf, linkGapsOf, linkQualityRows, linkMorningLine, type LinkStage } from "../condition-link-map";

let n = 0;
const ok = (c: boolean, m: string) => { assert.ok(c, m); n++; };

// 表の形: 段1〜12・順番・key は重ならない・段12 は AIX の文と竹内さんの文
ok(CONDITION_LINK_STAGES.length === 12 && CONDITION_LINK_STAGES.every((s, i) => s.no === i + 1), "段1〜12 の順");
ok(new Set(CONDITION_LINK_STAGES.map((s) => s.key)).size === 12, "key は重ならない");
ok(CONDITION_LINK_STAGES[11].metric === "aix_text:pickup_match", "段12 の物差しは A と C の文の束の値を読む置き場");

// 穴: 持ち主が空・土台が無い・印が無い（または数えられない）・物差しが無い（段1 は物差しを問わない）
const t: LinkStage[] = [
  { no: 1, key: "a", ja: "A", owner: "x", foundation: ["f"], mark: { where: "w", count: null }, metric: null, state: "ある" },
  { no: 2, key: "b", ja: "B", owner: null, foundation: [], mark: null, metric: null, state: "設計中" },
  { no: 3, key: "c", ja: "C", owner: "y", foundation: ["g"], mark: { where: "w", count: "searched_customers" }, metric: "m", state: "ある" },
];
const h = linkHolesOf(t);
ok(h.filter((x) => x.no === 1).map((x) => x.kind).join() === "mark", "段1: 印は数えられない（物差しは問わない）");
ok(h.filter((x) => x.no === 2).map((x) => x.kind).sort().join() === "foundation,mark,metric,owner", "段2: 4つとも穴");
ok(!h.some((x) => x.no === 3), "段3: 穴なし");
// 今の表の穴（12/02 午後の答え）: 印の無い段＝1・3・4・5・7・8・12
const real = linkHolesOf();
ok(real.filter((x) => x.kind === "mark").map((x) => x.no).join() === "1,5,12", "今の表で印の無い段（段3・4・7・8 は作業員D の 6ea8fd7f4 で印ができた）");
ok(!real.some((x) => x.kind === "owner"), "持ち主の空いた段は無い");

// 途切れ: 同じ単位（お客様）の段どうし・数えられない段は飛ばす
const d = linkDropsOf([{ key: "p", n: 100, unit: "お客様" }, { key: "q", n: null, unit: "お客様" }, { key: "r", n: 60, unit: "お客様" }, { key: "s", n: 5, unit: "回" }, { key: "u", n: 54, unit: "お客様" }]);
ok(d.length === 2 && d[0].from === "p" && d[0].to === "r" && d[0].rate === 0.6 && d[1].rate === 0.9, "数えられない段と単位の違う段は飛ばす");
const g = linkGapsOf([{ no: 3, key: "c", ja: "C", kind: "mark", why: "次の段に届いた印が無い" }], d, "2026-12-02");
ok(g.length === 2 && g[0].cause === "linkage" && g[1].what.includes("p→r") && g[1].count === 40, "穴と 8割未満の途切れを gap-intake の形に");
ok(g.every((x) => x.what.length <= 30), "穴の名前は30字まで");

// quality_daily は condition_link:* だけ
const q = linkQualityRows([{ key: "p", n: 100, unit: "お客様" }, { key: "q", n: null, unit: "お客様" }], d, real, "2026-12-02");
ok(q.every((r) => r.metric.startsWith("condition_link:")), "condition_link:* だけ");
ok(q.some((r) => r.metric === "condition_link:reach:p" && r.value === 100) && !q.some((r) => r.metric === "condition_link:reach:q"), "数えられない段は書かない");
ok(q.some((r) => r.metric === "condition_link:holes" && r.value === real.length), "穴の数");
ok(linkMorningLine([], [], real).includes("印の無い段 1,5,12"), "朝の1枚の1行");
console.log(`condition-link-map ok ${n}`);
import { AIX_TEXT_LEAVES, aixLeafGapsOf } from "../condition-link-map";
{
  let k = 0;
  assert.equal(AIX_TEXT_LEAVES.filter((l) => !l.reached).map((l) => l.key).join(), "pickup.area_extra_reason,recommend.rooms_jo,recommend.tier_fit", "届いていない3つ（cond_words・area_anchor は作業員A の 8dba20c40 で届いた）"); k++;
  const g = aixLeafGapsOf("2026-12-02");
  assert.ok(g.length === 3 && g.every((x) => x.cause === "material" && x.what.length <= 30), "届いていない葉は材料の穴"); k++;
  assert.equal(new Set(AIX_TEXT_LEAVES.map((l) => l.key)).size, AIX_TEXT_LEAVES.length, "key は重ならない"); k++;
  console.log(`condition-link-map 段12の葉 ok ${k}`);
}
