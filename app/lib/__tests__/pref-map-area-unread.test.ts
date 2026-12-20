// app/lib/__tests__/pref-map-area-unread.test.ts
// 2026-12-09 作業員E ⑨（PREF_MAP_AREA_UNREAD 既定 off）。エリアの読めない語の要確認の行に地図の強さを当てる。
// 実行: npx tsx app/lib/__tests__/pref-map-area-unread.test.ts（全 PASS で exit 0）
import { applyAreaUnreadPrefMap, withAreaUnreadPrefMap, prefItemForUnread, areaUnreadMaterialText } from "../pref-map-area-unread";
import { prefMapAreaUnreadCallLine } from "../pref-map-move-in-brain";
import { buildConditionTiers } from "../condition-tiers";
import { readPrefMap } from "../pref-map";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, extra = "") {
  if (cond) { pass++; console.log(`  OK  ${name}`); }
  else { fail++; console.log(`  NG  ${name}${extra ? ` -- ${extra}` : ""}`); }
}
const eq = (name: string, a: unknown, b: unknown) => t(name, JSON.stringify(a) === JSON.stringify(b), `got ${JSON.stringify(a)} want ${JSON.stringify(b)}`);

const AT = "2026-12-09T03:00:00Z";
const stored = (items: Array<Record<string, unknown>>) => ({ pref_map: { v: 1, at: AT, conv: "c", disagree: [], items: items.map((x) => ({ emphasis: false, relax_rank: null, src: "message", at: AT, ...x })) } });
const tiersOf = (a: string) => buildConditionTiers({ columns: { desired_area: a } as never, texts: [], env: {} })!;

console.log("■ 読めない語だけの欄（要確認の行に強さ）");
{
  const raw = "治安が悪くなく帰る手段が多い地域";
  const tt = tiersOf(raw);
  t("決定論は要確認", tt.parts.some((p) => p.item === "area" && p.strength === "unsure"));
  const map = readPrefMap({ condition_tiers: stored([{ item: "area", strength: "must", quote: "治安が悪くなく帰る手段が多い" }]) });
  const out = applyAreaUnreadPrefMap(tt, map);
  const row = out.parts.find((p) => p.item === "area" && p.why.startsWith("地図"));
  eq("地図の必須", row?.strength, "must");
  t("記録の字", !!row?.why.includes("決定論は要確認"));
}
console.log("■ 駅の言い方と並んだ読めない語（行を足す）");
{
  const tt = tiersOf("梅田周辺・治安が良いところ");
  t("決定論は段に無い", !tt.parts.some((p) => p.text.includes("治安")));
  const map = readPrefMap({ condition_tiers: stored([{ item: "other", strength: "second", quote: "治安が良いところ" }]) });
  const out = applyAreaUnreadPrefMap(tt, map);
  eq("第二の行", out.parts.filter((p) => p.text === "治安が良いところ").map((p) => p.strength), ["second"]);
  t("梅田周辺はそのまま", out.parts.some((p) => p.text === "梅田周辺" && p.strength === "first"));
}
console.log("■ 使わない時");
{
  const tt = tiersOf("治安が悪くなく帰る手段が多い地域");
  t("要確認の地図は使わない", applyAreaUnreadPrefMap(tt, readPrefMap({ condition_tiers: stored([{ item: "area", strength: "unsure", quote: "治安が悪くなく" }]) })) === tt);
  t("needs_check は使わない", applyAreaUnreadPrefMap(tt, readPrefMap({ condition_tiers: stored([{ item: "area", strength: "first", quote: "治安が悪くなく", needs_check: true }]) })) === tt);
  t("重ならない quote", prefItemForUnread(readPrefMap({ condition_tiers: stored([{ item: "area", strength: "first", quote: "梅田" }]) }), "治安が良い") === null);
  t("地図なし", applyAreaUnreadPrefMap(tt, null) === tt);
  const st = stored([{ item: "area", strength: "must", quote: "治安が悪くなく" }]);
  t("off は t のまま", withAreaUnreadPrefMap(tt, st, {}) === tt);
  t("on は当てる", withAreaUnreadPrefMap(tt, st, { PREF_MAP_AREA_UNREAD: "on" }) !== tt);
}
console.log("■ 材料の1行");
{
  t("読めない語", areaUnreadMaterialText("梅田周辺・治安が良いところ").includes("「治安が良いところ」"));
  t("無ければ空", areaUnreadMaterialText("梅田・難波") === "" && areaUnreadMaterialText(null) === "");
  const pc = { desired_area: "梅田周辺・治安が良いところ", condition_tiers: {} };
  const msgs = [{ sender: "customer", text: "梅田周辺で探してます", created_at: AT }];
  t("off は空", prefMapAreaUnreadCallLine(pc, msgs, {}) === "");
  t("両方 on は材料", prefMapAreaUnreadCallLine(pc, msgs, { PREF_MAP_AREA_UNREAD: "on", PREF_MAP_BRAIN: "on" }).includes("治安が良いところ"));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
