// 2026-12-09 作業員C: こだわりの地図（pref-map.ts）の型・読み口・合わせ方・受け取りの試験（純関数）
//   実行: npx tsx app/lib/__tests__/pref-map.test.ts
import { readPrefMap, prefItemOf, relaxOrderOf, mergePrefMap, acceptBrainPrefMap, prefMapRuleItems, prefMapLine, prefRuleLine, keepExtrasOf, samePrefMap, type PrefItem } from "../pref-map";

let ok = 0, ng = 0;
const t = (name: string, cond: boolean) => { if (cond) ok++; else { ng++; console.log("NG", name); } };

const AT1 = "2026-12-09T01:00:00.000Z", AT2 = "2026-12-09T02:00:00.000Z";
const it = (o: Partial<PrefItem> & Pick<PrefItem, "item" | "strength">): PrefItem => ({ emphasis: false, relax_rank: null, quote: "", src: "message", at: AT1, ...o });

// readPrefMap
t("無い→null", readPrefMap(null) === null && readPrefMap({ condition_tiers: { tiers: [] } }) === null);
t("v 違い→null", readPrefMap({ condition_tiers: { pref_map: { v: 2, items: [] } } }) === null);
const stored = { condition_tiers: { search_mode: { mode: "station" }, pref_map: { v: 1, at: AT1, conv: "dd34f5b0", items: [
  { item: "building_age", strength: "second", emphasis: false, relax_rank: 1, quote: "築浅がいいけど", src: "form", at: AT1 },
  { item: "rent", strength: "must", emphasis: true, relax_rank: 3, quote: "8万は絶対", src: "message", at: AT1 },
  { item: "bogus", strength: "first" },
  { item: "area", strength: "maybe" },
], disagree: [] } } };
const m = readPrefMap(stored)!;
t("形の違う行は捨てる", m.items.length === 2);
t("must の relax_rank は null", prefItemOf(m, "rent")!.relax_rank === null);
t("prefItemOf 無し→null", prefItemOf(m, "walk") === null);
t("ゆるめる順に must は入らない", JSON.stringify(relaxOrderOf(m)) === JSON.stringify(["building_age"]));

// relaxOrderOf の並び
const m2 = mergePrefMap(null, [it({ item: "walk", strength: "first", relax_rank: 2 }), it({ item: "floor_plan", strength: "first", relax_rank: 1 }), it({ item: "area", strength: "second", relax_rank: 2 }), it({ item: "equipment", strength: "first", relax_rank: 1, needs_check: true })], { at: AT1, conv: "dd34f5b0-xxxx", full: true });
t("ゆるめる順: 順位→項目の並び・要確認は外す", JSON.stringify(relaxOrderOf(m2)) === JSON.stringify(["floor_plan", "area", "walk"]));
t("conv は頭8字", m2.conv === "dd34f5b0");
t("項目の並びは PREF_KEYS の順", m2.items.map((x) => x.item).join(",") === "area,floor_plan,walk,equipment");

// mergePrefMap
const up = mergePrefMap(m, [it({ item: "building_age", strength: "must", at: AT2, quote: "やっぱり築10年以内" })], { at: AT2, conv: "dd34f5b0" });
t("番ごとの更新: 新しい方が勝つ", prefItemOf(up, "building_age")!.strength === "must");
t("番ごとの更新: 他の項目は残る", !!prefItemOf(up, "rent"));
const old = mergePrefMap(up, [it({ item: "building_age", strength: "second", at: AT1 })], { at: AT2, conv: "dd34f5b0" });
t("古い時刻の更新は負ける", prefItemOf(old, "building_age")!.strength === "must");
const full = mergePrefMap(up, [it({ item: "walk", strength: "first", at: AT2 })], { at: AT2, conv: "dd34f5b0", full: true });
t("作り直し: 無い項目は消す", full.items.length === 1 && full.items[0].item === "walk");
const dis = mergePrefMap(m, [], { at: AT2, conv: "x", disagree: Array.from({ length: 25 }, () => ({ item: "rent" as const, brain: "first" as const, rule: "must" as const, why: "", at: AT2, conv: "x" })) });
t("食い違いは直近20件", dis.disagree.length === 20);
t("samePrefMap 時刻だけ違えば同じ", samePrefMap(m, mergePrefMap(m, [], { at: AT2, conv: "dd34f5b0" })));
t("samePrefMap 中身が違えば違う", !samePrefMap(m, up));

