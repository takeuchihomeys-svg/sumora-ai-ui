// app/lib/__tests__/pref-map-move-in.test.ts
// 2026-12-09 作業員E ⑧（PREF_MAP_MOVE_IN 既定 off）。決定論が by・asap で読めない時だけ地図の月の幅を使う。
// 実行: npx tsx app/lib/__tests__/pref-map-move-in.test.ts（全 PASS で exit 0）
import { parseMonthRange, moveInWantWithPrefMap } from "../pref-map-move-in";
import { prefMapMoveInCallLine } from "../pref-map-move-in-brain";
import { parseMoveInWant } from "../move-in-want";
import { readPrefMap, type PrefMap } from "../pref-map";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, extra = "") {
  if (cond) { pass++; console.log(`  OK  ${name}`); }
  else { fail++; console.log(`  NG  ${name}${extra ? ` -- ${extra}` : ""}`); }
}
const eq = (name: string, a: unknown, b: unknown) => t(name, JSON.stringify(a) === JSON.stringify(b), `got ${JSON.stringify(a)} want ${JSON.stringify(b)}`);

const TODAY = "2026-12-09T03:00:00Z";
const mapOf = (value: string | undefined, strength = "first", extra: Record<string, unknown> = {}): PrefMap | null =>
  readPrefMap({ condition_tiers: { pref_map: { v: 1, at: TODAY, conv: "c", disagree: [], items: [{ item: "move_in", strength, emphasis: false, relax_rank: null, quote: "年明けくらいに", value, src: "message", at: TODAY, ...extra }] } } });

console.log("■ 月の幅");
eq("幅", parseMonthRange("2027-01〜2027-03"), { from: "2027-01", to: "2027-03" });
eq("いつまで", parseMonthRange("〜2027-02"), { from: null, to: "2027-02" });
eq("1か月", parseMonthRange("2027年2月"), { from: "2027-02", to: "2027-02" });
t("逆は読まない", parseMonthRange("2027-03〜2027-01") === null);
t("字だけは読まない", parseMonthRange("年明け") === null && parseMonthRange(undefined) === null);

console.log("■ 決定論が読めない時だけ地図");
{
  const vague = parseMoveInWant("冬", { today: TODAY });
  t("決定論は by でない", vague.kind !== "by" && vague.kind !== "asap", vague.kind);
  const r = moveInWantWithPrefMap(vague, mapOf("2027-01〜2027-02"), TODAY);
  eq("地図の幅の終わり", [r.used, r.want?.kind, r.want?.wantBy], [true, "by", "2027-02-28"]);
  t("記録", r.disagree?.brain === "2027-01〜2027-02");
  const past = parseMoveInWant("11月上旬", { registeredAt: "2026-10-01", today: TODAY });
  eq("過ぎた希望", past.kind, "past");
  eq("過ぎた希望も地図で", moveInWantWithPrefMap(past, mapOf("〜2027-01"), TODAY).want?.wantBy, "2027-01-31");
}
{
  const by = parseMoveInWant("1月末まで", { today: TODAY });
  const r = moveInWantWithPrefMap(by, mapOf("〜2027-03"), TODAY);
  t("by は決定論のまま", !r.used && r.want === by);
  t("違いは記録", !!r.disagree);
}
{
  const vague = parseMoveInWant("冬", { today: TODAY });
  t("要確認は使わない", !moveInWantWithPrefMap(vague, mapOf("2027-01〜2027-02", "unsure"), TODAY).used);
  t("needs_check は使わない", !moveInWantWithPrefMap(vague, mapOf("2027-01〜2027-02", "first", { needs_check: true }), TODAY).used);
  const old = moveInWantWithPrefMap(vague, mapOf("〜2026-11"), TODAY);
  t("過ぎた幅は使わない", !old.used && old.want === vague);
  t("地図が無い", !moveInWantWithPrefMap(vague, null, TODAY).used);
  t("value が無い", !moveInWantWithPrefMap(vague, mapOf(undefined), TODAY).used);
}

console.log("■ 頼みの1行（off は空）");
{
  const pc = { desired_area: "梅田", condition_tiers: {} };
  const msgs = [{ sender: "customer", text: "年明けくらいに引っ越したいです", created_at: TODAY }];
  t("off は空", prefMapMoveInCallLine(pc, msgs, {}) === "");
  t("作り手が off なら空", prefMapMoveInCallLine(pc, msgs, { PREF_MAP_MOVE_IN: "on" }) === "");
  t("両方 on は頼む", prefMapMoveInCallLine(pc, msgs, { PREF_MAP_MOVE_IN: "on", PREF_MAP_BRAIN: "on" }).includes("YYYY-MM〜YYYY-MM"));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
