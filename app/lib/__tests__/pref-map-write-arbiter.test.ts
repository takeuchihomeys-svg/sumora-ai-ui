// app/lib/__tests__/pref-map-write-arbiter.test.ts
// 2026-12-09 作業員E ⑩。値と発言は本番の実物（property_condition_history 30日の「3日以内に元へ戻った」7行・名前なし）。
// 実行: npx tsx app/lib/__tests__/pref-map-write-arbiter.test.ts（全 PASS で exit 0）
import { filterByPrefMap, applyPrefMapWriteArbiter } from "../pref-map-write-arbiter-server";
import { layoutSetOf, narrowsOrRemoves, evidenceMentionsItem, prefMapWriteVerdict, prefMapItemOfField, prefItemSaidAt } from "../pref-map-write-arbiter";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, extra = "") {
  if (cond) { pass++; console.log(`  OK  ${name}`); }
  else { fail++; console.log(`  NG  ${name}${extra ? ` -- ${extra}` : ""}`); }
}
const eq = (name: string, a: unknown, b: unknown) => t(name, JSON.stringify(a) === JSON.stringify(b), `got ${JSON.stringify(a)} want ${JSON.stringify(b)}`);
const set = (v: string) => [...(layoutSetOf(v) ?? [])].sort();

console.log("■ 間取りの集合");
eq("範囲", set("1DK〜1LDK"), ["1DK", "1LDK"]);
eq("以上", set("1K以上").length, 12);
eq("ワンルーム・1K", set("ワンルーム・1K"), ["1K", "1R"]);
eq("希望＋でも可", set("1DK希望（1Kでも8畳あれば可）"), ["1DK", "1K"]);
eq("1LDK〜", set("1LDK〜").includes("2LDK"), true);
t("読めない", layoutSetOf("広めの部屋") === null);

console.log("■ 狭める・外す");
eq("1DK〜1LDK→1DK は狭める", narrowsOrRemoves("floor_plan", "1DK〜1LDK", "1DK")?.narrows, true);
eq("1DK希望→ワンルーム・1K は入れ替え（足しもある）＝狭めるでない", narrowsOrRemoves("floor_plan", "1DK希望（1Kでも8畳あれば可）", "ワンルーム・1K")?.narrows, false);
eq("エリアに足す", narrowsOrRemoves("desired_area", "布施・河内永和・河内小阪", "布施・河内永和・河内小阪・八戸ノ里")?.narrows, false);
eq("エリアを減らす", narrowsOrRemoves("desired_area", "布施・河内永和・河内小阪・八戸ノ里", "布施・河内永和・河内小阪")?.lost, ["八戸ノ里"]);
t("家賃は見ない", narrowsOrRemoves("rent_max", 80000, 70000) === null);

console.log("■ 根拠の発言に項目の言葉");
t("この物件はないですか に間取りなし", !evidenceMentionsItem("floor_plan", "1DK", "この物件はないですか？"));
t("1LDKを望むと に1LDK", evidenceMentionsItem("floor_plan", "1LDK", "ちなみに、1LDKを望むと家賃はどれぐらいあがりますか？"));
t("全角も", evidenceMentionsItem("floor_plan", "1K", "広めのワンルームや１ｋとかならどうですか？"));
t("エリアの語", evidenceMentionsItem("desired_area", "布施・八戸ノ里", "八戸ノ里まで広げると他にも広さとか似た物件何件か出ますかね"));

console.log("■ 決め（実物）");
{
  // e8154cab: ブレインの橋が「この物件はないですか？」から 1DK〜1LDK→1DK（12分後に条件ブレインが戻した）→ 止める
  const v = prefMapWriteVerdict({ field: "floor_plan", writer: "brain_bridge", current: "1DK〜1LDK", proposed: "1DK", messageAt: "2026-12-03T05:42:29Z", evidenceText: "この物件はないですか？", customer: null });
  eq("送った物件の後の問いで狭めない", v.action, "skip");
  // 戻した側（条件ブレイン・広げる）は書く
  const back = prefMapWriteVerdict({ field: "floor_plan", writer: "condition_brain", current: "1DK", proposed: "1DK〜1LDK", messageAt: "2026-12-03T05:54:31Z", evidenceText: "ここなら礼金なしですし、初期費用抑えれたりしませんか？", customer: null });
  eq("広げる書き込みは書く", back.action, "write");
  // P4 の広げる問い（足す）は書く（今回だけで戻したのが誤り＝④の側）
  const add = prefMapWriteVerdict({ field: "desired_area", writer: "p4:2220b361", current: "布施・河内永和・河内小阪", proposed: "布施・河内永和・河内小阪・八戸ノ里", messageAt: "2026-11-17T08:25:16Z", evidenceText: "八戸ノ里まで広げると他にも広さとか似た物件何件か出ますかね", customer: null });
  eq("足すのは書く", add.action, "write");
  // 人の直し・決まった戻しは触らない
  eq("scope の戻しは比べない", prefMapWriteVerdict({ field: "floor_plan", writer: "scope", current: "1DK〜1LDK", proposed: "1DK", messageAt: null, evidenceText: null, customer: null }).action, "write");
}

