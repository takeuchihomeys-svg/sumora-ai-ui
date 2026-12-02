// npx tsx scripts/lib/__tests__/condition-read.test.ts — 物件出しの条件の読み取りの物差し（2026-12-02 作業員D）
import assert from "node:assert/strict";
import { checkItem, summarize, gapsOf, plansIn } from "../../audit-condition-read";

const FORM = "①【ご入居の時期】⇒12月下旬から1月1週目\n②【ご希望の家賃（◯万円〜◯万円）】60000円台前半\n③【希望の広さ・間取り】⇒1dkあれば嬉しいが1k5など、8畳あれば助かる\n④【希望築年数】15年未満だと助かる\n⑤【ご希望のエリア・駅名】⇒京橋行きやすいエリア、東淀川なども\n⑥【ご希望の駅徒歩分数】⇒特になし\n⑦【初期費用の限度額】⇒140000くらいで押されれば助かります\n⑧【その他ご要望あれば】⇒風呂トイレ別で和室NG、二階以上でお願いします";
const item = {
  id: "t1", text: FORM, conv8: "abcd1234",
  truth: {
    layout: { strength: "第一", first: "1DK", second: "1K（洋室5帖以上）", ng: [] },
    area: { strength: "第一", wards: ["大阪市東淀川区"], commute: { to: "京橋駅", minutes: 15 }, ng: [] },
    floor: { strength: "第一", first: "2階以上", ng: [] },
    equipment: { strength: "第一", first: "風呂トイレ別", ng: ["和室"] },
  },
};
const cs = checkItem(item);
assert.ok(cs.length >= 6, "照らしがある");
assert.ok(cs.every((c) => c.ok), JSON.stringify(cs.filter((c) => !c.ok)));
assert.deepEqual(plansIn("1DK か 1k"), ["1DK", "1K"]);
const bad = checkItem({ ...item, truth: { layout: { strength: "第一", first: "2LDK", ng: [] } } });
const gs = gapsOf(bad, [item], "2026-12-02");
assert.ok(gs.length >= 1 && gs.some((g) => g.what.includes("layout:第一の間取り")));
assert.equal(gs[0].cause, "misread");
assert.deepEqual(gs[0].convs, ["abcd1234"]);
assert.ok(gs[0].what.length <= 30);
assert.ok(summarize(cs).some((s) => s.key === "all" && s.rate === 100));
// 正解の部分（equipment.parts・条件つきの必須）を照らす（C の束 cr025 の形・2026-12-02 夕）
{
  const text = ["①【ご入居の時期】⇒早め", "③【希望の広さ・間取り】⇒1LDK", "⑤【ご希望のエリア・駅名】⇒本町", "⑧【その他ご要望あれば】⇒2階以上はエレベーター必須"].join("\n");
  const ev = checkItem({ id: "t2", text, truth: { equipment: { strength: "第一", parts: [{ text: "エレベーター（2階以上の部屋だけ・1階は無しでも可）", strength: "必須", conditional: "floor>=2" }] } as never } });
  assert.ok(ev.some((c) => c.check === "部分" && c.ok), JSON.stringify(ev));
}
console.log("condition-read ok");