// prefMapRuleItems
const rule = prefMapRuleItems([
  { item: "floor_plan", strength: "first", text: "1DKあれば嬉しい" },
  { item: "floor_plan", strength: "second", text: "1K5帖など" },
  { item: "building_age", strength: "must", text: "築浅は絶対" },
  { item: "rent", strength: "second", text: "8万でも可" },
]);
t("決定論: 項目ごとに1つ・強い方", rule.length === 3 && rule.find((r) => r.item === "floor_plan")!.strength === "first" && rule.find((r) => r.item === "floor_plan")!.texts.length === 2);
// 2026-12-10 作業員L2（本番 8b5d58d4）: 希望の欄の字の後に NG の欄が来ても、先頭の字（quote）は NG の字
{ const r = prefMapRuleItems([{ item: "equipment", strength: "first", text: "独立洗面台" }, { item: "equipment", strength: "first", text: "浴室トイレ別" }, { item: "equipment", strength: "ng", text: "和室NG[必須]" }])[0];
  t("決定論: 強さが上がった字を先頭に（NG「独立洗面台」にしない）", r.strength === "ng" && r.texts[0] === "和室NG[必須]" && r.texts.length === 3); }

// acceptBrainPrefMap
const texts = ["1DKあれば嬉しいが1K5帖など", "築浅は絶対です", "家賃8万でも可"];
const acc = acceptBrainPrefMap([
  { item: "floor_plan", strength: "first", emphasis: false, relax_rank: 2, quote: "1DKあれば嬉しい" },
  { item: "building_age", strength: "second", relax_rank: 1, quote: "築浅は絶対" },
  { item: "rent", strength: "must", emphasis: true, quote: "家賃 8万でも可" },
  { item: "walk", strength: "first", quote: "駅近がいい" },
  { item: "floor_plan", strength: "second", quote: "重複" },
  { item: "nope", strength: "first" },
], { customerTexts: texts, rule, at: AT2, conv: "dd34f5b0-1" })!;
t("受け取り: 形の違う・重複は捨てる", acc.items.length === 4);
t("受け取り: 根拠ありは要確認にしない", !acc.items.find((x) => x.item === "floor_plan")!.needs_check);
t("受け取り: 空白の差は同じ字として根拠あり", !acc.items.find((x) => x.item === "rent")!.needs_check);
t("受け取り: quote が字に無い→要確認", acc.items.find((x) => x.item === "walk")!.needs_check === true);
t("受け取り: 決定論 must をゆるめた→要確認＋記録", acc.items.find((x) => x.item === "building_age")!.needs_check === true && acc.disagree.some((d) => d.item === "building_age" && d.rule === "must"));
t("受け取り: 決定論 second をブレインが must→記録だけ", !acc.items.find((x) => x.item === "rent")!.needs_check || false);
t("受け取り: 記録の数", acc.disagree.length === 2);
t("受け取り: 配列でない→null", acceptBrainPrefMap("x", { customerTexts: [], rule: [], at: AT2, conv: "" }) === null);
t("受け取り: {items:[…]} も読む", acceptBrainPrefMap({ items: [{ item: "area", strength: "first", quote: "1DK" }] }, { customerTexts: texts, rule: [], at: AT2, conv: "" })!.items.length === 1);

// 1行
t("地図の1行", prefMapLine(m).startsWith("こだわりの地図: 家賃=必須・強く言った「8万は絶対」") || prefMapLine(m).includes("築年数=第二・ゆるめる順1"));
t("地図なし→空", prefMapLine(null) === "" && prefRuleLine([]) === "");
t("決定論の1行", prefRuleLine(rule).includes("築年数=必須「築浅は絶対」"));

// keepExtrasOf
t("残す欄: search_mode と pref_map", JSON.stringify(Object.keys(keepExtrasOf(stored.condition_tiers)).sort()) === JSON.stringify(["pref_map", "search_mode"]));
t("残す欄: 無ければ空", Object.keys(keepExtrasOf({ tiers: [] })).length === 0 && Object.keys(keepExtrasOf(null)).length === 0);

console.log(`pref-map: ${ok} OK / ${ng} NG`);
if (ng) process.exit(1);