console.log("■ 地図の言った時刻が新しい（readPrefMap で読む）");
{
  const item = { item: "floor_plan", strength: "first", emphasis: false, relax_rank: null, quote: "1DK〜1LDKでの間取りで探してる", src: "message", src_at: "12-03 14:18", at: "2026-12-03T05:20:00.000Z" };
  const customer = { condition_tiers: { tiers: [], pref_map: { v: 1, at: "2026-12-03T05:20:00.000Z", conv: "c", items: [item], disagree: [] } } };
  eq("src_at を JST で読む", new Date(prefItemSaidAt(item as never)).toISOString(), "2026-12-03T05:18:00.000Z");
  eq("年をまたぐ src_at は前の年", new Date(prefItemSaidAt({ src: "message", src_at: "12-31 23:00", at: "2027-01-01T01:00:00.000Z" })).toISOString(), "2026-12-31T14:00:00.000Z");
  eq("form は at", new Date(prefItemSaidAt({ src: "form", at: "2026-12-03T05:20:00.000Z" })).toISOString(), "2026-12-03T05:20:00.000Z");
  const old = prefMapWriteVerdict({ field: "floor_plan", writer: "brain_bridge", current: "1DK〜1LDK", proposed: "1LDK", messageAt: "2026-12-03T05:00:00Z", evidenceText: "1LDKがいいです", customer });
  eq("古い発言の読み直しは止める", old.action, "skip");
  const fresh = prefMapWriteVerdict({ field: "floor_plan", writer: "brain_bridge", current: "1DK〜1LDK", proposed: "1LDK", messageAt: "2026-12-03T06:00:00Z", evidenceText: "やっぱり1LDKだけで", customer });
  eq("新しい発言は書く", fresh.action, "write");
  const noMap = prefMapWriteVerdict({ field: "floor_plan", writer: "brain_bridge", current: "1DK〜1LDK", proposed: "1LDK", messageAt: "2026-12-03T05:00:00Z", evidenceText: "1LDKがいいです", customer: { condition_tiers: { tiers: [] } } });
  eq("地図が無い時は今と同じ（書く）", noMap.action, "write");
  const badMap = prefMapWriteVerdict({ field: "floor_plan", writer: "brain_bridge", current: "1DK〜1LDK", proposed: "1LDK", messageAt: "2026-12-03T05:00:00Z", evidenceText: "1LDK", customer: { condition_tiers: { pref_map: { v: 2, items: [item] } } } });
  eq("形の違う地図は無いのと同じ", badMap.action, "write");
}

console.log("■ 埋め戻しの項目（src=columns）は決まり2で数えない（2026-12-09 統括役の決め）");
{
  const mk = (src: "columns" | "form" | "message") => ({ condition_tiers: { tiers: [], pref_map: { v: 1, at: "2026-12-11T00:00:00.000Z", conv: "backfill", items: [{ item: "floor_plan", strength: "first", emphasis: false, relax_rank: null, quote: "1DK〜1LDK", src, ...(src === "message" ? { src_at: "12-11 09:00" } : {}), at: "2026-12-11T00:00:00.000Z" }], disagree: [] } } });
  const w = (customer: unknown) => prefMapWriteVerdict({ field: "floor_plan", writer: "brain_bridge", current: "1DK〜1LDK", proposed: "1LDK", messageAt: "2026-12-03T05:00:00Z", evidenceText: "1LDKがいいです", customer: customer as never });
  eq("columns の項目は at が新しくても止めない", w(mk("columns")).action, "write");
  eq("お客様の言葉（message）の項目は今までどおり止める", w(mk("message")).action, "skip");
  eq("フォーム（form）の項目は今までどおり止める", w(mk("form")).action, "skip");
  // 決まり3 は columns でもそのまま効く
  const nr = prefMapWriteVerdict({ field: "floor_plan", writer: "brain_bridge", current: "1DK〜1LDK", proposed: "1DK", messageAt: "2026-12-03T05:42:29Z", evidenceText: "この物件はないですか？", customer: mk("columns") as never });
  eq("columns でも根拠なしの狭めは止める（決まり3）", nr.action, "skip");
}

console.log("■ 列→項目");
eq("列", ["desired_area", "rent_min", "walk_minutes", "pet"].map(prefMapItemOfField), ["area", "rent", "walk", null]);

console.log("■ 束（配線の口）");
{
  const r = filterByPrefMap({ writer: "brain_bridge", current: { floor_plan: "1DK〜1LDK", rent_max: 80000 }, updates: { floor_plan: "1DK", rent_max: 85000, updated_at: "x" }, customer: null, messageAt: "2026-12-03T05:42:29Z", evidenceText: "この物件はないですか？" });
  eq("狭めだけ外す", Object.keys(r.updates).sort(), ["rent_max", "updated_at"]);
  eq("止めた欄", r.skipped.map((x) => x.field), ["floor_plan"]);
}

async function asyncTests() {
  console.log("■ off は DB を読まずそのまま");
  const boom = { from: () => { throw new Error("読んではいけない"); } } as never;
  const prev = process.env.PREF_MAP_WRITE_ARBITER;
  delete process.env.PREF_MAP_WRITE_ARBITER;
  const up = { floor_plan: "1DK" };
  const got = await applyPrefMapWriteArbiter(boom, { customerId: "x", writer: "brain_bridge", messageId: "m", current: { floor_plan: "1DK〜1LDK" }, updates: up });
  t("off はそのまま", got === up);
  if (prev !== undefined) process.env.PREF_MAP_WRITE_ARBITER = prev;
}

asyncTests().then(() => {

  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail) process.exit(1);
});
